"""Check HNDL, the exported JS player and performance against held-out phrases."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import torch

from direction import NAMES, Delivery, data_groups, neutral, read_voice
from direction_export import install, served
from phrases import CHARACTERS
from sequence_check import read


def player(model, label):
    script = Path(__file__).with_name("served.mjs")
    command = ["node", str(script), str(model / "voice.mjs"), label]
    rows = json.loads(subprocess.check_output(command))
    data = np.array([row["takes"] for row in rows], dtype="f")
    if not np.isfinite(data).all():
        raise ValueError("Non-finite JS output")
    return data


def measure(voice, generated, original, groups):
    """Compare 20 marginal quantiles for each feature in each speaker and class.

    Real register is relative to the reader. The game uses a shared register
    range for all cues. Reconstruct the effective pitch before measuring
    either reading. This function never modifies the synthesizer.
    """
    delivery = voice["delivery"]
    register = voice["performance"]["register"]

    def quantiles(raw, recorded=False):
        x = raw.copy()
        r = raw[:, 19:20]
        x[:, :9] += r if recorded else register * np.clip(r, -2.4, 2.4)
        z = (x - delivery["mean"]) / delivery["scale"]
        return np.quantile(z, np.linspace(0.025, 0.975, 20), axis=0)

    results = {}
    for i, name in enumerate(CHARACTERS):
        results[name] = {}
        base = quantiles(original[i])
        for j, label in enumerate(NAMES[1:]):
            group = groups[2 * i + j]
            real = quantiles(group, True)
            actual = quantiles(generated[2 * i + j])
            results[name][label] = {
                "examples": len(group),
                "natural": round(float(np.abs(real - base).mean()), 8),
                "conditioned": round(float(np.abs(real - actual).mean()), 8),
            }
    average = {
        k: round(float(np.mean([row[k] for actor in results.values() for row in actor.values()])), 8)
        for k in ("natural", "conditioned")
    }
    return {"mean": average, "groups": results}


@torch.no_grad()
def check(base, model, data, split):
    voice = read_voice(base)
    exported = read(model, "voice")
    cue = exported["delivery"].pop("direction")
    if exported != voice:
        raise ValueError("The delivery fit changed the reference voice")
    record = json.loads((model / "voice.json").read_bytes())
    info = record["particlegan"]["delivery"]["direction"]
    cfg = info["config"]
    network = Delivery(voice, SimpleNamespace(**cfg)).eval()
    if cfg["spec"] != network.spec:
        raise ValueError("Mismatched HNDL description")
    install(network, cue)
    z, labels = served(voice)
    ref = player(base, "natural")
    natural = player(model, "natural")
    if not np.array_equal(natural, ref):
        raise ValueError("Natural no longer matches the reference class")
    styled = np.stack([player(model, label) for label in NAMES[1:]], axis=1).reshape(-1, *ref.shape[1:])
    normal = np.repeat(natural, 2, axis=0)

    def error(x, conditions):
        y = network(z, conditions) * network.scale + network.mean
        diff = np.abs(y.numpy().reshape(x.shape) - x)
        if not np.isfinite(diff).all() or diff.max() > 1e-4:
            raise ValueError("HNDL and JavaScript disagree")
        return {"mean": float(diff.mean()), "max": float(diff.max())}

    effects = np.abs(styled - normal).mean(2)
    if not (effects > 0).all() or not np.any(styled[::2] != styled[1::2], axis=2).all():
        raise ValueError("An input was ignored")
    # Fixed evaluation strata, independent of the tail chosen for fitting.
    groups, digest, _ = data_groups(data, 0.10, split, "rank")
    if digest != cfg["source"]:
        raise ValueError("Unexpected delivery measurements")
    return {
        "model": record["sha256"],
        "step": info["step"],
        "spec": hashlib.sha256(network.spec.encode()).hexdigest(),
        "split": split,
        "tail": 0.10,
        "rows": int(normal.shape[0] * normal.shape[1]),
        "naturalParity": error(normal, neutral(labels)),
        "styleParity": error(styled, labels),
        "quantiles": measure(voice, styled, natural, groups),
    }


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("base", "model", "data", "out"):
        p.add_argument("--" + name, required=True, type=Path)
    p.add_argument("--split", choices=("dev", "test"), default="dev")
    args = p.parse_args()
    torch.set_num_threads(1)
    report = check(args.base, args.model, args.data, args.split)
    args.out.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n")
    print(report["quantiles"]["mean"])


if __name__ == "__main__":
    main()
