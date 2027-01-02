"""Compare the real JS inference code with the learned tables and the held-out measurements."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np
import particlegan as pg
import torch
from conditional import class_names, examples
from particles import metrics, mlp
from phrases import CHARACTERS, MEAS, STEPS
from profiles import collect, fit, predict, signature
from train import Articulate


def summarize(stats):
    return {key: round(float(v), 6) for key, v in stats.items()}


def spectrum(rows):
    # Each unvoiced grain is phase-independent. Compare the average power
    # in eight 1 kHz bands, after removing the bank mean and normalizing
    # each grain to unit RMS just as the source does at playback.
    x = rows.astype("d") - rows.mean(0, dtype="d")
    x /= np.sqrt((x * x).mean(1, keepdims=True)).clip(1.0e-6)
    power = np.abs(np.fft.rfft(x)[:, 1:]) ** 2
    bands = power.reshape(len(x), 8, 4).mean((0, 2))
    return 10 * np.log10((bands / bands.mean()).clip(1.0e-8))


def db_error(a, b):
    return round(float(np.sqrt(((a - b) ** 2).mean())), 4)


def prior_impact(state, ids, generator, raw_bank):
    """Hold the trained generator fixed and substitute its original ParticleGAN rows."""
    c = state["config"]
    procedure = c["recipe"].split("'")[1]
    recipe = pg.get_recipe(
        procedure,
        conditioning="conditional",
        num_classes=len(c["speakers"]),
        z_dim=c["z"],
        batch_size=c["batch"],
        total_steps=c["steps"],
        prior_kind="particles",
        num_particles=20000,
    )
    if repr(recipe) != c["recipe"] or recipe.prior_update != "learned":
        raise ValueError("A matching ParticleGAN recipe with learned particles is required.")
    # Recreate the pre-training table with the original ParticleGAN initializer.
    with torch.random.fork_rng(devices=[]):
        torch.manual_seed(c["seed"])
        before = pg.init.deterministic_orthogonal_(recipe.make_prior(), seed=c["seed"]).z.detach()
    shift = float((before - state["particles"]).abs().mean())
    if not np.isclose(shift, state["shift"], atol=1e-7):
        raise ValueError("The movement from the initial prior disagrees with the checkpoint.")
    output = generator(before[ids]).numpy()
    delta = np.mean(np.abs(output - raw_bank[ids]), axis=1)
    return {
        "priorShift": round(shift, 8),
        "initialOutputMAE": round(float(delta.mean()), 8),
        "changedRows": int((delta > 1e-5).sum()),
    }


@torch.no_grad()
def verify(args):
    path = args.voice / "voice.mjs"
    details = json.loads((args.voice / "voice.json").read_text())
    assert hashlib.sha256(path.read_bytes()).hexdigest() == details["sha256"]
    reference = torch.load(args.filter, map_location="cpu", weights_only=True)
    recipe = reference["config"]
    temporal = details["particlegan"].get("filter")
    if temporal:
        assert temporal["fit"] == reference["fit"] and recipe == temporal["config"]
        width = recipe["condition"]
    else:
        assert details["filter"]["step"] == reference["step"] and recipe == details["filter"]["config"]
        width = recipe["features"]
    # A whole non-padded phrase, with its actual phrase boundaries.
    with np.load(args.data / (CHARACTERS[0] + "-phrases.npz")) as phrases:
        n = int(phrases[args.split + "n"][0])
        x = phrases[args.split + "x"][:n]
    assert x.shape == (n, width)
    raw = subprocess.run(
        ["node", str(Path(__file__).with_name("probe.mjs")), str(path), str(width)],
        input=x.astype("f").tobytes(),
        stdout=subprocess.PIPE,
        check=True,
    ).stdout
    values = np.frombuffer(raw, dtype="f")
    assert np.isfinite(values).all()
    results = {"model": details["sha256"], "split": args.split}
    profile = fit(args.labels, **details.get("readout", {}))
    groups = ["pulses", "fricatives", "delivery"]
    if "accents" in details["particlegan"]:
        groups.append("accents")
    if "phonation" in details["particlegan"]:
        groups.append("phonation")
    for name in groups:
        labels = class_names(name)
        source = args.gestures if name == "accents" and args.gestures else args.labels
        if name == "delivery" and args.delivery_data:
            source = args.delivery_data
        if name == "phonation":
            source = args.voicing
        meta = details["particlegan"][name]
        step = meta["step"]
        state = torch.load(
            args.phonation
            if name == "phonation"
            else args.accents
            if name == "accents" and args.accents
            else args.particles / f"{name}-{step}.pt",
            map_location="cpu",
            weights_only=True,
        )
        c = state["config"]
        assert c == meta["config"] and state["source"] == meta["served"] and state["shift"] > 0
        assert state["shift"] == meta["shift"] and state["step"] == step and c["group"] == name
        assert c["speakers"] == labels
        generator = mlp(c["z"] + len(labels), c["width"], c["shape"][1], c.get("hidden", 2)).eval()
        generator.load_state_dict(state["generation"])
        train = examples(source, name, "train")
        pooled = np.concatenate(train)
        assert c["hash"] == hashlib.sha256(pooled.tobytes()).hexdigest()
        assert c["counts"] == [len(x) for x in train]
        mean, scale = state["mean"].numpy(), state["scale"].numpy()
        divisor = pooled.std(0).clip(1.0e-5) * 2.5
        refs = examples(source, name, args.split)
        codes = torch.eye(len(labels)) * c["condition"]
        if name == "pulses":
            signatures, identities = collect(refs)
            inferred = predict(profile, signatures)[:, 1:].argmax(1)
        if name == "fricatives":
            measured = [spectrum(r) for r in refs]
            baseline = spectrum(pooled)
        scores = {}
        for index, speaker in enumerate(labels):
            # Same generator and identical input particles for every label.
            def conditioned(table, code=codes[index], model=generator):
                return model(torch.cat([table, code.expand(len(table), -1)], dim=1))

            raw_bank = conditioned(state["particles"]).numpy()
            ids = meta["priorIds"]
            ids = list(range(ids)) if isinstance(ids, int) else ids[index]
            if len(set(ids)) != len(ids) or min(ids) < 0 or max(ids) >= len(raw_bank):
                raise ValueError(f"{name} includes duplicate or invalid prior rows")
            target = raw_bank[ids]
            decoded = values[: target.size].reshape(target.shape)
            values = values[target.size :]
            mae = float(np.mean(np.abs((decoded - mean) / scale - target)))
            if mae > meta["quantizationMAE"] + 1.0e-5 or mae > 0.012:
                raise ValueError(f"{name} device mismatch, average error {mae}")
            normalized = (decoded - mean) / divisor
            served = raw_bank * scale / divisor
            # Compare this output with each speaker’s reference data before resynthesis.
            matches = [metrics(served, (r - mean) / divisor) for r in refs]
            ref = (refs[index] - mean) / divisor
            constant = np.broadcast_to((train[index].mean(0) - mean) / divisor, ref.shape)
            scores[speaker] = {
                "training": prior_impact(state, ids, conditioned, raw_bank),
                "examples": len(ref),
                "jsMAE": round(mae, 7),
                "meanStd": summarize(
                    {
                        "reference": ref.std(0).mean(),
                        "served": served.std(0).mean(),
                        "exportedRows": normalized.std(0).mean(),
                    }
                ),
                "constant": metrics(constant, ref),
                "served": matches[index],
                "exportedRows": metrics(normalized, ref),
                "quantilesByReference": {key: score["quantiles"] for key, score in zip(labels, matches)},
            }
            if scores[speaker]["training"]["changedRows"] != len(ids):
                raise ValueError(f"{name} includes unchanged initialization rows")
            if name == "pulses":
                actual, values = (
                    values[: len(CHARACTERS) + 1],
                    values[len(CHARACTERS) + 1 :],
                )
                expected = predict(profile, signature(decoded)[None, :])[0]
                np.testing.assert_allclose(actual, expected, atol=2e-5, rtol=0)
                if int(actual[1:].argmax()) != index:
                    raise ValueError("Generated pulse bank leads to the wrong filter channel for " + speaker)
                selected = inferred[identities == index]
                scores[speaker]["profile"] = {
                    "hz": round(float(actual[0]), 4),
                    "timbre": actual[1:].astype("d").round(6).tolist(),
                    "referenceGroups": len(selected),
                    "correct": int((selected == index).sum()),
                }
            if name == "fricatives":
                raw = spectrum(raw_bank * scale + mean)
                scores[speaker]["spectrumDb"] = {
                    "servedByReference": {key: db_error(raw, ref) for key, ref in zip(CHARACTERS, measured)},
                    "exportedRows": db_error(spectrum(decoded), measured[index]),
                    "pooledTraining": db_error(baseline, measured[index]),
                }
        if abs(max(row["jsMAE"] for row in scores.values()) - meta["quantizationMAE"]) > 1e-5:
            raise ValueError(f"{name} quantization error differs from the export")
        results[name] = {
            "step": step,
            "prior": len(state["particles"]),
            "exported": len(ids),
            "speakers": scores,
        }
    y = values.reshape(n, 1 + MEAS * STEPS)
    if temporal:
        from sequence import Sequence

        model = json.loads(path.read_text().split("export const VOICE = ")[1].strip()[:-1])["filter"]
        net = Sequence("filter", model, recipe["z"], 0).eval()
        net.load_state_dict(reference["generator"])
        point = reference["z"][temporal["rows"][:1]]
        original = net(torch.from_numpy(x)[None], point)[0].numpy()

        def expand(key):
            block = model[key]
            return np.r_[block[0], np.tile(block[1:], STEPS)]

        received = (y - expand("mean")) / expand("scale")
    else:
        net = Articulate.from_config(recipe, features=width).eval()
        net.load_state_dict(reference["model"])
        original = net(torch.from_numpy(x)[None])[0].numpy()
        received = (y - reference["center"].numpy()) / reference["scale"].numpy()
    error = np.abs(received - original)
    if not np.isfinite(error).all() or error.mean() > 0.08:
        raise ValueError(f"JS filter deviated by {error.mean()}")
    results["filter"] = summarize({"jsMAE": error.mean(), "max": error.max()})
    text = json.dumps(results, indent=2) + "\n"
    if args.out:
        args.out.write_text(text)
    print(text)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ["data", "voice", "filter", "particles", "labels"]:
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--split", choices=["dev", "test"], default="dev")
    p.add_argument("--gestures", type=Path, help="Gesture labels, if kept separately")
    p.add_argument("--delivery-data", type=Path, help="Alternative labelled delivery bank")
    p.add_argument("--voicing", type=Path, help="Paired short variation measurements")
    p.add_argument("--phonation", type=Path, help="Short variation checkpoint")
    p.add_argument("--accents", type=Path, help="Gesture checkpoint, if kept separately")
    p.add_argument("--out", type=Path)
    verify(p.parse_args())
