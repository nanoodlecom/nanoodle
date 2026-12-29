"""Prepare USC-TIMIT EMA speech and sensor references for offline motion checks.

Read only the byte ranges containing the EMA files and the ZIP index.
Output is a private cache of per-sentence examples. Never ship this cache.
"""

import argparse
import csv
import hashlib
import io
import json
from pathlib import Path
import re
import shutil
import subprocess
from tempfile import TemporaryFile
from zipfile import ZipFile

import numpy as np
from scipy.io import loadmat
from scipy.signal import resample_poly

from corpus import HZ, INDEX

URL = "https://zenodo.org/records/19422914/files/USC-TIMIT.zip"
RANGES = [
    ("prefix", 0, 675488000, "86c5d79581a157cff4713709895418fc5c848600c3195faaffbe1c376c26b967"),
    ("directory", 8499299486, 1506587, "d81fa86540e9c14ff59fe959ba40cd8ad9a4d9807057a25ec1d8554f963b2698"),
]
SPLITS = {
    "train": (["M1", "F5"], 1, 300),
    "dev": (["M1", "F5"], 301, 380),
    "test": (["M3", "F1"], 381, 460),
}


def read_archive(f, data, fetch):
    # Preserve ZIP offsets with a temporary sparse file. Verify both byte
    # ranges before opening the archive. ZipFile also checks per-file CRCs.
    data.mkdir(exist_ok=True, parents=True)
    for name, start, count, sha in RANGES:
        path = data / name
        if fetch and not path.exists():
            tmp = data / (name + ".part")
            subprocess.run(
                [
                    "curl",
                    "-fLS",
                    "--retry",
                    "3",
                    "--range",
                    f"{start}-{start+count-1}",
                    "--max-filesize",
                    str(count),
                    "-o",
                    str(tmp),
                    URL,
                ],
                check=True,
            )
            tmp.replace(path)
        with path.open("rb") as src:
            if path.stat().st_size != count or hashlib.file_digest(src, "sha256").hexdigest() != sha:
                raise ValueError(f"Unexpected USC-TIMIT {name}. Check the Zenodo version and byte range.")
            f.seek(start)
            src.seek(0)
            shutil.copyfileobj(src, f)


def sensor_at(channels, k, time):
    c = channels[k]
    values = c["SIGNAL"]
    s = np.arange(len(values)) / c["SRATE"]
    return np.stack([np.interp(time, s, y, left=np.nan, right=np.nan) for y in values.T], axis=1)


def examples(z, speaker, first, last, blocks):
    root = "USC-TIMIT/EMA/Data/" + speaker + "/"
    prompts = z.read("USC-TIMIT/list_of_sentences.txt").decode("latin1").splitlines()
    lines = {int(k): v.strip() for k, v in (t.split(":", 1) for t in prompts if re.match(r"\d+ *:", t))}
    for i in range(first, last, 5):
        name = f"usctimit_ema_{speaker.lower()}_{i:03}_{i+4:03}"
        fields = loadmat(io.BytesIO(z.read(root + "mat/" + name + ".mat")), simplify_cells=True)[name]
        channels = {r["NAME"]: r for r in fields}
        wave = channels["AUDIO"]
        if wave["SRATE"] != 22050:
            raise ValueError("Unexpected sensor audio rate.")
        sound = resample_poly(wave["SIGNAL"], 320, 441).astype("<f4")
        # Compare complete uncut recordings, including pauses. No phone
        # boundaries are required to run the test. M3's transcript files
        # in this release are labelled MRI and may be from another session.
        if blocks:
            time = np.arange(0, len(sound), 160) / HZ
            separation = np.linalg.norm(sensor_at(channels, "UL", time) - sensor_at(channels, "LL", time), axis=1)
            yield i, " ".join(lines[j] for j in range(i, i + 5)), sound, None, separation, np.isfinite(separation)
            continue
        rowfile = z.read(root + "trans/" + name + ".trans").decode("latin1")
        rows = list(csv.reader(io.StringIO(rowfile)))
        # Use only the five prompts belonging to this file. A few files
        # have stray labels for the subsequent recording at their ends.
        for j in range(i, i + 5):
            phones = [
                (float(r[0]), float(r[1]), r[2]) for r in rows if r[5] == str(j) and r[2] not in ("sil", "sp")
            ]
            if not phones:
                continue
            start, stop = phones[0][0], phones[-1][1]
            if not 0.35 < stop - start < 12 or stop > len(sound) / HZ + 0.05:
                continue
            # Keep audio handles. Exclude the handles during fitting and scoring.
            a = max(0, round((start - 0.22) * 100))
            b = min(len(sound) // 160, round((stop + 0.22) * 100))
            time = np.arange(a, b) * 0.01
            pcm = sound[a * 160 : b * 160]
            if not np.all(np.isfinite(pcm)) or np.std(pcm) < 1e-4:
                continue

            # Three-dimensional sensor distance includes tissue and placement
            # offsets. Changes within a sentence are meaningful. Absolute
            # separation does not tell us when the lip surfaces touch.
            separation = np.linalg.norm(sensor_at(channels, "UL", time) - sensor_at(channels, "LL", time), axis=1)
            spoken = (time >= start) & (time < stop)
            valid = np.isfinite(separation) & spoken
            if valid.sum() < 0.90 * spoken.sum() or np.std(separation[valid]) < 1e-4:
                continue
            truth = np.zeros(len(time), dtype=np.uint8)
            for x, y, k in phones:
                truth[(time >= x) & (time < y)] = INDEX.get(k, 0)
            yield j, lines[j], pcm, truth, separation.astype("<f4"), valid


def prepare(z, out, split):
    root = out / "motion" / split
    root.mkdir(parents=True, exist_ok=True)
    speakers, first, last = SPLITS[split]
    blocks = root / "blocks"
    blocks.mkdir(exist_ok=True)
    counts = {}
    rows = []
    rows_block = []
    for speaker in speakers:
        if split != "train":
            for j, text, pcm, _, distance, valid in examples(z, speaker, first, last, True):
                key = f"{speaker}-{j:03d}"
                pcm.tofile(blocks / (key + ".pcm"))
                distance.astype("<f4").tofile(blocks / (key + ".ref"))
                rows_block.append([key, text])
        if split == "test":
            continue
        n = 0
        for j, text, pcm, phones, distance, valid in examples(z, speaker, first, last, False):
            key = f"{speaker}-{j:03d}"
            pcm.tofile(root / (key + ".pcm"))
            np.savez(root / (key + ".npz"), phones=phones, distance=distance, valid=valid)
            rows.append([key, text])
            n += 1
        counts[speaker] = n
    (root / "index.json").write_text(json.dumps(rows))
    (blocks / "index.json").write_text(json.dumps(rows_block))
    print(split, counts, "blocks", len(rows_block), flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data", type=Path, default=Path("face-runs/data/ema"))
    p.add_argument("--out", type=Path, default=Path("face-runs"))
    p.add_argument("--splits", nargs="+", choices=list(SPLITS), default=list(SPLITS))
    p.add_argument("--fetch", action="store_true")
    args = p.parse_args()
    with TemporaryFile() as f:
        read_archive(f, args.data, args.fetch)
        with ZipFile(f) as z:
            for s in args.splits:
                prepare(z, args.out, s)
