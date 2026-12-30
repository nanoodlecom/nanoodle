"""Fit one ParticleGAN on the training windows. No test windows enter this script."""

import argparse
import os
import time
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path

import numpy as np
import particlegan as pg
import torch
from torch import nn


def mlp(inputs, outputs, width):
    return nn.Sequential(
        nn.Linear(inputs, width),
        nn.LeakyReLU(0.2),
        nn.Linear(width, width),
        nn.LeakyReLU(0.2),
        nn.Linear(width, outputs),
    )


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("group", choices=("travel", "action", "gesture"))
    ap.add_argument("--out", type=Path, default=Path("humanoid-runs"))
    ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    ap.add_argument("--steps", type=int, default=7000)
    ap.add_argument("--batch", type=int, default=512)
    ap.add_argument("--latent", type=int, default=16)
    ap.add_argument("--width", type=int, default=96)
    ap.add_argument("--pack", action="store_true", help="one generator head per move, trained on a joint sample")
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--stop", type=int, help="pause after this many steps for a resume check")
    args = ap.parse_args()
    src = np.load(args.out / f"{args.group}.npz")
    fingerprint = sha256(b"".join(src[k].tobytes() for k in ("codes", "weights", "basis", "mean"))).hexdigest()
    device = torch.device(args.device)
    config = {
        "data": fingerprint,
        "steps": args.steps,
        "batch": args.batch,
        "width": args.width,
        "z": args.latent,
        "seed": 0,
        "group": args.group,
        "torch": str(torch.__version__),
        "pg": version("particlegan"),
        "device": str(device),
    }
    x = torch.from_numpy(src["codes"]).to(device)
    weights = torch.from_numpy(src["weights"]).to(device)
    stream = torch.Generator(device=device).manual_seed(1000)

    outputs = x.size(1)
    if args.pack:
        # Joint example = one independent training window for each action.
        # Every batch contains every move. A rare action cannot disappear by
        # putting all the particles into a more common mode.
        from windows import SETS

        labels = src["labels"][~src["test"]]
        config["heads"] = list(SETS[args.group])
        config["labels"] = sha256(labels.tobytes()).hexdigest()
        indices = [np.flatnonzero(labels == name) for name in config["heads"]]
        offsets = torch.tensor([0, *np.cumsum([len(i) for i in indices])[:-1]], device=device)
        counts = torch.tensor([len(i) for i in indices], device=device)
        rows = torch.from_numpy(np.concatenate(indices)).to(device)
        outputs *= len(indices)

    def real():
        if args.pack:
            u = torch.rand((args.batch, len(indices)), device=device, generator=stream)
            return x[rows[offsets + (u * counts).long()]].reshape(args.batch, outputs)
        return x[torch.multinomial(weights, args.batch, replacement=True, generator=stream)]

    path = args.out / f"{args.group}.pt"
    if path.exists() != args.resume:
        raise SystemExit(f"Use --resume only for an existing checkpoint: {path}")
    torch.manual_seed(0)
    with torch.random.fork_rng(devices=[]):
        g = pg.init.deterministic_orthogonal_(mlp(args.latent, outputs, args.width), seed=0).to(device)
        d = pg.init.deterministic_orthogonal_(mlp(outputs, 1, args.width), seed=1).to(device)
        recipe = pg.get_recipe("unified_v22", z_dim=args.latent, batch_size=args.batch, total_steps=args.steps)
        prior = pg.init.deterministic_orthogonal_(recipe.make_prior()).to(device)
    config["recipe"] = repr(recipe)
    trainer = pg.GANTrainer(recipe, g, d, prior=prior, seed=0)
    print(args.group, x.size(), "recipe", recipe.name, "particles", len(prior.z), "device", device, flush=True)
    spent = 0.0
    if args.resume:
        state = torch.load(path, map_location=device, weights_only=False)  # your own checkpoint
        if state["config"] != config:
            raise ValueError("Settings, runtime or data changed.")
        trainer.load_state_dict(state["trainer"])
        stream.set_state(state["data_rng"].cpu())
        torch.set_rng_state(state["rng"].cpu())
        if device.type == "cuda":
            torch.cuda.set_rng_state(state["cuda_rng"].cpu(), device)
        spent = state["seconds"]
    started = time.monotonic()

    def elapsed():
        return spent + time.monotonic() - started

    def save():
        with torch.no_grad():
            codes = prior.sample(len(prior.z), fixed_first_n=True)[0].float().cpu()
        state = {
            "config": config,
            "g": {k: v.detach().cpu().clone() for k, v in g.state_dict().items()},
            "particles": codes,
            "trainer": trainer.state_dict(),
            "step": trainer.completed_steps,
            "seconds": elapsed(),
            "data_rng": stream.get_state(),
            "rng": torch.get_rng_state(),
            "cuda_rng": torch.cuda.get_rng_state(device) if device.type == "cuda" else None,
        }
        torch.save(state, f"{path}.tmp")
        os.replace(f"{path}.tmp", path)

    end = min(args.stop or args.steps, args.steps)
    while trainer.completed_steps < end:
        losses = trainer.step(real(), generator_real=real)
        n = trainer.completed_steps
        if n == 1 or n % 250 == 0 or n == end:
            dl, gl = float(losses["loss_d"]), float(losses["loss_gan"])
            if not np.isfinite([dl, gl]).all():
                raise FloatingPointError(n)
            print(f"{n:5d}   {elapsed():.2f}s   D {dl:.6f}   G {gl:.6f}", flush=True)
        if n % 2000 == 0 or n == end:
            save()


if __name__ == "__main__":
    main()
