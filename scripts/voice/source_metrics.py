"""Compare complete ParticleGAN generators on held-out conditional distributions.

This is a development screen. Playback and direct quantization checks live in
verify.py. All checkpoints must have been trained on the very same examples.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np

RANKS = (np.arange(40) + 0.5) / 40


def summary(samples):
    return (
        np.stack([np.quantile(x, RANKS, axis=0) for x in samples]),
        np.stack([np.atleast_2d(np.cov(x.T)) for x in samples]),
    )


def compare(estimate, reference):
    q, c = estimate
    r, d = reference
    if (
        q.shape != r.shape
        or c.shape != d.shape
        or q.ndim != 3
        or len(q) < 2
        or not all(np.isfinite(a).all() for a in (q, c, r, d))
    ):
        raise ValueError("Incompatible class profiles")
    distance = abs(q[:, None] - r[None, :]).mean(axis=(2, 3))
    right = distance.diagonal()
    wrong = distance[~np.eye(len(q), dtype=bool)].reshape(len(q), -1).mean(1)

    def centered(x):
        return x - x.mean(0)

    def rms(x):
        return float(np.sqrt((x * x).mean()))

    return {
        "quantiles": float(right.mean()),
        "otherLabels": float(wrong.mean()),
        "closest": int((right < np.where(np.eye(len(q), dtype=bool), np.inf, distance).min(1)).sum()),
        "covariance": float(abs(c - d).mean()),
        "effectRMS": rms(centered(q)),
        "referenceRMS": rms(centered(r)),
        "effectError": rms(centered(q) - centered(r)),
        "byClass": right.tolist(),
    }


def assess(a):
    import torch
    from conditional import class_names, examples
    from particles import mlp

    torch.set_num_threads(1)
    labels = class_names(a.group)
    source = examples(a.data, a.group, "train")
    joined = np.concatenate(source)
    fingerprint = hashlib.sha256(joined.tobytes()).hexdigest()
    mu = joined.mean(0)
    std = joined.std(0).clip(1e-5) * 2.5
    train = summary([(x - mu) / std for x in source])
    ref = summary([(x - mu) / std for x in examples(a.data, a.group, "dev")])
    result = {
        "group": a.group,
        "labels": labels,
        "reference": fingerprint,
        "training": compare(train, ref),
        "candidates": [],
    }

    def show(r):
        print(
            round(r["quantiles"], 5),
            round(r["otherLabels"], 5),
            r["closest"],
            round(r["covariance"], 6),
            round(r["effectRMS"], 5),
            round(r["effectError"], 5),
            flush=True,
        )

    print("model | matched, wrong, closest, covariance, class effect, class bias")
    print("training", end=" ")
    show(result["training"])
    for path in a.checkpoints:
        state = torch.load(path, map_location="cpu", weights_only=True)
        cfg = state["config"]
        if cfg["hash"] != fingerprint or cfg["speakers"] != labels or cfg["group"] != a.group:
            raise ValueError("Use a checkpoint from the matching measurements")
        g = mlp(cfg["z"] + len(labels), cfg["width"], cfg["shape"][1], cfg.get("hidden", 2)).eval()
        g.load_state_dict(state["generation"])
        table = state["particles"]
        code = torch.eye(len(labels)) * cfg["condition"]
        scale = state["scale"].numpy() / std
        offset = (state["mean"].numpy() - mu) / std
        with torch.no_grad():
            rows = [
                g(torch.cat((table, label.expand(len(table), -1)), 1)).numpy() * scale + offset
                for label in code
            ]
        name = path.parent.name + "/" + path.name
        item = dict(
            checkpoint=name,
            sha256=hashlib.sha256(path.read_bytes()).hexdigest(),
            step=state["step"],
            latentRows=len(table),
            **compare(summary(rows), ref),
        )
        print(name, end=" ")
        show(item)
        result["candidates"].append(item)
    with a.out.open("x") as f:
        json.dump(result, f, allow_nan=False, indent=2)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument(
        "--group", required=True, choices=("accents", "phonation", "delivery", "pulses", "fricatives")
    )
    p.add_argument("--data", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("checkpoints", type=Path, nargs="+")
    assess(p.parse_args())
