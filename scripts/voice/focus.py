"""Train a spectral refiner with paired formants and pitch-synchronous supervision.

The filter is deterministic and differentiable. Pulse and breath samples come
from the actual exported ParticleGANs. Match the energy distribution between
successive glottal cycles as well as the spectrum averaged over many cycles.
The observed recording phase need not agree with the generated phase.
"""

import argparse
import hashlib
import json
import time
from pathlib import Path

import numpy as np
import torch
from render_train import GRID, HOP, HZ, Correction, Objective, Synth, read_data, smooth_matrix
from torch import nn


def average(x, w):
    return (x * w).sum() / w.sum().clamp_min(1.0)


class ShapeLoss(nn.Module):
    def __init__(self):
        super().__init__()
        self.register_buffer("bands", torch.tensor(np.rint(GRID * 512 / HZ).clip(2, 256), dtype=torch.long))
        self.register_buffer("smooth", torch.tensor(smooth_matrix(64, 3.65).T, dtype=torch.float32))
        self.register_buffer("positions", torch.arange(-115, 116, dtype=torch.float32))

    def envelopes(self, logamp, ref):
        approx = logamp.index_select(-1, self.bands)
        real = ref[..., 10:]
        w = ((ref[..., 1] + 7.0) / 3.5).clamp(0.12, 1.0)
        joined = torch.cat((approx, real), dim=0).clamp(-10, 1)
        contrast = joined - joined @ self.smooth
        a, b = contrast.chunk(2, 0)
        p, q = joined.chunk(2, 0)
        spectra = average((p - q).abs().mean(-1), w)
        details = average((a - b).abs().mean(-1), w)
        strength = average((a.std(-1) - b.std(-1)).abs(), w)
        shape = joined - joined.mean(-1, keepdim=True)
        difference = (shape[:, 2:] - shape[:, :-2]).abs().mean(-1)
        movement = average(torch.sub(*difference.chunk(2, 0)).abs(), w[:, 1:-1])
        return spectra + 0.55 * details + 0.31 * strength + 0.37 * movement

    def periods(self, y, ref, f):
        # Calculate the same adjacent-period correlation used at evaluation.
        # Downweight pitch detector failures and unvoiced consonants.
        b = ref.shape[0]
        frames = torch.arange(8, f.shape[1] - 8, 2, device=f.device)
        q = f[:, frames]
        weight = q[..., 2] * ((q[..., 1] + 4.2) / 1.8).clamp(0, 1)
        lag = (HZ / q[..., 0].clamp(70, 360)).unsqueeze(-1)
        ix = HOP * frames[None, :, None] + self.positions - lag * 0.5
        win = 0.5 + 0.5 * torch.cos(torch.pi * (self.positions.abs() / lag).clamp(0, 1))
        joined = torch.stack((y, ref), 1)

        def take(x):
            start = x.long().flatten(1)
            scale = x.flatten(1) - start
            a = start[:, None].expand(-1, 2, -1)
            z = torch.lerp(joined.gather(2, a), joined.gather(2, a + 1), scale[:, None])
            return z.reshape(b, 2, len(frames), -1)

        u, v = take(ix), take(ix + lag)

        def score(a, c):
            w = win[..., : a.shape[-1]][:, None]
            num = (a * c * w).sum(-1)
            den = ((w * a.square()).sum(-1) * (w * c.square()).sum(-1) + 1.0e-13).sqrt()
            return -(1 - num / den).clamp(0.003, 1.0).log() * 0.25

        raw = score(u, v)
        hi = score(u[..., 1:] - 0.97 * u[..., :-1], v[..., 1:] - 0.97 * v[..., :-1])

        def compare(x):
            a, c = x.unbind(1)
            order = (a - c).abs()
            mean = (x * weight[:, None]).sum(2) / weight.sum(-1, keepdim=True).clamp_min(1.0)
            dev = ((x - mean[..., None]).abs() * weight[:, None]).sum(2) / weight.sum(
                -1, keepdim=True
            ).clamp_min(1.0)
            return average(order, weight) + (dev[:, 0] - dev[:, 1]).abs().mean()

        return (compare(raw) + compare(hi)) * 0.5


class AirMotion(nn.Module):
    """Differentiable pitch-locked bursts and unvoiced colour in short windows.

    A 32 ms spectrum can score equally well for an even hiss and breath
    concentrated around glottal pulses. Compare the first two harmonics of
    sub-band *power*, normalizing each by local energy and ignoring absolute
    phase. Compute with linear-phase FIRs here, independent IIRs in scoring.
    """

    def __init__(self):
        super().__init__()
        from scipy.signal import firwin

        edges = ((140, 1300), (1400, 3000), (3150, 5150), (5200, 7300))
        bands = np.stack([firwin(81, b, pass_zero=False, fs=HZ) for b in edges])
        self.register_buffer("filters", torch.tensor(bands[:, None], dtype=torch.float32))
        self.register_buffer("offsets", torch.arange(-143, 144))
        self.register_buffer("band_weight", torch.tensor([0.5, 0.8, 1.0, 1.7]))

    def forward(self, audio, truth, labels):
        import torch.nn.functional as F

        n = labels.shape[1]
        if n < 20 or audio.shape != truth.shape or audio.shape[1] != n * HOP:
            raise ValueError("Expected matching 5 ms tracks with at least twenty frames")
        joined = torch.stack((audio, truth), 1).flatten(0, 1)
        filtered = F.conv1d(joined[:, None], self.filters, padding=40)
        power = F.avg_pool1d(filtered.square(), 4)
        power = power.unflatten(0, (-1, 2))
        # Long windows have low weight near their ends. Pitch is the
        # smoothed local reference and the centre is at least 40 ms away
        # from either cut. Four samples correspond to 0.25 ms.
        centers = torch.arange(8, n - 8, 2, device=labels.device)
        states = labels[:, centers]
        phase = states[..., :1].clamp(70, 360) * (self.offsets * 4 + 1.5) / HZ
        slope = torch.pi * phase
        w = 0.5 + 0.5 * torch.cos((slope / 2.5).clamp(-torch.pi, torch.pi))
        bank = (
            torch.stack(
                (torch.cos(2 * slope), torch.sin(2 * slope), torch.cos(4 * slope), torch.sin(4 * slope)), 2
            )
            * w[:, :, None]
        )
        ids = centers[:, None] * (HOP // 4) + self.offsets
        series = power[..., ids]
        total = (series * w[:, None, None]).sum(-1)
        harmonics = torch.einsum("bvcti,bthi->bvcth", series, bank)
        # Stabilize gradients at silence. Channels with negligible
        # reference power carry very little evidence about concentration.
        level = total / w.sum(-1)[:, None, None].clamp_min(1.0)
        relative = (harmonics / (total[..., None] + 2.0e-8)).unflatten(-1, (2, 2))
        amplitude = (relative.square().sum(-1) + 1.0e-7).sqrt()
        loud = ((states[..., 1] + 4.6) / 2).clamp(0, 1)
        mask = states[..., 2] * loud
        ref = level[:, 1]
        weight = mask[:, None] * self.band_weight[:, None] * (ref / (ref + 3.0e-7))
        delta = amplitude[:, 0] - amplitude[:, 1]
        divisor = weight.sum().clamp_min(1.0)
        local = (delta.abs().mean(-1) * weight).sum() / divisor
        bias = (delta * weight[..., None]).sum(-2).abs().mean(-1).sum() / divisor
        pulse = local + bias
        # Colour matters even when there is no periodic component. Measure
        # relative energy in the body, mids and both high bands, in log units.
        log = (level + 1.0e-7).log() * 0.5
        color = log - log.mean(2, keepdim=True)
        diff = color[:, 0] - color[:, 1]
        voiced = states[..., 2]
        active = ((states[..., 1] + 6.0) / 2).clamp(0, 1) * (0.35 + 0.65 * (1 - voiced))
        envelope = average(diff.abs().mean(1), active)
        flux = average(
            (color[..., 1:] - color[..., :-1]).abs().diff(dim=1).abs().mean((1, 2)),
            active[:, 1:] * active[:, :-1],
        )
        return pulse, envelope + 0.4 * flux


def train(a):
    torch.manual_seed(0)
    torch.backends.cudnn.allow_tf32 = True
    torch.set_float32_matmul_precision("highest")
    dev = torch.device(a.device)
    index = (a.data / "index.json").read_bytes()
    meta = json.loads(index)
    guide = (a.targets / "index.json").read_bytes()
    if json.loads(guide)["alignment"] != hashlib.sha256(index).hexdigest():
        raise ValueError("Mismatch between targets and renderer input")
    a.out.mkdir(exist_ok=False, parents=True)
    c = {
        "index": hashlib.sha256(index).hexdigest(),
        "targets": hashlib.sha256(guide).hexdigest(),
        "voice": meta["voice"],
        "filter": meta["source"],
        "detail": True,
        "focus": True,
        "width": a.width,
        "outputs": 64,
        "phase": a.phase,
        "steps": a.steps,
        "batch": a.batch,
        "length": a.length,
        "lr": a.lr,
        "spectra": a.spectra,
        "cycles": a.cycles,
        "seed": 0,
        "torch": str(torch.__version__),
    }
    controlled = meta.get("emission") == "periods"
    controls = meta.get("performance", {})
    if controlled:
        c["controls"] = controls
    net = Correction.from_config(c).to(dev)
    if a.start:
        source = torch.load(a.start, map_location="cpu", weights_only=True)
        net.load_state_dict(source["model"], strict=True)
        c["initial"] = hashlib.sha256(a.start.read_bytes()).hexdigest()
    if a.locking < 0 or a.colour < 0 or not np.isfinite([a.locking, a.colour]).all():
        raise ValueError("Choose finite nonnegative motion weights")
    air = AirMotion().to(dev) if a.locking or a.colour else None
    if air:
        c.update(locking=a.locking, colour=a.colour)
    synth = Synth(a.length, meta["colour"], 64, a.phase, controls).to(dev)
    profiles = torch.as_tensor(meta["timbre"], device=dev)
    print(c, sum(t.numel() for t in net.parameters()), "parameters", flush=True)
    objective = Objective().to(dev)
    shape = ShapeLoss().to(dev)
    training, validation = [
        read_data(meta, a.data, key, a.length, dev, a.targets, breath=controlled) for key in ("train", "dev")
    ]
    opt = torch.optim.AdamW(
        net.parameters(), lr=a.lr, betas=(0.9, 0.995), weight_decay=0.045, fused=dev.type == "cuda"
    )
    schedule = torch.optim.lr_scheduler.OneCycleLR(
        opt, a.lr, a.steps, pct_start=0.065, div_factor=5, final_div_factor=10
    )

    def loss(data, j):
        x, signals, speaker, ref, truth, *extra = data(j, a.batch)
        pred = net(x, profiles[speaker]) * controls.get("mix", 1.0)
        y, envelope = synth(x, signals, speaker, pred, envelope=True, breath=extra[0] if extra else None)
        crop = slice(7 * HOP, -7 * HOP)
        wave = objective(y[:, crop], ref[:, crop], pred)
        bands = shape.envelopes(envelope[:, 6:-6], truth[:, 6:-6])
        cycles = shape.periods(y, ref, truth)
        motion, colour = air(y, ref, truth) if air else (wave.new_zeros(()), wave.new_zeros(()))
        total = wave + a.spectra * bands + a.cycles * cycles + a.locking * motion + a.colour * colour
        return torch.stack((total, wave, bands, cycles, motion, colour))

    @torch.no_grad()
    def evaluate():
        net.eval()
        res = torch.stack([loss(validation, i) for i in range(a.validation)]).mean(0)
        net.train()
        if not torch.isfinite(res).all():
            raise ValueError("Nonfinite validation loss")
        return res.tolist()

    start = time.monotonic()
    best = float("inf")
    for step in range(a.steps + 1):
        if step:
            opt.zero_grad(set_to_none=True)
            loss(training, step - 1)[0].backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 1.5)
            opt.step()
            schedule.step()
        if step % a.every == 0 or step == a.steps:
            score, wave, band, cycle, pulse, colour = evaluate()
            if step:
                payload = {
                    "model": net.state_dict(),
                    "config": c,
                    "step": step,
                    "dev": score,
                    "shape": {
                        "bands": band,
                        "wave": wave,
                        "periods": cycle,
                        "pulse": pulse,
                        "colour": colour,
                    },
                }
                torch.save(payload, a.out / f"snapshot-{step:05d}.pt")
                if score < best:
                    best = score
                    torch.save(payload, a.out / "best.pt")
            print(
                f"{step:6d} {time.monotonic() - start:6.1f}s dev {score:.6f} spectrum {wave:.6f} "
                f"envelope {band:.6f} cycles {cycle:.6f} pulse {pulse:.6f} colour {colour:.6f}",
                flush=True,
            )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("data", "targets", "out"):
        p.add_argument("--" + k, type=Path, required=True)
    p.add_argument("--batch", type=int, default=16)
    p.add_argument("--length", type=int, default=80)
    p.add_argument("--width", type=int, default=64)
    p.add_argument("--phase", type=int, default=32)
    p.add_argument("--steps", type=int, default=36000)
    p.add_argument("--every", type=int, default=3000)
    p.add_argument("--validation", type=int, default=24)
    p.add_argument("--lr", type=float, default=0.0016)
    p.add_argument("--spectra", type=float, default=0.32)
    p.add_argument("--start", type=Path, help="Adapt a compatible deterministic spectral refiner")
    p.add_argument("--locking", type=float, default=0.0, help="Weight on the sub-band energy cycle")
    p.add_argument(
        "--colour", type=float, default=0.0, help="Weight on short-window spectral colour and motion"
    )
    p.add_argument("--cycles", type=float, default=0.38)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    train(p.parse_args())
