"""Learn coarticulation with other readers, then tune the compact filter for the four voices.
There is one small learned embedding per reader, folded into the first kernel at export.
"""

import argparse
import hashlib
import os
import time
from copy import deepcopy
from pathlib import Path

import numpy as np
import torch
from phrases import CHARACTERS, MEAS, PHONES, STEPS, packed
from torch import nn


class Articulate(nn.Module):
    @classmethod
    def from_config(cls, config, *, features=None):
        """Load a baked checkpoint. The skip and speaker table are folded already."""
        return cls(
            config["features"] if features is None else features,
            config["width"],
            config["kernels"],
            refine=config.get("refine", 0),
            guided=config.get("guided", False),
            shortcut=config.get("shortcut", 0),
            anchors=config.get("anchorDilations"),
            detail=config.get("fineDilations"),
        )

    def __init__(
        self,
        features,
        width,
        kernels,
        skip=0.0,
        refine=0,
        guided=False,
        shortcut=0,
        anchors=None,
        detail=None,
    ):
        super().__init__()
        self.skip = skip

        def layer(i, o, k):
            d = max(1, k // 2)
            s = 1 if k == 1 else 3
            return nn.Sequential(
                nn.Conv1d(i, o, s, dilation=d, padding=(s // 2) * d, bias=False), nn.BatchNorm1d(o), nn.ReLU()
            )

        self.encode = nn.ModuleList()
        ch = features
        for k in kernels:
            self.encode.append(layer(ch, width, k))
            ch = width
        z = width // 2
        # Predict three pitch and level anchors along with the phone length.
        # These controls can be changed by the ParticleGAN performance *before*
        # computing the spectrum, so the voice can respond to an accent.
        self.guided = guided
        if not 0 <= shortcut <= width or (guided and shortcut):
            raise ValueError("Use one acoustic path and a shortcut no larger than the first layer")
        self.shortcut = shortcut
        self.duration = nn.Conv1d(width, 7 if guided else 1, 1)
        self.expand = layer(width + (N + 7 if guided else shortcut), z * 3, 1)

        # Both decoders can look beyond the current phone. A short final
        # dilation connects adjacent samples after the wider contextual layers.
        def decoder(channels, dilations):
            if not dilations or any(type(d) != int or not 1 <= d <= 16 for d in dilations):
                raise ValueError("Use positive decoder dilations from 1 to 16")
            return nn.ModuleList([layer(channels, channels, 2 * d + 1) for d in dilations])

        if detail is not None and not refine:
            raise ValueError("Fine dilations need a full-rate refinement path")
        if anchors is None:
            anchors = [1, 1, 2] if guided else [1, 1]
        self.decode = decoder(z, anchors)
        self.last = nn.Conv1d(z, MEAS * 3, 1)
        # The anchor head resolves three local states together. A second path
        # works at the full rate so a release, onset or vowel transition can
        # continue through an anchor boundary. Both paths use the same phones.
        self.refine = refine
        if refine:
            self.upsample = layer(z, refine * 3, 1)
            self.fine = decoder(refine, [1, 1] if detail is None else detail)
            self.correct = nn.Conv1d(refine, MEAS, 1)
            nn.init.zeros_(self.correct.bias)

    def block(self, layer, x):
        if self.skip:
            return torch.relu(layer[1](layer[0](x)) + x * self.skip)
        return layer(x)

    @staticmethod
    def guides(y):
        shape = y[..., 2:].reshape(*y.shape[:2], 3, 3, MEAS)
        return torch.cat((y[..., 1:2], shape[..., :2].mean(-2).flatten(2)), -1)

    def forward(self, v, reference=None, teacher=None):
        mask = v.abs().sum(dim=2, keepdim=True).transpose(1, 2) > 0
        x = v.transpose(1, 2)
        x = self.encode[0](x) * mask
        # Keep a direct path for short phone transitions. Long-context
        # layers can focus on stress, phrasing, timing and neighbouring words.
        local = x[:, : self.shortcut]
        for i in range(1, len(self.encode)):
            x = self.block(self.encode[i], x) * mask
        duration = self.duration(x)
        n, _, t = x.shape
        if self.guided:
            predicted = duration.transpose(1, 2)
            control = predicted
            if reference is not None:
                # Mix reference controls with the predictor in a fixed schedule.
                # No reference recording or additional sampler is needed to play.
                control = torch.lerp(predicted.detach(), reference, teacher)
            control = control * mask.transpose(1, 2)
            x = torch.cat((x, v[:, :, :N].transpose(1, 2) * 1.5, 3 * control.transpose(1, 2)), 1)
            duration = duration[:, :1]
        if self.shortcut:
            x = torch.cat((x, local), 1)
        x = self.expand(x).reshape(n, 3, -1, t).permute(0, 2, 3, 1).reshape(n, -1, t * 3)
        mask = mask.repeat_interleave(3, 2)
        x = x * mask
        for layer in self.decode:
            x = self.block(layer, x) * mask
        y = self.last(x).transpose(1, 2).reshape(n, t, MEAS * 9)
        if self.refine:
            step = mask.repeat_interleave(3, 2)
            x = self.upsample(x).reshape(n, 3, self.refine, t * 3)
            x = x.permute(0, 2, 3, 1).reshape(n, self.refine, t * 9) * step
            for layer in self.fine:
                x = self.block(layer, x) * step
            y = y + self.correct(x).transpose(1, 2).reshape(n, t, MEAS * 9)
        if self.guided:
            # Interpolate through boundaries. The residual encodes fine detail
            # around the prosody control. Spectrum and level share the same
            # log-gain change in physical units.
            q = control[..., 1:].reshape(n, t * 3, 2).transpose(1, 2)
            q = torch.nn.functional.interpolate(q, scale_factor=3.0, mode="linear", align_corners=False)
            q = q.transpose(1, 2).reshape(n, t, STEPS, 2)
            frames = y.reshape(n, t, STEPS, MEAS)
            envelope = frames[..., 10:] + q[..., 1:2] * (1.55 / 1.8)
            y = torch.cat((frames[..., :2] + q, frames[..., 2:10], envelope), dim=-1).flatten(2)
        result = torch.cat([duration.transpose(1, 2), y], -1)
        return (result, predicted) if self.guided and reference is not None else result


def objective(pred, y):
    w = y[..., 0]
    d = pred - y[:, :, 1:]
    time = d[:, :, 0]
    shape = d[:, :, 1:].reshape(*d.shape[:2], STEPS, MEAS)
    robust = torch.sqrt(shape.square() + 0.18**2) - 0.18
    spec = shape[:, :, :, 10:]
    dc = spec.mean(-1)
    delta = spec.diff(dim=2).abs().mean((2, 3))
    envelope = (spec - dc[:, :, :, None]).abs().mean((2, 3))
    grad = spec.diff(dim=3).abs().mean((2, 3))
    per = (
        time.abs() * 0.19
        + robust[..., 0].mean(2) * 0.11
        + robust[..., 1].mean(2) * 0.20
        + robust[..., 2].mean(2) * 0.12
        + robust[..., 3:10].mean((2, 3)) * 0.12
        + robust[..., 10:].mean((2, 3)) * 0.8
        + 0.20 * delta
        + 0.35 * envelope
        + 0.4 * grad
    )
    return (w * per).sum() / w.sum()


@torch.no_grad()
def match_transients(prediction, y, amount):
    """Tolerate a slightly early or late consonant release within a phone.

    The middle of each 9-frame phone may move up to 1.5 frames. Keep
    both ends, the label, and its duration fixed. Choose a single monotone
    mapping for all acoustic channels from the energy and broad-band shape
    only. A small cost and an unwarped contribution discourage moving the
    reference when the two renderings already have the same timing.
    """
    if not 0 <= amount <= 1:
        raise ValueError("Use a target alignment strength in [0, 1]")
    if not amount:
        return y
    actual = y[..., 2:].unflatten(-1, (STEPS, MEAS))
    estimate = prediction[..., 1:].unflatten(-1, (STEPS, MEAS))

    def regions(v):
        bands = v[..., 10:].unflatten(-1, (8, 8)).mean(-1)
        return torch.cat((v[..., 1:3], bands), dim=-1)

    # Piecewise linear interpolation with unchanged endpoints.
    pivot = (STEPS - 1) * 0.5
    t = torch.arange(STEPS, dtype=prediction.dtype, device=prediction.device)
    extent = (1 - (t - pivot).abs() / pivot) * 1.5

    def move(z, where):
        i = where.long().clamp(0, STEPS - 2)
        return torch.lerp(z.index_select(-2, i), z.index_select(-2, i + 1), (where - i).unsqueeze(-1))

    a, b = regions(actual), regions(estimate)

    def cost(v):
        d = (v - b).abs()
        return (d[..., 0] + 0.4 * d[..., 1] + d[..., 2:].mean(-1)).mean(-1)

    left, right = t - extent, t + extent
    distances = torch.stack((cost(a), cost(move(a, left)) + 0.018, cost(move(a, right)) + 0.018), dim=-1)
    choice = distances.argmin(-1)
    positions = torch.stack((t, left, right))[choice]
    # Each phone can choose a different shift. Gather only the selected
    # target so we do not store three full copies of the spectra.
    i = positions.long().clamp(0, STEPS - 2)
    indices = i[..., None].expand_as(actual)
    mapped = torch.lerp(
        actual.gather(-2, indices), actual.gather(-2, indices + 1), (positions - i)[..., None]
    )
    # The original pitch contour has already been smoothed in the labels.
    target = torch.lerp(actual, mapped, amount)
    target[..., 0] = actual[..., 0]
    return torch.cat((y[..., :2], target.flatten(-2)), dim=-1)


def beat_loss(pred, y, x):
    """Teach relative timing, pitch and energy between adjacent vowels.

    Use the same vowel and silence flags as the player. A change from a low
    note to a high one matters even if a speaker's average note is off.
    Pitch in the stored target has the *phone centre* of the broad delivery
    removed. Add that centre back before comparing the size of the changes.
    Pair only within one phrase, ignoring padding and consonant-only words.
    """
    pos = torch.arange(x.shape[1], device=x.device).expand(x.shape[:2])
    pause = x[..., 0] > 0.5
    vowel = (x[..., -9] > 0.5) & (y[..., 0] > 0.9) & ~pause
    last = torch.where(vowel | pause, pos, -1).cummax(1).values
    previous = torch.nn.functional.pad(last[:, :-1], (1, 0), value=-1)
    at = previous.clamp_min(0)
    pair = vowel & (previous >= 0) & vowel.gather(1, at)

    def features(v):
        track = v[..., 1:].reshape(*x.shape[:2], STEPS, MEAS)
        note = track[..., 2:7, 0].mean(-1) + 3 * x[..., -3]
        loud = track[..., 2:7, 1].mean(-1)
        bend = track[..., 6:8, 0].mean(-1) - track[..., 1:3, 0].mean(-1)
        anchors = torch.stack((v[..., 0] * 0.75, note, loud * 1.5), -1)
        gap = anchors - anchors.gather(1, at.unsqueeze(-1).expand_as(anchors))
        return torch.cat((gap, 1.6 * bend.unsqueeze(-1)), -1)

    a, b = features(pred), features(y[..., 1:])
    mask = torch.cat((pair.unsqueeze(-1).expand(-1, -1, 3), vowel.unsqueeze(-1)), -1)
    count = mask.sum(1).clamp_min(1)
    error = torch.sqrt((a - b).square() + 0.09**2) - 0.09

    def rms(v):
        return ((v.square() * mask).sum(1) / count + 0.01).sqrt()

    return ((error * mask).sum(1) / count + 0.55 * (rms(a) - rms(b)).abs()).mean()


class ExponentialAverage:
    """Average the unfused parameters, including speaker and normalization state."""

    def __init__(self, net, table, decay):
        self.decay = decay
        self.net, self.table = deepcopy(net), deepcopy(table)
        self.current, self.mean = [], []
        for source, target in ((net, self.net), (table, self.table)):
            other = target.state_dict()
            for k, v in source.state_dict().items():
                if v.is_floating_point():
                    self.current.append(v)
                    self.mean.append(other[k])

    @torch.no_grad()
    def update(self, step):
        # Bias correction for a cold start. Use the absolute optimizer
        # step so that resuming yields the same update schedule.
        amount = (1.0 - self.decay) / (1.0 - self.decay**step)
        torch._foreach_lerp_(self.mean, self.current, amount)


def motion_loss(pred, y):
    """Match changes in level, articulation and pitch on more than one time scale.

    A pointwise predictor is rewarded for averaging releases that fall at
    slightly different times. Compare the rate of change inside each phone
    (at one and four frames) and the variance over the complete phrase.
    A shifted release still gets credit. Never count padding as silence.
    """
    weight = y[..., :1]
    mass = weight.sum(1).clamp_min(1)

    def describe(states):
        phones = states[..., 1:].reshape(*y.shape[:2], STEPS, MEAS)
        # Differences across broad frequency bands track changing formants,
        # ignoring the exact fine structure of the selected reader.
        bands = phones[..., 10:].unflatten(-1, (8, 8)).mean(-1)
        colour = bands - bands.mean(-1, keepdim=True)
        tracks = torch.cat((phones[..., :3], colour), dim=-1)
        center = tracks.mean(-2)
        average = (center * weight).sum(1) / mass
        spread = (((center - average[:, None]) ** 2 * weight).sum(1) / mass + 0.0025).sqrt()
        short = tracks.diff(dim=-2).abs().mean(-2)
        long = (tracks[..., 4:, :] - tracks[..., :-4, :]).abs().mean(-2)
        return spread, short, long

    a, b, c = describe(pred)
    u, v, w = describe(y[..., 1:])
    delta = (b - v).abs() * 1.4 + (c - w).abs() * 0.65
    return ((delta * weight).sum(1) / mass + (a - u).abs() * 0.7).mean()


@torch.no_grad()
def validate(net, tensors, batch, center, scale):
    net.eval()
    vals = []
    X, Y = tensors
    for x, y in zip(X.split(batch), Y.split(batch)):
        pred = net(x)
        mask = y[..., 0] > 0.9
        p = pred[mask] * scale + center
        ref = y[mask][:, 1:] * scale + center
        a = p[:, 1:].reshape(-1, MEAS)
        b = ref[:, 1:].reshape(-1, MEAS)
        voiced = b[:, 2] > 0.5
        score = [
            objective(pred, y),
            80 * (p[:, 0].exp() - ref[:, 0].exp()).abs().mean(),
            8.686 * (a[:, 10:] - b[:, 10:]).abs().mean(),
            (a[voiced, 0] - b[voiced, 0]).abs().mean(),
            ((a[:, 2] > 0.5) == voiced).float().mean(),
        ]
        vals.append(torch.stack(score))
    net.train()
    return torch.stack(vals).mean(0).tolist()


N = len(PHONES)
S = len(CHARACTERS)
EMBED = 12


def make_readers(files, length, center, scale, device):
    # Store every measured phone once. The first, all-zero row supplies
    # all masked padding. This keeps the two-rate model trainable without
    # allocating a full set of acoustic states for every empty timestep.
    n = []
    total = 0
    for filename in files:
        with np.load(filename) as f:
            lengths = f["n"]
            if max(lengths) > length:
                raise ValueError("Unexpected phrase length")
            n.append(len(lengths))
            total += int(lengths.sum())
    X = torch.zeros(total + 1, N + S + 16, dtype=torch.float16, device=device)
    Y = torch.zeros(total + 1, len(center) + 1, dtype=torch.float16, device=device)
    lookup = np.zeros((sum(n), length), dtype=np.int32)
    speaker = torch.zeros(sum(n), device=device, dtype=torch.long)
    digest = hashlib.sha256()
    offset = 0
    num = phones = 0
    for k, (filename, count) in enumerate(zip(files, n)):
        with np.load(filename) as f:
            x, y, lens = [f[key] for key in ("x", "y", "n")]
            num += int(f["used"])
        for q in (x, y, lens):
            digest.update(q.tobytes())
        y = y.astype("f")
        y[:, 1:] = (y[:, 1:] - center) / scale
        ix = np.arange(count).repeat(lens)
        j = np.arange(len(x)) - (np.cumsum(lens) - lens).repeat(lens)
        lookup[ix + offset, j] = phones + 1 + np.arange(len(x))
        for bank, values in zip((X, Y), (x, y)):
            bank[phones + 1 : phones + 1 + len(x)].copy_(torch.from_numpy(values.astype("f2")))
        speaker[offset : offset + count] = k + S
        offset += count
        phones += len(x)
    print(
        "Pretraining",
        len(files),
        "speakers",
        num,
        "utterances",
        len(speaker),
        "phrases",
        phones,
        "phones",
        flush=True,
    )
    assert phones == total
    return (torch.from_numpy(lookup).to(device), speaker, X, Y), digest.hexdigest()


def bake(net, embeds):
    # Project learned channels back to the four public one-hot speaker features.
    state = net.state_dict()
    key = "encode.0.0.weight"
    w = state[key]
    s = torch.einsum("oik,si->osk", w[:, N : N + EMBED], embeds.weight[:S])
    state[key] = torch.cat([w[:, :N], s, w[:, N + EMBED :]], dim=1)
    if net.skip:
        # Fold each identity into the centre tap of the same-width filter.
        blocks = [("encode", net.encode, 1), ("decode", net.decode, 0)]
        if net.refine:
            blocks.append(("fine", net.fine, 0))
        for prefix, layers, first in blocks:
            for index in range(first, len(layers)):
                layer = layers[index]
                root = f"{prefix}.{index}."
                kernel, norm = layer[0], layer[1]
                sd = (norm.running_var + norm.eps).sqrt()
                gain = norm.weight / sd
                fused = kernel.weight * gain[:, None, None]
                fused[:, :, kernel.kernel_size[0] // 2].diagonal().add_(net.skip)
                state[root + "0.weight"] = fused
                state[root + "1.weight"] = sd
                state[root + "1.bias"] = norm.bias - norm.running_mean * gain
                state[root + "1.running_mean"] = torch.zeros_like(norm.running_mean)
    return state


def data_order(data, batch):
    # A deterministic permutation with a coprime stride avoids drawing a sampler.
    n = len(data[0])
    if n < batch:
        raise ValueError("Insufficient data")
    stride = int(n * 0.618)
    while np.gcd(stride, n) != 1:
        stride += 1
    order = (torch.arange(n, device=data[0].device) * stride) % n
    order = torch.cat([order, order[:batch]])

    def get(i, number=batch):
        pos = (i * number) % n
        ix = order[pos : pos + number]
        if len(data) == 4:
            lookup, speaker, x, y = data
            rows = lookup[ix]
            return x[rows].float(), y[rows].float(), speaker[ix]
        return tuple(v[ix].float() if j < 2 else v[ix] for j, v in enumerate(data))

    return get


def train(a):
    start = time.monotonic()
    out = a.out
    out.mkdir(exist_ok=True, parents=True)
    if (out / "state.pt").exists() and not a.resume:
        raise ValueError("Use a new directory or --resume.")
    d = torch.device(a.device)
    torch.manual_seed(0)
    torch.backends.cudnn.allow_tf32 = True
    torch.set_float32_matmul_precision("high")
    data, center, scale, arctic = packed(a.data, CHARACTERS)
    C, SD = (torch.from_numpy(v).to(d) for v in (center, scale))
    public, dev = [tuple(torch.from_numpy(x).to(d) for x in data[key]) for key in ("train", "dev")]
    del data
    X, Y = public
    width = a.width
    length = X.shape[1]
    xdim = X.shape[2]
    names = sorted(a.readers.glob("*.npz"))
    if a.select:
        chosen = set(a.select.read_text().split())
        names = [p for p in names if p.stem in chosen]
        if len(names) != len(chosen):
            raise ValueError("Missing pretraining readers")
    if not 0 < a.primary < a.batch:
        raise ValueError("Reserve places for both data sources in each batch.")
    if not names:
        raise ValueError("No readers")
    secondary, digest = make_readers(names, length, center, scale, d)
    primary = (X, Y, X[:, 0, N : N + S].argmax(-1))
    config = {
        "network": "anchors",
        "speakers": CHARACTERS,
        "width": width,
        "features": xdim,
        "kernels": a.kernels,
        "data": arctic,
        "seed": 0,
        "torch": str(torch.__version__),
        "steps": a.steps,
        "tune": a.tune,
        "lr": a.lr,
        "lr_tune": a.lr_tune,
        "batch": a.batch,
        "primary": a.primary,
        "libri": digest,
        "readers": len(names),
        "embeddings": EMBED,
    }
    if not 0 <= a.elastic <= 1 or a.elastic and a.guided:
        raise ValueError("Use --elastic in [0, 1] on a filter without teacher controls")
    if not 0 <= a.ema < 1 or not 0 <= a.beat <= 2:
        raise ValueError("Choose an EMA decay in [0,1) and a beat weight in [0,2]")
    if a.beat:
        config["beat"] = a.beat
    if a.ema:
        config["ema"] = a.ema
    if a.elastic:
        config["elastic"] = a.elastic
    if a.skip:
        config["skip"] = a.skip
    if a.refine:
        config["refine"] = a.refine
    if a.motion:
        config["motion"] = a.motion
    if a.guided:
        config["guided"] = True
    if a.shortcut:
        config["shortcut"] = a.shortcut
    if a.anchor_dilations is not None:
        config["anchorDilations"] = a.anchor_dilations
    if a.fine_dilations is not None:
        config["fineDilations"] = a.fine_dilations
    print("Training", config, flush=True)
    net = Articulate(
        xdim + EMBED - S,
        width,
        a.kernels,
        a.skip,
        a.refine,
        a.guided,
        a.shortcut,
        a.anchor_dilations,
        a.fine_dilations,
    ).to(d)
    table = nn.Embedding(S + len(names), EMBED).to(d)
    fitted = Articulate.from_config(config).to(d)
    average = ExponentialAverage(net, table, a.ema) if a.ema else None
    params = list(net.parameters()) + list(table.parameters())
    first, other = (data_order(bank, a.batch) for bank in (primary, secondary))
    offset = 0
    best = float("inf")
    resume = None
    if a.resume:
        resume = torch.load(out / "state.pt", map_location="cpu", weights_only=True)
        if resume["config"] != config:
            raise ValueError("Checkpoint uses different data/settings")
        net.load_state_dict(resume["net"])
        table.load_state_dict(resume["table"])
        if average:
            average.net.load_state_dict(resume["mean_net"])
            average.table.load_state_dict(resume["mean_table"])
        offset = resume["step"]
        best = resume["best"]
    for phase, steps, lr in [(0, a.steps, a.lr), (a.steps, a.tune, a.lr_tune)]:
        if phase + steps <= offset:
            continue
        opt = torch.optim.AdamW(params, lr=lr, weight_decay=0.08, fused=d.type == "cuda")
        schedule = torch.optim.lr_scheduler.OneCycleLR(
            opt, lr, steps, pct_start=0.06, div_factor=6, final_div_factor=18
        )
        if offset > phase and resume is not None:
            opt.load_state_dict(resume["opt"])
            schedule.load_state_dict(resume["schedule"])
        for step in range(max(phase, offset), phase + steps):
            if phase:
                x, y, ids = first(step - phase)
            else:
                x, y, ids = (
                    torch.cat(pair, 0)
                    for pair in zip(first(step, a.primary), other(step, a.batch - a.primary))
                )
            mask = x[:, :, :N].sum(-1, keepdim=True) > 0.5
            vh = torch.cat([x[:, :, :N], table(ids)[:, None, :] * mask, x[:, :, N + S :]], -1)
            if a.guided:
                controls = net.guides(y)
                # Include both autonomous and teacher-conditioned examples in
                # every batch. Gradually give the model more autonomous phrases.
                lane = (torch.arange(len(y), device=d) + step) % 8
                stage = min(1.0, step / a.steps)
                teacher = torch.where(lane < 2 + int(stage * 2), 0.0, 0.93 - stage * 0.18)[:, None, None]
                prediction, anchors = net(vh, controls, teacher)
                per = (anchors[..., 1:] - controls[..., 1:]).abs().mean(-1)
                guide = (per * y[..., 0]).sum() / y[..., 0].sum().clamp_min(1)
                loss = objective(prediction, y) + 0.25 * guide
            else:
                prediction = net(vh)
                if a.elastic and step >= a.steps * 0.12:
                    y = match_transients(prediction, y, a.elastic * min(1.0, (step / a.steps - 0.12) * 5))
                loss = objective(prediction, y)
            if a.beat:
                loss = loss + a.beat * min(1.0, step / max(1.0, a.steps * 0.12)) * beat_loss(prediction, y, x)
            if a.motion:
                # Learn the stable mean first. Delay the dynamics loss through warmup.
                loss = loss + a.motion * min(1.0, step / max(1.0, a.steps * 0.18)) * motion_loss(
                    prediction, y
                )
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(params, 1.0)
            opt.step()
            schedule.step()
            k = step + 1
            if average:
                average.update(k)
            if k in (1, a.steps, a.steps + a.tune, a.stop) or k % a.every == 0:
                with torch.no_grad():
                    fitted.load_state_dict(bake(average.net, average.table) if average else bake(net, table))
                    val = validate(fitted, dev, a.batch, C, SD)
                print(
                    f"{k:6} {time.monotonic() - start:6.1f}s train {float(loss.detach()):.5f} dev {val[0]:.5f} duration {val[1]:.2f}ms spectrum {val[2]:.3f}dB pitch {val[3]:.3f}ST voiced {val[4]:.3f}",
                    flush=True,
                )
                payload = {
                    "config": config,
                    "step": k,
                    "dev": val,
                    "model": fitted.state_dict(),
                    "center": C,
                    "scale": SD,
                }
                if val[0] < best:
                    best = val[0]
                    torch.save(payload, out / "best.tmp")
                    os.replace(out / "best.tmp", out / "best.pt")
                if k % 1000 == 0 or k in (a.stop, a.steps, a.steps + a.tune):
                    torch.save(payload, out / f"snapshot-{k:05d}.pt")
                    torch.save(
                        {
                            "config": config,
                            "step": k,
                            "best": best,
                            "net": net.state_dict(),
                            "table": table.state_dict(),
                            **(
                                {
                                    "mean_net": average.net.state_dict(),
                                    "mean_table": average.table.state_dict(),
                                }
                                if average
                                else {}
                            ),
                            "opt": opt.state_dict(),
                            "schedule": schedule.state_dict(),
                        },
                        out / "state.tmp",
                    )
                    os.replace(out / "state.tmp", out / "state.pt")
                if k == a.stop:
                    return
        del opt, schedule
    print("best", best, flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    for key in ("data", "readers", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--width", type=int, default=160)
    p.add_argument(
        "--elastic",
        type=float,
        default=0.0,
        help="Allow bounded alignment of within-phone spectral transients",
    )
    p.add_argument(
        "--shortcut",
        type=int,
        default=0,
        help="Channels to route from the first phone context layer directly to the anchors",
    )
    p.add_argument(
        "--guided", action="store_true", help="Control spectral prediction with pitch, energy and duration"
    )
    p.add_argument("--refine", type=int, default=0, help="Full rate residual channels per acoustic state")
    p.add_argument("--anchor-dilations", type=int, nargs="+", help="Dilations at three states per phone")
    p.add_argument("--fine-dilations", type=int, nargs="+", help="Dilations at nine states per phone")
    p.add_argument(
        "--beat",
        type=float,
        default=0.0,
        help="Weight on adjacent vowel contrast and within-vowel pitch movement",
    )
    p.add_argument(
        "--ema", type=float, default=0.0, help="Exponential weight decay on the evaluation copy only"
    )
    p.add_argument("--motion", type=float, default=0.0, help="Weight of multi-scale change and variance loss")
    p.add_argument("--skip", type=float, default=0.0)
    p.add_argument("--kernels", type=int, nargs="+", default=[3, 3, 3, 5, 1])
    p.add_argument("--steps", type=int, default=12000)
    p.add_argument("--tune", type=int, default=4000)
    p.add_argument("--primary", type=int, default=10)
    p.add_argument("--batch", type=int, default=40)
    p.add_argument("--every", type=int, default=500)
    p.add_argument("--lr", type=float, default=0.0030)
    p.add_argument("--lr-tune", type=float, default=0.0016)
    p.add_argument(
        "--select", type=Path, help="List of reader IDs, one per line. Defaults to all available readers."
    )
    p.add_argument("--stop", type=int)
    p.add_argument("--resume", action="store_true")
    a = p.parse_args()
    train(a)
