"""How much of the treble energy follows the actual pitch period?

Work on the finished 16 kHz waveform with no access to a synthesizer's
pitch or voicing tracks. Take a weighted circular moment of power. The
first moment measures one burst of energy per period, the second measures
two. Holding pitch fixed and scrambling high-band timing should reduce
concentration. A larger number by itself is not necessarily better.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import pyworld as pw
from naturalness import HIGH, HOP, HZ, piecewise
from scipy import signal

NAMES = ("body", "middle", "treble", "air")
FILTERS = [
    signal.butter(4, (140, 1300), "bandpass", fs=HZ, output="sos"),
    signal.butter(4, (1450, 3100), "bandpass", fs=HZ, output="sos"),
    signal.butter(4, (3150, 5150), "bandpass", fs=HZ, output="sos"),
    signal.butter(4, (5200, 7300), "bandpass", fs=HZ, output="sos"),
]


def moments(x, centers, f0):
    if not (
        len(centers)
        and len(f0) == len(centers)
        and np.isfinite(x).all()
        and np.isfinite(f0).all()
        and min(f0) >= 70
        and max(f0) <= 375
    ):
        raise ValueError("Expected a voiced finite signal")
    # Five periods. Only retain centers with a complete window.
    span = int(np.ceil(2.5 * HZ / min(f0)))
    offsets = np.arange(-span, span + 1)
    if min(centers) < span or max(centers) + span >= len(x):
        raise ValueError("Incomplete period window")
    at = centers[:, None] + offsets
    cycles = offsets * f0[:, None] / HZ
    window = 0.5 + 0.5 * np.cos(np.pi * np.clip(cycles / 2.5, -1, 1))
    z = np.exp(-2j * np.pi * cycles)
    bands = []
    for sos in FILTERS:
        amplitude = signal.sosfiltfilt(sos, x)
        power = amplitude[at] ** 2 * window
        normalizer = power.sum(1).clip(1.0e-13)
        bands.append(np.stack([(power * z).sum(1) / normalizer, (power * z * z).sum(1) / normalizer], -1))
    return np.stack(bands, axis=1)


def measure(x):
    y = signal.sosfilt(HIGH, x.astype("d"))
    y /= max(1.0e-7, np.mean(y * y) ** 0.5)
    f0, t = pw.dio(y, HZ, f0_floor=70, f0_ceil=425, frame_period=5)
    f0 = pw.stonemask(y, f0, t, HZ)
    energy = np.mean(piecewise(y, 320) ** 2, axis=1)
    return from_pitch(y, f0, energy)


def from_pitch(y, f0, energy):
    active = (f0 >= 70) & (f0 <= 375) & (energy > 0.12)
    run = np.convolve(active.astype(int), np.ones(7, dtype=int), "same") == 7
    center = np.arange(len(run)) * HOP
    ids = np.flatnonzero(run & (center >= 576) & (center + 576 < len(y)))[::3]
    if len(ids) < 2:
        ids = np.flatnonzero(active & (center >= 576) & (center + 576 < len(y)))[::2]
        if len(ids) < 2:
            raise ValueError("Too few complete pitch windows")
    distribution = moments(y, center[ids], f0[ids])
    # One vote per utterance. Retain the phase relation separately from
    # the strength. A high value in both can indicate excessive buzz.
    focus = np.abs(distribution).mean(0)
    base = distribution[:, 1, 0]
    relation = np.conj(base[:, None]) * distribution[:, :, 0]
    normal = abs(relation).sum(0) + 1.0e-10
    phase = relation.sum(0) / normal
    return np.column_stack([focus, phase.real, phase.imag])


def compare(target, heard):
    if target.shape != heard.shape or target.ndim != 4 or target.shape[-2:] != (4, 4):
        raise ValueError("Expected paired voice, sentence, band and moment axes")
    if not np.isfinite(target).all() or not np.isfinite(heard).all():
        raise ValueError("Nonfinite response")
    # Mean absolute discrepancy of the sorted within-voice distributions,
    # equally weighted across bands and readers. Phase is diagnostic only.
    gap = np.abs(np.sort(target[:, :, :, :2], axis=1) - np.sort(heard[:, :, :, :2], axis=1))
    return {
        "gap": float(gap.mean()),
        "perBand": gap.mean((0, 1, 3)).tolist(),
        "perVoice": gap.mean((1, 2, 3)).tolist(),
        "first": heard[..., 0].mean(1).tolist(),
        "means": heard.mean((0, 1)).tolist(),
    }


def run(a):
    from calibration import NAMES as readers
    from calibration import aligned
    from corpus import read_samples
    from readings import digest, samples

    r = json.loads(a.reference.read_text())
    if r["split"] != a.split or list(readers) != r["readers"]:
        raise ValueError("Mismatched reference")
    players = {k: Path(v) for k, v in a.player}
    if len(players) != len(a.player) or set(players) - set(a.models):
        raise ValueError("Pin at most one player for a model")
    rows = r["items"][: a.limit or None]
    texts = [row["text"] for row in rows]
    recordings = dict(aligned(a.recordings, a.split))
    original = []
    for i in range(len(readers)):
        for row in rows:
            path = recordings[row["text"]][i]
            if digest(path) != row["audio"][i]:
                raise ValueError("Reference waveform changed")
            original.append(read_samples(path))

    def matrix(clips):
        return np.stack(list(map(measure, clips))).reshape(len(readers), len(rows), 4, 4)

    target = matrix(original)
    result = {
        "reference": digest(a.reference),
        "count": len(rows),
        "bands": NAMES,
        "recorded": compare(target, target),
        "models": {},
    }
    print("recorded", np.round(target[..., 0].mean((0, 1)), 3), flush=True)
    for name in a.models:
        model = a.bank / name / "voice.mjs"
        audio, timing = samples(model, {}, texts, "natural", player=players.get(name))
        item = compare(target, matrix(audio))
        result["models"][name] = dict(model=digest(model), pcm=timing["pcm"], **item)
        print(name, round(item["gap"], 5), np.round(np.array(item["means"])[:, 0], 3), flush=True)
    with a.out.open("x") as file:
        json.dump(result, file, allow_nan=False, indent=2)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("bank", "recordings", "reference", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--player", action="append", nargs=2, default=[])
    p.add_argument("--split", choices=("dev", "test"), default="dev")
    p.add_argument("--limit", type=int, default=24)
    p.add_argument("models", nargs="+")
    run(p.parse_args())
