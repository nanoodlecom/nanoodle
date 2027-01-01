"""Short-time periodicity and jitter as a function of frequency.

At each voiced time, integrate the pitch track and compare the middle
cycles at lags of one and three periods. This distinguishes lockstep
harmonics, cycle drift and rapid loss of coherence in breathy bands.
Use the same estimated pitch for every band. Avoid postselection by
measuring *all* sufficiently loud voiced frames, not just steady vowels.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import pyworld as pw
from naturalness import HIGH, HOP, HZ, piecewise
from scipy import signal

BANDS = [(75, 480), (500, 1350), (1400, 2700), (2800, 4400), (4600, 7200)]
SCORES = ["levelDB", "oneDB", "threeDB", "driftDB", "shimmerDB", "roughnessDB", "peakDB"]
FILTERS = [signal.butter(3, b, btype="bandpass", fs=HZ, output="sos") for b in BANDS]
STEPS = 128
LIMITS = np.array([2.0, 1.7, 1.35, 1.2, 0.35, 0.3, 0.65])


def resample(values, positions):
    """Four point interpolator avoids energy jumps within a pitch cycle."""
    i = positions.astype(np.intp)
    u = positions - i
    if i.min() <= 0 or i.max() + 2 >= len(values):
        raise ValueError("Not enough samples for a full period")
    a, b, c, d = values[i - 1], values[i], values[i + 1], values[i + 2]
    return b + 0.5 * u * ((c - a) + u * (2 * a - 5 * b + 4 * c - d + u * (3 * (b - c) + d - a)))


def frames(x, hz, weight):
    """Centres every 10 ms. Keep 2 periods per view with Hann taper."""
    k = np.isfinite(hz) & (hz >= 70) & (hz <= 395)
    valid = np.flatnonzero(k)
    if len(valid) < 9:
        raise ValueError("Too little pitch")
    # Interpolate over two neighbouring unvoiced frames so short consonants
    # cannot create infinite or zero periods at the edges.
    samples = np.arange(len(x))
    pitch = np.interp(samples, HOP * valid, hz[valid])
    phase = np.cumsum(pitch, dtype=np.float64) / HZ
    centres = valid[weight[valid] > np.mean(weight) * 0.16][::2]
    centres = centres[centres * HOP < len(phase)]
    start = phase[HOP * centres]
    keep = (start > phase[2] + 2.5) & (start < phase[-3] - 2.5)
    centres, start = centres[keep], start[keep]
    if len(centres) < 3:
        raise ValueError("Insufficient voiced coverage")
    delta = np.arange(-5 * STEPS // 2, 5 * STEPS // 2, dtype="d") / STEPS
    positions = np.interp(start[:, None] + delta, phase, samples)
    return positions


def at_lag(groups, lag):
    radius = STEPS
    center = groups.shape[1] // 2
    start = center - radius - lag * STEPS // 2
    a = groups[:, start : start + 2 * radius]
    b = groups[:, start + lag * STEPS : start + (lag + 2) * STEPS]
    w = np.hanning(2 * radius)
    w /= w.sum()
    e1 = (a**2 * w).sum(1) + 1.0e-12
    e2 = (b**2 * w).sum(1) + 1.0e-12
    corr = (a * b * w).sum(1) / np.sqrt(e1 * e2)
    lock = -10 * np.log10((1.0 - corr).clip(1.0e-4, 1.0))
    step = abs(10 * np.log10(e1 / e2))
    return lock, step


def band_stats(groups):
    p = groups**2
    level = 10 * np.log10(p.mean(1) + 1.0e-12)
    crest = 10 * np.log10(p.max(1) + 1.0e-12) - level
    one, jump = at_lag(groups, 1)
    three, _ = at_lag(groups, 3)
    # Average the second difference of cycle energies. Smooth attack
    # envelopes contribute less here than alternating strong/weak pulses.
    levels = 10 * np.log10(p.reshape(len(p), 5, STEPS).mean(2) + 1.0e-12)
    rough = np.abs(np.diff(levels, n=2, axis=1)).mean(1)
    summary = np.stack((level, one, three, one - three, jump, rough, crest))
    return np.median(summary, axis=1)


def measure(x):
    x = np.asarray(x, dtype="d")
    if x.ndim != 1 or len(x) < 4800 or not np.isfinite(x).all():
        raise ValueError("Expected at least 300 ms of finite mono speech")
    x = signal.sosfilt(HIGH, x)
    x /= max(1.0e-7, np.mean(x * x) ** 0.5)
    pitch, t = pw.dio(x, HZ, f0_floor=70, f0_ceil=425, frame_period=5.0)
    f0 = pw.stonemask(x, pitch, t, HZ)
    weight = (piecewise(x, 320) ** 2).mean(1)
    return from_pitch(x, f0, weight)


def from_pitch(x, f0, weight):
    positions = frames(x, f0, weight)
    return np.stack([band_stats(resample(signal.sosfilt(sos, x), positions)) for sos in FILTERS])


def compare(first, second):
    if first.shape != second.shape or first.ndim != 4 or first.shape[2:] != (len(BANDS), len(SCORES)):
        raise ValueError("Compare the same voices and prompts in both banks")
    if not np.isfinite(first).all() or not np.isfinite(second).all():
        raise ValueError("Nonfinite cycle measurement")
    dist = np.abs(np.sort(first, axis=1) - np.sort(second, axis=1)) / LIMITS
    return {
        "gap": float(dist.mean()),
        "byVoice": dist.mean((1, 2, 3)).round(6).tolist(),
        "means": second.mean((0, 1)).round(6).tolist(),
        "difference": (second - first).mean((0, 1)).round(6).tolist(),
    }


def main(a):
    result = {}
    for path in [a.recorded, *a.models]:
        with np.load(path, allow_pickle=False) as clips:
            cuts = clips["lengths"].cumsum()
            if cuts[-1] != len(clips["data"]) or (np.diff(cuts) <= 0).any():
                raise ValueError("Check bank lengths")
            samples = np.split(clips["data"], cuts[:-1])
        x = np.stack([measure(y) for y in samples]).reshape(4, -1, len(BANDS), len(SCORES))
        if path == a.recorded:
            first = x
        r = result[path.stem] = compare(first, x)
        print(path.stem, r["gap"], r["byVoice"], flush=True)
        print(np.round(r["means" if path == a.recorded else "difference"], 2), flush=True)
        if a.arrays:
            np.save(a.arrays / (path.stem + "-cycles.npy"), x)
    report = {"bands": BANDS, "columns": SCORES, "scales": LIMITS.tolist(), "results": result}
    with a.out.open("x") as f:
        json.dump(report, f, indent=2, allow_nan=False)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("recorded", type=Path)
    p.add_argument("models", type=Path, nargs="+")
    p.add_argument("--arrays", type=Path)
    p.add_argument("--out", type=Path, required=True)
    main(p.parse_args())
