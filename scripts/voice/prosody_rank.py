"""Learn a phrase-level preference for a *complete* delivered ParticleGAN row.

The training-only labels are nine pitch anchors, five pace anchors and five
levels, centered separately on each reader's own speech. Strip all measured
values out of the phone inputs before fitting or evaluating the preference.
A shared temporal convolution reads stress and neighbouring sounds. Pooling
its output at the anchors gives a target only used to compare served takes.
"""

import argparse
import hashlib
import json
import time
from copy import deepcopy
from pathlib import Path

import numpy as np
import torch
from export_voice import linear
from phrases import CHARACTERS, PHONES
from torch import nn
from train import data_order

N = len(PHONES)
D = N + 4 + 16
SIGMA = 0.65
MAXIMUM = 96


def interpolation(length, count):
    # Training columns are evaluations of the label at phone midpoints.
    p = np.clip((np.arange(length) - 1) / (length - 3), 0, 1) * (count - 1)
    return np.maximum(1 - abs(p[:, None] - np.arange(count)), 0)


def recover(block):
    """Read the label back from packed pretraining examples (float16)."""
    n = block.shape[1]
    if n < 11:
        raise ValueError("Too few phone centres to identify nine pitch targets")

    def solve(j, k):
        return block[:, :, j].astype("d") @ np.linalg.pinv(interpolation(n, k)).T

    return np.column_stack([6 * solve(-3, 9), solve(-2, 5), solve(-1, 5) - 2.4]).astype("f")


def input_only(block, role):
    """Keep the linguistic information and the length of the current phrase."""
    z = block.copy()
    count = z.shape[1] - 2
    z[:, :, N : N + 4] = 0
    if role is not None:
        z[:, :, N + role] = 1
    z[:, :, -3:] = [min(count / 45, 1.5), np.log1p(count) / 4, float(role is not None)]
    return z


def batches(files, device, part="train", labels=None, means=None, scale=None):
    custom = labels is not None
    fingerprint = hashlib.sha256()
    pieces = []
    total = 0
    for i, path in enumerate(files):
        with np.load(path, allow_pickle=False) as f:
            key = part if custom else ""
            x, ns = f[key + "x"].astype("f"), f[key + "n"].astype("i4")
        if min(ns) < 4 or max(ns) > MAXIMUM or x.shape != (sum(ns), D):
            raise ValueError(path)
        start = ns.cumsum() - ns
        keep = np.ones(len(ns), dtype=bool) if custom else ns >= 11
        if custom:
            with np.load(labels / CHARACTERS[i] / "delivery.npz", allow_pickle=False) as f:
                y = f[part]
            np.testing.assert_allclose(x[start, -3] * 6, y[:, 0], atol=1.0e-5)
        else:
            y = np.zeros((len(ns), 19), dtype="f")
        for n in np.unique(ns[keep]):
            indices = np.flatnonzero(ns == n)
            ix = start[indices, None] + np.arange(n)
            block = x[ix]
            if not custom:
                y[indices] = recover(block)
            x[ix] = input_only(block, i if custom else None)
        if not keep.all():
            x = x[keep.repeat(ns)]
            ns, y = ns[keep], y[keep]
        for v in (x, ns, y):
            fingerprint.update(v.tobytes())
        pieces.append((x, ns, y))
        total += len(ns)
    if means is None:
        means = [y.mean(0, dtype="d") for x, n, y in pieces]
    centered = np.vstack([y - m for (x, n, y), m in zip(pieces, means, strict=True)])
    if scale is None:
        scale = centered.std(0)
    target = torch.from_numpy((centered / scale).astype("f")).to(device)
    lengths = torch.zeros(total, dtype=torch.long, device=device)
    inputs = torch.zeros(
        total, MAXIMUM, D, dtype=torch.float16 if not custom else torch.float32, device=device
    )
    first = 0
    for x, ns, y in pieces:
        rows = np.arange(first, first + len(ns)).repeat(ns)
        ix = np.arange(len(x)) - (ns.cumsum() - ns).repeat(ns)
        lengths[first : first + len(ns)] = torch.as_tensor(ns, device=device)
        inputs[torch.from_numpy(rows).to(device), torch.from_numpy(ix).to(device)] = torch.as_tensor(
            x, dtype=inputs.dtype, device=device
        )
        first += len(ns)
    assert first == total and torch.isfinite(target).all()
    print("phrases", total, part, "cast" if custom else "other readers", fingerprint.hexdigest(), flush=True)
    return (inputs, target, lengths), means, scale, fingerprint.hexdigest()


def pooling(count):
    rows = []
    for n in range(MAXIMUM + 1):
        x = (np.arange(MAXIMUM) - 1) / max(1, n - 3)
        w = np.exp(-0.5 * ((x * (count - 1) - np.arange(count)[:, None]) / SIGMA) ** 2)
        w[:, :1] = 0
        w[:, max(n - 1, 1) :] = 0
        rows.append(w / np.maximum(w.sum(1, keepdims=True), 1.0e-9))
    return torch.tensor(np.stack(rows), dtype=torch.float32)


class Preference(nn.Module):
    def __init__(self, width, dilation):
        super().__init__()
        self.layers = nn.ModuleList()
        d = D
        for stride in dilation:
            self.layers.append(nn.Conv1d(d, width, 3, padding=stride, dilation=stride))
            d = width
        self.output = nn.Conv1d(d, 3, 1)
        self.register_buffer("pitch", pooling(9))
        self.register_buffer("weight", pooling(5))
        self.register_buffer("positions", torch.arange(MAXIMUM))

    def forward(self, x, n):
        x = x.transpose(1, 2)
        mask = self.positions[None, None, :] < n[:, None, None]
        for layer in self.layers:
            x = nn.functional.leaky_relu(layer(x), 0.1) * mask
        raw = self.output(x)
        a = torch.bmm(raw[:, :1], self.pitch[n].transpose(1, 2)).squeeze(1)
        b = torch.bmm(raw[:, 1:], self.weight[n].transpose(1, 2)).flatten(1)
        return torch.cat([a, b], -1)


def groups(x):
    return [round(float(v.mean()), 5) for v in torch.split(x, [9, 5, 5])]


@torch.no_grad()
def export(net, train, dev, scale, meta, a, step):
    from export_voice import quant

    model = deepcopy(net).cpu().eval()
    params = []
    for layer in [*model.layers, model.output]:
        params.append(linear(layer))
        x = layer.weight.transpose(1, 2)
        layer.weight.copy_(quant(x.reshape(len(x), -1))[2].reshape_as(x).transpose(1, 2))
    model.to(a.device)

    def estimate(bank):
        x, _, n = bank
        return torch.cat([model(b, l) for b, l in zip(x.split(128), n.split(128))])

    fit = estimate(train)
    mean = fit.mean(0)
    gain = (1 / fit.std(0, unbiased=False).clamp_min(0.01)).clamp(1, 6)
    test = estimate(dev) - mean
    truth = dev[1]
    score = (truth - test).square().mean(0)
    baseline = truth.square().mean(0)
    rho = ((test - test.mean(0)) * (truth - truth.mean(0))).mean(0) / (test.std(0) * truth.std(0)).clamp_min(
        1e-5
    )
    metrics = {
        "error": np.sqrt(groups(score)).round(5).tolist(),
        "baseline": np.sqrt(groups(baseline)).round(5).tolist(),
        "correlation": groups(rho),
    }
    print(
        step,
        "error",
        metrics["error"],
        "correlation",
        metrics["correlation"],
        "gain",
        groups(gain),
        flush=True,
    )
    cues = {
        "layers": params,
        "sigma": SIGMA,
        "center": mean.cpu().double().numpy().round(7).tolist(),
        "scale": scale.round(7).tolist(),
        "expansion": gain.cpu().double().numpy().round(6).tolist(),
        "extra": a.extra,
    }
    report = {"cues": cues, "config": dict(meta, step=step, **metrics)}
    with (a.out / f"step-{step}.json").open("x") as stream:
        json.dump(report, stream, separators=(",", ":"), allow_nan=False)


def train(a):
    torch.manual_seed(0)
    torch.set_float32_matmul_precision("highest")
    files = [a.data / (name + "-phrases.npz") for name in CHARACTERS]
    public, means, scale, primary = batches(files, a.device, labels=a.labels)
    test, _, _, _ = batches(files, a.device, "dev", a.labels, means, scale)
    names = sorted(a.select.read_text().split())
    secondary, _, _, pretraining = batches([a.readers / (s + ".npz") for s in names], a.device)
    config = {
        "architecture": "temporal",
        "primary": primary,
        "pretraining": pretraining,
        "readers": len(names),
        "seed": 0,
        "total": a.steps,
        "adapt": a.adapt,
        "width": a.width,
        "dilation": a.dilation,
        "batch": a.batch,
        "cast": a.primary,
        "lr": a.lr,
        "extra": a.extra,
        "train": len(public[0]),
        "other": len(secondary[0]),
        "dev": len(test[0]),
    }
    one, two = [data_order(bank, a.batch) for bank in (public, secondary)]
    a.out.mkdir(parents=True, exist_ok=False)
    model = Preference(a.width, a.dilation).to(a.device)
    started = time.monotonic()
    for phase, steps, rate in [(0, a.steps, a.lr), (a.steps, a.adapt, a.lr * 0.24)]:
        if steps <= 0:
            continue
        opt = torch.optim.AdamW(
            model.parameters(), lr=rate, weight_decay=0.12, fused=a.device.startswith("cuda")
        )
        schedule = torch.optim.lr_scheduler.OneCycleLR(opt, rate, steps, pct_start=0.1)
        for i in range(steps):
            if phase:
                x, y, n = one(i)
            else:
                x, y, n = [torch.cat(pair) for pair in zip(one(i, a.primary), two(i, a.batch - a.primary))]
            pred = model(x, n)
            error = (pred - y).square()
            # Give each of the three signals the same weight.
            loss = torch.stack([v.mean() for v in error.split([9, 5, 5], dim=1)]).mean()
            opt.zero_grad(set_to_none=True)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            schedule.step()
            step = phase + i + 1
            if step in (1, a.steps, a.steps + a.adapt) or step % a.every == 0:
                print(
                    "time",
                    round(time.monotonic() - started, 1),
                    "train",
                    round(float(loss.detach()), 5),
                    flush=True,
                )
                export(model, public, test, scale, config, a, step)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for name in ["data", "labels", "readers", "select", "out"]:
        p.add_argument("--" + name, type=Path, required=True)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--lr", type=float, default=0.0022)
    p.add_argument("--dilation", type=int, nargs="+", default=[1, 2, 1])
    for k, v in {
        "width": 28,
        "batch": 112,
        "primary": 20,
        "steps": 18000,
        "every": 1500,
        "adapt": 900,
        "extra": 168,
    }.items():
        p.add_argument("--" + k, type=int, default=v)
    a = p.parse_args()
    if not 0 < a.primary < a.batch or a.steps <= 10 or a.adapt < 0 or a.every < 1:
        p.error("Use a mixed batch and positive schedule")
    train(a)
