"""Calibrate the audible band levels of individual phones on training lines.

Compare entire performances in the actual player to the same phones read by
the training speakers. Keep the per-phone measurements to fit smooth, small
adjustments, never copying any waveform, alignment or text into the model.
"""

import argparse
import hashlib
import itertools
import json
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
from phrases import CHARACTERS as NAMES
from phrases import PHONES, read_lexicon
from scipy import signal

CUTS = (3, 18, 46, 91, 150, 237)
CENTERS = (270, 970, 2050, 3740, 5790)
TAPS = (0.2, 0.5, 0.8)
SIZE = len(CENTERS)


def observe(y, labels):
    from naturalness import HIGH, HZ

    x = signal.sosfilt(HIGH, np.asarray(y, dtype="d"))
    level = np.sqrt(np.mean(x * x))
    if not np.isfinite(level) or level < 1.0e-8:
        raise ValueError("No audible speech")
    x /= level
    window = np.hanning(385)
    raw = np.lib.stride_tricks.sliding_window_view(np.pad(x, 192), 385)[::40]
    power = np.abs(np.fft.rfft(raw * window, n=512)) ** 2 * (2.0 / 512 / np.sum(window**2))
    bands = np.stack([power[:, a:b].sum(1) for a, b in itertools.pairwise(CUTS)], 1)
    logs = 10 * np.log10(np.column_stack([bands.sum(1), bands]) + 1.0e-6)
    keys = []
    bounds = []
    for id, _, _, word, lo, hi in labels:
        if id and hi > lo:
            keys.append((word.lower(), id))
            bounds.append((lo, hi))
    if not keys:
        raise ValueError("Missing phone timing")
    lo, hi = np.array(bounds).T
    query = (lo[:, None] + (hi - lo)[:, None] * np.array(TAPS)[None, :]) * HZ / 40.0
    idx = np.minimum(query.astype(int), len(logs) - 2).clip(0)
    alpha = (query - idx).clip(0, 1)[:, :, None]
    taps = logs[idx] * (1.0 - alpha) + logs[idx + 1] * alpha
    return keys, hi - lo, taps


def collect(a):
    from beats import annotate
    from calibration import aligned
    from corpus import read_samples
    from phrasing_check import samples
    from readings import digest, runtime

    rows = aligned(a.recordings, "train")[: a.limit or None]
    if not rows or a.limit < 0:
        raise ValueError("No training prompts")
    lexicon = read_lexicon(a.lexicon)
    fingerprint = hashlib.sha256()
    identities = []
    acoustics = []
    times = []
    for start in range(0, len(rows), 32):
        section = rows[start : start + 32]
        source = [
            (i, j, t, paths[i]) for i in range(len(NAMES)) for j, (t, paths) in enumerate(section, start)
        ]
        audio = samples(section, a.voice, {}, player=a.player)
        for (i, j, t, path), (wave, cues) in zip(source, audio, strict=True):
            labels, label_hash = annotate(t, path, lexicon)
            fingerprint.update((digest(path) + label_hash).encode())
            heard, dry, levels = observe(wave, cues)
            real, lengths, truth = observe(read_samples(path), labels)
            for u, v, n in SequenceMatcher(None, real, heard, autojunk=False).get_matching_blocks():
                if n < 3:
                    continue
                for k in range(n):
                    r, h = u + k, v + k
                    if not (0.019 <= lengths[r] <= 0.42 and 0.019 <= dry[h] <= 0.42):
                        continue
                    previous = real[r - 1][1] if k else 0
                    after = real[r + 1][1] if k + 1 < n else 0
                    identities.append((j, i, real[r][1], previous, after))
                    acoustics.append([truth[r], levels[h]])
                    times.append([lengths[r], dry[h]])
        print(start + len(section), "lines", len(identities), "matches", flush=True)
    provenance = {
        "player": runtime(a.player),
        "weights": digest(a.voice),
        "lexicon": digest(a.lexicon),
        "speech": fingerprint.hexdigest(),
        "lines": len(rows),
        "taps": TAPS,
        "centers": CENTERS,
    }
    with a.out.open("xb") as f:
        np.savez(
            f,
            provenance=json.dumps(provenance),
            phones=np.asarray(identities, dtype="i4"),
            spectral=np.asarray(acoustics, dtype="f"),
            duration=np.asarray(times, dtype="f"),
        )


def adjusted(target, predicted):
    """Trust regions audible in at least one signal, damp quiet noise floors."""
    weight = np.clip((np.maximum(target, predicted) + 49.0) / 23.0, 0.1, 1.0)
    return np.clip(target - predicted, -9.0, 9.0) * weight


def table(phones, reference, rendered):
    """Robust, partially pooled offsets in dB. Shrink scarce phones toward zero."""
    shifts = np.zeros((len(NAMES), len(PHONES), len(TAPS), SIZE + 1))
    change = adjusted(reference, rendered)
    for key in range(1, len(PHONES)):
        select = phones[:, 2] == key
        count = select.sum()
        if not count:
            continue
        pooled = np.median(change[select], axis=0) * count / (count + 48.0)
        for i in range(len(NAMES)):
            group = select & (phones[:, 1] == i)
            n = group.sum()
            if not n:
                shifts[i, key] = pooled
                continue
            voice = np.median(change[group], axis=0)
            shifts[i, key] = pooled + (voice - pooled) * (n / (n + 105.0))
    # Regularize the short-time variation and avoid turning brief closures
    # into amplified background noise. Vowel levels need less correction.
    shifts = 0.78 * shifts + 0.22 * shifts.mean(2, keepdims=True)
    shifts[:, :, :, 0] = shifts[:, :, :, 0].clip(-2.8, 2.8)
    return np.round(shifts.clip(-5.5, 5.5), 2)


def load_measurements(path):
    with np.load(path, allow_pickle=False) as data:
        provenance = json.loads(str(data["provenance"]))
        phones = data["phones"]
        spectral = data["spectral"].astype("d")
    if (
        tuple(provenance["centers"]) != CENTERS
        or tuple(provenance["taps"]) != TAPS
        or phones.shape != (len(spectral), 5)
        or spectral.shape != (len(phones), 2, len(TAPS), SIZE + 1)
        or not np.isfinite(spectral).all()
        or len(phones) == 0
        or (phones < 0).any()
        or (phones[:, 1] >= len(NAMES)).any()
        or (phones[:, 2:] >= len(PHONES)).any()
    ):
        raise ValueError("Bad acoustic measurement file")
    return provenance, phones, spectral


def estimate(a):
    loaded = [load_measurements(p) for p in a.data]
    by = [(v["speech"], v["lexicon"], v["lines"]) for v, _, _ in loaded]
    if len(set(by)) != 1:
        raise ValueError("Use the same text and recording set for all models")
    phones = np.concatenate([p for _, p, _ in loaded])
    reference, rendered = np.concatenate([s for _, _, s in loaded]).transpose(1, 0, 2, 3)
    # Check the direction of the learned offsets on disjoint training
    # sentences. The separate game evaluation reruns the actual filter.
    seen = phones[:, 0] % 6 != 0
    if not seen.any() or seen.all():
        raise ValueError("Insufficient prompts")
    fitted = table(phones[seen], reference[seen], rendered[seen])
    residual = adjusted(reference[~seen], rendered[~seen])
    predicted = fitted[phones[~seen, 1], phones[~seen, 2]]
    measured = []
    for arr in (residual, residual - predicted):
        measured.append(np.mean(np.abs(arr), axis=(0, 1)).round(5).tolist())
    print(len(phones), "matched", int((~seen).sum()), "validation", measured)
    result = table(phones, reference, rendered)
    for key in ("s", "z", "sh", "f", "v", "k", "iy"):
        print(key, np.round(result[:, PHONES.index(key), 1].mean(0), 2).tolist())
    # Hundredths of a decibel. Row zero represents silence.
    rule = {
        "centers": CENTERS,
        "offsets": np.rint(result * 100.0).astype(int).reshape(len(NAMES), -1).tolist(),
    }
    validate(rule)
    provenance = [
        dict(v, measurement=hashlib.sha256(p.read_bytes()).hexdigest())
        for p, (v, _, _) in zip(a.data, loaded, strict=True)
    ]
    fit = {"sources": provenance, "count": len(phones), "validation": int((~seen).sum()), "mae": measured}
    with a.out.open("x") as f:
        json.dump({"model": rule, "fit": fit}, f, allow_nan=False, separators=(",", ":"))
        f.write("\n")


def validate(model):
    a = np.asarray(model["offsets"])
    width = (SIZE + 1) * len(TAPS)
    if (
        tuple(model["centers"]) != CENTERS
        or a.shape != (len(NAMES), len(PHONES) * width)
        or a.dtype.kind != "i"
        or (a > 550).any()
        or (a < -550).any()
        or (a[:, :width] != 0).any()
    ):
        raise ValueError("Invalid phone colour table")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    sub = p.add_subparsers(required=True)
    q = sub.add_parser("measure", help="Render common training lines and locate matching sounds")
    for key in ("recordings", "voice", "lexicon", "out"):
        q.add_argument("--" + key, type=Path, required=True)
    q.add_argument("--player", type=Path)
    q.add_argument("--limit", type=int, default=0)
    q.set_defaults(run=collect)
    fit = sub.add_parser("fit", help="Estimate small relative changes for the selected cast")
    fit.add_argument("--data", nargs="+", type=Path, required=True)
    fit.add_argument("--out", type=Path, required=True)
    fit.set_defaults(run=estimate)
    a = p.parse_args()
    a.run(a)
