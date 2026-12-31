"""Select learned ParticleGAN rows using training windows, then pack the live generators.
No lookup table of poses, source clips or test-dependent corrections is shipped.
"""

import argparse
import base64
import json
import subprocess
from hashlib import sha256
from pathlib import Path

import numpy as np
import torch
from train import mlp
from windows import FRAMES, SETS, WEIGHTS

TAKES = 8
D = FRAMES * 18 * 3


def q8(a):
    scale = np.maximum(np.max(np.abs(a), axis=1), 1.0e-12).astype("<f") / 127
    q = np.rint(a / scale[:, None]).clip(-127, 127).astype("i1")
    return scale.tobytes() + q.tobytes(), q * scale[:, None]


def encode(g):
    payload = b""
    for layer in g:
        if isinstance(layer, torch.nn.Linear):
            packed, decoded = q8(layer.weight.detach().numpy())
            layer.weight.data.copy_(torch.from_numpy(decoded))
            payload += packed + layer.bias.detach().numpy().astype("<f").tobytes()
    return payload


def distances(a, b):
    # Root sway and foot clearance are in leg lengths. Use the fit-time weights.
    def weighted(x):
        return (x.reshape(-1, FRAMES, 18, 3) * WEIGHTS.astype("f")).reshape(-1, D)

    x, y = weighted(a), weighted(b)
    d = (x * x).sum(1)[:, None] + (y * y).sum(1)[None] - 2 * x @ y.T
    return np.sqrt(np.maximum(d, 0) / (FRAMES * 18))


def variation(a):
    clips = a.reshape(-1, FRAMES, 18, 3)
    return np.linalg.norm(clips[:, :, :16] - clips[:, :1, :16], axis=-1).max(axis=(1, 2))


def first_playable(cost, screened, label, sequences, rigs):
    """In rank order, try the best remaining candidates on the reference rigs.
    Cache checks across takes. A subprocess is much cheaper per batch of 32
    than per sequence. The first passing row wins even if it was cached.
    """
    order = np.argsort(cost, kind="stable")
    order = [int(k) for k in order if np.isfinite(cost[k])]
    for start in range(0, len(order), 32):
        batch = order[start : start + 32]
        if batch[0] not in screened:
            check = [k for k in batch if k not in screened]
            run = subprocess.run(
                ["node", str(Path(__file__).with_name("screen.mjs")), label, *rigs],
                input=sequences[check].astype("<f").tobytes(),
                stdout=subprocess.PIPE,
                check=True,
            )
            screened.update(zip(check, json.loads(run.stdout), strict=True))
        for k in batch:
            if screened[k]:
                return k
    raise ValueError(f"Too few usable {label} motions on the reference rigs.")


def choose(group, train, labels, x, heads, rigs=()):
    # A particle gets the label of its closest real training window. Prefer
    # well-formed, representative examples with some motion, then spread
    # successive takes out so the user can see differences in the motion.
    dist = distances(x, train)
    nearest = dist.argmin(1)
    match = labels[nearest]
    chosen, stats = [], {}
    for index, label in enumerate(SETS[group]):
        subset = train[labels == label]
        eligible = match == label
        if heads > 1:
            eligible &= np.arange(len(x)) % heads == index
        n = np.flatnonzero(eligible)
        subset_center = subset.mean(0, keepdims=True)
        if len(n) < TAKES:
            raise ValueError(f"{label} has too few candidates: {len(n)}")
        clips = x[n].reshape(-1, FRAMES, 18, 3)
        dif = dist[n, nearest[n]]
        error = (np.linalg.norm(clips[:, :, :16], axis=-1) - 1) ** 2
        score = dif + 0.32 * distances(x[n], subset_center)[:, 0] + 0.52 * np.sqrt(error.mean((1, 2)))
        strength = variation(x[n])
        target = np.median(variation(subset))
        score += 0.07 * np.abs(strength - target)
        if label == "Idle":
            score += 0.24 * np.abs(strength - 0.32)
        if label in ("Walk", "Run", "Backpedal", "Sneak", "Limp"):
            stride = clips[:, :, 8:10, 2].sum(2) - clips[:, :, 13:15, 2].sum(2)
            score += 0.15 * np.maximum(0.0, 1.6 - np.ptp(stride, axis=1))
        if label == "Jump":
            score += 0.48 * np.maximum(0.0, 0.34 - clips[:, :, 16, 1].max(1))
        if label in ("Punch", "Jab"):
            score += 0.2 * np.maximum(0.0, 1.6 - clips[:, :, 11:13, 2].sum(2).max(1))
        if label == "Kick":
            score += 0.2 * np.maximum(0.0, 1.5 - clips[:, :, 13:15, 2].sum(2).max(1))
        if group == "gesture":
            # Some CMU falls and throws finish with crossed legs, a turn or
            # a tumble. Rank for upright characters, avoiding rapid direction
            # changes, leg crossing and a wind-up that hides the throwing hand.
            vec = clips[:, :, :16]
            unit = vec / np.maximum(0.0001, np.linalg.norm(vec, axis=-1, keepdims=True))
            delta = np.linalg.norm(np.diff(unit, axis=1), axis=-1)
            quick = delta.max(axis=(1, 2))
            accel = np.linalg.norm(np.diff(unit, n=2, axis=1), axis=-1).max(axis=(1, 2))
            forward = unit[:, :, 0, 0].min(1)
            feet = (
                0.46 * unit[:, :, 0, 0]
                + 0.5 * (unit[:, :, 8, 0] + unit[:, :, 9, 0] - unit[:, :, 13, 0] - unit[:, :, 14, 0])
            ).min(1)
            score += 0.8 * np.maximum(0, 0.1 - forward) + 1.1 * np.maximum(0, 0.02 - feet)
            score += 0.4 * np.maximum(0, quick - 0.39) + 0.35 * np.maximum(0, accel - 0.16)
            if label == "Throw":
                hand = unit[:, :, 11:13].sum(axis=2)
                score += 0.15 * np.maximum(0, 0.5 - hand[:, :, 1].max(axis=1))
                score += 0.24 * np.maximum(0, 1.15 - hand[:, :, 2].max(axis=1))
            if label == "Recoil":
                score += 0.4 * np.maximum(0, 0.4 + unit[:, :, 3, 2].min(axis=1))
        # Keep the strongest first performance. For the others, reward
        # candidates that cover training examples the current set misses.
        table = dist[np.ix_(n, np.flatnonzero(labels == label))]
        picks, separation = [], np.zeros_like(score)
        coverage = np.full(table.shape[1], np.inf)
        screened = {}
        for i in range(TAKES):
            cost = score - np.minimum(0.24, separation) * 0.63
            if i:
                gain = np.maximum(coverage - table, 0).mean(axis=1)
                # In the small gesture set, strongly rewarding coverage
                # promotes unsafe turns and throws with crossed legs.
                cost -= (3 if group == "gesture" else 18) * gain
            j = first_playable(cost, screened, label, clips, rigs)
            picks.append(n[j])
            score[j] = np.inf
            score[[k for k, ok in screened.items() if not ok]] = np.inf
            coverage = np.minimum(coverage, table[j])
            near = distances(x[n], x[n[j] : n[j] + 1])[:, 0]
            separation = np.minimum(separation, near) if i else near

        chosen.extend(picks)
        quality = dist[picks, nearest[picks]]
        stats[label] = {
            "candidates": len(n),
            "screened": len(screened),
            "rejected": sum(not ok for ok in screened.values()),
            "rows": [int(i // heads) for i in picks],
            "median_training_distance": round(float(np.median(quality)), 5),
        }
        print(
            f"{label:12s} {len(n):5} learned particles   nearest train {quality.mean():.4f}   "
            f"change {variation(x[picks])[0]:.3f}   first {picks[0]}"
        )
    return chosen, stats


def decode(g, rows, basis, mean, outputs=None):
    with torch.no_grad():
        codes = g(torch.from_numpy(rows)).numpy().reshape(len(rows), -1, len(basis))
        if outputs is not None:
            codes = codes[np.arange(len(outputs)), outputs]
        return codes.reshape(-1, len(basis)) @ basis + mean


def pack(group, out, preview=False, rigs=()):
    src = np.load(out / f"{group}.npz")
    saved = torch.load(out / f"{group}.pt", weights_only=False, map_location="cpu")
    cfg = saved["config"]
    if not preview and saved["step"] != cfg["steps"]:
        raise ValueError("Use a complete run")
    if (
        cfg["data"]
        != sha256(b"".join(src[k].tobytes() for k in ("codes", "weights", "basis", "mean"))).hexdigest()
    ):
        raise ValueError("Data changed after training")
    particles = saved["particles"].numpy()
    rank = src["codes"].shape[1]
    heads = len(cfg.get("heads", [None]))
    if heads > 1 and (
        cfg["heads"] != list(SETS[group])
        or cfg["labels"] != sha256(src["labels"][~src["test"]].tobytes()).hexdigest()
    ):
        raise ValueError("The training classes changed.")
    g = mlp(cfg["z"], rank * heads, cfg["width"])
    g.load_state_dict(saved["g"])
    mean, basis = src["mean"].reshape(-1), src["basis"].reshape(rank, D)
    payload = encode(g)
    packed, decoded_basis = q8(basis)
    payload += packed + mean.astype("<f").tobytes()
    _, table = q8(particles)
    # Compare 20,000 generated motions per network, including when a
    # single latent yields a pack. Select the right output in the browser.
    x = decode(g, table[: len(table) // heads], decoded_basis, mean)
    train = ~src["test"] & src["original"]
    y = src["x"].reshape(-1, D)
    picked, stats = choose(group, y[train], src["labels"][train], x, heads, rigs)
    indices = np.array(picked) // heads
    payload += q8(particles[indices])[0]
    net = {
        "heads": heads,
        "z": cfg["z"],
        "hidden": cfg["width"],
        "rank": rank,
        "takes": TAKES,
        "labels": SETS[group],
        "data": base64.b64encode(payload).decode("ascii"),
    }
    g.load_state_dict(saved["g"])
    ref = decode(g, particles[indices], basis, mean, np.array(picked) % heads)
    prepared = x[picked]
    delta = np.abs(ref - prepared)
    held = y[src["test"]]

    # Report only after selection. "Closest" is a coverage diagnostic on whole
    # captures, not a prediction error and not a judgment from an animator.
    def d(points):
        return float(np.median(distances(held, points).min(1)))

    held_by_clip = {}
    test_labels = src["labels"][src["test"]]
    for index, name in enumerate(SETS[group]):
        examples = y[train & (src["labels"] == name)]
        generated = prepared[index * TAKES : (index + 1) * TAKES]
        pairwise = distances(generated, generated)[np.triu_indices(TAKES, 1)]
        test = held[test_labels == name]
        row = {
            "train": len(examples),
            "held": len(test),
            "take_separation": round(float(np.median(pairwise)), 5),
        }
        if len(test):

            def cover(points, target=test):
                return round(float(np.median(distances(target, points).min(axis=1))), 5)

            row.update(
                mean=cover(examples.mean(0, keepdims=True)),
                first=cover(generated[:1]),
                catalog=cover(generated),
                train_nearest=cover(examples),
            )
        held_by_clip[name] = row
    quality = {
        "group": group,
        "heads": heads,
        "z": cfg["z"],
        "width": cfg["width"],
        "rank": rank,
        "recipe": "unified_v22",
        "particleGAN": cfg["pg"],
        "torch": cfg["torch"],
        "seed": 0,
        "data": cfg["data"],
        "steps": saved["step"],
        "seconds": round(saved["seconds"], 2),
        "batch": cfg["batch"],
        "training_trials": len(set(src["keys"][train])),
        "held_trials": len(set(src["keys"][src["test"]])),
        "training_windows": int(train.sum()),
        "augmented_windows": len(src["codes"]),
        "held_windows": len(held),
        "held_classes": sorted(set(src["labels"][src["test"]])),
        "payload": len(payload),
        "sha256": sha256(payload).hexdigest(),
        "quantization_mae": float(delta.mean()),
        "quantization_max": float(delta.max()),
        "held_median_distance": {
            "mean": d(mean[None]),
            "catalog": d(prepared),
            "full": d(x),
            "train": d(y[train]),
        },
        "same_label": held_by_clip,
        "actions": stats,
    }
    print(quality["held_median_distance"], "quantization MAE", delta.mean(), "raw bytes", len(payload))
    np.save(out / (group + "-served.npy"), prepared)
    return net, quality


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", type=Path, default=Path("humanoid-runs"))
    ap.add_argument("--preview", choices=list(SETS))
    ap.add_argument(
        "--check-on",
        action="append",
        type=Path,
        default=[],
        help="Repeat to check motion on additional fitted GLBs alongside Bracken.",
    )
    args = ap.parse_args()
    for rig in args.check_on:
        if not rig.is_file():
            ap.error(f"Missing fitted GLB: {rig}")
    nets, results = {}, []
    for name in [args.preview] if args.preview else SETS:
        net, report = pack(name, args.out, bool(args.preview), args.check_on)
        nets[name] = net
        results.append(report)
    (args.out / "results.json").write_text(json.dumps(results, indent=2) + "\n")
    (args.out / "net.mjs").write_text(
        "// Generated by scripts/humanoid/export.py. ParticleGAN • CMU motion capture.\n"
        "export const HUMANOID_V1 = " + json.dumps(nets, separators=(",", ":")) + ";\n"
    )
