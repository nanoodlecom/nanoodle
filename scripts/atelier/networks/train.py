"""Train one Game network on CPU with a single numerical thread. No external data."""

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

from examples import DOMAINS, dataset

LATENT = 8
WIDTH = 48
BATCH = 256


def mlp(inputs, outputs):
    return nn.Sequential(
        nn.Linear(inputs, WIDTH), nn.LeakyReLU(.2),
        nn.Linear(WIDTH, WIDTH), nn.LeakyReLU(.2),
        nn.Linear(WIDTH, outputs),
    )


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("kind", choices=DOMAINS)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--steps", type=int, default=6000)
    ap.add_argument("--resume", action="store_true")
    ap.add_argument("--stop", type=int)
    args = ap.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    path = args.out / (args.kind + ".pt")
    if path.exists() != args.resume:
        raise SystemExit("Use --resume only with an existing checkpoint.")
    torch.set_num_threads(1)
    torch.set_num_interop_threads(1)
    train, _ = dataset(args.kind)
    x = torch.from_numpy((train - train.mean(0)) / train.std(0))
    stream = torch.Generator().manual_seed(1000)
    torch.manual_seed(0)
    with torch.random.fork_rng(devices=[]):
        g = pg.init.deterministic_orthogonal_(mlp(LATENT, x.shape[1]), seed=0)
        d = pg.init.deterministic_orthogonal_(mlp(x.shape[1], 1), seed=1)
        recipe = pg.get_recipe("unified_v22", z_dim=LATENT, batch_size=BATCH, total_steps=args.steps)
        prior = pg.init.deterministic_orthogonal_(recipe.make_prior())
    trainer = pg.GANTrainer(recipe, g, d, prior=prior, seed=0)

    def real():
        return x[torch.randint(len(x), (BATCH,), generator=stream)]

    config = dict(
        kind=args.kind, recipe=recipe.name, seed=0, batch=BATCH, latent=LATENT, width=WIDTH,
        outputs=x.shape[1], steps=args.steps, particles=len(prior.z), train=len(x), device="cpu",
        train_sha256=sha256(train.tobytes()).hexdigest(), particlegan=version("particlegan"),
        torch=str(torch.__version__), numpy=np.__version__,
    )
    print(config, flush=True)
    if args.resume:
        state = torch.load(path, map_location="cpu", weights_only=False)  # own checkpoint only
        if config != state["config"]:
            raise ValueError("Training set, settings or runtime changed.")
        trainer.load_state_dict(state["trainer"])
        stream.set_state(state["stream"])
        torch.set_rng_state(state["rng"])
    start = time.monotonic()

    def save():
        with torch.no_grad():
            rows = prior.sample(len(prior.z), fixed_first_n=True)[0].float().cpu()
        state = dict(config=config, g=g.state_dict(), rows=rows, step=trainer.completed_steps,
                     trainer=trainer.state_dict(), stream=stream.get_state(), rng=torch.get_rng_state())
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
            print(f"{args.kind} {n:5d}   {time.monotonic()-start:.2f}s   D {dl:.6f}   G {gl:.6f}", flush=True)
        if n % 1500 == 0 or n == end:
            save()


if __name__ == "__main__":
    main()
