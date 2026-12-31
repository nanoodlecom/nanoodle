"""Make train and test splits deterministically, without network access."""

import argparse
import json
import random
from pathlib import Path

import numpy as np
from samples import SOURCE, STEPS, example, spec


def create(dest, seed, num, remember):
    rng = random.Random(seed)
    L = SOURCE + len(STEPS)
    packed = np.empty((num, L + len(STEPS)), np.uint8)
    saved = []
    for i in range(num):
        seq, labels, data = example(rng)
        packed[i, :L] = seq
        packed[i, L:] = labels
        if i < remember:
            saved.append(data)
    np.save(dest, packed)
    if saved:
        dest.with_suffix(".json").write_text(json.dumps(saved))
    print(dest, len(packed), flush=True)


if __name__ == "__main__":
    arg = argparse.ArgumentParser()
    arg.add_argument("out", type=Path)
    arg.add_argument("--train", type=int, default=131072)
    a = arg.parse_args()
    a.out.mkdir(exist_ok=True, parents=True)
    (a.out / "spec.json").write_text(json.dumps(spec(), indent=2) + "\n")
    create(a.out / "dev", 7325, 8192, 1024)
    create(a.out / "train", 20391, a.train, 0)
    create(a.out / "test", 84012, 32768, 0)
