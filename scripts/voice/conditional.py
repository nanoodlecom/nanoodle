"""Train one class-conditional ParticleGAN per source, sharing weights and prior across the cast."""

import argparse
import hashlib
import math
import os
import time
from importlib.metadata import version
from pathlib import Path

import numpy as np
import particlegan as pg
import torch
from particlegan.optim.constraint_geometry import constraint_geometry_backward
from particlegan.policy import UpdatePolicy
from particlegan.training import (
    InputNoise,
    bind_formulation_records,
    critic_g_step_mode,
)
from particles import measure, metrics, mlp
from phrases import CHARACTERS
from torch import nn

GROUPS = ("pulses", "fricatives", "delivery")
N = len(CHARACTERS)


class Critic(nn.Module):
    def __init__(self, size, width):
        super().__init__()
        self.net = mlp(size + N, width, 1)

    def forward(self, x, label):
        return self.net(torch.cat([x, label], dim=1))


def examples(data, group, part):
    result = []
    for name in CHARACTERS:
        with np.load(data / name / (group + ".npz"), allow_pickle=False) as bank:
            if bank["speakers"].tolist() != [name]:
                raise ValueError("Expected a labelled bank for " + name)
            result.append(bank[part])
    return result


def sampler(sources, batch, device):
    # Equal numbers of each class in every minibatch. Each lane covers every
    # measured row before reusing one. Host code draws no random numbers.
    if batch % len(sources):
        raise ValueError("Use a whole number of examples per speaker.")
    count = batch // len(sources)
    orders = []
    offset = 0
    for source in sources:
        n = len(source)
        stride = round(n * 0.61803398875)
        while math.gcd(stride, n) != 1:
            stride += 1
        orders.append(torch.arange(n, device=device) * stride % n + offset)
        offset += n
    samples = torch.from_numpy(np.concatenate(sources)).to(device)
    ix = torch.arange(count, device=device)

    def get(index):
        return samples[torch.cat([v[(ix + index * count) % len(v)] for v in orders])]

    return get


def train(group, args):
    size_z, width, factor = {
        "pulses": (32, 112, 4.65),
        "fricatives": (64, 160, 4.35),
        "delivery": (16, 64, 3.8),
    }[group]
    sources = examples(args.data, group, "train")
    data = np.concatenate(sources)
    mean = data.mean(0)
    scale = data.std(0).clip(1e-5) * factor
    refs = [(ref - mean) / scale for ref in examples(args.data, group, "dev")]
    dim = data.shape[1]
    get = sampler([(x - mean) / scale for x in sources], args.batch, args.device)
    target = args.out / (group + ".pt")
    target.parent.mkdir(exist_ok=True, parents=True)
    if target.exists() and not args.resume:
        raise ValueError("Refusing to overwrite " + str(target))
    recipe = pg.get_recipe(
        "bispf_optimized",
        conditioning="conditional",
        num_classes=N,
        z_dim=size_z,
        batch_size=args.batch,
        total_steps=args.steps,
        num_particles=20000,
        prior_kind="particles",
    )
    if recipe.prior_update != "learned" or version("particlegan") != "0.20.1":
        raise ValueError(
            "This training recipe requires ParticleGAN 0.20.1 with a learned prior."
        )
    config = {
        "group": group,
        "steps": args.steps,
        "batch": args.batch,
        "seed": 0,
        "hash": hashlib.sha256(data.tobytes()).hexdigest(),
        "counts": [len(x) for x in sources],
        "torch": str(torch.__version__),
        "pg": version("particlegan"),
        "z": size_z,
        "width": width,
        "recipe": repr(recipe),
        "device": args.device,
        "speakers": CHARACTERS,
        "shape": list(data.shape),
        "units_per_std": 1 / factor,
        "condition": args.strength,
    }
    print(
        group,
        config["counts"],
        dim,
        "conditional",
        recipe.name,
        "steps",
        args.steps,
        flush=True,
    )
    torch.manual_seed(0)
    init = pg.init.deterministic_orthogonal_
    g = init(mlp(size_z + N, width, dim), seed=0).to(args.device)
    d = init(Critic(dim, width), seed=1).to(args.device)
    prior = init(recipe.make_prior(), seed=0).to(args.device)
    first = prior.z.detach().clone()
    # GANTrainer is unconditional. Use the public components with the
    # very same labels on real, generated and gradient-penalty examples.
    recipe.apply_prior_policy(prior)
    opt_g, opt_d = recipe.make_optimizers(g, d, prior)
    loss = recipe.make_loss()
    reg = recipe.make_prior_regularizer(weight=1.0, prior=prior, reference=prior)
    penalty = recipe.make_critic_penalty(opt_d, input_domain="continuous")
    bind_formulation_records(recipe, opt_d, loss, reg, generator=g)
    classes = torch.eye(N, device=args.device) * args.strength
    label = classes.repeat_interleave(args.batch // N, dim=0)

    def generate(model, z):
        return model(torch.cat([z, label], dim=1))

    policy = UpdatePolicy(
        recipe,
        g,
        d,
        prior=prior,
        generator_optimizer=opt_g,
        critic_optimizer=opt_d,
        generation=generate,
        penalty=penalty,
        seed=0,
    )
    critic = InputNoise(d, generator=policy.noise_generator)
    elapsed = 0
    if target.exists():
        checkpoint = torch.load(target, map_location="cpu", weights_only=True)
        if checkpoint["config"] != config:
            raise ValueError("Incompatible settings or dataset")
        policy.load_state_dict(checkpoint["trainer"])
        elapsed = checkpoint["elapsed"]
    start = time.monotonic()

    def step(k):
        real = get(2 * k)
        noise = policy.begin_step(real, game_record=penalty.regularizer.record)
        critic.std = noise.input_sigma
        g.eval()
        d.train()
        with torch.no_grad():
            z, rows = prior.sample(args.batch, generator=policy.latent_generator)
            policy.observe_support(z)
            fake = policy.generate(z, rows=rows)
        policy.observe_critic_pair(real, fake)
        opt_d.zero_grad()
        dl = loss.d_loss(critic(real, label), critic(fake, label))
        (dl + penalty(critic, real, fake, label)).backward()
        opt_d.step()
        policy.after_critic_step()
        with critic_g_step_mode(d):
            g.train()
            opt_g.zero_grad()
            z, rows = prior.sample(args.batch, generator=policy.latent_generator)
            generated = policy.generate(z, rows=rows)
            gl = loss.g_loss(critic(generated, label), critic(get(2 * k + 1), label))
            total = gl + recipe.prior_reg * reg(prior.z[torch.unique(rows)])
            constraint_geometry_backward(total, opt_g, (gl,))
            policy.after_generator_backward(
                loss_gan=gl.detach(), loss_critic=dl.detach()
            )
            opt_g.step()
            policy.after_generator_step()
        policy.finish_step()
        return dl.detach(), gl.detach()

    @torch.no_grad()
    def save(k, seconds):
        served = policy.served_model()
        z = served.table.detach().clone()
        check = served.generate(z[: args.batch])
        torch.testing.assert_close(generate(served.generator, z[: args.batch]), check)
        dev = {}
        for name, code, ref in zip(CHARACTERS, classes, refs):
            sample = served.generator(
                torch.cat([z[:4096], code.expand(4096, -1)], dim=1)
            )
            dev[name] = metrics(sample.cpu().numpy() * factor / 2.5, ref * factor / 2.5)
        shift = float((first - z).abs().mean())
        print(
            "served",
            served.source,
            "movement",
            round(shift, 6),
            "quantiles",
            [x["quantiles"] for x in dev.values()],
            flush=True,
        )
        compact = {
            "config": config,
            "step": k,
            "source": served.source,
            "elapsed": seconds,
            "dev": dev,
            "shift": shift,
            "mean": torch.from_numpy(mean),
            "scale": torch.from_numpy(scale),
            "particles": z.cpu(),
            "generation": served.generator.state_dict(),
        }
        for dest, payload in [
            (args.out / f"{group}-{k}.pt", compact),
            (target, dict(compact, trainer=policy.state_dict())),
        ]:
            tmp = str(dest) + ".tmp"
            torch.save(payload, tmp)
            os.replace(tmp, dest)

    stop = min(args.stop or args.steps, args.steps)
    with torch.autograd.grad_mode.set_multithreading_enabled(False):
        while policy.completed_steps < stop:
            dl, gl = step(policy.completed_steps)
            k = policy.completed_steps
            seconds = elapsed + time.monotonic() - start
            if k == 1 or k % 250 == 0 or k == stop:
                print(
                    f"{k}/{args.steps} {seconds:.1f}s D {dl.item():.5f} G {gl.item():.5f}",
                    flush=True,
                )
                if not math.isfinite(float(dl + gl)):
                    raise ValueError("Non-finite loss")
            if k % args.every == 0 or k == stop:
                save(k, seconds)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("groups", choices=GROUPS, nargs="+")
    p.add_argument(
        "--measure",
        type=Path,
        help="Read extracted ARCTIC utterances and build labelled banks.",
    )
    p.add_argument("--data", type=Path, required=True)
    p.add_argument("--out", type=Path)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--batch", type=int, default=256)
    p.add_argument("--steps", type=int, default=5000)
    p.add_argument("--every", type=int, default=1000)
    p.add_argument("--strength", type=float, default=1.0)
    p.add_argument("--resume", action="store_true")
    p.add_argument("--stop", type=int)
    a = p.parse_args()
    if not (a.measure or a.out):
        p.error("Supply --measure, --out or both")
    if a.measure:
        for speaker in CHARACTERS:
            dest = a.data / speaker
            dest.mkdir(exist_ok=True, parents=True)
            measure(a.measure, [speaker], a.groups, dest)
    if a.out:
        for group in a.groups:
            train(group, a)
