"""Warm-start a conditional ParticleGAN on paired speech or text measurements."""

import argparse
import json
import time
from copy import deepcopy
from importlib.metadata import version
from pathlib import Path

import particlegan as pg
import torch
from conditional import Critic
from particlegan.optim.constraint_geometry import constraint_geometry_backward
from particlegan.policy import UpdatePolicy
from particlegan.training import (
    InputNoise,
    bind_formulation_records,
    critic_g_step_mode,
)
from sequence import GROUPS, START, Sequence, component, source
from sequence_data import dataset


def training(a):
    torch.manual_seed(a.seed)
    torch.set_num_threads(a.threads)
    module = "phones" if a.group == "phones" else "voice"
    model = component(source(a.base, module), a.group)
    g = Sequence(a.group, model, a.z, a.amount).to(a.device)
    reference = deepcopy(g).eval().requires_grad_(False)
    (train, dev), fingerprint = dataset(a, model)
    batch = train(0)
    n, dim = batch.real.shape
    classes = batch.context.size(-1)
    recipe = pg.get_recipe(
        "bispf_optimized",
        conditioning="conditional",
        num_classes=classes,
        z_dim=a.z,
        batch_size=n,
        total_steps=a.steps,
        num_particles=20000,
        prior_kind="particles",
        # Warm starts need much smaller generator steps than table steps.
        # Keep the two learning rates separate in a full DualNorm update.
        constraint_geometry_mode="none",
        lr=a.lr,
        d_lr_mult=a.critic_lr / a.lr,
        prior_lr_mult=a.prior_lr / a.lr,
    )
    if recipe.prior_update != "learned" or version("particlegan") != "0.20.1":
        raise ValueError("Expected ParticleGAN 0.20.1 with a learned prior")
    config = {k: v for k, v in vars(a).items() if not isinstance(v, Path)}
    config.update(
        pg=version("particlegan"),
        torch=str(torch.__version__),
        recipe=repr(recipe),
        init=START[module],
        data=fingerprint,
        observation=dim,
        condition=classes,
    )
    init = pg.init.deterministic_orthogonal_
    d = init(Critic(dim, a.width, classes), seed=a.seed + 1).to(a.device)
    prior = init(recipe.make_prior(), seed=a.seed).to(a.device)
    first = prior.z.detach().clone()
    recipe.apply_prior_policy(prior)
    opt_g, opt_d = recipe.make_optimizers(g, d, prior)
    loss = recipe.make_loss()
    reg = recipe.make_prior_regularizer(weight=1.0, prior=prior, reference=prior)
    penalty = recipe.make_critic_penalty(opt_d, input_domain="continuous")
    bind_formulation_records(recipe, opt_d, loss, reg, generator=g)

    # A single call produces the critic observation and the sequences used
    # by the auxiliary losses. The critic sees local context from
    # the input sequence for both the recorded and generated observations.
    output = None

    def generate(net, z):
        nonlocal output
        output = net(batch.x, z)
        return batch.observe(output)

    policy = UpdatePolicy(
        recipe,
        g,
        d,
        prior=prior,
        generator_optimizer=opt_g,
        critic_optimizer=opt_d,
        generation=generate,
        penalty=penalty,
        seed=a.seed,
    )
    judge = InputNoise(d, generator=policy.noise_generator)

    def step(k):
        nonlocal batch
        batch = train(k)
        real, label = batch.real, batch.context
        noise = policy.begin_step(real, game_record=penalty.regularizer.record)
        judge.std = noise.input_sigma
        g.eval()
        d.train()
        with torch.no_grad():
            z, rows = prior.sample(n, generator=policy.latent_generator)
            policy.observe_support(z)
            fake = policy.generate(z, rows=rows)
            teacher = reference(batch.x, None)
        policy.observe_critic_pair(real, fake)
        opt_d.zero_grad()
        dl = loss.d_loss(judge(real, label), judge(fake, label))
        (dl + penalty(judge, real, fake, label)).backward()
        opt_d.step()
        policy.after_critic_step()
        with critic_g_step_mode(d):
            g.train()
            opt_g.zero_grad()
            z, rows = prior.sample(n, generator=policy.latent_generator)
            generated = policy.generate(z, rows=rows)
            gl = loss.g_loss(judge(generated, label), judge(real, label))
            paired, drift = batch.paired(output, teacher)
            total = gl + recipe.prior_reg * reg(prior.z[torch.unique(rows)])
            total = total + a.paired * paired + a.anchor * drift
            constraint_geometry_backward(total, opt_g, (gl,))
            policy.after_generator_backward(loss_gan=gl.detach(), loss_critic=dl.detach())
            opt_g.step()
            policy.after_generator_step()
        policy.finish_step()
        return torch.stack([dl, gl, paired, drift]).detach()

    @torch.no_grad()
    def save(k, metrics):
        nonlocal batch
        served = policy.served_model()
        z = served.table.detach().clone()
        batch = dev(0)
        torch.testing.assert_close(generate(served.generator, z[:n]), served.generate(z[:n]))
        generator = served.generator
        deviation = (z - first).square().mean().sqrt()
        changes = [
            (new.weight - old.weight).square().mean().sqrt().item()
            for new, old in zip(generator.convs, reference.convs, strict=True)
        ]
        trial = []
        for i in range(a.validation):
            batch = dev(i)
            y = generator(batch.x, z[i * n : (i + 1) * n])
            other = generator(batch.x, z[-(i + 1) * n :][:n])
            baseline = reference(batch.x, None)
            paired, drift = batch.paired(y, baseline)
            original, _ = batch.paired(baseline, baseline)
            delta = (batch.observe(y) - batch.observe(other)).square().mean().sqrt()
            trial.append(torch.stack([paired, original, drift, delta]))
        evidence = {
            "step": k,
            "train": metrics.tolist(),
            "dev": torch.stack(trial).mean(0).tolist(),
            "priorRms": deviation.item(),
            "changedRows": int((z != first).any(-1).sum()),
            "layerRms": changes,
            "projectionRms": (generator.lift.weight - reference.lift.weight).square().mean().sqrt().item(),
        }
        json.dumps(evidence, allow_nan=False)
        print(
            k,
            round(time.monotonic() - start, 2),
            "train",
            [round(v, 7) for v in evidence["train"]],
            "dev",
            [round(v, 7) for v in evidence["dev"]],
            "prior",
            round(deviation.item(), 6),
            "layers",
            [round(min(changes), 8), round(max(changes), 8)],
            flush=True,
        )
        if (
            min(
                [
                    deviation.item(),
                    *changes,
                    evidence["projectionRms"],
                    evidence["dev"][3],
                ]
            )
            <= 0
        ):
            raise ValueError("Expected a trained latent, projection and all convolution layers")
        state = {
            "config": config,
            "fit": evidence,
            "generator": generator.state_dict(),
            "z": z,
        }
        with (a.out / f"{k}.pt").open("xb") as f:
            torch.save(state, f)

    a.out.mkdir(parents=True, exist_ok=False)
    print(
        a.group,
        "condition",
        classes,
        "observation",
        dim,
        "prior std",
        first.std().item(),
        flush=True,
    )
    print(
        "train: critic, generator, paired, drift. dev: paired, original, drift, change of particle",
        flush=True,
    )
    start = time.monotonic()
    values = []
    for k in range(1, a.steps + 1):
        values.append(step(k - 1))
        if k % a.every == 0 or k == a.steps:
            save(k, torch.stack(values).mean(0))
            values.clear()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("group", choices=GROUPS)
    for name in ("base", "data", "out"):
        p.add_argument("--" + name, type=Path, required=True)
    p.add_argument("--extra", type=Path)
    p.add_argument("--steps", type=int, default=2000)
    p.add_argument("--every", type=int, default=250)
    p.add_argument("--paired", type=float, default=5)
    p.add_argument("--anchor", type=float, default=20)
    p.add_argument("--lr", type=float, default=0.000075)
    p.add_argument("--critic-lr", type=float, default=0.006)
    p.add_argument("--prior-lr", type=float, default=0.04)
    p.add_argument("--amount", type=float, default=0.015)
    p.add_argument("--width", type=int, default=64)
    p.add_argument("--batch", type=int, default=64)
    p.add_argument("--z", type=int, default=8)
    p.add_argument("--validation", type=int, default=10)
    p.add_argument("--device", default="cpu")
    p.add_argument("--threads", type=int, default=1)
    p.add_argument("--seed", type=int, default=0)
    a = p.parse_args()
    if (
        min(
            a.lr,
            a.critic_lr,
            a.prior_lr,
            a.steps,
            a.every,
            a.batch,
            a.validation,
            a.z,
            a.threads,
        )
        <= 0
    ):
        p.error("Use positive training settings")
    if a.validation * a.batch > 10000 or min(a.paired, a.anchor) < 0:
        p.error("Check validation or auxiliary loss settings")
    training(a)


if __name__ == "__main__":
    main()
