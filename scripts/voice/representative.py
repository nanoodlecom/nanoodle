"""Select a small set of distinct ParticleGAN outputs using empirical quantiles.

The full served generation is the reference. Only prior indices change.
We keep the four deliberate phrase shapes fixed. Decisions depend on the
learned generator alone, without access to validation or test recordings.
"""

import numpy as np


def intervals(x, n):
    """Mean of each 1/n interval of a sorted empirical quantile function."""
    m = len(x)
    if not 0 < n <= m:
        raise ValueError("More requested bins than available rows")
    ordered = np.sort(x, axis=0)
    split, remainder = np.divmod(np.arange(n + 1) * m, n)
    partial = np.vstack([np.zeros(x.shape[1]), ordered.cumsum(0, dtype="d")])
    integral = partial[split] + ordered[split.clip(max=m - 1)] * (remainder[:, None] / n)
    return np.diff(integral, axis=0) * (n / m)


def select(x, start, locked=0, rounds=8):
    """Alternate monotone 1D transport and nearest distinct prior rows.

    With the order in each column held fixed, squared distance separates
    by row. Move each free representative to its best available row. Then
    reorder each column, which cannot increase the objective either.
    """
    x = np.asarray(x, dtype="d")
    ids = np.array(start, copy=True)
    n = len(ids)
    if (
        x.ndim != 2
        or not np.isfinite(x).all()
        or not x.shape[1]
        or ids.ndim != 1
        or ids.dtype.kind not in "iu"
        or len(set(ids)) != n
        or not 0 <= locked < n
        or min(ids) < 0
        or max(ids) >= len(x)
        or rounds < 1
    ):
        raise ValueError("Use a finite matrix and distinct valid starting indices")
    free = n - locked
    means = intervals(x, n)
    columns = np.arange(x.shape[1])

    def targets():
        order = np.argsort(x[ids], axis=0, kind="stable")
        result = np.empty_like(means)
        result[order, columns] = means
        return result

    goals = targets()
    loss = [np.square(x[ids] - goals).mean()]
    norm = np.square(x).sum(1)
    taken = np.zeros(len(x), dtype=bool)
    taken[ids] = True
    for _ in range(rounds):
        distance = goals[:free] @ x.T
        distance *= -2
        distance += norm
        changed = False
        for i, score in enumerate(distance):
            j = ids[i]
            taken[j] = False
            score[taken] = np.inf
            k = score.argmin()
            if score[k] < score[j] - 1.0e-11:
                ids[i] = k
                changed = True
            taken[ids[i]] = True
        if not changed:
            break
        goals = targets()
        loss.append(np.square(x[ids] - goals).mean())
        if loss[-1] > loss[-2] + 1.0e-10:
            raise ArithmeticError("Row substitution increased the discrepancy")
    return ids.tolist(), [float(v) for v in loss]


def syllables(values, initial, n):
    """Also preserve rising and falling motions between the nine pitch anchors."""
    if not len(initial) <= n <= 96 or values.shape[1] not in (15, 27) or n > len(values):
        raise ValueError("Use the connected accent bank with 32 to 96 representatives")
    x = values.astype("d")

    def normalize(a):
        return (a - a.mean(0)) / a.std(0).clip(1.0e-4)

    features = np.column_stack(
        [normalize(x), 0.73 * normalize(np.diff(x[:, :9], axis=1)), 0.6 * normalize(x[:, 5:9] - x[:, :4])]
    )
    extra = n - len(initial)
    if extra:
        # Fill with distinct indices, spaced across the pitch directions.
        candidates = np.argsort(x[:, 6] - x[:, 2] + 0.16 * x[:, 4], kind="stable")
        candidates = candidates[~np.isin(candidates, initial)]
        insert = candidates[np.floor((np.arange(extra) + 0.5) * len(candidates) / extra).astype(int)]
        initial = list(initial[:-4]) + insert.tolist() + list(initial[-4:])
    return select(features, initial, locked=4)


def grain_features(rows):
    """Time and spectral moments after the same centering and RMS as playback."""
    x = np.asarray(rows, dtype="d")
    if x.ndim != 2 or x.shape[1] != 64 or not np.isfinite(x).all():
        raise ValueError("Expected finite 4 ms learned grains")
    x = x - x.mean(0)
    x /= np.sqrt((x * x).mean(1, keepdims=True)).clip(1.0e-6)
    power = np.abs(np.fft.rfft(x)[:, 1:]) ** 2 / 64.0
    bands = power.reshape(len(x), 8, 4).mean(-1)
    # Match both the spectrum of a long exhalation and the much wider
    # variation in energy and envelope from grain to grain.
    local = x.reshape(len(x), 8, 8)
    return np.column_stack(
        (
            bands,
            0.52 * np.sqrt(bands),
            0.20 * np.minimum(bands, 1.0),
            0.32 * np.mean(local**2, 2),
            0.11 * np.mean(local, 2),
        )
    )


def select_breath(generated, examples, count=512, changes=192):
    """Select the *same* learned prior rows for every speaker.

    Propose replacing one used row at a time. Precompute one embedding
    per prior ID across all the readers. Compare the selected mean to
    statistics of training data. Never edit a latent, draw a new one or
    consult a dev or test recording. Validate the re-centered quantized
    bank separately with verify.py.
    """
    if (
        not generated
        or len(generated) != len(examples)
        or len(set(map(len, generated))) != 1
        or not 2 <= count <= len(generated[0])
        or changes < 0
    ):
        raise ValueError("Expected equally sized prior tables for all roles")
    blocks = []
    for pred, real in zip(generated, examples, strict=True):
        target = grain_features(real)
        mean = target.mean(0)
        # In power bands, penalize relative differences so that loud
        # fricatives cannot hide an error in the quieter bands.
        scale = np.maximum(mean[:8], 0.20)
        scale = np.r_[scale, np.sqrt(scale), np.ones(24)]
        blocks.append((grain_features(pred) - mean) / scale)
    x = np.ascontiguousarray(np.column_stack(blocks))
    squared = np.sum(x * x, axis=1)
    ids = np.arange(count)
    used = np.arange(len(x)) < count
    total = x[:count].sum(0)
    score = np.dot(total, total)
    start = score
    for k in range(changes):
        # Remove the largest projection on the residual. With this
        # choice fixed the best unused substitution has a closed form.
        drop = np.argmax(2 * (x[ids] @ total) - squared[ids])
        remainder = total - x[ids[drop]]
        d = 2 * (x @ remainder) + squared
        d[used] = np.inf
        add = np.argmin(d)
        proposal = remainder + x[add]
        value = np.dot(proposal, proposal)
        if value + 1.0e-12 >= score or used[add]:
            break
        used[ids[drop]] = False
        used[add] = True
        ids[drop] = add
        score = value
        total = proposal
    adjust = lambda x: float((x / len(total)) ** 0.5 / count)
    return ids.tolist(), {
        "initial": adjust(start),
        "final": adjust(score),
        "replaced": int((ids >= count).sum()),
    }
