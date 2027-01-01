"""Check the timing and prominence of vowels against speech alignments.

Read level and pitch from the actual 16 kHz samples. The apparent length of
a phone depends on the aligner. Use this as a timing diagnostic and listen
to the corresponding clips before drawing conclusions about intelligibility.
"""

import argparse
import json
import os
import re
import subprocess
from pathlib import Path

import numpy as np
import pyworld as pw
from calibration import NAMES, aligned
from corpus import read_samples
from naturalness import HIGH, HZ, piecewise
from phrases import FUNCTION, VOWELS, label_words, read_lexicon
from scipy import signal
from scipy.ndimage import gaussian_filter1d


def recordings(entries, data, lex):
    for who in range(4):
        for text, paths in entries:
            path = paths[who]
            with np.load(data / NAMES[who] / (path.stem + ".npz")) as d:
                labels = d["labels"]
                ends = d["ends"]
                words = re.findall("[a-z]+(?:'[a-z]+)*", text.lower())
                annotations = label_words(text, labels, lex)
                row = [
                    [p, i, stress, words[i], s, t]
                    for p, (i, stress, _), s, t in zip(labels, annotations, np.r_[0.0, ends[:-1]], ends)
                    if p and t - s > 0.009
                ]
                yield read_samples(path), row


def samples(entries, voice, params, player=None):
    body = {
        "parameters": params,
        "texts": [row[0] for row in entries],
        "delivery": "natural",
        "alignment": True,
    }
    res = subprocess.run(
        ["node", str(Path(__file__).with_name("reading.mjs")), str(voice)],
        input=json.dumps(body).encode(),
        stdout=subprocess.PIPE,
        check=True,
        env=dict(os.environ, NANOODLE_JS=str(player.resolve())) if player else None,
    ).stdout
    stats, pcm = res.split(b"\n", 1)
    off = 0
    for count, ms, labels in json.loads(stats):
        yield np.frombuffer(pcm, offset=off, count=count, dtype="<i2").astype("d") / 32768, labels
        off += count * 2
    if off != len(pcm):
        raise ValueError("Mismatched PCM length")


def collect(wave, labels):
    y = signal.sosfilt(HIGH, wave.astype("d"))
    y /= max(1e-6, np.mean(y * y) ** 0.5)
    f, t = pw.dio(y, HZ, f0_floor=70, f0_ceil=425, frame_period=5.0)
    f = pw.stonemask(y, f, t, HZ)
    rms = 10 * np.log10(np.maximum(1.0e-8, np.mean(piecewise(y, 320) ** 2, axis=1)))
    v = np.flatnonzero((f > 72) & (f < 375) & (rms > -14))
    if not len(v):
        raise ValueError("Missing voiced speech")
    note = 12 * np.log2(np.interp(np.arange(len(f)), v, f[v]))
    contour = gaussian_filter1d(note, 3.0) - np.median(note[v])
    vowels = [r for r in labels if r[0] in VOWELS]
    if len(vowels) < 3:
        return np.empty((0, 8))
    result = []
    for j, (_, i, stress, word, start, end) in enumerate(vowels):
        length = end - start
        lo, hi = np.searchsorted(t, [start, end])
        if lo >= hi:
            continue
        middle = round((lo + hi) / 2)
        middle = min(middle, len(note) - 1)
        strength = 0 if word in FUNCTION else 2 if stress == 1 else 1
        result.append(
            [
                strength,
                j == 0,
                j == len(vowels) - 1,
                1000 * length,
                contour[middle],
                contour[hi - 1] - contour[lo],
                np.percentile(rms[lo:hi], 75),
                i,
            ]
        )
    return np.array(result).reshape(-1, 8)


def summarize(readings, count):
    data = []
    for wav, labels in readings:
        data.append(collect(wav, labels))
    if len(data) != count * 4:
        raise ValueError("Missing readings")

    def group(lines):
        # Compute phrase-to-phrase movement only within individual lines.
        full = np.vstack(lines)
        middle = full[(full[:, 1] == 0) & (full[:, 2] == 0)]
        strong = middle[middle[:, 0] == 2]
        weak = middle[middle[:, 0] == 0]
        final = full[full[:, 2] == 1]
        if min(map(len, [middle, weak, strong, final])) < 2:
            raise ValueError("Insufficient words")
        diffs = np.concatenate([np.abs(np.diff(line, axis=0)) for line in lines if len(line) > 1])
        boundary = diffs[diffs[:, -1] > 0]
        all_durations = np.concatenate(
            [
                np.abs(np.diff(line[:, 3])) / ((line[1:, 3] + line[:-1, 3]) * 0.5)
                for line in lines
                if len(line) > 1
            ]
        )
        result = {
            "vowels": len(full),
            "weakMS": np.median(weak[:, 3]),
            "strongMS": np.median(strong[:, 3]),
            "finalMS": np.median(final[:, 3]),
            "durationCV": middle[:, 3].std() / middle[:, 3].mean(),
            "relativeDuration": all_durations.mean(),
            "riseST": np.median(abs(middle[:, 5])),
            "finalFallST": -np.median(final[:, 5]),
            "boundaryST": np.median(boundary[:, 4]),
            "boundaryDB": np.median(boundary[:, 6]),
            "accentST": np.median(strong[:, 4]) - np.median(weak[:, 4]),
            "accentDB": np.median(strong[:, 6]) - np.median(weak[:, 6]),
            "pitchSpreadST": np.std(middle[:, 4]),
            "levelSpreadDB": np.std(middle[:, 6]),
        }
        return {k: round(float(v), 4) for k, v in result.items()}

    return {"cast": group(data), "speaker": [group(data[i * count : i * count + count]) for i in range(4)]}


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--recordings", type=Path, required=True)
    p.add_argument("--reference", type=Path, required=True)
    p.add_argument("--data", type=Path, required=True)
    p.add_argument("--lexicon", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--voice", type=Path, nargs="+", required=True)
    p.add_argument("--settings", type=Path)
    args = p.parse_args()
    ref = json.loads(args.reference.read_text())
    if ref["split"] != "dev":
        raise ValueError("Use development data")
    corpus = dict(aligned(args.recordings, "dev"))
    texts = [row["text"] for row in ref["items"][:24]]
    entries = [(t, corpus[t]) for t in texts]
    values = {"recorded": summarize(recordings(entries, args.data, read_lexicon(args.lexicon)), len(entries))}
    print("recorded", values["recorded"]["cast"], flush=True)
    for path in args.voice:
        settings = json.loads(args.settings.read_text()) if args.settings else {}
        case = path.parent.name
        if case in values:
            raise ValueError("Duplicate model name")
        values[case] = summarize(samples(entries, path, settings), len(entries))
        print(case, values[case]["cast"], flush=True)
    with args.out.open("x") as file:
        json.dump(values, file, indent=2, allow_nan=False)
        file.write("\n")
