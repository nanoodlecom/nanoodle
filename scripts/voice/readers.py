"""Prepare stress-aligned data for supervised filter pretraining."""

import argparse
import io
import os
import tarfile
import time
import zipfile
from collections import Counter, deque
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
import soundfile as sf
from corpus import split
from extract import PHONES, measure_speech
from librispeech import LABELS, PAIRS, archive


def convert(job):
    data, txt, where = job
    if 'name = "phones"' not in txt:
        return "missing", 0.0
    a, b = txt.split('name = "phones"')
    spans = PAIRS.findall(b)
    prompt = " ".join(w for _, _, w in PAIRS.findall(a) if w)
    if not spans or not prompt:
        return "missing", 0.0
    # Keep the held-out ARCTIC prompts out of pretraining, too.
    if split(prompt) != "train":
        return "hold", 0.0
    ids = []
    stress = []
    for _, _, p in spans:
        p = p.lower()
        k = "pau" if p in ("", "sp", "sil") else "ax" if p == "ah0" else p.rstrip("012")
        if k not in PHONES:
            return "unknown", 0.0
        ids.append(PHONES.index(k))
        stress.append(int(p[-1]) if p and p[-1].isdigit() else 0)
    ends = np.array([float(t) for _, t, _ in spans])
    audio, rate = sf.read(io.BytesIO(data), dtype="float64")
    if (
        rate != 16000
        or audio.ndim != 1
        or abs(len(audio) / rate - ends[-1]) > 0.10
        or np.any(np.diff(ends) < 0)
    ):
        return "invalid", 0.0
    measured = measure_speech(audio)
    if isinstance(measured, str):
        return "silent", 0.0
    x = measured[0]
    if not np.isfinite(x).all():
        return "invalid", 0.0
    with where.with_suffix(".tmp").open("wb") as f:
        np.savez(
            f,
            prompt=prompt,
            labels=np.array(ids, dtype="u1"),
            ends=ends,
            stress=np.array(stress, dtype="u1"),
            features=x.astype("f2"),
        )
    os.replace(where.with_suffix(".tmp"), where)
    return "done", ends[-1]


def build(args):
    start = time.monotonic()
    base = "train-clean-100"
    z = archive(args.data, LABELS, False)
    speech = archive(args.data, base + ".tar.gz", False)
    print("Archives verified", flush=True)
    args.out.mkdir(exist_ok=True, parents=True)
    chosen = set(args.select.read_text().split()) if args.select else None
    events = Counter()
    t = 0.0
    todo = deque()

    def finish():
        nonlocal t
        kind, seconds = todo.popleft().result()
        events[kind] += 1
        t += seconds

    with (
        zipfile.ZipFile(z) as grid,
        tarfile.open(speech, "r|gz") as tar,
        ProcessPoolExecutor(max_workers=args.workers) as pool,
    ):
        handled = 0
        for rec in tar:
            if not rec.isfile() or not rec.name.endswith(".flac"):
                continue
            name = Path(rec.name).stem
            folder = args.out / name.split("-")[0]
            if args.select and folder.name not in chosen:
                continue
            target = folder / (name + ".npz")
            if target.exists():
                events["cache"] += 1
                continue
            path = base + "/" + name.replace("-", "/", 2).rsplit("/", 1)[0] + "/" + name + ".TextGrid"
            if path not in grid.NameToInfo:
                events["absent"] += 1
                continue
            folder.mkdir(exist_ok=True)
            todo.append(pool.submit(convert, (tar.extractfile(rec).read(), grid.read(path).decode(), target)))
            if len(todo) > args.workers * 4:
                finish()
            handled += 1
            if handled % 400 == 0 or handled in (15, 100):
                print(
                    handled,
                    dict(events),
                    round(t / 3600, 2),
                    "h",
                    round(time.monotonic() - start, 1),
                    "s",
                    flush=True,
                )
            if args.stop and handled >= args.stop:
                break
        while todo:
            finish()
    print("Complete", dict(events), round(t / 3600, 2), "h", round(time.monotonic() - start, 1), "s")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--data", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    parser.add_argument("--workers", type=int, default=2)
    parser.add_argument("--stop", type=int)
    parser.add_argument("--select", type=Path)
    args = parser.parse_args()
    build(args)
