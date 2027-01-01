"""Deterministic pattern search on actual game speech with a separate promotion fold.

Every proposal is a neighbor of the incumbent. A combined direction across
improving axes is tested explicitly. Every accepted update must improve on
two sets of prompts while retaining the cast, clarity and real-time playback.
No random baseline or latent sampler, including during candidate selection.
"""

import argparse
import json
import math
import re
import time
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

from journal import Journal
from performance import AXES, check_settings, model_settings, shared_axes
from readings import HERE, Meters, digest, format_result, measure, meter_cache, runtime, subset


def custom_lines(path, reference):
    """Keep game input and intended English separate for counters and names.

    Normalize prompts before testing for overlap across all supplied groups.
    A reference string is never passed to the synthesizer for a custom line.
    """
    from score import words

    data = json.loads(path.read_text(encoding="utf-8"))
    known = {"first", "second", "qualification", "confirmation"}
    if not isinstance(data, dict) or not data or set(data) - known:
        raise ValueError("Use a dialogue object with first, second, qualification or confirmation lists")
    aliases = {tuple(words(row["text"])) for row in reference["items"]}
    allowed = {"text", "expected", "pronunciations", "pace"}
    lookup = {}
    groups = {}
    for group, batch in data.items():
        if not isinstance(batch, list) or not batch:
            raise ValueError(f"Expected lines for {group}")
        groups[group] = []
        for record in batch:
            if isinstance(record, str):
                record = {"text": record}
            if not isinstance(record, dict) or set(record) - allowed:
                raise ValueError("Give a string or an object with text, expected, pace or pronunciations")
            text = record.get("text")
            expected = record.get("expected", text)
            pace = record.get("pace", 100)
            pronunciation = record.get("pronunciations", "")
            if not all(isinstance(t, str) and 1 <= len(t.strip()) <= 256 for t in (text, expected)):
                raise ValueError("Use short, nonempty text and expected speech")
            if type(pace) != int or not 75 <= pace <= 125 or not isinstance(pronunciation, str):
                raise ValueError("Use pace 75 through 125 and plain pronunciation rules")
            if pronunciation.strip() and "expected" not in record:
                raise ValueError("Give the intended spoken text in expected when supplying a pronunciation")
            tokens = words(expected)
            if not tokens or any(not token.isalpha() for token in tokens):
                raise ValueError("Supply expected speech in English words with any numbers spelled out")
            names = {tuple(tokens), tuple(words(text))}
            names.discard(())
            if names & aliases:
                raise ValueError(f"Repeated or overlapping game dialogue in {group}")
            aliases.update(names)
            lookup[expected] = {"text": text, "pace": pace, "pronunciations": pronunciation}
            groups[group].append(expected)
    if "first" in groups and "second" in groups:
        groups["training"] = groups["first"] + groups["second"]
    return groups, lookup


def prompts(a):
    refs = json.loads(a.reference.read_text())
    a.overrides = {}
    dialogue = getattr(a, "dialogue", None)
    if refs["split"] == "test":
        if a.fold != "audit" or not a.compare or dialogue:
            raise ValueError("Only a fixed comparison may see the held-out prompts")
        return {"audit": subset(refs, range(len(refs["items"])), [])}
    if refs["split"] != "dev" or a.fold == "audit":
        raise ValueError("Development prompts required")
    game = [json.loads((HERE / (key + ".json")).read_text()) for key in ("development", "clarity")]
    if len(refs["items"]) < 60:
        raise ValueError("Insufficient common recordings for the hill climb")

    def game_set(i, j):
        return [s for group in game for s in group[i:j]]

    sets = {f"fold{i}": (range(6 * i, 6 * (i + 1)), game_set(i * 2, i * 2 + 2)) for i in range(4)}
    sets.update(
        first=(range(12), game_set(0, 4)),
        second=(range(12, 24), game_set(4, 8)),
        qualification=(range(24, 48), game_set(8, 14)),
        confirmation=(range(48, len(refs["items"])), game_set(14, None)),
        training=(range(24), game_set(0, 8)),
    )
    if a.fold not in sets:
        raise ValueError(f"Unknown prompt fold {a.fold}")
    needed = [a.fold] + ([] if a.compare else [a.promote])
    if dialogue:
        custom, overrides = custom_lines(dialogue, refs)
        for key in needed:
            if key not in custom:
                raise ValueError(f"Include a {key} list in your dialogue, or choose another fold")
            sets[key] = (sets[key][0], custom[key])
            # Unused prompts stay out of worker inputs, reports and search.
            a.overrides.update({name: overrides[name] for name in custom[key]})
    groups = {key: subset(refs, *sets[key]) for key in needed}
    if not a.compare:

        def canon(s):
            return " ".join(re.findall(r"\w+", s.casefold()))

        atext, btext = ({canon(t) for t in x[0]} for x in groups.values())
        if atext & btext:
            raise ValueError("Search and promotion have overlapping prompts")
    return groups


def init(paths, data, delivery, details, dialogue=None):
    global meters, lines, style, full, overrides
    overrides = dialogue
    meters = Meters(*paths)
    lines = data
    style = delivery
    full = details


def assess(task):
    model, settings, fold, player = task
    return measure(meters, model, settings, lines[fold], style, full, player=player, overrides=overrides)


def expression_by_voice(prosody):
    """Equal-weight departures in steady and moving pitch, variety and declination.

    These fixed tolerances are in semitones. Only an explicit expression
    search uses them. The original utility is still recorded separately.
    """
    tolerances = {"steadyRippleST": 0.04, "movingRippleST": 0.14, "variationST": 0.55, "declineST": 1.25}
    errors = []
    for name, scale in tolerances.items():
        target, heard = (prosody[k][name] for k in ("recorded", "synthesized"))
        if len(target) != 4 or len(heard) != 4:
            raise ValueError("Expected a complete cast")
        if not all(math.isfinite(v) for v in (*target, *heard)):
            raise ValueError("Nonfinite contour")
        errors.append([min(3.0, abs(a - b) / scale) for a, b in zip(target, heard)])
    return [sum(part) / len(part) for part in zip(*errors)]


def expression_gap(prosody):
    values = expression_by_voice(prosody)
    return sum(values) / len(values)


def merit(item):
    return item.get("merit", item["utility"])


def allowed(candidate, parent):
    errors, previous = candidate["words"], parent["words"]
    hits = candidate["identity"]
    return (
        merit(candidate) > merit(parent) + 0.025
        and (
            "dialogue" not in parent
            or all(
                n <= old
                for n, old in zip(
                    candidate["dialogue"]["perVoice"], parent["dialogue"]["perVoice"], strict=True
                )
            )
        )
        and candidate["utility"] > parent["utility"] - 0.06
        and errors["edits"] <= previous["edits"] + math.ceil(0.009 * errors["words"])
        and errors["characterEdits"] <= previous["characterEdits"] + math.ceil(0.003 * errors["letters"])
        and hits["hits"] >= parent["identity"]["hits"]
        and hits["p05"] > 0.04
        and candidate["render"]["realtime"] < 0.23
        and candidate["mos"] >= parent["mos"] - 0.035
        and candidate["quality"]["gap"] <= parent["quality"]["gap"] + 0.018
    )


def bounds(model):
    source = model.read_text()
    marker = "export const VOICE = "
    if marker not in source or not source.rstrip().endswith(";"):
        raise ValueError("Expected an exported voice.mjs")
    return model_settings(json.loads(source.split(marker, 1)[1].strip()[:-1]))


def stable(candidate, first, protect):
    # Bound cumulative regressions against the initial reading. A sequence
    # of locally acceptable steps can otherwise give up a whole property.
    if not protect:
        return True
    e = candidate["words"]
    if e["edits"] > first["words"]["edits"] + math.ceil(0.009 * e["words"]):
        return False
    if e["characterEdits"] > first["words"]["characterEdits"] + math.ceil(0.003 * e["letters"]):
        return False
    if candidate["mos"] < first["mos"] - 0.035:
        return False
    initial = first["quality"]["groups"]
    current = candidate["quality"]["groups"]
    return all(current[key] <= initial[key] + 0.08 for key in protect)


def voice_limits(row, first):
    """Reject large regressions in one voice hidden in a cast average."""
    fields = lambda r: zip(
        r["perVoice"],
        r["quality"]["perVoice"],
        r["words"]["perVoice"],
        r["identity"]["perVoice"],
        strict=True,
    )
    values, start = list(fields(row)), list(fields(first))
    if len(values) != 4 or len(start) != 4:
        raise ValueError("Need a full cast")
    extra = max(1, round(0.015 * first["words"]["words"] / 4))
    return all(
        m >= a - 0.070 and gap <= b + 0.12 and errors <= c + extra and hits >= d
        for (m, gap, errors, hits), (a, b, c, d) in zip(values, start, strict=True)
    )


def blends(point, ranked, half=False):
    changes = {}
    for k, r in ranked:
        if k in changes:
            continue
        changes[k] = r["settings"][k]
        if len(changes) in (2, 4, 7, 12):
            yield "+".join(changes), dict(point, **changes)
            if half:
                yield (
                    "half-" + "+".join(changes),
                    dict(
                        point, **{key: round((point[key] + value) / 2, 6) for key, value in changes.items()}
                    ),
                )
    if len(changes) > 1 and len(changes) not in (2, 4, 7, 12):
        yield "all", dict(point, **changes)


def readable(row, baseline):
    """Tight cumulative bounds when optimizing the smooth recognition proxy."""
    now, old = row["words"], baseline["words"]
    return (
        now["edits"] <= old["edits"] + 1
        and now["characterEdits"] <= old["characterEdits"] + 2
        and now["natsPerLetter"] <= old["natsPerLetter"] + 0.0015
    )


def local_steps(
    point,
    start,
    trials,
    clarity,
    expression,
    step,
    coupling=0.0,
    beats=0.0,
    cycles=0.0,
    modulation=0.0,
    peaks=0.0,
):
    """Interpolate a separate parabola per axis using only the search fold.

    Greedy edits are discontinuous, so leave them out of these proposals.
    Their measured values still count in the actual decision on both folds.
    Don't extrapolate past a tested move or combine a large number of weak
    directions. The ridge limits overshoot on flat stretches.
    """

    def smooth(row):
        return (
            20 * row["mos"]
            - 14 * row["quality"]["gap"]
            - clarity * row["words"]["natsPerLetter"]
            - expression * row.get("expressionGap", 0)
            - modulation * row.get("modulation", {}).get("gapDB", 0)
            - cycles * row.get("cycles", {}).get("gap", 0)
            - peaks * row.get("peaks", {}).get("gap", 0)
            - beats * row.get("beats", {}).get("gap", 0)
            - coupling * row.get("coupling", {}).get("gap", 0)
        )

    base = smooth(start)
    samples = {}
    for k, r in trials:
        offset = (r["settings"][k] - point[k]) / (step * AXES[k][0])
        if abs(offset) > 1.0e-5:
            samples.setdefault(k, []).append((offset, smooth(r) - base))
    directions = []
    for k, values in samples.items():
        if len(values) == 2:
            (left, a), (right, b) = sorted(values)
            curve = (b / right - a / left) / (right - left)
            slope = a / left - curve * left
        else:
            ((pos, target),) = values
            left, right = min(0, pos), max(0, pos)
            curve, slope = 0.0, target / pos
        # A convex fit can have a better endpoint opposite its local slope.
        ridge = 0.035
        options = [left, right, 0.0]
        if curve < ridge:
            options.append(max(left, min(right, 0.5 * slope / (ridge - curve))))

        def expected(t, slope=slope, curve=curve, ridge=ridge):
            return t * (slope + (curve - ridge) * t)

        t = max(options, key=expected)
        if expected(t) > 0.001:
            directions.append((expected(t), k, t))
    directions.sort(reverse=True)
    used = set()
    for count in (3, 7, 14):
        top = directions[:count]
        if len(top) < 2 or len(top) in used:
            continue
        used.add(len(top))
        for fraction in (1.0, 0.5):
            proposal = point.copy()
            for _, k, t in top:
                stride, lo, hi, _ = AXES[k]
                proposal[k] = round(min(hi, max(lo, point[k] + fraction * step * stride * t)), 6)
            yield f"interpolate-{len(top)}-{fraction:g}", proposal


def propose(point, step, fixed=()):
    for k, v in point.items():
        if k in fixed:
            continue
        distance, lo, hi, _ = AXES[k]
        for sign in (-1, 1):
            new = round(min(hi, max(lo, v + sign * step * distance)), 6)
            if abs(new - v) > 1e-6:
                yield k, dict(point, **{k: new})


def run(a):
    if a.jobs < 1 or a.rounds < 1 or a.shortlist < 1 or not math.isfinite(a.step) or a.step <= 0:
        raise ValueError("Use positive workers, rounds, shortlist size and a finite positive step")
    if not all(
        math.isfinite(k) and k >= 0
        for k in (a.expression, a.clarity, a.coupling, a.beats, a.cycles, a.modulation, a.peaks)
    ):
        raise ValueError("Use a finite nonnegative weight")
    if a.compare and (
        a.balanced
        or a.expression
        or a.clarity
        or a.coupling
        or a.beats
        or a.cycles
        or a.modulation
        or a.peaks
        or a.seed
        or a.model
        or a.fixed
        or a.preserve
    ):
        raise ValueError("Use only the frozen candidate list for a comparison")
    if not a.compare and (
        a.fold == a.promote
        or (
            {a.fold, a.promote} != {"first", "second"}
            and {a.fold, a.promote} - {"fold0", "fold1", "fold2", "fold3"}
        )
    ):
        raise ValueError("Search and promotion must use disjoint training folds")
    sets = prompts(a)
    if a.modulation and len(sets[a.fold]) < 8:
        raise ValueError("Envelope search requires a reference made with --modulation")
    if a.cycles and len(sets[a.fold]) < 7:
        raise ValueError("Cycle search requires a reference made with --cycles")
    if (a.beats or a.peaks) and len(sets[a.fold]) < 6:
        raise ValueError("Vowel dynamics search requires a reference made with --beats")
    if a.coupling and len(sets[a.fold]) < 5:
        raise ValueError("Pulse energy search requires a reference made with --coupling")
    if a.expression and len(sets[a.fold]) < 4:
        raise ValueError("Expression search requires a reference made with --profiles")
    points = {}
    if a.compare:
        candidates = [
            (row["name"], row["model"], row.get("settings", {})) for row in json.loads(a.compare.read_text())
        ]
        if not candidates or len({row[0] for row in candidates}) != len(candidates):
            raise ValueError("Use a nonempty list of uniquely named comparisons")
    elif a.model:
        candidates = [("initial", a.model, json.loads(a.seed.read_text()) if a.seed else {})]
    else:
        raise ValueError("Supply a model or a fixed comparison list")
    for name, key, parameters in candidates:
        if not isinstance(name, str) or not name.strip() or not re.fullmatch(r"[\w-][\w.-]*", key):
            raise ValueError("Expected a name and a model directory inside the bank")
        if key not in points:
            points[key] = bounds(a.bank / key / "voice.mjs")
        check_settings(parameters, points[key])
    players = {k: Path(v) for k, v in a.player}
    if len(players) != len(a.player) or set(players) - set(points) or (players and not a.compare):
        raise ValueError("Pin at most one player per compared model")
    if not a.compare:
        contents = (a.bank / a.model / "voice.mjs").read_text()
        tuning = json.loads(contents.split("export const VOICE = ", 1)[1].strip()[:-1]).get("tuning")
        point = dict(points[a.model], **candidates[0][2])
        axes = shared_axes(point, tuning)
        if set(candidates[0][2]) - axes:
            raise ValueError("Seed cannot change a speaker-specific control")
        a.fixed = sorted(set(a.fixed) | (set(point) - axes))
        if set(a.fixed) - set(point) or not set(point) - set(a.fixed):
            raise ValueError("Fix only supported controls and leave an axis to search")
    started = time.monotonic()
    cache = {}
    summary = {
        "runtime": runtime(device=a.meter_device),
        "players": {k: runtime(v)["engine"] for k, v in players.items()},
        "expression": a.expression,
        "clarity": a.clarity,
        "coupling": a.coupling,
        "beats": a.beats,
        "peaks": a.peaks,
        "cycles": a.cycles,
        "modulation": a.modulation,
        "fold": a.fold,
        "delivery": a.delivery,
        "reference": digest(a.reference),
        "files": {
            p.name: digest(p)
            for p in [
                HERE / v
                for v in (
                    "beats.py",
                    "coherence.py",
                    "breath_check.py",
                    "reading.mjs",
                    "naturalness.py",
                    "readings.py",
                    "hillclimb.py",
                    "journal.py",
                    "modulation.py",
                    "performance.py",
                    "identity.py",
                    "score.py",
                )
            ]
            + [
                a.meters / "utmos.onnx",
                a.meters / "wav2vec/model.onnx",
                a.meters / "wav2vec/vocab.json",
                a.identity,
            ]
        },
        "texts": {k: s[0] for k, s in sets.items()},
        "models": {model: digest(a.bank / model / "voice.mjs") for model in points},
    }
    if a.overrides:
        summary["overrides"] = a.overrides
    context = dict(
        summary,
        candidates=candidates,
        fixed=a.fixed,
        promote=a.promote,
        preserve=a.preserve,
        balanced=a.balanced,
        shortlist=a.shortlist,
        step=a.step,
        details=a.details,
        compare=bool(a.compare),
    )
    with (
        meter_cache(not a.no_meter_cache) as clips,
        ProcessPoolExecutor(
            a.jobs,
            initializer=init,
            initargs=(
                (a.meters, a.identity, a.meter_device, clips),
                sets,
                a.delivery,
                a.details,
                a.overrides,
            ),
        ) as pool,
        Journal(a.out, context, a.resume_from) as journal,
    ):

        def evaluate(candidates, fold):
            pending = {}
            ids = []
            for name, model, settings in candidates:
                check_settings(settings, points[model])
                key = (model, tuple(sorted(settings.items())), fold)
                ids.append((name, key))
                if key not in cache and key not in pending:
                    job = (a.bank / model / "voice.mjs", settings, fold, players.get(model))
                    pending[key] = journal.submit(
                        {"model": model, "settings": settings, "fold": fold}, pool, assess, job
                    )
            for key, future in pending.items():
                r = future.result()
                if "prosody" in r:
                    r["expressionGap"] = expression_gap(r["prosody"])
                if a.expression or a.clarity or a.coupling or a.beats or a.cycles or a.modulation or a.peaks:
                    r["merit"] = (
                        r["utility"]
                        - a.expression * r.get("expressionGap", 0)
                        - a.clarity * r["words"]["natsPerLetter"]
                        - a.modulation * r.get("modulation", {}).get("gapDB", 0)
                        - a.cycles * r.get("cycles", {}).get("gap", 0)
                        - a.peaks * r.get("peaks", {}).get("gap", 0)
                        - a.beats * r.get("beats", {}).get("gap", 0)
                        - a.coupling * r.get("coupling", {}).get("gap", 0)
                    )
                r.update(index=len(cache), model=key[0], fold=fold)
                journal.append(r)
                cache[key] = r
            return [(name, cache[key]) for name, key in ids]

        if a.compare:
            scores = evaluate(candidates, a.fold)
            summary["results"] = {}
            for name, r in scores:
                assert name not in summary["results"]
                summary["results"][name] = r
                print(name, format_result(r), flush=True)
        else:
            summary["log"] = []

            def single(c, fold):
                return evaluate([("start", a.model, c)], fold)[0][1]

            current = single(point, a.fold)
            guard = single(point, a.promote)
            print("Start", format_result(current), flush=True)
            print("Guard", format_result(guard), flush=True)
            summary.update(
                balanced=a.balanced,
                start=current,
                guard=guard,
                accepted=[],
                promote=a.promote,
                fixed=a.fixed,
                preserve=a.preserve,
                step=a.step,
                rounds=a.rounds,
                shortlist=a.shortlist,
            )

            def steady(row, reference):
                return (
                    stable(row, reference, a.preserve)
                    and (not a.balanced or voice_limits(row, reference))
                    and (not a.clarity or readable(row, reference))
                    and (
                        not a.modulation
                        or row["modulation"]["gapDB"] <= reference["modulation"]["gapDB"] + 0.08
                    )
                    and (not a.cycles or row["cycles"]["gap"] <= reference["cycles"]["gap"] + 0.045)
                    and (not a.peaks or row["peaks"]["gap"] <= reference["peaks"]["gap"] + 0.025)
                    and (not a.beats or row["beats"]["gap"] <= reference["beats"]["gap"] + 0.025)
                    and (not a.coupling or row["coupling"]["gap"] <= reference["coupling"]["gap"] + 0.003)
                )

            def improves(r):
                return allowed(r, current) and steady(r, summary["start"])

            step = a.step
            for gen in range(a.rounds):
                trials = evaluate([(k, a.model, c) for k, c in propose(point, step, a.fixed)], a.fold)
                ranked = sorted([(k, r) for k, r in trials if improves(r)], key=lambda v: -merit(v[1]))
                combined = [(label, a.model, value) for label, value in blends(point, ranked, a.balanced)]
                if a.clarity:
                    combined.extend(
                        (label, a.model, values)
                        for label, values in local_steps(
                            point,
                            current,
                            trials,
                            a.clarity,
                            a.expression,
                            step,
                            a.coupling,
                            a.beats,
                            a.cycles,
                            a.modulation,
                            a.peaks,
                        )
                    )
                merged = evaluate(combined, a.fold)
                options = ranked[: a.shortlist] + [(k, r) for k, r in merged if improves(r)]
                testing = evaluate([(k, a.model, r["settings"]) for k, r in options], a.promote)
                promoted = []
                for (k, r), (_, b) in zip(options, testing):
                    if allowed(b, guard) and steady(b, summary["guard"]):
                        promoted.append((merit(r) + merit(b), k, r, b))
                print(
                    "Round",
                    gen + 1,
                    "step",
                    step,
                    "candidates",
                    len(cache),
                    "eligible",
                    len(ranked),
                    "promotable",
                    len(promoted),
                    "seconds",
                    round(time.monotonic() - started, 1),
                    flush=True,
                )
                summary["log"].append(
                    {
                        "round": gen + 1,
                        "step": step,
                        "evaluations": len(cache),
                        "eligible": len(ranked),
                        "promotable": len(promoted),
                    }
                )
                if not promoted:
                    step *= 0.5
                    if step < 0.12:
                        break
                    continue
                _, label, current, guard = max(promoted, key=lambda v: v[0])
                point = current["settings"]
                print("Accept", label, format_result(current), flush=True)
                print("Guard", format_result(guard), flush=True)
                print("Position", json.dumps(point, sort_keys=True), flush=True)
                summary["accepted"].append(
                    {"round": gen + 1, "changed": label, "index": current["index"], "guard": guard["index"]}
                )
                (a.out / "settings.json").write_text(json.dumps(point, indent=2) + "\n")
                if (gen + 1) % 3 == 0:
                    step *= 0.7
            summary.update(winner=current, confirmed=guard)
            (a.out / "settings.json").write_text(json.dumps(point, indent=2) + "\n")
    summary.update(evaluations=len(cache), reused=journal.used, seconds=time.monotonic() - started)
    (a.out / "result.json").write_text(json.dumps(summary, indent=2, allow_nan=False) + "\n")
    print("Completed", len(cache), "measurements in", round(summary["seconds"], 1), "s", flush=True)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for name in ("reference", "bank", "meters", "identity", "out"):
        p.add_argument("--" + name, type=Path, required=True)
    p.add_argument("--dialogue", type=Path, help="JSON file of custom development lines")
    p.add_argument("--meter-device", choices=("cpu", "cuda"), default="cpu")
    p.add_argument(
        "--no-meter-cache", action="store_true", help="Run the three evaluators even on repeated clips"
    )
    p.add_argument("--jobs", type=int, default=4)
    p.add_argument("--rounds", type=int, default=7)
    p.add_argument("--shortlist", type=int, default=6)
    p.add_argument("--fixed", nargs="+", choices=sorted(AXES), default=[])
    p.add_argument(
        "--preserve",
        nargs="+",
        choices=["pulses", "intonation", "rhythm", "articulation", "resonance"],
        default=[],
    )
    p.add_argument(
        "--balanced",
        action="store_true",
        help="Bound each speaker against the initial voice and try smaller joint moves",
    )
    p.add_argument("--modulation", type=float, default=0.0, help="Cost per dB of mismatch in envelope motion")
    p.add_argument(
        "--cycles", type=float, default=0.0, help="Optional cost of frequency-dependent cycle differences"
    )
    p.add_argument("--peaks", type=float, default=0.0, help="Cost of mismatched word emphasis")
    p.add_argument(
        "--beats", type=float, default=0.0, help="Optional cost on the order and strength of vowel changes"
    )
    p.add_argument(
        "--coupling",
        type=float,
        default=0.0,
        help="Optional penalty on pitch-synchronous energy distribution mismatch",
    )
    p.add_argument(
        "--clarity",
        type=float,
        default=0.0,
        help="Optional penalty on CTC negative log probability per reference letter",
    )
    p.add_argument(
        "--expression",
        type=float,
        default=0.0,
        help="Optional penalty for departure from recorded pitch dynamics",
    )
    p.add_argument("--step", type=float, default=1.0)
    p.add_argument("--fold", default="fold0")
    p.add_argument("--promote", default="fold1")
    p.add_argument("--model")
    p.add_argument(
        "--resume-from", type=Path, help="Replay verified trials from this run into a new directory"
    )
    p.add_argument("--seed", type=Path)
    p.add_argument("--compare", type=Path)
    p.add_argument(
        "--player",
        nargs=2,
        metavar=("MODEL", "DIRECTORY"),
        action="append",
        default=[],
        help="Use a pinned nanoodle-js working tree for one control in --compare",
    )
    p.add_argument("--details", action="store_true")
    p.add_argument("--delivery", choices=["natural", "upbeat", "gentle"], default="natural")
    run(p.parse_args())
