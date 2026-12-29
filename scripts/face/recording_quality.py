"""Measure the effect of levels and steady noise using the served JS decoder.

Requires the LibriSpeech dev-clean cache built by librispeech.py. No training,
parameter selection or test-clean data is involved. Only aggregate counts,
scores and reader-level intervals are written to the report.
"""

import argparse
import hashlib
import io
import json
import subprocess
import tarfile
from collections import defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import soundfile as sf
from librispeech import archive

PER_READER = 6


def choose(cache):
    by_reader = defaultdict(list)
    offset = 0
    for key, words, frames in json.loads((cache / "references.json").read_text()):
        speaker = key.partition("-")[0]
        order = hashlib.sha256(("voice-qa-1|" + key).encode()).hexdigest()
        by_reader[speaker].append((order, key, words, frames, offset))
        offset += frames
    if len(by_reader) != 40 or min(map(len, by_reader.values())) < PER_READER:
        raise ValueError("Expected the dev-clean cache with all 40 readers.")
    selected = [row for k in sorted(by_reader) for row in sorted(by_reader[k])[:PER_READER]]
    return {key: (i, w, n, p) for i, (_, key, w, n, p) in enumerate(selected)}, offset


def stage(cache, data, work):
    selected, count = choose(cache)
    reference = np.load(cache / "y.npy", allow_pickle=False)
    if len(reference) != count:
        raise ValueError("Frame count does not match dev-clean.")
    idx = [None] * len(selected)
    with tarfile.open(archive(data, "dev-clean.tar.gz", False), "r|gz") as tar:
        for f in tar:
            key = Path(f.name).stem
            if key not in selected or not f.isfile() or not f.name.endswith(".flac"):
                continue
            i, words, n, start = selected[key]
            signal, rate = sf.read(io.BytesIO(tar.extractfile(f).read()), dtype="int16")
            if signal.ndim != 1 or rate != 16000 or (len(signal) + 159) // 160 != n:
                raise ValueError("Expected 16 kHz speech matching every dev-clean label.")
            signal.astype("<i2").tofile(work / f"{i}.s16")
            reference[start : start + n].astype("u1").tofile(work / f"{i}.u8")
            idx[i] = [i, words, n]
    if not all(idx):
        raise ValueError("A dev-clean voice was missing.")
    (work / "index.json").write_text(json.dumps(idx))


def decode(work, workers):
    script = Path(__file__).with_suffix(".mjs").resolve()

    def part(i):
        return json.loads(subprocess.check_output(["node", str(script), str(work), str(i), str(workers)]))

    with ThreadPoolExecutor(workers) as pool:
        rows = sorted((r for group in pool.map(part, range(workers)) for r in group), key=lambda r: r["id"])
    if [r["id"] for r in rows] != list(range(PER_READER * 40)):
        raise ValueError("One or more recording results were missing.")
    return rows


def measures(x):
    n, ok, actual, predicted, hits = np.moveaxis(x.astype(float), -1, 0)
    return np.stack((ok / n, 2 * hits / (predicted + actual)), axis=-1)


def report(rows):
    names = list(rows[0]["scores"])
    counts = np.array([[r["scores"][s] for s in names] for r in rows]).reshape(
        40, PER_READER, len(names), 2, 5
    )
    if not np.all(counts[:, :, :, 0, 0] == counts[:, :, :, 1, 0]):
        raise ValueError("The audio-only and guided tests used different denominators.")
    by_reader = counts.sum(axis=1)
    total = by_reader.sum(axis=0)
    scores = measures(total)
    # Paired cluster bootstrap. Keep each reader's recordings together.
    indices = np.random.default_rng(7713).integers(0, 40, size=(10000, 40))
    boot = measures(by_reader[indices].sum(axis=1))

    def rounded(value):
        return round(float(value), 5)

    results = {}
    for i, key in enumerate(names):
        row = {}
        for mode, name in enumerate(["audio", "guided"]):
            row[name] = {
                "speechAccuracy": rounded(scores[i, mode, 0]),
                "contactF1": rounded(scores[i, mode, 1]),
                "correct": int(total[i, mode, 1]),
                "predictedOnsets": int(total[i, mode, 3]),
                "matchedOnsets": int(total[i, mode, 4]),
            }
        row["gain"] = rounded(scores[i, 1, 0] - scores[i, 0, 0])
        row["CI"] = [rounded(v) for v in np.quantile(boot[:, i, 1, 0] - boot[:, i, 0, 0], [0.025, 0.975])]
        row["audioChange"] = rounded(scores[i, 0, 0] - scores[0, 0, 0])
        row["guidedChange"] = rounded(scores[i, 1, 0] - scores[0, 1, 0])
        results[key] = row
    return {
        "split": "dev-clean",
        "readers": 40,
        "utterances": len(rows),
        "allFrames": sum(r["n"] for r in rows),
        "speechFrames": int(total[0, 0, 0]),
        "mbpOnsets": int(total[0, 0, 2]),
        "conditions": results,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--root", type=Path, default=Path("face-runs"))
    p.add_argument("--data", type=Path, help="Folder containing dev-clean.tar.gz")
    p.add_argument("--jobs", type=int, default=2, choices=range(1, 9))
    args = p.parse_args()
    with TemporaryDirectory(prefix="recordings-") as tmp:
        stage(args.root / "dev-clean", args.data or args.root / "data/libri", Path(tmp))
        result = report(decode(Path(tmp), args.jobs))
    dest = args.root / "recording-dev-clean.json"
    dest.write_text(json.dumps(result, indent=2) + "\n")
    print(dest, "across", result["readers"], "readers")
