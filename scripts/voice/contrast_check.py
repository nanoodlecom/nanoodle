"""Measure whether changing the direction changes the performance.

Same words, speaker, settings and player. Use pitch and level from the actual
audio. The measurements are directional checks, not an opinion of how much
emotion is appropriate for a line.
"""

import argparse
import json
from pathlib import Path

import numpy as np
import pyworld as pw
from naturalness import HIGH, HZ, piecewise
from readings import digest, samples
from scipy import signal
from scipy.ndimage import gaussian_filter1d

STATEMENTS = [
    "You made it",
    "We won",
    "It worked",
    "We are going home",
    "Look over here",
    "That was close",
    "There it is",
    "You found the old gate",
    "Here we go",
    "We have visitors",
    "We can do this",
    "They're on the way",
    "I see the lights",
    "The doors are closing",
    "I knew you could do it",
    "I can see the whole valley from up here",
    "There's a light in the window",
    "Run for the hills",
    "You have to push both buttons at once",
    "Keep moving",
]
KEYS = ["pitchST", "peakST", "rangeST", "riseST", "powerDB", "time"]


def trace(x):
    y = signal.sosfilt(HIGH, x.astype("d"))
    y /= max(1.0e-7, np.mean(y * y) ** 0.5)
    f, t = pw.dio(y, HZ, f0_floor=70, f0_ceil=425, frame_period=5)
    f = pw.stonemask(y, f, t, HZ)
    a = np.mean(piecewise(y, 320) ** 2, axis=1)
    voiced = np.flatnonzero((f > 70) & (f < 375) & (a > 0.05))
    if len(voiced) < 9:
        raise ValueError("Too few voiced frames to compare performances")
    active = np.flatnonzero(a > 0.006)
    course = gaussian_filter1d(12 * np.log2(np.interp(np.arange(len(t)), voiced, f[voiced])), 3.0)
    notes = course[voiced]
    q = np.percentile(notes, [10, 50, 90])
    end = np.median(notes[-9:]) - np.median(notes[:10])
    level = 10 * np.log10(a[active])
    stats = [q[1], q[2], q[2] - q[0], end, np.percentile(level, 85) - np.percentile(level, 15), len(x) / HZ]
    normal = np.interp(np.linspace(voiced[0], voiced[-1], 30), np.arange(len(t)), course)
    return np.r_[stats, normal]


def describe(a, b):
    if a.shape != b.shape or a.ndim != 3 or a.shape[2] != 36 or not np.isfinite([a, b]).all():
        raise ValueError("Expected corresponding speaker by prompt by measurement arrays")

    def summarize(first, last):
        delta = last - first
        shift = delta[:, :6]
        shift[:, 5] = 100 * (last[:, 5] / first[:, 5] - 1)
        rms = np.mean(delta[:, 6:] ** 2, axis=1) ** 0.5
        return {
            "n": len(last),
            "median": dict(zip(KEYS[:-1] + ["durationPercent"], np.median(shift, axis=0).tolist())),
            "higherPitch": int(sum(shift[:, 0] > 0)),
            "higherPeak": int(sum(shift[:, 1] > 0)),
            "wider": int(sum(shift[:, 2] > 0)),
            "faster": int(sum(shift[:, 5] < 0)),
            "identical": int(sum((rms < 1.0e-6) & (abs(shift[:, 5]) < 1.0e-6))),
            "near": int(sum((rms < 0.40) & (abs(shift[:, 5]) < 2.5))),
            "rmsST": float(np.median(rms)),
            "large": int(sum(rms > 5.5)),
        }

    return {
        "all": summarize(a.reshape(-1, 36), b.reshape(-1, 36)),
        "voices": [summarize(x, y) for x, y in zip(a, b)],
    }


def compare_clips(original, changed):
    arrays = [
        np.stack([list(map(trace, group)) for group in recordings]) for recordings in (original, changed)
    ]
    return describe(*arrays)


def run(a):
    readers = {k: Path(v) for k, v in a.player}
    out = {"lines": STATEMENTS, "models": {}}
    for model in a.models:
        path = a.bank / model / "voice.mjs"
        result = out["models"][model] = {"weights": digest(path), "contrasts": {}, "pcm": {}}
        for name in ["natural", "exclaim", "upbeat", "gentle"]:
            prompts = [line + ("!" if name == "exclaim" else ".") for line in STATEMENTS]
            clips, cost = samples(
                path, {}, prompts, "natural" if name == "exclaim" else name, player=readers.get(model)
            )
            result["pcm"][name] = cost["pcm"]
            x = np.stack([trace(y) for y in clips]).reshape(4, len(prompts), -1)
            if name == "natural":
                baseline = x
                continue
            report = result["contrasts"][name] = describe(baseline, x)
            d = report["all"]
            print(
                model,
                name,
                "peak up",
                d["higherPeak"],
                "wider",
                d["wider"],
                "faster",
                d["faster"],
                "similar",
                d["near"],
                "rmsST",
                round(d["rmsST"], 2),
                np.round(list(d["median"].values()), 2),
                flush=True,
            )
    with a.out.open("x") as f:
        json.dump(out, f, indent=2, allow_nan=False)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--bank", type=Path, required=True)
    p.add_argument("--player", nargs=2, action="append", default=[])
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("models", nargs="+")
    run(p.parse_args())
