"""Shape the individual cycles of a voice, using the game's two ParticleGAN sources.

Train on aligned speech. Pulse position and breath come from the same JavaScript
generators the player uses. The raw game signal is a skip connection, so this
small, deterministic audio filter can concentrate on texture and timing. The
training-only listeners see the actual waveform as well as its spectra.
"""

import argparse
import hashlib
import json
import time
from pathlib import Path

import torch
from render_train import HOP, Correction, Objective, Synth, read_data
from render_tune import Perceptual
from torch import nn
from torch.nn import functional as F

STRIDE = 16


class Cycles(nn.Module):
    """Predict overlapping 2 ms windows, using about 25 ms of local context."""

    def __init__(self, width=48, context=24, dilations=(1, 2, 4, 3, 1)):
        super().__init__()
        self.conditions = nn.ModuleList(
            [
                nn.Conv1d(78, width, 1),
                nn.Conv1d(width, context, 3, padding=1),
            ]
        )
        self.entry = nn.Conv1d(4 * STRIDE + context, width, 1)
        self.body = nn.ModuleList([nn.Conv1d(width, width, 3, padding=k, dilation=k) for k in dilations])
        self.out = nn.Conv1d(width, STRIDE * 2, 1)
        nn.init.zeros_(self.out.weight)
        nn.init.zeros_(self.out.bias)
        self.register_buffer("fade", torch.hann_window(STRIDE * 2))
        self.register_buffer("center", torch.tensor([0.0, -3.0, 0.6] + [0.6] * 7 + [-5.0] * 64 + [0.25] * 4))
        self.register_buffer("scale", torch.tensor([1.0, 0.65, 2.0] + [2.0] * 7 + [0.48] * 64 + [3.0] * 4))

    def forward(self, frames, timbre, sources, raw):
        b, n = frames.shape[:2]
        blocks = n * HOP // STRIDE
        cond = torch.cat(
            [(frames[..., :1] / 150.0).log2(), frames[..., 1:], timbre[:, None].expand(-1, n, -1)], -1
        )
        cond = ((cond - self.center) * self.scale).transpose(1, 2)
        for layer in self.conditions:
            cond = F.leaky_relu(layer(cond), 0.12)
        # A frame is centred at its first sample. Interpolate at the block centre.
        t = (torch.arange(blocks, device=frames.device) + 0.5) * (STRIDE / HOP)
        j = t.long()
        next_j = (j + 1).clamp_max(n - 1)
        cond = torch.lerp(cond[:, :, j], cond[:, :, next_j], t - j)
        # Estimates of the short-term level avoid amplifying noise in a pause.
        rms = raw.reshape(b, n, HOP).square().mean(2)
        rms = F.avg_pool1d(rms[:, None], 3, 1, 1, count_include_pad=False).squeeze(1)
        level = torch.lerp(rms[:, j], rms[:, next_j], t - j).add(1.0e-6).sqrt()[:, :, None]
        a = raw.reshape(b, blocks, STRIDE) / level
        d = F.pad(raw.diff(dim=1), (1, 0)).reshape(b, blocks, STRIDE) / level
        signals = sources.transpose(1, 2).reshape(b, 2, blocks, STRIDE)
        x = torch.cat((a, d * 2.0, signals[:, 0], signals[:, 1]), dim=-1)
        x = torch.cat((x.clamp(-4.0, 4.0).transpose(1, 2), cond), dim=1)
        x = F.leaky_relu(self.entry(x), 0.12)
        for layer in self.body:
            x = F.leaky_relu(layer(x), 0.12) + x * 0.72
        # The centre of one prediction is halfway through a 1 ms block.
        predicted = torch.tanh(self.out(x).transpose(1, 2)) * (1.35 * level) * self.fade
        added = F.fold(
            predicted.transpose(1, 2), (1, STRIDE * (blocks + 1)), (1, STRIDE * 2), stride=(1, STRIDE)
        )
        delta = added[:, 0, 0, STRIDE // 2 : STRIDE // 2 + raw.shape[-1]]
        return raw + delta


class Period(nn.Module):
    """Compare waveform shapes on a grid that cuts across subband boundaries."""

    def __init__(self, spacing):
        super().__init__()
        self.spacing = spacing
        self.layers = nn.ModuleList()
        prev = 2
        for width, stride in [(16, 3), (32, 3), (48, 3), (64, 2), (64, 1)]:
            self.layers.append(nn.Conv2d(prev, width, (5, 1), (stride, 1), (2, 0)))
            prev = width
        self.out = nn.Conv2d(prev, 1, (3, 1), padding=(1, 0))

    def forward(self, wave):
        n = wave.shape[-1] // self.spacing * self.spacing
        x = wave[:, :n]
        v = torch.stack((8.0 * x, 16.0 * F.pad(x.diff(dim=1), (1, 0))), 1)
        v = v.reshape(len(wave), 2, -1, self.spacing)
        features = []
        for layer in self.layers:
            v = F.leaky_relu(layer(v), 0.15)
            features.append(v)
        return self.out(v), features


def run(a):
    torch.manual_seed(0)
    torch.set_float32_matmul_precision("highest")
    torch.backends.cudnn.allow_tf32 = True
    device = torch.device(a.device)
    a.out.mkdir(parents=True, exist_ok=False)
    load = torch.load(a.source, weights_only=True, map_location=device)
    c = load["config"]
    raw = (a.data / "index.json").read_bytes()
    index = json.loads(raw)
    if c["index"] != hashlib.sha256(raw).hexdigest():
        raise ValueError("Use the same alignment as the spectral renderer.")
    cfg = dict(
        {k: v for k, v in vars(a).items() if k not in ("data", "source", "out")},
        source=hashlib.sha256(a.source.read_bytes()).hexdigest(),
        index=c["index"],
        start=load["step"],
        seed=0,
        torch=str(torch.__version__),
    )
    print(cfg, flush=True)
    profiles = torch.tensor(index["timbre"], device=device)
    post = Correction(c["width"], c["outputs"], c.get("detail", False)).to(device)
    post.load_state_dict(load["model"])
    post.eval().requires_grad_(False)
    synth = Synth(a.length, index["colour"], c["outputs"]).to(device)
    model = Cycles(a.width, a.context, a.dilations).to(device)
    judges = Perceptual(a.resolutions).to(device)
    judges.judges.extend([Period(k).to(device) for k in a.periods])
    measure = Objective().to(device)
    train, dev = [read_data(index, a.data, k, a.length, device) for k in ("train", "dev")]
    margin = 8 * HOP

    def apply(batch, k):
        x, signals, s, reference = batch(k, a.batch)
        with torch.no_grad():
            y = synth(x, signals, s, post(x, profiles[s]) * a.mix)
        pred = model(x, profiles[s], signals, y)
        delta = pred - y
        select = slice(margin, -margin)
        relative = (delta[:, select].square().mean(1) / (y[:, select].square().mean(1) + 1.0e-5)).mean()
        return pred[:, select], reference[:, select], relative

    def optimizer(net, lr):
        opt = torch.optim.AdamW(
            net.parameters(), lr=lr, betas=(0.8, 0.99), weight_decay=0.005, fused=device.type == "cuda"
        )
        decay = torch.optim.lr_scheduler.CosineAnnealingLR(opt, a.steps, lr * 0.15)

        def update(loss):
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 2.0)
            opt.step()
            decay.step()

        return update

    fit = optimizer(model, a.lr)
    listen = optimizer(judges, a.critic)
    no_delta = torch.zeros(1, 2, device=device)
    start = time.monotonic()

    @torch.no_grad()
    def evaluate():
        stats = []
        for k in range(a.validation):
            y, ref, energy = apply(dev, k)
            error = measure(y, ref, no_delta)
            score, match = judges(y, ref, False)
            dc = judges(y, ref, True)
            stats.append(torch.stack((error, energy, score, match, dc)))
        summary = torch.stack(stats).mean(0)
        if not torch.isfinite(summary).all():
            raise ArithmeticError("Non-finite waveform model")
        return [round(v, 6) for v in summary.tolist()]

    for step in range(a.steps + 1):
        if step:
            y, ref, energy = apply(train, step - 1)
            error = measure(y, ref, no_delta)
            loss = error + a.penalty * energy
            strength = max(0.0, min(1.0, (step - a.warmup) / 1500.0))
            if strength and (a.feature or a.score):
                judges.requires_grad_(True)
                listen(judges(y.detach(), ref, True))
                judges.requires_grad_(False)
                score, feature = judges(y, ref, False)
                loss = loss + strength * (a.feature * feature + a.score * score)
            fit(loss)
        if step % a.every == 0 or step == a.steps or step == a.warmup:
            stats = evaluate()
            if step:
                state = {"step": step, "config": cfg, "model": model.state_dict(), "dev": stats}
                torch.save(state, a.out / f"snapshot-{step:05d}.pt")
            print(step, round(time.monotonic() - start, 1), "dev", *stats, flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("source", "data", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--length", type=int, default=80)
    p.add_argument("--batch", type=int, default=12)
    p.add_argument("--width", type=int, default=48)
    p.add_argument("--context", type=int, default=24)
    p.add_argument("--dilations", type=int, nargs="+", default=[1, 2, 4, 3, 1])
    p.add_argument("--lr", type=float, default=0.00045)
    p.add_argument("--critic", type=float, default=0.00015)
    p.add_argument("--mix", type=float, default=0.56)
    p.add_argument("--periods", type=int, nargs="+", default=[3, 7, 13])
    p.add_argument("--resolutions", type=int, nargs="+", default=[256, 640])
    p.add_argument("--feature", type=float, default=0.185)
    p.add_argument("--score", type=float, default=0.125)
    p.add_argument("--penalty", type=float, default=0.04)
    p.add_argument("--warmup", type=int, default=1500)
    p.add_argument("--validation", type=int, default=18)
    p.add_argument("--every", type=int, default=2000)
    p.add_argument("--steps", type=int, default=24000)
    run(p.parse_args())
