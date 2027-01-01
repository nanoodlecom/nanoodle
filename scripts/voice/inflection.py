"""Measure connected vowel-to-vowel pitch, duration and loudness trajectories.

The delivery network already supplies the broad shape of the phrase. During
training that shape came from the recording and included part of the smaller
movement, which would go missing with a more neutral delivery at inference.
Restore that part of the local motion before fitting the ParticleGAN.
"""

import argparse
from pathlib import Path

import numpy as np
import torch
from accents import CONTEXTS
from phrases import CHARACTERS, MEAS, PHONES, STEPS
from scipy.ndimage import gaussian_filter1d
from train import Articulate


def spans(values, j, i, k):
    """Two neighbours, the approach and departure, and the held vowel."""
    at = np.array(
        [
            j + 0.5,
            (j + i + 0.5) * 0.5,
            i,
            i + 0.25,
            i + 0.5,
            i + 0.75,
            i + 1,
            (i + 1 + k + 0.5) * 0.5,
            k + 0.5,
        ]
    )
    return np.interp(at * STEPS - 0.5, np.arange(len(values)), values)


def gestures(x, y, predicted, *, adjacent=False, positions=False):
    vowels = np.flatnonzero(x[:, -9] > 0.5)
    if not len(vowels):
        return
    ref = y[:, 1:].reshape(-1, STEPS, MEAS)
    delta = y - predicted
    shape = delta[:, 1:].reshape(-1, STEPS, MEAS)
    center = np.median(shape[vowels, :, 0])
    delivery = x[:, -3] * 6
    local = delivery - gaussian_filter1d(delivery, 4.0, mode="nearest")
    pitch = (shape[:, :, 0] - center + local[:, None] * 0.85).reshape(-1)
    pitch = gaussian_filter1d(pitch, 1.35, mode="nearest")
    energy = shape[:, :, 1]
    time = delta[:, 0]
    for n, i in enumerate(vowels):
        if (ref[i, :, 2] > 0.5).sum() < 5:
            continue
        j = max(1, i - 3, vowels[n - 1] if n else 1)
        k = min(len(x) - 2, i + 3, vowels[n + 1] if n + 1 < len(vowels) else len(x) - 2)
        strong = x[i, -13] > 0.5 and x[i, -14] < 0.5
        category = int(strong) + 2 * int(i == vowels[-1])
        curve = spans(pitch, j, i, k)
        # Class labels express the main cues. The joint row retains any local
        # coupling between the pitch excursion, vowel length and energy.
        timing = [
            time[i],
            time[j + 1 : i].mean() if i > j + 1 else 0.0,
            time[i + 1 : k].mean() if k > i + 1 else 0.0,
        ]
        level = energy[i].reshape(3, 3).mean(1)
        center_row = np.r_[curve.clip(-6, 6), np.clip(timing, -0.55, 0.55), level.clip(-0.7, 0.7)]
        if positions:
            yield category, (i, center_row)
            continue
        if not adjacent:
            yield category, center_row
            continue

        # Jointly fit the neighbouring vowels. Each generated row predicts
        # the previous and following nuclei as well as the one it realizes.
        # At inference score those predictions against other *generated*
        # rows, using the known stress of the neighbouring vowels as a cue.
        def flank(q, i=i):
            if q < 0 or q >= len(vowels):
                return np.zeros(6)
            v = vowels[q]
            if np.any(x[min(i, v) + 1 : max(i, v), 0] > 0.5):
                return np.zeros(6)
            tone = pitch[v * STEPS : (v + 1) * STEPS].reshape(3, 3).mean(1)
            stress = 1 if x[v, -13] > 0.5 and x[v, -14] < 0.5 else -1
            return np.r_[
                tone.clip(-6, 6), time[v].clip(-0.55, 0.55), energy[v, 2:7].mean().clip(-0.7, 0.7), stress
            ]

        yield category, np.r_[center_row, flank(n - 1), flank(n + 1)]


@torch.no_grad()
def measure(data, source, out, blend, adjacent=False):
    torch.set_num_threads(1)
    state = torch.load(source, map_location="cpu", weights_only=True)
    cfg = state["config"]
    net = Articulate.from_config(cfg).eval()
    net.load_state_dict(state["model"])
    for si, name in enumerate(CHARACTERS):
        parts = [{} for _ in CONTEXTS]
        with np.load(data / (name + "-phrases.npz"), allow_pickle=False) as f:
            for key in ("train", "dev", "test"):
                rows = [[] for _ in CONTEXTS]
                X, Y, n = [f[key + suffix] for suffix in ("x", "y", "n")]
                X[:, len(PHONES) + si] = 1.0 - blend
                X[:, len(PHONES) + (si + 2) % 4] = blend
                where = 0
                for size in n:
                    x, y = X[where : where + size], Y[where : where + size, 1:]
                    where += size
                    pred = net(torch.from_numpy(x)[None])[0] * state["scale"] + state["center"]
                    for k, values in gestures(x, y, pred.numpy(), adjacent=adjacent):
                        rows[k].append(values)
                for target, bank in zip(parts, rows):
                    target[key] = np.asarray(bank, dtype="f")
                    assert target[key].shape[1] == (27 if adjacent else 15) and np.isfinite(target[key]).all()
        for kind, bank in zip(CONTEXTS, parts):
            label = name + "-" + kind
            dest = out / label
            dest.mkdir(exist_ok=False, parents=True)
            np.savez(dest / "accents.npz", speakers=np.array([label]), **bank)
            print(
                label,
                *(len(v) for v in bank.values()),
                bank["train"].std(0)[[1, 4, 9, 13]].round(2),
                flush=True,
            )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("data", "source", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--blend", type=float, default=0.29)
    p.add_argument("--adjacent", action="store_true")
    args = p.parse_args()
    measure(args.data, args.source, args.out, args.blend, args.adjacent)
