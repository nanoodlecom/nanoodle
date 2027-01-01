"""Fit a compact timing correction from measured boundaries of training phones.

Compare the audio labels to the actual English planner with its PG phrasing.
Require a contiguous match of at least three phones. Vowels and consonants
can use separate strengths without changing the caption or lip clock.
"""

import argparse
import hashlib
import json
import subprocess
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
from corpus import split
from phrases import CHARACTERS, PHONES, VOWELS
from scipy import sparse
from scipy.sparse.linalg import spsolve

COUNT = len(PHONES)
# Shared phones, reader-specific offsets, and the effects of the neighbors.
SIZES = [COUNT, 4 * COUNT, 2 * COUNT, 2 * COUNT, 2 * 4, 2 * 6]


def categories(speaker, phone, weak, stress, initial, final, prev, after):
    v = int(phone in VOWELS)
    return (
        phone,
        COUNT * speaker + phone,
        COUNT * v + prev,
        COUNT * v + after,
        4 * v + 2 * weak + stress,
        6 * v + (2 if prev == 0 else initial) + 3 * (1 if final else 0),
    )


def collect(path, model, parts):
    requests = []
    references = []
    for speaker, name in enumerate(CHARACTERS):
        for f in sorted((path / name).glob("*.npz")):
            with np.load(f, allow_pickle=False) as d:
                text = str(d["prompt"])
                part = split(text)
                if part not in parts:
                    continue
                durations = np.diff(np.r_[0.0, d["ends"]])
                valid = d["labels"] != 0
                requests.append([speaker, text])
                references.append((part, list(map(int, d["labels"][valid])), durations[valid]))
    if not requests:
        raise ValueError("No phone alignments")
    print(len(requests), "lines", flush=True)
    rows = subprocess.run(
        ["node", str(Path(__file__).with_name("timing_probe.mjs")), str(model)],
        input=json.dumps(requests).encode(),
        stdout=subprocess.PIPE,
        check=True,
    ).stdout.splitlines()
    groups = {k: [] for k in parts}
    for i, (query, reference, line) in enumerate(zip(requests, references, rows, strict=True)):
        part, phones, lengths = reference
        generated = json.loads(line)
        alignment = SequenceMatcher(None, phones, [r[0] for r in generated], autojunk=False)
        for j, k, n in alignment.get_matching_blocks():
            if n < 3:
                continue
            for p in range(n):
                label, micros, *context = generated[k + p]
                if not 0.014 <= lengths[j + p] <= 0.34:
                    continue
                slot = categories(query[0], label, *context)
                groups[part].append([i, int(label in VOWELS), micros * 1e-6, lengths[j + p], *slot])
    return {part: np.asarray(group) for part, group in groups.items()}


def design(group):
    slots = group[:, 4:].astype(int)
    if np.any(slots < 0) or np.any(slots >= SIZES):
        raise ValueError("Unexpected phone category")
    idx = slots + np.cumsum(SIZES) - SIZES
    return sparse.csr_matrix(
        (np.ones(idx.size), idx.ravel(), np.arange(0, idx.size + 1, len(SIZES))),
        shape=(len(group), sum(SIZES)),
    )


def fit(train):
    x = design(train)
    y = np.log(train[:, 3] / train[:, 2]).clip(-0.65, 0.65)
    # Penalize uncommon reader by phone offsets more heavily. The small
    # positive bias converts geometric durations to nearer the arithmetic mean.
    cost = sparse.diags(np.repeat([40.0, 142.0, 68.0, 68.0, 25.0, 25.0], SIZES))
    w = spsolve(x.T @ x + cost, x.T @ y)
    w[:COUNT] += min(0.046, 0.5 * np.mean((x @ w - y) ** 2))
    if not np.isfinite(w).all():
        raise ValueError("Timing model failed")
    return np.round(w.clip(-0.3, 0.3) * 1000).astype(int)


def evaluate(group, w):
    pred = group[:, 2]
    target = group[:, 3]
    delta = (design(group) @ w / 1000.0).clip(-0.28, 0.28)

    def errors(value):
        gaps = 1000.0 * (value - target)
        speech = np.bincount(group[:, 0].astype(int), weights=gaps)
        return {
            "ms": round(float(abs(gaps).mean()), 4),
            "utteranceMS": round(float(abs(speech[np.unique(group[:, 0].astype(int))]).mean()), 3),
            "ratio": round(float(value.sum() / target.sum()), 5),
        }

    return {
        "phones": len(group),
        "lines": len(np.unique(group[:, 0])),
        "original": errors(pred),
        "calibrated": errors(pred * np.exp(delta)),
    }


def train(a):
    data = collect(a.data, a.voice, ("train", "dev"))
    w = fit(data["train"])
    model = [row.tolist() for row in np.split(w, np.cumsum(SIZES)[:-1])]
    stats = {k: evaluate(v, w) for k, v in data.items()}
    stats["planner"] = hashlib.sha256(a.voice.read_bytes()).hexdigest()
    print(stats, flush=True)
    with a.out.open("x") as file:
        json.dump({"model": model, "fit": stats}, file, allow_nan=False, separators=(",", ":"))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("data", "voice", "out"):
        p.add_argument("--" + k, type=Path, required=True)
    train(p.parse_args())
