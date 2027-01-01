"""Compare actual quiet intervals at the same commas in human and synthetic speech."""

import argparse
import json
from pathlib import Path

import numpy as np
from calibration import NAMES, aligned
from pauses import TOKEN, phrases, quiet
from phrases import read_lexicon
from phrasing_check import samples
from scipy.stats import wasserstein_distance


def boundaries(entries, data, lex):
    pairs = []
    for text, paths in entries:
        if "," not in text or "-" in text:
            continue
        groups = []
        for who, path in enumerate(paths):
            with np.load(data / NAMES[who] / (path.stem + ".npz"), allow_pickle=False) as d:
                groups.append({i: sec for i, _, sec in phrases(d, who, lex, path)})
        common = sorted(set.intersection(*(set(g) for g in groups)))
        if common:
            pairs.append((text, common, [[g[i] for i in common] for g in groups]))
    return pairs


def measure(pairs, path, settings):
    count = len(pairs)
    rows = [[] for _ in range(4)]
    actual = 0
    for n, (wave, labels) in enumerate(samples(pairs, path, settings)):
        text, indices, _ = pairs[n % count]
        words = TOKEN.findall(text.lower())
        if sorted({row[1] for row in labels}) != list(range(len(words))):
            raise ValueError(f"Could not match words in {text}")
        for i in indices:
            left = max(row[5] for row in labels if row[1] == i)
            right = min(row[4] for row in labels if row[1] == i + 1)
            rows[n // count].append(quiet(wave, left, right))
        actual += 1
    if actual != count * 4:
        raise ValueError("Missing readings")
    return np.asarray(rows)


def compare(predicted, target):
    if predicted.shape != target.shape or not np.all(np.isfinite(predicted)):
        raise ValueError("Mismatched readings")

    def summary(x, y):
        return {
            "count": x.size,
            "meanMS": round(1000 * x.mean(), 2),
            "medianMS": round(1000 * np.median(x), 2),
            "long": round(float((x > 0.042).mean()), 4),
            "maeMS": round(1000 * np.mean(abs(x - y)), 2),
            "disagreement": round(float(np.mean((x > 0.042) != (y > 0.042))), 4),
            "distanceMS": round(1000 * wasserstein_distance(x, y), 2),
        }

    return {
        "cast": summary(predicted.flatten(), target.flatten()),
        "speakers": [summary(x, y) for x, y in zip(predicted, target)],
    }


def run(a):
    pairs = boundaries(aligned(a.recordings, a.split), a.data, read_lexicon(a.lexicon))[: a.limit]
    if not pairs:
        raise ValueError("No paired commas")
    actual = np.hstack([np.array(s) for _, _, s in pairs])
    doc = {"recorded": compare(actual, actual)}
    print("recorded", doc["recorded"]["cast"], flush=True)
    settings = json.loads(a.settings.read_text()) if a.settings else {}
    for path in a.voice:
        name = path.parent.name
        if name in doc:
            raise ValueError("Duplicate model name")
        doc[name] = compare(measure(pairs, path, settings), actual)
        print(name, doc[name]["cast"], flush=True)
    with a.out.open("x") as file:
        json.dump(
            {"split": a.split, "utterances": len(pairs), "scores": doc}, file, indent=2, allow_nan=False
        )
        file.write("\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("recordings", "data", "lexicon", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--split", choices=["train", "dev", "test"], default="train")
    p.add_argument("--limit", type=int, default=56)
    p.add_argument("--voice", type=Path, nargs="+", required=True)
    p.add_argument("--settings", type=Path)
    run(p.parse_args())
