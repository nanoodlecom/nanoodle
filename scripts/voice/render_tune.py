"""Tune deterministic harmonic and air filters against real speech spectra.

ParticleGAN is still the only source of excitations. The classifiers
see short-time spectra at several resolutions during training only. Their
features and scores supplement the paired speech reconstruction loss.
"""

import argparse
import hashlib
import json
import time
from copy import deepcopy
from pathlib import Path

import torch
from render_train import HOP, WIDTH, Correction, Objective, Synth, read_data
from torch import nn
from torch.nn import functional as F


@torch.no_grad()
def expand_filter(state, width, refine=False):
    """Start a wider refiner at its teacher's response.

    Duplicate hidden channels, distributing each one's output across
    the copies with unequal weights so they can specialize during tuning.
    If requested, insert a midpoint in each of the three frequency grids,
    interpolating preactivations separately for pulse, air and phase.
    """
    config = state["config"]
    size, outputs, phase = (config[key] for key in ("width", "outputs", "phase"))
    if not config.get("focus") or not phase or not size <= width <= 2 * size:
        raise ValueError("Expand a residual phase refiner up to twice its current width")
    old = state["model"]
    channels = torch.arange(width) % size
    share = torch.ones(width)
    share[: width - size] = 0.65
    share[size:] = 0.35
    net = {}
    for key, value in old.items():
        if key.startswith("layers.") and value.ndim:
            value = value[channels]
            if value.ndim == 3 and not key.startswith("layers.0."):
                value = value[:, channels] * share[None, :, None]
        if key.startswith("last."):
            if value.ndim == 3:
                value = value[:, channels] * share[None, :, None]
            if refine:
                layers = []
                for branch in value.split((outputs, outputs, phase)):
                    expanded = torch.empty((2 * len(branch) - 1, *branch.shape[1:]), dtype=branch.dtype)
                    expanded[::2] = branch
                    expanded[1::2] = 0.5 * (branch[1:] + branch[:-1])
                    layers.append(expanded)
                value = torch.cat(layers)
        net[key] = value
    cfg = dict(config, width=width)
    if refine:
        cfg.update(outputs=2 * outputs - 1, phase=2 * phase - 1)
    return {"config": cfg, "model": net, "step": state["step"]}


class Judge(nn.Module):
    def __init__(self, n, width=16, phase=False):
        super().__init__()
        self.n = n
        self.register_buffer("window", torch.hann_window(n))
        self.register_buffer("weight", torch.linspace(0, 1, n // 2 + 1).sqrt())
        self.layers = nn.ModuleList()
        self.phase = phase
        channels = 6 if phase else 2
        for size, stride in [(width, (1, 2)), (width * 2, (2, 3)), (width * 3, (1, 3)), (width * 4, (2, 2))]:
            self.layers.append(nn.Conv2d(channels, size, (3, 7), stride, (1, 3)))
            channels = size
        self.out = nn.Conv2d(channels, 1, 3, padding=1)

    def forward(self, wave):
        frames = wave.unfold(1, self.n, self.n // 4) * self.window
        spectrum = torch.fft.rfft(frames) / self.n**0.5
        f = spectrum.abs()
        amp = (f + 4.0e-4).log()
        # Supply both the spectrum and local contrast. Comparing dynamics
        # rather than raw phase makes it possible to learn from two takes
        # whose glottal pulses don't start at the same time.
        level = (amp + 3.8 + 2.0 * self.weight) / 2.0
        contrast = amp - F.avg_pool1d(amp, 9, stride=1, padding=4, count_include_pad=False)
        channels = [level, contrast]
        if self.phase:
            # Compare phase changes instead of absolute phase. The rotation
            # between neighbouring bins describes how a pulse is spread in
            # time. Phase changes between windows describe pitch stability.
            # Fade out bins below the noise floor to bound gradients.
            unit = spectrum * torch.rsqrt(f.square() + 1.6e-5)
            across = F.pad(unit[:, :, 1:] * unit[:, :, :-1].conj(), (1, 0))
            along = F.pad(unit[:, 1:] * unit[:, :-1].conj(), (0, 0, 1, 0))
            channels.extend((across.real, across.imag, along.real, along.imag))
        x = torch.stack(channels, dim=1)
        features = []
        for layer in self.layers:
            x = F.leaky_relu(layer(x), 0.15)
            features.append(x)
        return self.out(x), features


class Perceptual(nn.Module):
    def __init__(self, resolutions):
        super().__init__()
        self.judges = nn.ModuleList([Judge(n) for n in resolutions])

    def forward(self, generated, target, classify):
        terms = []
        both = torch.cat((generated, target), dim=0)
        for judge in self.judges:
            out, features = judge(both)
            fake, real = out.chunk(2)
            if classify:
                terms.append(0.5 * ((real - 1).square().mean() + fake.square().mean()))
            else:
                score = (fake - 1).square().mean()
                distance = []
                for feature in features:
                    g, r = feature.chunk(2)
                    distance.append((g - r).abs().mean() / r.detach().abs().mean().clamp_min(0.04))
                terms.append(torch.stack((score, torch.stack(distance).mean())))
        return torch.stack(terms).mean(0)


def same_reference(first, second):
    """A new source can reuse the listener only with the same real targets."""
    import numpy as np

    a, b = (json.loads((folder / "index.json").read_bytes()) for folder in (first, second))
    if any(a[k] != b[k] for k in ("width", "speakers", "train", "dev")) or a["width"] != WIDTH:
        return False
    for part in ("train", "dev"):
        x, y = (
            np.memmap(folder / (part + ".bin"), mode="r", dtype="<f2").reshape(-1, WIDTH)
            for folder in (first, second)
        )
        if x.shape != y.shape or len(x) != sum(v for _, v in a[part]):
            return False
        for start in range(0, len(x), 16384):
            area = slice(start, start + 16384)
            if not np.array_equal(x[area, -HOP:], y[area, -HOP:]):
                return False
    return True


def run(args):
    torch.manual_seed(0)
    torch.set_float32_matmul_precision("highest")
    torch.backends.cudnn.allow_tf32 = True
    out = args.out
    out.mkdir(parents=True, exist_ok=False)
    raw = (args.data / "index.json").read_bytes()
    index = json.loads(raw)
    device = torch.device(args.device)
    load = torch.load(args.source, map_location="cpu", weights_only=True)
    if args.expand or args.refine_grid:
        load = expand_filter(load, args.expand or load["config"]["width"], args.refine_grid)
    c = load["config"]
    digest = hashlib.sha256(raw).hexdigest()
    if c["index"] != digest and not args.adapt:
        raise ValueError("The renderer and its training records do not match")
    adaptive = index.get("emission") == "periods"
    if args.adapt and (not adaptive or not c.get("phase") or not c.get("detail")):
        raise ValueError("Adapt a phase refiner to the paired data from revoice.py")
    controls = index.get("performance", {})
    if args.anchor < 0:
        raise ValueError("Use a nonnegative reference weight")
    config = dict(
        c,
        tune={
            "start": load["step"],
            "steps": args.steps,
            "source": hashlib.sha256(args.source.read_bytes()).hexdigest(),
            "lr": args.lr,
            "critics": args.critics,
            "feature": args.feature,
            "score": args.score,
            "length": args.length,
            "batch": args.batch,
            "seed": 0,
            "torch": str(torch.__version__),
        },
    )
    config.update(index=digest, voice=index["voice"], filter=index["source"])
    if args.expand or args.refine_grid:
        config["tune"].update(expand=args.expand, refine_grid=args.refine_grid)
    tuning = index.get("tuning")
    if adaptive:
        config["performance"] = controls
    if tuning is not None:
        config["tuning"] = tuning
    else:
        config.pop("tuning", None)
    mix = torch.tensor(
        [row.get("mix", controls.get("mix", 1.0)) for row in (tuning or [{}] * len(index["colour"]))],
        dtype=torch.float32,
        device=device,
    )
    if args.anchor:
        config["tune"]["anchor"] = args.anchor
    listener = None
    if args.listener:
        from phonetic import Listener

        state = torch.load(args.listener, map_location="cpu", weights_only=True)
        old = state["config"]["labels"]["alignment"]
        if old != digest:
            prior = args.listener_data
            if (
                not prior
                or hashlib.sha256((prior / "index.json").read_bytes()).hexdigest() != old
                or not same_reference(prior, args.data)
            ):
                raise ValueError("This listener needs the same paired recordings")
        listener = Listener(state["config"]["width"]).to(device).eval().requires_grad_(False)
        listener.load_state_dict(state["model"])
        config["tune"]["listener"] = {
            "sha256": hashlib.sha256(args.listener.read_bytes()).hexdigest(),
            "alignment": old,
            "content": args.content,
            "features": args.phone_features,
        }
    print(config, flush=True)
    profiles = torch.tensor(index["timbre"], device=device) if c.get("detail") else None
    model = Correction.from_config(c).to(device)
    model.load_state_dict(load["model"])
    teacher = deepcopy(model).eval().requires_grad_(False) if args.anchor else None
    synth = Synth(args.length, index["colour"], c["outputs"], c.get("phase", 0), controls, tuning).to(device)
    transients = None
    if args.attacks:
        from render_train import Transients

        transients = Transients(controls, tuning or [{}] * len(index["colour"])).to(device)
        config["tune"]["attacks"] = True
    objective = Objective().to(device)
    envelope = None
    if args.envelope:
        if not 0.0 < args.envelope <= 1.0:
            raise ValueError("Choose an envelope cost in [0,1]")
        from attack_loss import EnvelopeLoss

        envelope = EnvelopeLoss((args.length - 14) * HOP).to(device)
        config["tune"]["envelope"] = args.envelope
    coherence = None
    if args.coherence:
        if not 0.0 < args.coherence <= 1.0:
            raise ValueError("Choose a coherence cost in [0,1]")
        from cycle_loss import CycleLoss

        coherence = CycleLoss().to(device)
        config["tune"]["coherence"] = args.coherence
    judges = Perceptual(args.critics).to(device)
    if args.phase_critics:
        judges.judges.extend(Judge(k, phase=True).to(device) for k in args.phase_critics)
        config["tune"]["phase_critics"] = args.phase_critics
    if args.freeze:
        config["tune"]["fixed_statistics"] = True
    if args.periods:
        from cycles import Period

        judges.judges.extend(Period(k).to(device) for k in args.periods)
        config["tune"]["periods"] = args.periods
    train, dev = [
        read_data(index, args.data, k, args.length, device, breath=adaptive) for k in ("train", "dev")
    ]
    margin = 7 * HOP

    def optim(net, rate):
        opt = torch.optim.AdamW(
            net.parameters(), lr=rate, betas=(0.8, 0.99), weight_decay=0.01, fused=device.type == "cuda"
        )
        schedule = torch.optim.lr_scheduler.CosineAnnealingLR(opt, args.steps, 0.11 * rate)

        def update(loss):
            opt.zero_grad(set_to_none=True)
            loss.backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 2.0)
            opt.step()
            schedule.step()

        return update

    fit = optim(model, args.lr)
    classify = optim(judges, 0.00019)

    def render(data, k):
        x, signals, speaker, ref, *air = data(k, args.batch)
        timbre = profiles[speaker] if profiles is not None else None
        delta = model(x, timbre)
        stay = (delta - teacher(x, timbre)).abs().mean() if teacher is not None else 0.0
        delta = delta * mix[speaker, None, None]
        y = synth(x, signals, speaker, delta, breath=air[0] if air else None)
        if transients is not None:
            y = transients(y, speaker)
        return y[:, margin:-margin], ref[:, margin:-margin], delta, stay, x[:, 7:-7]

    @torch.no_grad()
    def evaluate():
        scores = []
        model.eval()
        for k in range(args.validation):
            y, ref, delta, _, _ = render(dev, k)
            loss = objective(y, ref, delta)
            score, feature = judges(y, ref, False)
            dc = judges(y, ref, True)
            extra = listener.compare(y, ref) if listener is not None else ()
            if envelope is not None:
                extra = (*extra, envelope(y, ref))
            scores.append(torch.stack((loss, score, feature, dc, *extra)))
        model.train(not args.freeze)
        values = torch.stack(scores).mean(0)
        if not torch.isfinite(values).all():
            raise ValueError("Nonfinite validation score")
        return [round(v, 6) for v in values.tolist()]

    start = time.monotonic()
    for step in range(args.steps + 1):
        if step:
            y, ref, delta, stay, labels = render(train, step - 1)
            judges.requires_grad_(True)
            classify(judges(y.detach(), ref, True))
            judges.requires_grad_(False)
            score, feature = judges(y, ref, False)
            strength = min(1.0, step / 750.0)
            loss = objective(y, ref, delta) + strength * (args.feature * feature + args.score * score)
            if listener is not None:
                hidden, content = listener.compare(y, ref)
                loss = loss + args.content * content + args.phone_features * hidden
            if envelope is not None:
                loss = loss + args.envelope * envelope(y, ref)
            if coherence is not None:
                loss = loss + args.coherence * coherence(y, ref, labels)
            fit(loss + args.anchor * stay)
        if step % args.every == 0 or step == args.steps:
            recon, score, feature, dc, *phone = evaluate()
            if step:
                row = {
                    "step": step,
                    "dev": recon,
                    "perceptual": {"score": score, "feature": feature, "critic": dc, "phone": phone},
                    "model": model.state_dict(),
                    "config": config,
                }
                torch.save(row, out / f"snapshot-{step:05d}.pt")
            elapsed = time.monotonic() - start
            print(
                f"{step:5d} {elapsed:6.1f}s dev {recon} realism {score} feature {feature} critic {dc} phone {phone}",
                flush=True,
            )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("data", "source", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--batch", type=int, default=12)
    p.add_argument("--length", type=int, default=64)
    p.add_argument("--steps", type=int, default=12000)
    p.add_argument("--lr", type=float, default=0.00045)
    p.add_argument("--critics", nargs="+", type=int, default=[192, 512, 960])
    p.add_argument(
        "--phase-critics",
        type=int,
        nargs="+",
        help="Train on time and frequency differences of the complex phase",
    )
    p.add_argument("--freeze", action="store_true", help="Keep the source normalization statistics")
    p.add_argument("--periods", type=int, nargs="+", help="Waveform listeners at different spacings")
    p.add_argument("--expand", type=int, help="Increase refiner channels, preserving its starting response")
    p.add_argument(
        "--refine-grid",
        action="store_true",
        help="Add trainable frequency midpoints for pulse, air and phase",
    )
    p.add_argument(
        "--coherence", type=float, default=0.0, help="Match period changes near vowel edges and centres"
    )
    p.add_argument(
        "--envelope",
        type=float,
        default=0.0,
        help="Match multi-band amplitude modulation in the emitted audio",
    )
    p.add_argument("--anchor", type=float, default=0.0, help="Remain near the initial refiner")
    p.add_argument(
        "--attacks", action="store_true", help="Train through each character's two-band attack response"
    )
    p.add_argument("--adapt", action="store_true", help="Use new excitation and controls from revoice.py")
    p.add_argument("--score", type=float, default=0.065)
    p.add_argument("--listener", type=Path, help="Frozen phonetic.py scorer")
    p.add_argument("--listener-data", type=Path, help="Verify matched recording splits if the source changed")
    p.add_argument("--content", type=float, default=0.19)
    p.add_argument("--phone-features", type=float, default=0.13)
    p.add_argument("--feature", type=float, default=0.135)
    p.add_argument("--every", type=int, default=1000)
    p.add_argument("--validation", type=int, default=20)
    run(p.parse_args())
