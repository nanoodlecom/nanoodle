"""Learn a preference over whole ParticleGAN takes from word and stress locations.

Train a small ridge regression to predict differences from each reader's
typical intonation, pace and energy. Its outputs only rank complete generated
takes. No measured delivery curve or recorded sentence is exported.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from phrases import CHARACTERS


def cue(x):
    phones = x[1:-1, -16:]
    n = len(phones)
    time = np.arange(n)[:, None] * 8 / max(n - 1, 1)
    w = np.exp(-0.5 * ((time - np.arange(9)) / 0.68) ** 2)
    # vowel, primary stress, stressed content, weak word, word length, edges
    z = np.stack(
        (
            phones[:, 7],
            phones[:, 3],
            phones[:, 3] * (1 - phones[:, 2]),
            phones[:, 2],
            phones[:, 6],
            phones[:, 0] + phones[:, 1],
        ),
        axis=1,
    )
    phi = (w.T @ z) / w.sum(0)[:, None].clip(1.0e-6)
    return np.r_[min(n / 45.0, 1.5), np.log1p(n) / 4.0, phi.flatten()]


def records(root, labels, part, transform=cue):
    X, Y, speakers = [], [], []
    for j, name in enumerate(CHARACTERS):
        with (
            np.load(root / (name + "-phrases.npz")) as src,
            np.load(labels / name / "delivery.npz") as delivery,
        ):
            x, n = src[part + "x"], src[part + "n"]
            target = delivery[part]
            offsets = n.cumsum() - n
            assert len(n) == len(target)
            np.testing.assert_allclose(x[offsets, -3] * 6, target[:, 0], atol=1e-5)
            np.testing.assert_allclose(x[offsets, -2], target[:, 9], atol=1e-5)
            rows = [transform(x[i : i + k]) for i, k in zip(offsets, n)]
            X.extend(rows)
            Y.extend(target)
            speakers.extend([j] * len(rows))
    return np.stack(X), np.stack(Y), np.array(speakers)


def fit(a):
    x, y, ids = records(a.data, a.labels, "train")
    tx, ty, names = records(a.data, a.labels, "dev")
    mean = np.stack([y[ids == s].mean(0) for s in range(4)])
    center = x.mean(0)
    ref = y - mean[ids]
    delta = ty - mean[names]
    z = x - center
    reg = np.linalg.solve(z.T @ z + np.eye(z.shape[1]) * len(z) * a.ridge, z.T @ ref)
    norm = ref.std(0)

    def metric(d):
        z = np.square(d / norm)
        return np.array([z[:, :9].mean(), z[:, 9:14].mean(), z[:, 14:].mean()]) ** 0.5

    raw = metric(delta)
    test = metric(delta - (tx - center) @ reg)
    print("Relative RMSE on pitch, duration and energy", raw.round(4), "to", test.round(4))
    model = {
        "mean": mean.astype("d").round(7).tolist(),
        "center": center.round(7).tolist(),
        "weight": reg.round(7).tolist(),
    }
    info = {
        "ridge": a.ridge,
        "train": len(x),
        "dev": len(tx),
        "baseline": raw.tolist(),
        "prediction": test.tolist(),
        "training": hashlib.sha256(x.tobytes() + y.tobytes() + ids.astype("<i4").tobytes()).hexdigest(),
    }
    if not test.mean() < raw.mean():
        raise ValueError("The cue model did not help.")
    with a.out.open("x") as stream:
        json.dump({"cues": model, "config": info}, stream, separators=(",", ":"))


def choose(style, prior, extra=108):
    # Cover the neighborhoods that the natural prosody model can request.
    # Choose the nearest unused PG row to each grid point. The grid only
    # affects which rows are retained, never their values or excitation.
    values = style.astype("d")
    used = list(prior)
    t = np.arange(9)
    for mode in range(3):
        for ending in range(4):
            block = 12 * mode + 3 * ending
            typical = values[prior[block : block + 3]].mean(0)
            for j in range(9):
                peak = np.exp(-0.5 * ((t - j) * 1.05) ** 2)
                target = typical.copy()
                target[:9] += np.array([2.4, 2.9, 1.8])[mode] * (peak - peak.mean())
                # Give explicit emphasis to the boundary tones while allowing
                # the main pitch accent to fall on different words.
                target[8] += [-0.65, -1.0, 1.50, 0.5][ending]
                target[9:14] += 0.07 * peak[::2]
                target[14:] += 0.20 * peak[::2]
                d = values - target
                loss = np.square(d[:, :9]).mean(1) + 0.22 * np.square(d[:, 8])
                loss += 12 * np.square(d[:, 9:14]).mean(1) + 48 * np.square(d[:, 9:14].mean(1))
                loss += 2.0 * np.square(d[:, 14:]).mean(1)
                loss[used] = np.inf
                used.append(int(np.argmin(loss)))
    assert len(used) == len(prior) + extra
    return used


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("data", "labels", "out"):
        p.add_argument("--" + k, type=Path, required=True)
    p.add_argument("--ridge", type=float, default=0.018)
    fit(p.parse_args())
