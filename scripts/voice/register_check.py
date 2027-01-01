"""Voice register between sentences. Measure each person's own pitch spread.

Intonation within each utterance is covered by naturalness.py. Here we
ask whether the typical note changes between readings. Removing a single
constant per person avoids rewarding an exact copy of the reader's pitch.
"""

import argparse
import json
from pathlib import Path

import numpy as np
from calibration import aligned
from contrast_check import trace
from corpus import read_samples
from readings import digest, samples


def profiles(traces):
    rows = np.asarray(traces)
    if rows.ndim != 3 or rows.shape[-1] != 36 or rows.shape[1] < 10 or not np.isfinite(rows).all():
        raise ValueError("Need at least ten finite contours per character")
    f = rows[:, :, 0]
    # Centre across lines without forcing their spreads to agree.
    median = np.median(f, axis=1)
    relative = f - median[:, None]
    spread = np.percentile(relative, 90, axis=1) - np.percentile(relative, 10, axis=1)
    return {
        "readings": len(f[0]),
        "Hz": np.exp2(median / 12).round(3).tolist(),
        "rangeST": spread.tolist(),
        "iqrST": (np.percentile(relative, 75, axis=1) - np.percentile(relative, 25, axis=1)).tolist(),
        "withinST": np.median(rows[:, :, 2], axis=1).tolist(),
        "relativeST": relative.tolist(),
    }


def compare(real, other):
    a, b = (np.array(row["relativeST"]) for row in (real, other))
    if a.shape != b.shape:
        raise ValueError("Mismatched prompts")
    per = np.abs(np.sort(a, axis=1) - np.sort(b, axis=1)).mean(1)
    return {"distanceST": per.tolist(), "meanST": float(per.mean())}


def run(a):
    entries = aligned(a.recordings, a.split)
    selected = {r["text"]: r for r in json.loads(a.reference.read_bytes())["items"]}
    entries = [row for row in entries if row[0] in selected][: a.limit or None]
    for text, paths in entries:
        if [digest(p) for p in paths] != selected[text]["audio"]:
            raise ValueError("Use recordings matching your calibration")
    waves = [[read_samples(row[1][i]) for row in entries] for i in range(4)]
    truth = profiles([[trace(wav) for wav in row] for row in waves])
    print("recorded", np.round(truth["rangeST"], 2), np.round(truth["withinST"], 2), flush=True)
    result = {"reference": digest(a.reference), "source": truth, "models": {}}
    readers = {label: Path(path) for label, path in a.player}
    for model in a.models:
        path = a.bank / model / "voice.mjs"
        clips, stats = samples(path, {}, [row[0] for row in entries], "natural", player=readers.get(model))
        heard = profiles(np.stack([trace(v) for v in clips]).reshape(4, len(entries), 36))
        difference = compare(truth, heard)
        print(
            model,
            np.round(heard["rangeST"], 2),
            np.round(heard["withinST"], 2),
            round(difference["meanST"], 3),
            flush=True,
        )
        result["models"][model] = dict(weights=digest(path), pcm=stats["pcm"], **heard, **difference)
    with a.out.open("x") as f:
        json.dump(result, f, indent=2, allow_nan=False)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("reference", "recordings", "bank", "out"):
        p.add_argument("--" + k, required=True, type=Path)
    p.add_argument("--player", action="append", nargs=2, default=[])
    p.add_argument("--split", choices=["dev", "test"], default="dev")
    p.add_argument("--limit", default=24, type=int)
    p.add_argument("models", nargs="+")
    run(p.parse_args())
