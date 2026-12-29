"""Select ParticleGAN latents by duration, relative energy and the next sound.

Use training observations only. The grid is at short, medium and long by
soft, medium and loud, for each of neutral, rounded and spread neighbours.
The browser runs the same generator for the anchors, then interpolates the
resulting controls so an infinitesimal change in level cannot switch a pose.
"""

import itertools

import numpy as np
from corpus import V


def features(segments, name):
    s = segments[segments[:, 1] == V.index(name)]
    length = np.clip((s[:, 2] - 0.09) / 0.09, -1, 1)
    loud = np.clip(np.log(s[:, 3] + 0.015) * 0.48, -1, 1)
    rounded = np.isin(s[:, 5], [V.index(k) for k in ("ou", "oh", "rr", "sh")])
    spread = np.isin(s[:, 5], [V.index(k) for k in ("ee", "ih", "ss")])
    return np.column_stack((np.ones(len(s)), length, loud, rounded, spread))


def select(real, train_x, particles):
    # Fit conditional means of the training controls. Select actual generator
    # samples near those means. Never store the regression or target vectors.
    fit = np.linalg.lstsq(train_x, real, rcond=None)[0]
    grid = [
        [1, x, y, kind == 1, kind == 2] for kind, x, y in itertools.product(range(3), range(-1, 2), range(-1, 2))
    ]
    desired = (np.array(grid) @ fit).clip(0, 1)
    scale = np.maximum(real.std(0), 0.04)
    return np.array([np.sum(((particles - goal) / scale) ** 2, axis=1).argmin() for goal in desired])


def predict(x, table):
    base = (x[:, 3] + 2 * x[:, 4]).astype(int) * 9
    a, b = (x[:, 1:3] + 1).T
    i, j = np.minimum(a, 1).astype(int), np.minimum(b, 1).astype(int)
    u, v = (a - i)[:, None], (b - j)[:, None]
    k = base + i * 3 + j
    return (1 - u) * ((1 - v) * table[k] + v * table[k + 1]) + u * ((1 - v) * table[k + 3] + v * table[k + 4])
