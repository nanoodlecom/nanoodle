"""Predict whether a comma warrants a breath using actual word alignments.

The predictor is deterministic. Each uninterrupted phrase still receives
one whole ParticleGAN take. No new audio or sampled variables are added.
"""

import argparse
import itertools
import json
import re
from pathlib import Path

import numpy as np
from corpus import read_samples, split
from phrases import CHARACTERS, FUNCTION, PHONES, VOWELS, label_words, read_lexicon
from scipy.optimize import minimize
from scipy.special import expit

TOKEN = re.compile(r"[a-z]+(?:'[a-z]+)*")
AFTER = {"and", "but", "so", "or", "yet", "for", "nor", "then"}
SUBORDINATE = {
    "who",
    "where",
    "that",
    "how",
    "when",
    "which",
    "while",
    "as",
    "if",
    "whose",
    "unless",
    "because",
}
OPENERS = {"oh", "well", "now", "yes", "no", "please", "why", "wait", "hey", "look", "here", "come", "stop"}
SONORANT = {"m", "n", "ng", "l", "r", "w", "y"}


def features(who, n, a, b, count, left, right, prev, after, end):
    return [
        *[float(k == who) for k in range(4)],
        min(a, 6) / 6.0,
        min(b, 6) / 6.0,
        min(n, 12) / 12.0,
        min(count, 3) / 3.0,
        int(a == 1),
        int(b == 1),
        int(a <= 2),
        int(b <= 2),
        int(left in OPENERS),
        int(left in FUNCTION),
        int(right in FUNCTION),
        int(right in AFTER),
        int(right in SUBORDINATE),
        int(PHONES.index(prev) in VOWELS),
        int(prev in SONORANT),
        int(PHONES.index(after) in VOWELS),
        int(after in SONORANT),
        int(prev == after),
        int(end == 0),
        int(end == 1),
    ]


def quiet(wave, left, right):
    """Longest low-energy interval near the aligned word boundary, in seconds."""
    hz = 16000
    # 10ms windows every 5ms. Allow for a breath marked as part of a
    # neighbouring phone by the aligner, especially before a quiet stop.
    start = max(0, round(hz * (left - 0.12)))
    end = min(len(wave), round(hz * (right + 0.12)))
    if end - start < 160:
        return 0.0
    x = np.asarray(wave, dtype="d")
    power = np.mean(x * x)
    blocks = np.lib.stride_tricks.sliding_window_view(x[start:end], 160)[::80]
    silent = np.mean(blocks * blocks, 1) < power * 0.01
    edges = np.flatnonzero(np.diff(np.r_[0, silent, 0]))
    return float((edges[1::2] - edges[::2]).max(initial=0)) * 0.005


def phrases(d, who, lex, path=None):
    prompt = str(d["prompt"]).lower().replace("’", "'")
    tokens = list(TOKEN.finditer(prompt))
    marks = [prompt[a.end() : b.start()] for a, b in itertools.pairwise(tokens)]
    if not any("," in t for t in marks):
        return
    if any(re.search(r"[!?;.]", m) for m in marks):
        return
    labels = d["labels"].astype(int)
    ends = d["ends"]
    tags = label_words(prompt, labels, lex)
    limits = [-1, *[i for i, s in enumerate(marks) if "," in s], len(tokens) - 1]
    audio = read_samples(path) if path is not None else None
    for j, boundary in enumerate(limits[1:-1], 1):
        before = [i for i, t in enumerate(tags) if t[0] == boundary]
        after = [i for i, t in enumerate(tags) if t[0] == boundary + 1]
        if not before or not after:
            continue
        i, k = before[-1], after[0]
        if i >= k or any(labels[i + 1 : k]):
            continue
        gap = float(ends[k - 1] - ends[i])
        if gap < 0 or gap > 1.5:
            continue
        left, right = tokens[boundary][0], tokens[boundary + 1][0]
        feat = features(
            who,
            len(tokens),
            boundary - limits[j - 1],
            limits[j + 1] - boundary,
            len(limits) - 2,
            left,
            right,
            PHONES[labels[i]],
            PHONES[labels[k]],
            len(tokens) - boundary - 2,
        )
        yield boundary, feat, (gap if audio is None else quiet(audio, ends[i], ends[k - 1]))


def collect(a):
    lex = read_lexicon(a.lexicon)
    bypart = {"train": [], "dev": []}
    for who, reader in enumerate(CHARACTERS):
        for path in sorted((a.data / reader).glob("*.npz")):
            with np.load(path, allow_pickle=False) as d:
                k = split(str(d["prompt"]))
                if k in bypart:
                    audio = (
                        a.recordings / ("cmu_us_" + reader + "_arctic") / "wav" / (path.stem + ".wav")
                        if a.recordings
                        else None
                    )
                    bypart[k].extend((x, y) for _, x, y in phrases(d, who, lex, audio))
        print(reader, *[len(v) for v in bypart.values()], flush=True)
    return {k: (np.array(x), np.array(y)) for k, v in bypart.items() for x, y in [zip(*v)]}


def fit(x, y, ridge=9.0):
    if len(y) != len(x) or min(len(x), x.shape[1]) <= 0:
        raise ValueError("Need aligned rows and targets")
    design = np.column_stack([np.ones(len(x)), x])

    def objective(w):
        z = design @ w
        loss = np.logaddexp(0.0, z) - z * y
        penalty = ridge * w
        penalty[0] = 0.0
        return loss.sum() + 0.5 * w @ penalty, design.T @ (expit(z) - y) + penalty

    result = minimize(objective, np.zeros(design.shape[1]), method="L-BFGS-B", jac=True)
    if not result.success:
        raise ValueError(result.message)
    return result.x


def run(a):
    data = collect(a)
    x, seconds = data["train"]
    train = seconds > 0.042
    # A fixed breath threshold excludes sub-frame alignment corrections.
    weights = fit(x, train)
    info = {}
    for name, (x, y) in data.items():
        goal = (y > 0.042).astype(float)
        probability = expit(weights[0] + x @ weights[1:])
        groups = []
        for i in range(4):
            pick = x[:, i] > 0.5
            gaps = y[pick]
            held = gaps[gaps > 0.042]
            groups.append(
                {
                    "count": len(gaps),
                    "meanMS": round(1000 * float(gaps.mean()), 2),
                    "heldMS": round(1000 * float(np.median(held)), 2) if len(held) else 0.0,
                    "long": round(float((gaps > 0.042).mean()), 4),
                }
            )
        info[name] = {
            "count": len(y),
            "long": int(goal.sum()),
            "speakers": groups,
            "brier": float(((goal - probability) ** 2).mean()),
            "constant": float(((goal - train.mean()) ** 2).mean()),
        }
        print(name, info[name], flush=True)
    doc = {"weights": weights.round(6).tolist(), "stats": info, "fromWave": a.recordings is not None}
    with a.out.open("x") as file:
        json.dump(doc, file, indent=2, allow_nan=False)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("data", "lexicon", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--recordings", type=Path)
    run(p.parse_args())
