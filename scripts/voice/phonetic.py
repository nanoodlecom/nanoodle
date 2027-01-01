"""Learn to recognize the aligned sounds of the cast from real speech alone.

The network is a training loss. It gets no transcriptions or embeddings
from any evaluation model and is never run in the browser. It can supply
a phonetic loss on two recordings with the same alignment but different
fundamental phase, speaking pitch or vocal-fold source.
"""

import argparse
import hashlib
import json
import math
import time
from pathlib import Path

import numpy as np
import torch
import torch.nn.functional as F
from corpus import split
from phrases import CHARACTERS, PHONES, learn_one, read_lexicon
from render_train import HOP, WIDTH, Spectra
from torch import nn


def align(a):
    original = (a.aligned / "index.json").read_bytes()
    index = json.loads(original)
    lex = read_lexicon(a.lexicon)
    if index["speakers"] != CHARACTERS or index["width"] != WIDTH:
        raise ValueError("Unknown speaker order or measurements")
    a.out.mkdir(parents=True, exist_ok=False)
    files = {k: [] for k in ("train", "dev")}
    for who, name in enumerate(CHARACTERS):
        for path in sorted((a.data / name).glob("*.npz")):
            with np.load(path, allow_pickle=False) as d:
                k = split(str(d["prompt"]))
                if k not in files or learn_one(d, who, lex, with_times=True) is None:
                    continue
                labels, ends = d["labels"], d["ends"]
                speaker, length = index[k][len(files[k])]
                if speaker != who or length > len(d["features"]) or len(ends) != len(labels):
                    raise ValueError(f"Order mismatch for {path.stem}")
                t = np.arange(length) / 200
                ids = np.searchsorted(ends, t, side="right")
                row = np.r_[labels, 0][ids].astype("u1")
                files[k].append(row)
        print(name, [len(a) for a in files.values()], flush=True)
    info = {"alignment": hashlib.sha256(original).hexdigest(), "phones": PHONES}
    for k, rows in files.items():
        if len(rows) != len(index[k]):
            raise ValueError(f"Alignment mismatch for {k}")
        stream = np.concatenate(rows)
        if stream.max() >= len(PHONES):
            raise ValueError("Invalid phoneme index")
        stream.tofile(a.out / (k + ".bin"))
        info[k] = hashlib.sha256(stream.tobytes()).hexdigest()
    (a.out / "index.json").write_text(json.dumps(info, indent=2) + "\n")


class Listener(nn.Module):
    def __init__(self, width):
        super().__init__()
        self.filter = Spectra(320)
        self.entry = nn.Conv1d(64, width, 1)
        self.blocks = nn.ModuleList(
            [
                nn.Sequential(
                    nn.Conv1d(width, width, 5, dilation=d, padding=2 * d, bias=False),
                    nn.BatchNorm1d(width),
                )
                for d in (1, 2, 4, 1, 3, 2, 1)
            ]
        )
        self.sounds = nn.Conv1d(width, len(PHONES), 1)

    def bands(self, waves):
        # Predict at t=0, 5, ... ms, exactly the points used for supervision.
        z = F.pad(waves, (160, 80))
        x = self.filter(torch.tanh(z * 1.09))[1]
        return ((x + 4.6) * 0.52).transpose(1, 2)

    def encode(self, x):
        x = self.entry(x)
        features = []
        for i, block in enumerate(self.blocks):
            x = F.leaky_relu(block(x) + 0.68 * x, 0.12)
            if i in (1, 3, 6):
                features.append(x)
        return self.sounds(x), features

    def forward(self, wave):
        return self.encode(self.bands(wave))

    def compare(self, wave, real):
        logits, features = self(torch.cat((wave, real)))
        # Soft acoustic targets avoid demanding one exact label at transitions.
        pred, true = (z[:, :, 5:-5] for z in logits.chunk(2))
        logits_true = F.log_softmax(true / 1.6, dim=1)
        dist = (logits_true.exp() * (logits_true - F.log_softmax(pred / 1.6, dim=1))).sum(1)
        hidden = []
        for layer in features:
            x, y = layer[:, :, 5:-5].chunk(2)
            hidden.append((x - y).abs().mean())
        return torch.stack(hidden).mean(), dist.mean()


def inputs(model, index, aligned, labels, part, device, span):
    x = np.memmap(aligned / (part + ".bin"), dtype="<f2", mode="r").reshape(-1, WIDTH)
    labels = np.fromfile(labels / (part + ".bin"), dtype="u1")
    if len(labels) != len(x):
        raise ValueError("Incorrect label count")
    starts = []
    offset = 0
    # Keep an active utterance boundary even if two neighbours have one speaker.
    for _, n in index[part]:
        if n >= span:
            starts.append(np.arange(offset, offset + n - span + 1, dtype="i4"))
        offset += n
    if offset != len(x):
        raise ValueError("Incorrect utterance count")
    # Only ever run the training classifier on the real waveform column.
    raw = torch.from_numpy(np.ascontiguousarray(x[:, -HOP:])).to(device)
    target = torch.from_numpy(labels).to(device)
    at = torch.from_numpy(np.concatenate(starts)).to(device, torch.long)
    n = len(at)
    stride = round(0.61803398875 * n)
    while math.gcd(stride, n) != 1:
        stride += 1
    order = torch.arange(span, device=device)

    def examples(k, size):
        offset = ((torch.arange(size, device=device) + k * size) * stride) % n
        ids = at[offset, None] + order
        return model.bands(raw[ids].float().flatten(1)), target[ids].long()

    return examples


def fit(a):
    torch.manual_seed(0)
    torch.backends.cudnn.allow_tf32 = True
    meta = (a.aligned / "index.json").read_bytes()
    stamps = json.loads((a.labels / "index.json").read_bytes())
    if hashlib.sha256(meta).hexdigest() != stamps["alignment"] or stamps["phones"] != PHONES:
        raise ValueError("Label metadata mismatch")
    for part in ("train", "dev"):
        if stamps[part] != hashlib.sha256((a.labels / (part + ".bin")).read_bytes()).hexdigest():
            raise ValueError("Different alignment")
    net = Listener(a.width).to(a.device)
    train, dev = (
        inputs(net, json.loads(meta), a.aligned, a.labels, k, a.device, a.span) for k in ("train", "dev")
    )
    opt = torch.optim.AdamW(
        net.parameters(), lr=a.lr, betas=(0.9, 0.992), weight_decay=0.03, fused=a.device == "cuda"
    )
    sched = torch.optim.lr_scheduler.CosineAnnealingLR(opt, a.steps, eta_min=0.00008)
    cfg = {
        "width": a.width,
        "labels": stamps,
        "steps": a.steps,
        "batch": a.batch,
        "span": a.span,
        "lr": a.lr,
        "seed": 0,
        "torch": str(torch.__version__),
    }
    a.out.mkdir(parents=True, exist_ok=False)

    @torch.no_grad()
    def validate():
        net.eval()
        stats = []
        for i in range(a.validation):
            x, y = dev(i, a.batch)
            pred = net.encode(x)[0]
            y = y[:, 4:-4]
            pred = pred[:, :, 4:-4]
            good = (pred.argmax(1) == y) & (y != 0)
            stats.append(torch.stack((F.cross_entropy(pred, y), good.sum(), (y != 0).sum())))
        loss, good, active = torch.stack(stats).mean(0).tolist()
        net.train()
        if not math.isfinite(loss) or active <= 0:
            raise ValueError("Invalid development loss")
        return loss, good / active

    best = math.inf
    start = time.monotonic()
    for step in range(1, a.steps + 1):
        x, y = train(step - 1, a.batch)
        opt.zero_grad(set_to_none=True)
        pred = net.encode(x)[0]
        loss = F.cross_entropy(pred, y, label_smoothing=0.02)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 3.0)
        opt.step()
        sched.step()
        if step == 1 or not step % a.every or step == a.steps:
            val, hits = validate()
            print(
                f"{step}/{a.steps} {time.monotonic() - start:.1f}s dev {val:.4f} phones {hits:.2%}",
                flush=True,
            )
            if val < best:
                best = val
                torch.save(
                    {"model": net.state_dict(), "step": step, "dev": val, "active": hits, "config": cfg},
                    a.out / "best.pt",
                )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(dest="action", required=True)
    prep = sub.add_parser("align")
    train = sub.add_parser("fit")
    for cli in (prep, train):
        for k in ("aligned", "out"):
            cli.add_argument("--" + k, type=Path, required=True)
    for k in ("data", "lexicon"):
        prep.add_argument("--" + k, type=Path, required=True)
    train.add_argument("--labels", type=Path, required=True)
    train.add_argument("--steps", type=int, default=14000)
    train.add_argument("--batch", type=int, default=48)
    train.add_argument("--width", type=int, default=128)
    train.add_argument("--span", type=int, default=96)
    train.add_argument("--every", type=int, default=1000)
    train.add_argument("--validation", type=int, default=32)
    train.add_argument("--lr", type=float, default=0.0019)
    train.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    a = p.parse_args()
    (align if a.action == "align" else fit)(a)
