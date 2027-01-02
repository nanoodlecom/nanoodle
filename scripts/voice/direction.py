"""Fit categorical conditioning *inside* the delivery ParticleGAN.

The game never shifts a sound for a style. The learned input projection sees
the same particle, a speaker ID and a three-way cue. The neutral cue is the
identity. Labels for the other two are relative performance groups within
each reader, inferred from recorded phrases and split before fitting.
"""

import argparse
import base64
import hashlib
import json
import time
from importlib.metadata import version
from pathlib import Path

import numpy as np
import particlegan as pg
import torch
from hndl.torch import network
from particlegan.optim.constraint_geometry import constraint_geometry_backward
from particlegan.policy import UpdatePolicy
from particlegan.training import (
    InputNoise,
    bind_formulation_records,
    critic_g_step_mode,
)
from torch import nn

from conditional import CastCritic, sampler
from geometry import ConditionalScore
from phrases import CHARACTERS
from sequence import decode

NAMES = ("natural", "upbeat", "gentle")
BASE = "97491c79f1d6844143103d309eaa84ed824df9f5d47e9ccad2df02babf63269e"


def read_voice(root):
    content = (root / "voice.mjs").read_bytes()
    if hashlib.sha256(content).hexdigest() != BASE:
        raise ValueError("Use the released Studio 4 voice as the starting point")
    return json.loads(content.decode().split(" = ", 1)[1].strip().removesuffix(";"))


def evidence(x):
    # The four summaries correspond to register, pace, melodic range and
    # energy in a recorded phrase. Vocal tract and speaker ID are excluded.
    return np.column_stack([x[:, 19], -x[:, 9:14].mean(1), x[:, :9].std(1), x[:, 14:19].mean(1)])


def liveliness(values, train, ranking):
    """Compare a phrase to the training recordings of the same reader."""
    if ranking == "rank":
        ranks = [np.searchsorted(np.sort(x), y) for x, y in zip(train.T, values.T, strict=True)]
        return (np.stack(ranks, 1) / len(train)).mean(1)
    z = ((values - train.mean(0)) / train.std(0).clip(1e-5)).clip(-3, 3)
    if ranking == "joint":
        # Minimax ordering downweights a single exceptional cue.
        return np.sign(z.mean(1)) * np.minimum(np.abs(z.mean(1)), np.abs(np.median(z, 1)))
    if ranking != "z":
        raise ValueError("Unknown ranking")
    return z.mean(1)


def data_groups(root, quantile, split, ranking):
    groups = []
    if not 0 < quantile < 0.5 or split not in ("train", "dev", "test"):
        raise ValueError("Expected a non-overlapping pair of tails on a known split")
    data = []
    label_info = []
    for name in CHARACTERS:
        with np.load(root / name / "delivery.npz", allow_pickle=False) as bank:
            if bank["speakers"].tolist() != [name]:
                raise ValueError("Unexpected speaker for " + name)
            train, part = bank["train"], bank[split]
        data.append(train)
        x = evidence(train)
        lo, hi = np.quantile(liveliness(x, x, ranking), [quantile, 1 - quantile])
        scores_ = liveliness(evidence(part), x, ranking)
        if lo >= hi:
            raise ValueError("Ambiguous training groups for " + name)
        subsets = [part[scores_ >= hi], part[scores_ <= lo]]
        label_info.append([float(lo), float(hi), *[len(a) for a in subsets]])
        if min(map(len, subsets)) < 1:
            raise ValueError(f"Empty style group for {name}, split {split}.")
        groups.extend(subsets)
    return groups, hashlib.sha256(np.concatenate(data).tobytes()).hexdigest(), label_info


class Delivery(nn.Module):
    """The complete HNDL delivery generator with a frozen reference class."""

    def __init__(self, voice, args):
        super().__init__()
        model = voice["delivery"]
        self.z = model["z"]
        self.strength = model["condition"]
        if self.z != 16 or len(voice["profiles"]) != 4 or len(model["mean"]) != 20:
            raise ValueError("Expected Studio 4 delivery dimensions")
        self.spec = Path(__file__).with_name("delivery.hndl").read_text()
        widths = {"z": self.z, "speaker": 4, "delivery": 3, "profile": 4, "enabled": 80}
        inputs = {k: ("B", n) for k, n in widths.items()}
        outputs = {"curve": ("B", 20), "delta": ("B", 80)}
        self.net = network(self.spec, input_shape=inputs, output_shape=outputs, device="cpu")
        pg.init.deterministic_orthogonal_(self.net, seed=args.seed)
        self.register_buffer("mean", torch.tensor(model["mean"], dtype=torch.float))
        self.register_buffer("scale", torch.tensor(model["scale"], dtype=torch.float))
        names = ("reference", "hidden1", "hidden2", "readout")
        with torch.no_grad():
            for name, layer in zip(names, model["layers"], strict=True):
                _, _, w, b = decode(layer, model["counts"])
                frozen = self.net.nodes["n_" + name]
                assert not (frozen.weight.requires_grad or frozen.bias.requires_grad)
                frozen.weight.copy_(w.squeeze(-1))
                frozen.bias.copy_(b)
            self.net.nodes["n_input_projection"].weight.mul_(0.025)

    def learned(self):
        # ParticleGAN turns off gradients on a served model. Use the same
        # explicitly named HNDL weights for fitting, export and verification.
        names = (
            "cue.weight",
            "style.gate.weight",
            "style.up.weight",
            "style.down.weight",
            "input_projection.weight",
        )
        params = dict(self.net.named_parameters())
        return {name: params["nodes.n_" + name] for name in names}

    def forward(self, z, condition=None, return_delta=False):
        if condition is None:
            raise ValueError("Need a speaker and a delivery")
        who = condition[:, :4]
        label = condition[:, 4:]
        # The original model takes scaled speaker labels. The new input sees
        # ordinary one-hot labels. The reference class has no residual.
        y = self.net(
            z=z,
            speaker=who,
            delivery=label,
            profile=who * self.strength,
            enabled=(1 - label[:, :1]).expand(-1, 80),
        )
        return (y["curve"], y["delta"]) if return_delta else y["curve"]


def codes(voice):
    d = voice["delivery"]
    return torch.from_numpy(
        (
            np.frombuffer(base64.b64decode(d["prior"]), dtype="i1").reshape(-1, d["z"])
            * np.array(d["gain"])[:, None]
        ).astype("f")
    )


def ctx(repeat, device):
    speaker = torch.eye(4, device=device).repeat_interleave(2, 0)
    style = torch.eye(3, device=device)[1:].repeat(4, 1)
    labels = torch.cat((speaker, style), 1).repeat_interleave(repeat, 0)
    return labels


def neutral(condition):
    c = condition.clone()
    c[:, 4:] = c.new_tensor([1, 0, 0])
    return c


def train(a):
    torch.set_num_threads(1)
    torch.manual_seed(a.seed)
    device = a.device
    a.out.mkdir(parents=True, exist_ok=False)
    voice = read_voice(a.base)
    src = torch.load(a.checkpoint, weights_only=True, map_location="cpu")
    meta = json.loads((a.base / "voice.json").read_bytes())["particlegan"]["delivery"]
    if src["config"] != meta["config"] or src["step"] != meta["step"]:
        raise ValueError("Mismatched delivery ParticleGAN checkpoint")
    if a.steps < 1 or a.every < 1 or a.batch < 16 or a.batch % 8 or min(a.lr, a.dlr, a.plr) <= 0:
        raise ValueError("Use positive step counts, positive rates and an equal batch per class")
    groups, hash_, counts = data_groups(a.data, a.tail, "train", a.ranking)
    dev, _, held = data_groups(a.data, a.tail, "dev", a.ranking)
    if hash_ != meta["config"]["hash"]:
        raise ValueError("Expected the original training phrases")
    parts = len(groups)
    n = a.batch
    g = Delivery(voice, a).to(device)
    if {id(p) for p in g.parameters() if p.requires_grad} != {id(p) for p in g.learned().values()}:
        raise ValueError("Only train the HNDL conditioning weights")
    labels = ctx(n // parts, device)
    refcode = codes(voice).to(device).view(4, -1, g.z).repeat_interleave(2, 0).flatten(0, 1)
    refcond = ctx(len(refcode) // parts, device)
    with torch.no_grad():
        natural = g(refcode, neutral(refcond))
    # The adversarial comparison can use either the original 20 coordinates
    # or the pitch of the phrase relative to each reader's training median.
    register = voice["performance"]["register"]

    def observe(y):
        if not a.physical:
            return y
        r = y * g.scale + g.mean
        pitch = r[:, :9] + register * r[:, 19:20].clamp(-2.4, 2.4)
        return torch.cat([(pitch - g.mean[:9]) / g.scale[:9], y[:, 9:]], 1)

    def scale(row):
        x = row.copy()
        if a.physical:
            x[:, :9] += x[:, 19:20]
        return ((x - voice["delivery"]["mean"]) / voice["delivery"]["scale"]).astype("f")

    pop = list(map(scale, groups))
    validation = list(map(scale, dev))
    get = sampler(pop, n, device)
    mean = torch.tensor(np.stack([x.mean(0) for x in pop]), device=device)
    spread = torch.tensor(np.stack([x.std(0) for x in pop]), device=device)
    cfg = {k: v for k, v in vars(a).items() if not isinstance(v, Path)}
    recipe = pg.get_recipe(
        "bispf_optimized",
        conditioning="conditional",
        num_classes=parts,
        z_dim=g.z,
        batch_size=n,
        total_steps=a.steps,
        num_particles=20000,
        prior_kind="particles",
        constraint_geometry_mode="none",
        lr=a.lr,
        d_lr_mult=a.dlr / a.lr,
        prior_lr_mult=a.plr / a.lr,
    )
    init = pg.init.deterministic_orthogonal_
    if recipe.prior_update != "learned" or version("particlegan") != "0.20.1":
        raise ValueError("Use ParticleGAN 0.20.1")
    prior = init(recipe.make_prior(), seed=0).to(device)
    initial = src["particles"].to(device)
    locked = torch.tensor(meta["priorIds"], device=device).unique()
    frozen = initial.index_select(0, locked)
    if initial.shape != (20000, g.z) or not torch.isfinite(initial).all():
        raise ValueError("Expected the original 20,000-row delivery prior")
    with torch.no_grad():
        prior.z.copy_(initial)
    recipe.apply_prior_policy(prior)
    critic = init(CastCritic(20, a.critic_width, 2, parts), seed=a.seed + 1).to(device)
    opt_g, opt_d = recipe.make_optimizers(g, critic, prior)
    loss = recipe.make_loss()
    reg = recipe.make_prior_regularizer(weight=1.0, prior=prior, reference=prior)
    penalty = recipe.make_critic_penalty(opt_d, input_domain="continuous")
    bind_formulation_records(recipe, opt_d, loss, reg, generator=g)
    critic_label = torch.eye(parts, device=device).repeat_interleave(n // parts, dim=0)
    score = ConditionalScore(pop, None, n, device)
    result = None

    def generate(model, z):
        nonlocal result
        result = model(z, labels, True)
        return observe(result[0])

    policy = UpdatePolicy(
        recipe,
        g,
        critic,
        prior=prior,
        generator_optimizer=opt_g,
        critic_optimizer=opt_d,
        generation=generate,
        penalty=penalty,
        seed=a.seed,
    )
    judge = InputNoise(critic, generator=policy.noise_generator)
    import hndl

    if hndl.__version__ != "0.19.2":
        raise ValueError("Use HNDL 0.19.2 for the delivery fit")
    cfg.update(
        hndl=hndl.__version__,
        spec=g.spec,
        recipe=repr(recipe),
        pg=version("particlegan"),
        torch=str(torch.__version__),
        labels=list(NAMES),
        base=BASE,
        source=hash_,
        training=counts,
        validation=held,
        locked=len(locked),
    )
    print(cfg["spec"], "train", [row[2:] for row in counts], "dev", [row[2:] for row in held], flush=True)
    (a.out / "config.json").write_text(json.dumps(cfg, indent=2) + "\n")

    def step(i):
        real = get(i)
        noise = policy.begin_step(real, game_record=penalty.regularizer.record)
        judge.std = noise.input_sigma
        g.eval()
        critic.train()
        with torch.no_grad():
            z, rows = prior.sample(n, generator=policy.latent_generator)
            policy.observe_support(z)
            fake = policy.generate(z, rows=rows)
        policy.observe_critic_pair(real, fake)
        opt_d.zero_grad()
        dl = loss.d_loss(judge(real, critic_label), judge(fake, critic_label))
        (dl + penalty(judge, real, fake, critic_label)).backward()
        opt_d.step()
        policy.after_critic_step()
        with critic_g_step_mode(critic):
            g.train()
            opt_g.zero_grad()
            z, rows = prior.sample(n, generator=policy.latent_generator)
            generated = policy.generate(z, rows=rows)
            gl = loss.g_loss(judge(generated, critic_label), judge(real, critic_label))
            out, delta = result
            with torch.no_grad():
                orig = g(z.detach(), neutral(labels))
            residual = (out - orig).view(parts, -1, 20)
            anchor = residual.var(dim=1, unbiased=False).mean()
            batch = generated.view(parts, -1, 20)
            stats = (batch.mean(1) - mean).square().mean() + (
                batch.std(1, unbiased=False) - spread
            ).square().mean()
            dist = score(generated)
            total = gl + recipe.prior_reg * reg(prior.z[torch.unique(rows)])
            total = (
                total + a.score * dist + a.stats * stats + a.anchor * anchor + a.drift * delta.square().mean()
            )
            constraint_geometry_backward(total, opt_g, (gl,))
            policy.after_generator_backward(loss_gan=gl.detach(), loss_critic=dl.detach())
            opt_g.step()
            with torch.no_grad():
                # Keep the shipped input rows immutable for exact neutral replay.
                prior.z.index_copy_(0, locked, frozen)
            policy.after_generator_step()
        policy.finish_step()
        return torch.stack([gl, dist, stats, anchor]).detach()

    started = time.monotonic()

    @torch.no_grad()
    def save(i, losses):
        model = policy.served_model()
        net = model.generator
        y = net(refcode, refcond)
        torch.testing.assert_close(net(refcode, neutral(refcond)), natural, rtol=0, atol=0)
        # Serving only needs the original quantized rows. Restore the
        # trainable table after every step, including for shared indices.
        torch.testing.assert_close(prior.z.index_select(0, locked), frozen, rtol=0, atol=0)
        mark = (model.table.detach() - initial).abs().mean().item()

        def physical(x):
            return (x * g.scale + g.mean).cpu().numpy().reshape(parts, -1, 20)

        act, reference = map(physical, [y, natural])
        gap = evidence(act.reshape(-1, 20)) - evidence(reference.reshape(-1, 20))
        sep = gap.reshape(4, 2, -1, 4).mean((0, 2))
        z = model.table[:256].repeat(8, 1)
        trial = observe(net(z, ctx(256, device))).view(parts, -1, 20).cpu().numpy()
        q = np.linspace(0.025, 0.975, 20)
        val = float(
            np.mean(
                [
                    np.abs(np.quantile(t, q, axis=0) - np.quantile(v, q, axis=0)).mean()
                    for t, v in zip(trial, validation, strict=True)
                ]
            )
        )
        score = {
            "step": i,
            "dev": val,
            "prior_mae": mark,
            "difference": sep.tolist(),
            "elapsed": time.monotonic() - started,
            "loss": losses.cpu().tolist(),
        }
        print(
            i,
            round(score["elapsed"], 2),
            "dev",
            round(val, 5),
            "prior",
            round(mark, 6),
            np.round(sep, 3).tolist(),
            "loss",
            np.round(score["loss"], 4).tolist(),
            flush=True,
        )
        if not np.isfinite([*score["loss"], val, mark]).all():
            raise ValueError("Non-finite training result")
        state = {
            **score,
            "config": cfg,
            "projection": {k: w.detach().cpu() for k, w in net.learned().items()},
        }
        torch.save(state, a.out / f"{i}.pt")
        with (a.out / "trace.jsonl").open("a") as output:
            print(json.dumps(score), file=output)
        if i == a.steps:
            torch.save(model.table.detach().cpu(), a.out / "prior.pt")

    losses = []
    for i in range(1, a.steps + 1):
        losses.append(step(i - 1))
        if not i % a.every or i == a.steps:
            save(i, torch.stack(losses).mean(0))
            losses.clear()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for f in ("data", "base", "checkpoint", "out"):
        p.add_argument("--" + f, type=Path, required=True)
    p.add_argument("--steps", type=int, default=14000)
    p.add_argument("--every", type=int, default=700)
    p.add_argument("--tail", type=float, default=0.10)
    p.add_argument("--ranking", choices=["z", "rank", "joint"], default="z")
    p.add_argument("--physical", action="store_true")
    p.add_argument("--batch", type=int, default=256)
    p.add_argument("--lr", type=float, default=0.00065)
    p.add_argument("--dlr", type=float, default=0.004)
    p.add_argument("--plr", type=float, default=0.025)
    p.add_argument("--critic-width", type=int, default=64)
    p.add_argument("--anchor", type=float, default=4.0)
    p.add_argument("--drift", type=float, default=0.04)
    p.add_argument("--score", type=float, default=6.0)
    p.add_argument("--stats", type=float, default=12.0)
    p.add_argument("--seed", type=int, default=17)
    p.add_argument("--device", default="cpu")
    train(p.parse_args())


if __name__ == "__main__":
    main()
