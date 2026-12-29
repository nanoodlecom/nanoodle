"""Train ParticleGANs for individual vowels, consonants and expressions."""

import argparse
import hashlib
import os
import time
from importlib.metadata import version
from pathlib import Path

import numpy as np
import particlegan as pg
import torch
from torch import nn

from gestures import GROUPS, MOUTH, FACE, pool, port_names


def mlp(a, b, width):
    return nn.Sequential(
        nn.Linear(a, width), nn.LeakyReLU(0.2), nn.Linear(width, width), nn.LeakyReLU(0.2), nn.Linear(width, b)
    )


def train(args, data, name=None):
    device = torch.device(args.device)
    labels = list(data)
    axes = (FACE if args.group == "expression" else MOUTH) + ["attack", "release"]
    contract = port_names(args.rig)
    recipe = pg.get_recipe("unified_v22", z_dim=args.latent, batch_size=args.batch, total_steps=args.steps)
    config = dict(
        seed=0,
        labels=labels,
        axes=axes,
        contract=contract,
        steps=args.steps,
        width=args.width,
        z=args.latent,
        batch=args.batch,
        device=str(device),
        group=args.group,
        torch=str(torch.__version__),
        pg=version("particlegan"),
        recipe=repr(recipe),
        data={key: hashlib.sha256(values.tobytes()).hexdigest() for key, values in data.items()},
    )
    sizes = [len(r) for r in data.values()]
    count = torch.tensor(sizes, device=device)
    start = torch.tensor(np.r_[0, np.cumsum(sizes)[:-1]], device=device)
    rows = np.concatenate(list(data.values()))
    if name:
        # Prevent high-variance attack/release from drowning out a small
        # eyelid movement. Store the inverse change of units for export.
        center, scale = rows.mean(0), np.maximum(rows.std(0) * 2.5, 0.015)
        config.update(center=center.tolist(), scale=scale.tolist())
        rows = (rows - center) / scale
    else:
        rows = rows * 2 - 1
    real = torch.from_numpy(rows).to(device)
    noise = torch.Generator(device=device).manual_seed(1024)
    dim = len(labels) * len(axes)

    def batch():
        draw = torch.rand((args.batch, len(data)), device=device, generator=noise)
        return real[start + (draw * count).long()].reshape(args.batch, dim)

    path = args.out / ((name or args.group) + ".pt")
    if path.is_file() and not args.resume:
        raise ValueError(f"{path} exists. Use --resume with matching settings.")
    torch.manual_seed(0)
    with torch.random.fork_rng(devices=[]):
        g = pg.init.deterministic_orthogonal_(mlp(args.latent, dim, args.width), seed=0).to(device)
        d = pg.init.deterministic_orthogonal_(mlp(dim, 1, args.width), seed=1).to(device)
        prior = pg.init.deterministic_orthogonal_(recipe.make_prior()).to(device)
    trainer = pg.GANTrainer(recipe, g, d, prior=prior, seed=0)
    print(
        args.group, list(zip(labels, sizes)), recipe.name, "particles", len(prior.z), "device", device, flush=True
    )
    elapsed = 0
    if args.resume and path.is_file():
        old = torch.load(path, map_location=device, weights_only=True)  # local checkpoints only
        if config != old["config"]:
            raise ValueError("Incompatible settings, data, runtime or rig controls.")
        trainer.load_state_dict(old["trainer"])
        noise.set_state(old["data_rng"].cpu())
        torch.set_rng_state(old["rng"].cpu())
        if device.type == "cuda":
            torch.cuda.set_rng_state(old["cuda_rng"].cpu(), device)
        elapsed = old["seconds"]
    start_time = time.monotonic()

    def seconds():
        return elapsed + time.monotonic() - start_time

    def save():
        with torch.no_grad():
            particles = prior.sample(len(prior.z), fixed_first_n=True)[0].float().cpu()
        torch.save(
            dict(
                config=config,
                trainer=trainer.state_dict(),
                g=g.state_dict(),
                particles=particles,
                rng=torch.get_rng_state(),
                data_rng=noise.get_state(),
                step=trainer.completed_steps,
                cuda_rng=torch.cuda.get_rng_state(device) if device.type == "cuda" else None,
                seconds=seconds(),
            ),
            str(path) + ".tmp",
        )
        os.replace(str(path) + ".tmp", path)

    stop = min(args.steps, args.stop or args.steps)
    while trainer.completed_steps < stop:
        loss = trainer.step(batch(), generator_real=batch)
        step = trainer.completed_steps
        if step == 1 or step % 200 == 0 or step == stop:
            d_loss, g_loss = float(loss["loss_d"]), float(loss["loss_gan"])
            print(f"{step:5}   {seconds():7.2f}s   D {d_loss:9.5f}   G {g_loss:9.5f}", flush=True)
            if not np.isfinite([d_loss, g_loss]).all():
                raise FloatingPointError(step)
        if step % 1000 == 0 or step == stop:
            save()


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("group", choices=list(GROUPS))
    p.add_argument("--rig", type=Path, required=True)
    p.add_argument("--out", type=Path, default=Path("face-runs"))
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--latent", type=int, default=24)
    p.add_argument("--width", type=int, default=96)
    p.add_argument("--batch", type=int, default=256)
    p.add_argument("--steps", type=int, default=5000)
    p.add_argument("--stop", type=int)
    p.add_argument("--resume", action="store_true")
    p.add_argument(
        "--individual", action="store_true", help="Train a separate network and particle prior per named gesture."
    )
    p.add_argument("--only", choices=[k for group in GROUPS.values() for k in group])
    args = p.parse_args()
    records = pool(args.out, args.group, "train")
    if args.only and args.only not in records:
        p.error("--only must name a gesture in the selected group.")
    if args.individual or args.only:
        for key, value in records.items():
            if not args.only or args.only == key:
                train(args, {key: value}, key)
    else:
        train(args, records)
