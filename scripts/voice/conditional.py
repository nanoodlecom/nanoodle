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


def class_names(group):
    if group == "accents":
        from accents import LABELS

        return LABELS
    return CHARACTERS


class CastCritic(nn.Module):
    """Share a representation, with a common score and a score per speaker.

    The same one-hot label selects the readout for real data, generated
    data and the penalty. Only the generator is needed in the game.
    """

    def __init__(self, size, width, depth, count):
        super().__init__()
        self.net = mlp(size, width, 1 + count, depth)

    def forward(self, x, label):
        scores = self.net(x)
        selected = (scores[:, 1:] * label).sum(1, keepdim=True)
        return (scores[:, :1] + selected) / math.sqrt(2.0)


class Critic(nn.Module):
    def __init__(self, size, width, count):
        super().__init__()
        self.net = mlp(size + count, width, 1)

    def forward(self, x, label):
        return self.net(torch.cat([x, label], dim=1))


def examples(data, group, part):
    result = []
    for name in class_names(group):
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

    # Vectorize the walk for the 16 accent categories. The indices and
    # their order are identical to visiting each lane in turn.
    lengths = torch.tensor([len(v) for v in orders], device=device)[:, None]
    first = lengths.cumsum(0) - lengths
    walk = torch.cat(orders)

    def get(index):
        return samples[walk[(first + (ix + index * count) % lengths).ravel()]]

    return get


def train(group, args):
    size_z, width, factor = {
        "pulses": (32, 112, 4.65),
        "fricatives": (64, 160, 4.35),
        "delivery": (16, 64, 3.8),
        "accents": (12, 56, 4.2),
        "phonation": (16, 56, 4.2),
    }[group]
    if args.cast_critic:
        width = {"pulses": 96, "fricatives": 128, "delivery": 80, "accents": 56, "phonation": 48}[group]
    labels = class_names(group)
    count = len(labels)
    sources = examples(args.data, group, "train")
    data = np.concatenate(sources)
    mean = data.mean(0)
    scale = data.std(0).clip(1e-5) * factor
    refs = [(ref - mean) / scale for ref in examples(args.data, group, "dev")]
    dim = data.shape[1]
    populations = [(x - mean) / scale for x in sources]
    inverse = None
    if args.whiten != 0 or args.focus != 1:
        from geometry import coordinates

        forward, inverse = coordinates(populations, args.whiten, args.focus)
        populations = [a @ forward for a in populations]
    if not 0 <= args.crps <= 20:
        raise ValueError("Use a finite CRPS weight between 0 and 20")
    score = None
    if args.crps:
        from geometry import ConditionalScore

        score = ConditionalScore(populations, inverse, args.batch, args.device)
    if not 0 <= args.moments <= 10:
        raise ValueError("Use a finite moments weight from 0 to 10")
    moments = None
    if args.moments:
        from geometry import ConditionalMoments

        moments = ConditionalMoments(populations, inverse, args.batch, args.device)
    spectra = None
    if not 0 <= args.spectrum <= 20:
        raise ValueError("Use a finite spectrum weight between 0 and 20")
    if args.spectrum:
        if group != "fricatives":
            raise ValueError("The spectral loss requires unvoiced grain measurements")
        from geometry import ConditionalSpectrum

        spectra = ConditionalSpectrum(populations, inverse, scale, args.batch, args.device)
    get = sampler(populations, args.batch, args.device)
    target = args.out / (group + ".pt")
    target.parent.mkdir(exist_ok=True, parents=True)
    if target.exists() and not args.resume:
        raise ValueError("Refusing to overwrite " + str(target))
    recipe = pg.get_recipe(
        "bispf_optimized",
        conditioning="conditional",
        num_classes=count,
        z_dim=size_z,
        batch_size=args.batch,
        total_steps=args.steps,
        num_particles=20000,
        prior_kind="particles",
    )
    if recipe.prior_update != "learned" or version("particlegan") != "0.20.1":
        raise ValueError("This training recipe requires ParticleGAN 0.20.1 with a learned prior.")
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
        "speakers": labels,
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
    if spectra is not None:
        config.update(spectrum=args.spectrum, bands=[32, 16, 8])
    if score is not None:
        config.update(crps=args.crps, projections="levels-deltas-256")
    if moments is not None:
        config["moments"] = args.moments
    if inverse is not None:
        config.update(whiten=args.whiten, focus=args.focus, folded=True)
    if args.cast_critic:
        config.update(hidden=3, critic="cast")
    depth = config.get("hidden", 2)
    g = init(mlp(size_z + count, width, dim, depth), seed=0).to(args.device)
    critic_model = CastCritic(dim, width, depth, count) if args.cast_critic else Critic(dim, width, count)
    d = init(critic_model, seed=1).to(args.device)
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
    classes = torch.eye(count, device=args.device) * args.strength
    label = classes.repeat_interleave(args.batch // count, dim=0)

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
            if score is not None:
                # Keep the GAN loss protected by the optimizer as before.
                total = total + args.crps * score(generated)
            if moments is not None:
                total = total + args.moments * moments(generated)
            if spectra is not None:
                total = total + args.spectrum * spectra(generated)
            constraint_geometry_backward(total, opt_g, (gl,))
            policy.after_generator_backward(loss_gan=gl.detach(), loss_critic=dl.detach())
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
        generator = served.generator
        if inverse is not None:
            # Work on a copy: resume keeps the policy and optimizer in the
            # original training coordinates. Only serving uses physical axes.
            from copy import deepcopy

            generator = deepcopy(generator)
            last = generator[-1]
            transform = torch.from_numpy(inverse.T.copy()).to(z.device)
            if moments is not None or spectra is not None:
                # Check equivalent paths before rounding the folded coefficients.
                # Summing cancelling float32 products in different orders can
                # otherwise make a near-zero output dominate a relative check.
                x = torch.cat([z[: args.batch], label], dim=1)
                hidden = generator[:-1](x).double()
                truth = (
                    torch.nn.functional.linear(hidden, last.weight.double(), last.bias.double())
                    @ transform.T.double()
                )
                weight = transform.double() @ last.weight.double()
                bias = transform.double() @ last.bias.double()
                torch.testing.assert_close(
                    torch.nn.functional.linear(hidden, weight, bias), truth, atol=1.0e-11, rtol=1.0e-11
                )
                last.weight.copy_(weight)
                last.bias.copy_(bias)
                error = (generator(x).double() - truth).abs()
                if not torch.isfinite(error).all() or error.max() > 1.6e-5 or error.mean() > 1.0e-6:
                    raise ValueError(f"Excessive rounding error after folding {error.max()} {error.mean()}")
                print("folding MAE", float(error.mean()), "max", float(error.max()), flush=True)
            else:
                last.weight.copy_(transform @ last.weight)
                last.bias.copy_(transform @ last.bias)
                torch.testing.assert_close(
                    generate(generator, z[: args.batch]), check @ transform.T, atol=3.0e-6, rtol=3.0e-5
                )
        dev = {}
        for name, code, ref in zip(labels, classes, refs):
            sample = generator(torch.cat([z[:4096], code.expand(4096, -1)], dim=1))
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
            "generation": generator.state_dict(),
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
    p.add_argument("groups", choices=GROUPS + ("accents", "phonation"), nargs="+")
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
    p.add_argument("--register", action="store_true", help="Include line-to-line variation of typical pitch")
    p.add_argument(
        "--fine-delivery", action="store_true", help="Add the 16 midpoints to each delivery example"
    )
    p.add_argument(
        "--cast-critic",
        action="store_true",
        help="Use three hidden layers and a critic with speaker readouts",
    )
    p.add_argument(
        "--spectrum", type=float, default=0.0, help="Match conditional normalized fricative spectra"
    )
    p.add_argument(
        "--moments", type=float, default=0.0, help="Match joint conditional moments during training"
    )
    p.add_argument("--crps", type=float, default=0.0, help="Training-only conditional distribution score")
    p.add_argument("--whiten", type=float, default=0.0, help="Partial whitening during training, from 0 to 1")
    p.add_argument(
        "--focus", type=float, default=1.0, help="Boost class-separating directions during training"
    )
    p.add_argument("--resume", action="store_true")
    p.add_argument("--stop", type=int)
    a = p.parse_args()
    if not (a.measure or a.out):
        p.error("Supply --measure, --out or both")
    if a.measure and "phonation" in a.groups:
        p.error("Use phonation.py to measure fluctuations during voicing.")
    if a.measure and "accents" in a.groups:
        p.error("Use accents.py with the fitted acoustic filter to measure the vowel gestures.")
    if a.measure:
        for speaker in CHARACTERS:
            dest = a.data / speaker
            dest.mkdir(exist_ok=True, parents=True)
            measure(a.measure, [speaker], a.groups, dest, fine=a.fine_delivery, register=a.register)
    if a.out:
        for group in a.groups:
            train(group, a)
