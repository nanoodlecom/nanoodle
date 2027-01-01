"""Learn coarticulation with other readers, then tune the compact filter for the four voices.
There is one small learned embedding per reader, folded into the first kernel at export.
"""

import argparse
import hashlib
import os
import time
from pathlib import Path

import numpy as np
import torch
from phrases import CHARACTERS, MEAS, PHONES, STEPS, packed
from torch import nn


class Articulate(nn.Module):
    def __init__(self, features, width, kernels, skip=0.0):
        super().__init__()
        self.skip = skip

        def layer(i, o, k):
            d = max(1, k // 2)
            s = 1 if k == 1 else 3
            return nn.Sequential(
                nn.Conv1d(i, o, s, dilation=d, padding=(s // 2) * d, bias=False), nn.BatchNorm1d(o), nn.ReLU()
            )

        self.encode = nn.ModuleList()
        ch = features
        for k in kernels:
            self.encode.append(layer(ch, width, k))
            ch = width
        z = width // 2
        self.duration = nn.Conv1d(width, 1, 1)
        self.expand = layer(width, z * 3, 1)
        self.decode = nn.ModuleList([layer(z, z, 3), layer(z, z, 3)])
        self.last = nn.Conv1d(z, MEAS * 3, 1)

    def block(self, layer, x):
        if self.skip:
            return torch.relu(layer[1](layer[0](x)) + x * self.skip)
        return layer(x)

    def forward(self, v):
        mask = v.abs().sum(dim=2, keepdim=True).transpose(1, 2) > 0
        x = v.transpose(1, 2)
        x = self.encode[0](x) * mask
        for i in range(1, len(self.encode)):
            x = self.block(self.encode[i], x) * mask
        duration = self.duration(x)
        n, _, t = x.shape
        x = self.expand(x).reshape(n, 3, -1, t).permute(0, 2, 3, 1).reshape(n, -1, t * 3)
        mask = mask.repeat_interleave(3, 2)
        x = x * mask
        for layer in self.decode:
            x = self.block(layer, x) * mask
        y = self.last(x).transpose(1, 2).reshape(n, t, MEAS * 9)
        return torch.cat([duration.transpose(1, 2), y], -1)


def objective(pred, y):
    w = y[..., 0]
    d = pred - y[:, :, 1:]
    time = d[:, :, 0]
    shape = d[:, :, 1:].reshape(*d.shape[:2], STEPS, MEAS)
    robust = torch.sqrt(shape.square() + 0.18**2) - 0.18
    spec = shape[:, :, :, 10:]
    dc = spec.mean(-1)
    delta = spec.diff(dim=2).abs().mean((2, 3))
    envelope = (spec - dc[:, :, :, None]).abs().mean((2, 3))
    grad = spec.diff(dim=3).abs().mean((2, 3))
    per = (
        time.abs() * 0.19
        + robust[..., 0].mean(2) * 0.11
        + robust[..., 1].mean(2) * 0.20
        + robust[..., 2].mean(2) * 0.12
        + robust[..., 3:10].mean((2, 3)) * 0.12
        + robust[..., 10:].mean((2, 3)) * 0.8
        + 0.20 * delta
        + 0.35 * envelope
        + 0.4 * grad
    )
    return (w * per).sum() / w.sum()


@torch.no_grad()
def validate(net, tensors, batch, center, scale):
    net.eval()
    vals = []
    X, Y = tensors
    for x, y in zip(X.split(batch), Y.split(batch)):
        pred = net(x)
        mask = y[..., 0] > 0.9
        p = pred[mask] * scale + center
        ref = y[mask][:, 1:] * scale + center
        a = p[:, 1:].reshape(-1, MEAS)
        b = ref[:, 1:].reshape(-1, MEAS)
        voiced = b[:, 2] > 0.5
        score = [
            objective(pred, y),
            80 * (p[:, 0].exp() - ref[:, 0].exp()).abs().mean(),
            8.686 * (a[:, 10:] - b[:, 10:]).abs().mean(),
            (a[voiced, 0] - b[voiced, 0]).abs().mean(),
            ((a[:, 2] > 0.5) == voiced).float().mean(),
        ]
        vals.append(torch.stack(score))
    net.train()
    return torch.stack(vals).mean(0).tolist()


N = len(PHONES)
S = len(CHARACTERS)
EMBED = 12


def make_readers(files, length, center, scale, device):
    n = []
    for filename in files:
        with np.load(filename) as f:
            lengths = f["n"]
            if max(lengths) > length:
                raise ValueError("Unexpected phrase length")
            n.append(len(lengths))
    X = torch.zeros(sum(n), length, N + S + 16, dtype=torch.float16, device=device)
    Y = torch.zeros(sum(n), length, len(center) + 1, dtype=torch.float16, device=device)
    speaker = torch.zeros(sum(n), device=device, dtype=torch.long)
    digest = hashlib.sha256()
    offset = 0
    num = phones = 0
    for k, (filename, count) in enumerate(zip(files, n)):
        with np.load(filename) as f:
            x, y, lens = [f[key] for key in ("x", "y", "n")]
            num += int(f["used"])
        for q in (x, y, lens):
            digest.update(q.tobytes())
        y = y.astype("f")
        y[:, 1:] = (y[:, 1:] - center) / scale
        ix = np.arange(count).repeat(lens)
        j = np.arange(len(x)) - (np.cumsum(lens) - lens).repeat(lens)
        for bank, values in zip((X, Y), (x, y)):
            tmp = np.zeros((count, length, values.shape[-1]), dtype="f2")
            tmp[ix, j] = values
            bank[offset : offset + count].copy_(torch.from_numpy(tmp))
        speaker[offset : offset + count] = k + S
        offset += count
        phones += len(x)
    print(
        "Pretraining",
        len(files),
        "speakers",
        num,
        "utterances",
        len(X),
        "phrases",
        phones,
        "phones",
        flush=True,
    )
    return (X, Y, speaker), digest.hexdigest()


def bake(net, embeds):
    # Project learned channels back to the four public one-hot speaker features.
    state = net.state_dict()
    key = "encode.0.0.weight"
    w = state[key]
    s = torch.einsum("oik,si->osk", w[:, N : N + EMBED], embeds.weight[:S])
    state[key] = torch.cat([w[:, :N], s, w[:, N + EMBED :]], dim=1)
    if net.skip:
        # Fold each identity into the centre tap of the same-width filter.
        for prefix, layers, first in (("encode", net.encode, 1), ("decode", net.decode, 0)):
            for index in range(first, len(layers)):
                layer = layers[index]
                root = f"{prefix}.{index}."
                kernel, norm = layer[0], layer[1]
                sd = (norm.running_var + norm.eps).sqrt()
                gain = norm.weight / sd
                fused = kernel.weight * gain[:, None, None]
                fused[:, :, kernel.kernel_size[0] // 2].diagonal().add_(net.skip)
                state[root + "0.weight"] = fused
                state[root + "1.weight"] = sd
                state[root + "1.bias"] = norm.bias - norm.running_mean * gain
                state[root + "1.running_mean"] = torch.zeros_like(norm.running_mean)
    return state


def data_order(data, batch):
    # A deterministic permutation with a coprime stride avoids drawing a sampler.
    n = len(data[0])
    if n < batch:
        raise ValueError("Insufficient data")
    stride = int(n * 0.618)
    while np.gcd(stride, n) != 1:
        stride += 1
    order = (torch.arange(n, device=data[0].device) * stride) % n
    order = torch.cat([order, order[:batch]])

    def get(i, number=batch):
        pos = (i * number) % n
        ix = order[pos : pos + number]
        return tuple(v[ix].float() if j < 2 else v[ix] for j, v in enumerate(data))

    return get


def train(a):
    start = time.monotonic()
    out = a.out
    out.mkdir(exist_ok=True, parents=True)
    if (out / "state.pt").exists() and not a.resume:
        raise ValueError("Use a new directory or --resume.")
    d = torch.device(a.device)
    torch.manual_seed(0)
    torch.backends.cudnn.allow_tf32 = True
    torch.set_float32_matmul_precision("high")
    data, center, scale, arctic = packed(a.data, CHARACTERS)
    C, SD = (torch.from_numpy(v).to(d) for v in (center, scale))
    public, dev = [tuple(torch.from_numpy(x).to(d) for x in data[key]) for key in ("train", "dev")]
    del data
    X, Y = public
    width = a.width
    length = X.shape[1]
    xdim = X.shape[2]
    names = sorted(a.readers.glob("*.npz"))
    if a.select:
        chosen = set(a.select.read_text().split())
        names = [p for p in names if p.stem in chosen]
        if len(names) != len(chosen):
            raise ValueError("Missing pretraining readers")
    if not 0 < a.primary < a.batch:
        raise ValueError("Reserve places for both data sources in each batch.")
    if not names:
        raise ValueError("No readers")
    secondary, digest = make_readers(names, length, center, scale, d)
    primary = (X, Y, X[:, 0, N : N + S].argmax(-1))
    config = {
        "network": "anchors",
        "speakers": CHARACTERS,
        "width": width,
        "features": xdim,
        "kernels": a.kernels,
        "data": arctic,
        "seed": 0,
        "torch": str(torch.__version__),
        "steps": a.steps,
        "tune": a.tune,
        "lr": a.lr,
        "lr_tune": a.lr_tune,
        "batch": a.batch,
        "primary": a.primary,
        "libri": digest,
        "readers": len(names),
        "embeddings": EMBED,
    }
    if a.skip:
        config["skip"] = a.skip
    print("Training", config, flush=True)
    net = Articulate(xdim + EMBED - S, width, a.kernels, a.skip).to(d)
    table = nn.Embedding(S + len(names), EMBED).to(d)
    fitted = Articulate(xdim, width, a.kernels).to(d)
    params = list(net.parameters()) + list(table.parameters())
    first, other = (data_order(bank, a.batch) for bank in (primary, secondary))
    offset = 0
    best = float("inf")
    resume = None
    if a.resume:
        resume = torch.load(out / "state.pt", map_location="cpu", weights_only=True)
        if resume["config"] != config:
            raise ValueError("Checkpoint uses different data/settings")
        net.load_state_dict(resume["net"])
        table.load_state_dict(resume["table"])
        offset = resume["step"]
        best = resume["best"]
    for phase, steps, lr in [(0, a.steps, a.lr), (a.steps, a.tune, a.lr_tune)]:
        if phase + steps <= offset:
            continue
        opt = torch.optim.AdamW(params, lr=lr, weight_decay=0.08, fused=d.type == "cuda")
        schedule = torch.optim.lr_scheduler.OneCycleLR(
            opt, lr, steps, pct_start=0.06, div_factor=6, final_div_factor=18
        )
        if offset > phase and resume is not None:
            opt.load_state_dict(resume["opt"])
            schedule.load_state_dict(resume["schedule"])
        for step in range(max(phase, offset), phase + steps):
            if phase:
                x, y, ids = first(step - phase)
            else:
                x, y, ids = (
                    torch.cat(pair, 0)
                    for pair in zip(first(step, a.primary), other(step, a.batch - a.primary))
                )
            mask = x[:, :, :N].sum(-1, keepdim=True) > 0.5
            vh = torch.cat([x[:, :, :N], table(ids)[:, None, :] * mask, x[:, :, N + S :]], -1)
            prediction = net(vh)
            loss = objective(prediction, y)
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(params, 1.0)
            opt.step()
            schedule.step()
            k = step + 1
            if k in (1, a.steps, a.steps + a.tune, a.stop) or k % a.every == 0:
                with torch.no_grad():
                    fitted.load_state_dict(bake(net, table))
                    val = validate(fitted, dev, a.batch, C, SD)
                print(
                    f"{k:6} {time.monotonic() - start:6.1f}s train {float(loss.detach()):.5f} dev {val[0]:.5f} duration {val[1]:.2f}ms spectrum {val[2]:.3f}dB pitch {val[3]:.3f}ST voiced {val[4]:.3f}",
                    flush=True,
                )
                payload = {
                    "config": config,
                    "step": k,
                    "dev": val,
                    "model": fitted.state_dict(),
                    "center": C,
                    "scale": SD,
                }
                if val[0] < best:
                    best = val[0]
                    torch.save(payload, out / "best.tmp")
                    os.replace(out / "best.tmp", out / "best.pt")
                if k % 1000 == 0 or k in (a.stop, a.steps, a.steps + a.tune):
                    torch.save(payload, out / f"snapshot-{k:05d}.pt")
                    torch.save(
                        {
                            "config": config,
                            "step": k,
                            "best": best,
                            "net": net.state_dict(),
                            "table": table.state_dict(),
                            "opt": opt.state_dict(),
                            "schedule": schedule.state_dict(),
                        },
                        out / "state.tmp",
                    )
                    os.replace(out / "state.tmp", out / "state.pt")
                if k == a.stop:
                    return
        del opt, schedule
    print("best", best, flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for key in ("data", "readers", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--width", type=int, default=160)
    p.add_argument("--skip", type=float, default=0.0)
    p.add_argument("--kernels", type=int, nargs="+", default=[3, 3, 3, 5, 1])
    p.add_argument("--steps", type=int, default=12000)
    p.add_argument("--tune", type=int, default=4000)
    p.add_argument("--primary", type=int, default=10)
    p.add_argument("--batch", type=int, default=40)
    p.add_argument("--every", type=int, default=500)
    p.add_argument("--lr", type=float, default=0.0030)
    p.add_argument("--lr-tune", type=float, default=0.0016)
    p.add_argument(
        "--select", type=Path, help="List of reader IDs, one per line. Defaults to all available readers."
    )
    p.add_argument("--stop", type=int)
    p.add_argument("--resume", action="store_true")
    a = p.parse_args()
    train(a)
