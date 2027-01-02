"""Measure the same dictionary entries in two exported spelling networks."""

import argparse
import hashlib
import json
from pathlib import Path

import torch

from score import edits
from sequence_check import player, read, vocabulary


def paired(targets, previous, current):
    rows = list(zip(targets, previous, current, strict=True))
    return {
        "words": len(rows),
        "phones": sum(map(len, targets)),
        "previousExact": sum(a == y for y, a, _ in rows),
        "currentExact": sum(b == y for y, _, b in rows),
        "previousEdits": sum(edits(a, y) for y, a, _ in rows),
        "currentEdits": sum(edits(b, y) for y, _, b in rows),
        "fixed": sum(a != y and b == y for y, a, b in rows),
        "lost": sum(a == y and b != y for y, a, b in rows),
        "changed": sum(a != b for _, a, b in rows),
    }


def digest(root):
    read(root, "phones")  # Also verify the export record before executing its module.
    return hashlib.sha256((root / "phones.mjs").read_bytes()).hexdigest()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("previous", "current", "dictionary", "out"):
        p.add_argument("--" + key, required=True, type=Path)
    p.add_argument("--test", action="store_true", help="Add held-out words after selection")
    args = p.parse_args()
    torch.set_num_threads(1)
    result = {
        "previous": digest(args.previous),
        "current": digest(args.current),
        "dictionary": hashlib.sha256(args.dictionary.read_bytes()).hexdigest(),
    }
    for part in ("dev", "test") if args.test else ("dev",):
        rows, _, _ = vocabulary(args.dictionary, part)
        words, targets = zip(*rows, strict=True)
        before = player(args.previous, {"words": words})
        after = player(args.current, {"words": words})
        result[part] = paired(targets, before, after)
        print(part, result[part], flush=True)
    args.out.write_text(json.dumps(result, indent=2) + "\n")


if __name__ == "__main__":
    main()
