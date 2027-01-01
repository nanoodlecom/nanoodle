"""Readable local reports for a voice_lab run. No audio or embeddings."""

import csv
import hashlib
import html
import json
from pathlib import Path


def table(data):
    """One row per model on a comparison or two pairs on a climb."""
    if "results" in data:
        return list(data["results"].items())
    return [
        (label, data[name])
        for label, name in (
            ("Initial · search", "start"),
            ("Final · search", "winner"),
            ("Initial · check", "guard"),
            ("Final · check", "confirmed"),
        )
    ]


def extract(row):
    w, i = row["words"], row["identity"]
    reads = i["trials"]
    if not reads or w["words"] <= 0 or w["letters"] <= 0:
        raise ValueError("Expected scored readings")
    result = {
        "readings": reads,
        "utmos": row["mos"],
        "acoustic_gap": row["quality"]["gap"],
        "word_errors": w["edits"],
        "words": w["words"],
        "wer": w["edits"] / w["words"],
        "character_errors": w["characterEdits"],
        "letters": w["letters"],
        "cer": w["characterEdits"] / w["letters"],
        "identified": i["hits"],
        "realtime_factor": row["render"]["realtime"],
        "utility": row["utility"],
    }
    if "dialogue" in row:
        d = row["dialogue"]
        result.update(
            game_readings=d["readings"],
            game_word_errors=d["edits"],
            game_words=d["words"],
            game_wer=d["edits"] / d["words"],
            game_character_errors=d["characterEdits"],
            game_letters=d["letters"],
            game_cer=d["characterEdits"] / d["letters"],
        )
        for name, count in zip(PROFILES, d["perVoice"], strict=True):
            result[f"game_errors_{name}"] = count
    if "merit" in row:
        result["merit"] = row["merit"]
    if "expressionGap" in row:
        result["expression_gap"] = row["expressionGap"]
    if "modulation" in row:
        result["modulation_gap_db"] = row["modulation"]["gapDB"]
    if "natsPerLetter" in w:
        result["nats_per_letter"] = w["natsPerLetter"]
    for metric in ("beats", "peaks", "coupling", "cycles"):
        if metric in row:
            result[metric + "_gap"] = row[metric]["gap"]
    result.update(pcm_sha256=row["render"]["pcm"])
    return result


PROFILES = ("bright", "warm", "clear", "deep")
DIMENSIONS = {
    "expression_gap": ("expression", "Pitch"),
    "peaks_gap": ("peaks", "Word emphasis"),
    "beats_gap": ("beats", "Vowels"),
    "coupling_gap": ("coupling", "Pulse energy"),
    "cycles_gap": ("cycles", "Cycles"),
    "modulation_gap_db": ("modulation", "Envelope (dB)"),
    "nats_per_letter": ("clarity", "Nats per letter"),
}


def cell(value):
    """Quote user-supplied speech inside a Markdown table."""
    text = html.escape(" ".join(str(value).split()), quote=False)
    return "".join(f"&#{ord(ch)};" if ch in "|`[]*_~\\" else ch for ch in text)


def breakdown(values, data):
    dims = [k for k in DIMENSIONS if any(k in v for v in values.values())]
    if not dims:
        return []
    metrics = ["utility"] + (["merit"] if any("merit" in x for x in values.values()) else [])
    columns = [DIMENSIONS[key][1] + " ↓" for key in dims] + [key.title() + " ↑" for key in metrics]
    result = [
        "## What changed in the sound",
        "",
        (
            "The pitch, word emphasis, vowel, pulse, cycle and envelope gaps measure distance to recorded speech. "
            "Nats per letter measure how surprised the recognizer was by the intended text."
        ),
        "",
        "| Voice | " + " | ".join(columns) + " |",
        "| --- |" + " ---: |" * len(columns),
    ]
    for name, row in values.items():
        figures = [f"{row[k]:.4f}" if k in row else "—" for k in dims + metrics]
        result.append(f"| {cell(name)} | " + " | ".join(figures) + " |")
    result += [
        "",
        "Utility combines predicted quality, the acoustic gap, transcription errors and speaker identification.",
    ]
    if "merit" in metrics:
        costs = [
            f"{data[key]:g} × {label.lower().replace('db', 'dB')}"
            for key, label in DIMENSIONS.values()
            if data.get(key)
        ]
        result.append(
            "Merit subtracts the following costs from utility for this search. " + " + ".join(costs)
            if costs
            else "Merit equals utility in this search."
        )
    return result + [""]


def speakers(rows):
    if not all(
        "perVoice" in row
        and "perVoice" in row["words"]
        and "perVoice" in row["identity"]
        and "perVoice" in row["quality"]
        for _, row in rows
    ):
        return []
    result = [
        "## Results by speaker",
        "",
        "| Voice | Speaker | Predicted quality ↑ | Acoustic gap ↓ | Word errors ↓ | Identified ↑ |",
        "| --- | --- | ---: | ---: | ---: | ---: |",
    ]
    for label, row in rows:
        identity = row["identity"]
        if identity["trials"] % 4 or row["words"]["words"] % 4:
            raise ValueError("Every voice must read the same prompts")
        for i, name in enumerate(PROFILES):
            result.append(
                f"| {cell(label)} | {name} | {row['perVoice'][i]:.3f} | "
                f"{row['quality']['perVoice'][i]:.3f} | {row['words']['perVoice'][i]} / {row['words']['words'] // 4} | "
                f"{identity['perVoice'][i]} / {identity['trials'] // 4} |"
            )
    return result + [""]


def misses(rows, limit=3):
    if not all("ctc" in r for _, r in rows):
        return []
    result = []
    for label, row in rows:
        n = len(row["ctc"]) // 4
        if n == 0 or n * 4 != row["identity"]["trials"] or n * 4 != len(row["ctc"]):
            raise ValueError("Expected complete readings for every voice")
        errors = [(i, r) for i, r in enumerate(row["ctc"]) if r["edits"]]
        errors.sort(key=lambda pair: (-pair[1]["edits"], -pair[1]["characterEdits"], pair[0]))
        for i, r in errors[:limit]:
            result.append(
                f"| {cell(label)} | {PROFILES[i // n]} | {cell(r['reference'])} | "
                f"{cell(r['asr']) or '∅'} | {r['edits']} |"
            )
    if not result:
        return []
    return [
        "## Lines worth hearing",
        "",
        (
            f"Up to {limit} readings per model with the most word edits. Listen before changing pronunciation. "
            "The recognizer also makes mistakes and may choose different spellings."
        ),
        "",
        "| Voice | Speaker | Expected | Recognized | Edits |",
        "| --- | --- | --- | --- | ---: |",
        *result,
        "",
    ]


def custom_dialogue(rows, data):
    lookup = data.get("overrides")
    if not lookup:
        return []
    text = [
        "## Your game dialogue",
        "",
        (
            "These counts include only your prompts. The engine receives the game text, pace and pronunciation rules. "
            "Transcription errors compare the result with the expected spoken words."
        ),
        "",
    ]
    if "results" not in data:
        text += ["An update must keep or reduce each character’s word errors on your lines in both sets.", ""]
    text += [
        "| Voice | Readings | Word errors ↓ | Character errors ↓ | Bright | Warm | Clear | Deep |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    misses = []
    for label, row in rows:
        d = row["dialogue"]
        counts = " | ".join(str(x) for x in d["perVoice"])
        text.append(
            f"| {cell(label)} | {d['readings']} | {d['edits']} / {d['words']} | "
            f"{d['characterEdits']} / {d['letters']} | {counts} |"
        )
        for r in d["misses"]:
            prompt = lookup[r["reference"]]
            misses.append(
                f"| {cell(label)} | {PROFILES[r['speaker']]} | {cell(prompt['text'])} | "
                f"{cell(r['reference'])} | {cell(r['asr']) or '∅'} | {r['edits']} |"
            )
    text += [
        "",
        "The last four columns count word edits for each speaker. The recognizer can also make errors.",
        "",
    ]
    if misses:
        text += [
            "| Voice | Speaker | Game text | Expected | Recognized | Edits |",
            "| --- | --- | --- | --- | --- | ---: |",
            *misses,
            "",
        ]
    return text


def emphasis_table(rows):
    lines = []
    for label, model in rows:
        if "peaks" not in model:
            continue
        parts = model["peaks"]["perVoice"]
        if len(parts) != 4:
            raise ValueError("Expected four speakers")
        for i, name in enumerate(["Longest vowel", "Highest pitch", "Loudest vowel", "Largest pitch turn"]):

            def value(k, i=i, parts=parts):
                return sum(row[k][i] for row in parts) / len(parts)

            lines.append(
                f"| {cell(label)} | {name} | {value('agreement'):.3f} | {value('shifted'):.3f} | "
                f"{value('peak'):.1%} | {sum(row['chance'] for row in parts) / 4:.1%} |"
            )
    if not lines:
        return []
    return [
        "## Which words stand out",
        "",
        (
            "For each matched word the longest, highest and loudest vowel and the largest pitch change within "
            "a vowel are measured independently. Agreement reaches 1 when relative values match throughout "
            "the line. Shifting the reference by one word keeps its range and moves the emphasis. "
            "Peak match counts how often the same word has the highest value. Ties split credit. "
            "Chance assumes a uniform choice among matched words. Lines need at least three matches. "
            "Readers can emphasize different words naturally."
        ),
        "",
        "| Voice | Cue | Agreement ↑ | Shifted reference | Peak match | Chance |",
        "| --- | --- | ---: | ---: | ---: | ---: |",
        *lines,
        "",
    ]


def gesture_table(rows):
    """Small samples may give very concentrated or sparse counts. Show the denominators."""
    names = ["Weak interior", "Stressed interior", "Weak final", "Stressed final"]
    metrics = []
    for label, row in rows:
        if "gestures" not in row:
            continue
        summary = row["gestures"]
        for name, item in zip(names, summary["categories"], strict=True):
            if item["count"]:
                metrics.append(
                    f"| {cell(label)} | {name} | {item['count']} | {item['voices']} | {summary['rows']} | "
                    f"{item['topShare']:.1%} | {item['distinct']:.1f} | {item['effective']:.1f} |"
                )
    if not metrics:
        return []
    return [
        "## Repeated vowel gestures",
        "",
        (
            "Each speaker and stress group has its own bank of ParticleGAN gestures. Interior means any vowel "
            "before the last vowel of a phrase. Only primary stress in a content word counts as stressed. "
            "The last three columns average across speakers observed in that group. Effective rows is the number "
            "of equally frequent choices that would give the same entropy. Count and context affect all three. "
            "A repeated gesture can sound different in different words. This check has no weight in selection."
        ),
        "",
        "| Voice | Group | Vowels | Speakers | Available per speaker | Most common | Distinct | Effective rows |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |",
        *metrics,
        "",
    ]


def interval(data, factor=1):
    lo, hi = data["interval"]
    return f"{factor * data['delta']:+.3f} [{factor * lo:+.3f}, {factor * hi:+.3f}]"


def write(folder, reference):
    """Summarize only data promoted into the original result.json."""
    from evidence import analyze

    folder = Path(folder)
    data = json.loads((folder / "result.json").read_bytes())
    ref = Path(reference).read_bytes()
    if hashlib.sha256(ref).hexdigest() != data["reference"]:
        raise ValueError("This calibration differs from the run")
    rows = table(data)
    values = {name: extract(row) for name, row in rows}
    compare = "results" in data
    title = "Voice scores" if compare else "Voice climb"
    text = [f"# {title}", ""]
    if compare:
        text += [
            (
                f"The `{data['fold']}` set has {len(data['texts'][data['fold']])} prompts per voice. "
                f"Each voice uses `{data['delivery']}` delivery. Input names follow command-line order."
            ),
            "",
        ]
    else:
        text += [
            (
                f"The search evaluated {data['evaluations']} settings and prompt-set combinations "
                f"and accepted {len(data['accepted'])} updates. Both sets affected selection. "
                "Use separate prompts for an independent check."
            ),
            "",
        ]
    text += [
        "| Voice | Predicted quality ↑ | Acoustic gap ↓ | Word errors ↓ | Character errors ↓ | Identified ↑ | Render time ÷ audio time ↓ |",
        "| --- | ---: | ---: | ---: | ---: | ---: | ---: |",
    ]
    for name, item in values.items():
        text.append(
            f"| {cell(name)} | {item['utmos']:.3f} | {item['acoustic_gap']:.3f} | "
            f"{item['word_errors']} / {item['words']} ({item['wer']:.2%}) | "
            f"{item['character_errors']} / {item['letters']} ({item['cer']:.2%}) | "
            f"{item['identified']} / {item['readings']} | {item['realtime_factor']:.3f} |"
        )
    text += [
        "",
        (
            "UTMOS predicts perceived quality. Word and character errors are automatic transcription edits. "
            "The acoustic gap compares distributions on matched lines. Identification checks separation of the four "
            "generated voices. A render time ratio below 1 means the batch rendered faster than playback on this machine."
        ),
        "",
    ]
    text += custom_dialogue(rows, data)
    text += breakdown(values, data)
    text += speakers(rows)
    text += emphasis_table(rows)
    text += gesture_table(rows)
    if compare:
        text += misses(rows)
    if compare and len(rows) > 1:
        original = rows[0][0]
        changes = {key: analyze(data, json.loads(ref), original, key) for key, _ in rows[1:]}
        text += [
            f"## Paired differences from {cell(original)}",
            "",
            (
                "Each estimate includes an approximate 95% interval over prompts. Transcription changes use percentage points. "
                "Negative error changes mean fewer errors. The analysis keeps all four voices together when leaving a prompt out, "
                "and covers this cast only. Repeated model selection on these lines makes the intervals exploratory."
            ),
            "",
            "| Voice | Predicted quality ↑ | Word error rate ↓ | Character error rate ↓ |",
            "| --- | ---: | ---: | ---: |",
        ]
        for key, row in changes.items():
            text.append(
                f"| {cell(key)} | {interval(row['mos'])} | {interval(row['wer'], 100)} | {interval(row['cer'], 100)} |"
            )
        text.append("")
        with (folder / "paired.json").open("x") as out:
            json.dump(changes, out, indent=2, allow_nan=False)
    text += [
        "Listen to the same lines at matched levels before choosing a voice. These measurements cannot establish listener preference.",
        "",
    ]
    with (folder / "summary.csv").open("x", newline="", encoding="utf-8") as f:
        out = csv.DictWriter(f, fieldnames=["voice", *dict.fromkeys(k for v in values.values() for k in v)])
        out.writeheader()
        for key, item in values.items():
            out.writerow(dict(voice=key, **item))
    with (folder / "summary.md").open("x", encoding="utf-8") as f:
        f.write("\n".join(text))
    print("Summary", folder / "summary.md")


def contrasts_table(data):
    rows = [
        "# Can the recognizer hear the ending?",
        "",
        f"Using the {data['suite']} {data['part']} set with {data['delivery']} delivery.",
        (
            "Each pair contains a short and a long form. Both versions must beat the competing "
            "transcript on their own audio to count in the first column. The direction column "
            "counts any increase in support for the long form when its ending is present. "
            "These are forced choices by a recognizer. Human listeners may hear them differently."
        ),
        "",
        "| Voice | Group | Both right | Short right | Long right | Right direction | Median change in log odds |",
        "| --- | --- | ---: | ---: | ---: | ---: | ---: |",
    ]
    for name, r in data["results"].items():
        for group, s in [
            ("All", r["all"]),
            *r["byGroup"].items(),
            *zip(("Bright", "Warm", "Clear", "Deep"), r["byVoice"], strict=True),
        ]:
            values = [f"{s[key]}/{s['pairs']}" for key in ("both", "short", "long", "separated")]
            rows.append(
                "| " + " | ".join([cell(name), cell(group), *values, f"{s['medianChange']:+.2f}"]) + " |"
            )
    return "\n".join(rows) + "\n"
