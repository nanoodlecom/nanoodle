"""Use phoneme context to rank whole ParticleGAN takes.

A regression conditioned on the phones estimates which delivery curves fit
the text. Its output is used only for ranking. Per-component gains estimated
on training data compensate for the loss of variation under regression.
No recording, phrase lookup or generated target curve is included in the
player. The only playable choices are outputs of the served generator.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from cadence import records
from phrases import PHONES

KINDS = [
    "aa ah ao ax ae aw ay",
    "iy ih uw uh",
    "iy eh ey ae ih",
    "er r",
    "ng n m l w y",
    "b d g jh v z zh dh",
    "p t k ch",
    "s sh f hh th",
]

CODES = np.array([[float(p in kind.split()) for kind in KINDS] for p in PHONES])


def cue(x):
    phones = x[1:-1, -16:].astype("d")
    ids = x[1:-1, : len(PHONES)].argmax(1)
    n = len(phones)
    if n < 1:
        raise ValueError("Empty training sequence")
    u = np.arange(n)[:, None] * 8 / max(n - 1, 1)
    w = np.exp(-0.5 * ((u - np.arange(9)) / 0.68) ** 2)
    z = np.column_stack(
        (
            phones[:, 7],
            phones[:, 3],
            phones[:, 3] * (1 - phones[:, 2]),
            phones[:, 2],
            phones[:, 6],
            phones[:, 0] + phones[:, 1],
            phones[:, 0] - phones[:, 1],
            phones[:, 4],
            CODES[ids],
        )
    )
    phi = (w.T @ z) / w.sum(0)[:, None].clip(1.0e-6)
    return np.r_[min(n / 45.0, 1.5), np.log1p(n) / 4.0, phi.flatten()]


def groups(z):
    return np.array([z[:9].mean(), z[9:14].mean(), z[14:].mean()])


def fit(a):
    data = [records(a.data, a.labels, s, cue) for s in ("train", "dev")]
    x, y, ids = data[0]
    tx, ty, names = data[1]
    mean = np.stack([y[ids == s].mean(0, dtype="d") for s in range(4)])
    center = x.mean(0).round(7)
    ref = y - mean[ids]
    delta = ty - mean[names]
    z = x - center
    norm = ref.std(0)
    h = hashlib.sha256(x.tobytes() + y.tobytes() + ids.astype("<i4").tobytes()).hexdigest()

    def metric(d):
        return groups(np.square(d / norm).mean(0)) ** 0.5

    raw = metric(delta)
    print("train", len(y), "dev", len(ty), "baseline", raw.round(4), flush=True)
    for ridge in a.ridge:
        reg = np.linalg.solve(z.T @ z + np.eye(z.shape[1]) * len(z) * ridge, z.T @ ref)
        scale = (abs(reg).max(0) / 127).clip(1.0e-9).round(10)
        q = np.round(reg / scale).astype(np.int8)
        w = q.astype("d") * scale
        std = (z @ w).std(0)
        expansion = (norm / np.maximum(std, 0.01)).clip(1.0, 6.0)
        prediction = (tx - center) @ w
        test = metric(delta - prediction)
        info = {
            "ridge": ridge,
            "train": len(x),
            "dev": len(tx),
            "baseline": raw.tolist(),
            "prediction": test.tolist(),
            "training": h,
            "columns": 16,
            "extra": a.extra,
        }
        model = {
            "center": center.tolist(),
            "weight": q.tolist(),
            "scale": scale.tolist(),
            "kinds": KINDS,
            "expansion": expansion.round(6).tolist(),
            "extra": a.extra,
        }
        print(
            ridge,
            "error",
            test.round(4),
            "correlation",
            groups(
                ((delta - delta.mean(0)) * (prediction - prediction.mean(0))).mean(0)
                / (delta.std(0) * prediction.std(0))
            ).round(3),
            "gains",
            groups(expansion).round(3),
            len(json.dumps(model, separators=(",", ":"))),
            flush=True,
        )
        if not test.mean() < raw.mean():
            raise ValueError("The controller did not help")
        path = a.out if len(a.ridge) == 1 else a.out.with_stem(a.out.stem + str(ridge))
        with path.open("x") as stream:
            json.dump({"cues": model, "config": info}, stream, separators=(",", ":"), allow_nan=False)


def representatives(style, prior, extra):
    """Keep the original three style takes per cadence. Add actual PG rows
    nearest the centres of populated regions of pitch, tempo and volume.
    """
    if not 1 <= extra <= 320 or style.shape[1] != 19 or len(style) < len(prior) + extra:
        raise ValueError("Use the 19-dimensional delivery generator with 1–320 extra takes")
    from scipy.spatial.distance import cdist

    x = style.astype("d")
    # Weight metric units in proportion to their influence in the planner.
    x = x - x.mean(0)
    x = np.column_stack(
        (
            x[:, :9] / 3.0,
            x[:, 8] * 0.5,
            x[:, 9:14] * 1.55,
            x[:, 9:14].mean(1) * 4.5,
            x[:, 14:] * 0.6,
            np.diff(x[:, :9], axis=1) * 0.16,
        )
    )
    # Sort for an initial traversal of the population at equal mass.
    order = np.argsort(x[:, 0] + x[:, 8] - x[:, 4] + x[:, 14], kind="stable")
    centers = x[order[np.floor((np.arange(extra) + 0.5) * len(x) / extra).astype(int)]]
    fixed = x[prior]
    for step in range(10):
        distances = cdist(x, np.vstack((centers, fixed)), "sqeuclidean")
        groups = distances.argmin(1)
        for j in range(extra):
            pick = np.flatnonzero(groups == j)
            if len(pick):
                centers[j] = x[pick].mean(0)
    d = cdist(x, centers, "sqeuclidean")
    result = list(prior)
    for j in range(extra):
        d[result, j] = np.inf
        result.append(int(np.argmin(d[:, j])))
    return result


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("data", "labels", "out"):
        p.add_argument("--" + k, type=Path, required=True)
    p.add_argument("--ridge", type=float, nargs="+", default=[0.014])
    p.add_argument("--extra", type=int, default=168)
    fit(p.parse_args())
