"""Compare the real JS inference code with the learned tables and the held-out measurements."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import numpy as np
import particlegan as pg
import torch
from particles import metrics, mlp
from phrases import CHARACTERS, MEAS, STEPS
from train import Articulate


def summarize(stats):
    return {key: round(float(v), 6) for key, v in stats.items()}


def prior_impact(state, ids, generator, raw_bank):
    """Hold the trained generator fixed and substitute its original ParticleGAN rows."""
    c = state["config"]
    procedure = c["recipe"].split("'")[1]
    recipe = pg.get_recipe(
        procedure,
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
    for name in ("pulses", "fricatives", "delivery"):
        meta = details["particlegan"][name]
        step = meta["step"]
        state = torch.load(args.particles / f"{name}-{step}.pt", map_location="cpu", weights_only=True)
        c = state["config"]
        assert c == meta["config"] and state["source"] == meta["served"] and state["shift"] > 0
        assert state["shift"] == meta["shift"] and state["step"] == step and c["group"] == name
        generator = mlp(c["z"], c["width"], c["shape"][1]).eval()
        generator.load_state_dict(state["generation"])
        raw_bank = generator(state["particles"]).numpy()
        mean, scale = state["mean"].numpy(), state["scale"].numpy()
        ids = meta["priorIds"]
        if isinstance(ids, int):
            ids = list(range(ids))
        if len(set(ids)) != len(ids) or min(ids) < 0 or max(ids) >= len(raw_bank):
            raise ValueError(f"{name} includes duplicate or invalid prior rows")
        target = raw_bank[ids]
        decoded = values[: target.size].reshape(target.shape)
        values = values[target.size :]
        mae = float(np.mean(np.abs((decoded - mean) / scale - target)))
        if abs(mae - meta["quantizationMAE"]) > 1.0e-5 or mae > 0.012:
            raise ValueError(f"{name} device mismatch, average error {mae}")
        with np.load(args.data / (name + ".npz")) as d:
            train = d["train"]
            assert c["hash"] == hashlib.sha256(train.tobytes()).hexdigest()
            divisor = train.std(0).clip(1.0e-5) * 2.5
            ref = (d[args.split] - mean) / divisor
        # The whole served bank and the shipped subset differ by design.
        # Assess the generated values before any filtering or mixing.
        normalized = (decoded - mean) / divisor
        served = raw_bank * scale / divisor
        results[name] = {
            "step": step,
            "prior": len(raw_bank),
            "exported": len(ids),
            "distinct": len(set(ids)),
            "training": prior_impact(state, ids, generator, raw_bank),
            "examples": len(ref),
            "jsMAE": round(mae, 7),
            "meanStd": summarize(
                {
                    "reference": ref.std(0).mean(),
                    "served": served.std(0).mean(),
                    "exportedRows": normalized.std(0).mean(),
                }
            ),
            "constant": metrics(np.zeros_like(ref), ref),
            "served": metrics(served, ref),
            "exportedRows": metrics(normalized, ref),
        }
    net = Articulate(width, recipe["width"], recipe["kernels"]).eval()
    net.load_state_dict(reference["model"])
    original = net(torch.from_numpy(x)[None])[0].numpy()
    y = values.reshape(n, 1 + MEAS * STEPS)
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
    for key in ["data", "voice", "filter", "particles"]:
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--split", choices=["dev", "test"], default="dev")
    p.add_argument("--out", type=Path)
    verify(p.parse_args())
