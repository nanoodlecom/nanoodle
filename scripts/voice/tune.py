"""Tune the compact acoustic filter to distinguish individual speech sounds."""

import argparse
from pathlib import Path

import torch
from phrases import CHARACTERS, MEAS, PHONES, STEPS, packed
from torch import nn
from torch.nn.functional import cross_entropy
from train import Articulate, N, beat_loss, data_order, match_transients, motion_loss, objective, validate


class PhoneReader(nn.Module):
    """Read a single phone from its acoustics, without the word or adjacent labels."""

    def __init__(self):
        super().__init__()
        self.readout = nn.Sequential(
            nn.Linear(3 * (MEAS - 1), 192), nn.ReLU(), nn.Linear(192, 192), nn.ReLU(), nn.Linear(192, N)
        )

    def forward(self, values):
        # Pool nine frames into three. Omit duration and pitch, then remove
        # the common level of the spectral bands so that their shape matters.
        states = values[..., 1:].reshape(-1, 3, 3, MEAS).mean(2)
        spectrum = states[..., 10:]
        shape = spectrum - spectrum.mean(-1, keepdim=True)
        features = torch.cat([states[..., 1:10], shape], dim=-1)
        return self.readout(features.flatten(1))


def sounds(x, y):
    mask = y[..., 0] > 0.9
    return y[mask][:, 1:], x[mask][:, :N].argmax(-1)


def teach_reader(train, dev, device, steps):
    reader = PhoneReader().to(device)
    inputs, expected = sounds(*train)
    check, answer = sounds(*dev)
    # data_order indexes the same examples in a deterministic order each epoch.
    batch = data_order((inputs, expected), 2048)
    opt = torch.optim.AdamW(reader.parameters(), lr=0.003, weight_decay=0.08, fused=device.type == "cuda")
    decay = torch.optim.lr_scheduler.OneCycleLR(opt, 0.003, steps, pct_start=0.1)
    for i in range(steps):
        x, target = batch(i)
        loss = cross_entropy(reader(x), target.long())
        opt.zero_grad(set_to_none=True)
        loss.backward()
        opt.step()
        decay.step()
    reader.requires_grad_(False).eval()
    accuracy = (reader(check).argmax(-1) == answer).float().mean().item()
    print("Phone reader development accuracy", round(accuracy, 4), flush=True)
    return reader


def align_releases(x, y, scale):
    """Reduce timing smear by putting the measured spectral flux at a consistent relative position."""
    # Class medians of the leading high-frequency edges in training.
    targets = torch.zeros(N, device=x.device)
    for phone, index in zip("ptkbdg", (5, 4, 4, 7, 6, 6)):
        targets[PHONES.index(phone)] = index
    marks = targets[x[..., :N].argmax(-1)]
    mask = (marks > 0) & (y[..., 0] > 0.9)
    ids = marks[mask][:, None]
    orig = y[mask]
    f = orig[:, 2:].reshape(-1, STEPS, MEAS)
    strength = (f[..., 50:] * scale[1:].reshape(STEPS, MEAS)[:, 50:]).mean(-1)
    jump, t = strength.diff(dim=1).max(-1, keepdim=True)
    strength = ((jump - 1.15) / 1.15).clamp(0, 1)
    offset = (t + 1 - ids).clamp(-2.5, 2.5) * strength
    position = torch.arange(STEPS, device=f.device)[None, :] + 0.5
    # Keep the two edges fixed and stretch only the measured closure or release.
    pivot = torch.minimum(position / ids, (STEPS - position) / (STEPS - ids))
    coords = (position - 0.5 + offset * pivot).clamp(0, STEPS - 1)
    left = coords.long().clamp(0, STEPS - 2)
    row = torch.arange(len(coords), device=f.device)[:, None]
    frames = torch.lerp(f[row, left], f[row, left + 1], (coords - left)[..., None])
    shifted = y.clone()
    shifted[mask] = torch.cat((orig[:, :2], frames.flatten(1)), -1)
    print("Release-aligned", len(ids), "mean shift", float(offset.abs().mean()), flush=True)
    return x, shifted


def interpolate_channels(inputs, amount):
    """Calibrate the phone filter between the paired reader channels.

    Real playback uses continuous timbre coefficients from the learned
    ParticleGAN pulse readout. Preserve every other feature and keep the
    primary channel stronger than the secondary one, including in silence.
    """
    if not 0 <= amount < 0.5:
        raise ValueError("Choose a channel mixture in [0, .5)")
    src = inputs[..., N : N + len(CHARACTERS)]
    x = inputs.clone()
    x[..., N : N + len(CHARACTERS)] = torch.lerp(src, src.roll(2, dims=-1), amount)
    return x


def train(args):
    if args.out.exists():
        raise ValueError(f"Choose a new output file. {args.out} already exists.")
    device = torch.device(args.device)
    torch.manual_seed(0)
    torch.backends.cudnn.allow_tf32 = True
    torch.set_float32_matmul_precision("high")
    ref = torch.load(args.source, weights_only=True, map_location=device)
    data, center, scale, arctic = packed(args.data, CHARACTERS)
    if ref["config"]["data"] != arctic:
        raise ValueError("Use the same four voice datasets as the acoustic checkpoint.")
    c, sd = [torch.from_numpy(v).to(device) for v in (center, scale)]
    assert torch.equal(c, ref["center"]) and torch.equal(sd, ref["scale"])
    public, dev = [tuple(torch.from_numpy(x).to(device) for x in data[key]) for key in ("train", "dev")]
    del data
    reader = teach_reader(public, dev, device, args.listener)
    batch = data_order(align_releases(*public, sd), args.batch)
    config = dict(
        ref["config"],
        distinct={
            "seed": 0,
            "listener": args.listener,
            "weight": args.weight,
            "source": ref["step"],
            "align": True,
            "lr": args.lr,
            "tuning": args.steps,
            "batch": args.batch,
        },
    )
    if args.channels:
        config["distinct"]["channels"] = args.channels
    net = Articulate.from_config(config).to(device)
    net.load_state_dict(ref["model"])
    # Keep running statistics fixed. The skip connections and speaker
    # embeddings were already folded into the filter by train.py.
    net.eval()
    opt = torch.optim.AdamW(net.parameters(), lr=args.lr, weight_decay=0.04, fused=device.type == "cuda")
    decay = torch.optim.lr_scheduler.OneCycleLR(opt, args.lr, args.steps, pct_start=0.1)
    stop = args.stop or args.steps
    if not (0 < stop <= args.steps) or args.weight < 0:
        raise ValueError("Expected a positive step inside the schedule and a nonnegative weight.")
    for i in range(stop):
        x, y = batch(i)
        if args.channels:
            x = interpolate_channels(x, args.channels)
        pred = net(x)
        if config.get("elastic"):
            y = match_transients(pred, y, config["elastic"])
        acoustic = objective(pred, y)
        # This auxiliary loss backpropagates through the reader while its own
        # weights stay fixed. Ignore silence and padding when classifying.
        labels = x[:, :, :N].argmax(-1).flatten()
        w = (y[..., 0] > 0.9).float().flatten()
        errors = cross_entropy(reader(pred), labels, reduction="none")
        identify = (w * errors).sum() / w.sum().clamp_min(1)
        loss = acoustic + identify * args.weight
        if config.get("beat"):
            loss = loss + config["beat"] * beat_loss(pred, y, x)
        if config.get("motion"):
            loss = loss + config["motion"] * motion_loss(pred, y)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 1)
        opt.step()
        decay.step()
        if (i + 1) % 400 == 0 or i + 1 == stop:
            print(
                i + 1, "acoustics", float(acoustic.detach()), "phones", float(identify.detach()), flush=True
            )
    stats = validate(net, dev, args.batch, c, sd)
    print("Development", stats, flush=True)
    payload = {
        "config": config,
        "step": ref["step"] + stop,
        "dev": stats,
        "model": net.state_dict(),
        "center": c,
        "scale": sd,
    }
    args.out.parent.mkdir(exist_ok=True, parents=True)
    with args.out.open("xb") as f:
        torch.save(payload, f)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ["source", "data", "out"]:
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument(
        "--channels", type=float, default=0.0, help="Calibrate a continuous mixture of paired filter channels"
    )
    p.add_argument("--weight", type=float, default=0.08)
    p.add_argument("--batch", type=int, default=48)
    p.add_argument("--lr", type=float, default=0.00011)
    p.add_argument("--listener", type=int, default=1800)
    p.add_argument("--steps", type=int, default=1200)
    p.add_argument("--stop", type=int, help="Stop early, keeping the same learning rate schedule.")
    train(p.parse_args())
