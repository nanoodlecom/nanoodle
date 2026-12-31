"""Fit the Game player's short cross-fade between two generated arm poses.

The catalog is already trained. The only learnable quantities here are the
three tensors of a small shared arm controller. No file or network access is
required during playback. See ../README.md for examples and the split.
"""

import argparse
import json
from pathlib import Path
from typing import NamedTuple

import numpy as np
import torch as T
from torch.nn.functional import normalize

PARENTS = [-1, 0, 1, 2, 3, 2, 5, 6, 0, 8, 9, 10, 2, 12, 13, 0, 15, 16, 17]


class Table(NamedTuple):
    arms: T.Tensor
    a: T.Tensor
    b: T.Tensor
    upper: T.Tensor
    elbows: T.Tensor
    hand: T.Tensor
    centers: T.Tensor
    radial: T.Tensor
    opposing: T.Tensor


def rot(q, v):
    axis = q[..., :3]
    t = 2 * T.cross(axis, v, dim=-1)
    return v + q[..., 3:] * t + T.cross(axis, t, dim=-1)


def conj(q):
    return T.cat((-q[..., :3], q[..., 3:]), -1)


def compose(q, r):
    a, b = q[..., :3], r[..., :3]
    return T.cat(
        (
            T.cross(a, b, dim=-1) + q[..., 3:] * b + r[..., 3:] * a,
            q[..., 3:] * r[..., 3:] - (a * b).sum(-1, keepdim=True),
        ),
        -1,
    )


def length(q):
    return T.sqrt(T.sum(q * q, -1) + 1.0e-10)


def interp(a, b, r, keep=False):
    d = (a * b).sum(-1, keepdim=True)
    if not keep:
        b = T.where(d < 0, -b, b)
        d = d.abs()
    theta = d.clamp(-0.999999, 0.999999).acos()
    return normalize(T.sin(theta * (1 - r)) * a + T.sin(theta * r) * b, dim=-1)


def samples(record, n, dv, *, alternate=None, seed=0):
    """Evaluate the moving target at every tick of a fade from a fixed source."""

    moves = record["moves"]
    vals = T.tensor([m["rotation"] for m in moves], device=dv).view(24, 19, 32, 4).swapaxes(1, 2).contiguous()

    def read(seq, scale):
        x = T.tensor(seq, device=dv)
        idx = x[:, 0].long()[:, None]
        p = (x[:, 1, None] * scale).clamp(0, 31)
        j = p.long()
        return interp(vals[idx, j], vals[idx, (j + 1).clamp(max=31)], (p - j)[..., None, None])

    t = T.arange(n + 1, device=dv) * (1 / n)
    if alternate is None:
        from_list = []
        targets = []
        for i, c in enumerate(moves):
            for j, to in enumerate(moves):
                if i == j and c["loop"]:
                    continue
                grab = to["name"] in ("Recoil", "Flinch")
                ls = list(range(6)) if c["loop"] or grab else []
                if not c["loop"]:
                    ls.append(6)
                for k in ls:
                    from_list.append((i, 31 * k / 6))
                    targets.append((j, 31 / (7.4 * to["seconds"])))
        if len(targets) != 1680:
            raise ValueError("Expected one 24-move library per take.")

        first = read(from_list, 1.0)
        last = read(targets, t[None, :])
    else:
        # Random interruptions, variable fade lengths and independent takes.
        # The target can already be in progress. Only looping clips wrap.
        rng = np.random.default_rng(seed)
        count = 1680
        src = rng.integers(0, 24, count)
        dest = rng.integers(0, len(alternate), count)
        duration = rng.uniform(0.065, 0.24, count)
        start = rng.random(count) * (rng.random(count) < 0.4)
        completed = (rng.random(count) < 0.25) & np.array([not moves[i]["loop"] for i in src])
        phase = np.where(completed, 1.0, rng.random(count))
        first = read(np.stack([src, 31 * phase], axis=-1).astype(np.float32), 1.0)
        vals = (
            T.tensor([m["rotation"] for m in alternate], device=dv)
            .view(-1, 19, 32, 4)
            .swapaxes(1, 2)
            .contiguous()
        )
        idx = T.as_tensor(dest, device=dv)[:, None]
        loops = T.tensor([m["loop"] for m in alternate], device=dv)[idx]
        spans = T.tensor([m["seconds"] for m in alternate], device=dv)[idx]
        f = (
            T.tensor(start[:, None], dtype=T.float32, device=dv)
            + T.tensor(duration[:, None], dtype=T.float32, device=dv) / spans * t
        )
        p = T.where(loops, f % 1, f.clamp(max=1)) * 31
        k = p.long()
        last = interp(vals[idx, k], vals[idx, (k + 1).clamp(max=31)], (p - k)[..., None, None])
    base = interp(first, last, t[None, :, None, None], True)
    offsets = T.tensor(record["offsets"], device=dv).view(1, 1, 19, 3)
    pos = []
    world = []
    for i, p in enumerate(PARENTS):
        if p < 0:
            pos.append(T.zeros_like(base[..., 0, :3]))
            world.append(base[..., 0, :])
        else:
            pos.append(pos[p] + rot(world[p], offsets[..., i, :]))
            world.append(compose(world[p], base[..., i, :]))
    # Positions are in body heights. Work in chest space so that
    # turning and translating the player have no effect on the arm.
    chest = pos[2]
    inv = conj(world[2])
    centers = []
    radial = []
    shape = record["shape"]
    hand = T.tensor([[p["c"] for p in row] for row in shape["arms"]], device=dv)
    r = T.tensor([[p["r"] for p in row] for row in shape["arms"]], device=dv)
    for point in shape["body"]:
        bone = point["bone"]
        pi = pos[bone] + rot(world[bone], T.tensor(point["c"], device=dv).view(1, 1, 3))
        centers.append(rot(inv, pi - chest))
        radial.append(point["r"] + (0.017 if bone > 4 else 0.006 if bone == 4 else 0.004))
    while len(centers) < 36:
        centers.append(centers[0])
        radial.append(-1)
    if len(centers) != 36:
        raise ValueError("Unexpected number of body spheres.")
    centers = T.stack(centers, dim=2)
    radial = T.tensor(radial, device=dv)[None, None, :] + r[..., None]
    opposing = r[0, :, None] + r[1, None, :] + 0.018
    arm = [5, 6, 12, 13]
    return Table(
        base[:, :, arm].view(-1, n + 1, 2, 2, 4),
        first[:, :, arm].view(-1, 1, 2, 2, 4),
        last[:, :, arm].view(-1, n + 1, 2, 2, 4),
        offsets[0, 0, [5, 12]].clone(),
        offsets[0, 0, [6, 13]].clone(),
        hand,
        centers,
        radial,
        opposing,
    )


def load(source, n, dev):
    """Hold out two takes per training character and the entire third rig."""
    examples = [
        [json.loads((source / f"rig-{character}-{take}.json").read_text()) for take in range(1, 9)]
        for character in range(1, 4)
    ]
    tables = [samples(example, n, dev) for actor in examples for example in actor]
    # Additional pairs are drawn entirely from the training split.
    for _ in range(2):
        for actor in examples[:2]:
            pool = [m for example in actor[:6] for m in example["moves"]]
            for sample in actor[:6]:
                tables.append(samples(sample, n, dev, alternate=pool, seed=23451 + len(tables)))
    rig = T.arange(len(tables), device=dev).repeat_interleave(1680)
    train = ((rig % 8 < 6) & (rig < 16)) | (rig >= 24)
    kept = (rig < 16) & ~train
    hold = (rig >= 16) & (rig < 24)
    merged = []
    for j in range(len(Table._fields)):
        x = [a[j] for a in tables]
        merged.append(T.cat(x, dim=0) if j in (0, 1, 2, 6) else T.stack(x))
    return [Table(*merged), rig, [x.nonzero().flatten() for x in (train, kept, hold)]]


def batch(full, idx):
    data, rig, _ = full
    r = rig[idx]
    return Table(*(x[idx] if j in (0, 1, 2, 6) else x[r] for j, x in enumerate(data)))


def arguments():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("source", type=Path, help="Folder written by sample.mjs")
    p.add_argument("output", type=Path, help="Output curve.mjs")
    p.add_argument("--steps", type=int, default=4500)
    p.add_argument("--device", default="cuda" if T.cuda.is_available() else "cpu")
    args = p.parse_args()
    if args.steps < 1:
        p.error("Use at least one step.")
    return args


def controller(dv):
    """Mirror both arms onto the left side, then predict a pair of turns.

    The inputs are midpoint and difference for the shoulder and elbow.
    The response goes to zero at both endpoints and for identical poses.
    """
    sign = T.tensor([[1, 1, 1, 1], [1, -1, -1, 1]], device=dv, dtype=T.float32)[None, None, :, None, :]
    n = 12
    f = T.arange(n + 1, device=dv).view(1, -1, 1, 1, 1) / n
    fade = (4 * f * (1 - f)) ** 1.17
    width = 16
    W = (T.randn((16, width), device=dv) * 0.42).requires_grad_()
    b = (T.randn((width,), device=dv) * 0.35).requires_grad_()
    V = T.zeros((width, 6), device=dv, requires_grad=True)

    def apply(data):
        a = (data.a * sign).flatten(-2)
        b0 = (data.b * sign).flatten(-2)
        dif = a - b0
        u = T.cat(((a + b0) * 0.5, dif), dim=-1)
        h = T.tanh(u @ W + b) @ V
        scale = dif.square().sum(-1, keepdim=True)
        h = h * (scale / (scale + 0.4))
        h = h.view(*b0.shape[:-1], 2, 3) * sign[..., :3]
        delta = fade * h
        change = normalize(T.cat((delta, T.ones_like(delta[..., :1])), -1), dim=-1)
        return compose(change, data.arms), delta

    return [W, b, V], apply


def forward(data, model):
    q, delta = model(data)
    x = q[..., 0, :]
    fore = compose(x, q[..., 1, :])
    elbow = data.upper[:, None] + rot(x, data.elbows[:, None])
    centers = elbow[..., None, :] + rot(fore[..., None, :], data.hand[:, None])
    other = data.centers[:, :, None, None, :, :]
    gap = length(centers[..., None, :] - other) - data.radial[:, None]
    # per side closest distance
    d1 = gap.amin((-1, -2))
    both = length(centers[:, :, 0, :, None, :] - centers[:, :, 1, None, :, :]) - data.opposing[:, None]
    d2 = both.amin((-1, -2))
    excess = T.cat((-d1, -d2[..., None]), -1)[:, 1:-1, :].relu()
    # allow persistent small overlap at either endpoint of a blend
    span = T.cat((elbow, centers[..., -1, :]), dim=-2)
    step = span[:, 1:] - span[:, :-1]
    curve = length(step[:, 1:] - step[:, :-1])
    return excess, length(step), curve, length(delta)


def penalty(results):
    # Fit for clearance while limiting speed, acceleration and deviation.
    e, s, c, d = results

    def ridge(x):
        y = x.square().flatten(1)
        return y.mean(1) + 0.2 * y.amax(1)

    clear = ridge(e)
    smooth = ridge(c)
    speed = ridge(s)
    speedlim = ridge((s - 0.044).relu())
    restore = ridge(d)
    return clear + 0.14 * smooth + 0.003 * speed + 0.0003 * restore + 0.14 * speedlim


@T.no_grad()
def evaluate(full, idx, model):
    """Report proxies only. These distances include margins around the surface."""
    result = []
    for j in idx.split(384):
        values = forward(batch(full, j), model)
        result.append(T.stack([v.flatten(1).amax(1) for v in values[:3]], -1))
    y = T.cat(result).detach().cpu().numpy()
    labels = ["overlap", "step", "second_difference"]
    return {
        key: [round(float(v), 6) for v in np.percentile(y[:, i], [50, 95, 99, 100])]
        for i, key in enumerate(labels)
    }


def write_weights(file, params):
    def rounded(z):
        return [rounded(x) for x in z] if isinstance(z, list) else float(f"{z:.6g}")

    data = {"layers": rounded([w.detach().cpu().tolist() for w in params]), "power": 1.17}
    file.write_text(
        "// Generated by scripts/humanoid/transitions. The player also passes this data into offline pages.\nexport const curveWeights = "
        + json.dumps(data, separators=(",", ":"))
        + ";\n"
    )


def main():
    args = arguments()
    T.manual_seed(3124)
    T.set_num_threads(2)
    full = load(args.source, 12, args.device)
    tr, kept, hold = full[-1]
    ws, model = controller(args.device)
    opt = T.optim.AdamW(ws, lr=0.008, weight_decay=0.04)
    decay = T.optim.lr_scheduler.CosineAnnealingLR(opt, args.steps, eta_min=0.0002)

    def report(label):
        for group, idx in [("training", tr), ("unseen_takes", kept), ("third_rig", hold)]:
            print(label, group, len(idx), json.dumps(evaluate(full, idx, model)), flush=True)

    report("before")
    for _ in range(args.steps):
        idx = tr[T.randint(tr.size(0), (384,), device=args.device)]
        result = forward(batch(full, idx), model)
        loss = penalty(result).mean() * 1e4
        opt.zero_grad(set_to_none=True)
        loss.backward()
        opt.step()
        decay.step()
    report("after")
    write_weights(args.output, ws)


if __name__ == "__main__":
    main()
