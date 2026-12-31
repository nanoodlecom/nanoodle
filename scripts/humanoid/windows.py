"""Turn verified CMU skeletons into comparable in-place action windows.

Each sample is one complete motion, resampled to 32 instants. The network
learns a distribution over whole sequences instead of unrelated poses.
"""

import argparse
import itertools
from collections import Counter
from pathlib import Path

import numpy as np
from captures import FPS, captures, unit
from scipy.interpolate import CubicSpline
from scipy.ndimage import gaussian_filter1d
from scipy.signal import find_peaks

FRAMES = 32
SETS = {
    "travel": ("Idle", "Look", "Walk", "Run", "Sneak", "Limp", "Backpedal", "Sidestep"),
    "gesture": ("Recoil", "Stagger", "Throw", "Taunt", "Laugh", "Bow"),
    "action": ("Jump", "Punch", "Jab", "Kick", "Slash", "Block", "Dodge", "Duck", "Flinch", "Wave"),
}
# Entire trials stay out of the fit. Re-indexed duplicates must share a split.
TEST = {
    "08_01",
    "08_02",
    "08_03",
    "35_06",
    "35_09",
    "35_20",
    "35_26",
    "09_09",
    "09_10",
    "09_11",
    "16_22",
    "16_35",
    "16_55",
    "139_34",
    "139_24",
    "143_41",
    "140_07",
    "139_04",
    "139_15",
    "118_05",
    "118_10",
    "118_15",
    "118_20",
    "118_25",
    "118_30",
    "16_07",
    "144_06",
    "144_10",
    "144_08",
    "144_27",
    "144_21",
    "144_14",
    "143_23",
    "02_08",
    "113_01",
    "111_01",
    "136_25",
    "136_26",
    "77_09",
    "111_37",
    "113_27",
    "141_16",
    "142_16",
    "13_15",
    "113_24",
    "34_01",
    "19_10",
}
CYCLES = set(SETS["travel"])
# x,y,z channels for each of 16 directions and root sway, lift, surge
WEIGHTS = np.array([0.85, 0.7, 1, 1, 0.77, 0.72] + [1, 1, 1, 1, 0.55] * 2 + [2.5, 1.5])[:, None]


def directions(c):
    v = [c.rot[k][:, :, axis] for k in ("root", "thorax", "head") for axis in (0, 1)]
    for side in "lr":
        for a, b in (
            ("humerus", "radius"),
            ("radius", "hand"),
            ("femur", "tibia"),
            ("tibia", "foot"),
            ("foot", "toes"),
        ):
            v.append(unit(c.pos[side + b] - c.pos[side + a]))
    # Estimate time off the ground from sole clearance, not from pelvis height.
    feet = np.minimum(
        c.feet[:, :, 1] - 0.07, np.stack([c.pos[side + "toes_end"][:, 1] for side in "lr"], axis=1) - 0.012
    )
    y = feet.min(1)
    lift = np.maximum(0, (y - np.quantile(y, 0.1)) / c.height - 0.012)
    travel = (c.root - c.root[0]) / c.height
    travel[:, 1] = lift
    # Preserve *which* foot is planted independently of the target's foot size.
    # Either end can be the fulcrum of a step. Speed is in metres per second.
    toe = np.stack([c.pos[side + "toes_end"] for side in "lr"], axis=1)

    def speed(p):
        velocity = gaussian_filter1d(np.gradient(p, axis=0) * FPS, 1.7, axis=0)
        return np.linalg.norm(velocity, axis=-1)

    floor = np.quantile(feet, 0.06, axis=0)
    clearance = np.maximum(0, (feet - floor) / c.height - 0.009)
    planted = np.exp(-((np.minimum(speed(c.feet), speed(toe)) / 0.32) ** 2) - 22 * clearance)
    contact = np.column_stack((clearance, (planted[:, 0] - planted[:, 1]) * 0.35))
    return np.stack([*v, travel, contact], axis=1)


def window(c, samples, name, a, b, mirror=False):
    fwd = unit(c.front[int(a) : int(b)].mean(0))
    axes = np.stack([np.cross([0, 1, 0], fwd), [0, 1, 0], fwd], axis=-1)
    x = samples(np.linspace(a, b, FRAMES))
    x[:, :17] = x[:, :17] @ axes
    root = x[:, 16]
    # Remove linear travel. A Game controls where its character goes.
    root[:, ::2] -= np.linspace(root[0, ::2], root[-1, ::2], FRAMES)
    root[:, ::2] -= root[:, ::2].mean(0)
    if name not in ("Run", "Jump"):
        root[:, 1] = 0
    if mirror:
        x = x[:, [*range(6), *range(11, 16), *range(6, 11), 16, 17]]
        x[:, :17, 0] *= -1
        x[:, 17] = x[:, 17, [1, 0, 2]] * [1, 1, -1]
        x[:, [0, 2, 4]] *= -1
    if name in CYCLES:
        # Match endpoints and smooth velocities across the seam.
        d = (x[-1] - x[0]) * 0.5
        w = np.clip((np.abs(np.linspace(-1, 1, FRAMES)) - 0.46) / 0.54, 0, 1)
        t = np.sign(np.linspace(-1, 1, FRAMES)) * (w * w * (3 - 2 * w))
        x = x - t[:, None, None] * d
        x[:-1] = gaussian_filter1d(x[:-1], 0.9, axis=0, mode="wrap")
        x[-1] = x[0]
    else:
        x = gaussian_filter1d(x, 0.62, axis=0)
    return x


def segment_recorder(key, c, rows):
    samples = CubicSpline(np.arange(len(c.t)), directions(c))
    size = len(c.t) - 1

    def add(name, a, b, mirror=False, both=False):
        if a < 0 or b > size or b - a < 16:
            return
        # Time warps and small changes of the cut, never extra recordings.
        margins = (
            [(0, 0)] if key in TEST else [(0, 0), (-0.04, -0.04), (0.04, 0.04), (-0.035, 0.035), (0.04, -0.04)]
        )
        for flip in [False, True] if both else [mirror]:
            for start, end in margins:
                lo, hi = max(0, a + start * (b - a)), min(size, b + end * (b - a))
                x = window(c, samples, name, lo, hi, flip)
                rows.append((name, key, key in TEST, a, b, flip, not start, x))

    return add


def segment(data):
    rows = []
    for key, c in data.items():
        s, n = (int(part) for part in key.split("_"))
        size = len(c.t) - 1
        add = segment_recorder(key, c, rows)

        label = None
        if (
            s in (7, 8)
            or key in ("02_01", "02_02", "143_32", "139_28", "139_30")
            or (s == 16 and n in [15, 16, 21, 22, 31, 32])
            or (s == 35 and n < 17)
        ):
            label = "Walk"
        if (
            s == 9
            or key in ("02_03", "143_42", "139_10")
            or (s == 35 and 17 <= n <= 26)
            or (s == 16 and n in (35, 36, 45, 46, 55, 56))
        ):
            label = "Run"
        if key in ("17_03", "17_04", "143_41", "136_09", "136_10") or (s == 139 and n in (29, 31, 32, 33, 34)):
            label = "Sneak"
        if s == 139 and n in (19, 20, 22, 23, 24) or key in ("77_19", "77_20", "105_24"):
            label = "Limp"
        if key in ("76_09", "143_39", "76_11", "113_01", "111_01", "136_25", "136_26"):
            label = "Backpedal"
        if key in ("139_14", "139_15", "143_40"):
            label = "Sidestep"
        if label:
            v = c.depth("lfoot") - c.depth("rfoot")
            side = label == "Sidestep"
            if side:
                v = ((c.feet[:, 0] - c.feet[:, 1]) * c.lateral).sum(axis=1)
            for mirror in (False, True):
                if mirror and side:
                    break
                peaks = find_peaks(
                    gaussian_filter1d(-v if mirror else v, 1), distance=23, prominence=0.1 if not side else 0.12
                )[0]
                for a, b in itertools.pairwise(peaks):
                    diff = c.root[b] - c.root[a]
                    fwd = unit(c.front[a:b].mean(0))
                    dx = np.cross([0, 1, 0], fwd) @ diff
                    dz = fwd @ diff
                    if not 25 <= b - a <= 120 or c.front[a:b].mean(0) @ fwd < 0.9:
                        continue
                    if (side and abs(dx) < 0.38) or (not side and dz * (-1 if label == "Backpedal" else 1) < 0.35):
                        continue
                    add(label, a, b, mirror=dx < 0 if side else mirror)
            continue

        if s == 118 or s == 16 and n < 8 or key in ("02_04", "143_05", "143_06"):
            peak = np.argmax(c.feet[:, :, 1].min(1))
            if c.feet[peak, :, 1].min() > 0.23:
                add("Jump", max(0, peak - 54), min(size, peak + 51), both=True)
        if key in ("02_05", "143_23", "144_13", "144_14", "144_20", "144_21", "17_10", "79_08", "80_10"):
            for hand in "lr":
                reach = c.depth(hand + "hand")
                for p in find_peaks(reach, height=0.49, prominence=0.16, distance=22)[0]:
                    fast = s == 144
                    add(
                        "Jab" if fast else "Punch", p - (15 if fast else 23), p + (16 if fast else 24), hand == "l"
                    )
        if key in ("135_04", "144_05", "144_06", "144_09", "144_10", "143_24"):
            for i in range(2):
                for p in find_peaks(c.feet[:, i, 1], height=0.76, prominence=0.5, distance=48)[0]:
                    add("Kick", p - 36, p + 39, i == 0)
        if key in ("02_07", "02_08"):
            # Downward two-handed swords from a high guard.
            both = sum(c.pos[h + "hand"][:, 1] - c.pos[h + "humerus"][:, 1] for h in "lr")
            for p in find_peaks(both, height=0.34, distance=82)[0]:
                add("Slash", p - 24, p + 66, both=True)
        if key in ("144_07", "144_08", "144_26", "144_27"):
            arm = "l" if n in (7, 8) else "r"
            for p in find_peaks(
                c.pos[arm + "hand"][:, 1] - c.pos[arm + "humerus"][:, 1], height=0.07, distance=78, prominence=0.17
            )[0]:
                add("Block", p - 36, p + 42, arm == "l")
        if key in ("140_06", "140_07", "139_02", "137_28", "82_08"):
            for a in range(0, min(size, 460 if s == 82 else size) - 150, 46):
                if np.linalg.norm(c.root[a : a + 150] - c.root[a], axis=1).max() < 0.23:
                    add("Idle", a, a + 150, both=True)
        if key in ("139_01", "139_03", "139_04", "139_26", "139_27", "82_08"):
            for a in range(0, min(size, 460 if s == 82 else size) - 156, 48):
                if np.linalg.norm(c.root[a : a + 156] - c.root[a], axis=1).max() < 0.51:
                    add("Look", a, a + 156, both=True)
        if key == "76_03":
            for p in (141, 265, 431):
                add("Dodge", p - 30, p + 33, both=True)
        if key == "139_09":
            add("Duck", 65, 240, both=True)
            add("Duck", 285, 463, both=True)
        if key == "79_73":
            for a, b in [(30, 117), (252, 337), (380, 487), (470, 600)]:
                add("Flinch", a, b, both=True)
        if key == "76_04":
            add("Flinch", 10, 88, both=True)
        if key == "143_25":
            for a in (0, 18, 31):
                add("Wave", a, a + 120, True)
        if key in ("111_37", "113_27", "141_16"):
            add("Wave", 0, min(120, size))
        if key == "77_09":
            add("Duck", 199, 451, both=True)
            add("Duck", 580, 899, both=True)
        if key == "142_16":
            for p in (114, 2201, 2580):
                add("Flinch", p - 40, p + 53, both=True)

        # Impact and loss of balance. Cut *before* the fall to stay upright.
        if key == "90_17":
            for a, b in [(140, 184), (151, 186), (158, 184)]:
                add("Recoil", a, b, both=True)
        if key == "90_18":
            for a, b in [(14, 51), (22, 53), (30, 54)]:
                add("Recoil", a, b, both=True)
        if key == "104_13":
            for a, b in [(2, 108), (14, 105), (178, 271), (183, 273)]:
                add("Stagger", a, b, both=True)
        if key in ("124_01", "124_02", "111_33", "113_24", "141_11", "33_01", "34_01"):
            arm = c.pos["rhand"] - c.pos["rhumerus"]
            speed = np.linalg.norm(np.gradient(arm, axis=0) * FPS, axis=1)
            for p in find_peaks(speed, distance=60, height=3.3)[0]:
                if arm[p - 10 : p + 10, 1].max() > -0.08 and c.depth("rhand")[p : p + 14].max() > 0.27:
                    add("Throw", p - 37, p + 41)
        if key in ("18_10", "19_10"):
            p = 777 if key == "18_10" else 732
            add("Taunt", p - 75, p + 63, both=True)
        if key == "80_48":
            for a, b in [(156, 301), (635, 778), (803, 973)]:
                add("Taunt", a, b, both=True)
        if key in ("79_70", "80_44", "13_14", "13_15", "13_16"):
            for p in find_peaks(-c.depth("head"), height=0.045, prominence=0.18, distance=125)[0]:
                add("Laugh", p - 72, p + 86, both=True)
        if key in ("111_02", "113_02"):
            a, b = (30, 198) if key == "111_02" else (7, 181)
            for shift in (-6, 0, 6):
                add("Bow", a + shift, b + shift, both=True)
    return rows


def build(rows, group, out):
    subset = [r for r in rows if r[0] in SETS[group]]
    labels, keys, test, start, stop, flip, original, x = (np.asarray(a) for a in zip(*subset))
    print(group, len(set(keys)), "trials. Train windows with augmentation:", Counter(labels[~test]))
    print("Test windows:", Counter(labels[test]))
    assert set(labels[~test]) == set(SETS[group]) and not set(keys[test]) & set(keys[~test])
    # Balanced within each action. A principal component basis compresses
    # the 1,728 numbers in a sequence and guarantees temporal smoothness.
    train = x[~test]
    counts = Counter(labels[~test])
    weights = np.array([1 / counts[label] for label in labels[~test]]) / len(counts)
    mean = np.einsum("n,ntjk->tjk", weights, train)
    raw = ((train - mean) * WEIGHTS).reshape(len(train), -1)
    _, sigma, v = np.linalg.svd(raw * np.sqrt(weights[:, None]), full_matrices=False)
    rank = 64 if group == "action" else 48
    scale = sigma[:rank] ** 0.65 * 1.4
    codes = (raw @ v[:rank].T) / scale
    basis = (v[:rank] * scale[:, None]).reshape(rank, FRAMES, -1, 3) / WEIGHTS
    print("rank", rank, "variance retained", round((sigma[:rank] ** 2).sum() / (sigma**2).sum(), 5))
    np.savez_compressed(
        out / (group + ".npz"),
        labels=labels,
        keys=keys,
        test=test,
        start=start,
        stop=stop,
        flip=flip,
        original=original,
        x=x.astype("f"),
        weights=weights,
        mean=mean.astype("f"),
        basis=basis.astype("f"),
        codes=codes.astype("f"),
    )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--data", type=Path, default=Path("humanoid-runs/data"))
    parser.add_argument("--out", type=Path, default=Path("humanoid-runs"))
    parser.add_argument("--fetch", action="store_true")
    args = parser.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    rows = segment(captures(args.data, args.fetch))
    for group in SETS:
        build(rows, group, args.out)
    print("Selected recordings:", len({r[1] for r in rows}))
