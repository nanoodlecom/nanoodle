"""Measure how much a line varies across four performances of the same actor.

Use actual PCM for pitch and level. Align by the player's vowel centers.
Changing only the rate does not earn pitch variation. For identification,
enroll each actor using the first take of the other lines, never another
version of the line under test. The ranking is a design choice for short
game lines, not a prediction of listener preference.
"""

import argparse
import hashlib
import itertools
import json
import math
import subprocess
from pathlib import Path

import numpy as np
import pyworld as pw
from identity import unit
from naturalness import HIGH, HZ, piecewise
from performance import validate_policy as validate
from readings import Meters, digest, runtime
from scipy import signal
from scipy.ndimage import gaussian_filter1d
from score import transcription_totals, words

HERE = Path(__file__).parent


def policy_grid():
    return [
        {"variety": v, "pace": p, "ending": e, "repeat": True}
        for v, p, e in [
            (0, 1, 1),
            (0.65, 1, 1),
            (1.45, 1, 1),
            (2.5, 1, 1),
            (4.5, 1, 1),
            (7, 1, 1),
            (2.5, 0.15, 0.3),
            (2.5, 0.4, 2.5),
            (2.5, 2.6, 2.5),
            (4.5, 2.6, 2.5),
            (4.5, 0.4, 2.5),
            (4.5, 0.2, 0.2),
            (7, 4, 2.5),
            (1.45, 0.15, 0.3),
            (1.45, 2.5, 0.45),
            (7, 0.4, 2.5),
        ]
    ]


def renderer_id():
    info = runtime()
    return {k: info[k] for k in ("engine", "phones", "node")}


def prepare(a):
    raw = json.loads(a.lines.read_bytes())
    if a.settings:
        policies = [json.loads(f.read_bytes())["model"] for f in a.settings]
    else:
        policies = policy_grid()
    for policy in policies:
        validate(policy)
    if a.verify and not a.settings:
        raise ValueError("Choose policies before testing on fresh lines")
    groups = ("verify",) if a.verify else ("choose", "check")
    folds = {k: raw[k] for k in groups}
    texts = [text for fold in folds.values() for text in fold]
    if (
        len(set(texts)) != len(texts)
        or any(not words(t) or len(t) > 256 for t in texts)
        or any(len(group) < 4 for group in folds.values())
    ):
        raise ValueError("Use distinct short lines and at least four in each set")
    cfg = {
        "texts": texts,
        "folds": folds,
        "policies": policies,
        "delivery": a.delivery,
        "renderer": renderer_id(),
    }
    a.data.mkdir(exist_ok=False, parents=True)
    content = json.dumps(cfg).encode()
    (a.data / "config.json").write_bytes(content)
    with (a.data / "clips.pcm").open("xb") as f:
        subprocess.run(
            ["node", str(HERE / "take_probe.mjs"), str(a.voice)],
            input=content,
            stdout=f,
            check=True,
            timeout=1200,
        )


def contour(x, vowels):
    x = signal.sosfilt(HIGH, np.asarray(x, dtype="d"))
    x /= max(1.0e-9, np.sqrt((x * x).mean()))
    t0, t = pw.dio(x, HZ, f0_floor=70, f0_ceil=425, frame_period=5.0)
    pitch = pw.stonemask(x, t0, t, HZ)
    db = 10 * np.log10((piecewise(x, 320) ** 2).mean(1) + 1.0e-9)
    valid = np.flatnonzero((pitch > 72) & (pitch < 375) & (db > -15))
    if len(valid) < 6 or not vowels or np.any(np.diff(vowels) <= 0):
        raise ValueError("Missing pitch or timing")
    f = gaussian_filter1d(np.interp(t, t[valid], 12 * np.log2(pitch[valid])), 2.2)
    # Match the same places within a vowel. Timing differences are
    # measured separately to avoid counting a faster line twice.
    at = np.ravel(np.asarray(vowels)[:, None] + np.array([-0.028, 0, 0.028]))
    return np.interp(at, t, f), np.interp(at, t, gaussian_filter1d(db, 2.0))


def diversity(tracks, seconds):
    if len(tracks) != 4 or len(seconds) != 4 or min(seconds) <= 0:
        raise ValueError("Need four takes")
    trajectories = np.asarray(tracks)
    if not np.isfinite(trajectories).all() or not np.isfinite(seconds).all():
        raise ValueError("Invalid take")
    comparisons = []
    for i, j in itertools.combinations(range(4), 2):
        f, level = trajectories[i] - trajectories[j]
        change = np.sqrt(np.mean(f**2))
        rhythm = abs(math.log(seconds[i] / seconds[j]))
        comparisons.append([change, np.std(f), np.mean(abs(level)), rhythm, abs(f[-1])])
    return comparisons


def summary(index, tracks, seconds, scores, ids):
    # index has shape actor x line x take. Fix reference centroids to the
    # first take for every policy, using only the other lines of the fold.
    n = index.shape[1]
    if index.shape != (4, n, 4) or n < 2:
        raise ValueError("Use four voices and four takes each")
    first = ids[index[:, :, 0]]
    centers = unit(first.sum(1, keepdims=True) - first)
    cos = np.einsum("sltc,vlc->sltv", ids[index], centers)
    same = np.eye(4, dtype=bool)[:, None, None, :]
    margin = np.where(same, cos, -np.inf).max(-1) - np.where(same, -np.inf, cos).max(-1)
    mos = np.asarray([s[0] for s in scores])[index]
    take = []
    for positions in (index[:, :, :1], index[:, :, 1:], index):
        row = transcription_totals([scores[k][2] for k in positions.ravel()], confidence=True)
        del row["predictions"]
        take.append(row)
    pairwise = np.asarray(
        [diversity([tracks[k] for k in group], seconds[group]) for group in index.reshape(-1, 4)]
    )
    pitch, shape, level, rate, landing = np.moveaxis(pairwise, -1, 0)
    # Cap the reward for variation and charge for extreme changes.
    reward = np.minimum(pitch, 1.45) + 0.55 * np.minimum(shape, 0.9) + 2.7 * np.minimum(rate, 0.09)
    cost = (
        12 * np.maximum(rate - 0.15, 0)
        + 0.25 * np.maximum(pitch - 2.5, 0)
        + 0.12 * np.maximum(landing - 3.5, 0)
    )
    w = take[1]
    rank = (
        20 * mos[:, :, 1:].mean()
        + 1.25 * reward.mean()
        - cost.mean()
        - 22 * w["natsPerLetter"]
        - 32 * w["characterEdits"] / w["letters"]
        - 16 * w["edits"] / w["words"]
        - 5 * np.mean(margin[:, :, 1:] <= 0)
    )
    return {
        "lines": n,
        "score": float(rank),
        "edits": take,
        "mos": mos.mean((0, 1)).tolist(),
        "ratings": float(np.mean(mos)),
        "correct": (margin > 0).sum((0, 1)).tolist(),
        "p05": np.percentile(margin, 5, axis=(0, 1)).tolist(),
        "pitchST": float(np.median(pitch)),
        "shapeST": float(np.median(shape)),
        "levelDB": float(np.median(level)),
        "pacePct": float(100 * np.expm1(np.median(rate))),
        "p95PacePct": float(100 * np.expm1(np.percentile(rate, 95))),
        "nearestST": float(np.median(pitch.min(1))),
        "pairs": int(pitch.size),
    }


def run(a):
    cfg = json.loads((a.data / "config.json").read_bytes())
    for policy in cfg["policies"]:
        validate(policy)
    texts = cfg["texts"]
    with (a.data / "clips.pcm").open("rb") as f:
        head = json.loads(f.readline())
        data = f.read()
    if (
        head.get("model") != digest(a.voice)
        or head.get("config") != digest(a.data / "config.json")
        or cfg.get("renderer") != renderer_id()
    ):
        raise ValueError("These clips belong to a different model, player, or configuration")
    rows = head["rows"]
    chosen = np.asarray(head["chosen"], dtype=int)
    if (
        chosen.shape != (4 * len(texts), len(cfg["policies"]), 4)
        or chosen.min() < 0
        or chosen.max() >= len(rows)
        or np.any(chosen[:, :, 0] != chosen[:, :1, 0])
        or np.any(np.diff(np.sort(chosen, axis=2), axis=2) <= 0)
    ):
        raise ValueError("Unexpected take index")
    if sum(r["samples"] for r in rows) * 2 != len(data):
        raise ValueError("Incomplete waveforms")
    meters = Meters(a.meters, a.identity, a.meter_device)
    print(len(rows), "unique clips", chosen.size, "choices", flush=True)
    signals = []
    times = []
    tracks = []
    offset = 0
    for r in rows:
        count = r["samples"]
        x = np.frombuffer(data, offset=offset, count=count, dtype="<i2").astype("f") / 32768
        r["sha256"] = hashlib.sha256(data[offset : offset + count * 2]).hexdigest()
        offset += count * 2
        signals.append((texts[r["line"]], x))
        tracks.append(contour(x, r["times"]))
        times.append(len(x) / HZ)
    timings = np.asarray(times)
    scores = meters.score(signals)
    vectors = np.stack([x[1] for x in scores])
    for row, (mos, _, transcript) in zip(rows, scores, strict=True):
        row.update(mos=float(mos), transcript=transcript)
    if any(
        rows[k]["actor"] != i // len(texts) or rows[k]["line"] != i % len(texts)
        for i, options in enumerate(chosen)
        for k in options.ravel()
    ):
        raise ValueError("Takes belong to different characters or texts")
    all_rows = []
    for k, policy in enumerate(cfg["policies"]):
        table = chosen[:, k, :].reshape(4, len(texts), 4)
        tests = {}
        for fold, lines in cfg["folds"].items():
            subset = table[:, [texts.index(line) for line in lines]]
            tests[fold] = summary(subset, tracks, timings, scores, vectors)
        all_rows.append(tests)
        print(
            k,
            *[
                f"{r['score']:.3f} pitch {r['pitchST']:.2f} mos {r['ratings']:.3f} words {r['edits'][2]['edits']} hits {sum(r['correct'])}"
                for r in tests.values()
            ],
            flush=True,
        )
    result = {
        "model": digest(a.voice),
        "runtime": runtime(device=a.meter_device),
        "setup": cfg,
        "evidence": head,
        "results": all_rows,
    }
    with a.out.open("x") as f:
        json.dump(result, f, allow_nan=False, separators=(",", ":"))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("data", "voice", "meters", "identity", "out"):
        parser.add_argument("--" + key, type=Path, required=True)
    parser.add_argument("--delivery", default="natural", choices=("natural", "upbeat", "gentle"))
    parser.add_argument("--lines", type=Path, default=HERE / "take-lines.json")
    parser.add_argument("--meter-device", choices=("cuda", "cpu"), default="cpu")
    parser.add_argument("--settings", nargs="+", type=Path)
    parser.add_argument("--verify", action="store_true")
    parser.add_argument("--measure-only", action="store_true", help="Read an existing set of rendered takes")
    args = parser.parse_args()
    if not args.measure_only:
        prepare(args)
    run(args)
