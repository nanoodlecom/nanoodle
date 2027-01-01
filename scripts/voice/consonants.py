"""Where does the apparent hiss come from?

Measure absolute band power on the same consonants in the same words. A
large treble-to-bass ratio can mean too little low-frequency energy. The
middle half of each sound minimizes contamination from nearby vowels.
Durations depend on the phone alignments, which differ between reference
and player. Report matched counts, loudness and tilt together.
"""

import argparse
import json
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
from beats import annotate
from calibration import NAMES, aligned
from corpus import read_samples
from naturalness import HIGH, HZ
from phrases import PHONES, VOWELS, read_lexicon
from phrasing_check import samples
from readings import digest, runtime
from scipy import signal

GROUPS = {
    "s": {"s"},
    "sh": {"sh", "ch"},
    "z": {"z", "zh", "jh"},
    "air": {"th", "f", "hh"},
    "voiced": {"v", "dh"},
    "stop": {"t", "k", "p"},
    "vowel": {PHONES[p] for p in VOWELS},
}
KEYS = ("durationMS", "lowDB", "midDB", "highDB", "totalDB", "tiltDB", "peakHz")


def segments(wave, labels):
    x = signal.sosfilt(HIGH, np.asarray(wave, dtype="d"))
    level = np.mean(x * x)
    if not np.isfinite(level) or level < 1.0e-12:
        raise ValueError("Expected audible speech")
    x /= np.sqrt(level)
    # Power relative to the RMS of the whole reading. Use the same window
    # and frequency ranges as consonantDB, summing rather than averaging.
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, (256, 256)), 512)[::80]
    w = np.hanning(512)
    power = np.abs(np.fft.rfft(frames * w, axis=1)) ** 2 * (2.0 / 512 / np.sum(w * w))
    bands = np.stack([power[:, a:b].sum(1) for a, b in [(3, 32), (32, 100), (100, 232), (3, 232)]], 1)
    logs = 10 * np.log10(bands.clip(1.0e-9))
    keys = []
    values = []
    for phone, _, _, word, start, end in labels:
        name = PHONES[phone]
        if name == "pau" or end <= start:
            continue
        # Include even the shortest phones in correspondence.
        keys.append((word.lower(), name))
        if end - start < 0.018:
            values.append(None)
            continue
        lo, hi = np.rint((start + (end - start) * np.array([0.25, 0.75])) * HZ / 80).astype(int)
        if lo < 0 or hi >= len(logs):
            raise ValueError("Alignment outside the recording")
        low, mid, high, whole = np.median(logs[lo : hi + 1], axis=0)
        spectrum = power[lo : hi + 1, 32:232].mean(0)
        peak = (32 + np.argmax(spectrum)) * HZ / 512
        values.append([1000 * (end - start), low, mid, high, whole, high - low, peak])
    return keys, values


def matches(reference, other):
    a, _ = reference
    b, values = other
    return {
        i + k: values[j + k]
        for i, j, n in SequenceMatcher(None, a, b, autojunk=False).get_matching_blocks()
        for k in range(n)
        if values[j + k] is not None
    }


def compare(columns):
    if len(columns) < 2 or not columns[0]:
        raise ValueError("Compare at least one model to recordings")
    rows = {key: [] for key in GROUPS}
    for ref, *generated in zip(*columns, strict=True):
        maps = [matches(ref, other) for other in [ref, *generated]]
        for i in sorted(set.intersection(*(set(m) for m in maps))):
            name = ref[0][i][1]
            for key, phones in GROUPS.items():
                if name in phones:
                    rows[key].append([m[i] for m in maps])
    result = {}
    for key, entries in rows.items():
        if not entries:
            continue
        x = np.asarray(entries)
        quantiles = np.quantile(x, [0.25, 0.5, 0.75], axis=0)
        result[key] = {
            "count": len(x),
            "median": quantiles[1].round(4).tolist(),
            "delta": np.median(x - x[:, :1], axis=0).round(4).tolist(),
            "iqr": (quantiles[2] - quantiles[0]).round(4).tolist(),
        }
    return result


def run(a):
    ref = json.loads(a.reference.read_bytes())
    if ref["split"] == "dev" and a.fold in ("search", "qualification"):
        start = 0 if a.fold == "search" else 24
        rows = ref["items"][start : start + 24]
    elif ref["split"] == "test" and a.fold == "audit":
        rows = ref["items"]
    else:
        raise ValueError("Use a separate fixed evaluation for the audit")
    files = dict(aligned(a.recordings, ref["split"]))
    prompts = [(row["text"], files[row["text"]]) for row in rows]
    lex = read_lexicon(a.lexicon)
    players = {k: Path(v) for k, v in a.player}
    if set(players) - set(a.models) or len(set(a.models)) != len(a.models) or "recorded" in a.models:
        raise ValueError("Use unique model names and supply only relevant player overrides")
    real = []
    for i in range(len(NAMES)):
        for row, (text, paths) in zip(rows, prompts, strict=True):
            path = paths[i]
            labels, h = annotate(text, path, lex)
            if h != row["labels"][i] or digest(path) != row["audio"][i]:
                raise ValueError("Inputs no longer match the calibration")
            real.append(segments(read_samples(path), labels))
    groups = [real]
    provenance = {}
    for name in a.models:
        model = a.bank / name / "voice.mjs"
        groups.append([segments(y, z) for y, z in samples(prompts, model, {}, players.get(name))])
        provenance[name] = {"voice": digest(model), "player": runtime(players.get(name))}
        print(name, len(groups[-1]), "readings", flush=True)
    n = len(rows)
    result = {
        "reference": digest(a.reference),
        "fold": a.fold,
        "lexicon": digest(a.lexicon),
        "models": ["recorded", *a.models],
        "files": provenance,
        "features": KEYS,
        "all": compare(groups),
        "byVoice": [compare([x[j * n : (j + 1) * n] for x in groups]) for j in range(4)],
    }
    with a.out.open("x") as f:
        json.dump(result, f, allow_nan=False, indent=2)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for arg in ("recordings", "reference", "bank", "lexicon", "out"):
        p.add_argument("--" + arg, type=Path, required=True)
    p.add_argument("--models", nargs="+", required=True)
    p.add_argument("--player", nargs=2, action="append", default=[])
    p.add_argument("--fold", choices=["search", "qualification", "audit"], default="search")
    run(p.parse_args())
