"""Calibrate four people independently, then audition the whole cast.

One coordinate sweep evaluates four changes at once, one per speaker. Rank
settings within a voice. Check combinations together with a second prompt
fold so that a gain for one voice cannot mask a loss of another speaker's
identity. The model, gestures, phrase selection and timing remain fixed.
"""

import argparse
import json
import math
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from hillclimb import allowed, bounds, expression_by_voice, expression_gap, local_steps, prompts, propose
from journal import Journal
from naturalness import compare
from performance import FILTER_AXES, check_tuning
from readings import HERE, Meters, digest, format_result, measure, meter_cache, objective, runtime


def merit(row, weights):
    return (
        row["utility"]
        - weights["expression"] * row["expressionGap"]
        - weights["coupling"] * row.get("coupling", {}).get("gap", 0.0)
        - weights.get("modulation", 0.0) * row.get("modulation", {}).get("gapDB", 0.0)
        - weights.get("cycles", 0.0) * row.get("cycles", {}).get("gap", 0.0)
        - weights.get("peaks", 0.0) * row.get("peaks", {}).get("gap", 0.0)
        - weights["beats"] * row.get("beats", {}).get("gap", 0.0)
        - weights["clarity"] * row["words"]["natsPerLetter"]
    )


def voices(result, data, weights):
    """Break down measured loss. The final identity test always stays joint."""
    texts, target, scale, *_ = data
    n = len(texts)
    generated = np.array(result.pop("measurements"))
    del result["ratings"]
    rows = result.pop("ctc")
    stats = []
    for i in range(4):
        lines = rows[n * i : n * (i + 1)]
        if [r["reference"] for r in lines] != texts:
            raise ValueError("Mismatched text order")
        counts = {k: sum(r[k] for r in lines) for k in ("edits", "words", "characterEdits", "letters")}
        counts["natsPerLetter"] = sum(t["ctcNats"] for t in lines) / counts["letters"]
        ok = {"hits": result["identity"]["perVoice"][i], "trials": n}
        q = compare(target[i : i + 1], generated[i : i + 1], scale)
        mos = result["perVoice"][i]
        score = objective(mos, q["gap"], counts, ok)
        motion = expression_by_voice(result["prosody"])[i]
        row = {
            "utility": score,
            "words": counts,
            "mos": mos,
            "quality": q,
            "identity": ok,
            "expressionGap": motion,
        }
        if "coupling" in result:
            row["coupling"] = {"gap": result["coupling"]["perVoice"][i]}
        if "peaks" in result:
            row["peaks"] = {"gap": result["peaks"]["perVoice"][i]["gap"]}
        if "beats" in result:
            row["beats"] = {"gap": result["beats"]["perVoice"][i]["gap"]}
        if "cycles" in result:
            row["cycles"] = {"gap": result["cycles"]["byVoice"][i]}
        if "modulation" in result:
            row["modulation"] = {"gapDB": result["modulation"]["byVoice"][i]}
        if "dialogue" in result:
            row["gameEdits"] = result["dialogue"]["perVoice"][i]
        row["merit"] = merit(row, weights)
        stats.append(row)
    result.pop("gestures", None)
    result.pop("perCycle", None)
    result.pop("perModulation", None)
    result.pop("moments", None)
    return stats


def init(paths, sets, model, weight, dialogue=None):
    global overrides
    overrides = dialogue
    global meters, lines, voice, penalty
    meters = Meters(*paths)
    lines = sets
    voice = model
    penalty = weight


def evaluate(tuning, fold):
    result = measure(meters, voice, {}, lines[fold], details=True, tuning=tuning, overrides=overrides)
    result["byVoice"] = voices(result, lines[fold], penalty)
    result["expressionGap"] = expression_gap(result["prosody"])
    result["merit"] = merit(result, penalty)
    result.update(tuning=tuning, fold=fold)
    return result


def acceptable(row, prev, start):
    """Speaker-level safety checks against both current and initial performance."""
    words, first = row["words"], start["words"]
    return (
        row["identity"]["hits"] >= prev["identity"]["hits"]
        and ("gameEdits" not in prev or row["gameEdits"] <= prev["gameEdits"])
        and row["merit"] >= prev["merit"] + 0.035
        and row["utility"] >= prev["utility"] - 0.04
        and row["utility"] >= start["utility"] - 0.025
        and row["mos"] >= start["mos"] - 0.045
        and row["quality"]["gap"] <= start["quality"]["gap"] + 0.016
        and ("modulation" not in row or row["modulation"]["gapDB"] <= start["modulation"]["gapDB"] + 0.12)
        and ("cycles" not in row or row["cycles"]["gap"] <= start["cycles"]["gap"] + 0.06)
        and words["edits"] <= first["edits"] + math.ceil(first["words"] * 0.006)
        and words["characterEdits"] <= first["characterEdits"] + math.ceil(first["letters"] * 0.002)
        and all(v <= start["quality"]["groups"][k] + 0.105 for k, v in row["quality"]["groups"].items())
    )


def select(candidates, voice, prev, start):
    return sorted(
        (
            c
            for c in candidates
            if acceptable(c["byVoice"][voice], prev["byVoice"][voice], start["byVoice"][voice])
        ),
        key=lambda c: -c["byVoice"][voice]["merit"],
    )


def combine(candidates, point, n):
    """Walk along only the top n distinct improving axes for each voice."""
    trial = [dict(row) for row in point]
    for who, ranking in enumerate(candidates):
        changes = {}
        for r in ranking:
            fields = {k: v for k, v in r["tuning"][who].items() if point[who][k] != v}
            if len(fields) != 1:
                raise ValueError("Only combine single-axis trials")
            k, v = next(iter(fields.items()))
            changes.setdefault(k, v)
            if len(changes) >= n:
                break
        trial[who].update(changes)
    return trial


def fitted_steps(current, towards, trials, point, weights, step):
    """Interpolate only the axes each speaker actually moved."""
    choices = []
    for i, base in enumerate(point):
        estimates = []
        for (name, _), trial in zip(towards, trials, strict=True):
            move = trial["tuning"][i]
            if base[name] != move[name]:
                estimates.append((name, dict(trial["byVoice"][i], settings=move)))
        moves = local_steps(
            base,
            current["byVoice"][i],
            estimates,
            weights["clarity"],
            weights["expression"],
            step,
            weights["coupling"],
            weights["beats"],
            weights.get("cycles", 0.0),
            weights.get("modulation", 0.0),
            weights.get("peaks", 0.0),
        )
        choices.append([candidate for _, candidate in moves])
    return [
        [v[k] if k < len(v) else point[i] for i, v in enumerate(choices)]
        for k in range(max(map(len, choices)))
    ]


def run(a):
    weights = {
        k: getattr(a, k)
        for k in ("expression", "clarity", "coupling", "beats", "cycles", "modulation", "peaks")
    }
    if a.rounds < 1 or a.jobs < 1 or not all(math.isfinite(v) and v >= 0 for v in weights.values()):
        raise ValueError("Expected positive counts and a finite nonnegative expression weight")
    if not math.isfinite(a.step) or a.step <= 0 or a.shortlist < 1:
        raise ValueError("Choose positive step and shortlist")
    a.fold, a.promote, a.compare = "first", "second", None
    data = prompts(a)
    if a.modulation and len(data[a.fold]) < 8:
        raise ValueError("Include --modulation in calibration")
    if a.cycles and len(data[a.fold]) < 7:
        raise ValueError("Include --cycles in calibration")
    if (a.beats or a.peaks) and len(data[a.fold]) < 6 or a.coupling and len(data[a.fold]) < 5:
        raise ValueError("Include the requested pulse or vowel measurements in calibration")
    if len(data[a.fold]) < 4:
        raise ValueError("Prepare dev targets with --profiles")
    params = bounds(a.model)
    meta = json.loads(a.model.read_text().split("export const VOICE = ", 1)[1].strip()[:-1])
    if not meta.get("phonation", {}).get("periods"):
        raise ValueError("Start with the linked phonation generator")
    seed = meta.get("tuning", [{} for _ in range(4)])
    check_tuning(seed, params)
    names = sorted(FILTER_AXES.intersection(params) if a.axes is None else set(a.axes))
    if not names or set(names) - set(params):
        raise ValueError(f"Unavailable filters {sorted(set(names) - set(params))}")
    # Retain locked per-voice controls without proposing changes to them.
    point = [{k: params[k] for k in names} | row for row in seed]
    check_tuning(point, params)
    started = time.monotonic()
    summary = dict(
        runtime=runtime(device=a.meter_device),
        weights=digest(a.model),
        reference=digest(a.reference),
        axes=names,
        step=a.step,
        shortlist=a.shortlist,
        rounds=a.rounds,
        axesFixed=sorted(set(FILTER_AXES) - set(names)),
        **weights,
        files={
            p.name: digest(p)
            for p in [
                HERE / n
                for n in (
                    "beats.py",
                    "coherence.py",
                    "breath_check.py",
                    "reading.mjs",
                    "naturalness.py",
                    "readings.py",
                    "hillclimb.py",
                    "performance.py",
                    "identity.py",
                    "score.py",
                    "cast_search.py",
                    "journal.py",
                    "modulation.py",
                )
            ]
            + [
                a.meters / "utmos.onnx",
                a.meters / "wav2vec/model.onnx",
                a.meters / "wav2vec/vocab.json",
                a.identity,
            ]
        },
        texts={k: g[0] for k, g in data.items()},
        accepted=[],
        log=[],
    )
    cache = {}
    if a.overrides:
        summary["overrides"] = a.overrides
    context = {k: v for k, v in summary.items() if k != "rounds"}
    with (
        meter_cache(not a.no_meter_cache) as clips,
        ProcessPoolExecutor(
            a.jobs,
            initializer=init,
            initargs=((a.meters, a.identity, a.meter_device, clips), data, a.model, weights, a.overrides),
        ) as pool,
        Journal(a.out, context, a.resume_from) as journal,
    ):

        def score(candidates, fold):
            tasks = {}
            order = []
            for tuning in candidates:
                check_tuning(tuning, params)
                key = (json.dumps(tuning, sort_keys=True), fold)
                order.append(key)
                if key not in cache and key not in tasks:
                    tasks[key] = journal.submit(
                        {"tuning": tuning, "fold": fold}, pool, evaluate, tuning, fold
                    )
            for key, job in tasks.items():
                r = job.result()
                r["index"] = len(cache)
                journal.append(r)
                cache[key] = r
            return [cache[k] for k in order]

        start, guard = [score([point], k)[0] for k in (a.fold, a.promote)]
        current, protected = start, guard
        start["model"] = a.model.parent.name
        summary.update(start=start, guard=guard)
        for tag, reading in [("Start", start), ("Guard", guard)]:
            print(tag, format_result(reading), flush=True)
        step = a.step
        for g in range(a.rounds):
            towards = {}
            for i, base in enumerate(point):
                for name, move in propose(base, step, set(base) - set(names)):
                    sign = move[name] > base[name]
                    towards.setdefault((name, sign), list(point))[i] = move
            trials = score(towards.values(), a.fold)
            ranking = [select(trials, i, current, start) for i in range(4)]
            proposals = [combine(ranking, point, n) for n in (2, 4, 7, len(names))]
            if a.clarity or a.beats or a.cycles or a.modulation or a.peaks:
                proposals.extend(fitted_steps(current, towards, trials, point, weights, step))
            for r in range(a.shortlist):
                proposals.append(
                    [v[r]["tuning"][i] if r < len(v) else point[i] for i, v in enumerate(ranking)]
                )
            tested = {k: score(proposals, k) for k in (a.fold, a.promote)}

            def validated(i, tested=tested, current=current, protected=protected):
                options = [
                    (u, v)
                    for u, v in zip(tested[a.fold], tested[a.promote])
                    if acceptable(u["byVoice"][i], current["byVoice"][i], start["byVoice"][i])
                    and acceptable(v["byVoice"][i], protected["byVoice"][i], guard["byVoice"][i])
                ]
                options.sort(key=lambda pair: -sum(row["byVoice"][i]["merit"] for row in pair))
                return options

            choices = [validated(i) for i in range(4)]
            joint = []
            for j in range(2):
                joint.append(
                    [
                        opts[min(j, len(opts) - 1)][0]["tuning"][i] if opts else point[i]
                        for i, opts in enumerate(choices)
                    ]
                )
            passing = []
            for left, right in zip(score(joint, a.fold), score(joint, a.promote)):
                if allowed(left, current) and allowed(right, protected):
                    passing.append((left, right))
            row = {
                "round": g + 1,
                "step": step,
                "evaluations": len(cache),
                "eligible": list(map(len, ranking)),
                "promotable": list(map(len, choices)),
                "seconds": round(time.monotonic() - started, 2),
            }
            summary["log"].append(row)
            print("Round", row, flush=True)
            if not passing:
                step *= 0.5
                if step < 0.12:
                    break
                continue
            current, protected = max(passing, key=lambda pair: sum(item["merit"] for item in pair))
            point = current["tuning"]
            summary["accepted"].append(
                {"round": g + 1, "index": current["index"], "guard": protected["index"]}
            )
            print("Accept", format_result(current), flush=True)
            print("Guard", format_result(protected), flush=True)
            if (g + 1) % 2 == 0:
                step *= 0.7
    # Keep only adjustments relative to the shared preset.
    tuning = [{k: v for k, v in x.items() if params[k] != v} for x in point]
    summary.update(
        winner=current,
        confirmed=protected,
        tuning=tuning,
        evaluations=len(cache),
        reused=journal.used,
        seconds=time.monotonic() - started,
    )
    (a.out / "tuning.json").write_text(json.dumps(tuning, indent=2) + "\n")
    (a.out / "result.json").write_text(json.dumps(summary, indent=2, allow_nan=False) + "\n")
    print("Completed", len(cache), "measurements in", round(summary["seconds"], 1), "s", flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("reference", "model", "meters", "identity", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument(
        "--axes",
        choices=sorted(FILTER_AXES),
        nargs="+",
        help="By default search all per-voice filters available on the input model",
    )
    p.add_argument(
        "--resume-from", type=Path, help="Replay verified trials from this run into a new directory"
    )
    p.add_argument("--dialogue", type=Path, help="JSON file of custom development lines")
    p.add_argument("--meter-device", choices=("cpu", "cuda"), default="cpu")
    p.add_argument(
        "--no-meter-cache", action="store_true", help="Run the three evaluators even on repeated clips"
    )
    p.add_argument("--jobs", type=int, default=4)
    p.add_argument("--rounds", type=int, default=6)
    p.add_argument("--step", type=float, default=0.9)
    p.add_argument("--shortlist", type=int, default=6)
    p.add_argument("--coupling", type=float, default=0.0, help="Cost of the pulse energy gap")
    p.add_argument("--modulation", type=float, default=0.0, help="Cost per dB of mismatch in envelope motion")
    p.add_argument("--cycles", type=float, default=0.0, help="Cost of frequency-dependent cycle differences")
    p.add_argument("--peaks", type=float, default=0.0, help="Cost of mismatched word emphasis")
    p.add_argument("--beats", type=float, default=0.0, help="Cost of vowel-to-vowel dynamics")
    p.add_argument("--clarity", type=float, default=0.0, help="Cost per nat per reference letter")
    p.add_argument("--expression", type=float, default=2.0)
    run(p.parse_args())
