#!/usr/bin/env python3
"""Train the small network in vendor/next-action/branch-data.mjs.

    node scripts/bake-branch-data.mjs --rebuild             # runs this, and the steps around it

Needs numpy and torch. CPU, one thread: the same machine and versions give the same bytes.
Rows hold node types and wires of the public example graphs, no prompts or names.

One autoregressive network: (state, what is decided so far) -> next node type or wire count. Plain maximum likelihood,
no GAN: ParticleGAN 0.19.1 was trained for the same job and scored lower. Settings were chosen by family-split
cross-validation (scripts/eval-branch.mjs).
"""
import argparse
import base64
import json
from pathlib import Path

import numpy as np
import torch
from torch import nn

MODES = ["next", "forward", "backward", "between"]
# share of training rows per mode: the net is asked forward and backward only. Tables answer next and between.
MODE_P = [0.0, 0.7, 0.3, 0.0]
MAX_WIRES = 9
HIDDEN, STEPS, DROP = 48, 8000, 0.2
BATCH, LR, WEIGHT_DECAY = 128, 0.003, 0.05
pair = lambda i, j: j * (j - 1) // 2 + i


class Rows:
    """Rows of one fold: 0-4 hold out a fifth of the families, "final" trains on all of them."""

    def __init__(self, root, fold):
        meta = json.loads((root / "rows.json").read_text())
        n = meta["rows"]
        self.types, self.groups = len(meta["types"]), len(meta["groups"])
        self.x = np.fromfile(root / f"fold-{fold}" / "x.code.f32", "<f4").reshape(n, -1)
        self.t = np.fromfile(root / "templates.i8", "i1").reshape(n, -1)
        self.mode, weight = np.array(meta["mode"]), np.array(meta["weight"], "f8")
        index = {f: i for i, f in enumerate(sorted(set(meta["families"])))}
        self.family = np.array([index[f] for f in meta["families"]])
        self.train = np.ones(n, bool) if fold == "final" else np.array(meta["fold"]) != fold
        # draw a mode, then a family that has rows in it, then a row
        self.p = np.zeros(n)
        for m in range(4):
            k = self.train & (self.mode == m)
            total = np.bincount(self.family[k], weight[k], minlength=len(index))
            self.p[k] = MODE_P[m] * weight[k] / total[self.family[k]] / (total > 0).sum()
        self.p /= self.p.sum()


def mlp(sizes, drop):
    layers = []
    for i, (a, b) in enumerate(zip(sizes, sizes[1:])):
        layers.append(nn.Linear(a, b))
        if i < len(sizes) - 2:
            layers += [nn.LeakyReLU(0.2), nn.Dropout(drop)]
    return nn.Sequential(*layers)


def model(rows):
    """Returns net and loss(row indices). Decides a branch entry by entry, in the order of decisions() in branch.mjs."""
    T, G, size, steps = rows.types, rows.groups, rows.t.shape[1], 6 + rows.groups
    order = []  # (mode, slot, step, index in the template)
    for m in range(4):
        for j in range(1 if m == 0 else 4):
            order.append((m, j, 0, j))
            if m == 0:
                break
            if m != 2:
                order.append((m, j, 1, 4 + j))
            order += [(m, j, 2 + i, 8 + pair(i, j)) for i in range(j)]
            order += [(m, j, 5 + g, 14 + j * G + g) for g in range(G)]
            if m != 1:
                order.append((m, j, 5 + G, 14 + 4 * G + j))
    known = torch.zeros(len(order), 4 * T + size - 4)  # what each decision may see
    for m in range(4):
        seen = torch.zeros(known.shape[1])
        for k, (mode, _, _, at) in enumerate(order):
            if mode == m:
                known[k] = seen
                if at < 4:
                    seen[at * T: at * T + T] = 1
                else:
                    seen[4 * T + at - 4] = 1
    order = torch.tensor(order)
    of_mode = [np.flatnonzero(order[:, 0].numpy() == m) for m in range(4)]
    t, x = torch.from_numpy(rows.t.astype("i8")), torch.from_numpy(rows.x)
    state = torch.cat([nn.functional.one_hot(t[:, :4] + 1, T + 1)[:, :, 1:].flatten(1).float(), t[:, 4:].float()], 1)
    nodes = (rows.t[:, :4] >= 0).sum(1)
    net = mlp([rows.x.shape[1] + 4 + steps + state.shape[1], HIDDEN, T + 2 + MAX_WIRES], DROP)

    def expand(r):
        row, decision = [], []
        for i in r:
            k = of_mode[rows.mode[i]]
            j, s = order[k, 1].numpy(), order[k, 2].numpy()
            k = k[(j < nodes[i]) | ((j == nodes[i]) & (s == 0) & (rows.mode[i] != 0))]
            row.append(np.full(len(k), i))
            decision.append(k)
        return torch.from_numpy(np.concatenate(row)), torch.from_numpy(np.concatenate(decision))

    def loss(r, each=False):
        row, d = expand(r)
        q, one_hot = order[d], nn.functional.one_hot
        y = net(torch.cat([x[row], one_hot(q[:, 1], 4).float(), one_hot(q[:, 2], steps).float(), state[row] * known[d]], 1))
        value, is_type = t[row, q[:, 3]], q[:, 2] == 0
        first = is_type & (q[:, 1] == 0)  # a branch has at least one node, so slot 1 cannot stop
        types = y[:, :T + 1].masked_fill(nn.functional.pad(first[:, None], (T, 0)), -1e9).log_softmax(1)
        counts = y[:, T + 1:].log_softmax(1)
        lp = torch.where(is_type, types.gather(1, torch.where(value < 0, T, value)[:, None])[:, 0],
                         counts.gather(1, value.clamp(0, MAX_WIRES)[:, None])[:, 0])
        if each:
            return torch.stack([-lp[row == int(i)].sum() for i in r])
        return -lp.sum() / len(r)

    return net, loss


def export(net):
    """Weights as base64 half floats, in the layout loadNet() in branch.mjs reads."""
    pack = lambda a: base64.b64encode(np.asarray(a.detach(), "<f2").tobytes()).decode()
    layers = [{"in": m.in_features, "out": m.out_features, "W": pack(m.weight), "b": pack(m.bias)} for m in net if isinstance(m, nn.Linear)]
    h = 0x811C9DC5
    for c in "".join(l["W"] + l["b"] for l in layers).encode():
        h = ((h ^ c) * 0x01000193) & 0xFFFFFFFF
    return {"layers": layers, "check": f"{h:08x}", "parameters": sum(p.numel() for p in net.parameters())}


def train(data, fold, seed):
    torch.set_num_threads(1)
    torch.manual_seed(seed)
    rng, rows = np.random.default_rng([seed, 0 if fold == "final" else fold + 1]), Rows(data, fold)
    net, loss = model(rows)
    opt = torch.optim.AdamW(net.parameters(), LR, weight_decay=WEIGHT_DECAY)
    cosine = torch.optim.lr_scheduler.CosineAnnealingLR(opt, STEPS)
    cumulative, recent = np.cumsum(rows.p), []
    for _ in range(STEPS):
        r = np.searchsorted(cumulative, rng.random(BATCH) * cumulative[-1]).clip(0, len(rows.p) - 1)
        opt.zero_grad()
        value = loss(r)
        value.backward()
        opt.step()
        cosine.step()
        recent.append(value.item())
    net.eval()
    with torch.no_grad():  # a few answers for check-branch-model.mjs to repeat in JavaScript
        probe = np.random.default_rng(1).choice(len(rows.p), 24, replace=False, p=rows.p)
        parity = [[int(i), round(float(v), 5)] for i, v in zip(probe, loss(probe, each=True))]
    return {"format": "ar-branch-v1", "width": 32, "fold": fold, "seed": seed, "steps": STEPS, "torch": torch.__version__,
            "trainLoss": round(float(np.mean(recent[-100:])), 4), "parity": parity, **export(net)}


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--data", type=Path, required=True)
    ap.add_argument("--out", type=Path, required=True)
    ap.add_argument("--folds", default="final", help='"final", or held-out folds such as 0,1,2,3,4')
    ap.add_argument("--seeds", default="0")
    args = ap.parse_args()
    for seed in map(int, args.seeds.split(",")):
        for fold in args.folds.split(","):
            net = train(args.data, fold if fold == "final" else int(fold), seed)
            path = args.out / f"seed-{seed}" / f"fold-{fold}.json"
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(net))
            print(path, net["parameters"], "parameters", flush=True)
