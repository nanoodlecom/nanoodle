"""Train Living Worlds on original, continuously sampled island profiles."""

import argparse
import math
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
from time import monotonic

import numpy as np
import particlegan as pg
import torch
from torch import nn

Z, HIDDEN, OUT = 16, 96, 35
BATCH, STEPS = 384, 9000


def profiles(seed, n):
    """Each row describes both coasts, a stream, mountains and their shared climate.

    All four paths have seven control points. Student networks see only the
    resulting profiles. No target seeds, labels or parametric paths are exported.
    """
    rng = np.random.default_rng(seed)
    t = np.linspace(-1, 1, 7)[None, :]

    def noise(k=1):
        return rng.standard_normal((n, k))

    def phase():
        return rng.uniform(-np.pi, np.pi, (n, 1))

    def waves():
        # Smooth shoreline bulges with occasional deep coves.
        return (
            0.65 * np.cos(phase() + np.pi * t)
            + 0.35 * np.sin(phase() + 1.9 * np.pi * t)
            + 0.13 * noise(7)
        )

    rain, altitude, wind, width = [noise() for _ in range(4)]
    broad = 0.62 * width - 0.18 * altitude
    drift = 0.35 * wind * t + 0.52 * waves()
    west = broad + waves() - drift
    east = broad + waves() + drift
    bend = np.pi * t * (1.35 + 0.48 * np.tanh(noise())) + phase()
    stream = (
        0.34 * drift
        + 0.21 * noise()
        + (0.95 + 0.22 * np.tanh(width)) * np.sin(bend)
        + 0.30 * np.sin(2 * bend + phase())
        + 0.10 * noise(7)
    )
    rugged = 0.57 * altitude - 0.33 * rain + 0.44 * noise()
    skyline = 0.62 * altitude + 0.21 * wind * t + waves() + 0.24 * noise(7)
    upper = 0.62 * altitude + 0.42 * rain + 0.41 * noise()
    lower = 0.36 * altitude + 0.28 * width + 0.58 * noise()
    forest = 0.74 * rain - 0.28 * altitude + 0.49 * noise()
    village = 0.56 * width - 0.41 * rugged - 0.22 * forest + 0.61 * noise()
    discharge = 0.78 * rain + 0.32 * altitude + 0.43 * noise()
    shore = 0.56 * width - 0.43 * lower + 0.48 * noise()
    shapes = [
        west,
        east,
        stream,
        skyline,
        upper,
        lower,
        forest,
        village,
        discharge,
        rugged,
        shore,
    ]
    return np.tanh(np.hstack(shapes)).astype("<f")


def mlp(a, b):
    return nn.Sequential(
        nn.Linear(a, HIDDEN),
        nn.LeakyReLU(0.2),
        nn.Linear(HIDDEN, HIDDEN),
        nn.LeakyReLU(0.2),
        nn.Linear(HIDDEN, b),
    )


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--stop", type=int, default=STEPS)
    p.add_argument("--resume", action="store_true")
    args = p.parse_args()
    where = args.out / "world.pt"
    args.out.mkdir(exist_ok=True, parents=True)
    if where.exists() != args.resume or not 0 < args.stop <= STEPS:
        raise SystemExit("Use --resume only with an existing run. Check --stop.")
    device = torch.device(args.device)
    torch.manual_seed(0)
    stream = torch.Generator(device=device).manual_seed(1000)
    data = profiles(0, 65536)
    x = torch.from_numpy(data).to(device)
    g = pg.init.deterministic_orthogonal_(mlp(Z, OUT), seed=0).to(device)
    d = pg.init.deterministic_orthogonal_(mlp(OUT, 1), seed=1).to(device)
    recipe = pg.get_recipe("unified_v22", z_dim=Z, batch_size=BATCH, total_steps=STEPS)
    prior = pg.init.deterministic_orthogonal_(recipe.make_prior()).to(device)
    config = {
        "torch": str(torch.__version__),
        "particlegan": version("particlegan"),
        "numpy": np.__version__,
        "device": str(device),
        "dimensions": (Z, HIDDEN, OUT),
        "seed": 0,
        "recipe": repr(recipe),
        "data": sha256(data.tobytes()).hexdigest(),
    }
    trainer = pg.GANTrainer(recipe, g, d, prior=prior, seed=0)
    prev = 0.0
    if args.resume:
        state = torch.load(
            where, weights_only=False, map_location=device
        )  # your own checkpoint
        if state["config"] != config:
            raise ValueError("Training settings, runtime or profiles changed.")
        trainer.load_state_dict(state["trainer"])
        stream.set_state(state["data_rng"].cpu())
        torch.set_rng_state(state["rng"].cpu())
        if device.type == "cuda":
            torch.cuda.set_rng_state(state["cuda_rng"].cpu(), device)
        prev = state["seconds"]
    print(
        f"Living Worlds {len(data)} x {OUT} {len(prior.z)} particles {recipe.name}, {device}",
        flush=True,
    )
    start = monotonic()

    def real():
        return x[torch.randint(len(x), (BATCH,), generator=stream, device=device)]

    def elapsed():
        return monotonic() - start + prev

    def checkpoint():
        with torch.no_grad():
            rows = prior.sample(len(prior.z), fixed_first_n=True)[0].float().cpu()
        state = {
            "config": config,
            "step": trainer.completed_steps,
            "trainer": trainer.state_dict(),
            "g": g.state_dict(),
            "rows": rows,
            "seconds": elapsed(),
            "rng": torch.get_rng_state(),
            "data_rng": stream.get_state(),
            "cuda_rng": torch.cuda.get_rng_state(device)
            if device.type == "cuda"
            else None,
        }
        tmp = where.with_suffix(".tmp")
        torch.save(state, tmp)
        tmp.replace(where)

    while trainer.completed_steps < args.stop:
        losses = trainer.step(real(), generator_real=real)
        n = trainer.completed_steps
        if n == 1 or n % 250 == 0 or n == args.stop:
            dl, gl = float(losses["loss_d"]), float(losses["loss_gan"])
            if not (math.isfinite(dl) and math.isfinite(gl)):
                raise FloatingPointError(n)
            print(f"{n:5d}   {elapsed():.2f}s   D {dl:.6f}   G {gl:.6f}", flush=True)
        if n % 1500 == 0 or n == args.stop:
            checkpoint()


if __name__ == "__main__":
    main()
