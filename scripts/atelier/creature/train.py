"""Train the Creature Breeder generator from original, synthetic design rules.

The data law is an art direction tool. It encodes related proportions, colors and
movement within six families. No images, third-party characters or meshes enter
the trainer. The renderer in nanoodle-js turns a trait vector into a GLB.
"""

import argparse
import os
from hashlib import sha256
from importlib.metadata import version
from pathlib import Path
from time import monotonic

import numpy as np
import particlegan as pg
import torch
from torch import nn

FAMILIES = ("grove", "reef", "ember", "frost", "dusk", "storm")
FEATURES = (
    "hue_x", "hue_y", "accent", "saturation", "value", "mask", "spots",
    "eye", "spacing", "cheek", "face_width", "face_height", "chest",
    "stature", "leg", "arm", "paw", "ear", "angle", "breadth",
    "tail", "plume", "ruff", "crown", "pace", "bounce",
)
# Columns run in FEATURES order from accent to bounce. Values are centers
# in the normalized artistic space, before the correlated variation below.
CENTERS = [
    #        color       coat     expression    face   body   limbs      ears      tail    plume    gait
    [-.1, .2, .1,  .4, .6,  .1, .2, .5, -.1, .2, -.3, .4, .8, .4, -.2, .1,  .6, .4, -.8, -.5, .1, .7, -.1, .1],
    [ .4, .1, .7,  .1, .7,  .5, .5, .6,  .8,-.5,  .3,-.5,-.6, .2, -.5,-.2,  .9,-.3,  .7, -.3,-.3, .4, -.3, .4],
    [ .5, .7, .0,  .5, .2, -.3,-.3,-.3,  .1,-.2,  .6, .2, .0, .6,  .5,-.3, -.2,-.2,  .8,  .2,-.6, .4,  .3,-.3],
    [-.2,-.4, .8,  .6,-.5,  .3,-.3, .2, -.2, .6,  .3, .1, .0,-.3,  .9, .9, -.5,-.3, -.7,  .9, .9,-.2,  .1, .9],
    [ .4,-.2,-.7, -.5, .3,  .7, .0, .0,  .2, .4, -.4,-.1,-.4,-.2, -.2, .3, -.6, .6,  .4, -.5,-.2, .5, -.7,-.2],
    [-.4, .6, .5, -.2,-.2, -.2,-.1,-.6, -.3, .1, -.5, .7, .5, .5,  .1, .6, -.2, .0,  .5,  .9, .3, .2,  .9, .6],
]
HUE = (136, 342, 15, 197, 266, 47)


def design(n, generator, device):
    """Return the artistic law, drawing independent rows on every call."""
    count = len(FAMILIES)
    idx = torch.randint(count, (n,), generator=generator, device=device)
    template = torch.tensor(CENTERS, device=device)[idx]
    tone, bulk, age, speed, flourish, fuzz, reach, twist = torch.randn(
        8, n, generator=generator, device=device
    ).clamp(-2, 2)
    # Common causes keep combinations legible. Long legs come with a longer
    # torso, the youngest have larger eyes, bulky creatures tend to move slowly.
    offsets = torch.stack([
        twist, -tone * .75, tone, -twist, flourish,
        -age, bulk, -age * .7 + fuzz * .4,
        bulk * .65 - age * .25, reach * .5 - bulk * .4, bulk,
        age * .65 + reach * .4, age * .55 + reach * .6, reach,
        bulk * .7 - age * .35, reach * .7 + flourish * .45,
        twist * .7 - reach * .45, fuzz * .6 + bulk * .5, flourish * .7 + reach * .5,
        fuzz, fuzz * .7 + flourish * .45, flourish, speed * .6 - bulk * .6,
        speed * .7 - age * .5,
    ], 1)
    jitter = torch.randn(template.shape, generator=generator, device=device)
    features = template + .64 * offsets + .32 * jitter
    angle = torch.tensor(HUE, device=device)[idx] + 11 * twist + 8 * tone
    angle = torch.deg2rad(angle)
    tags = 1.8 * (torch.arange(count, device=device)[None, :] == idx[:, None]).float() - .3
    polar = torch.stack([angle.cos(), angle.sin()], 1)
    return torch.cat([1.25 * polar, 1.5 * torch.tanh(features), tags], 1)


def network(inputs, outputs, width):
    return nn.Sequential(
        nn.Linear(inputs, width), nn.LeakyReLU(.2),
        nn.Linear(width, width), nn.LeakyReLU(.2),
        nn.Linear(width, outputs),
    )


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", type=Path, default=Path("creature-runs"))
    ap.add_argument("--steps", type=int, default=8000)
    ap.add_argument("--batch", type=int, default=384)
    ap.add_argument("--width", type=int, default=96)
    ap.add_argument("--latent", type=int, default=24)
    ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    ap.add_argument("--stop", type=int)
    ap.add_argument("--resume", action="store_true")
    args = ap.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    file = args.out / "creature.pt"
    if file.exists() != args.resume:
        raise SystemExit("Use --resume only for an existing checkpoint.")
    device = torch.device(args.device)
    stream = torch.Generator(device=device).manual_seed(1000)
    torch.manual_seed(0)
    outputs = len(FEATURES) + len(FAMILIES)
    recipe = pg.get_recipe("unified_v22", z_dim=args.latent, total_steps=args.steps, batch_size=args.batch)
    config = {
        "torch": str(torch.__version__), "pg": version("particlegan"), "recipe": repr(recipe),
        "steps": args.steps, "device": str(device), "batch": args.batch, "latent": args.latent,
        "width": args.width, "outputs": outputs, "seed": 0, "train": sha256(Path(__file__).read_bytes()).hexdigest(),
    }
    with torch.random.fork_rng(devices=[]):
        g = pg.init.deterministic_orthogonal_(network(args.latent, outputs, args.width), seed=0).to(device)
        d = pg.init.deterministic_orthogonal_(network(outputs, 1, args.width), seed=1).to(device)
        prior = pg.init.deterministic_orthogonal_(recipe.make_prior()).to(device)
    trainer = pg.GANTrainer(recipe, g, d, prior=prior, seed=0)

    spent = 0
    if args.resume:
        state = torch.load(file, map_location=device, weights_only=False)  # own checkpoint only
        if state["config"] != config:
            raise ValueError("Source or configuration has changed.")
        trainer.load_state_dict(state["trainer"])
        stream.set_state(state["stream"].cpu())
        torch.set_rng_state(state["rng"].cpu())
        if device.type == "cuda":
            torch.cuda.set_rng_state(state["cuda_rng"].cpu(), device)
        spent = state["seconds"]
    print(recipe.name, config["pg"], f"{args.latent}-{args.width}-{args.width}-{outputs}", device,
          len(prior.z), "particles", flush=True)
    start = monotonic()

    def save():
        with torch.no_grad():
            particles = prior.sample(len(prior.z), fixed_first_n=True)[0].float().cpu()
        state = {
            "config": config, "step": trainer.completed_steps, "seconds": spent + monotonic() - start,
            "trainer": trainer.state_dict(), "particles": particles, "g": g.cpu().state_dict() if device.type == "cpu"
            else {k: v.detach().cpu().clone() for k, v in g.state_dict().items()},
            "stream": stream.get_state(), "rng": torch.get_rng_state(),
            "cuda_rng": torch.cuda.get_rng_state(device) if device.type == "cuda" else None,
        }
        torch.save(state, file.with_suffix(".tmp"))
        os.replace(file.with_suffix(".tmp"), file)

    def batch():
        return design(args.batch, stream, device)

    end = min(args.stop or args.steps, args.steps)
    while trainer.completed_steps < end:
        losses = trainer.step(batch(), generator_real=batch)
        step = trainer.completed_steps
        if step == 1 or step % 250 == 0 or step == end:
            dl, gl = float(losses["loss_d"]), float(losses["loss_gan"])
            if not np.isfinite([dl, gl]).all():
                raise FloatingPointError(step)
            print(f"{step}/{end}  {spent + monotonic() - start:.1f}s  D {dl:.5f}  G {gl:.5f}", flush=True)
        if step % 2000 == 0 or step == end:
            save()


if __name__ == "__main__":
    main()
