"""Measure coupled variations *inside* steady voicing.

An 80 ms example contains 16 samples each of pitch (semitones), level,
spectral tilt and aperiodicity. Only continuous, confidently voiced spans are
eligible. The acoustic planner already supplies the slower changes in each
quantity. We remove them here and retain their short, correlated deviations.
"""

import argparse
from pathlib import Path

import numpy as np
from corpus import split
from phrases import CHARACTERS
from scipy.ndimage import gaussian_filter1d

LENGTH = 16


def chunks(f):
    f0 = f[:, 0]
    good = (f0 > 76) & (f0 < 348) & (f[:, 1] > -4.1) & (f[:, 4] < 0.2)
    boundaries = np.where(np.diff(np.r_[False, good, False]))[0]
    for a, b in boundaries.reshape(-1, 2):
        if b - a < 20:
            continue
        x = f[a:b].astype("d")
        pitch = 12 * np.log2(x[:, 0] / 150.0)
        level = x[:, 1]
        tilt = x[:, 42:61].mean(1) - x[:, 12:28].mean(1)
        breath = x[:, 5:8].mean(1)
        # Avoid a pitch tracker's octave errors and discontinuities near stops.
        curves = np.stack((pitch, level, tilt, breath), axis=1)
        low = gaussian_filter1d(curves, 3.1, axis=0, mode="nearest")
        high = gaussian_filter1d(curves, 0.56, axis=0, mode="nearest")
        clean = high - low
        clean = clean.clip([-1.2, -0.23, -0.52, -0.09], [1.2, 0.23, 0.52, 0.09])
        for j in range(2, len(curves) - LENGTH - 1, 6):
            if abs(np.diff(pitch[j - 2 : j + LENGTH + 2])).max() > 1.9:
                continue
            part = clean[j : j + LENGTH]
            yield (part - part.mean(0)).T.reshape(-1).astype("f")


def measure(root, out):
    for name in CHARACTERS:
        parts = {k: [] for k in ("train", "dev", "test")}
        for path in sorted((root / name).glob("*.npz")):
            with np.load(path, allow_pickle=False) as row:
                key = split(str(row["prompt"]))
                parts[key].extend(chunks(row["features"]))
        dest = out / name
        dest.mkdir(exist_ok=False, parents=True)
        bank = {k: np.stack(v) for k, v in parts.items()}
        assert all(np.isfinite(v).all() for v in bank.values())
        np.savez(dest / "phonation.npz", speakers=np.array([name]), **bank)
        print(
            name,
            *(len(v) for v in bank.values()),
            bank["train"].reshape(-1, 4, LENGTH).std((0, 2)).round(4),
            flush=True,
        )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("data", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    args = p.parse_args()
    measure(args.data, args.out)
