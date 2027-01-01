"""Distill several deterministic acoustic filters into one runtime path.

Mix teacher *predictions* for the same ParticleGAN row and identity. The
teachers see broad text contexts from pretraining readers with all their
measured performance and speaker features removed. A whole served delivery
and a pulse readout from the game supply those features at every step.
Keep direct supervision from the four aligned voices for intelligibility.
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
from phrases import CHARACTERS, MEAS, STEPS, packed
from torch.nn.functional import cross_entropy
from train import Articulate, N, S, beat_loss, data_order, motion_loss, objective, validate
from tune import align_releases, interpolate_channels, teach_reader


def fingerprint(path):
    return hashlib.sha256(path.read_bytes()).hexdigest()


def serve(path, device):
    cmd = ["node", str(Path(__file__).with_name("served.mjs")), str(path)]
    buf = subprocess.run(cmd, check=True, stdout=subprocess.PIPE).stdout
    rows = json.loads(buf)
    controls = torch.tensor([r["takes"] for r in rows], device=device)
    identities = torch.tensor([r["timbre"] for r in rows], device=device)
    if not (identities.shape == (S, S) and controls.shape[0] == S and controls.shape[-1] in (19, 20)):
        raise ValueError("Unexpected generation table")
    return controls, identities, hashlib.sha256(buf).hexdigest()


def text_only(archive):
    # Do not need the other speakers' acoustics or names.
    with np.load(archive, allow_pickle=False) as f:
        raw, n = f["x"], f["n"]
    x = raw.astype("f")
    x[:, N : N + S] = 0
    x[:, -3:] = 0
    return x, n


def text_bank(paths, length, device):
    digest = hashlib.sha256()
    items = [text_only(path) for path in paths]
    x, n = [np.concatenate(q) for q in zip(*items)]
    for v in (x, n):
        digest.update(v.tobytes())
    if len(x) != n.sum() or length < n.max() or x.shape[1] != N + S + 16:
        raise ValueError("Mismatched phone bank")
    seq = np.zeros((len(n), length), dtype=np.int32)
    ix = np.repeat(np.arange(len(n)), n)
    pos = np.arange(len(x)) - (n.cumsum() - n).repeat(n)
    seq[ix, pos] = np.arange(len(x)) + 1
    print("Linguistic examples", len(n), len(x), "phones", flush=True)
    bank = torch.from_numpy(np.pad(x, ((1, 0), (0, 0))).astype("f2")).to(device)
    return bank, torch.as_tensor(seq, device=device), digest.hexdigest()


def perform(x, takes, identities):
    """Use the interpolation conventions of features() in plan.mjs."""
    data = x.clone()
    mask = x[:, :, :N].sum(2) > 0
    pos = (x[:, :, -4] + 1) * 0.5

    def sample(start, last):
        u = pos.clamp(0, 1) * last
        i = u.long().clamp_max(last - 1)
        a = takes.gather(1, i + start)
        b = takes.gather(1, i + 1 + start)
        return torch.lerp(a, b, u - i)

    data[:, :, N : N + S] = identities[:, None, :]
    data[:, :, -3] = sample(0, 8) / 6.0
    data[:, :, -2] = sample(9, 4)
    data[:, :, -1] = sample(14, 4) + 2.4
    return data * mask.unsqueeze(-1)


def choose(bank, rows, timbre, takes, step, batch):
    # Each repeat of a phrase moves an odd number of places round the
    # four roles, including when the number of phrases is 3 (mod 4).
    # Vary the take index over the text bank within each pass.
    pos = torch.arange(batch, device=bank.device) + batch * step
    turn = pos // len(rows)
    role = (pos + turn * (1 - len(rows) % 2)) % S
    source = rows[pos % len(rows)]
    codes = (pos // S + turn) % takes.shape[1]
    return perform(bank[source].float(), takes[role, codes], timbre[role])


def combine(a, b, center, scale, weights):
    """Prefer the short path for attacks, long context on held vowels."""
    pace, pitch, vowel, stop = weights
    p, q = (v[..., 1:].reshape(*v.shape[:-1], STEPS, MEAS) for v in [a, b])
    voice = ((p[..., 2:3] + q[..., 2:3]) * 0.5 * scale[3] + center[3]).clamp(0, 1)
    v = torch.lerp(p, q, stop + (vowel - stop) * voice)
    v[..., 0] = torch.lerp(p[..., 0], q[..., 0], pitch)
    return torch.cat((torch.lerp(a[..., :1], b[..., :1], pace), v.flatten(-2)), -1)


def contours(y):
    """Shape, colour and movement of each speech sound in normalized units."""
    frame = y[..., 1:].reshape(*y.shape[:-1], STEPS, MEAS)
    value = frame[..., :2]
    spectrum = frame[..., 10:]
    bands = spectrum.unflatten(-1, (4, 16)).mean(-1)
    shape = spectrum - spectrum.mean(-1, keepdim=True)
    slow = value.unflatten(-2, (3, 3)).mean(-2)
    tilt = bands[..., -1] - bands[..., 0]
    fine = spectrum.diff(dim=-1).abs().mean(-1)
    # Keep pitch and level linked across the phone. An isolated sharp
    # pop and an even crescendo have different first differences.
    return torch.cat(
        (
            y[..., :1],
            slow.flatten(-2),
            (slow[..., -1, :] - slow[..., 0, :]) * 1.6,
            (slow[..., 1, :] - 0.5 * (slow[..., 0, :] + slow[..., -1, :])) * 2.5,
            value.diff(dim=-2).abs().mean(-2) * 4.0,
            tilt.unflatten(-1, (3, 3)).mean(-1),
            shape.diff(dim=-2).abs().mean(-1).amax(-1, keepdim=True) * 3.0,
            shape.abs().mean((-1, -2)).unsqueeze(-1) * 2.0,
            fine.mean(-1, keepdim=True) * 6.0,
            fine.amax(-1, keepdim=True) * 4.0,
        ),
        -1,
    )


def conditional_loss(pred, y, x):
    """Match quantiles within the same phone and speaker in a batch.

    The real and fitted values have exactly the same labels. Sorting each
    column inside its label gives a mean absolute quantile distance. Mask
    pauses and padding before grouping. There is no random sampling here.
    """
    values = contours(torch.cat((pred, y[..., 1:]))).reshape(2, -1, 20)
    phone = x[..., :N].argmax(-1)
    role = x[..., N : N + S].argmax(-1)
    group = torch.where((y[..., 0] > 0.9) & (phone != 0), phone * S + role, 0).flatten()
    # Use the offset only for indices, so small differences retain their
    # precision. All keys for the next label sort after this label.
    key = values.detach().clamp(-15.0, 15.0) + 32.0 * group[None, :, None]
    indices = key.argsort(dim=1)
    ordered = values.gather(1, indices)
    active = group[indices[0, :, 0]] > 0
    distance = (ordered[0] - ordered[1]).abs().mean(-1)
    return (active * distance).sum() / active.sum().clamp_min(1)


def load_filter(path, device, corpus, c, sd):
    raw = torch.load(path, map_location=device, weights_only=True)
    v = raw["config"]
    if v["data"] != corpus or not torch.equal(c, raw["center"]) or not torch.equal(sd, raw["scale"]):
        raise ValueError("Mismatched acoustic target scale")
    net = Articulate.from_config(v)
    net.load_state_dict(raw["model"])
    return net.eval().to(device), v, raw["step"]


def run(a):
    if min(a.weights) < 0 or max(a.weights) > 1 or not 0.0 < a.ema < 1.0:
        raise ValueError("Check weights and EMA decay")
    torch.manual_seed(0)
    torch.set_num_threads(1)
    torch.backends.cudnn.allow_tf32 = True
    torch.set_float32_matmul_precision("high")
    device = torch.device(a.device)
    packed_data, center, scale, digest = packed(a.data, CHARACTERS)
    c, sd = [torch.from_numpy(t).to(device) for t in (center, scale)]
    public, dev = [
        tuple(torch.from_numpy(v).to(device) for v in packed_data[key]) for key in ("train", "dev")
    ]
    del packed_data
    teachers = []
    for path in (a.primary, a.secondary):
        m, _, _ = load_filter(path, device, digest, c, sd)
        teachers.append(m.requires_grad_(False))
    net, config, base = load_filter(a.source, device, digest, c, sd)
    if "calibration" in config:
        raise ValueError("Distill before quantization")
    roles, timbre, served = serve(a.voice, device)
    print("Direct ParticleGAN controls", roles.shape, timbre.tolist(), flush=True)
    paths = [a.readers / (name + ".npz") for name in a.select.read_text().split()]
    bank, perm, extra = text_bank(paths, public[0].shape[1], device)
    config["distilled"] = {
        "primary": fingerprint(a.primary),
        "secondary": fingerprint(a.secondary),
        "weights": a.weights,
        "source": fingerprint(a.source),
        "voice": fingerprint(a.voice),
        "served": served,
        "inputs": extra,
        "rate": a.lr,
        "steps": a.steps,
        "channels": a.channels,
        "batch": a.batch,
        "recorded": a.recorded,
        "transfer": a.transfer,
        "ema": a.ema,
        "listener": a.listener,
        "clarity": a.clarity,
        "velocity": a.motion,
        "seed": 0,
        "torch": str(torch.__version__),
    }
    if a.quantiles or a.beat:
        if a.quantiles < 0 or a.beat < 0:
            raise ValueError("Use nonnegative contour weights")
        config["distilled"].update(quantiles=a.quantiles, beat=a.beat)
    print(config["distilled"], flush=True)
    a.out.mkdir(parents=True, exist_ok=False)
    reader = teach_reader(public, dev, device, a.listener)
    if a.window:
        from window_reader import fit

        config["distilled"]["window"] = a.window
        cross_phone = fit(public, dev, c, sd, a.listener)
    batch = data_order(align_releases(*public, sd), a.recorded)
    mean = deepcopy(net).eval().requires_grad_(False)
    params = list(net.parameters())
    avg = list(mean.parameters())
    opt = torch.optim.AdamW(params, lr=a.lr, weight_decay=0.04, fused=device.type == "cuda")
    decay = torch.optim.lr_scheduler.OneCycleLR(opt, a.lr, a.steps, pct_start=0.15)
    start = time.monotonic()
    for i in range(a.steps):
        x, y = batch(i)
        x = interpolate_channels(x, a.channels)
        guide = choose(bank, perm, timbre, roles, i, a.batch)
        with torch.no_grad():
            target = combine(*(m(guide) for m in teachers), c, sd, a.weights)
            weight = torch.where(guide[..., 0] > 0.5, 0.05, (guide[:, :, :N].sum(2) > 0.5).float())
            expected = torch.cat((weight[:, :, None], target), dim=-1)
        out = net(torch.cat((x, guide)))
        pred, replica = out.split([len(x), len(guide)])
        direct = objective(pred, y)
        transfer = objective(replica, expected)
        label = torch.cat([x, guide])[:, :, :N].argmax(-1).flatten()
        keep = (torch.cat([y[..., 0], weight]) > 0.90).float().flatten()
        ce = cross_entropy(reader(out), label, reduction="none")
        clarity = (ce * keep).sum() / keep.sum().clamp_min(1)
        loss = direct + a.transfer * transfer + a.clarity * clarity + a.motion * motion_loss(pred, y)
        if a.window:
            loss = loss + a.window * cross_phone(out, torch.cat([x, guide]), keep.reshape(out.shape[:2]))
        if a.quantiles:
            loss = loss + a.quantiles * conditional_loss(pred, y, x)
        if a.beat:
            loss = loss + a.beat * beat_loss(pred, y, x)
        opt.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(params, 1.0)
        opt.step()
        decay.step()
        with torch.no_grad():
            torch._foreach_lerp_(avg, params, (1 - a.ema) / (1 - a.ema ** (i + 1)))
        if i == 0 or (i + 1) % a.every == 0 or i + 1 == a.steps:
            stats = validate(mean, dev, a.batch, c, sd)
            print(
                i + 1,
                round(time.monotonic() - start, 1),
                "observed / transfer / clarity",
                torch.stack([direct, transfer, clarity]).detach().cpu().tolist(),
                "dev",
                stats,
                flush=True,
            )
            if i:
                torch.save(
                    {
                        "step": base + i + 1,
                        "config": config,
                        "dev": stats,
                        "model": mean.state_dict(),
                        "center": c,
                        "scale": sd,
                    },
                    a.out / f"snapshot-{i + 1:05d}.pt",
                )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ["data", "readers", "select", "voice", "source", "primary", "secondary", "out"]:
        p.add_argument("--" + k, type=Path, required=True)
    p.add_argument("--device", default="cuda")
    p.add_argument("--lr", type=float, default=0.000125)
    p.add_argument("--batch", type=int, default=32)
    p.add_argument("--recorded", type=int, default=20)
    p.add_argument("--clarity", type=float, default=0.067)
    p.add_argument("--quantiles", type=float, default=0.0, help="Match within-phone dynamics by reader")
    p.add_argument(
        "--beat", type=float, default=0.0, help="Preserve pitch, time and level changes across vowels"
    )
    p.add_argument(
        "--window", type=float, default=0.0, help="Cost of phones after 20 ms acoustic integration"
    )
    p.add_argument("--motion", type=float, default=0.085)
    p.add_argument("--transfer", type=float, default=1.25)
    p.add_argument("--channels", type=float, default=0.13)
    p.add_argument("--weights", type=float, nargs=4, default=[0.08, 0.57, 0.68, 0.12])
    p.add_argument("--ema", type=float, default=0.993)
    p.add_argument("--listener", type=int, default=1800)
    p.add_argument("--steps", type=int, default=11000)
    p.add_argument("--every", type=int, default=1000)
    run(p.parse_args())
