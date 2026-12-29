"""Build log-mel frames for LibriSpeech, using Lugosch's MFA phone intervals.

Read both archives in place. Only the training loader sees train-clean-100.
Never publish an archive, an utterance or the feature cache with the model.
"""

import argparse
import hashlib
import io
import json
from pathlib import Path
import re
import subprocess
import tarfile
from zipfile import ZipFile

import numpy as np
import soundfile as sf

from corpus import features, INDEX, HZ

LABELS = "librispeech_alignments.zip"
SPLITS = ("dev-clean", "test-clean", "train-clean-100")
PHONE = {**INDEX, "sp": 0, "": 0}
PAIRS = re.compile(r'xmin = ([.\d]+)\s+xmax = ([.\d]+)\s+text = "([^"]*)"')


def archive(folder, filename, fetch):
    path = folder / filename
    if fetch and not path.exists():
        host = (
            "https://zenodo.org/records/2619474/files/"
            if filename == LABELS
            else "https://www.openslr.org/resources/12/"
        )
        subprocess.run(["curl", "-fSL", "--retry", "3", "-o", str(path), host + filename], check=True)
    sums = Path(__file__).with_name("SHA256SUMS").read_text().splitlines()
    expected = {file: digest for digest, file in (row.split() for row in sums)}[filename]
    with path.open("rb") as src:
        if hashlib.file_digest(src, "sha256").hexdigest() != expected:
            raise ValueError(f"Unexpected checksum for {filename}")
    return path


def pair(text, flac):
    try:
        words, phones = text.split('name = "phones"')
    except ValueError:
        return
    spans = PAIRS.findall(phones)
    keys = [re.sub(r"[012]$", "", s.lower()) for _, _, s in spans]
    # Discard whole utterances with an unknown phone (e.g. spn). No guessing
    # or relabelling a word as silence. Evaluate on exactly the same filters.
    if not spans or any(k not in PHONE for k in keys):
        return
    prompt = " ".join(w for _, _, w in PAIRS.findall(words) if w)
    if not prompt:
        return
    labels = np.array([PHONE[k] for k in keys] + [0], dtype=np.uint8)
    ends = np.array([float(t) for _, t, _ in spans])
    samples, rate = sf.read(io.BytesIO(flac), dtype="float32")
    if samples.ndim != 1 or rate != HZ or abs(len(samples) / rate - ends[-1]) > 0.1 or (np.diff(ends) < 0).any():
        return
    x = features(samples)
    y = labels[np.searchsorted(ends, np.arange(len(x)) * 0.01, side="right")]
    padded = np.pad(samples, (200, 199))
    levels = np.sqrt(np.mean(np.lib.stride_tricks.sliding_window_view(padded, 400)[::160] ** 2, axis=1))
    return x, y, levels, prompt


def prepare(data, out, split, grids, fetch):
    folder = out / split
    folder.mkdir(exist_ok=True, parents=True)
    src = archive(data, split + ".tar.gz", fetch)
    x, y, level, lengths, prompts, names = [], [], [], [], [], []
    readers = set()
    frames = good = skipped = 0
    with tarfile.open(src, "r|gz") as tar:
        for entry in tar:
            if not entry.isfile() or not entry.name.endswith(".flac"):
                continue
            key = Path(entry.name).stem
            path = split + "/" + key.replace("-", "/", 2).rsplit("/", 1)[0] + "/" + key + ".TextGrid"
            try:
                text = grids.read(path).decode("utf-8")
            except KeyError:
                skipped += 1
                continue
            row = pair(text, tar.extractfile(entry).read())
            if not row:
                skipped += 1
                continue
            a, b, v, prompt = row
            x.append(a)
            y.append(b)
            lengths.append(len(b))
            level.append(v)
            prompts.append(prompt)
            names.append(key)
            readers.add(key.split("-")[0])
            good += 1
            frames += len(a)
            if good % 1000 == 0:
                print(split, good, skipped, len(readers), frames, flush=True)
    if good < (25000 if split == "train-clean-100" else 2200):
        raise ValueError(f"Too few matches ({good}). Check the audio and alignment versions.")
    # Float32 matches the decoder for measurement, fp16 saves RAM for training.
    np.save(folder / "x.npy", np.concatenate(x).astype(np.float16 if split == "train-clean-100" else np.float32))
    np.save(folder / "y.npy", np.concatenate(y))
    np.save(folder / "lengths.npy", lengths)
    if split != "train-clean-100":
        np.save(folder / "level.npy", np.concatenate(level))
        (folder / "references.json").write_text(json.dumps(list(zip(names, prompts, lengths))))
    stats = dict(split=split, speakers=len(readers), utterances=good, excluded=skipped, frames=frames)
    (folder / "index.json").write_text(json.dumps(stats, indent=2) + "\n")
    print(stats, flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data", type=Path, default=Path("face-runs/data/libri"))
    p.add_argument("--out", type=Path, default=Path("face-runs"))
    p.add_argument("--fetch", action="store_true")
    p.add_argument("--splits", nargs="+", choices=SPLITS, default=SPLITS)
    args = p.parse_args()
    args.data.mkdir(exist_ok=True, parents=True)
    with ZipFile(archive(args.data, LABELS, args.fetch)) as z:
        for name in args.splits:
            prepare(args.data, args.out, name, z, args.fetch)
