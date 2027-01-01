"""Learn excitation and delivery distributions through the ParticleGAN public API."""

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
from corpus import split
from phrases import contour
from torch import nn


def measure(path, speakers, keys, out_dir=None, *, fine=False, register=False):
    cells = {k: {s: [] for s in ("train", "dev", "test")} for k in keys}
    for sp in speakers:
        files = sorted((path / sp).glob("*.npz"))
        if len(files) < 1060:
            raise ValueError("Incomplete speaker " + sp + ": " + str(len(files)))
        for f in files:
            with np.load(f, allow_pickle=False) as record:
                part = split(str(record["prompt"]))
                for k in keys:
                    rows = contour(record, fine=fine, register=register) if k == "delivery" else record[k]
                    if rows is not None:
                        cells[k][part].append(rows)
    for k, v in cells.items():
        out = {q: np.concatenate(m).astype("f") for q, m in v.items()}
        if k == "delivery" and register:
            if len(speakers) != 1:
                raise ValueError("Measure the natural register of each speaker separately")
            center = np.median(out["train"][:, 19])
            for group in out.values():
                group[:, 19] = (group[:, 19] - center).clip(-4.5, 4.5)
            print(
                "Typical Hz",
                round(float(2 ** (center / 12)), 1),
                "IQR",
                np.round(np.percentile(out["train"][:, 19], [25, 75]), 2),
            )
        print(k, {q: m.shape for q, m in out.items()}, flush=True)
        np.savez((out_dir or path) / (k + ".npz"), speakers=np.array(speakers), **out)


def mlp(in_dim, width, out_dim, hidden=2):
    layers = []
    for i in range(hidden):
        layers.extend([nn.Linear(in_dim if i == 0 else width, width), nn.LeakyReLU(0.2)])
    return nn.Sequential(*layers, nn.Linear(width, out_dim))


def metrics(x, ref):
    def diff(x, y):
        return round(float(np.mean(np.abs(x - y))), 6)

    ranks = (np.arange(40) + 0.5) / 40
    return {
        "quantiles": diff(np.quantile(x, ranks, axis=0), np.quantile(ref, ranks, axis=0)),
        "mean": diff(x.mean(0), ref.mean(0)),
        "spread": diff(x.std(0), ref.std(0)),
        "rms": round(float(np.mean(x * x) ** 0.5), 5),
        "covariance": diff(np.cov(x.T), np.cov(ref.T)),
    }


def train(group, a):
    with np.load(a.data / (group + ".npz")) as data:
        train, dev = data["train"], data["dev"]
        speakers = data["speakers"].tolist()
    target = a.out / (group + ".pt")
    a.out.mkdir(exist_ok=True, parents=True)
    if target.exists() and not a.resume:
        raise ValueError("Refusing to overwrite " + str(target))
    latent = a.z or {"pulses": 32, "fricatives": 64, "delivery": 16}[group]
    width = a.width or {"pulses": 112, "fricatives": 160, "delivery": 64}[group]
    recipe = pg.get_recipe(
        "bispf_optimized",
        z_dim=latent,
        batch_size=a.batch,
        total_steps=a.steps,
        num_particles=20000,
        prior_kind="particles",
    )
    if recipe.prior_update != "learned":
        raise ValueError("Voice Network requires a learned ParticleGAN prior.")
    device = torch.device(a.device)
    config = {
        "group": group,
        "seed": 0,
        "hash": hashlib.sha256(train.tobytes()).hexdigest(),
        "torch": str(torch.__version__),
        "pg": version("particlegan"),
        "steps": a.steps,
        "recipe": repr(recipe),
        "batch": a.batch,
        "width": width,
        "z": latent,
        "device": a.device,
        "speakers": speakers,
        "shape": list(train.shape),
    }
    center = train.mean(0)
    # Units for distribution diagnostics are always 1/2.5 source std.
    factor = 2.5
    if a.rescale:
        factor = {"pulses": 4.65, "fricatives": 4.35, "delivery": 3.8}[group]
        config["units_per_std"] = 1 / factor
    scale = train.std(0).clip(1e-5) * factor
    rows = torch.from_numpy((train - center) / scale).to(device)
    reference = (dev - center) / scale
    size = train.shape[1]
    torch.manual_seed(0)
    with torch.random.fork_rng(devices=[]):
        init = pg.init.deterministic_orthogonal_
        g = init(mlp(latent, width, size), seed=0).to(device)
        d = init(mlp(size, width, 1), seed=1).to(device)
        prior = init(recipe.make_prior(), seed=0).to(device)
    policy = pg.GANTrainer(recipe, g, d, prior=prior, seed=0)
    first = prior.z.detach().clone()
    elapsed = 0.0
    # Deterministic traversal of actual training examples. No noise distribution in the host.
    cursor = 0
    stride = max(1, round(len(rows) * 0.61803398875))
    while math.gcd(stride, len(rows)) != 1:
        stride += 1
    order = torch.arange(len(rows), device=device) * stride % len(rows)
    order = torch.cat([order, order[: a.batch]])

    def batch():
        nonlocal cursor
        out = rows[order[cursor : cursor + a.batch]]
        cursor = (cursor + a.batch) % len(rows)
        return out

    if a.resume and target.exists():
        state = torch.load(target, map_location="cpu", weights_only=True)
        if state["config"] != config:
            raise ValueError("Incompatible data or settings")
        policy.load_state_dict(state["trainer"])
        cursor = state["cursor"]
        elapsed = state["elapsed"]
    start = time.monotonic()
    print(
        config["group"],
        "steps",
        a.steps,
        "shape",
        config["shape"],
        width,
        latent,
        config["pg"],
        recipe.name,
        "particles",
        len(prior.z),
        "device",
        device,
        flush=True,
    )
    stop = min(a.stop or a.steps, a.steps)
    print(
        "constant",
        metrics(np.zeros_like(reference), reference * factor / 2.5),
        flush=True,
    )

    def seconds():
        return elapsed + time.monotonic() - start

    while policy.completed_steps < stop:
        result = policy.step(batch(), generator_real=batch)
        k = policy.completed_steps
        if k == 1 or k % 250 == 0 or k == stop:
            dl, gl = float(result["loss_d"]), float(result["loss_gan"])
            print(f"{k:5}/{a.steps} {seconds():7.2f}s D {dl:.5f} G {gl:.5f}", flush=True)
            assert math.isfinite(dl + gl)
        if k % a.every == 0 or k == stop:
            with torch.no_grad():
                served = policy.served_model()
                z = served.table.detach().clone()
                sample = served.generator(z)
                check = policy.sample(len(z), fixed_first_n=True)
                torch.testing.assert_close(check, sample, atol=1e-5, rtol=1e-5)
                err = metrics(sample[:4096].cpu().numpy() * factor / 2.5, reference * factor / 2.5)
                shift = float((first - z).abs().mean())
                print(
                    "served",
                    served.source,
                    "particle shift",
                    round(shift, 7),
                    "dev",
                    err,
                    flush=True,
                )
                assert math.isfinite(err["rms"])
                compact = {
                    "config": config,
                    "step": k,
                    "source": served.source,
                    "elapsed": seconds(),
                    "mean": torch.from_numpy(center),
                    "scale": torch.from_numpy(scale),
                    "particles": z.cpu(),
                    "generation": served.generator.state_dict(),
                    "dev": err,
                    "shift": shift,
                }
                for name, payload in [
                    (a.out / (group + "-" + str(k) + ".pt"), compact),
                    (target, dict(compact, trainer=policy.state_dict(), cursor=cursor)),
                ]:
                    tmp = str(name) + ".tmp"
                    torch.save(payload, tmp)
                    os.replace(tmp, name)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("groups", choices=["delivery", "fricatives", "pulses"], nargs="+")
    p.add_argument("--measure", nargs="+")
    p.add_argument(
        "--rescale",
        action="store_true",
        help="Match the scale of each source bank to its generator.",
    )
    p.add_argument("--data", type=Path, required=True)
    p.add_argument("--out", type=Path)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--batch", type=int, default=256)
    p.add_argument("--width", type=int)
    p.add_argument("--z", type=int)
    p.add_argument("--steps", type=int, default=4000)
    p.add_argument("--every", type=int, default=250)
    p.add_argument("--resume", action="store_true")
    p.add_argument("--stop", type=int)
    a = p.parse_args()
    if not (a.measure or a.out):
        p.error("Supply --measure, --out or both")
    if a.measure:
        measure(a.data, a.measure, a.groups)
    if a.out:
        for group in a.groups:
            train(group, a)
