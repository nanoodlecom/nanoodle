"""Check whether changes happen in the right places on matching spoken lines.

Align acoustic *shape* only. Compare pitch, voicing and emphasis after alignment.
This diagnostic is kept out of the optimizer. Different readings of one line
need not have identical expression. Compare two readers as a reference and use
the same reader speaking a different line as a negative control.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import pyworld as pw
from calibration import aligned, sha
from corpus import read_samples
from evidence import paired
from naturalness import HIGH, HZ, piecewise
from readings import digest, runtime, samples
from scipy import signal
from scipy.fft import dct, rfft
from scipy.ndimage import gaussian_filter1d
from scipy.spatial.distance import cdist

HOP_MS = 10
N = 512
FIELDS = ("shapeDB", "pitchST", "levelDB", "voicing", "warp", "durationMS")
BINS = 32


def filters():
    frequencies = np.arange(N // 2 + 1) * (HZ / N)
    anchors = np.geomspace(780, 8100, BINS + 2) - 700
    lo, mid, hi = (anchors[i : i + BINS, None] for i in range(3))
    bands = np.maximum(0, np.minimum((frequencies - lo) / (mid - lo), (hi - frequencies) / (hi - mid)))
    return (bands / bands.sum(1, keepdims=True)).T


WEIGHTS = filters()


def features(wave):
    x = np.asarray(wave, dtype="d")
    if x.ndim != 1 or len(x) < 4800 or not np.isfinite(x).all():
        raise ValueError("Expected a finite 16 kHz sentence")
    x = signal.sosfilt(HIGH, x)
    x /= max(1e-9, np.sqrt(np.mean(x * x)))
    power = np.mean(piecewise(x, 320)[::2] ** 2, 1)
    valid = np.flatnonzero(power > 0.005)
    if len(valid) < 24:
        raise ValueError("Too little speech for a matched sentence")
    pitch, t = pw.dio(x, HZ, f0_floor=70, f0_ceil=425, frame_period=5.0)
    pitch = pw.stonemask(x, pitch, t, HZ)[::2]
    if len(pitch) != len(power):
        raise ValueError("Pitch and level have different lengths")
    voiced = (pitch > 72) & (pitch < 375) & (power > 0.05)
    if voiced.sum() < 6:
        raise ValueError("Too little voiced speech")
    lo, hi = valid[0], valid[-1] + 1
    level = (10 * np.log10(np.maximum(power, 0.001)))[lo:hi]
    level -= np.percentile(level, 85)
    v = voiced[lo:hi]
    hz = pitch[lo:hi]
    f0 = 12 * np.log2(np.interp(np.arange(len(v)), np.flatnonzero(v), hz[v]))
    note = gaussian_filter1d(f0, 1.45) - np.median(f0[v])
    frames = piecewise(x, 400)[::2][lo:hi]
    spec = np.abs(rfft(frames * np.hanning(400), n=N)) ** 2 @ WEIGHTS
    # Suppress differences in microphone tone and static reader colour.
    log = 10 * np.log10(spec + 1e-3)
    cepstra = dct(log, norm="ortho", axis=1)[:, 1:15] / np.sqrt(BINS)
    cepstra -= cepstra.mean(axis=0)
    return cepstra, note, level, v


def path(cost, penalty=2.25):
    """Minimum accumulated cost. Every frame must be visited.

    Each new time index contributes its own cost. A diagonal advances two
    indices. Horizontal and vertical moves pay an extra charge for stretching.
    The prefix minimum handles all left-neighbor dependencies in one pass.
    """
    cost = np.asarray(cost, dtype="d")
    if (
        cost.ndim != 2
        or min(cost.shape) < 1
        or not np.isfinite(cost).all()
        or (cost < 0).any()
        or not np.isfinite(penalty)
        or penalty < 0
    ):
        raise ValueError("Use a finite, nonnegative cost matrix and stretch penalty")
    n, m = cost.shape
    total = np.full((n + 1, m + 1), np.inf)
    total[0, 0] = 0.0
    for i, row in enumerate(cost):
        direct = np.minimum(total[i, :-1] + 2 * row, total[i, 1:] + row + penalty)
        running = np.cumsum(row + penalty)
        total[i + 1, 1:] = running + np.minimum.accumulate(direct - running)
    i, j = n, m
    route = []
    while i and j:
        c = cost[i - 1, j - 1]
        step = int(
            np.argmin(
                [total[i - 1, j - 1] + 2 * c, total[i - 1, j] + c + penalty, total[i, j - 1] + c + penalty]
            )
        )
        route.append((i - 1, j - 1, 2 if step == 0 else 1))
        i -= step != 2
        j -= step != 1
    if i + j:
        raise RuntimeError("Uncovered speech")
    return np.asarray(route[::-1]).T


def distance(x, y):
    matrix = cdist(x[0], y[0])
    i, j, weights = path(matrix)
    both = x[3][i] & y[3][j]
    if not both.any():
        raise ValueError("No common voicing on matched path")
    return np.array(
        [
            np.average(matrix[i, j], weights=weights),
            np.average(abs(x[1][i[both]] - y[1][j[both]]), weights=weights[both]),
            np.average(abs(x[2][i] - y[2][j]), weights=weights),
            np.average(x[3][i] != y[3][j], weights=weights),
            (weights == 1).sum() / weights.sum(),
            HOP_MS * abs(len(x[0]) - len(y[0])),
        ]
    )


def report(a):
    ref = json.loads(a.reference.read_text())
    if ref["split"] not in ("dev", "test") or a.limit and (a.limit < 3 or ref["split"] != "dev"):
        raise ValueError("Any prompt limit is for development only")
    lines = ref["items"][: a.limit or None]
    paths = dict(aligned(a.recordings, ref["split"]))
    texts = [row["text"] for row in lines]
    readings = []
    for speaker in range(4):
        for row in lines:
            p = paths[row["text"]][speaker]
            if sha(p.read_bytes()) != row["audio"][speaker]:
                raise ValueError("Reference changed")
            readings.append(features(read_samples(p)))
    count = len(texts)

    def pairs(other):
        return np.stack([distance(x, y) for x, y in zip(readings, other, strict=True)]).reshape(
            4, count, len(FIELDS)
        )

    def rotate(offset):
        return [readings[k * count + (i + offset) % count] for k in range(4) for i in range(count)]

    controls = {
        "otherReader": pairs(readings[2 * count :] + readings[: 2 * count]),
        "otherLine": pairs(rotate(1)),
    }
    players = {name: Path(folder) for name, folder in a.player}
    if (
        len(set(a.models)) != len(a.models)
        or len(a.models) < 2
        or set(players) - set(a.models)
        or set(a.models) & set(controls)
    ):
        raise ValueError("Supply distinct models and name any pinned players")
    model_results = {}
    hashes = {}
    for name in a.models:
        file = a.bank / name / "voice.mjs"
        wave, info = samples(file, {}, texts, "natural", player=players.get(name))
        hashes[name] = {"weights": digest(file), "pcm": info["pcm"], "player": runtime(players.get(name))}
        model_results[name] = pairs(features(x) for x in wave)
        print(name, "matched", len(wave), flush=True)
    metrics = {
        name: dict(zip(FIELDS, values.mean(axis=(0, 1)).tolist()))
        for name, values in {**controls, **model_results}.items()
    }
    winner = model_results[a.models[-1]]
    delta = {
        name: {
            key: paired(before[:, :, i], winner[:, :, i], np.ones((4, count))) for i, key in enumerate(FIELDS)
        }
        for name, before in list(model_results.items())[:-1]
    }
    for k, v in metrics.items():
        print(k, *[round(d, 4) for d in v.values()])
    result = {
        "version": 1,
        "reference": digest(a.reference),
        "split": ref["split"],
        "sentences": count,
        "models": hashes,
        "metrics": metrics,
        "candidate": a.models[-1],
        "differences": delta,
    }
    with a.out.open("x") as f:
        json.dump(result, f, indent=2, allow_nan=False)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("reference", "recordings", "bank", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--models", nargs="+", required=True)
    p.add_argument("--player", nargs=2, action="append", default=[])
    p.add_argument("--limit", type=int, default=0)
    report(p.parse_args())
