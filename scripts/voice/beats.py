"""Compare changes from one vowel nucleus to the next in the same words.

Each model is judged at the same locations. Use a word only if it has
the same vowel count as the recording. The reference uses ARCTIC phone
labels, the renderer uses mouth cues. Absolute timing depends on both
aligners. Pitch and level come from the samples, never the synthesis plan.
"""

import argparse
import json
import re
from difflib import SequenceMatcher
from pathlib import Path

import numpy as np
import pyworld as pw
from calibration import NAMES, aligned, sha
from corpus import read_samples
from naturalness import HIGH, HZ, piecewise
from phrases import PHONES, VOWELS, label_words, read_lexicon
from phrasing_check import samples
from readings import digest, runtime
from scipy import signal
from scipy.ndimage import gaussian_filter1d

FIELDS = ("intervalMS", "durationMS", "pitchST", "levelDB", "turnST")


def annotate(text, path, lexicon):
    align = path.parent.parent / "lab" / (path.stem + ".lab")
    rows = [s.split() for s in align.read_text().splitlines() if s.strip() and not s.startswith("#")]
    labels = [PHONES.index(p) if p in PHONES else 0 for _, _, p in rows]
    ends = np.array([float(t) for t, *_ in rows])
    if np.any(np.diff(ends) < 0) or not np.isfinite(ends).all():
        raise ValueError("Invalid label times")
    words = re.findall("[a-z]+(?:'[a-z]+)*", text.lower())
    result = []
    for p, (i, s, _), lo, hi in zip(
        labels, label_words(text, labels, lexicon), np.r_[0.0, ends[:-1]], ends, strict=True
    ):
        if p and hi - lo > 0.009:
            result.append([p, i, s, words[i], lo, hi])
    return result, digest(align)


def nuclei(samples, labels):
    """Word and ordinal vowel within the word, with pitch changes in semitones."""
    x = signal.sosfilt(HIGH, np.asarray(samples, dtype="d"))
    x /= np.sqrt(np.mean(x * x)).clip(1.0e-8)
    f, t = pw.dio(x, HZ, f0_floor=70, f0_ceil=425, frame_period=5.0)
    f = pw.stonemask(x, f, t, HZ)
    power = np.mean(piecewise(x, 320) ** 2, axis=1)
    return measure_nuclei(t, f, power, labels)


def measure_nuclei(t, f, power, labels):
    good = np.flatnonzero((power > 0.04) & (f > 72) & (f < 375))
    if len(good) < 10:
        raise ValueError("Too few voiced samples")
    pitch = gaussian_filter1d(12 * np.log2(np.interp(t, t[good], f[good])), 2.0)
    level = 10 * np.log10(power.clip(1.0e-8))
    words = []
    groups = []
    seq = 0
    last = None
    for p, w, _, word, a, b in labels:
        if w != last:
            words.append(word.lower())
            groups.append([])
            last = w
        if p not in VOWELS:
            continue
        mid = (a + b) * 0.5
        # Middle 60% to limit contamination from adjacent consonants.
        q = np.linspace(a, b, 11)[2:-2]
        notes = np.interp(q, t, pitch)
        energy = np.interp(q, t, level)
        v = np.array(
            [mid * 1000.0, (b - a) * 1000.0, np.mean(notes), np.percentile(energy, 75), notes[-1] - notes[0]]
        )
        groups[-1].append((seq, v.round(7).tolist()))
        seq += 1
    return words, groups


def correspondence(a, b):
    source, targets = a
    dest, values = b
    rows = {}
    for i, j, n in SequenceMatcher(None, source, dest, autojunk=False).get_matching_blocks():
        for k in range(n):
            u, v = targets[i + k], values[j + k]
            if len(u) != len(v):
                continue
            for (index, ref), (other, made) in zip(u, v, strict=True):
                rows[index] = (other, made)
    return rows


def consecutive(real, generated):
    """Discard unmatched words and gaps in any of the reading sequences."""
    maps = [correspondence(real, other) for other in [real, *generated]]
    keep = set.intersection(*(set(m) for m in maps))
    rows = []
    for i in sorted(keep):
        if i + 1 not in keep or not all(m[i + 1][0] == m[i][0] + 1 for m in maps):
            continue
        diffs = np.stack([np.subtract(m[i + 1][1], m[i][1]) for m in maps])
        if (diffs[:, 0] <= 0).any() or not np.isfinite(diffs).all():
            raise ValueError("Invalid transition between nuclei")
        rows.append(diffs)
    return rows


def summary(rows, shifted):
    x = np.asarray(rows)
    if x.ndim != 3 or x.shape[0] < 10 or x.shape[2] != len(FIELDS) or not np.isfinite(x).all():
        raise ValueError("Need finite paired vowel changes")
    truth = x[:, 0]
    # The control keeps the same distribution of changes but mismatches
    # their locations. This is only a check on sensitivity to timing.
    shifted = np.asarray(shifted)
    if shifted.shape != truth.shape or not np.isfinite(shifted).all():
        raise ValueError("Provide a reordered sequence of the same shape")
    x = np.concatenate([x, shifted[:, None]], axis=1)
    result = []
    for curve in x.transpose(1, 0, 2):
        a, b = truth - truth.mean(0), curve - curve.mean(0)
        denom = np.sqrt((a * a).sum(0) * (b * b).sum(0))
        stats = {
            "mae": abs(curve - truth).mean(0),
            "strength": abs(curve).mean(0),
            "spread": curve.std(0),
            "r": (a * b).sum(0) / denom.clip(1.0e-9),
        }
        result.append({k: dict(zip(FIELDS, v.round(6).tolist(), strict=True)) for k, v in stats.items()})
    return result


def dynamics(target, heard):
    """Agreement of consecutive vowel changes, including their strength.

    A flat delivery does poorly even if every utterance has the right
    average. Average over voices, not over all the moments pooled together.
    """

    def one(ref, candidate):
        matches = np.asarray([z for a, b in zip(ref, candidate, strict=True) for z in consecutive(a, [b])])
        if len(matches) < 6:
            raise ValueError("Too few consecutive vowel pairs")
        p, q = matches.transpose(1, 0, 2)
        center = p.mean(0)
        spread = p.std(0).clip(1.0e-6)
        u = (p - center) / spread
        v = (q - q.mean(0)) / q.std(0).clip(1.0e-6)
        correlation = (u * v).mean(0).clip(-1.0, 1.0)
        # Use a bounded symmetric relative error for the mean absolute
        # interval. Absolute changes are signed before measuring correlation.
        a, b = abs(p).mean(0), abs(q).mean(0)
        strength = 2 * abs(a - b) / (a + b).clip(1.0e-6)
        cost = 1 - correlation + 0.8 * strength
        return {
            "pairs": len(p),
            "gap": float(cost.mean()),
            "r": correlation.tolist(),
            "heard": b.tolist(),
            "recorded": a.tolist(),
        }

    if len(target) != 4 or len(heard) != 4:
        raise ValueError("Use all four characters")
    rows = [one(a, b) for a, b in zip(target, heard, strict=True)]
    return {"gap": float(np.mean([r["gap"] for r in rows])), "fields": FIELDS, "perVoice": rows}


WORD_FIELDS = ("longestLog2MS", "highestST", "loudestDB", "largestTurnST")


def word_peaks(recorded, others):
    """Match words, retaining all their vowels. Never match by acoustic similarity.

    Take the maximum of each dimension separately. The longest vowel need
    not be the highest or loudest. Keep only words where the aligned readers
    and every model agree on the number of vowels. Require at least three
    words so identifying the peak is more informative than a binary choice.
    """
    maps = [correspondence(recorded, other) for other in (recorded, *others)]
    vectors = []
    for word in recorded[1]:
        if not word or not all(i in m for i, _ in word for m in maps):
            continue
        vectors.append([[m[i][1][1:] for i, _ in word] for m in maps])
    if len(vectors) < 3:
        return None
    # Keep the time origin, voice register and global gain out of this test.
    raw = np.concatenate(vectors, axis=1).astype("d")
    if not np.isfinite(raw).all() or (raw[:, :, 0] <= 0).any():
        raise ValueError("Invalid word measurements")
    raw[:, :, 0] = np.log2(raw[:, :, 0])
    raw[:, :, 3] = abs(raw[:, :, 3])
    pos = np.cumsum([0] + [len(v[0]) for v in vectors[:-1]])
    return np.maximum.reduceat(raw, pos, axis=1)


def emphasis_stats(block):
    """Where in each utterance are the longest, highest and loudest vowels?

    Subtract the line average for each field from every word. Summarize
    alignment using the inner product, divided by mean squared magnitude.
    Both flattening and exaggeration cost agreement. For peak coincidence,
    share credit across tied maxima. Report the chance level for these
    particular sentence lengths. The circular shift is a negative control
    that preserves every level and within-line spread.
    """
    lines = [x for x in block if x is not None]
    if not lines:
        raise ValueError("Need lines with at least three matched words")
    centered = []
    maxima = []
    for x in lines:
        v = np.concatenate([x, np.roll(x[:1], 1, axis=1)])
        centered.append(v - v.mean(axis=1, keepdims=True))
        peak = v == v.max(axis=1, keepdims=True)
        share = peak / peak.sum(axis=1, keepdims=True)
        maxima.append((share * share[:1]).sum(1))
    y = np.concatenate(centered, axis=1)
    power = np.mean(y * y, axis=1)
    joint = np.mean(y * y[:1], axis=1)
    # With two constant series there is no evidence for placement.
    agreement = 2 * joint / (power + power[:1]).clip(1.0e-10)
    location = np.mean(maxima, axis=0)
    return {
        "readings": len(lines),
        "matchedWords": y.shape[1],
        "chance": float(np.mean([1.0 / x.shape[1] for x in lines])),
        "fields": WORD_FIELDS,
        "rows": [
            {
                "gap": float(1.0 - a.mean()),
                "agreement": a.tolist(),
                "peak": p.tolist(),
                "spread": np.sqrt(s).tolist(),
            }
            for a, p, s in zip(agreement, location, power, strict=True)
        ],
    }


def emphasis(target, heard):
    """Calculate per-speaker costs on the matched calibration lines."""
    if len(target) != 4 or len(heard) != 4:
        raise ValueError("Use four speakers")

    def one(real, made):
        result = emphasis_stats([word_peaks(a, [b]) for a, b in zip(real, made, strict=True)])
        truth, voice, shift = result.pop("rows")
        return dict(**result, **voice, recorded=truth["spread"], shifted=shift["agreement"])

    rows = [one(a, b) for a, b in zip(target, heard, strict=True)]
    return {"gap": float(np.mean([x["gap"] for x in rows])), "perVoice": rows}


def other_lines(block):
    """A half-rotation within one reader never lands in the same sentence.

    A rotation across speakers can accidentally pair different people
    saying the same words in the same order. Keep those data separate.
    """
    n = sum(map(len, block))
    if n < 2 or max(map(len, block)) > n // 2:
        raise ValueError("Too little speech to pair different sentences")
    truth = np.asarray([row[0] for line in block for row in line])
    return np.roll(truth, n // 2, axis=0)


def run(args):
    reference = json.loads(args.reference.read_text())
    split = reference["split"]
    if split not in ("dev", "test") or args.limit and (split != "dev" or args.limit < 4):
        raise ValueError("Short comparisons are for development")
    corpus = dict(aligned(args.recordings, split))
    items = reference["items"][: args.limit or None]
    entries = [(d["text"], corpus[d["text"]]) for d in items]
    lexicon = read_lexicon(args.lexicon)
    controls = {"recorded", "otherReader", "shifted"}
    players = {name: Path(root) for name, root in args.player}
    if (
        set(players) - set(args.models)
        or len(set(args.models)) != len(args.models)
        or set(args.models) & controls
    ):
        raise ValueError("Choose unique model names and name only existing players")
    labels = []
    real = []
    for i in range(len(NAMES)):
        for row, (t, paths) in zip(items, entries, strict=True):
            p = paths[i]
            if digest(p) != row["audio"][i]:
                raise ValueError("A reference recording changed")
            phones, h = annotate(t, p, lexicon)
            labels.append(h)
            real.append(nuclei(read_samples(p), phones))
    groups = []
    hashes = {}
    for name in args.models:
        source = args.bank / name / "voice.mjs"
        groups.append([nuclei(w, p) for w, p in samples(entries, source, {}, player=players.get(name))])
        hashes[name] = {"weights": digest(source), "player": runtime(players.get(name))}
        print(name, len(groups[-1]), "readings", flush=True)
    # Match the same sentence by another reader with a comparable register.
    n = len(items)
    groups.append(real[2 * n :] + real[: 2 * n])
    matches = [consecutive(line, candidates) for line, *candidates in zip(real, *groups, strict=True)]

    def measure(block):
        rows = [row for group in block for row in group]
        shifted = np.concatenate([other_lines(block[i : i + n]) for i in range(0, len(block), n)])
        values = summary(rows, shifted)
        return {
            "readings": len(block),
            "pairs": len(rows),
            "results": dict(zip(["recorded", *args.models, "otherReader", "shifted"], values, strict=True)),
        }

    overview = measure(matches)
    names = ["recorded", *args.models, "otherReader", "shifted"]
    peak = emphasis_stats(word_peaks(line, values) for line, *values in zip(real, *groups, strict=True))
    peak["results"] = dict(zip(names, peak.pop("rows"), strict=True))
    overview["emphasis"] = peak
    for name, v in overview["results"].items():
        print(
            name,
            "mae",
            list(v["mae"].values()),
            "r",
            list(v["r"].values()),
            "strength",
            list(v["strength"].values()),
        )
    output = {
        "split": split,
        "reference": digest(args.reference),
        "models": hashes,
        "alignment": sha("".join(labels).encode()),
        "lexicon": digest(args.lexicon),
        "all": overview,
        "perSpeaker": [measure(matches[i * n : (i + 1) * n]) for i in range(4)],
    }
    with args.out.open("x") as f:
        f.write(json.dumps(output, allow_nan=False, indent=2) + "\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for arg in ("recordings", "reference", "bank", "out", "lexicon"):
        p.add_argument("--" + arg, type=Path, required=True)
    p.add_argument("--models", nargs="+", required=True)
    p.add_argument("--player", nargs=2, action="append", default=[])
    p.add_argument("--limit", type=int)
    run(p.parse_args())
