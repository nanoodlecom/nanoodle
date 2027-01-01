"""Fit a continuous pulse-to-filter map on real training pulses only."""

import numpy as np
from conditional import examples

# The targets are acoustic design choices. The readout has no access to the
# speaker ID at inference. Each row holds a stage pitch and filter coefficients.
TARGETS = np.array(
    [
        [185, 0.82, 0, 0.18, 0],
        [109, 0, 0.785, 0, 0.215],
        [201, 0.18, 0, 0.82, 0],
        [119, 0, 0.16, 0, 0.84],
    ]
)
BANK = 128


def signature(pulses):
    unit = pulses.astype("d")
    unit /= np.linalg.norm(unit, axis=-1, keepdims=True).clip(1.0e-8)
    return unit.mean(-2)


def collect(banks):
    # Non-overlapping groups, identical to the number served to the game.
    rows = [signature(a[: len(a) // BANK * BANK].reshape(-1, BANK, 48)) for a in banks]
    return np.concatenate(rows), np.repeat(np.arange(len(rows)), [len(a) for a in rows])


def radial(x, centers, width):
    logits = -np.square(x[:, None, :] - centers).sum(-1) / width
    scores = np.exp(logits - logits.max(axis=1, keepdims=True))
    return scores / scores.sum(axis=1, keepdims=True)


def fit(labels, blend=None, pitch_range=1.0):
    targets = TARGETS.copy()
    if blend is not None:
        if not 0.0 <= blend < 0.5:
            raise ValueError("Preserve the leading filter channel for each speaker")
        eye = np.eye(len(targets))
        targets[:, 1:] = eye * (1 - blend) + np.roll(eye, 2, axis=0) * blend
    if not 0.0 < pitch_range <= 3.0:
        raise ValueError("Expected a pitch range multiplier between 0 and 3")
    # Space close voices around their pair's geometric mean in semitones.
    if pitch_range != 1.0:
        hz = targets[:, 0]
        center = np.sqrt(hz * np.roll(hz, 2))
        targets[:, 0] = center * (hz / center) ** pitch_range
    banks = examples(labels, "pulses", "train")
    x, speaker = collect(banks)
    centers = np.stack([signature(a) for a in banks]).round(6)
    # Use the lower quartile of the within-class distances as a robust
    # bandwidth. Distances and the width are both squared.
    offsets = np.square(x - centers[speaker]).sum(1)
    width = round(float(np.quantile(offsets, 0.25)), 9)
    weights = radial(x, centers, width)
    # Fit the pitch and timbre together. Limit the map to interpolating the
    # supervised filter's channels, including on unusual pulse shapes.
    head = np.linalg.lstsq(weights, targets[speaker], rcond=None)[0]
    head[:, 1:] = np.maximum(0, head[:, 1:])
    head[:, 1:] /= head[:, 1:].sum(axis=1, keepdims=True)
    return {"centers": centers.tolist(), "width": width, "head": head.round(7).tolist()}


def fitted_profile(saved, blend, pitch_range):
    """Reuse the fitted pulse map without shipping individual training pulses."""
    if saved["blend"] != blend or saved["pitch_range"] != pitch_range:
        raise ValueError("Use the blend and pitch range of the saved pulse map")
    mapping = saved["readout"]
    centers = np.asarray(mapping["centers"])
    head = np.asarray(mapping["head"])
    width = mapping["width"]
    if (
        set(mapping) != {"centers", "head", "width"}
        or centers.shape != (4, 48)
        or head.shape != TARGETS.shape
        or centers.dtype.kind not in "fi"
        or head.dtype.kind not in "fi"
        or not np.isfinite(centers).all()
        or not np.isfinite(head).all()
        or type(width) not in (int, float)
        or not 0 < width < float("inf")
        or not (head[:, 0] > 0).all()
        or (head[:, 1:] < 0).any()
        or not np.allclose(head[:, 1:].sum(axis=1), 1, rtol=0, atol=1e-6)
    ):
        raise ValueError("Invalid pulse map for this cast")
    return mapping


def predict(profile, x):
    return radial(x, np.array(profile["centers"]), profile["width"]) @ np.array(profile["head"])
