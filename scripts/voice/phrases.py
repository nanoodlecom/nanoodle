"""Pair a phonetic score with the acoustic shape of each sound in aligned speech."""

import argparse
import hashlib
import math
import re
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from corpus import INDEX, split
from scipy.ndimage import gaussian_filter1d

PHONES = ["pau"] + sorted(k for k, v in INDEX.items() if v)
FILTERS = 64
STEPS = 9
CHARACTERS = ["slt", "bdl", "clb", "rms"]
F0 = [185, 109, 183, 110]
WEAK_WORDS = """
a an the or as at by of for about from some any it its my your our their his her me you him them
us to in on than that is was were are am be and so if then can do could would will have has had
did should with not i we he she they this there these what who how
"""
FUNCTION = set(WEAK_WORDS.split())
VOWELS = {i for i, p in enumerate(PHONES) if p[0] in "aeiou"}
MEAS = 10 + FILTERS


def read_lexicon(path):
    if (
        hashlib.sha256(path.read_bytes()).hexdigest()
        != "81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22"
    ):
        raise ValueError("Check the CMUdict revision")
    lex = {}
    for line in path.read_text().splitlines():
        w, *symbols = line.split("#", 1)[0].split()
        if not re.fullmatch("[a-z]+(?:'[a-z]+)*", w):
            continue
        phones = [PHONES.index("ax" if sym == "AH0" else sym.rstrip("012").lower()) for sym in symbols]
        stress = [int(sym[-1]) if sym[-1].isdigit() else 0 for sym in symbols]
        lex[w] = phones, stress
    return lex


def label_words(text, ids, dictionary):
    # Training labels are full sentences. Align dictionary readings to the actual phones
    # to transfer word boundaries and vowel stress, tolerating reductions in speech.
    expected = []
    for i, word in enumerate(re.findall("[a-z]+(?:'[a-z]+)*", text.lower())):
        sounds, stress = dictionary.get(word, ([1], [1]))
        expected.extend((id, i, s, word in FUNCTION) for id, s in zip(sounds, stress))
    obs = [int(v) for v in ids if v]
    n, m = len(obs), len(expected)
    cost = [list(range(m + 1))] + [[i + 1] + [0] * m for i in range(n)]
    for i, x in enumerate(obs, 1):
        row = cost[i]
        above = cost[i - 1]
        for j, (y, *_) in enumerate(expected, 1):
            price = 0 if x == y else 0.5 if x in VOWELS and y in VOWELS else 1.5
            row[j] = min(above[j - 1] + price, above[j] + 1, row[j - 1] + 1)
    i, j = n, m
    ann = []
    while i or j:
        if j and cost[i][j] == cost[i][j - 1] + 1:
            j -= 1
        elif i and cost[i][j] == cost[i - 1][j] + 1:
            ann.append([expected[max(0, j - 1)][1] if m else 0, 0, 0])
            i -= 1
        else:
            _, w, s, f = expected[j - 1]
            ann.append([w, s if obs[i - 1] in VOWELS else 0, int(f)])
            i -= 1
            j -= 1
    return [ann.pop() if v else [-1, 0, 0] for v in ids]


def inputs(labels, annotations, speaker, style):
    row = []

    def interp(y, p):
        k = p * (len(y) - 1)
        i = min(len(y) - 2, int(k))
        return y[i] + (y[i + 1] - y[i]) * (k - i)

    words = [tag[0] for tag in annotations]
    i = 0
    n = len(labels)
    for j, (phone, (w, stress, func)) in enumerate(zip(labels, annotations)):
        # Nonverbal pauses mark phrase boundaries. Proportion is by phone count.
        if not phone:
            i = j + 1
        k = next((p for p in range(j + 1, n) if not labels[p]), n)
        p = np.clip((j - 1) / max(n - 3, 1), 0, 1)
        left = words.index(w) if phone else j
        right = n - words[::-1].index(w) - 1 if phone else j
        prefix = [0.0] * (len(PHONES) + 4)
        prefix[phone] = 2
        prefix[len(PHONES) + speaker] = 1.0
        pitch = interp(style[:9], p)
        duration = interp(style[9:14], p)
        level = interp(style[14:], p)
        row.append(
            prefix
            + [
                float(left == j),
                float(right == j),
                float(func),
                float(stress == 1),
                float(stress == 2),
                (j - left) / max(1, right - left),
                min(1, (right - left) / 6),
                float(phone in VOWELS),
                min(1, max(0, j - i) / 5),
                min(1, max(0, k - j - 1) / 5),
                float(j > 0 and not labels[j - 1]),
                float(j + 1 < n and not labels[j + 1]),
                2 * p - 1,
                pitch / 6,
                duration,
                (level + 2.4),
            ]
        )
    return np.array(row, dtype="f")


def contour(d, *, fine=False, register=False):
    # A common voice scale in semitones, for global delivery rather than speaker identity.
    # Nine intonation samples, five local rates, five levels.
    f = d["features"]
    times = np.arange(len(f)) * 0.005
    voiced = (f[:, 0] > 72) & (f[:, 0] < 365) & (f[:, 1] > -4.5)
    if voiced.sum() < 65:
        return None
    first = np.where(voiced)[0][0]
    last = np.where(voiced)[0][-1]
    if last - first < 160:
        return None
    end = d["ends"]
    starts = np.r_[0.0, end[:-1]]
    length = end - starts
    ids = d["labels"]
    mids = (end + starts) / 2
    # Note lengths within their classes: vowel, short stop, fricative or other.
    rel = []
    for k, j in enumerate(ids):
        if not j or length[k] < 0.02:
            continue
        p = PHONES[j]
        nominal = (
            0.100
            if j in VOWELS
            else 0.067
            if p in ["b", "d", "k", "p", "g", "t", "r", "l", "y", "w", "n", "m"]
            else 0.082
        )
        rel.append((mids[k], math.log(np.clip(length[k] / nominal, 0.40, 2.4))))
    if len(rel) < 8:
        return None
    rel = np.array(rel)
    pitch = 12 * np.log2(f[voiced, 0])
    typical = np.median(pitch)
    pitch = np.clip(pitch - typical, -9, 9)

    def smooth(t, v, n):
        t = (t - times[first]) / (times[last] - times[first])
        w = np.exp(-0.5 * ((t[None, :] - np.linspace(0, 1, n)[:, None]) / (0.52 / (n - 1))) ** 2)
        return w @ v / np.maximum(w.sum(1), 1e-9)

    broad = [smooth(times[voiced], pitch, 9), smooth(*rel.T, 5), smooth(times[voiced], f[voiced, 1], 5)]
    if register:
        if fine:
            raise ValueError("Choose a single set of additional delivery targets")
        # Keep the line's typical note as a twentieth joint coordinate.
        # The caller centres it on the training reader's median.
        broad.append([typical])
    if not fine:
        return np.concatenate(broad).astype("f")[None, :]
    # Predict *linked* midpoints in the same ParticleGAN row. Remove the
    # coarse prediction already available from linear interpolation.
    close = [smooth(times[voiced], pitch, 17), smooth(*rel.T, 9), smooth(times[voiced], f[voiced, 1], 9)]
    detail = [
        (dense[1::2] - 0.5 * (z[:-1] + z[1:])).clip(-limit, limit)
        for z, dense, limit in zip(broad, close, (3.6, 0.35, 0.82))
    ]
    return np.concatenate(broad + detail).astype("f")[None, :]


def learn_one(record, si, lex, *, with_times=False):
    ends = record["ends"]
    raw = record["labels"].astype(int)
    f = record["features"]
    phrase = contour(record)
    if phrase is None:
        return
    style = phrase[0]
    seg = []
    for id, lo, hi in zip(raw, np.r_[0, ends[:-1]], ends):
        if hi - lo < 0.009:
            continue
        if seg and id == 0 and not seg[-1][0]:
            seg[-1][2] = hi
        else:
            seg.append([int(id), lo, hi])
    if not seg or len(seg) > 92:
        return
    if seg[0][0]:
        seg.insert(0, [0, 0, 0.025])
    if seg[-1][0]:
        seg.append([0, ends[-1] - 0.025, ends[-1]])
    ids, lo, hi = zip(*seg)
    if len(ids) < 5:
        return
    anno = label_words(str(record["prompt"]), ids, lex)
    x = inputs(ids, anno, si, style)
    lo = np.array(lo)
    dur = np.array(hi) - lo
    centres = (np.arange(STEPS) + 0.5) / STEPS
    times = (lo[:, None] + dur[:, None] * centres) * 200
    a = times.astype(int).clip(0, len(f) - 2)
    b = (times - a).clip(0, 1)[..., None]
    voiced = f[:, 0] > 65
    if voiced.sum() < 10:
        return
    pitch = 12 * np.log2(np.interp(np.arange(len(f)), np.where(voiced)[0], f[voiced, 0]) / F0[si])
    pitch = gaussian_filter1d(pitch, 1.8).clip(-10, 10)
    intensity = f[:, 1].clip(-8.0, 0)
    ap = f[:, 2:9].clip(0, 1)
    spec = f[:, 9:].clip(-9.5, 2)
    raw = np.column_stack([pitch, intensity, voiced, ap, spec])
    target = raw[a] * (1 - b) + raw[a + 1] * b
    target[:, :, 0] -= x[:, None, -3] * 6
    # Match a quiet frame between phrases. Do not learn an arbitrary stretch of
    # silence from either end of a recording as a text-dependent pause.
    silence = np.array(ids) == 0
    keep = np.where(silence, 0.05, 1.0)
    y = np.column_stack([keep, np.log(dur.clip(0.02, 0.32) / 0.08), target.reshape(len(ids), -1)])
    if with_times:
        return x, times
    return x, y.astype("f")


def speaker_data(si, src, lex_path):
    speaker = CHARACTERS[si]
    path = src / speaker
    result = {k: [] for k in ["train", "dev", "test"]}
    files = sorted(path.glob("*.npz"))
    if len(files) < 1060:
        raise ValueError("Incomplete speaker " + speaker)
    lex = read_lexicon(lex_path)
    for name in files:
        with np.load(name) as d:
            example = learn_one(d, si, lex)
            if example:
                result[split(str(d["prompt"]))].append(example)
    buf = {}
    for part, rows in result.items():
        xs, ys = zip(*rows)
        buf[part + "x"] = np.concatenate(xs)
        buf[part + "y"] = np.concatenate(ys)
        buf[part + "n"] = np.array([len(x) for x in xs])
    print(speaker, [(p, len(lines), int(buf[p + "n"].sum())) for p, lines in result.items()], flush=True)
    np.savez(src / (speaker + "-phrases.npz"), **buf)


def packed(data, speakers):
    rows = {}
    digest = hashlib.sha256()
    for part in ("train", "dev"):
        xs, ys, ns = [], [], []
        for name in speakers:
            with np.load(data / (name + "-phrases.npz")) as buf:
                for seq, k in zip([xs, ys, ns], "xyn"):
                    r = buf[part + k]
                    seq.append(r)
                    digest.update(r.tobytes())
        x, y, n = map(np.concatenate, [xs, ys, ns])
        if part == "train":
            ref = y[y[:, 0] > 0.9, 1:]
            measured = ref[:, 1:].reshape(-1, MEAS)
            center = np.r_[ref[:, 0].mean(), np.tile(measured.mean(0), STEPS)].astype("f")
            scale = np.r_[
                0.53,
                np.tile(
                    np.r_[2.0, 1.55, 0.4, 0.4, 0.4, 0.4, 0.35, 0.35, 0.3, 0.18, np.full(FILTERS, 1.8)], STEPS
                ),
            ].astype("f")
        y[:, 1:] = (y[:, 1:] - center) / scale
        seq = np.arange(len(n)).repeat(n)
        start = (np.cumsum(n) - n).repeat(n)
        # Pad aligned sentences to their common maximum for fixed-size batches.
        count = np.arange(len(x)) - start

        def pad(rows, n=n, seq=seq, count=count):
            v = np.zeros((len(n), int(n.max()), rows.shape[-1]), dtype="f")
            v[seq, count] = rows
            return v

        rows[part] = (pad(x), pad(y))
    return rows, center, scale, digest.hexdigest()


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--data", type=Path, required=True)
    p.add_argument("--dictionary", type=Path, required=True)
    p.add_argument("speakers", nargs="+")
    a = p.parse_args()
    with ProcessPoolExecutor(max_workers=2) as pool:
        results = [
            pool.submit(speaker_data, CHARACTERS.index(name), a.data, a.dictionary) for name in a.speakers
        ]
        for f in results:
            f.result()
