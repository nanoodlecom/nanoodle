"""Measure short gestures the phrase-wide delivery and acoustic filter miss.

A row is a vowel with its immediate context. Nine pitch errors span three
phones, followed by the log-duration and log-energy errors at the vowel.
The four categories per speaker distinguish weak, stressed, final weak
and final stressed vowels. Every real row stays in its prompt's split.
"""

import argparse
from pathlib import Path

import numpy as np
import torch
from phrases import CHARACTERS, MEAS, STEPS
from train import Articulate

CONTEXTS = ["weak", "strong", "weak-end", "strong-end"]
LABELS = [f"{speaker}-{context}" for speaker in CHARACTERS for context in CONTEXTS]


@torch.no_grad()
def measure(data, source, out):
    torch.set_num_threads(1)
    checkpoint = torch.load(source, map_location="cpu", weights_only=True)
    cfg = checkpoint["config"]
    net = Articulate.from_config(cfg).eval()
    net.load_state_dict(checkpoint["model"])
    for speaker in CHARACTERS:
        parts = [{} for _ in CONTEXTS]
        with np.load(data / (speaker + "-phrases.npz"), allow_pickle=False) as f:
            for key in ("train", "dev", "test"):
                samples = [[] for _ in CONTEXTS]
                X, Y, n = [f[key + suffix] for suffix in ("x", "y", "n")]
                offset = 0
                for count in n:
                    x, y = X[offset : offset + count], Y[offset : offset + count, 1:]
                    offset += count
                    vowels = np.flatnonzero(x[:, -9] > 0.5)
                    if not len(vowels):
                        continue
                    prediction = (
                        net(torch.from_numpy(x)[None])[0] * checkpoint["scale"] + checkpoint["center"]
                    )
                    d = y - prediction.numpy()
                    shape = d[:, 1:].reshape(-1, STEPS, MEAS)
                    reference = y[:, 1:].reshape(-1, STEPS, MEAS)
                    pitch = shape[:, :, 0].reshape(-1)
                    center = np.median(shape[vowels, :, 0])
                    for j in vowels:
                        if (reference[j, :, 2] > 0.5).sum() < 5:
                            continue
                        strong = x[j, -13] > 0.5 and x[j, -14] < 0.5
                        category = int(strong) + 2 * int(j == vowels[-1])
                        # Place the vowel centre at knot 4. Average each consecutive
                        # group of three observations before learning the residuals.
                        indices = np.arange((j - 1) * 9, (j + 2) * 9).clip(0, len(pitch) - 1)
                        curve = pitch[indices].reshape(9, 3).mean(1) - center
                        time = d[j, 0]
                        energy = shape[j, 2:7, 1].mean()
                        samples[category].append(
                            np.r_[curve.clip(-4.5, 4.5), time.clip(-0.5, 0.5), energy.clip(-0.65, 0.65)]
                        )
                for target, rows in zip(parts, samples):
                    target[key] = np.asarray(rows, dtype="f")
                    assert target[key].shape[1] == 11 and np.isfinite(target[key]).all()
        for context, bank in zip(CONTEXTS, parts):
            label = speaker + "-" + context
            dest = out / label
            dest.mkdir(parents=True, exist_ok=True)
            np.savez(dest / "accents.npz", speakers=np.array([label]), **bank)
            print(
                label,
                *(len(a) for a in bank.values()),
                "std",
                np.round(bank["train"].std(0)[[4, 9, 10]], 3),
                flush=True,
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for arg in ("data", "source", "out"):
        parser.add_argument("--" + arg, type=Path, required=True)
    args = parser.parse_args()
    measure(args.data, args.source, args.out)
