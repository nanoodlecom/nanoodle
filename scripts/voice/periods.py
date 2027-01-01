"""Measure correlated changes between individual glottal cycles for ParticleGAN.

For each steady voiced run fit nearby waveform periods by normalized correlation
and fractional delay. Retain changes relative to the slow pitch curve, level,
tilt and turbulent energy. The bank contains measurements only, never waveforms.
"""

import argparse
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from corpus import read_samples, split
from extract import HP, RATE
from phrases import CHARACTERS
from scipy.ndimage import gaussian_filter1d
from scipy.signal import sosfilt

LENGTH = 12


def gather(wave, t):
    index = t.astype("i4")
    return wave[index] + (wave[index + 1] - wave[index]) * (t - index)


def measure_periods(wave, centers, lag):
    # Compare two neighboring periods. A taper reduces contamination by
    # strong consonant releases on either side of a vowel.
    win = np.hanning(81)[1:-1]
    win /= win.sum()
    grid = centers[:, None] + np.linspace(-0.70, 0.70, len(win)) * lag[:, None]
    at = grid - lag[:, None] * 0.5
    signal = gather(wave, at)
    power = (signal**2) @ win + 1.0e-10
    hi = (np.diff(signal, axis=1) ** 2) @ win[1:] + 1.0e-10
    gain = np.log(power) * 0.5
    tilt = 0.5 * np.log(hi / power)
    scales = np.linspace(0.958, 1.042, 13)
    next_cycle = gather(wave, at[:, None, :] + (lag[:, None] * scales)[:, :, None])
    norm = np.sqrt(((next_cycle**2) @ win + 1.0e-10) * power[:, None])
    scores = ((next_cycle * signal[:, None, :]) @ win) / norm
    i = scores.argmax(1).clip(1, len(scales) - 2)
    a, b, c = scores[np.arange(len(i))[:, None], i[:, None] + np.arange(-1, 2)].T
    shift = (0.5 * (c - a) / (2 * b - c - a).clip(1.0e-6)).clip(-1, 1)
    peak = b + 0.25 * shift * (c - a)
    semitones = -12 * np.log2(scales[i] + shift * (scales[1] - scales[0]))
    air = 0.5 * np.log((1.0 - peak).clip(0.002, 1.0))
    rows = np.stack((semitones, gain, tilt, air), axis=1)
    # Strip slower changes due to phoneme identity, mouth and melody.
    residual = rows - gaussian_filter1d(rows, 1.9, axis=0, mode="nearest")
    limit = np.array([0.72, 0.24, 0.25, 0.65])
    residual = np.clip(residual, -limit, limit)
    for k in range(1, len(rows) - LENGTH, 4):
        portion = peak[k : k + LENGTH]
        if portion.min() < 0.32 or portion.mean() < 0.77:
            continue
        block = residual[k : k + LENGTH]
        yield (block - block.mean(0)).T.flatten().astype("f")


def cycle_windows(wave, f):
    good = (f[:, 0] > 74) & (f[:, 0] < 350) & (f[:, 1] > -4.0) & (f[:, 4] < 0.27)
    edges = np.where(np.diff(np.r_[False, good, False]))[0]
    for first, end in edges.reshape(-1, 2):
        if end - first < 10:
            continue
        hz = gaussian_filter1d(f[first:end, 0].astype("d"), 2.4)
        t = np.arange(len(hz))
        phase = np.cumsum(hz / 200)
        periods = np.arange(1, int(phase[-1]))
        if len(periods) < LENGTH + 2:
            continue
        times = np.interp(periods, phase, t)
        at = (times + first) * 80.0
        lags = RATE / np.interp(times, t, hz)
        mask = (at > 1.4 * lags) & (at + 1.4 * lags + 2 < len(wave))
        if mask.sum() >= LENGTH + 2:
            yield from measure_periods(wave, at[mask], lags[mask])


def collect(pair):
    path, recordings = pair
    with np.load(path, allow_pickle=False) as source:
        f = source["features"]
        part = split(str(source["prompt"]))
    wave = sosfilt(
        HP,
        read_samples(recordings / f"cmu_us_{path.parent.name}_arctic" / "wav" / (path.stem + ".wav")).astype(
            "d"
        ),
    )
    return part, list(cycle_windows(wave, f))


def run(a):
    with ProcessPoolExecutor(a.jobs) as pool:
        for name in CHARACTERS:
            paths = [(path, a.recordings) for path in sorted((a.data / name).glob("*.npz"))]
            groups = {key: [] for key in ("train", "dev", "test")}
            for key, items in pool.map(collect, paths, chunksize=12):
                groups[key].extend(items)
            data = {k: np.stack(rows) for k, rows in groups.items()}
            assert all(len(v) > 128 and np.isfinite(v).all() for v in data.values())
            target = a.out / name
            target.mkdir(parents=True, exist_ok=False)
            np.savez(target / "phonation.npz", speakers=np.array([name]), **data)
            print(
                name,
                *(len(v) for v in data.values()),
                data["train"].reshape(-1, 4, LENGTH).std((0, 2)).round(4),
                flush=True,
            )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("data", "recordings", "out"):
        p.add_argument("--" + k, type=Path, required=True)
    p.add_argument("--jobs", type=int, default=4)
    run(p.parse_args())
