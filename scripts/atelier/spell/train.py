"""Train Spell Forge on original, procedurally authored families of cyclic motion.

An example has 16 correlated design controls and four periodic curves with
12 knots each. The browser maps a generated example onto any spell shape.
"""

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

# Sixteen design controls in this order:
# points, reach, width, curl, scatter, roughness, count, tilt, hue, contrast,
# core, squash, flare, speed, asymmetry, phase.
# Separate motion styles from motifs. A fireball or a healing bloom can
# use the same motion, e.g. to signal the same character's attacks.
STYLES = np.array([
    # Etching: thin, geometric rays around a quiet center.
    [ .7, .2,-.7,-.6,-.8,-.7, .1, .1,-.7, .4,-.3,-.7, .5,-.6,-.8, .6],
    # Drift: an off-center pacific swirl, with long overlapping arcs.
    [-.4, .6, .1, .8, .3,-.2, .5,-.8, .3, .6,-.5, .7,-.3,-.6, .7,-.5],
    # Strike: sharp, fragmentary edges.
    [ .4, .8,-.4,-.5, .8, .7, .6, .7, .6,-.3, .1, .2, .7, .8, .4,-.1],
    # Satellite: numerous small embers around a tight core.
    [ .8,-.4,-.4, .5,-.4, .3, .8,-.6,-.1,-.6, .6, .8,-.1, .5,-.3, .7],
    # Crest: feathery forms with broad sweeps and sparse debris.
    [-.7, .4, .5, .7, .7, .4,-.2, .7,-.6, .7,-.4,-.1, .1, .1, .8, .2],
    # Lantern: broad, soft and slow.
    [-.4,-.5, .7, .1,-.5,-.7,-.7, .3, .4,-.3, .8,-.6,-.6,-.8,-.3,-.8],
    # Pulse: tightly grouped sparks, fast and luminous.
    [ .1,-.6, .4,-.6, .1, .8, .5, .4,-.2,-.6, .5,-.2, .8, .7,-.1,-.4],
    # Silk: restrained secondary motion.
    [-.8,-.2, .2,-.4,-.2,-.4,-.6,-.7, .7, .2,-.2, .2,-.7,-.4, .1, .4],
])
KEYS = 12
LATENT = 12
WIDTH = 80
INPUT = 16 + 4 * KEYS
BATCH = 256


def scores(rng, n):
    def scalar():
        return rng.uniform(-1, 1, (n, 1))

    a, b = STYLES[rng.integers(0, len(STYLES), (2, n))]
    mix = 0.26 * (1 + scalar())
    d = (1 - mix) * a + mix * b + rng.normal(0, 0.24, (n, 16))
    d = np.clip(d, -1, 1)
    scatter, tilt, curl, flare, speed, bias, phase = [d[:, i:i + 1] for i in (4, 7, 3, 12, 13, 14, 15)]
    # All four envelopes share a swell near the halfway point. Breathing
    # leads the light, then the wave front catches up with it and recedes.
    t = 2 * np.pi * (np.arange(KEYS) / KEYS - 0.5)
    beat = t + 0.36 * phase + 0.18 * scalar()
    after = (0.18 + 0.1 * scatter) * np.cos(2 * t + 1.7 * bias)
    radius = (0.58 + 0.19 * speed) * np.cos(beat + 0.34) + after
    twist = (0.54 + 0.26 * curl) * np.sin(beat - tilt) + 0.22 * np.sin(2 * beat + 2 * scalar())
    glint = (0.63 + 0.12 * flare) * np.cos(beat) + after + (0.08 + 0.07 * speed) * np.cos(3 * beat)
    travel = (0.58 + 0.17 * bias) * np.cos(beat - 0.78) - after + 0.19 * np.sin(2 * beat + 2 * scalar())
    return np.concatenate([d, radius, twist, glint, travel], axis=1).astype("<f")


def dataset():
    rng = np.random.default_rng(0)
    train = scores(rng, 16384)
    held = scores(rng, 2048)
    return train, held


def mlp(inputs, outputs):
    return nn.Sequential(
        nn.Linear(inputs, WIDTH), nn.LeakyReLU(0.2),
        nn.Linear(WIDTH, WIDTH), nn.LeakyReLU(0.2),
        nn.Linear(WIDTH, outputs),
    )


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", type=Path, default=Path("spell-runs"))
    ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    ap.add_argument("--steps", type=int, default=6000)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--stop", type=int)
    args = ap.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    path = args.out / "forge.pt"
    if path.exists() != args.resume:
        raise SystemExit("Use --resume only with an existing checkpoint.")
    device = torch.device(args.device)
    train, _ = dataset()
    # Center and scale each channel once. Static and animated channels
    # contribute equal total weight in expectation to a squared distance.
    mu = train.mean(0)
    scale = train.std(0)
    scale[16:] *= np.sqrt(3)
    x = torch.from_numpy((train - mu) / scale).to(device)
    stream = torch.Generator(device=device).manual_seed(1000)
    torch.manual_seed(0)
    with torch.random.fork_rng(devices=[]):
        g = pg.init.deterministic_orthogonal_(mlp(LATENT, INPUT), seed=0).to(device)
        d = pg.init.deterministic_orthogonal_(mlp(INPUT, 1), seed=1).to(device)
        recipe = pg.get_recipe("unified_v22", z_dim=LATENT, batch_size=BATCH, total_steps=args.steps)
        prior = pg.init.deterministic_orthogonal_(recipe.make_prior()).to(device)
    trainer = pg.GANTrainer(recipe, g, d, prior=prior, seed=0)

    def real():
        return x[torch.randint(len(x), (BATCH,), device=device, generator=stream)]

    config = dict(
        recipe=recipe.name, seed=0, batch=BATCH, latent=LATENT, width=WIDTH,
        steps=args.steps, particles=len(prior.z), train=len(x), device=str(device),
        data=sha256(train.tobytes()).hexdigest(), pg=version("particlegan"),
        torch=str(torch.__version__), numpy=np.__version__,
    )
    print(config, flush=True)
    spent = 0.0
    if args.resume:
        state = torch.load(path, map_location=device, weights_only=False)  # own checkpoint only
        if config != state["config"]:
            raise ValueError("Training set, settings or runtime changed.")
        trainer.load_state_dict(state["trainer"])
        stream.set_state(state["stream"].cpu())
        torch.set_rng_state(state["rng"].cpu())
        if device.type == "cuda":
            torch.cuda.set_rng_state(state["cuda_rng"].cpu(), device)
        spent = state["seconds"]
    start = time.monotonic()

    def elapsed():
        return spent + time.monotonic() - start

    def save():
        with torch.no_grad():
            rows = prior.sample(len(prior.z), fixed_first_n=True)[0].float().cpu()
        state = dict(
            config=config, g=g.state_dict(), rows=rows, step=trainer.completed_steps,
            trainer=trainer.state_dict(), stream=stream.get_state(), rng=torch.get_rng_state(),
            cuda_rng=torch.cuda.get_rng_state(device) if device.type == "cuda" else None,
            seconds=elapsed(),
        )
        torch.save(state, str(path) + ".tmp")
        os.replace(str(path) + ".tmp", path)

    end = min(args.steps, args.stop or args.steps)
    while trainer.completed_steps < end:
        losses = trainer.step(real(), generator_real=real)
        n = trainer.completed_steps
        if n == 1 or n % 250 == 0 or n == end:
            dl, gl = float(losses["loss_d"]), float(losses["loss_gan"])
            if not np.isfinite([dl, gl]).all():
                raise FloatingPointError(n)
            print(f"{n:5d}   {elapsed():.2f}s   D {dl:.6f}   G {gl:.6f}", flush=True)
        if n % 1500 == 0 or n == end:
            save()


if __name__ == "__main__":
    main()
