"""Fit contextual preferences over entire paths of ParticleGAN syllables.

Every vowel has a categorical choice of real generator rows conditioned
on its speaker, stress and position. A linear-chain conditional random
field uses the game's costs for overlap. Train against soft paths derived
from the aligned trajectory and evaluate the hard, quantized path on new
lines. This changes the choice of a row, never its generated contents.
"""

import argparse
import hashlib
import json
from pathlib import Path

import torch
from affinity import Preference, coordinates, load, quantized, shape, training_rows
from phrases import PHONES
from train import data_order


def links(bank):
    """The three common portions of each adjacent pair in connectedAccents."""
    a = bank[:, None, :, None, :]
    b = bank[None, :, None, :, :]
    return -(
        0.10 * ((a[..., 8] - b[..., 4]).square() + (a[..., 4] - b[..., 0]).square())
        + 0.24 * (a[..., 7] - b[..., 1]).square()
        + 0.45 * (a[..., 11] - b[..., 10]).square()
    )


def partition(emissions, edges, valid, *, decode=False):
    """Log sum of path probabilities before normalization, or the best path.

    Only right padding is permitted. Empty passages have zero weight.
    Padded positions do not alter the final state or the total probability.
    """
    b, n, rows = emissions.shape
    if not n or edges.shape != (b, n - 1, rows, rows) or valid.shape != (b, n):
        raise ValueError("Mismatched conditional path shapes")
    alpha = emissions[:, 0]
    trace = []
    for t in range(1, n):
        score = alpha.unsqueeze(-1) + edges[:, t - 1]
        if decode:
            current, source = score.max(1)
            trace.append(source)
        else:
            current = torch.logsumexp(score, dim=1)
        alpha = torch.where(valid[:, t, None], current + emissions[:, t], alpha)
    if not decode:
        return torch.where(valid[:, 0], torch.logsumexp(alpha, dim=1), 0.0)
    last = alpha.argmax(1, keepdim=True)
    path = [last]
    for t in range(n - 1, 0, -1):
        last = torch.where(valid[:, t, None], trace[t - 1].gather(1, last), last)
        path.append(last)
    return torch.cat(path[::-1], 1).masked_fill(~valid, -1)


def local(choices, primary, stress, valid, emphasis):
    """Player costs for the neutral read. Questions retain the player's rise."""
    count = valid.sum(1, keepdim=True)
    at = torch.arange(valid.shape[1], device=valid.device)[None]
    last = at == count - 1
    focus = primary & (primary.flip(1).int().cumsum(1).flip(1) == 1)
    first = primary & (primary.int().cumsum(1) == 1)
    adjacent = primary.roll(1, 1) & (at > 0) | primary.roll(-1, 1) & (at + 1 < count)
    peak = torch.where(stress, -0.10, -0.44)
    peak = torch.where(primary, torch.where(adjacent, 0.12, 0.97), peak)
    peak = torch.where(focus, 1.38, torch.where(first, 1.8, peak)) * emphasis
    left = peak * torch.where(last, 1.05, 0.38)
    middle = peak * torch.where(last, 0.12, 1.0)
    right = torch.where(last, -1.72, peak * 0.4)
    duration = torch.where(focus, 0.12, torch.where(primary, 0.04, -0.05)) + 0.035 * last
    return -(
        0.4 * (choices[..., 2] - left[..., None]).square()
        + 0.7 * (choices[..., 4] - middle[..., None]).square()
        + 0.46 * (choices[..., 6] - right[..., None]).square()
        + 0.16 * (choices[..., 5] - choices[..., 3] - 0.7 * (right - left)[..., None]).square()
        + 7 * (choices[..., 9] - duration[..., None]).square()
        + 3 * (choices[..., 13] - 0.13 * peak[..., None]).square()
        + 0.9 * (choices[..., 10].square() + choices[..., 11].square())
    )


def pack(raw, bank, emphasis, center, scale, strength, heat):
    """Build targets only from observed vowels. Missing observations carry the base cost."""
    x, y, lengths = raw
    count = (x[:, :, -9] > 0.5).sum(1)
    valid = torch.arange(int(count.max()))[None] < count[:, None]
    row = torch.arange(len(x))[:, None]
    col = torch.zeros_like(valid, dtype=torch.long)
    col[valid] = (x[:, :, -9] > 0.5).nonzero()[:, 1]
    phone = x[row, col]
    targets = y[row, col]
    speaker = x[:, :, len(PHONES) : len(PHONES) + 4].sum(1).argmax(1)[:, None]
    primary = (phone[:, :, -13] > 0.5) & (phone[:, :, -14] < 0.5) & valid
    stress = (phone[:, :, -13:-11].amax(-1) > 0.5) & valid
    category = 4 * speaker + primary.long() + 2 * (torch.arange(col.shape[1])[None] == count[:, None] - 1)
    measured = (targets[..., 16] > 0.5) & valid
    if not torch.equal(targets[..., 15][measured].long(), category[measured]):
        raise ValueError("Recording and generator categories disagree")
    transitions = links(bank)
    coded = coordinates(bank, center, scale)
    base, desired, errors = [], [], []
    # Keep 32-by-32 decision tables local to a minibatch.
    for start in range(0, len(x), 64):
        part = slice(start, start + 64)
        g = category[part]
        costs = local(bank[g], primary[part], stress[part], valid[part], emphasis)
        actual = coordinates(targets[part, :, :15], center, scale)
        error = (coded[g] - actual[:, :, None]).square().mean(-1) * measured[part, :, None]
        truth = ((costs - strength * error) / heat).requires_grad_()
        normalizer = partition(truth, transitions[g[:, :-1], g[:, 1:]] / heat, valid[part])
        desired.append(torch.autograd.grad(normalizer.sum(), truth)[0])
        base.append(costs)
        errors.append(error)
    return (
        x,
        lengths,
        col,
        category,
        valid,
        torch.cat(base),
        torch.cat(desired),
        torch.cat(errors),
        measured,
    )


def objective(net, batch, codes, transitions, weight, heat, decode=False):
    x, lengths, col, g, valid, base, targets, error, observed = batch
    output = net(x, lengths)
    row = torch.arange(len(x), device=x.device)[:, None]
    logits = (output[row, col, None, :] * codes[g]).sum(-1) / (codes.shape[-1] ** 0.5)
    predicted = (base + weight * logits.clamp(-2, 2)) / heat
    edges = transitions[g[:, :-1], g[:, 1:]] / heat
    if decode:
        path = partition(predicted, edges, valid, decode=True)
        costs = error.gather(2, path.clamp_min(0).unsqueeze(-1)).squeeze(-1)
        return costs[observed], path, g
    return (
        partition(predicted, edges, valid) - (predicted * targets).sum((1, 2))
    ).sum() / valid.sum().clamp_min(1)


def batches(data):
    for offset in range(0, len(data[0]), 64):
        yield tuple(v[offset : offset + 64] for v in data)


@torch.no_grad()
def evaluate(net, data, codes, transitions, weight, heat):
    errors, indices = [], []
    for batch in batches(data):
        value, path, g = objective(net, batch, codes, transitions, weight, heat, True)
        errors.append(value)
        indices.append((path + g * codes.shape[1])[path >= 0])
    chosen = torch.cat(indices)
    counts = torch.bincount(chosen, minlength=codes.shape[0] * codes.shape[1]).view(*codes.shape[:2])
    return {
        "error": float(torch.cat(errors).mean()),
        "choices": len(chosen),
        "rowsUsed": int((counts > 0).sum()),
        "mostFrequent": float(counts.max(1).values.sum() / counts.sum()),
    }


def train(a):
    if min(a.strength, a.heat, a.weight, a.lr) <= 0:
        raise ValueError("Use positive strength, temperature, weight and learning rate")
    torch.manual_seed(0)
    torch.set_num_threads(1)
    a.out.mkdir(exist_ok=False, parents=True)
    raw = a.voice.read_bytes()
    voice = json.loads(raw.decode().split("export const VOICE = ")[1].strip()[:-1])
    if len(voice["accents"]["mean"]) != 15 or voice["accents"].get("rank"):
        raise ValueError("Supply the 15-channel connected gestures without a second scorer")
    emphasis = voice["performance"]["emphasis"]
    bank, digest = training_rows(a.voice)
    data, source = load(a.data, a.gestures, "train", a.plain)
    dev, _ = load(a.data, a.gestures, "dev", a.plain)
    obs = shape(data[1][data[1][..., 16] > 0.5][:, :15])
    center = obs.mean(0)
    scale = obs.std(0).clamp_min(0.01)

    def prepare(d):
        return tuple(v.to(a.device) for v in pack(d, bank, emphasis, center, scale, a.strength, a.heat))

    first = prepare(data)
    test = prepare(dev)
    codes = coordinates(bank, center, scale).to(a.device)
    transitions = links(bank).to(a.device)
    net = Preference(a.width, a.dilations).to(a.device)
    initial = evaluate(net, test, codes, transitions, 0.0, a.heat)
    meta = {
        "method": "connected gestures",
        "train": source,
        "table": digest,
        "voice": hashlib.sha256(raw).hexdigest(),
        "steps": a.steps,
        "speakerWeight": a.weight,
        "emphasis": emphasis,
        "strength": a.strength,
        "heat": a.heat,
        "width": a.width,
        "dilations": a.dilations,
        "batch": a.batch,
        "lr": a.lr,
        "plain": a.plain,
        "seed": 0,
        "torch": str(torch.__version__),
        "vowels": len(obs),
        "baseline": initial,
    }
    print(len(obs), "vowels", len(first[0]), "lines", initial, flush=True)
    # data_order traverses a deterministic permutation. No row sampling.
    ids = data_order((torch.arange(len(first[0]), device=a.device),), a.batch)
    optimizer = torch.optim.AdamW(net.parameters(), lr=a.lr, weight_decay=0.1)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, a.lr, a.steps, pct_start=0.16)
    for step in range(1, a.steps + 1):
        index = ids(step - 1)[0].long()
        batch = tuple(v[index] for v in first)
        optimizer.zero_grad(set_to_none=True)
        loss = objective(net, batch, codes, transitions, a.weight, a.heat)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        optimizer.step()
        schedule.step()
        if step % a.every and step != a.steps:
            continue
        model, layers = quantized(net)
        metrics = evaluate(model.to(a.device), test, codes, transitions, a.weight, a.heat)
        rule = {"layers": layers, "plain": a.plain, "center": center.tolist(), "scale": scale.tolist()}
        with (a.out / f"step-{step}.json").open("x") as f:
            json.dump(
                {"model": rule, "fit": dict(meta, step=step, dev=metrics)},
                f,
                separators=(",", ":"),
                allow_nan=False,
            )
        print(step, round(loss.item(), 4), metrics, flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("data", "gestures", "voice", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--device", default="cpu")
    p.add_argument("--strength", type=float, default=0.95)
    p.add_argument("--batch", type=int, default=32)
    p.add_argument("--steps", type=int, default=2600)
    p.add_argument("--every", type=int, default=200)
    p.add_argument("--width", type=int, default=40)
    p.add_argument("--dilations", type=int, nargs="+", default=[1, 2, 1, 2])
    p.add_argument("--weight", type=float, default=1.1)
    p.add_argument("--heat", type=float, default=0.42)
    p.add_argument("--lr", type=float, default=0.002)
    p.add_argument("--plain", action="store_true")
    train(p.parse_args())
