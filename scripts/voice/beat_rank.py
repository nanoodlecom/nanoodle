"""Use the phone context to rank connected ParticleGAN syllables.

Predict what should stand out relative to the neighbouring vowels. The
targets use the recorded contour, but the inputs are linguistic only.
At playback compare these preferences with the chosen delivery and
acoustic prediction. Adjust the *scores* for the generated rows once,
before the existing shortest-path search. The scorer produces no audio.
"""

import argparse
import hashlib
import json
import time
from copy import deepcopy
from pathlib import Path

import numpy as np
import torch
from export_voice import linear, quant
from phrases import CHARACTERS, MEAS, STEPS
from prosody_rank import MAXIMUM, D, input_only
from torch import nn
from train import data_order

RADIUS = 5.0
SCALE = np.array([1.7, 1.7, 1.7, 0.34, 0.48], dtype="f")
K = len(SCALE)


def targets(x, y, lengths):
    """Reassemble pitch from residual and measured broad contour offline."""
    vowel = x[:, :, -9] > 0.5
    frame = y[:, :, 2:].reshape(*vowel.shape, STEPS, MEAS)
    voice = frame[..., 2].mean(2) > 0.5
    valid = (np.arange(x.shape[1])[None, :] < lengths[:, None]) & voice & vowel
    pitch = frame[..., 0].reshape(*vowel.shape, 3, 3).mean(3) + 6 * x[:, :, -3:-2]
    energy = frame[..., 1][:, :, 2:7].mean(2)
    total = np.concatenate([pitch, y[:, :, 1:2], energy[:, :, None]], axis=2)
    ix = np.arange(x.shape[1], dtype="f")
    kernel = np.exp(-0.5 * ((ix[:, None] - ix[None, :]) / RADIUS) ** 2)
    weights = kernel[None] * valid[:, None, :]
    weights /= np.maximum(1.0e-9, weights.sum(2, keepdims=True))
    mean = weights @ total
    mean[:, :, :3] = mean[:, :, :3].mean(2, keepdims=True)
    standardized = ((total - mean) / SCALE).clip(-3.0, 3.0)
    return np.concatenate([standardized, valid[:, :, None]], axis=2).astype("f")


def linguistic(samples, counts, role):
    # Different phrases share a padded batch. Encode each phrase's own
    # length. Never expose the batch maximum or the next phrase's phones.
    keep = np.arange(samples.shape[1])[None, :] < counts[:, None]
    out = input_only(samples, role)
    n = counts[:, None] - 2
    out[:, :, -3] = np.minimum(n / 45.0, 1.5)
    out[:, :, -2] = np.log1p(n) / 4.0
    out[~keep] = 0
    return out


def load(files, dev=False, primary=True):
    """Fit only on training transcripts. Keep the stripped inputs in RAM."""
    prefix = ("dev" if dev else "train") if primary else ""
    rows = []
    fingerprint = hashlib.sha256()
    for i, file in enumerate(files):
        with np.load(file, allow_pickle=False) as archive:
            x, y, n = (archive[prefix + key] for key in ("x", "y", "n"))
        if len(x) != n.sum() or len(y) != len(x) or x.shape[1] != D:
            raise ValueError(f"Bad phrase dimensions in {file.name}")
        for v in (x, y, n):
            fingerprint.update(v.tobytes())
        offset = n.cumsum() - n
        for b in range(0, len(n), 128):
            count = n[b : b + 128].astype("i8")
            width = int(count.max())
            if width > MAXIMUM:
                raise ValueError(f"{file.name} has {width} phones in a phrase")
            positions = offset[b : b + 128, None] + np.arange(width)
            positions = np.minimum(positions, len(x) - 1)
            samples = x[positions].astype("f")
            out = targets(samples, y[positions].astype("f"), count)
            data = linguistic(samples, count, i if primary else None)
            pack = np.zeros((len(count), MAXIMUM, D + K + 1), "f")
            pack[:, :width, :D] = data
            pack[:, :width, D:] = out
            pack[np.arange(MAXIMUM)[None] >= count[:, None]] = 0.0
            rows.append((pack, count))
        if i and i % 50 == 0:
            print(i, "readers", flush=True)
    packed, lengths = (np.concatenate(items) for items in zip(*rows))
    if not np.isfinite(packed).all() or not packed[:, :, -1].any():
        raise ValueError("Need usable vowel measurements")
    print(prefix or "pretraining", len(packed), "phrases", int(packed[:, :, -1].sum()), "vowels", flush=True)
    return (
        torch.from_numpy(packed[:, :, :D]),
        torch.from_numpy(packed[:, :, D:]),
        torch.from_numpy(lengths),
    ), fingerprint.hexdigest()


class BeatPreference(nn.Module):
    def __init__(self, width, dilation):
        super().__init__()
        self.layers = nn.ModuleList()
        channels = D
        for spacing in dilation:
            self.layers.append(nn.Conv1d(channels, width, 3, dilation=spacing, padding=spacing))
            channels = width
        self.output = nn.Conv1d(channels, K, 1)
        self.register_buffer("index", torch.arange(MAXIMUM))

    def forward(self, x, n):
        x = x.transpose(1, 2)
        mask = self.index[: x.shape[-1]][None, None, :] < n[:, None, None]
        for layer in self.layers:
            x = nn.functional.leaky_relu(layer(x), 0.1) * mask
        return self.output(x).transpose(1, 2)


def objective(out, labels, detail):
    """Relative accent, slope, curvature and transitions to the next vowel."""

    def robust(z):
        return torch.sqrt(1.0 + z.square()) - 1.0

    mask = labels[:, :, K]
    count = mask.sum().clamp_min(1.0)
    e = out - labels[:, :, :K]
    base = robust(e).mean(2)
    tilt = robust(e[:, :, 2] - e[:, :, 0])
    bend = robust(e[:, :, 1] - 0.5 * (e[:, :, 2] + e[:, :, 0]))
    value = ((base + 0.21 * tilt + 0.34 * bend) * mask).sum() / count
    # The pair immediately to the left. Skip leading vowels without a pair.
    pos = torch.arange(1, e.shape[1] + 1, device=e.device)
    prev = torch.cummax((pos[None] * mask.long())[:, :-1], dim=1).values
    valid = (prev > 0) * mask[:, 1:]
    last = torch.gather(e, 1, (prev - 1).clamp_min(0)[:, :, None].expand(-1, -1, K))
    step = robust(e[:, 1:] - last).mean(2)
    return value + detail * (step * valid).sum() / valid.sum().clamp_min(1.0)


def reporting(x, y, good):
    def details(v):
        return torch.stack(
            [v[:, :3].mean(1), v[:, 2] - v[:, 0], v[:, 1] - 0.5 * (v[:, 0] + v[:, 2]), v[:, 3], v[:, 4]], 1
        )

    def metric(v):
        return v.detach().cpu().double().numpy().round(5).tolist()

    a, b = details(x[good]), details(y[good])
    err = (a - b).square().mean(0)
    rho = ((a - a.mean(0)) * (b - b.mean(0))).mean(0) / (a.std(0) * b.std(0)).clamp_min(1.0e-8)
    return {"correlation": metric(rho), "explained": metric(1 - err / b.square().mean(0).clamp_min(1.0e-8))}


@torch.no_grad()
def export(net, train, dev, meta, path, step):
    model = deepcopy(net).cpu().eval()
    params = []
    for layer in [*model.layers, model.output]:
        params.append(linear(layer))
        w = layer.weight.transpose(1, 2)
        layer.weight.copy_(quant(w.reshape(len(w), -1))[2].reshape_as(w).transpose(1, 2))
    model.to(dev[0].device)

    def test(bank):
        x, y, n = bank
        z = torch.cat([model(b, l) for b, l in zip(x.split(128), n.split(128))])
        return z, y[:, :, :K], y[:, :, K] > 0.5

    pred, ref, valid = test(train)
    # A fixed variance correction learned only on train. The same gain on
    # all three pitch anchors preserves within-vowel gradients.
    p = pred[valid].std(0)
    q = ref[valid].std(0)
    gain = (0.8 * q / p.clamp_min(0.01)).clamp(1.0, 1.8)
    gain[:3] = gain[:3].mean()
    z, y, m = test(dev)
    report = reporting(z, y, m)
    print(step, "pitch / turn / bend / time / level", report, flush=True)
    rule = {
        "layers": params,
        "scale": SCALE.astype(float).round(6).tolist(),
        "gain": gain.cpu().double().numpy().round(6).tolist(),
        "radius": RADIUS,
    }
    with (path / f"step-{step}.json").open("x") as f:
        json.dump(
            {"model": rule, "fit": dict(meta, step=step, **report)}, f, separators=(",", ":"), allow_nan=False
        )


def train(a):
    torch.set_num_threads(1)
    torch.manual_seed(0)
    torch.set_float32_matmul_precision("highest")
    main = [a.data / (name + "-phrases.npz") for name in CHARACTERS]
    readers = a.select.read_text().split()
    if len(set(readers)) != len(readers):
        raise ValueError("Duplicate readers")
    files = [a.readers / (s + ".npz") for s in readers]

    def tensor(part):
        return tuple(v.to(a.device) for v in part)

    corpus, digest = load(main)
    first = tensor(corpus)
    dev = tensor(load(main, dev=True)[0])
    extra, other = load(files, primary=False)
    secondary = tensor(extra)
    del extra
    one, two = [data_order(bank, a.batch) for bank in (first, secondary)]
    config = {
        "width": a.width,
        "dilation": a.dilation,
        "detail": a.detail,
        "data": digest,
        "other": other,
        "readers": len(readers),
        "steps": a.steps,
        "adapt": a.adapt,
        "lr": a.lr,
        "batch": a.batch,
        "primary": a.primary,
        "seed": 0,
        "torch": str(torch.__version__),
    }
    a.out.mkdir(exist_ok=False)
    print("Training", config, flush=True)
    model = BeatPreference(a.width, a.dilation).to(a.device)
    started = time.monotonic()
    for offset, count, rate in [(0, a.steps, a.lr), (a.steps, a.adapt, a.lr * 0.24)]:
        if not count:
            continue
        opt = torch.optim.AdamW(
            model.parameters(), lr=rate, weight_decay=0.15, fused=a.device.startswith("cuda")
        )
        lr = torch.optim.lr_scheduler.OneCycleLR(opt, rate, count, pct_start=0.12)
        for i in range(count):
            if offset:
                x, y, n = one(i)
            else:
                x, y, n = [torch.cat(pair) for pair in zip(one(i, a.primary), two(i, a.batch - a.primary))]
            loss = objective(model(x, n), y, a.detail)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            lr.step()
            step = offset + i + 1
            if step in (1, a.steps, a.steps + a.adapt) or step % a.every == 0:
                print(round(time.monotonic() - started, 1), float(loss.detach()), flush=True)
                export(model, first, dev, config, a.out, step)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for name in ["data", "readers", "select", "out"]:
        p.add_argument("--" + name, required=True, type=Path)
    p.add_argument("--steps", type=int, default=15600)
    p.add_argument("--adapt", type=int, default=1200)
    p.add_argument("--lr", type=float, default=0.0025)
    p.add_argument("--every", type=int, default=2400)
    p.add_argument("--batch", type=int, default=64)
    p.add_argument("--primary", type=int, default=9)
    p.add_argument("--width", type=int, default=64)
    p.add_argument("--dilation", type=int, nargs="+", default=[1, 1, 2, 3, 1])
    p.add_argument("--detail", type=float, default=0.85)
    p.add_argument("--device", default="cuda")
    train(p.parse_args())
