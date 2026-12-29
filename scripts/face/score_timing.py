"""Prepare a held-out timing benchmark for the JS decoder without bundling speech."""

import argparse
import json
from pathlib import Path
import re

import numpy as np
import torch

from corpus import read_samples, TRAIN, HELD
from speech import load


@torch.no_grad()
def write(args):
    root, data = args.out, args.data
    net, _, _ = load(root, args.also)
    net = net.to(args.device)
    if args.split.endswith("-clean"):
        folder = args.cache / args.split
        refs = json.loads((folder / "references.json").read_text())
        x, y, level = [np.load(folder / (k + ".npy")) for k in ("x", "y", "level")]
        dest = root / (args.split + "-libri")
        dest.with_suffix(".json").write_text(json.dumps(refs))
        with dest.with_suffix(".f32").open("wb") as out:
            a = 0
            for _, _, length in refs:
                b = a + length
                scores = net(torch.tensor(x[a:b], device=args.device).T[None])[0].T.cpu().numpy()
                np.column_stack([y[a:b], level[a:b], scores]).astype("<f4").tofile(out)
                a = b
            assert a == len(y)
        print(args.split, len(refs), len(y), flush=True)
        return
    for name in TRAIN + (HELD if args.split == "test" else ("ksp",)):
        folder = data / f"cmu_us_{name}_arctic"
        prompts = dict(re.findall(r'\(\s*(\w+)\s+"(.*)"\s*\)', (folder / "etc/txt.done.data").read_text("latin1")))
        with np.load(args.cache / (name + ".npz")) as raw:
            lengths = raw["lengths"]
            features = raw["features"]
            labels = raw["labels"]
            starts = np.r_[0, lengths.cumsum()[:-1]]
            rows = []
            scores = []
            # Score without padding the ends, exactly as in the browser.
            for j in np.flatnonzero(raw["split"] == args.split):
                a, b = starts[j], starts[j] + lengths[j]
                key = str(raw["names"][j])
                x = torch.tensor(features[a:b], device=args.device)
                y = net(x.T[None])[0].T.cpu().numpy()
                wav = read_samples(folder / "wav" / (key + ".wav"))
                pad = np.pad(wav, (200, 400))
                level = np.sqrt(
                    np.mean(np.lib.stride_tricks.sliding_window_view(pad, 400)[::160][: b - a] ** 2, axis=1)
                )
                scores.append(np.column_stack([labels[a:b], level, y]).astype("<f4"))
                rows.append([key, prompts[key], int(b - a)])
            dest = root / f"{args.split}-{name}"
            dest.with_suffix(".json").write_text(json.dumps(rows))
            np.concatenate(scores).tofile(dest.with_suffix(".f32"))
            print(name, len(rows), sum(u[2] for u in rows), flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data", type=Path, default=Path("face-runs/data"))
    p.add_argument("--out", type=Path, default=Path("face-runs"))
    p.add_argument("--split", choices=["dev", "test", "dev-clean", "test-clean"], default="dev")
    p.add_argument("--cache", type=Path, default=Path("face-runs"))
    p.add_argument("--device", default="cpu")
    p.add_argument("--also", type=Path)
    write(p.parse_args())
