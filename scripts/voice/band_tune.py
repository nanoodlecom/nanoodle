"""Optimize the small seven or fourteen band filter through the real waveform.

Each training pair consists of a rendered ParticleGAN take with aligned phone
lengths and pitch, and the recording of that line. The filter can change the
strength and, optionally, phase of existing frequency components. No teacher
waveform, judge, external voice or additional random input is used at play time.
"""

import argparse
import json
import math
import time
from copy import deepcopy
from pathlib import Path

import numpy as np
import torch
from export_voice import linear, validate_subband
from render_train import Objective
from render_tune import Judge, Perceptual
from subband import CENTERS, FINE, HOP, LIMIT, Analysis, Equalizer, decode, movement_loss, sha
from torch import nn

STRIDE = HOP * 2
RMS = 0.109


def read_pair(a, meta, key, device):
    rows = meta[key]
    if not rows:
        raise ValueError("Need at least one paired line")
    index = json.loads((a.aligned / "index.json").read_bytes())
    if (
        meta["alignment"] != sha(a.aligned / "index.json")
        or index["width"] != 314
        or rows != index[key][: len(rows)]
    ):
        raise ValueError("Alignment does not match the game output")
    file = a.paired / (key + ".bin")
    if sha(file) != meta[key + "SHA"]:
        raise ValueError("Paired waveform changed")
    dry = np.memmap(file, dtype="<f4", mode="c").reshape(-1, STRIDE)
    truth = np.memmap(a.aligned / (key + ".bin"), dtype="<f2", mode="c").reshape(-1, 314)
    speakers, sizes = np.asarray(rows, dtype=np.int64).T
    if len(dry) != sizes.sum() or len(truth) < len(dry) or (sizes <= 0).any():
        raise ValueError("Unexpected number of samples")
    audio = torch.from_numpy(dry).to(device)
    reference = torch.from_numpy(truth[: len(dry), -STRIDE:]).to(device)
    # band_pairs.mjs undoes the player's final tanh, leaving each dry take
    # at the known global RMS. Check that assumption once, before cropping.
    offsets = sizes.cumsum() - sizes
    power = audio.square().mean(1).cpu().numpy()
    level = np.sqrt(np.add.reduceat(power, offsets) / sizes)
    if not np.isfinite(level).all() or abs(level - RMS).max() > 0.002:
        raise ValueError("Use the dry audio from band_pairs.mjs")
    identity = torch.as_tensor(np.repeat(speakers, sizes), device=device)
    profile = torch.tensor(meta["profile"], device=device, dtype=torch.float)
    starts = np.concatenate(
        [
            np.arange(i, i + length - a.span + 1)
            for i, length in zip(offsets, sizes, strict=True)
            if length >= a.span
        ]
    )
    n = len(starts)
    if n < a.batch:
        raise ValueError("Insufficient training windows")
    shift = max(1, round(n * 0.61803398875))
    while math.gcd(shift, n) != 1:
        shift += 1
    valid = torch.as_tensor(starts, device=device)
    step = torch.arange(a.batch, device=device)
    axis = torch.arange(a.span, device=device)

    def batch(k):
        offset = valid[((k * a.batch + step) * shift) % n]
        idx = offset[:, None] + axis
        return audio[idx].flatten(1), reference[idx].flatten(1).float(), profile[identity[offset]]

    return batch


def compress(x):
    """Use the same smooth clipping for the recording and player."""
    return torch.tanh(x * RMS / 0.1)


def measure_loss(analysis, real, fake):
    both = torch.cat((fake, real), 0)
    length = torch.full((len(both),), both.shape[1], device=both.device)
    _, _, _, levels, _ = analysis.measure(both, length, torch.full_like(length, 0.01, dtype=torch.float))
    pred, target = levels.chunk(2)
    motion = movement_loss(pred, target)
    # Compare the quiet, medium and loud regions independently of their
    # fine alignment. A spectral reconstruction term anchors their timing.
    p, q = levels.sort(dim=1).values.chunk(2)
    tilt = (p - q).abs().mean()
    return motion, tilt


def export(net, a, centers):
    with torch.no_grad():
        cpu = deepcopy(net).to("cpu").eval()
        model = {
            "width": a.width,
            "dilations": a.dilations,
            "centers": centers,
            "rotation": a.rotation,
            "limit": LIMIT,
            "layers": [linear(m) for m in [*cpu.blocks, cpu.out]],
        }
        validate_subband(model)
    return model


def train(a):
    torch.set_num_threads(1)
    torch.manual_seed(0)
    torch.backends.cudnn.allow_tf32 = True
    if min(a.batch, a.steps, a.every, a.lr, a.span, a.width, *a.dilations) <= 0 or not 0 <= a.rotation <= 2:
        raise ValueError("Use positive training settings and a bounded phase scale")
    border = (sum(a.dilations) + 11 + 1) // 2
    if a.span - 2 * border < 32:
        raise ValueError("Insufficient audio in the middle of the window")
    device = torch.device(a.device)
    weights = torch.tensor([1.0, a.texture, a.tone, a.penalty, a.judge, a.features], device=device)
    if not torch.isfinite(weights).all() or (weights < 0).any():
        raise ValueError("Invalid loss weights")
    a.out.mkdir(exist_ok=False, parents=True)
    meta = json.loads((a.paired / "index.json").read_bytes())
    train_audio, dev = [read_pair(a, meta, s, device) for s in ("train", "dev")]
    centers = FINE if a.fine else CENTERS
    net = Equalizer(a.width, a.dilations, len(centers), a.rotation).to(device)
    analysis = Analysis(centers).to(device)
    reconstruction = Objective().to(device)

    def optim(parameters, lr):
        return torch.optim.AdamW(
            parameters, lr, weight_decay=0.02, fused=device.type == "cuda", betas=(0.85, 0.995)
        )

    opt = optim(net.parameters(), a.lr)
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(opt, a.steps, a.lr * 0.06)
    critic = None
    if a.judge or a.features:
        critic = Perceptual([])
        critic.judges = nn.ModuleList(Judge(n, width=12, phase=True) for n in (128, 384, 768))
        critic.to(device)
        classify = optim(critic.parameters(), 0.00019)

    def evaluate(model, data, update=False):
        dry, truth, identity = data
        power = dry.new_full((len(dry),), RMS**2)
        wave, delta = analysis(dry, identity, model, mean_power=power, diagnostics=True)
        # Keep only valid samples from windows fully inside the utterance.
        keep = slice(STRIDE * border, -STRIDE * border)
        change = delta[:, 2 * border : -2 * border]
        real = compress(truth[:, keep])
        fake = torch.tanh(wave[:, keep])
        spectra = reconstruction(fake, real, change)
        speed, colour = measure_loss(analysis, real, fake)
        penalty = change.square().mean() + 0.5 * change.diff(dim=1).square().mean()
        adversary = feature = judge = spectra.new_zeros(())
        if critic is not None:
            if update:
                critic.requires_grad_(True)
                classify.zero_grad(set_to_none=True)
                judge = critic(fake.detach(), real, True)
                judge.backward()
                nn.utils.clip_grad_norm_(critic.parameters(), 1.0)
                classify.step()
                critic.requires_grad_(False)
            else:
                judge = critic(fake, real, True)
            adversary, feature = critic(fake, real, False)
        return torch.stack((spectra, speed, colour, penalty, adversary, feature, judge.detach()))

    @torch.no_grad()
    def stats(model):
        result = torch.stack([evaluate(model, dev(i)) for i in range(20)]).mean(0)
        if not result.isfinite().all():
            raise ArithmeticError("Nonfinite validation loss")
        return [round(s, 7) for s in result.tolist()]

    start = stats(net)
    source = sha(a.paired / "index.json")
    print(0, start, flush=True)
    then = time.monotonic()
    for step in range(1, a.steps + 1):
        opt.zero_grad(set_to_none=True)
        metrics = evaluate(net, train_audio(step - 1), True)
        loss = (metrics[:6] * weights).sum()
        loss.backward()
        nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        opt.step()
        schedule.step()
        if step % a.every == 0 or step == a.steps:
            model = export(net, a, centers)
            scores = stats(decode(model).to(device))
            print(step, round(time.monotonic() - then, 2), scores, flush=True)
            fit = {
                "waveform": True,
                "step": step,
                "steps": a.steps,
                "batch": a.batch,
                "span": a.span,
                "lr": a.lr,
                "loss": weights.tolist(),
                "seed": 0,
                "source": source,
                "voice": meta["voice"],
                "version": str(torch.__version__),
                "start": start,
                "dev": scores,
            }
            with (a.out / f"step-{step}.json").open("x") as f:
                json.dump({"model": model, "fit": fit}, f, allow_nan=False, separators=(",", ":"))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("paired", "aligned", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--device", default="cuda")
    p.add_argument("--steps", type=int, default=12000)
    p.add_argument("--batch", type=int, default=20)
    p.add_argument("--every", type=int, default=2000)
    p.add_argument("--lr", type=float, default=0.0015)
    p.add_argument("--width", type=int, default=36)
    p.add_argument("--span", type=int, default=92)
    p.add_argument("--dilations", nargs="+", type=int, default=[1, 2, 4, 6, 2])
    p.add_argument("--fine", action="store_true")
    p.add_argument("--rotation", type=float, default=0.0)
    p.add_argument("--penalty", type=float, default=0.24)
    p.add_argument("--texture", type=float, default=0.46)
    p.add_argument("--tone", type=float, default=0.16)
    p.add_argument("--judge", type=float, default=0.0)
    p.add_argument("--features", type=float, default=0.0)
    train(p.parse_args())
