"""Calibrate which ParticleGAN syllables the path scorer tends to reuse.

Fit one small offset per real row and context. A softer path through observed
training vowels supplies expected row counts. A sharper path through the
text alone approximates the game's discrete decisions. The offset is shared
by every line and has no access to the observed contour at inference.
"""

import argparse
import hashlib
import json
from base64 import b64decode
from pathlib import Path

import numpy as np
import torch
from affinity import Preference, coordinates, load, training_rows
from export_voice import validate_affinity
from gesture_path import batches, links, pack, partition


def decode(model, fit):
    """Rebuild the *exported* scorer including its int8 rounding."""
    net = Preference(fit["width"], fit["dilations"]).eval()
    for layer, (width, dilation, scale, bias, data) in zip(
        [*net.layers, net.output], model["layers"], strict=True
    ):
        if layer.kernel_size[0] != width or layer.dilation[0] != dilation:
            raise ValueError("Unexpected context filter")
        w = np.frombuffer(b64decode(data, validate=True), "i1").reshape(len(scale), width, -1)
        layer.weight.detach().copy_(torch.as_tensor(w * np.array(scale)[:, None, None]).transpose(1, 2))
        layer.bias.detach().copy_(torch.tensor(bias))
    return net


@torch.no_grad()
def table(net, corpus, codes, strength):
    parts = []
    for x, n, j, g, valid, base, targets, errors, observed in batches(corpus):
        r = torch.arange(len(x))[:, None]
        projection = net(x, n)[r, j]
        similarity = (projection.unsqueeze(2) * codes[g]).sum(-1) / codes.shape[-1] ** 0.5
        parts.append(base / strength + similarity.clamp(-2, 2))
    return torch.cat(parts)


def cost(offset, score, labels, keep, targets, edges, temperature):
    """Negative path log likelihood up to terms independent of offset."""
    bias = offset[labels]
    values = partition((score + bias) / temperature, edges / temperature, keep)
    return (temperature * values.sum() - (targets * bias * keep[..., None]).sum()) / keep.sum().clamp_min(1)


def calibrate(inputs, shape, temperature, penalty, steps):
    """Penalize a large correction especially when few examples use a row."""
    score, labels, keep, targets, edges = inputs
    raw = score.new_zeros(shape, requires_grad=True)
    solver = torch.optim.LBFGS([raw], lr=1.0, max_iter=steps, line_search_fn="strong_wolfe")

    def closure():
        solver.zero_grad()
        loss = (
            cost(raw.tanh(), score, labels, keep, targets, edges, temperature) + penalty * raw.square().mean()
        )
        loss.backward()
        return loss

    before = solver.step(closure).item()
    after = closure().item()
    if not np.isfinite(after) or after > before + 1.0e-5:
        raise RuntimeError("Calibration failed to improve the training objective")
    return raw.detach().tanh(), before, after


@torch.no_grad()
def diagnose(offset, scores, g, keep, links, measured, error, target):
    path = partition(scores + offset[g], links, keep, decode=True)
    labels = g[keep]
    rows = path[keep]
    counts = torch.bincount(labels * offset.shape[1] + rows, minlength=offset.numel()).view_as(offset)
    ref = torch.zeros_like(offset).index_add_(0, labels, target[keep])
    loss = error[keep].gather(1, rows[:, None]).flatten()[measured[keep]]
    return {
        "error": loss.mean().item(),
        "used": int((counts > 0).sum()),
        "topShare": (counts.max(1).values.sum() / counts.sum()).item(),
        "distance": (0.5 * (counts - ref).abs().sum() / counts.sum()).item(),
    }


def fit(a):
    if min(a.strength, a.temperature, a.pull, a.heat, a.penalty) <= 0 or a.steps <= 0:
        raise ValueError("Specify positive calibration settings")
    torch.set_num_threads(1)
    voice = json.loads(a.voice.read_text().split("export const VOICE = ", 1)[1].strip()[:-1])
    bank, digest = training_rows(a.voice)
    document = json.loads(a.affinity.read_bytes())
    model, meta = document["model"], document["fit"]
    validate_affinity(model, bank.size(1))
    if digest != meta["table"] or "offsets" in model:
        raise ValueError("Supply the original context scorer and the matching ParticleGAN")
    network = decode(model, meta)
    center, scale = map(torch.tensor, (model["center"], model["scale"]))
    codes = coordinates(bank, center, scale)
    emphasis = voice["performance"]["emphasis"]
    transition = links(bank) / a.strength

    def prepare(part):
        raw, origin = load(a.data, a.gestures, part, model["plain"])
        if part == "train" and origin != meta.get("train", meta.get("training")):
            raise ValueError("Gesture training corpus mismatch")
        corpus = pack(raw, bank, emphasis, center, scale, a.pull, a.heat)
        scores = table(network, corpus, codes, a.strength)
        g, valid, _, targets, errors, observed = corpus[3:]
        edges = transition[g[:, :-1], g[:, 1:]]
        return (scores, g, valid, targets, edges), errors, observed

    train, _, _ = prepare("train")
    fitted, initial, final = calibrate(
        tuple(x.to(a.device) for x in train), bank.shape[:2], a.temperature, a.penalty, a.steps
    )
    del train
    (scores, g, keep, targets, edges), errors, observed = prepare("dev")

    def report(adjustment):
        return diagnose(adjustment, scores, g, keep, edges, observed, errors, targets)

    for amount in a.mix:
        if not 0.0 < amount <= 1.0:
            raise ValueError("Use a mix in (0, 1]")
        offsets = np.round(amount * fitted.cpu().double().numpy(), 7)
        rule = dict(model, offsets=offsets.tolist())
        validate_affinity(rule, bank.size(1))
        record = {
            "source": hashlib.sha256(a.affinity.read_bytes()).hexdigest(),
            "strength": a.strength,
            "emphasis": emphasis,
            "pull": a.pull,
            "heat": a.heat,
            "temperature": a.temperature,
            "penalty": a.penalty,
            "steps": a.steps,
            "amount": amount,
            "objective": [initial, final],
            "before": report(torch.zeros_like(fitted, device="cpu")),
            "after": report(torch.tensor(offsets, dtype=torch.float32)),
        }
        print(amount, record, flush=True)
        a.out.mkdir(exist_ok=True, parents=True)
        with (a.out / f"mix-{amount:g}.json").open("x") as f:
            json.dump(
                {"model": rule, "fit": dict(meta, calibration=record)},
                f,
                separators=(",", ":"),
                allow_nan=False,
            )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("data", "gestures", "voice", "affinity", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--device", default="cpu")
    p.add_argument("--strength", type=float, default=2.0)
    p.add_argument("--pull", type=float, default=2.3)
    p.add_argument("--heat", type=float, default=0.28)
    p.add_argument("--temperature", type=float, default=0.075)
    p.add_argument("--penalty", type=float, default=0.065)
    p.add_argument("--steps", type=int, default=32)
    p.add_argument("--mix", type=float, nargs="+", default=[0.45, 0.75, 1.0])
    fit(p.parse_args())
