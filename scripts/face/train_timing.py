"""Train one local temporal CNN on many English readers, with multiple alignment sources.

Sample crops from both LibriSpeech and CMU ARCTIC. Dev-clean and the
prompt-disjoint CMU development sets control early stopping. Keep all test
splits out of training and model selection.
"""

import argparse
import json
from pathlib import Path
import time

import numpy as np
import torch
from torch import nn

from corpus import BANDS, TRAIN
from speech import examples, evaluate, export, network, padded


def librispeech(cache, split, device):
    folder = cache / split
    data = json.loads((folder / "index.json").read_text())
    print(data, flush=True)
    x = torch.as_tensor(np.load(folder / "x.npy"), device=device)
    y = torch.as_tensor(np.load(folder / "y.npy"), device=device, dtype=torch.long)
    lengths = np.load(folder / "lengths.npy")
    assert len(x) == len(y) == sum(lengths) == data["frames"] and len(lengths) == data["utterances"]
    return x, y, lengths


def together(lib, cmu, device):
    # No padding the whole collection to the longest phrase in the corpus.
    x = torch.cat((lib[0], cmu[0].to(lib[0].dtype)))
    y = torch.cat((lib[1], cmu[1]))
    size = torch.as_tensor(np.concatenate((lib[2], cmu[2])), device=device)
    return x, y, size.cumsum(0) - size, size


def train(args):
    torch.manual_seed(args.seed)
    root, cache, device = args.out, args.cache, args.device
    root.mkdir(exist_ok=True, parents=True)
    lib = librispeech(cache, "train-clean-100", device)
    cmu = examples(cache, TRAIN, "train", device)
    batch, span = 160, 192
    n, total = len(lib[2]), len(lib[2]) + len(cmu[2])
    examples_per_batch = round(batch * args.cmu)
    count = len(lib[0]) + len(cmu[0])
    batches = int(count / (batch * span)) + 1
    epochs = args.epochs
    x, y, start, length = together(lib, cmu, device)
    meta = dict(
        trainFrames=count,
        utterances=total,
        cmuFraction=args.cmu,
        seed=args.seed,
        datasets=["LibriSpeech train-clean-100", "CMU ARCTIC 0.95"],
        epochs=epochs,
    )
    print(meta, flush=True)
    del lib, cmu
    dev = [
        padded(row, device)
        for row in [
            librispeech(cache, "dev-clean", device),
            examples(cache, TRAIN, "dev", device),
            examples(cache, ("ksp",), "dev", device),
        ]
    ]
    config = dict(width=args.width, long=True)
    net = network(**config).to(device)
    print("Parameters", sum(p.numel() for p in net.parameters()), flush=True)
    weight = torch.bincount(y).float().pow(-0.27)
    weight /= weight.mean()
    optimizer = torch.optim.AdamW(net.parameters(), lr=0.003, weight_decay=0.01)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 0.0035, epochs * batches, pct_start=0.08)
    idx = torch.arange(span, device=device)[None, :]
    ramp = torch.linspace(-1, 1, BANDS, device=device)
    band = torch.arange(BANDS, device=device)[None, :]
    freq = torch.linspace(np.log1p(70 / 700), np.log1p(7600 / 700), BANDS + 2, device=device)[1:-1]
    gpu = str(device).startswith("cuda")
    best = -1
    tic = time.monotonic()
    for epoch in range(epochs):
        net.train()
        losses = []
        for _ in range(batches):
            # Draw utterances, not only frames. Preserve each utterance's
            # original silence and never mix two readers in a crop.
            rows = torch.cat(
                (
                    torch.randint(n, (batch - examples_per_batch, 1), device=device),
                    torch.randint(n, total, (examples_per_batch, 1), device=device),
                )
            )
            limit = length[rows]
            left = (torch.rand(batch, 1, device=device) * (limit - span + 65).clamp(min=1)).long() - 32
            speed = 1 + 0.065 * torch.randn((batch, 1), device=device).clamp(-2, 2)
            t = left + torch.round(idx * speed).long()
            bad = (t < 0) | (t >= limit)
            ids = start[rows] + t.masked_fill(bad, 0)
            a, target = x[ids].float(), y[ids].masked_fill(bad, -100)
            # Some exact bands for clean speech, some warped examples to
            # include smaller and larger voices than in the recordings.
            warp = 0.085 * torch.randn(batch, 1, device=device).clamp(-2.4, 2.4)
            warp = torch.where(torch.rand(batch, 1, device=device) < 0.32, 0, warp).exp()
            shifted = (torch.log1p(torch.expm1(freq) * warp) - freq[0]) / (freq[1] - freq[0])
            shifted = shifted.clamp(0, BANDS - 1.001)
            pos = shifted.long()[:, None, :].expand(-1, span, -1)
            a = torch.lerp(a.gather(2, pos), a.gather(2, pos + 1), (shifted - shifted.floor())[:, None, :])
            erase = (band - torch.randint(BANDS, (batch, 1), device=device)).abs() <= torch.randint(
                -5, 2, (batch, 1), device=device
            )
            a = a.masked_fill(erase[:, None, :], 0)
            floor = -1.25 - 3 * torch.rand(batch, 1, 1, device=device)
            a = a.clamp(min=floor)
            gain, energy, tilt = torch.randn((3, batch, 1, 1), device=device)
            a = a * (1 + 0.11 * gain) + 0.15 * energy + 0.12 * tilt * ramp + 0.07 * torch.randn_like(a)
            a.masked_fill_(bad[:, :, None], 0)
            with torch.autocast(device_type="cuda", dtype=torch.bfloat16, enabled=gpu):
                logits = net(a.transpose(1, 2))
                loss = nn.functional.cross_entropy(logits, target, weight, label_smoothing=0.012)
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            optimizer.step()
            schedule.step()
            losses.append(loss.detach())
        results = [evaluate(net, d) for d in dev]
        score = sum(k * r["macroF1"] for k, r in zip((0.7, 0.2, 0.1), results))
        print(
            epoch + 1,
            round(time.monotonic() - tic, 1),
            round(torch.stack(losses).mean().item(), 4),
            [(r["speechAccuracy"], r["macroF1"], r["f1"]["mbp"]) for r in results],
            round(score, 5),
            flush=True,
        )
        if score > best:
            best = score
            torch.save(
                dict(
                    model=net.state_dict(),
                    config=config,
                    epoch=epoch + 1,
                    dev=dict(zip(("libri", "arctic", "ksp"), results)),
                    **meta
                ),
                root / "speech.pt",
            )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", type=Path, default=Path("face-runs"))
    p.add_argument("--cache", type=Path, default=Path("face-runs"))
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--seed", type=int, default=19)
    p.add_argument("--epochs", type=int, default=20)
    p.add_argument("--width", type=int, default=80)
    p.add_argument("--cmu", type=float, default=0.2)
    args = p.parse_args()
    if not 0 < args.cmu < 1 or args.epochs < 1 or not 16 <= args.width <= 192:
        p.error("Check the fraction, epoch and width settings.")
    train(args)
    export(args.out, args.device, False, None, cache=args.cache)
