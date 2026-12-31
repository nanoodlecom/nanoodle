"""Prepare aligned phrases for multi-speaker pretraining. Work in speaker order."""

import argparse
import os
import time
import zipfile
from pathlib import Path

import numpy as np
from librispeech import LABELS, PAIRS, archive
from phrases import FUNCTION, MEAS, STEPS, contour, inputs
from scipy.ndimage import gaussian_filter1d


def ranges(labels, words, duration):
    # Prefer to split up long utterances at natural pauses. Avoid clipping words.
    n = len(labels)
    edges = np.r_[0, np.where(words[1:] != words[:-1])[0] + 1, n]
    a = 0
    while a < n:
        b = n
        if a + 64 < n:
            edges_in = edges[(edges > a + 22) & (edges <= min(n - 16, a + 62))]
            if not len(edges_in):
                edges_in = np.array([a + 53])
            strength = (labels[edges_in - 1] == 0) * duration[edges_in - 1].clip(0.02, 0.22)
            b = edges_in[np.argmax(strength - 0.002 * np.abs(edges_in - a - 46))]
        if b - a >= 7:
            yield a, b
        a = b


def examples(d, grid):
    ends, ids, stress, audio = (d[k] for k in ["ends", "labels", "stress", "features"])
    audio = audio.astype("f")
    words = PAIRS.findall(grid.split('name = "phones"')[0])
    limits = np.array([float(e) for _, e, _ in words])
    starts = np.r_[0, ends[:-1]]
    duration = ends - starts
    voiced = audio[:, 0] > 65
    if voiced.sum() < 65:
        return [], []
    hz = audio[voiced, 0]
    pitch = 12 * np.log2(np.interp(np.arange(len(audio)), np.where(voiced)[0], hz) / 120)
    raw = np.column_stack(
        [
            gaussian_filter1d(pitch, 1.8),
            audio[:, 1].clip(-8.0, 0),
            voiced,
            audio[:, 2:9].clip(0, 1),
            audio[:, 9:].clip(-9.5, 2),
        ]
    )
    take = duration >= 0.009
    ids, stress, starts, duration, ends = (v[take] for v in (ids, stress, starts, duration, ends))
    wk = np.minimum(np.searchsorted(limits, (starts + ends) * 0.5), len(words) - 1)
    annotations = [
        (int(k), int(s), int(words[k][-1].lower() in FUNCTION)) if p else (-1, 0, 0)
        for k, s, p in zip(wk, stress, ids)
    ]
    times = (starts[:, None] + duration[:, None] * (np.arange(STEPS) + 0.5) / STEPS) * 200
    left = times.astype(int).clip(0, len(raw) - 2)
    part = (times - left).clip(0, 1)[..., None]
    targets = raw[left] * (1 - part) + raw[left + 1] * part
    examples = []
    for a, b in ranges(ids, wk, duration):
        offset = round(starts[a] * 200)
        end = round(ends[b - 1] * 200)
        delivery = contour({"features": audio[offset:end], "labels": ids[a:b], "ends": ends[a:b] - starts[a]})
        if delivery is None:
            continue
        x = inputs(ids[a:b], annotations[a:b], 0, delivery[0])
        y = np.column_stack(
            [
                np.where(ids[a:b], 1.0, 0.05),
                np.log(duration[a:b].clip(0.02, 0.32) / 0.08),
                targets[a:b].reshape(b - a, -1),
            ]
        ).astype("f")
        examples.append((x, y))
    return examples, hz[::5]


def pack(target, grid, names):
    rows, freqs, count = [], [], 0
    for filename in names:
        speaker, chapter, _ = filename.stem.split("-")
        g = grid.read(
            "train-clean-100/" + speaker + "/" + chapter + "/" + filename.stem + ".TextGrid"
        ).decode()
        with np.load(filename) as d:
            ex, hz = examples(d, g)
        rows.extend(ex)
        if len(ex):
            freqs.append(hz)
            count += 1
    if not rows:
        return
    hz = np.median(np.concatenate(freqs))
    shift = 12 * np.log2(hz / 120)
    x, y = [np.concatenate(v) for v in zip(*rows)]
    y[:, 2::MEAS] = np.clip(y[:, 2::MEAS] - shift, -10, 10) - x[:, -3:-2] * 6
    lengths = np.array([len(v) for v, _ in rows], dtype="i")
    if not np.isfinite(x).all() or not np.isfinite(y).all():
        raise ValueError(target)
    with target.with_suffix(".tmp").open("wb") as stream:
        np.savez(
            stream,
            names=[p.stem for p in names],
            used=count,
            hz=hz,
            x=x.astype("f2"),
            y=y.astype("f2"),
            n=lengths,
        )
    os.replace(target.with_suffix(".tmp"), target)
    return f"{count} clips, {len(x)} phones, {round(float(hz))} Hz"


def build(a):
    start = time.monotonic()
    a.out.mkdir(exist_ok=True, parents=True)
    chosen = set(a.select.read_text().split()) if a.select else None
    saved = 0
    with zipfile.ZipFile(archive(a.data, LABELS, False)) as grid:
        for folder in sorted(a.src.glob("*")):
            if chosen and folder.name not in chosen:
                continue
            files = sorted(folder.glob("*.npz"))
            if not files:
                continue
            target = a.out / (folder.name + ".npz")
            if target.exists():
                with np.load(target) as cache:
                    if list(cache["names"]) == [p.stem for p in files]:
                        continue
            result = pack(target, grid, files)
            saved += 1
            print(saved, folder.name, result, round(time.monotonic() - start, 1), "s", flush=True)
            if saved == a.stop:
                break


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for opt in ("data", "src", "out"):
        p.add_argument("--" + opt, type=Path, required=True)
    p.add_argument("--stop", type=int)
    p.add_argument("--select", type=Path)
    build(p.parse_args())
