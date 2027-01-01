"""Locate a natural break in a long line without leaving a one-word tail.

Use only word identities, lengths and function-word flags at inference.
The labels come from LibriSpeech inter-word times. Whole readers are held
out for this diagnostic within the training pool. The acoustic model can
have seen those readers. No waveform or transcript ships with the scorer.
"""

import argparse
import hashlib
import json
import zipfile
from collections import Counter
from pathlib import Path

import numpy as np
from corpus import split
from phrases import FUNCTION
from scipy import sparse
from scipy.optimize import minimize
from scipy.special import expit

RADIUS = 2
D = 2 * RADIUS
FIXED = D * 2 + 1


def observe(txt):
    from librispeech import PAIRS

    words, phones = txt.split('name = "phones"')
    data = [(float(s), float(e), v) for s, e, v in PAIRS.findall(words) if v]
    if split(" ".join(w for _, _, w in data)) != "train":
        raise ValueError("Expected training-only transcripts")
    if len(data) < 3:
        return None
    names = [v.lower() for _, _, v in data]
    starts, ends = np.array([(s, e) for s, e, _ in data]).T
    gaps = np.maximum(0.0, starts[1:] - ends[:-1])
    centers = np.array(
        [
            (0.5 * float(a) + 0.5 * float(b))
            for a, b, c in PAIRS.findall(phones)
            if c and c not in ("sp", "sil")
        ]
    )
    ix = np.searchsorted(ends, centers)
    if len(ix) and ix[-1] >= len(names):
        return None
    spans = np.bincount(ix, minlength=len(names))
    if min(spans) <= 0:
        return None
    return names, gaps, spans


def design(entries, vocab):
    """Each column group records one of the two words on each side."""
    n = sum(len(g) for _, g, _ in entries)
    offsets = np.full((n, D), -1, dtype=np.int32)
    dense = np.zeros((n, FIXED))
    dense[:, 0] = 1.0
    cursor = 0
    for words, gaps, _ in entries:
        ids = np.array([vocab.get(w, -1) for w in words])
        sizes = np.array([min(9, len(w)) / 9 for w in words])
        weak = np.array([w in FUNCTION for w in words])
        for j in range(D):
            start = j - (RADIUS - 1)
            lo = max(0, -start)
            hi = min(len(gaps), len(words) - start)
            if hi <= lo:
                continue
            out = slice(cursor + lo, cursor + hi)
            src = slice(lo + start, hi + start)
            offsets[out, j] = ids[src]
            dense[out, j + 1] = sizes[src]
            dense[out, D + j + 1] = weak[src]
        cursor += len(gaps)
    rows, columns = np.where(offsets >= 0)
    hot = sparse.csr_matrix(
        (np.ones(len(rows)), (rows, columns * len(vocab) + offsets[rows, columns])), shape=(n, D * len(vocab))
    )
    return sparse.hstack([dense, hot], format="csr"), np.concatenate([g for _, g, _ in entries])


def optimize(x, gaps, ridge):
    goal = (gaps >= 0.10).astype(float)

    def loss(weights):
        z = x @ weights
        prior = weights.copy()
        prior[0] = 0.0
        return (
            (np.logaddexp(0.0, z) - goal * z).sum() + 0.5 * ridge * (prior @ prior),
            x.T @ (expit(z) - goal) + ridge * prior,
        )

    init = np.zeros(x.shape[1])
    init[0] = -2.4
    opt = minimize(loss, init, method="L-BFGS-B", jac=True, options={"maxiter": 240, "ftol": 1.0e-10})
    if not opt.success:
        raise ArithmeticError(opt.message)
    return opt.x


def quantitative(entries, score, seconds, baseline):
    """Compare choosing the strongest nearby word gap with a length rule."""
    z = np.asarray(score)
    labels = seconds >= 0.10
    values = []
    at = 0
    for words, gaps, spans in entries:
        phones = spans.cumsum()
        if phones[-1] > 64:
            positions = phones[:-1]
            ids = np.flatnonzero((positions >= 23) & (positions <= 62) & (positions <= phones[-1] - 16))
            if len(ids) > 1:
                target = min(46, phones[-1] - 20)
                offset = np.abs(positions[ids] - target)
                pred = ids[np.argmax(z[at + ids] - 0.055 * offset)]
                values.append([gaps[ids[np.argmin(offset)]], gaps[pred], max(gaps[ids])])
        at += len(gaps)
    if at != len(z) or at != len(seconds) or len(values) < 2:
        raise ValueError("Need long held-out lines")
    vals = np.array(values)
    return {
        "boundaries": at,
        "longRows": len(values),
        "rate": float(labels.mean()),
        "brier": float(((expit(z) - labels) ** 2).mean()),
        "constant": float(((baseline - labels) ** 2).mean()),
        "longAt100ms": (vals >= 0.10).mean(0).round(5).tolist(),
        "meanCappedMS": (np.minimum(vals, 0.35).mean(0) * 1000).round(2).tolist(),
    }


def train(a):
    rows = [[], []]
    freq = Counter()
    sha = hashlib.sha256()
    speakers = a.select.read_text().split()
    if len(speakers) != len(set(speakers)) or len(speakers) < 8:
        raise ValueError("Select at least eight unique speakers")
    with zipfile.ZipFile(a.alignments) as archive:
        for i, who in enumerate(sorted(speakers)):
            dev = int(i % 8 == 7)
            files = sorted((a.data / who).glob("*.npz"))
            if not files:
                raise FileNotFoundError(who)
            for path in files:
                s, c, _ = path.stem.split("-")
                source = archive.read("/".join(["train-clean-100", s, c, path.stem + ".TextGrid"]))
                sha.update(hashlib.sha256(source).digest())
                result = observe(source.decode())
                if not result:
                    continue
                if not dev:
                    freq.update(result[0])
                rows[dev].append(result)
            if not (i + 1) % 50:
                print(i + 1, "readers", list(map(len, rows)), flush=True)
    names = [word for word, n in freq.most_common() if n >= 120 and word.replace("'", "").isalpha()][:320]
    x, gaps = design(rows[0], {w: i for i, w in enumerate(names)})
    weights = optimize(x, gaps, 10.0)
    baseline = (gaps >= 0.10).mean()
    report = {"training": quantitative(rows[0], x @ weights, gaps, baseline)}
    x, gaps = design(rows[1], {w: i for i, w in enumerate(names)})
    report.update(otherReaders=quantitative(rows[1], x @ weights, gaps, baseline))
    table = weights[FIXED:].reshape(D, len(names)).T.round(5).tolist()
    output = {
        "model": {"values": weights[:FIXED].round(5).tolist(), "words": dict(zip(names, table, strict=True))},
        "report": report,
        "trainingPool": sha.hexdigest(),
    }
    with a.out.open("x") as f:
        json.dump(output, f, allow_nan=False)
    print("word types", len(names), report, flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("data", "alignments", "select", "out"):
        p.add_argument("--" + name, type=Path, required=True)
    train(p.parse_args())
