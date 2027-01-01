"""Paired uncertainty for a frozen comparison made with --compare --details.

Each omitted unit is a whole prompt across all four speakers, including both
systems. Intervals describe variation across texts for this fixed cast. They
cannot measure listener preferences or uncertainty about other speakers.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from naturalness import KEYS, compare
from scipy.stats import t as student


def paired(a, b, counts):
    """Delta of means or pooled rates. Keep all takes of a sentence together."""
    a, b, counts = (np.asarray(x, dtype="d") for x in (a, b, counts))
    if a.shape != b.shape or a.shape != counts.shape or a.ndim != 2 or a.shape[1] < 3:
        raise ValueError("Expected aligned speaker by sentence matrices with at least three sentences")
    if not all(np.isfinite(x).all() for x in (a, b, counts)) or not (counts > 0).all():
        raise ValueError("Nonfinite data or nonpositive denominator")
    change = (b - a).sum(axis=0)
    sizes = counts.sum(axis=0)
    n = len(change)
    delta = change.sum() / sizes.sum()
    removed = (change.sum() - change) / (sizes.sum() - sizes)
    se = np.sqrt((n - 1) / n * ((removed - removed.mean()) ** 2).sum())
    width = student.ppf(0.975, n - 1) * se
    return {
        "before": float(a.sum() / counts.sum()),
        "after": float(b.sum() / counts.sum()),
        "delta": float(delta),
        "interval": [float(delta - width), float(delta + width)],
        "jackknifeSE": float(se),
        "increased": int((change > 0).sum()),
        "decreased": int((change < 0).sum()),
        "tied": int((change == 0).sum()),
    }


def distance_check(target, a, b, scale):
    """Recompute W1 ranks for every deletion. Report sensitivity, not a CI."""
    n = target.shape[1]
    if n < 3:
        raise ValueError("Need at least three matched reference prompts")

    def difference(keep):
        left, right = [compare(target[:, keep], x[:, keep], scale) for x in (a, b)]
        return np.array(
            [right["gap"] - left["gap"]] + [right["groups"][k] - v for k, v in left["groups"].items()]
        )

    diff = difference(slice(None))
    changes = np.stack([difference(np.arange(n) != i) for i in range(n)])
    groups = compare(target, target, scale)["groups"]
    return {
        key: {
            "delta": float(diff[j]),
            "range": [float(changes[:, j].min()), float(changes[:, j].max())],
            "betterWithout": int((changes[:, j] < 0).sum()),
        }
        for j, key in enumerate(("gap", *groups))
    }


def diagnostic_check(target, rows, metric):
    """Leave out the same prompt for both systems and all four speakers.

    For these nonlinear distribution gaps the range over omissions is a
    sensitivity check. It does not estimate a confidence interval.
    """
    from breath_check import compare as pulse_distance
    from coherence import compare as cycle_distance
    from modulation import compare as rate_distance

    name, score, measure = {
        "coupling": ("moments", "gap", pulse_distance),
        "cycles": ("perCycle", "gap", cycle_distance),
        "modulation": ("perModulation", "gapDB", rate_distance),
    }[metric]
    a, b = (np.asarray(row[name]) for row in rows)
    scores = [measure(target, v)[score] for v in (a, b)]
    n = target.shape[1]
    if n < 3 or any(not np.isclose(value, row[metric][score]) for value, row in zip(scores, rows)):
        raise ValueError(f"Inconsistent {metric} measurements")
    changes = []
    for j in range(n):
        keep = np.arange(n) != j
        left, right = [measure(target[:, keep], x[:, keep])[score] for x in (a, b)]
        changes.append(right - left)
    return {
        "before": scores[0],
        "after": scores[1],
        "delta": scores[1] - scores[0],
        "range": [min(changes), max(changes)],
        "betterWithout": sum(x < 0 for x in changes),
    }


def pulse_check(target, rows):
    return diagnostic_check(target, rows, "coupling")


def analyze(report, ref, baseline, candidate):
    texts = report["texts"][report["fold"]]
    if len(set(texts)) != len(texts) or ref["keys"] != KEYS or baseline == candidate:
        raise ValueError("Use two distinct models on the same unique texts and measurement version")
    models = [report["results"][name] for name in (baseline, candidate)]
    n = len(texts)
    if not all({"measurements", "ratings", "ctc"} <= set(row) for row in models):
        raise ValueError("Run hillclimb.py with --compare and --details")
    nreal = len(models[0]["measurements"][0])
    index = {row["text"]: row for row in ref["items"]}
    if nreal > n or len(index) != len(ref["items"]) or any(t not in index for t in texts[:nreal]):
        raise ValueError("Reference prompts do not match")
    scale = np.array(ref["scale"])
    target = np.stack([index[t]["measurements"] for t in texts[:nreal]], axis=1)
    measured, ratings, counts, summaries = [], [], [], []
    for row in models:
        if [line["reference"] for line in row["ctc"]] != texts * 4:
            raise ValueError("Reading order or prompts differ")
        values = np.array(row["measurements"])
        mos = np.asarray(row["ratings"])
        if mos.shape != (4, n) or not np.isclose(mos.mean(), row["mos"]):
            raise ValueError("Incomplete ratings")
        if not np.isclose(compare(target, values, scale)["gap"], row["quality"]["gap"]):
            raise ValueError("Incorrect source measurements or calibration")
        totals = {
            k: np.array([line[k] for line in row["ctc"]]).reshape(4, n)
            for k in ("edits", "words", "characterEdits", "letters")
        }
        if not all(x.sum() == row["words"][k] for k, x in totals.items()):
            raise ValueError("Transcription totals differ")
        if "natsPerLetter" in row["words"]:
            totals["nats"] = np.array([line["ctcNats"] for line in row["ctc"]]).reshape(4, n)
            if not np.isclose(totals["nats"].sum() / totals["letters"].sum(), row["words"]["natsPerLetter"]):
                raise ValueError("Transcript probability totals differ")
        measured.append(values)
        ratings.append(mos)
        counts.append(totals)
        summaries.append(
            {
                k: row[k]
                for k in (
                    "quality",
                    "mos",
                    "identity",
                    "words",
                    "perVoice",
                    "render",
                    "prosody",
                    "expressionGap",
                    "coupling",
                    "modulation",
                    "cycles",
                    "beats",
                    "utility",
                    "model",
                    "settings",
                )
                if k in row
            }
        )
    for k in ("words", "letters"):
        if not np.array_equal(counts[0][k], counts[1][k]):
            raise ValueError("Inconsistent transcription denominators")

    def quality(idx):
        a, b = (x[idx] for x in ratings)
        return paired(a, b, np.ones_like(a))

    def errors(idx, num="edits", den="words"):
        return paired(counts[0][num][idx], counts[1][num][idx], counts[0][den][idx])

    def confidence(idx):
        if all("nats" in r for r in counts):
            return {"natsPerLetter": errors(idx, "nats", "letters")}
        return {}

    modulation = {}
    for metric, key in (("coupling", "moments"), ("cycles", "perCycle"), ("modulation", "perModulation")):
        if not any(key in row or metric in row for row in models):
            continue
        if not all(key in row and metric in row for row in models):
            raise ValueError(f"Missing {metric} measurements")
        arrays = np.stack([index[t][metric] for t in texts[:nreal]], axis=1)
        modulation[metric] = diagnostic_check(arrays, models, metric)
    all_rows = slice(None)
    features = {key: [float(d[..., i].mean()) for d in (target, *measured)] for i, key in enumerate(KEYS)}
    speakers = []
    for i in range(4):
        ix = slice(i, i + 1)
        speakers.append(
            dict(
                **confidence(ix),
                mos=quality(ix),
                wer=errors(ix),
                cer=errors(ix, "characterEdits", "letters"),
                gap=[row["quality"]["perVoice"][i] for row in models],
            )
        )
    return dict(
        **modulation,
        **confidence(all_rows),
        fold=report["fold"],
        style=report["delivery"],
        prompts=n,
        matched=nreal,
        baseline=baseline,
        candidate=candidate,
        results=summaries,
        speakers=speakers,
        mos=quality(all_rows),
        wer=errors(all_rows),
        cer=errors(all_rows, "characterEdits", "letters"),
        distances=distance_check(target, *measured, scale),
        means=features,
        pcm=[row["render"]["pcm"] for row in models],
        reference=report["reference"],
        weights=[report["models"][row["model"]] for row in models],
    )


def run(a):
    source = a.report.read_bytes()
    report = json.loads(source)
    reference = a.reference.read_bytes()
    if hashlib.sha256(reference).hexdigest() != report["reference"]:
        raise ValueError("Use the exact comparison reference")
    result = analyze(report, json.loads(reference), a.baseline, a.candidate)
    result["source"] = hashlib.sha256(source).hexdigest()
    with a.out.open("x") as f:
        json.dump(result, f, indent=2, allow_nan=False)
        f.write("\n")
    print(a.baseline, "to", a.candidate, result["prompts"], "prompts,", result["matched"], "matched")
    for k in ("mos", "wer", "cer"):
        r = result[k]
        print(
            f"{k} {r['before']:.4f} -> {r['after']:.4f} ({r['delta']:+.4f}) 95% paired interval",
            np.round(r["interval"], 4),
        )
    print("Gap sensitivity", result["distances"]["gap"])


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("reference", "report", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--baseline", required=True)
    p.add_argument("--candidate", required=True)
    run(p.parse_args())
