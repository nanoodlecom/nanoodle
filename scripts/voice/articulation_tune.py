"""Learn crisper transients with a training-only, phone-conditioned listener.

No new inputs at inference. The packaged acoustic filter remains a deterministic
function of the text and the speaker and delivery supplied by ParticleGAN.
Two scales of supervision help recover the short changes in sound that get lost
when an estimator averages many differently timed recordings of the same phone.
"""

import argparse
import hashlib
import time
from pathlib import Path

import torch
from phrases import CHARACTERS, MEAS, STEPS, packed
from torch import nn
from torch.nn import functional as F
from train import Articulate, N, data_order, objective, validate
from tune import align_releases, teach_reader


def features(y):
    f = y[..., 1:].reshape(*y.shape[:-1], STEPS, MEAS)
    # Pool into thirds. Exclude the pitch tracker and the voicing bit, since
    # a critic can trivially separate measured binary flags from soft estimates.
    x = f.reshape(*y.shape[:-1], 3, STEPS // 3, MEAS).mean(-2)
    levels = x[..., 1:2]
    power = x[..., 10:]
    bands = power - power.mean(-1, keepdim=True)
    edges = F.pad(bands.diff(dim=-1), (0, 1))
    return torch.cat((levels, bands, edges * 2), -1)


class Listener(nn.Module):
    def __init__(self, width=96):
        super().__init__()
        self.features = nn.Conv1d(129, width, 1)
        self.condition = nn.Conv1d(N + len(CHARACTERS), width, 1, bias=False)
        self.blocks = nn.ModuleList(
            [
                nn.Conv1d(width, width, 3, padding=1),
                nn.Conv1d(width, width, 3, stride=3),
                nn.Conv1d(width, width, 3, padding=1),
                nn.Conv1d(width, width, 3, padding=1),
            ]
        )
        self.step = nn.Conv1d(width, 1, 1)
        self.phone = nn.Conv1d(width, 1, 1)

    def forward(self, f, x, w):
        active = w[:, None]
        m = active.repeat_interleave(3, -1)
        condition = self.condition(x[..., : N + len(CHARACTERS)].transpose(1, 2))
        z = self.features(f.flatten(1, 2).transpose(1, 2))
        z = F.leaky_relu(z + condition.repeat_interleave(3, -1), 0.2) * m
        layers = [(z, m)]
        for j, block in enumerate(self.blocks):
            if j == 1:
                m = active
            z = F.leaky_relu(block(z), 0.2) * m
            layers.append((z, m))
        a = self.step(layers[1][0])
        b = self.phone(z)
        return ((a, layers[1][1]), (b, active)), layers


def perceptual(listener, generated, target, x, w, train):
    scores, layers = listener(torch.cat((generated, target)), x.repeat(2, 1, 1), w.repeat(2, 1))
    terms = []
    for s, m in scores:
        fake, real = s.chunk(2)
        mask = m[: len(w)]
        value = 0.5 * (fake.square() + (1 - real).square()) if train else (1 - fake).square()
        terms.append((value * mask).sum() / mask.sum().clamp_min(1))
    score = torch.stack(terms).mean()
    if train:
        return score
    distance = []
    for z, m in layers:
        fake, real = z.chunk(2)
        distance.append((fake - real).abs().mean() / real.detach().abs().mean().clamp_min(0.04))
    return score, torch.stack(distance).mean()


def motion(pred, target, w):
    # Total motion within each sound, independent of the exact release time.
    def dynamics(v):
        x = v[..., 1:].reshape(*v.shape[:-1], STEPS, MEAS)
        y = x[..., 10:]
        curve = y - y.mean(-1, keepdim=True)
        detail = y.diff(dim=-1)
        return torch.stack(
            (
                curve.diff(dim=-2).abs().sum(-2).mean(-1),
                x[..., 1].diff(dim=-1).abs().sum(-1) * 0.5,
                detail.abs().mean((-2, -1)) * 2,
                curve.amax(-1).mean(-1) * 0.5,
            ),
            dim=-1,
        )

    per = (dynamics(pred) - dynamics(target)).abs().mean(-1)
    return (per * w).sum() / w.sum().clamp_min(1)


def run(a):
    a.out.mkdir(parents=True, exist_ok=False)
    torch.manual_seed(0)
    torch.backends.cudnn.allow_tf32 = True
    torch.set_float32_matmul_precision("high")
    device = torch.device(a.device)
    ref = torch.load(a.source, weights_only=True, map_location=device)
    data, center, scale, digest = packed(a.data, CHARACTERS)
    config = ref["config"].copy()
    if config["data"] != digest:
        raise ValueError("Mismatched speaker data")
    c, sd = [torch.from_numpy(v).to(device) for v in (center, scale)]
    assert torch.equal(c, ref["center"]) and torch.equal(sd, ref["scale"])
    public, dev = [tuple(torch.from_numpy(x).to(device) for x in data[k]) for k in ("train", "dev")]
    del data
    reader = teach_reader(public, dev, device, 1800)
    batch = data_order(align_releases(*public, sd), a.batch)
    cfg = {k: v for k, v in vars(a).items() if k not in ("data", "out", "source")}
    config["articulation"] = dict(
        cfg,
        seed=0,
        source=hashlib.sha256(a.source.read_bytes()).hexdigest(),
        start=ref["step"],
        reader=1800,
        torch=str(torch.__version__),
    )
    print(config["articulation"], flush=True)
    net = Articulate.from_config(config).to(device)
    net.load_state_dict(ref["model"])
    net.eval()
    listener = Listener().to(device)

    def optimizer(model, lr):
        opt = torch.optim.AdamW(
            model.parameters(), lr=lr, betas=(0.8, 0.99), weight_decay=0.025, fused=device.type == "cuda"
        )
        decay = torch.optim.lr_scheduler.CosineAnnealingLR(opt, a.steps, lr * 0.12)

        def update(loss):
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 1.0)
            opt.step()
            decay.step()

        return update

    fit = optimizer(net, a.lr)
    judge = optimizer(listener, 0.0002)
    sums = []
    start = time.monotonic()
    for i in range(a.steps):
        x, y = batch(i)
        w = (y[..., 0] > 0.9).float()
        target = y[..., 1:]
        pred = net(x)
        l1 = objective(pred, y)
        pho = F.cross_entropy(reader(pred), x[..., :N].argmax(-1).flatten(), reduction="none")
        ce = (pho * w.flatten()).sum() / w.sum().clamp_min(1)
        flux = motion(pred, target, w)
        if a.score or a.feature:
            gen, real = features(pred), features(target)
            listener.requires_grad_(True)
            critic = perceptual(listener, gen.detach(), real, x, w, True)
            judge(critic)
            listener.requires_grad_(False)
            score, fm = perceptual(listener, gen, real, x, w, False)
        else:
            critic = score = fm = torch.zeros((), device=device)
        strength = min(1.0, i / 400.0)
        loss = l1 + ce * a.phones + flux * a.motion + strength * (score * a.score + fm * a.feature)
        fit(loss)
        sums.append(torch.stack((l1, ce, flux, score, fm, critic)).detach())
        if (i + 1) % a.every == 0 or i + 1 == a.steps:
            summary = torch.stack(sums).mean(0)
            sums.clear()
            if not torch.isfinite(summary).all():
                raise ArithmeticError("Non-finite training loss")
            stats = validate(net, dev, a.batch, c, sd)
            net.eval()
            step = i + 1
            state = {
                "config": config,
                "step": ref["step"] + step,
                "dev": stats,
                "model": net.state_dict(),
                "center": c,
                "scale": sd,
            }
            torch.save(state, a.out / f"snapshot-{step:05d}.pt")
            print(
                step,
                round(time.monotonic() - start, 1),
                "train",
                *(round(x, 4) for x in summary.tolist()),
                "dev",
                *(round(x, 4) for x in stats),
                flush=True,
            )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("source", "data", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--batch", type=int, default=32)
    p.add_argument("--lr", type=float, default=0.000075)
    p.add_argument("--steps", type=int, default=6400)
    p.add_argument("--every", type=int, default=800)
    p.add_argument("--motion", type=float, default=0.18)
    p.add_argument("--phones", type=float, default=0.075)
    p.add_argument("--score", type=float, default=0.045)
    p.add_argument("--feature", type=float, default=0.08)
    run(p.parse_args())
