"""Measure question endings on the final *audio* with fixed words and speaker.

The game pairs test that punctuation affects pitch before the last voiced
sound ends. They are a functional check. A larger rise is not automatically
better. Optional recording summaries use only training material and group
by first word, since the ARCTIC transcripts often end questions with a dot.
"""

import argparse
import json
import re
from pathlib import Path

import numpy as np
import pyworld as pw
from naturalness import HIGH, HZ, piecewise
from readings import samples
from scipy import signal
from scipy.ndimage import gaussian_filter1d

PAIRS = [
    "Is that your ship",
    "Did anyone call",
    "Do you read me",
    "Is there a path back",
    "Can the captain hear us",
    "Did the last train leave",
    "Are we there yet",
    "Have you seen my keys",
    "Should we head for home",
    "Can we land the plane",
    "Would that help",
    "Is this where we turn",
]

INFORMATION = [
    "Where did you put it",
    "How can we get home",
    "When do we leave",
    "What happened to the crew",
    "Who gave you the map",
    "Why are they here",
]


def edge(x):
    """Relative terminal pitch and change over the final quarter second."""
    y = signal.sosfilt(HIGH, x.astype("d"))
    y /= max(1e-6, np.mean(y * y) ** 0.5)
    f0, t = pw.dio(y, HZ, f0_floor=70, f0_ceil=425, frame_period=5.0)
    f0 = pw.stonemask(y, f0, t, HZ)
    power = np.mean(piecewise(y, 320) ** 2, axis=1)
    v = np.flatnonzero((f0 > 72) & (f0 < 375) & (power > 0.045))
    if len(v) < 24:
        raise ValueError("Too few voiced frames for a boundary measurement")
    note = 12 * np.log2(np.interp(np.arange(len(t)), v, f0[v]))
    contour = gaussian_filter1d(note, 3.0)
    tail = np.median(contour[v[-9:]])
    prior = v[(v >= v[-1] - 56) & (v < v[-1] - 14)]
    if len(prior) < 4:
        prior = v[-24:-9]
    return np.array([tail - np.median(contour[v]), tail - np.median(contour[prior])])


def summary(values):
    x = np.asarray(values).reshape(-1, 2)
    med = np.median(x, axis=0)
    return {
        "n": len(x),
        "endST": float(med[0]),
        "changeST": float(med[1]),
        "raised": int((x[:, 1] > 0).sum()),
        "high": int((x[:, 0] > 5).sum()),
        "p10ST": float(np.percentile(x[:, 0], 10)),
        "p90ST": float(np.percentile(x[:, 0], 90)),
    }


def recordings(root):
    from calibration import NAMES
    from corpus import read_samples, split

    rows = {"auxiliary": [], "information": [], "other": []}
    for name in NAMES:
        folder = root / f"cmu_us_{name}_arctic"
        source = (folder / "etc/txt.done.data").read_text("latin1")
        for stem, text in re.findall(r'\(\s*(\w+)\s+"(.*)"\s*\)', source):
            path = folder / "wav" / (stem + ".wav")
            if split(text) != "train" or not path.is_file() or not 3 <= len(text.split()) <= 14:
                continue
            first = text.lower().split()[0]
            if first in [
                "will",
                "would",
                "shall",
                "should",
                "do",
                "did",
                "does",
                "have",
                "has",
                "had",
                "can",
                "could",
                "is",
                "are",
                "was",
                "were",
            ]:
                group = "auxiliary"
            elif first in ["what", "who", "whose", "which", "how", "why", "when", "where"]:
                group = "information"
            else:
                group = "other"
            try:
                row = edge(read_samples(path))
            except ValueError:
                continue
            rows[group].append(row)
    return {k: summary(v) for k, v in rows.items()}


def evaluate(voice, params):
    prompts = [v + "." for v in PAIRS] + [v + "?" for v in PAIRS + INFORMATION]
    clips, stats = samples(voice, params, prompts, "natural")
    x = np.stack([edge(v) for v in clips]).reshape(4, len(prompts), 2)
    plain, question, wh = np.split(x, [len(PAIRS), 2 * len(PAIRS)], axis=1)
    diff = question[:, :, 0] - plain[:, :, 0]
    return {
        "period": summary(plain),
        "question": summary(question),
        "information": summary(wh),
        "higher": int((diff > 0).sum()),
        "total": diff.size,
        "medianContrastST": float(np.median(diff)),
        "perVoice": np.median(diff, axis=1).tolist(),
        "pcm": stats["pcm"],
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--voice", type=Path, nargs="+")
    p.add_argument("--settings", type=Path)
    p.add_argument("--recordings", type=Path)
    p.add_argument("--out", type=Path, required=True)
    a = p.parse_args()
    if not (a.voice or a.recordings):
        p.error("Specify --voice or --recordings")
    result = {}
    if a.recordings:
        result["train"] = recordings(a.recordings)
        print("train", result["train"], flush=True)
    for v in a.voice or []:
        name = v.parent.name
        if name in result:
            raise ValueError("Use unique parent names")
        r = evaluate(v, json.loads(a.settings.read_text()) if a.settings else {})
        result[name] = r
        print(
            name,
            str(r["higher"]) + "/" + str(r["total"]),
            *[
                np.round([r[k]["endST"], r[k]["changeST"]], 2).tolist()
                for k in ("period", "question", "information")
            ],
            r["question"]["high"],
            flush=True,
        )
    with a.out.open("x") as f:
        json.dump(result, f, indent=2, allow_nan=False)
        f.write("\n")
