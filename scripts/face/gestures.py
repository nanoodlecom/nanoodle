"""Art direction for one portable set of normalized facial gestures.

The inputs are a fitted rig and automatically aligned speech. The shape
coefficients are authored animation targets, not face tracking data.
"""

import json
import struct
from pathlib import Path

import numpy as np

from corpus import TRAIN, V

MOUTH = ["jawOpen", "mouthStretch", "mouthPucker", "mouthPress", "lipBite", "tongueUp", "upperLipRaise"]
FACE = ["smile", "frown", "blinkLeft", "blinkRight", "browUp", "browDown"]
# Jaw, spread, round, seal, bite, tongue tip, upper lip. Lip seal has priority.
SPEECH = {
    "vowel": {
        "aa": [0.86, 0.09, 0.02, 0, 0, 0.03, 0.16],
        "ee": [0.49, 0.47, 0.02, 0, 0, 0.03, 0.23],
        "ih": [0.24, 0.87, 0.01, 0, 0, 0.04, 0.30],
        "oh": [0.57, 0.01, 0.64, 0, 0, 0.01, 0.06],
        "ou": [0.25, 0, 0.93, 0, 0, 0, 0.02],
    },
    "consonant": {
        "mbp": [0, 0.04, 0.04, 0.97, 0, 0, 0],
        "fv": [0.07, 0.23, 0.01, 0.02, 0.94, 0, 0.43],
        "ss": [0.085, 0.69, 0, 0.04, 0.02, 0.09, 0.33],
        "sh": [0.15, 0.03, 0.61, 0, 0, 0.10, 0.24],
        "l": [0.35, 0.22, 0.04, 0, 0.02, 0.93, 0.21],
        "dd": [0.205, 0.17, 0.06, 0, 0.02, 0.27, 0.11],
        "rr": [0.31, 0.03, 0.43, 0, 0, 0.05, 0.07],
    },
}
EXPRESSION = {
    "happy": [0.90, 0, 0.095, 0.095, 0.29, 0],
    "worried": [0, 0.77, 0.02, 0.02, 0.64, 0],
    "surprised": [0.085, 0, 0, 0, 0.96, 0],
    "focused": [0.015, 0.16, 0.16, 0.16, 0.01, 0.84],
    "blink": [0, 0, 1, 1, 0, 0.05],
    "wink": [0.54, 0, 0.99, 0.04, 0.12, 0.08],
}
GROUPS = {**SPEECH, "expression": EXPRESSION}


def port_names(path):
    data = Path(path).read_bytes()
    if data[:4] != b"glTF":
        raise ValueError("Give --rig a fitted GLB.")
    length = struct.unpack_from("<I", data, 12)[0]
    rig = json.loads(data[20 : 20 + length])["asset"]["extras"]["nanoodleFace"]
    controls = sorted({k for _, keys in rig["bindings"] for k in keys if k})
    if rig["version"] != 1 or controls != sorted(MOUTH + FACE):
        raise ValueError("Train the reference set on a complete version 1 Face Rig.")
    return controls


def segments(root, split):
    # Preserve correlations between timing, energy and neighbouring labels.
    rows = []
    for speaker in TRAIN:
        with np.load(root / (speaker + ".npz")) as src:
            seg = src["segments"]
            rows.append(seg[src["split"][seg[:, 0].astype(int)] == split])
    return np.concatenate(rows)


def pool(root, group, split):
    rng = np.random.default_rng({"train": 312, "dev": 313, "test": 314}[split])
    seg = segments(root, split)
    result = {}
    for name, target in GROUPS[group].items():
        base = np.asarray(target)
        if group == "expression":
            # A separate animation library. Its timing and asymmetry are designed.
            n = {"train": 8192, "dev": 1024, "test": 1024}[split]
            stress = rng.beta(3, 2, size=(n, 1))
            x = base * (0.67 + 0.45 * stress)
            x[:, 2:4] += rng.normal(0, 0.022, (n, 2))
            if name in ("blink", "wink"):
                x[:, 2] = 0.97 + rng.uniform(0, 0.03, n)
                if name == "blink":
                    x[:, 3] = x[:, 2]
            attack = (0.21 if name in ("blink", "wink") else 0.56) + 0.10 * rng.normal(size=n)
            release = attack + rng.uniform(0.065, 0.3, n)
        else:
            s = seg[seg[:, 1] == V.index(name)]
            n = len(s)
            duration = np.clip((s[:, 2] - 0.09) / 0.09, -1, 1)
            loud = np.clip(np.log(s[:, 3] + 0.015) * 0.48, -1, 1)
            intensity = 0.92 + 0.14 * duration + 0.19 * loud
            x = base * (0.96 + 0.22 * (intensity[:, None] - 0.9))
            x[:, 0] = base[0] * intensity
            # Rounded vowels anticipate or carry into a neighbour, as does spread.
            for dim, names in [(2, ("ou", "oh", "rr", "sh")), (1, ("ee", "ih", "ss"))]:
                near = np.isin(s[:, 4:6], [V.index(k) for k in names])
                x[:, dim] += (0.075 * near[:, 0] + 0.14 * near[:, 1]) * (1 - x[:, dim])
            if name == "mbp":
                x[:, 3] = 0.965 + rng.uniform(0, 0.035, n)
            attack = 0.47 + 0.23 * duration + 0.065 * loud + 0.09 * (s[:, 4] == 0)
            release = 0.50 + 0.22 * duration - 0.07 * loud + 0.13 * (s[:, 5] == 0)
        x += rng.normal(size=x.shape) * (0.009 + 0.052 * base)
        if name == "mbp":
            x[:, [0, 4, 5, 6]] = 0
        result[name] = np.clip(np.column_stack([x, attack, release]), 0, 1).astype(np.float32)
    return result
