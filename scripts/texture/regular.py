#!/usr/bin/env python3
"""Teach a helper of 545 numbers to tell from a particle how regular its material is: bricks near 1, rust near 0.

    python scripts/texture/regular.py texture-runs/tex.pt        # writes texture-runs/tex.regular.pt for export.py

Above 128 px texture.mjs lets the longest waves drift, so that a picture does not repeat itself every 128 px. Rust and
stone need a lot of that, and it bends tiles. The browser asks this helper how much a material can take, also for mixes
and relatives, which are in no table. It learns from the network's own pictures of all 20,000 particles, about a minute
on a GPU, and prints how well it does on 4,000 it never saw (0.81 of the differences explained for the shipped one).
"""
import argparse
from pathlib import Path

import torch
from torch import nn

from nets import CODE, Generator


def helper():
    return nn.Sequential(nn.Linear(CODE, 16), nn.LeakyReLU(.2), nn.Linear(16, 1))


def regularity(x):
    """How much each 128 px picture is like itself moved by 12 px or more, at the best such move. Slow changes do not count."""
    k = torch.fft.fftfreq(128, device=x.device)
    sharp = 1 - torch.exp(-2 * (torch.pi * 8) ** 2 * (k[:, None] ** 2 + k[None] ** 2))  # what a blur of 8 px takes away
    power = (torch.fft.fft2(x.mean(1)) * sharp).abs() ** 2
    alike = torch.fft.ifft2(power).real
    step = torch.minimum(torch.arange(128, device=x.device), 128 - torch.arange(128, device=x.device))
    far = step[:, None] ** 2 + step[None] ** 2 >= 12 ** 2
    return (alike / alike[:, :1, :1].clamp_min(1e-9) * far).flatten(1).max(1)[0]


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("checkpoint", type=Path)
    ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    args = ap.parse_args()
    torch.manual_seed(0)
    saved = torch.load(args.checkpoint, map_location="cpu", weights_only=True)
    g, codes = Generator().to(args.device).eval(), saved["codes"].float().to(args.device)
    g.load_state_dict({k: v.float() for k, v in saved["g"].items()})
    with torch.no_grad():
        truth = torch.stack([torch.cat([regularity(g(z).clamp(-1, 1)) for z in codes.split(250)]) for _ in range(3)]).mean(0)

    order, net, steps = torch.randperm(len(codes), device=args.device), helper().to(args.device), 6000
    unseen, seen = order[:4000], order[4000:]
    optimiser = torch.optim.AdamW(net.parameters(), 3e-3, weight_decay=1e-2)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(optimiser, steps)
    for _ in range(steps):
        pick = seen[torch.randint(len(seen), (512,), device=args.device)]
        loss = (net(codes[pick])[:, 0] - truth[pick]).pow(2).mean()
        optimiser.zero_grad()
        loss.backward()
        optimiser.step()
        schedule.step()
    with torch.no_grad():
        missed = (net(codes[unseen])[:, 0] - truth[unseen]).pow(2).mean() / truth[unseen].var()
    out = args.checkpoint.with_suffix(".regular.pt")
    torch.save({k: v.cpu() for k, v in net.state_dict().items()}, out)
    print(f"{out}: explains {1 - missed.item():.2f} of the differences between particles it never saw")


if __name__ == "__main__":
    main()
