"""Learn small, time-dependent EQ corrections from paired game and real speech.

band_pairs.mjs renders the training utterances using the actual player. The
supervised filter sees only that audio and its pulse-derived timbre. Compare
log energy, local dynamics and spectral balance without trying to predict the
reference waveform's phase. A unit gain gives the input exactly.
"""

import argparse
import hashlib
import json
import math
import time
from base64 import b64decode
from copy import deepcopy
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

N = 128
HOP = 40
PAD = (N - HOP) // 2
CENTERS = (2, 5, 9, 15, 24, 35, 52)  # bins, 125 Hz each
FINE = (1, 2, 4, 6, 8, 11, 14, 17, 21, 26, 32, 39, 48, 57)
BANDS = len(CENTERS)
INPUTS = BANDS * 3 + 7
EPS = 1.0e-6
LIMIT = 0.86
ROW = INPUTS + BANDS * 5


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


class Analysis(nn.Module):
    """Square-root Hann windows with normalized overlap-add, shared with JS."""

    def __init__(self, centers=CENTERS):
        super().__init__()
        k = np.arange(N // 2 + 1)
        self.bands = len(centers)
        weights = np.stack([np.interp(k, centers, v) for v in np.eye(self.bands)], 1)
        taper = np.minimum(k / 2, (N // 2 - k) / 3).clip(0, 1)
        self.register_buffer("taper", torch.tensor(taper, dtype=torch.float))
        factors = np.full(len(k), 2.0)
        factors[[0, -1]] = 1.0
        self.register_buffer(
            "window", torch.as_tensor(np.sin(math.pi * (np.arange(N) + 0.5) / N), dtype=torch.float)
        )
        self.register_buffer("weights", torch.as_tensor(weights, dtype=torch.float))
        self.register_buffer("cross", torch.as_tensor(weights[:, 1:] * weights[:, :-1], dtype=torch.float))
        self.register_buffer("scale", torch.as_tensor(factors * (2.0 / (N * N)), dtype=torch.float))

    def measure(self, wave, length, mean_power=None):
        if wave.shape[1] % HOP:
            raise ValueError("Expected an integer number of analysis hops")
        windows = F.pad(wave, (PAD, PAD)).unfold(1, N, HOP)
        spectrum = torch.fft.rfft(windows * self.window)
        power = wave.square().sum(1) / length.clamp_min(1) if mean_power is None else mean_power
        p = spectrum.abs().square() * self.scale / (power[:, None, None] + 1.0e-12)
        bands = p @ self.weights
        levels = 0.5 * (bands + EPS).log()
        whole = 0.5 * (bands.sum(2, keepdim=True) + EPS).log()
        return spectrum, p, bands, levels, whole

    def features(self, levels, whole, timbre, sizes):
        x = torch.cat((levels, whole), dim=2)
        row = torch.arange(x.shape[0], device=x.device)[:, None]
        t = torch.arange(x.shape[1], device=x.device)[None]

        def delay(k):
            return x[row, torch.minimum((t + k).clamp_min(0), sizes[:, None] - 1)]

        before, after = delay(-4), delay(4)
        local = x - 0.5 * (before + after)
        profile = 3 * (timbre[:, None, :].expand(-1, x.shape[1], -1) - 0.25)
        return torch.cat(
            (
                0.5 * (levels + 2.8),
                0.6 * (levels - whole + 1.5),
                local[:, :, : self.bands],
                0.6 * whole,
                local[:, :, self.bands :],
                0.5 * (after - before)[:, :, self.bands :],
                profile,
            ),
            dim=-1,
        ).clamp(-4.0, 4.0)

    def forward(self, wave, profile, model, strength=1.0, mean_power=None, diagnostics=False):
        length = torch.full((len(wave),), wave.shape[1], device=wave.device)
        spectrum, _, _, levels, total = self.measure(wave, length, mean_power)
        features = self.features(levels, total, profile, length // HOP)
        gains = model(features) * strength
        gain = gains[:, :, : self.bands] @ self.weights.T
        if model.rotation:
            phase = (gains[:, :, self.bands :] @ self.weights.T) * self.taper
            response = torch.polar(gain.exp(), phase) - 1.0
        else:
            response = torch.expm1(gain)
        changed = spectrum * response
        frames = torch.fft.irfft(changed, n=N) * self.window

        def assemble(x):
            full = F.fold(x.transpose(1, 2), (1, wave.shape[1] + 2 * PAD), (1, N), stride=(1, HOP))
            return full[:, 0, 0, PAD:-PAD]

        audio = wave + assemble(frames) / assemble(self.window.square().expand_as(frames))
        return (audio, gains) if diagnostics else audio


class Equalizer(nn.Module):
    def __init__(self, width=32, dilations=(1, 2, 4, 2), bands=BANDS, rotation=0.0):
        super().__init__()
        self.rotation = rotation
        self.bands = bands
        self.blocks = nn.ModuleList([nn.Conv1d(bands * 3 + 7, width, 1)])
        self.blocks.extend(nn.Conv1d(width, width, 3, dilation=d, padding=d) for d in dilations)
        self.out = nn.Conv1d(width, bands * (2 if rotation else 1), 1)
        nn.init.zeros_(self.out.weight)
        nn.init.zeros_(self.out.bias)

    def forward(self, features):
        x = features.transpose(1, 2)
        for conv in self.blocks:
            x = F.leaky_relu(conv(x), 0.1)
        delta = LIMIT * torch.tanh(self.out(x).transpose(1, 2) / LIMIT)
        if self.rotation:
            gain, phase = delta.chunk(2, dim=2)
            return torch.cat((gain, phase * self.rotation), dim=2)
        return delta


def correction(score, levels, left, right, strength, weight):
    """Approximate the energy response of overlapping bands during training.

    The first derivative at unit gain includes energy from the two neighboring
    gains. Use the original spectrum to compute all three sensitivities.
    """
    smoothed = F.conv1d(score.transpose(1, 2), weight, padding=1, groups=BANDS).transpose(1, 2)
    slope = smoothed.diff(dim=2)
    return levels + smoothed * strength - F.pad(slope, (1, 0)) * left + F.pad(slope, (0, 1)) * right


@torch.no_grad()
def prepare(a):
    index = json.loads((a.aligned / "index.json").read_bytes())
    info = json.loads((a.paired / "index.json").read_bytes())
    if info["alignment"] != sha(a.aligned / "index.json") or index["width"] != 314:
        raise ValueError("Use the alignment that produced the player audio")
    device = torch.device(a.device)
    bands = Analysis().to(device)
    a.data.mkdir(exist_ok=False, parents=True)
    profile = torch.tensor(info["profile"], device=device)
    data = {
        "source": sha(a.paired / "index.json"),
        "voice": info["voice"],
        "width": ROW,
        "centers": CENTERS,
        "hop": HOP,
        "sampleRate": 16000,
    }
    for key in ("dev", "train"):
        rows = info[key]
        if not rows or rows != index[key][: len(rows)]:
            raise ValueError("Mismatch in paired data")
        file = a.paired / (key + ".bin")
        if sha(file) != info[key + "SHA"]:
            raise ValueError("Incomplete paired utterances")
        speech = np.memmap(file, dtype="<f4", mode="r").reshape(-1, HOP * 2)
        real = np.memmap(a.aligned / (key + ".bin"), dtype="<f2", mode="r").reshape(-1, index["width"])
        sizes = np.array([r[1] for r in rows])
        offsets = np.cumsum(sizes) - sizes
        if sizes.sum() != len(speech):
            raise ValueError("Unexpected number of audio samples")
        with (a.data / (key + ".bin")).open("xb") as stream:
            for start in range(0, len(rows), 32):
                size = sizes[start : start + 32]
                ids = np.arange(size.max())[None, :]
                idx = np.minimum(ids, size[:, None] - 1) + offsets[start : start + len(size), None]
                pair = np.stack((speech[idx], real[idx, -80:]), axis=1)
                pair *= (ids < size[:, None])[:, None, :, None]
                wave = torch.from_numpy(pair).to(device).flatten(2)
                n = torch.as_tensor(size * 2, device=device)
                _, p, energy, levels, total = bands.measure(wave[:, 0], n * HOP)
                _, _, _, truth, _ = bands.measure(wave[:, 1], n * HOP)
                j = torch.tensor([r[0] for r in rows[start : start + len(size)]], device=device)
                feat = bands.features(levels, total, profile[j], n)
                common = p @ bands.cross
                left = F.pad(common, (1, 0)) / (energy + EPS)
                right = F.pad(common, (0, 1)) / (energy + EPS)
                packed = torch.cat([feat, levels, truth, left, right, energy / (energy + EPS)], dim=-1)
                valid = torch.arange(packed.size(1), device=device)[None, :] < n[:, None]
                value = packed[valid].cpu().numpy()
                if value.shape[1] != ROW or not np.isfinite(value).all():
                    raise ValueError("Bad prepared features")
                value.astype("<f2").tofile(stream)
        data[key] = (sizes * 2).tolist()
        print(key, len(rows), sum(data[key]), flush=True)
    (a.data / "index.json").write_text(json.dumps(data, separators=(",", ":")) + "\n")


def batches(path, meta, key, n, batch, device):
    x = np.memmap(path / (key + ".bin"), mode="c", dtype="<f2").reshape(-1, ROW)
    sizes = np.array(meta[key])
    if len(x) != sizes.sum():
        raise ValueError("Unexpected analysis length")
    starts = np.cumsum(sizes) - sizes
    allowed = np.concatenate(
        [
            np.arange(start, start + size - n + 1)
            for start, size in zip(starts, sizes, strict=True)
            if size >= n
        ]
    )
    if not len(allowed):
        raise ValueError("No usable audio")
    stride = max(1, round(0.61803398875 * len(allowed)))
    while math.gcd(stride, len(allowed)) != 1:
        stride += 1
    table = torch.from_numpy(x).to(device=device, dtype=torch.float32)
    valid = torch.as_tensor(allowed, device=device)
    row = torch.arange(batch, device=device)
    axis = torch.arange(n, device=device)

    def take(k):
        base = valid[((k * batch + row) * stride) % len(valid)]
        return table[base[:, None] + axis]

    return take


def movement_loss(predicted, reference):
    """Compare the strength of short envelope changes, independent of phase.

    Taking a ratio of two pooled energies gives the same weight to quiet
    bands as loud ones. Use local and batch means so an overly smooth
    prediction cannot match the batch by adding a single hard transient.
    """
    x = torch.cat((predicted, reference))
    envelope = (0.5 * x).exp()
    scales = [envelope]
    for width in (3, 7, 15, 31):
        scales.append(
            F.avg_pool1d(envelope.transpose(1, 2), width, 1, width // 2, count_include_pad=False).transpose(
                1, 2
            )
        )
    # The low rates are already supervised by the paired spectrum.
    bands = torch.stack(scales, dim=1).diff(dim=1)
    energy = bands.square().mean(2)
    rho = 0.5 * torch.log(energy + 1.0e-6)
    a, b = rho.chunk(2)
    simple = (a - b).abs().mean()
    bias = (a - b).mean(0).abs().mean()
    return 0.65 * bias + 0.35 * simple


def terms(net, data, border, kernel, texture=False):
    feat, levels, target, left, right, strength = data.split(
        (INPUTS, BANDS, BANDS, BANDS, BANDS, BANDS), dim=-1
    )
    gains = net(feat)
    pred = correction(gains, levels, left, right, strength, kernel)
    keep = slice(border, -border)
    focus = strength[:, keep]
    original = levels[:, keep]
    target = target[:, keep]
    adjusted = pred[:, keep]
    score = gains[:, keep]
    # Soft weight on audible detail. Do not learn to replace silent frames.
    trust = (original.amax(2, keepdim=True) + 5.0).clamp(0, 1)
    mass = (0.14 + 0.86 * trust) * (0.25 + 0.75 * focus)
    error = adjusted - target

    def avg(x):
        return F.avg_pool1d(x.transpose(1, 2), 7, 3).transpose(1, 2)

    smooth = (avg(error).abs() * avg(mass)).mean()
    single = (error.abs() * mass).mean()
    shape = ((error - error.mean(-1, keepdim=True)).abs() * mass).mean()
    penalty = score.square().mean() + 0.65 * score.diff(dim=1).square().mean()
    # Compare the strength of fast and slow changes even when the position
    # of a pulse differs from the recording. No random samples or new noise.
    pulse = []
    for lag in (1, 3, 9, 20):

        def movement(y, lag=lag):
            a = 0.5 * (mass[:, lag:] + mass[:, :-lag])
            return ((y[:, lag:] - y[:, :-lag]).abs() * a).mean(1)

        pulse.append((movement(adjusted) - movement(target)).abs().mean())
    temporal = torch.stack(pulse).mean()
    # Match relative band levels across time, apart from temporal alignment.
    ordered = torch.cat((adjusted, target), dim=0).sort(1).values
    a, b = ordered.chunk(2)
    distribution = (a - b).abs().mean()
    result = [single, smooth, shape, penalty, temporal, distribution]
    if texture:
        result.append(movement_loss(adjusted, target))
    return torch.stack(result)


@torch.no_grad()
def decode(meta):
    """Independent dequantization for verifying the game port."""
    net = Equalizer(meta["width"], meta["dilations"], len(meta["centers"]), meta.get("rotation", 0.0)).eval()
    for layer, (k, d, scale, bias, payload) in zip([*net.blocks, net.out], meta["layers"], strict=True):
        if (k, d) != (layer.kernel_size[0], layer.dilation[0]):
            raise ValueError("Incompatible band layer")
        w = np.frombuffer(b64decode(payload, validate=True), dtype="i1").reshape(len(scale), k, -1)
        layer.weight.copy_(torch.as_tensor(w * np.asarray(scale)[:, None, None]).transpose(1, 2))
        layer.bias.copy_(torch.tensor(bias))
    return net


def train(a):
    from export_voice import linear

    torch.set_num_threads(1)
    torch.manual_seed(0)
    torch.backends.cudnn.allow_tf32 = True
    if min(a.width, a.steps, a.batch, a.every, a.lr, *a.dilations) <= 0:
        raise ValueError("Use positive training settings")
    meta = json.loads((a.data / "index.json").read_bytes())
    if meta["width"] != ROW or meta["hop"] != HOP or meta["centers"] != list(CENTERS):
        raise ValueError("Bad band data")
    a.out.mkdir(exist_ok=False, parents=True)
    device = torch.device(a.device)
    n = 176
    border = sum(a.dilations) + 2
    if n - 2 * border <= 20:
        raise ValueError("Receptive field too large for training windows")
    train_audio, dev = [batches(a.data, meta, k, n, a.batch, device) for k in ("train", "dev")]
    net = Equalizer(a.width, a.dilations).to(device)
    opt = torch.optim.AdamW(net.parameters(), lr=a.lr, weight_decay=0.025, fused=device.type == "cuda")
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(opt, a.steps, a.lr * 0.05)
    kernel = torch.tensor([0.18, 0.64, 0.18], device=device).reshape(1, 1, 3).repeat(BANDS, 1, 1)
    texture = a.texture != 0.0
    weights = torch.tensor(
        [0.65, 0.35, a.colour, a.penalty, a.motion, a.distribution] + ([a.texture] if texture else []),
        device=device,
    )
    if not torch.isfinite(weights).all() or (weights < 0).any():
        raise ValueError("Bad loss weights")

    def stats(model):
        with torch.no_grad():
            result = torch.stack([terms(model, dev(i), border, kernel, texture) for i in range(20)]).mean(0)
        if not result.isfinite().all():
            raise ArithmeticError("Nonfinite validation")
        return result.tolist()

    initial = stats(net)
    print(0, initial, flush=True)
    start = time.monotonic()
    for k in range(1, a.steps + 1):
        opt.zero_grad(set_to_none=True)
        loss = (terms(net, train_audio(k - 1), border, kernel, texture) * weights).sum()
        loss.backward()
        nn.utils.clip_grad_norm_(net.parameters(), 1.0)
        opt.step()
        schedule.step()
        if not k % a.every or k == a.steps:
            cpu = deepcopy(net).to("cpu").eval()
            model = {
                "width": a.width,
                "dilations": a.dilations,
                "centers": CENTERS,
                "limit": LIMIT,
                "layers": [linear(m) for m in [*cpu.blocks, cpu.out]],
            }
            scores = stats(decode(model).to(device))
            print(k, round(time.monotonic() - start, 2), [round(v, 6) for v in scores], flush=True)
            fit = {
                "step": k,
                "steps": a.steps,
                "batch": a.batch,
                "lr": a.lr,
                "loss": weights.tolist(),
                "version": str(torch.__version__),
                "seed": 0,
                "source": sha(a.data / "index.json"),
                "voice": meta["voice"],
                "start": initial,
                "dev": scores,
            }
            with (a.out / f"step-{k}.json").open("x") as f:
                json.dump({"model": model, "fit": fit}, f, separators=(",", ":"), allow_nan=False)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--data", type=Path, required=True)
    p.add_argument("--paired", type=Path, help="Render bank from band_pairs.mjs")
    p.add_argument("--aligned", type=Path, help="Original input of band_pairs.mjs")
    p.add_argument("--out", type=Path, help="Train and save quantized candidate filters")
    p.add_argument("--device", default="cuda")
    p.add_argument("--batch", type=int, default=40)
    p.add_argument("--steps", type=int, default=12000)
    p.add_argument("--every", type=int, default=2000)
    p.add_argument("--lr", type=float, default=0.0025)
    p.add_argument("--width", type=int, default=32)
    p.add_argument("--dilations", type=int, nargs="+", default=[1, 2, 4, 2])
    p.add_argument("--colour", type=float, default=0.40)
    p.add_argument("--penalty", type=float, default=0.48)
    p.add_argument("--motion", type=float, default=0.72)
    p.add_argument("--distribution", type=float, default=0.20)
    p.add_argument(
        "--texture", type=float, default=0.0, help="Match local envelope fluctuations at four time scales"
    )
    a = p.parse_args()
    if bool(a.paired) != bool(a.aligned) or not a.paired and not a.out:
        p.error("Choose both --paired and --aligned to prepare data or --out to train")
    if a.paired:
        prepare(a)
    if a.out:
        train(a)
