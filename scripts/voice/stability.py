"""Fit the expected strength of voiced periods from the local acoustic plan.

A vowel can be very regular in the middle yet unstable at the edges. Estimate
that change without reference pitch, the recorded samples or extra synthesis
parameters at playback. The model controls the strength of ParticleGAN rows.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from naturalness import HOP, repeat_signal

WIDTH = 74


def features(frames, detail=False):
    # No input uses channel zero. Aligned training frames carry reference
    # F0 in that channel, which would leak the target into these controls.
    indices = np.arange(len(frames))
    x = frames[:, :WIDTH].astype("d")
    l = x[:, 1].clip(-6.5, 0)
    v = x[:, 2].clip(0, 1)
    ap = x[:, 3:10].clip(0, 1)
    spectrum = x[:, 10:]
    parts = [l, v, ap[:, 0], ap[:, 1:3].mean(1), ap[:, 3:5].mean(1), ap[:, 5:].mean(1)]
    parts.extend((spectrum[:, i : i + 16].mean(1) - l) for i in range(0, 64, 16))
    for distance in (2, 6):
        a = (indices - distance).clip(0)
        b = (indices + distance).clip(max=len(x) - 1)
        slope = l[b] - l[a]
        depth = l - 0.5 * (l[b] + l[a])
        flux = np.mean(abs(spectrum[b] - spectrum[a] - slope[:, None]), axis=1)
        parts.extend((slope, abs(slope), depth, abs(depth), v[a] + v[b], flux))
    if detail:
        # Formant profile and its direction through a consonant. Keep
        # relative level only, with the same four bins per band in JS.
        bands = spectrum.reshape(len(frames), 16, 4).mean(2)
        parts.extend((bands - l[:, None]).T)
        for distance in (3, 10):
            a = (indices - distance).clip(0)
            b = (indices + distance).clip(max=len(x) - 1)
            parts.append(v[b] - v[a])
    return np.stack(parts, axis=1)


def responses(frames, config, settings):
    """Return both periodicity scores and optional pitch bend."""
    blend = settings.get("microPitch", 0.58)
    bend = np.zeros(len(frames))
    if "layers" not in config:
        raw = features(frames) @ np.asarray(config["weights"]) + np.asarray(config["bias"])
    else:
        from base64 import b64decode

        values = (
            ((features(frames, config.get("detail", False)) - config["center"]) * config["scale"])
            .clip(-5, 5)
            .astype("f")
        )
        for j, (size, spacing, scale, bias, codes) in enumerate(config["layers"]):
            weights = np.frombuffer(b64decode(codes, validate=True), dtype="i1").reshape(len(bias), size, -1)
            w = (weights * np.asarray(scale)[:, None, None]).astype("f")
            pad = (size // 2) * spacing
            src = np.pad(values.astype("d"), ((pad, pad), (0, 0)))
            out = np.tile(np.asarray(bias), (len(values), 1))
            for k in range(size):
                a = k * spacing
                out += src[a : a + len(values)] @ w[:, k].T
            if j + 1 < len(config["layers"]):
                out = np.maximum(0.1 * out, out)
            values = out.astype("f")
        raw = values[:, :2].copy()
        raw[:, 0] -= blend * (raw[:, 0] + values[:, 2])
        if "contourScale" in config:
            fine, local = config["contourScale"]
            bend = (
                values[:, 3].astype("d") * fine * settings.get("localPitch", 0.0)
                + values[:, 4].astype("d") * local * settings.get("pitchTurn", 0.0)
            ).clip(-2.25, 2.25)
    return raw.clip(-1.5, 1.5).astype("f"), bend


def predict(frames, config, blend=0.58):
    return responses(frames, config, {"microPitch": blend})[0]


def controls(frames, config, settings):
    scores, bend = responses(frames, config, settings)
    low, high = scores.astype("d").T
    drive = np.exp((-0.72 * settings.get("edges", 0.8) * low).clip(-1.4, 1.12))
    drive += settings.get("edgeLift", 0.0) * np.maximum(0.0, drive - 1.0)
    level = -0.58 * settings.get("airEdges", 0.4) * high * frames[:, 2].clip(0.0, 1.0)
    return drive, level, bend


def collect(root, description, part):
    width = description["width"]
    assert width == WIDTH + 3 * HOP
    corpus = np.memmap(root / (part + ".bin"), mode="r", dtype="<f2").reshape(-1, width)
    summary = []
    start = 0
    for speaker, n in description[part]:
        frames = corpus[start : start + n]
        start += n
        # Train on predicted frames that can produce voiced sound. Ignore the
        # reference frequency when constructing the regression inputs.
        idx = np.flatnonzero((frames[:, 2] > 0.46) & (frames[:, 1] > -4.1))
        idx = idx[(idx > 4) & (idx < n - 5)][::3]
        if not len(idx):
            continue
        wave = frames[:, -HOP:].reshape(-1).astype("d")
        hz = frames[idx, 0].astype("d")
        high = wave - 0.97 * np.r_[0.0, wave[:-1]]
        y = np.stack([repeat_signal(x, idx, hz) for x in (wave, high)], axis=1)
        summary.append(np.column_stack((np.full(len(y), speaker), features(frames)[idx], y)))
    assert start == len(corpus)
    group = np.concatenate(summary)
    assert np.isfinite(group).all()
    return group[:, 0].astype(int), group[:, 1:-2], group[:, -2:]


def train(a):
    raw = (a.aligned / "index.json").read_bytes()
    meta = json.loads(raw)
    stats = {}
    for part in ("train", "dev"):
        speaker, x, y = collect(a.aligned, meta, part)
        if part == "train":
            mean = np.stack([y[speaker == i].mean(0) for i in range(4)])
            spread = (y - mean[speaker]).std(0)
            baseline = x.mean(0)
            sd = x.std(0).clip(0.01)
        target = (y - mean[speaker]) / spread
        if part == "train":
            z = (x - baseline) / sd
            linear = np.linalg.solve(z.T @ z + a.ridge * len(z) * np.eye(z.shape[1]), z.T @ target)
            weight = linear / sd[:, None]
            bias = -baseline @ weight
        prediction = (x @ weight + bias).clip(-1.5, 1.5)
        relative = 1.0 - ((target - prediction) ** 2).sum(0) / (target**2).sum(0)
        stats[part] = {"frames": len(x), "explained": relative.round(6).tolist()}
        print(part, len(x), "explained periodicity", relative, flush=True)
    if min(relative) < 0.10:
        raise ValueError("Insufficient generalization to the development recordings")
    out = {
        "model": {"weights": weight.round(7).tolist(), "bias": bias.round(7).tolist()},
        "fit": {"alignment": hashlib.sha256(raw).hexdigest(), "statistics": stats, "ridge": a.ridge},
    }
    with a.out.open("x") as f:
        f.write(json.dumps(out, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--aligned", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--ridge", type=float, default=0.012)
    train(parser.parse_args())
