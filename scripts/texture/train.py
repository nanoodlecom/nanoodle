#!/usr/bin/env python3
"""Train vendor/texture/texture-net-2.json with ParticleGAN's published recipe.

The part that matters:

    rec = pg.get_recipe("unified_v22", z_dim=32, batch_size=256, total_steps=200_000)
    prior = pg.init.deterministic_orthogonal_(rec.make_prior())      # 20,000 learned particles
    trainer = pg.GANTrainer(rec, g, d, prior=prior, seed=0)
    trainer.step(real(), generator_real=real)                        # 200,000 times

Those three settings are the only ones that differ from the published recipe (2, 2048 and 7,000). 32 numbers per
particle is the row length texture.mjs reads; the other two suit an image network. The first network,
texture-net.json, came from the same recipe of ParticleGAN 0.19.1 with batches of 64 and without the finer waves
(Generator(net=1)). Everything else, the losses,
penalties, learning rates and precision, is ParticleGAN's. The live weights are kept, as the recipe serves them.

    python scripts/texture/build-data.py
    python scripts/texture/train.py                  # the shipped run: about 33 hours on a shared RTX A6000
    python scripts/texture/train.py --resume         # carry on after a stop
    python scripts/texture/train.py --smoke          # synthetic pictures, a few steps on a CPU
    python scripts/texture/choose-rows.py texture-runs/tex.pt texture-runs/rows
    python scripts/texture/regular.py texture-runs/tex.pt
    python scripts/texture/export.py texture-runs/tex.pt

Needs particlegan==0.20.0, torch and numpy. The same seed on a GPU does not give the same bytes twice.
"""
import argparse
import os
import sys
import time
from pathlib import Path

import numpy as np
import particlegan as pg
import torch

from nets import CODE, RESNET_URL, Critic, Generator

SIZES, SHARE = (256, 384, 512), (.5, .25, .25)  # a 128 px crop shows 1/4, 1/9 or 1/16 of a material


class Crops:
    """Random 128 px crops in [-1, 1] that wrap around their picture, half of them mirrored."""

    def __init__(self, pictures, weights, batch, seed, device):
        self.pictures, self.batch, self.device = pictures, batch, device
        self.weights = torch.as_tensor(weights, device=device).double()
        self.rng = torch.Generator(device=device).manual_seed(1000 + seed)
        self.size_rng = torch.Generator().manual_seed(1000 + seed)

    def __call__(self, side=128):
        out, q = [], torch.arange(side, device=self.device)
        picks = torch.multinomial(torch.tensor(SHARE), self.batch, True, generator=self.size_rng).bincount(minlength=3)
        for size, n in zip(SIZES, picks.tolist()):
            if not n:
                continue
            i = torch.multinomial(self.weights, n, replacement=True, generator=self.rng)
            corner = torch.randint(size, (n, 2), device=self.device, generator=self.rng)
            rows, columns = (corner[:, :1] + q) % size, (corner[:, 1:] + q) % size
            out.append(self.pictures[size][i[:, None, None], rows[:, :, None], columns[:, None, :]])
        x = torch.cat(out).permute(0, 3, 1, 2).float() / 127.5 - 1
        mirror = torch.rand(self.batch, device=self.device, generator=self.rng) < .5
        return torch.where(mirror[:, None, None, None], x.flip(3), x)


def synthetic_pictures(n=24):
    """Coloured checks that tile, for --smoke."""
    rng, out = np.random.default_rng(0), {}
    colours, waves = rng.integers(0, 256, (n, 2, 3)), rng.integers(1, 9, (n, 2))
    for size in SIZES:
        p = np.arange(size) / size
        cells = [(np.sin(2 * np.pi * a * p)[None, :] * np.sin(2 * np.pi * b * p + 1)[:, None] > 0) for a, b in waves]
        out[size] = np.stack([c[cell.astype(int)] for c, cell in zip(colours, cells)]).astype(np.uint8)
    return out, np.ones(n) / n


def resnet_weights(args):
    cached = Path(torch.hub.get_dir()) / "checkpoints" / RESNET_URL.rsplit("/", 1)[1]
    if args.resnet:
        return torch.load(args.resnet, map_location="cpu", weights_only=True)
    if args.smoke and not cached.exists():  # a smoke test downloads nothing
        print("no ResNet-18 file, so the critic's backbone is random (fine for a smoke test)")
        return None
    return torch.hub.load_state_dict_from_url(RESNET_URL, map_location="cpu", check_hash=True, weights_only=True)


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, default=Path("texture-runs/materials.npz"), help="from build-data.py")
    ap.add_argument("--out", type=Path, default=Path("texture-runs/tex.pt"), help="checkpoint, rewritten as training goes")
    ap.add_argument("--resume", action="store_true", help="carry on from --out")
    ap.add_argument("--resnet", type=Path, help="ResNet-18 weights file (default: downloaded once from download.pytorch.org)")
    ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    ap.add_argument("--seed", type=int, default=0)
    ap.add_argument("--steps", type=int, default=200_000)
    ap.add_argument("--batch", type=int, default=256)
    ap.add_argument("--save-every", type=float, default=900, help="seconds")
    ap.add_argument("--keep-every", type=int, default=10_000, help="also keep the weights every N steps, to compare")
    ap.add_argument("--log-every", type=int, default=500)
    ap.add_argument("--smoke", action="store_true", help="a few steps on synthetic pictures, to check that it all runs")
    args = ap.parse_args()
    if args.smoke:  # other options still apply
        ap.set_defaults(device="cpu", steps=3, batch=4, log_every=1, out=Path("texture-runs/smoke.pt"))
        args = ap.parse_args()
    if args.out.exists() and not (args.resume or args.smoke):
        sys.exit(f"{args.out} exists: add --resume to carry on from it, or choose another --out")
    if args.resume and not args.out.exists():
        sys.exit(f"--resume: there is no {args.out} to carry on from")
    device = torch.device(args.device)

    if args.smoke:
        pictures, weights = synthetic_pictures()
    else:
        data = np.load(args.data)
        pictures, weights = {size: data[f"x{size}"] for size in SIZES}, data["weight"]
    real = Crops({k: torch.from_numpy(v).to(device) for k, v in pictures.items()}, weights, args.batch, args.seed, device)

    # Build in this order: the constructors draw from the global random stream that training then continues.
    torch.manual_seed(args.seed)
    g, d = Generator().to(device), Critic(resnet_weights(args)).to(device)
    pg.init.deterministic_orthogonal_(g, seed=10 * args.seed)
    pg.init.deterministic_orthogonal_(d, seed=10 * args.seed + 1)  # the frozen backbone is left alone

    # The trainer replays the generator on the inputs it was called with. Noise given as an input is replayed too.
    def give_noise(_, inputs, named):
        if named.get("noise") is None:
            named["noise"] = Generator.noise(len(inputs[0]), 8, 8, device)
        return inputs, named
    g.register_forward_pre_hook(give_noise, with_kwargs=True)

    rec = pg.get_recipe("unified_v22", z_dim=CODE, batch_size=args.batch, total_steps=args.steps)
    prior = pg.init.deterministic_orthogonal_(rec.make_prior()).to(device)
    trainer = pg.GANTrainer(rec, g, d, prior=prior, seed=args.seed)

    spent = 0.
    if args.resume:
        saved = torch.load(args.out, map_location=device, weights_only=False)  # your own file
        for k in ("steps", "batch", "seed"):  # part of the recipe, so a run keeps them
            if saved["args"][k] != getattr(args, k):
                sys.exit(f"--resume: {args.out} was started with --{k} {saved['args'][k]}")
        trainer.load_state_dict(saved["trainer"])
        real.rng.set_state(saved["data_rng"].cpu())
        real.size_rng.set_state(saved["size_rng"].cpu())
        torch.set_rng_state(saved["rng"].cpu())
        if device.type == "cuda":
            torch.cuda.set_rng_state(saved["cuda_rng"].cpu(), device)
        spent = saved["secs"]
        print(f"resumed at step {trainer.completed_steps}")
    started = last_save = time.time()

    def save(path, whole):
        with torch.no_grad():
            codes = prior.sample(len(prior.z), fixed_first_n=True)[0].float().cpu()  # every particle as g sees it
        state = {"g": {k: v.detach().cpu().clone() for k, v in g.state_dict().items()}, "codes": codes,  # for export.py
                 "step": trainer.completed_steps, "secs": spent + time.time() - started,
                 "args": {k: str(v) if isinstance(v, Path) else v for k, v in vars(args).items()}}
        if whole:
            state |= {"trainer": trainer.state_dict(), "data_rng": real.rng.get_state(), "rng": torch.get_rng_state(),
                      "size_rng": real.size_rng.get_state(),
                      "cuda_rng": torch.cuda.get_rng_state(device) if device.type == "cuda" else None}
        path.parent.mkdir(parents=True, exist_ok=True)
        torch.save(state, f"{path}.tmp")
        os.replace(f"{path}.tmp", path)

    print(f"generator {sum(p.numel() for p in g.parameters()):,} parameters, {len(prior.z):,} particles of {CODE}, "
          f"{len(weights):,} materials, {device}")
    while trainer.completed_steps < args.steps:
        losses = trainer.step(real(), generator_real=real)
        done = trainer.completed_steps
        if done == 1 or done % args.log_every == 0:
            loss_d, loss_g = float(losses["loss_d"]), float(losses["loss_gan"])
            if not np.isfinite([loss_d, loss_g]).all():
                sys.exit(f"step {done}: the loss is not finite; {args.out} keeps the last saved state")
            print(f"step {done}  {spent + time.time() - started:.0f} s  d {loss_d:.6f}  g {loss_g:.6f}", flush=True)
        if done % args.keep_every == 0:
            save(args.out.with_name(f"{args.out.stem}-{done:06}.pt"), whole=False)
        if time.time() - last_save > args.save_every:
            last_save = time.time()
            save(args.out, whole=True)
    save(args.out, whole=True)
    print(f"saved {args.out} at step {trainer.completed_steps}")


if __name__ == "__main__":
    main()
