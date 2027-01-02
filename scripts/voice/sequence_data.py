"""Aligned training examples for conditional speech ParticleGANs.

Every minibatch pairs the same condition with a true observation and a
generated observation. Only ParticleGAN selects latents. Training examples
are visited in a deterministic permutation without replacement.
"""

import hashlib
import json
import math
from typing import NamedTuple

import numpy as np
import torch


class Batch(NamedTuple):
    x: torch.Tensor
    context: torch.Tensor
    real: torch.Tensor
    observe: object
    paired: object


def order(n, batch, device):
    stride = round(0.61803398875 * n)
    while math.gcd(n, stride) != 1:
        stride += 1
    offset = torch.arange(batch, device=device)
    return lambda k: ((k * batch + offset) * stride) % n


def windows(lengths, length, batch, device, mask=None):
    ends = np.cumsum(lengths)
    starts = np.concatenate([np.arange(e - n, e - length + 1) for e, n in zip(ends, lengths, strict=True)])
    if mask is not None:
        starts = starts[mask[starts + length // 2]]
    index = order(len(starts), batch, device)
    base = torch.as_tensor(starts, device=device)
    lane = torch.arange(length, device=device)
    return lambda k: base[index(k), None] + lane


def controls(a, model):
    from pulse_control import normalized

    index = (a.data / "index.json").read_bytes()
    meta = json.loads(index)
    sets, center, scale, _ = normalized(a.data, meta)
    np.testing.assert_allclose(center, model["center"], atol=1e-7)
    np.testing.assert_allclose(scale, model["scale"], atol=1e-7)
    width = len(center)
    length = 61
    mid = length // 2
    region = slice(15, -15)

    def partition(data):
        values, lengths, _ = data
        positions = windows(lengths, length, a.batch, a.device, values[:, -1] > 0.5)
        bank = torch.from_numpy(values).to(a.device)

        def sample(k):
            v = bank[positions(k)]
            x, y, weight = v[:, :, :width], v[:, :, width:-1], v[:, region, -1:]
            context = x[:, mid]
            truth = y[:, mid]

            def paired(out, ref):
                def distance(target):
                    diff = (out[:, region] - target[:, region]).square()
                    return (diff.mean(-1, keepdim=True) * weight).sum() / weight.sum().clamp_min(1)

                return distance(y), distance(ref)

            return Batch(x, context, truth, lambda out: out[:, mid], paired)

        return sample

    return tuple(map(partition, sets)), hashlib.sha256(index).hexdigest()


def acoustics(a, model):
    from phrases import CHARACTERS, MEAS, STEPS, packed
    from train import objective

    sets, mean, scale, digest = packed(a.data, CHARACTERS)
    np.testing.assert_allclose(model["mean"], mean[: MEAS + 1], atol=1e-7)
    np.testing.assert_allclose(model["scale"], scale[: MEAS + 1], atol=1e-7)
    # Keep enough context for every scored phone to see the entire receptive
    # field, including the correct zero boundary at the ends of a phrase.
    radius = 19
    region = slice(radius - 3, radius + 4)
    lane = torch.arange(-radius, radius + 1, device=a.device)

    def partition(data):
        x, y = (torch.from_numpy(v).to(a.device) for v in data)
        row, column = torch.where(y[:, :, 0] > 0.9)
        choose = order(len(row), a.batch, a.device)

        def observe(out):
            point = out[:, radius]
            frames = point[:, 1:].reshape(-1, STEPS, MEAS)
            change = frames[:, -2] - frames[:, 1]
            return torch.cat([point[:, :1], frames.mean(1), change], 1)

        def sample(k):
            pick = choose(k)
            r = row[pick, None]
            pos = column[pick, None] + lane
            use = ((pos >= 0) & (pos < x.size(1))).unsqueeze(-1)
            t = pos.clamp(0, x.size(1) - 1)
            inputs = x[r, t] * use
            target = y[r, t] * use
            weight = target[:, region, 0]

            def paired(out, ref):
                loss = objective(out[:, region], target[:, region])
                diff = (out[:, region] - ref[:, region]).square()
                drift = diff[:, :, 0] + diff[:, :, 1:].mean(-1)
                return loss, (drift * weight).sum() / weight.sum()

            return Batch(inputs, inputs[:, radius], observe(target[:, :, 1:]), observe, paired)

        return sample

    return tuple(partition(sets[key]) for key in ("train", "dev")), digest


def gestures(a, model):
    from affinity import coordinates, load, training_rows
    from gesture_path import pack

    spec = json.loads((a.base / "voice.json").read_text())["filter"]["affinity"]
    center, scale = (torch.tensor(model[k]) for k in ("center", "scale"))
    bank, digest = training_rows(a.base / "voice.mjs")
    if digest != spec["table"]:
        raise ValueError("Accent table differs from warm start")
    codes = coordinates(bank, center, scale).to(a.device)

    def partition(part):
        raw, fingerprint = load(a.data, a.extra, part, model["plain"])
        if part == "train" and fingerprint != spec["train"]:
            raise ValueError("Mismatched speaker or vowel data")
        data = pack(raw, bank, spec["emphasis"], center, scale, spec["strength"], spec["heat"])
        x, _, col, group, _, base, desired, _, measured = data
        r, t = torch.where(measured)
        columns = col[r, t]
        # The real distribution is the posterior over the 32 possible takes,
        # using the recorded syllable and its two neighbours. The forecast
        # gets only the planner input and the particle for this utterance.
        labels = group[r, t]
        costs = base[r, t]
        weights = desired[r, t]
        x, r, columns, labels, costs, weights = (
            v.to(a.device) for v in (x, r, columns, labels, costs, weights)
        )
        choose = order(len(r), a.batch, a.device)
        lane = torch.arange(a.batch, device=a.device)

        def sample(k):
            ids = choose(k)
            selected = x[r[ids]]
            position = columns[ids]
            truth = weights[ids]
            rows = codes[labels[ids]]
            base = costs[ids]

            def logits(out):
                query = out[lane, position]
                scores = (rows * query[:, None]).sum(2) / math.sqrt(rows.size(-1))
                return (base + spec["speakerWeight"] * scores.clamp(-2, 2)) / spec["heat"]

            def observe(out):
                return (logits(out).softmax(-1).unsqueeze(-1) * rows).sum(1)

            def paired(out, ref):
                loss = -(truth * logits(out).log_softmax(-1)).sum(-1).mean()
                return loss, (out[lane, position] - ref[lane, position]).square().mean()

            real = (truth.unsqueeze(-1) * rows).sum(1)
            return Batch(selected, selected[lane, position], real, observe, paired)

        return sample

    return tuple(map(partition, ("train", "dev"))), spec["train"]


def spelling(a, model):
    from corpus import split
    from torch.nn import functional as F
    from words import ALPHABET, DIGEST, FRAMES, tensors, words

    if model["letters"] != ALPHABET or model["frames"] != FRAMES:
        raise ValueError("Incompatible spelling representation")
    labels = model["phones"]
    table = words(a.data, labels)

    def partition(part):
        rows = [(w, v) for w, v in table.items() if split(w) == part]
        inputs, labels_by_word, lengths = tensors(rows, "cpu")
        choose = order(len(rows), a.batch, "cpu")
        frames = torch.arange(FRAMES, device=a.device)

        def sample(k):
            ids = choose(k)
            sizes = lengths[ids]
            x = inputs[ids].to(a.device)
            y = labels_by_word[ids].long().to(a.device)
            mask = frames < sizes[:, :1].to(a.device)
            letters = x[:, :, :-1].sum(1)
            context = torch.cat([letters, x[:, 1], x[torch.arange(len(x)), sizes[:, 0] - 2]], 1)
            real = F.one_hot(y, len(labels)).sum(1)[:, 1:].float()

            def observe(out):
                # Each nonblank run contributes one phone under CTC.
                # Use its expected start count to keep a gradient through
                # unaligned predictions, including repeated letters.
                p = out.softmax(-1)[:, :, 1:] * mask.unsqueeze(-1)
                return (p * (1 - F.pad(p[:, :-1], (0, 0, 1, 0)))).sum(1)

            def paired(out, ref):
                probs = out.log_softmax(-1)
                loss = F.ctc_loss(
                    probs.transpose(0, 1),
                    y,
                    sizes[:, 0],
                    sizes[:, 1],
                    zero_infinity=True,
                )
                kl = F.kl_div(probs, ref.softmax(-1), reduction="none").sum(-1)
                return loss, (kl * mask).sum() / mask.sum()

            return Batch(x, context, real, observe, paired)

        return sample

    return tuple(map(partition, ("train", "dev"))), DIGEST


def dataset(a, model):
    if a.group in ("render", "subband"):
        from sequence_audio import rendering, subbands

        return (rendering if a.group == "render" else subbands)(a, model)
    if a.group == "phones":
        return spelling(a, model)
    if a.group == "filter":
        return acoustics(a, model)
    if a.group == "affinity":
        return gestures(a, model)
    if a.group == "stability":
        return controls(a, model)
    raise ValueError(a.group)
