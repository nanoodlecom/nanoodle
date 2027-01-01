"""Learn which ParticleGAN gestures fit a spoken context.

The network scores all available syllables in the actual int8 player.
For supervision, compare each aligned training motion with the generated
rows for its speaker, stress and final position. The loss fits changes in
relative preference from that group's empirical usage, so a generically
frequent gesture does not automatically win in every context.

The input is the acoustic planner's phone, character and broad phrase
features. At playback the three phrase features come from the selected
ParticleGAN delivery. The scorer only changes the cost of a generated row.
"""

import argparse
import hashlib
import json
import subprocess
import time
from copy import deepcopy
from pathlib import Path

import numpy as np
import torch
from accents import CONTEXTS
from export_voice import linear, quant
from phrases import CHARACTERS, MEAS, PHONES, STEPS
from prosody_rank import MAXIMUM, D
from torch import nn
from torch.nn import functional as F
from train import data_order


def shape(t):
    """Turn, length and energy features. Keep in sync with plan.mjs."""
    v = t.movedim(-1, 0)
    return torch.stack(
        [
            v[4],
            v[2] - v[6],
            v[3] - v[5],
            v[4] - 0.5 * (v[3] + v[5]),
            v[2] - v[1],
            v[7] - v[6],
            v[9],
            v[10],
            v[11],
            v[13],
            v[12] - v[14],
            v[13] - 0.5 * (v[12] + v[14]),
        ],
        -1,
    )


def coordinates(x, center, scale):
    return ((shape(x) - center) / scale).clamp(-2.6, 2.6)


def positions(x, y, lengths):
    """Match the order and inclusion criteria of inflection.gestures."""
    count = len(x)
    if lengths.sum() != count or lengths.min() < 3 or lengths.max() > MAXIMUM:
        raise ValueError("Inconsistent phone counts")
    pitch = y[:, 2:].reshape(count, STEPS, MEAS)
    voiced = (pitch[:, :, 2] > 0.5).sum(1) >= 5
    strong = (x[:, -13] > 0.5) & (x[:, -14] < 0.5)
    keep = x[:, -9] > 0.5
    row = np.repeat(np.arange(len(lengths)), lengths)
    column = np.arange(count) - (lengths.cumsum() - lengths)[row]
    last = np.zeros(count, dtype=bool)
    vowels = np.flatnonzero(keep)
    if len(vowels):
        last[vowels[np.r_[row[vowels[1:]] != row[vowels[:-1]], True]]] = True
    group = 2 * last.astype("i4") + strong.astype("i4")
    return row, column, keep & voiced, group


def load(data, gestures, part, plain=False):
    if part not in {"train", "dev"}:
        raise ValueError("Use development data for selection")
    digest = hashlib.sha256()
    inputs, outputs, sizes = [], [], []
    for speaker, name in enumerate(CHARACTERS):
        with np.load(data / (name + "-phrases.npz"), allow_pickle=False) as file:
            x, y, n = [file[part + k] for k in ("x", "y", "n")]
        row, col, valid, group = positions(x, y, n)
        if plain:
            x[:, -3:] = 0.0
        x[:, len(PHONES) : len(PHONES) + 4] = np.eye(4, dtype="f")[speaker]
        a = np.zeros((len(n), MAXIMUM, D), "f")
        a[row, col] = x
        b = np.zeros((len(n), MAXIMUM, 17), "f")
        for c, label in enumerate(CONTEXTS):
            with np.load(gestures / (name + "-" + label) / "accents.npz", allow_pickle=False) as file:
                obs = file[part][:, :15]
            take = valid & (group == c)
            if obs.shape != (int(take.sum()), 15):
                raise ValueError("Unmatched gesture table " + label)
            b[row[take], col[take]] = np.column_stack(
                [obs, np.full(len(obs), speaker * 4 + c), np.ones(len(obs))]
            )
        for t in (a, b, n):
            if not np.isfinite(t).all():
                raise ValueError("Nonfinite features")
            digest.update(t.tobytes())
        inputs.append(a)
        outputs.append(b)
        sizes.append(n)
    return tuple(
        torch.from_numpy(np.concatenate(rows)) for rows in (inputs, outputs, sizes)
    ), digest.hexdigest()


class Preference(nn.Module):
    def __init__(self, width, dilations):
        super().__init__()
        self.layers = nn.ModuleList()
        size = D
        for d in dilations:
            self.layers.append(nn.Conv1d(size, width, 3, padding=d, dilation=d))
            size = width
        self.output = nn.Conv1d(size, 12, 1)
        self.register_buffer("index", torch.arange(MAXIMUM))

    def forward(self, x, n):
        use = self.index[: x.shape[1]][None, None, :] < n[:, None, None]
        x = x.transpose(1, 2)
        for conv in self.layers:
            x = F.leaky_relu(conv(x), 0.1) * use
        return self.output(x).transpose(1, 2)


def training_rows(voice):
    output = subprocess.check_output(["node", str(Path(__file__).with_name("gesture_rows.mjs")), str(voice)])
    table = torch.tensor(json.loads(output), dtype=torch.float32)
    if table.ndim != 3 or table.shape[0] != 16 or table.shape[2] != 15 or not table.isfinite().all():
        raise ValueError("Invalid player particles")
    return table, hashlib.sha256(output).hexdigest()


def assignments(raw, table, center, scale, temperature):
    x, y, n = raw
    label = y[:, :, 15].long()
    observed = coordinates(y[:, :, :15], center, scale)
    # Only training examples with a matching vowel contribute to the loss.
    # Hold a sentinel row for padding and consonants.
    bank = torch.cat([table, table.new_zeros((1, *table.shape[1:]))])
    mask = y[:, :, 16] > 0
    label = torch.where(mask, label, 16)
    diff = bank[label[mask]] - observed[mask][:, None, :]
    targets = torch.softmax(-0.5 * diff.square().sum(2) / temperature, 1)
    weights = x.new_zeros((*label.shape, bank.shape[1]))
    weights[mask] = targets
    return (x, weights, label, n)


def priors(weights, labels):
    values = torch.stack([weights[labels == k].mean(0) for k in range(16)])
    if not torch.isfinite(values).all():
        raise ValueError("Missing context in training")
    # Tiny uniform smoothing allows all rows to receive evidence.
    values = 0.999 * values + 0.001 / values.size(1)
    return torch.cat([values, torch.ones_like(values[:1]) / values.size(1)]).log()


def scores(x, bank, base, labels):
    # A single dot product for every player row in the correct group.
    match = (x.unsqueeze(2) @ bank[labels].transpose(-2, -1)).squeeze(2)
    return base[labels] + match / (x.shape[-1] ** 0.5)


@torch.no_grad()
def quantized(net):
    model = deepcopy(net).cpu().eval()
    layers = []
    for layer in [*model.layers, model.output]:
        layers.append(linear(layer))
        w = layer.weight.transpose(1, 2)
        layer.weight.copy_(quant(w.reshape(len(w), -1))[2].reshape_as(w).transpose(1, 2))
    return model, layers


@torch.no_grad()
def export(net, dev, bank, base, meta, folder, step):
    model, layers = quantized(net)
    model.to(dev[0].device)
    inputs, w, g, n = dev
    z = torch.cat([model(x, l) for x, l in zip(inputs.split(64), n.split(64), strict=True)])
    logits = scores(z, bank, base, g)
    keep = g < 16
    improvement = (w * (logits.log_softmax(-1) - base[g])).sum(-1)[keep]
    gain = improvement.mean().item()
    power = (logits[keep] - base[g[keep]]).std(-1).mean().item()
    rule = {"layers": layers, "plain": meta["plain"], "center": meta["center"], "scale": meta["scale"]}
    stats = dict(meta, step=step, devGain=gain, devSpread=power, devVowels=int(keep.sum()))
    with (folder / f"step-{step}.json").open("x") as f:
        json.dump({"model": rule, "fit": stats}, f, separators=(",", ":"), allow_nan=False)
    print(step, f"dev nats gained {gain:.5f} contrast {power:.4f}", flush=True)


def train(a):
    torch.set_num_threads(1)
    torch.manual_seed(0)
    torch.set_float32_matmul_precision("highest")
    a.out.mkdir(exist_ok=False, parents=True)
    table, rows = training_rows(a.voice)
    first, source = load(a.data, a.gestures, "train", a.plain)
    other, _ = load(a.data, a.gestures, "dev", a.plain)
    observed = shape(first[1][first[1][:, :, 16] > 0][:, :15])
    center = observed.mean(0)
    scale = observed.std(0).clamp_min(0.01)
    coordinates_table = coordinates(table, center, scale)

    def split(series):
        return tuple(
            v.to(a.device) for v in assignments(series, coordinates_table, center, scale, a.temperature)
        )

    x, w, g, n = split(first)
    dev = split(other)
    prior = priors(w, g)
    bank = torch.cat([coordinates_table, torch.zeros_like(coordinates_table[:1])]).to(a.device)
    # data_order also handles banks with four arrays. Keep labels and
    # lengths in a single third tensor for the plain row iterator.
    batch = data_order((x, w, torch.cat([g, n[:, None]], 1)), a.batch)
    net = Preference(a.width, a.dilations).to(a.device)
    opt = torch.optim.AdamW(net.parameters(), lr=a.lr, weight_decay=0.14, fused=a.device.startswith("cuda"))
    schedule = torch.optim.lr_scheduler.OneCycleLR(opt, a.lr, a.steps, pct_start=0.15)
    meta = {
        "width": a.width,
        "dilations": a.dilations,
        "table": rows,
        "training": source,
        "seed": 0,
        "torch": str(torch.__version__),
        "center": center.tolist(),
        "scale": scale.tolist(),
        "vowels": len(observed),
        "plain": a.plain,
        "temperature": a.temperature,
        "steps": a.steps,
        "batch": a.batch,
        "lr": a.lr,
    }
    start = time.monotonic()
    print(len(observed), "vowels", len(first[0]), "utterances", flush=True)
    for step in range(1, a.steps + 1):
        x, y, idx = batch(step - 1)
        labels, n = idx[:, :-1], idx[:, -1]
        z = net(x, n)
        logits = scores(z, bank, prior, labels)
        loss = -(y * logits.log_softmax(-1)).sum() / y.sum().clamp_min(1.0)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        opt.step()
        schedule.step()
        if step % a.every == 0 or step in {1, a.steps}:
            export(net, dev, bank, prior, meta, a.out, step)
    print("Finished %.2f seconds" % (time.monotonic() - start))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("voice", "data", "gestures", "out"):
        p.add_argument("--" + name, type=Path, required=True)
    p.add_argument("--batch", type=int, default=40)
    p.add_argument("--width", type=int, default=40)
    p.add_argument("--dilations", nargs="+", type=int, default=[1, 2, 1, 2])
    p.add_argument("--device", default="cuda")
    p.add_argument("--steps", type=int, default=3200)
    p.add_argument("--lr", type=float, default=0.002)
    p.add_argument("--temperature", type=float, default=2.1)
    p.add_argument("--every", type=int, default=200)
    p.add_argument("--plain", action="store_true", help="Hide the selected phrase from the scorer")
    train(p.parse_args())
