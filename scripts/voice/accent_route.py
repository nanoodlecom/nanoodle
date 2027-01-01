"""Predict preferences among generated ParticleGAN syllables.

Fit a small, quantized regression using the phones and phrase contour known
at playback. The five scores are only used to *rank* generated rows. Each
chosen path contains a whole row at every syllable with shared neighbours.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from phrases import CHARACTERS, PHONES
from routing import CODES

TAPS = (2, 4, 6, 9, 13)


def cues(x, i):
    n = len(PHONES)
    a, b = max(0, i - 3), min(len(x) - 1, i + 3)
    left, right = x[[i - 1, i + 1], :n].argmax(1)
    # Phone, role, stress and word boundaries, neighbouring phone classes
    # and short slopes of the selected phrase-wide ParticleGAN performance.
    return np.r_[
        x[i, :n] * 0.5,
        x[i, n:-3],
        CODES[left],
        CODES[right],
        x[i, -3:],
        2 * (x[i, -3:] - x[a, -3:]),
        2 * (x[b, -3:] - x[i, -3:]),
    ]


def gather(data, source, blend):
    import torch
    from inflection import gestures
    from train import Articulate

    torch.set_num_threads(1)
    state = torch.load(source, map_location="cpu", weights_only=True)
    cfg = state["config"]
    net = Articulate.from_config(cfg).eval()
    net.load_state_dict(state["model"])
    parts = {"train": [], "dev": []}
    for si, name in enumerate(CHARACTERS):
        with np.load(data / (name + "-phrases.npz"), allow_pickle=False) as f, torch.no_grad():
            for part, rows in parts.items():
                X, Y, counts = (f[part + k] for k in ("x", "y", "n"))
                X[:, len(PHONES) + si] = 1 - blend
                X[:, len(PHONES) + (si + 2) % 4] = blend
                groups = np.cumsum(counts) - counts
                for start in range(0, len(counts), 48):
                    batch = counts[start : start + 48]
                    xpad = np.zeros((len(batch), max(batch), X.shape[-1]), "f")
                    for j, n in enumerate(batch):
                        pos = groups[start + j]
                        xpad[j, :n] = X[pos : pos + n]
                    pred = (net(torch.from_numpy(xpad)) * state["scale"] + state["center"]).numpy()
                    for j, n in enumerate(batch):
                        pos = groups[start + j]
                        x = xpad[j, :n]
                        for role, (i, y) in gestures(x, Y[pos : pos + n, 1:], pred[j, :n], positions=True):
                            rows.append((4 * si + role, cues(x, i), y[list(TAPS)]))
        print(name, *(len(r) for r in parts.values()), flush=True)
    return [tuple(np.asarray(u) for u in zip(*rows)) for rows in parts.values()]


def fit(train, dev, ridge):
    ids, x, y = train
    people, tx, ty = dev
    # Center the desired gesture within the already selected role/stress
    # class. This prevents the weakest categories from dominating the fit.
    means = np.stack([y[ids == i].mean(0) for i in range(16)])
    y = y - means[ids]
    target = ty - means[people]
    center = x.mean(0).round(6)
    u = x - center
    coefs = np.linalg.solve(u.T @ u + ridge * len(u) * np.eye(len(center)), u.T @ y)
    scale = np.maximum(1e-8, abs(coefs).max(0) / 127).round(9)
    codes = (coefs / scale).round().astype("i1")
    w = codes * scale
    pred = (tx - center) @ w
    exp = 1 - ((target - pred) ** 2).mean(0) / (target**2).mean(0)
    gain = (0.56 * np.std(y, 0) / (u @ w).std(0).clip(0.00001)).clip(1.0, 4.0)
    if not np.isfinite(exp).all():
        raise ValueError("Failed to predict gestures")
    model = {
        "center": center.tolist(),
        "scale": scale.tolist(),
        "weight": codes.tolist(),
        "gain": gain.round(5).tolist(),
        "kinds": CODES.astype(int).tolist(),
    }
    stats = {"ridge": ridge, "train": len(y), "dev": len(ty), "explained": exp.round(6).tolist()}
    return model, stats


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("data", "source", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--blend", type=float, default=0.29)
    p.add_argument("--ridge", type=float, default=0.002)
    a = p.parse_args()
    model, stats = fit(*gather(a.data, a.source, a.blend), a.ridge)
    stats.update(source=hashlib.sha256(a.source.read_bytes()).hexdigest(), blend=a.blend)
    print(stats, model["gain"], flush=True)
    with a.out.open("x") as out:
        json.dump({"model": model, "fit": stats}, out, allow_nan=False, separators=(",", ":"))
