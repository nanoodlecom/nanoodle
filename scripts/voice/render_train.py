"""Learn two small spectral corrections through the game's source-filter synthesizer.

The two inputs to the synthesizer are deterministic traversals of served
ParticleGAN rows. The new module is a supervised regression, with no latent
code. We train it through log-magnitude and auditory-band measurements of
the synthesized wave, without a reference phase or speaker classifier.
"""

import argparse
import hashlib
import json
import math
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

N = 512
HOP = 80
HZ = 16000
MEAS = 74
WIDTH = MEAS + HOP * 3
BINS = N // 2 + 1
FREQ = np.linspace(0, HZ / 2, BINS)
GRID = 950 * np.expm1(np.linspace(0, np.log1p(8000 / 950), 64))


def smooth_matrix(n, sigma):
    index = np.arange(n)
    # Match Math.round for a positive half-integer. For example 2.625
    # needs eleven taps per side. Python's round would give ten.
    r = math.floor(4 * sigma + 0.5)
    shift = np.arange(-r, r + 1)
    w = np.exp(-0.5 * (shift / sigma) ** 2)
    return (
        np.pad(np.eye(n), ((r, r), (0, 0)), mode="symmetric")[index[:, None] + r + shift]
        * (w / w.sum())[None, :, None]
    ).sum(1)


def interp_matrix(grid):
    return np.stack([np.interp(FREQ, grid, basis) for basis in np.eye(len(grid))])


class Correction(nn.Module):
    """Predict changes to the harmonic and breath spectra every 5 ms."""

    @classmethod
    def from_config(cls, c):
        return cls(c["width"], c["outputs"], c.get("detail", False), c.get("phase", 0), c.get("focus", False))

    def __init__(self, width=32, outputs=64, detail=False, phase=0, focus=False):
        super().__init__()

        def layer(a, b, k, d=1):
            return nn.Sequential(
                nn.Conv1d(a, b, k, padding=(k // 2) * d, dilation=d, bias=False), nn.BatchNorm1d(b), nn.ReLU()
            )

        self.detail = detail
        self.focus = focus
        self.limit = 2.55 if focus else 1.6
        self.layers = nn.ModuleList(
            [
                layer(MEAS + 68 if detail else MEAS, width, 1),
                layer(width, width, 3),
                layer(width, width, 3, 2),
            ]
        )
        if detail:
            self.layers.extend([layer(width, width, 3, 3), layer(width, width, 1)])
            self.register_buffer("smooth", torch.from_numpy(smooth_matrix(64, 3.65).T.astype("f")))
        if focus:
            if not detail:
                raise ValueError("Focus needs spectral contrast and timbre")
            self.layers = nn.ModuleList([layer(MEAS + 68, width, 1)])
            self.layers.extend(layer(width, width, 3, d) for d in (1, 2, 4, 6, 2, 1))
        self.last = nn.Conv1d(width, outputs * 2 + phase, 1)
        nn.init.zeros_(self.last.weight)
        nn.init.zeros_(self.last.bias)
        self.register_buffer("center", torch.tensor([0.0, -3.0, 0.6] + [0.6] * 7 + [-5.0] * 64))
        self.register_buffer("scale", torch.tensor([1.0, 0.65, 2.0] + [2.0] * 7 + [0.48] * 64))

    def forward(self, frames, timbre=None):
        # The first channel is the pitch at which each frame is actually played.
        pitch = (frames[..., :1] / 150.0).log2()
        x = torch.cat([pitch, frames[..., 1:]], -1)
        x = (x - self.center) * self.scale
        if self.detail:
            # Separate the narrow peaks from the broad spectral envelope.
            # Timbre is the continuous readout of the learned pulse bank.
            contrast = frames[..., 10:] - frames[..., 10:] @ self.smooth
            profile = timbre[:, None].expand(-1, x.shape[1], -1)
            x = torch.cat((x, 2.5 * contrast, 3.0 * (profile - 0.25)), -1)
        x = x.transpose(1, 2)
        for i, layer in enumerate(self.layers):
            if self.focus:
                # Residual paths can be folded into the center convolution tap.
                x = F.leaky_relu(layer[1](layer[0](x)) + (0.72 * x if i else 0.0), 0.12)
            else:
                x = layer(x)
        delta = self.last(x).transpose(1, 2)
        return self.limit * torch.tanh(delta / self.limit)


class Synth(nn.Module):
    """Differentiable counterpart of src/voice/wave.mjs through overlap-add."""

    def __init__(self, count, colour, outputs, phase=0, performance=None, tuning=None):
        super().__init__()

        def save(key, m):
            self.register_buffer(key, torch.as_tensor(m, dtype=torch.float32))

        self.count = count
        controls = performance or {}
        # Match the game in a mixed batch. Overrides for one character mask
        # shared settings. Index every row by the original identity, including
        # repeated or shuffled speakers within the same training batch.
        if tuning is None:
            tuning = [{} for _ in colour]
        if len(tuning) != len(colour):
            raise ValueError("Each speaker needs a set of filter controls")

        def values(name, fallback=0.0):
            return np.asarray([row.get(name, controls.get(name, fallback)) for row in tuning])

        table = np.stack(
            [
                values("contrast", 1.8),
                values("energy", 0.9),
                values("definition"),
                values("transition"),
                values("onset", 2.8),
                values("airiness", 1.17),
                np.log(values("hiss", 1.0)),
                values("balance"),
            ],
            axis=1,
        )
        save("table", table)
        self.definition = bool(values("definition").any())
        self.transition = bool(values("transition").any())
        self.offset = bool(table[:, 6].any())
        save("smooth", smooth_matrix(64, 3.65).T)
        save("vuv", smooth_matrix(count, 0.85).T)
        save("ap", interp_matrix([250, 1000, 2000, 3000, 4000, 6000, 7500]))
        save("grid", interp_matrix(GRID))
        save("out_grid", interp_matrix(950 * np.expm1(np.linspace(0, np.log1p(8000 / 950), outputs))))
        self.outputs = outputs
        self.phase = phase
        if phase:
            # A short common delay leaves room on either side of the main pulse
            # for the learned all-pass response. Remove it after summing frames.
            self.delay = 48
            band = 950 * np.expm1(np.linspace(0, np.log1p(8000 / 950), phase))
            taper = np.minimum(1.0, FREQ / 180.0) * np.minimum(1.0, (8000.0 - FREQ) / 480.0)
            save("phase_grid", interp_matrix(band) * taper)
        save(
            "slope",
            values("brightness", 1.0)[:, None] * np.log2(1 + FREQ / 450) / 8.686
            + values("depth")[:, None] * np.exp(-(((FREQ - 390) / 270) ** 2))
            + values("presence")[:, None] / 8.686 * np.exp(-(((FREQ - 1900) / 1100) ** 2)),
        )
        self.voiced_treble = bool(values("voicedTreble").any())
        if self.voiced_treble:
            save("treble", values("voicedTreble")[:, None] / 8.686 * ((FREQ - 480) / 3800).clip(0, 1))
        self.breath_tilt = bool(values("breathTilt").any())
        if self.breath_tilt:
            shape = 0.52 * np.exp(-(((FREQ - 2170) / 1050) ** 2)) - np.exp(-((FREQ / 710) ** 2))
            save("breath_shape", np.exp(2 * values("breathTilt")[:, None] / 8.686 * shape))
        self.balance = bool(values("balance").any())
        if self.balance:
            shelf = ((FREQ - 900) / 2400).clip(0, 1)
            save("balance_shape", np.where(np.arange(BINS) >= 3, 0.61 - shelf, 0.0))
        self.sibilance = bool(values("sibilance").any())
        if self.sibilance:
            save("fricative", values("sibilance")[:, None] / 8.686 * ((FREQ - 1500) / 2400).clip(0, 1))
        save("lifter", np.r_[1.0, np.full(BINS - 2, 2.0), 1.0, np.zeros(N // 2 - 1)])
        save("window", 1 - np.abs(np.arange(2 * HOP) - HOP) / HOP)
        save("colour", colour)

    def magnitudes(self, x, speaker, fluctuations=None):
        contrast, energy, definition, transition, onset, airiness, offset, balance = self.table[
            speaker, None, None, :
        ].unbind(-1)
        voice = (x[..., 2] @ self.vuv).clamp(0, 1)
        bands = x[..., 10:]
        boosted = bands + contrast * (bands - bands @ self.smooth)
        if self.definition:
            edge = F.pad(bands.transpose(1, 2), (2, 2), mode="replicate").transpose(1, 2)
            change = bands - 0.5 * (edge[:, :-4] + edge[:, 4:])
            boosted = boosted + definition * change.clamp(-0.5, 0.5)
        if self.transition:
            level = x[..., 1:2]
            shape = bands - level
            neighbors = F.pad(shape.transpose(1, 2), (3, 3), mode="replicate").transpose(1, 2)
            change = shape - 0.5 * (neighbors[:, :-6] + neighbors[:, 6:])
            boosted = boosted + transition * ((level + 6) / 2).clamp(0, 1) * change.clamp(-0.65, 0.65)
        logamp = boosted @ self.grid
        power = torch.exp(2 * logamp).mean(-1).log().clamp(-20, 7)
        gain = (energy[..., 0] * (x[..., 1] - 0.5 * power)).clamp(-3, 2) - 1.2 * voice / 8.686
        logamp = logamp + gain[..., None] + self.slope[speaker, None]
        if self.voiced_treble:
            logamp = logamp + voice[..., None] * self.treble[speaker, None]
        if self.sibilance:
            logamp = logamp + (1.0 - voice[..., None]) * self.fricative[speaker, None]
        if self.balance:
            lo = torch.exp(2 * logamp[..., 3:32]).mean(-1)
            hi = torch.exp(2 * logamp[..., 100:232]).mean(-1)
            colour = 0.5 * torch.log((hi + 1.0e-8) / (lo + 1.0e-8))
            amount = (
                balance[..., 0] * (1.0 - voice / 0.65).clamp_min(0) * (0.55 * (colour - 0.35)).clamp(0, 1.2)
            )
            logamp = logamp + amount[..., None] * self.balance_shape
        if fluctuations is not None:
            slope = torch.as_tensor(((FREQ - 850) / 2650).clip(-0.25, 1), dtype=x.dtype, device=x.device)
            logamp = logamp + fluctuations[..., 2:3] * slope
        logamp[..., 0] = -11.0
        logamp[..., 1] -= 1.2
        logamp[..., 2] -= 0.55
        v = voice[..., None]
        ap = ((x[..., 3:10] - 1 + v) / v.clamp_min(0.01)).clamp(0.008, 0.99)
        if fluctuations is not None:
            mask = x.new_tensor([0.0, 0.0, 0.2, 1.0, 1.0, 1.0, 1.0])
            ap = (ap + fluctuations[..., 3:4] * mask).clamp(0.008, 0.99)
        ratio = ((v - 0.32) * onset).clamp(0, 1) * (1 - (airiness * (ap @ self.ap)).clamp(0, 1).square())
        if self.breath_tilt:
            ratio = ratio / (ratio + (1.0 - ratio) * self.breath_shape[speaker, None])
        parts = torch.stack((ratio, 1 - ratio), dim=2)
        base = logamp.unsqueeze(2) + 0.5 * parts.clamp_min(1e-5).log() - self.colour[speaker, None]
        if self.offset:
            base[:, :, 1] += offset
        return base

    def forward(self, frames, signals, speaker, correction, fluctuations=None, envelope=False, breath=None):
        b, n = frames.shape[:2]
        base = self.magnitudes(frames, speaker, fluctuations)
        if breath is not None:
            base[:, :, 1] += breath[:, :, None]
        # One spectrum for the fold pulse and one for the turbulent air.
        # Each stream carries its own minimum-phase delay.
        delta = correction[..., : self.outputs * 2].reshape(b, n, 2, -1) @ self.out_grid
        real = torch.fft.irfft(base + delta, n=N)
        response = torch.exp(torch.fft.rfft(real * self.lifter, n=N))
        if self.phase:
            angle = correction[..., self.outputs * 2 :] @ self.phase_grid
            shifted = response[:, :, 0] * torch.polar(torch.ones_like(angle), angle)
            response = torch.stack((shifted, response[:, :, 1]), 2)
        z = signals.transpose(1, 2).reshape(b, 2, -1)
        block = F.pad(z, (HOP, 0)).unfold(-1, 2 * HOP, HOP).transpose(1, 2)
        source = torch.fft.rfft(block * self.window, n=N)
        audio = torch.fft.irfft((response * source).sum(2), n=N)
        if self.phase:
            audio = torch.roll(audio, self.delay, dims=2)
        joined = F.fold(audio.transpose(1, 2), (1, N + HOP * (n - 1)), (1, N), stride=(1, HOP))
        offset = HOP + (self.delay if self.phase else 0)
        result = joined[:, 0, 0, offset : offset + n * HOP]
        if envelope:
            streams = base + delta + self.colour[speaker, None]
            return result, torch.logaddexp(2 * streams[:, :, 0], 2 * streams[:, :, 1]) * 0.5
        return result


class Transients(nn.Module):
    """Differentiable two-band attack filter from the game, before final RMS normalization."""

    def __init__(self, performance, tuning):
        super().__init__()

        def save(key, x):
            self.register_buffer(key, torch.as_tensor(x, dtype=torch.float32))

        cutoff = 2650.0 / 8000
        taps = cutoff * np.sinc(cutoff * np.arange(-16, 17)) * np.hanning(33)
        save("taps", (taps / taps.sum())[None, None, :])
        amounts = [[row.get(k, performance.get(k, 0)) for k in ("lowAttack", "highAttack")] for row in tuning]
        save("amount", np.asarray(amounts)[:, :, None])
        window = []
        at = np.arange(-21, 22)
        for sigma in (1.45, 5.30):
            w = np.exp(-0.5 * (at / sigma) ** 2) * (np.abs(at) <= int(4 * sigma + 0.5))
            window.append(w / w.sum())
        save("kernel", np.asarray(window)[:, None, :])

    def forward(self, wave, speaker):
        batch, n = wave.shape
        if n % 16:
            raise ValueError("Use whole milliseconds")
        if n < 384:
            return wave
        low = F.conv1d(wave[:, None], self.taps, padding=16)[:, 0]
        bands = torch.stack([low, wave - low], dim=1)
        power = bands.reshape(2 * batch, -1, 16).square().mean(-1, keepdim=False)[:, None, :]
        floor = 1.0e-14 + 0.0015 * power.mean(dim=-1, keepdim=True)
        # Symmetric reflection repeats the boundary sample, as in the game.
        padded = torch.cat([power[:, :, :21].flip(-1), power, power[:, :, -21:].flip(-1)], -1)
        fast, slow = (F.conv1d(padded, self.kernel) + floor).unbind(1)
        ratio = (0.5 * (fast / slow).log()).clamp(-0.96, 0.8)
        gains = torch.exp(self.amount[speaker] * ratio.reshape(batch, 2, -1))
        return (bands * F.interpolate(gains, size=n, mode="linear", align_corners=False)).sum(1)


class Spectra(nn.Module):
    def __init__(self, size):
        super().__init__()
        self.size = size
        self.register_buffer("window", torch.hann_window(size))
        hz = np.linspace(0, 8000, 1 + size // 2)
        bands = min(64, size // 5)
        grid = 700 * np.expm1(np.linspace(0, np.log1p(8000 / 700), bands + 2))
        rank = np.interp(hz, grid, np.arange(len(grid)))
        weights = np.maximum(0, 1 - np.abs(rank[:, None] - np.arange(1, bands + 1)))
        weights /= weights.sum(0).clip(0.1)
        self.register_buffer("mel", torch.from_numpy(weights.astype("f")))

    def forward(self, wave):
        f = wave.unfold(1, self.size, self.size // 4) * self.window
        power = torch.fft.rfft(f).abs().square() / self.size
        mel = power @ self.mel
        # The floor keeps background hiss in silent frames from dominating.
        return ((power + 2.0e-6).log() * 0.5, (mel + 1.0e-6).log() * 0.5, (mel + 1.0e-6).sqrt())


class Objective(nn.Module):
    def __init__(self):
        super().__init__()
        self.measures = nn.ModuleList(Spectra(n) for n in (160, 400, 960))

    def forward(self, predicted, target, delta):
        audio = torch.cat([predicted, target], 0)
        terms = []
        for measure in self.measures:
            (x, y), (m, r), (mx, my) = [v.chunk(2, 0) for v in measure(audio)]
            terms.append(
                (x - y).abs().mean() * 0.38
                + (m - r).abs().mean() * 0.62
                + (mx - my).abs().mean() / my.mean().clamp_min(0.02) * 0.16
            )
        return (
            torch.stack(terms).mean() + 0.016 * delta.square().mean() + 0.012 * delta.diff(dim=1).abs().mean()
        )


def read_data(index, root, part, length, device, targets=None, breath=False):
    wav = np.memmap(root / (part + ".bin"), mode="c", dtype="<f2").reshape(-1, WIDTH)
    data = torch.from_numpy(wav).to(device)
    if targets is not None:
        extra = np.memmap(targets / (part + ".bin"), mode="c", dtype="<f2").reshape(-1, MEAS)
        if len(extra) != len(wav):
            raise ValueError("Mismatched reference frames")
        truth = torch.from_numpy(extra).to(device)
    if breath:
        track = np.memmap(root / (part + "-breath.bin"), mode="c", dtype="<f4")
        if len(track) != len(wav) or not np.isfinite(track).all():
            raise ValueError("Mismatched breath frames")
        noise = torch.from_numpy(track).to(device)
    intervals, voices = [], []
    offset = 0
    for speaker, count in index[part]:
        if count >= length:
            intervals.append(np.arange(offset, offset + count - length + 1, dtype="i4"))
            voices.append(np.full(count - length + 1, speaker, dtype="i4"))
        offset += count
    assert offset == len(wav)
    starts, labels = [torch.from_numpy(np.concatenate(x)).to(device, torch.long) for x in (intervals, voices)]
    n = len(starts)
    stride = round(0.61803398875 * n)
    while math.gcd(stride, n) != 1:
        stride += 1
    lane = torch.arange(length, device=device)

    def batch(k, count):
        sub = ((torch.arange(count, device=device) + k * count) * stride) % n
        ids = starts[sub, None] + lane
        example = data[ids].float()
        x = example[..., :MEAS]
        signals = example[..., MEAS:].reshape(count, length, 3, HOP)
        row = (x, signals[:, :, :2], labels[sub], signals[:, :, 2].reshape(count, -1))
        if targets is not None:
            row = (*row, truth[ids].float())
        if breath:
            row = (*row, noise[ids])
        return row

    return batch


def run(args):
    torch.manual_seed(0)
    torch.set_float32_matmul_precision("highest")
    torch.backends.cudnn.allow_tf32 = True
    root = args.data
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    meta = (root / "index.json").read_bytes()
    index = json.loads(meta)
    if index.get("format") != 1 or index["width"] != WIDTH:
        raise ValueError("Unexpected renderer measurements")
    config = {
        "index": hashlib.sha256(meta).hexdigest(),
        "voice": index["voice"],
        "filter": index["source"],
        "steps": args.steps,
        "lr": args.lr,
        "width": args.width,
        "outputs": args.outputs,
        "length": args.length,
        "batch": args.batch,
        "seed": 0,
        "torch": str(torch.__version__),
    }
    if (out / "best.pt").exists():
        raise ValueError("Choose a new training directory")
    print("waveform supervision", config, flush=True)
    device = torch.device(args.device)
    batches = [read_data(index, root, k, args.length, device) for k in ("train", "dev")]
    if args.detail:
        config["detail"] = True
    if args.phase:
        config["phase"] = args.phase
    profiles = torch.tensor(index["timbre"], device=device) if args.detail else None
    model = Correction(args.width, args.outputs, args.detail, args.phase).to(device)
    synth = Synth(args.length, index["colour"], args.outputs, args.phase).to(device)
    loss = Objective().to(device)
    opt = torch.optim.AdamW(model.parameters(), lr=args.lr, weight_decay=0.02, fused=device.type == "cuda")
    schedule = torch.optim.lr_scheduler.OneCycleLR(
        opt, args.lr, args.steps, pct_start=0.10, final_div_factor=12
    )
    margin = 7 * HOP

    def evaluate(part, step):
        x, signals, speaker, ref = batches[part](step, args.batch)
        dy = model(x, profiles[speaker] if profiles is not None else None)
        generated = synth(x, signals, speaker, dy)
        score = loss(generated[:, margin:-margin], ref[:, margin:-margin], dy)
        return score, dy

    start = time.monotonic()
    best = float("inf")
    for step in range(args.steps + 1):
        if step:
            opt.zero_grad(set_to_none=True)
            score, _dy = evaluate(0, step - 1)
            score.backward()
            torch.nn.utils.clip_grad_norm_(model.parameters(), 2.0)
            opt.step()
            schedule.step()
        if step % args.every == 0 or step == args.steps:
            with torch.no_grad():
                model.eval()
                dev = torch.stack([evaluate(1, j)[0] for j in range(args.validation)]).mean().item()
                model.train()
                if not np.isfinite(dev):
                    raise ValueError("Nonfinite dev loss")
                row = {"step": step, "dev": dev, "model": model.state_dict(), "config": config}
                if step and dev < best:
                    torch.save(row, out / "best.pt")
                if step:
                    torch.save(row, out / f"snapshot-{step:05d}.pt")
                best = min(best, dev)
                train = f"{float(score):.5f}" if step else "-"
                print(
                    f"{step:6d} {time.monotonic() - start:7.1f}s train {train} dev {dev:.5f} best {best:.5f}",
                    flush=True,
                )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("data", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--batch", type=int, default=16)
    p.add_argument("--length", type=int, default=52)
    p.add_argument("--width", type=int, default=32)
    p.add_argument("--outputs", type=int, default=48)
    p.add_argument("--phase", type=int, default=0, help="Extra channels for phase of the voiced source")
    p.add_argument("--detail", action="store_true", help="Use a wider spectrum and pulse conditioning")
    p.add_argument("--lr", type=float, default=0.002)
    p.add_argument("--steps", type=int, default=16000)
    p.add_argument("--every", type=int, default=1000)
    p.add_argument("--validation", type=int, default=36)
    run(p.parse_args())
