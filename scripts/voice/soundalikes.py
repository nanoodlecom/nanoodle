"""Diagnostic word edits after folding exact CMUdict homophones.

The raw edit count always stays in the report. Dictionary coincidences
can explain some spelling differences, but cannot prove what listeners
heard. This measure does not enter any search objective.
"""

import argparse
import hashlib
import json
import re
from collections import Counter, defaultdict
from pathlib import Path

from score import edits, words


def classes(path):
    # Use one canonical pronunciation, stripped of stress. Treat alternate
    # readings conservatively, with no search for a best-fitting alternative.
    if (
        hashlib.sha256(path.read_bytes()).hexdigest()
        != "81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22"
    ):
        raise ValueError("Use the same CMUdict as the training recipe")
    found = defaultdict(set)
    for line in path.read_text().splitlines():
        token, *phones = line.split("#", 1)[0].split()
        if not phones or not re.fullmatch("[a-z]+(?:'[a-z]+)*", token):
            continue
        found[token.replace("'", "")].add(tuple(sym.rstrip("012") for sym in phones))
    # The primary word metric ignores apostrophes. Do not merge an ambiguous
    # spelling such as we're / were with a third word.
    return {k: next(iter(v)) for k, v in found.items() if len(v) == 1}


def check(row, lookup):
    target, heard = words(row["reference"]), words(row["asr"])
    raw = edits(target, heard)
    if raw != row["edits"] or len(target) != row["words"]:
        raise ValueError("Transcript does not match the recorded edit counts")

    def phones(seq):
        # A missing word remains an exact, typed string rather than a shared
        # unknown token. Known words are tuples, so the two cannot collide.
        return [lookup.get(w, w) for w in seq]

    a, b = phones(target), phones(heard)
    qualified = edits(a, b)
    if qualified > raw:
        raise ValueError("Equivalence increased edit distance")
    result = {
        "words": len(target),
        "raw": raw,
        "folded": qualified,
        "sameSounds": raw - qualified,
        "knownReference": sum(k in lookup for k in target),
        "hypotheses": len(heard),
        "knownHypothesis": sum(k in lookup for k in heard),
    }
    return result


def collect(rows, lookup):
    # Counter.update also retains zero-valued fields for perfect predictions.
    counts = Counter()
    for row in rows:
        counts.update(check(row, lookup))
    if counts["words"] <= 0:
        raise ValueError("No words to measure")
    return dict(counts)


def compare(report, lookup):
    texts = report["texts"][report["fold"]]
    results = {}
    for name, item in report["results"].items():
        if len(item["ctc"]) != 4 * len(texts):
            raise ValueError("Need every line of all four voices")
        parts = []
        for i in range(4):
            rows = item["ctc"][i * len(texts) : (i + 1) * len(texts)]
            if [r["reference"] for r in rows] != texts:
                raise ValueError("Prompts differ")
            parts.append(collect(rows, lookup))
        results[name] = {"total": collect(item["ctc"], lookup), "perVoice": parts}
    return results


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("report", "lexicon", "out"):
        p.add_argument("--" + k, type=Path, required=True)
    a = p.parse_args()
    data = compare(json.loads(a.report.read_text()), classes(a.lexicon))
    for name, unit in data.items():
        r = unit["total"]
        print(f"{name} {r['raw']} raw, {r['folded']} after homophones, {r['words']} reference words")
    a.out.write_text(json.dumps(data, indent=2) + "\n")
