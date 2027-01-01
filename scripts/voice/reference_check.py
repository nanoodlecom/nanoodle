"""Run the two automatic quality checks on the original four readers.

Verify every recording against the reference hashes. Feed the original
16 kHz PCM to the same meters without trimming or loudness adjustment.
"""

import argparse
import json
from pathlib import Path

import numpy as np
from calibration import NAMES, aligned
from corpus import read_samples
from readings import digest, load
from score import isolated_lines


def run(a):
    ref = json.loads(a.reference.read_text())
    if ref["readers"] != list(NAMES):
        raise ValueError("Wrong speaker order")
    recordings = dict(aligned(a.recordings, ref["split"]))
    rows = ref["items"]
    mos = load(a.meters / "utmos.onnx")
    ctc = load(a.meters / "wav2vec/model.onnx")
    vocab = json.loads((a.meters / "wav2vec/vocab.json").read_text())
    per = []
    lookup = None
    if a.lexicon:
        from soundalikes import classes, collect

        lookup = classes(a.lexicon)
    for speaker, name in enumerate(NAMES):
        ratings = []
        reading = []
        for item in rows:
            text = item["text"]
            file = recordings[text][speaker]
            if digest(file) != item["audio"][speaker]:
                raise ValueError("Recording changed")
            signal = read_samples(file)
            ratings.append(mos.run(["mos"], {"wave": signal[None]})[0].item())
            reading.append((text, signal))
        counts = isolated_lines(ctc, vocab, reading, confidence=True)
        predictions = counts.pop("predictions")
        score = float(np.mean(ratings))
        print(name, round(score, 4), counts, flush=True)
        stats = {"mos": score, "ratings": ratings, "words": counts}
        if lookup:
            stats["soundalikes"] = collect(predictions, lookup)
        per.append(stats)
    total = {
        "mos": float(np.mean([r["mos"] for r in per])),
        "words": {
            k: sum(r["words"][k] for r in per) for k in ("edits", "words", "characterEdits", "letters")
        },
    }
    total["words"]["natsPerLetter"] = (
        sum(r["words"]["natsPerLetter"] * r["words"]["letters"] for r in per) / total["words"]["letters"]
    )
    if lookup:
        total["soundalikes"] = {k: sum(item["soundalikes"][k] for item in per) for k in per[0]["soundalikes"]}
    print(len(rows) * len(NAMES), total, flush=True)
    result = {
        "reference": digest(a.reference),
        "meters": {
            s: digest(a.meters / s) for s in ("utmos.onnx", "wav2vec/model.onnx", "wav2vec/vocab.json")
        },
        "perReader": per,
        "total": total,
    }
    with a.out.open("x") as f:
        json.dump(result, f, indent=2, allow_nan=False)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("recordings", "reference", "meters", "out"):
        p.add_argument("--" + k, type=Path, required=True)
    p.add_argument("--lexicon", type=Path)
    run(p.parse_args())
