"""Compare matched game utterances, timing and recognition across deliveries.

Each folder contains watch-bright, watch-warm, watch-clear and watch-deep
from audition.mjs. Score them with score.py --group 1 before comparing.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
import pyworld

from identity import PROFILES, embed, unit
from score import onnx, read


def digest(file):
    return hashlib.sha256(file.read_bytes()).hexdigest()


def measurements(signal):
    x = signal.astype("d")
    if not np.isfinite(x).all() or np.abs(x).max() >= 1:
        raise ValueError("Non-finite or clipped audio")
    f, times = pyworld.dio(x, 16000, f0_floor=63.0, f0_ceil=405.0, frame_period=5.0)
    pitch = pyworld.stonemask(x, f, times, 16000)
    pitch = pitch[(pitch > 63) & (pitch < 405)]
    if len(pitch) < 4:
        raise ValueError("Not enough voiced frames")
    note = 12 * np.log2(pitch / 110)
    return [len(x) / 16000, note.mean(), note.std()]


def enroll(model, root, test):
    bank = []
    for speaker in PROFILES:
        meta, batch = read(root / ("watch-" + speaker))
        if meta["settings"]["speaker"] != speaker or set(test) & {text for text, _ in batch}:
            raise ValueError("Keep reference recordings separate for each speaker")
        bank.append(np.mean([embed(model, x) for _, x in batch], 0))
    return unit(np.stack(bank))


def measure(root, name, model, centers, lines, reference=None):
    signals, rows, results = [], [], []
    fingerprints = set()
    for i, speaker in enumerate(PROFILES):
        folder = root / ("watch-" + speaker)
        meta, batch = read(folder)
        if [t for t, _ in batch] != lines or meta["hz"] != 16000:
            raise ValueError("Unmatched test lines")
        settings = meta["settings"]
        if (
            settings["speaker"] != speaker
            or settings["delivery"] != name
            or settings["pace"] != 100
            or meta["take"] != 1
        ):
            raise ValueError("Unexpected voice options")
        score_file = folder / "scores.json"
        scored_as = meta["model"]
        # Evaluators only consume PCM and prompts. A byte-identical repeat
        # can use the original readings' scores after checking every sample.
        if reference is not None and not score_file.exists():
            refdir = reference / ("watch-" + speaker)
            old, other = read(refdir)
            if old["settings"] != settings or any(
                a != b or not np.array_equal(x, y) for (a, x), (b, y) in zip(batch, other, strict=True)
            ):
                raise ValueError("Score the new audio before comparing deliveries")
            scored_as = old["model"]
            score_file = refdir / "scores.json"
        scores = json.loads(score_file.read_bytes())
        if scores["model"] != scored_as or scores["settings"] != settings or scores["lines"] != len(batch):
            raise ValueError("Rescore these rendered waveforms")
        if scores["asr"]["group"] != 1 or scores["asr"]["words"] != scores["ctc"]["words"]:
            raise ValueError("Use the same transcription settings for both recognizers")
        fingerprints.add(
            (meta["model"], scores["utmos"]["sha256"], scores["ctc"]["sha256"], meta.get("spelling"))
        )
        samples = [x for _, x in batch]
        signals.append([hashlib.sha256(x.tobytes()).hexdigest() for x in samples])
        rows.append([x["rows"] for x in meta["items"]])
        labels = (np.stack([embed(model, x) for x in samples]) @ centers.T).argmax(1)
        results.append(
            np.column_stack(
                [
                    np.array([measurements(x) for x in samples]),
                    labels == i,
                    [x["edits"] for x in scores["asr"]["predictions"]],
                    [x["edits"] for x in scores["ctc"]["predictions"]],
                    scores["utmos"]["scores"],
                    [x["words"] for x in scores["ctc"]["predictions"]],
                ]
            )
        )
    if len(fingerprints) != 1:
        raise ValueError("Models differ across speakers")
    return next(iter(fingerprints)), np.array(signals), rows, np.stack(results)


def summarize(values, neutral):
    duration = 100 * (values[:, :, 0] / neutral[:, :, 0] - 1)
    height = values[:, :, 1] - neutral[:, :, 1]
    variation = 100 * (values[:, :, 2] / neutral[:, :, 2] - 1)
    return {
        "clips": int(duration.size),
        "matched": int(values[:, :, 3].sum()),
        "words": int(values[:, :, 7].sum()),
        "whisper": int(values[:, :, 4].sum()),
        "ctc": int(values[:, :, 5].sum()),
        "utmos": round(float(values[:, :, 6].mean()), 5),
        "seconds": round(float(values[:, :, 0].mean()), 5),
        "durationPercent": round(float(duration.mean()), 3),
        "semitones": round(float(height.mean()), 3),
        "pitchVariationPercent": round(float(variation.mean()), 3),
    }


def compare(args):
    lines = json.loads(args.lines.read_bytes())
    player, checksum = onnx(args.speaker_model)
    centers = enroll(player, args.enroll, lines)
    ref, reference, base_rows, baseline = measure(args.natural, "natural", player, centers, lines)
    new, actual, rows, natural = measure(args.current, "natural", player, centers, lines, args.natural)
    report = {
        "lines": digest(args.lines),
        "reference": ref[0],
        "voice": new[0],
        "phones": new[3],
        "speakerModel": checksum,
        "utmosModel": new[1],
        "ctcModel": new[2],
        "identicalNatural": int((reference == actual).sum()),
        "referenceNatural": summarize(baseline, baseline),
        "natural": summarize(natural, natural),
    }
    if (
        not new[3]
        or ref[1:3] != new[1:3]
        or (report["identicalNatural"] == natural.shape[0] * natural.shape[1] and rows != base_rows)
    ):
        raise ValueError("Unmatched reference or evaluations")
    trials = []
    for target in ("upbeat", "gentle"):
        old, _, _, first = measure(getattr(args, "previous_" + target), target, player, centers, lines)
        seen, _, selected, second = measure(getattr(args, target), target, player, centers, lines)
        if old != ref or seen != new or rows != selected:
            raise ValueError("Changing delivery must leave the particle fixed")
        report[target] = {"previous": summarize(first, baseline), "current": summarize(second, natural)}
        trials.append((first, second))
    # Cluster by line. Each cluster holds all four speakers and both cues.
    delta = np.stack([after - before for before, after in trials])
    n = len(lines)
    paired = {}
    for i, name in ((4, "whisperEdits"), (5, "ctcEdits"), (6, "utmos")):
        by_line = delta[:, :, :, i].mean((0, 1))
        paired[name] = {
            "meanChangePerReading": round(float(by_line.mean()), 6),
            "standardError": round(float(by_line.std(ddof=1) / np.sqrt(n)), 6),
        }
    report["pairs"] = paired
    report["fasterUpbeat"] = int((trials[0][1][:, :, 0] < trials[1][1][:, :, 0]).sum())
    report["fasterUpbeatPreviously"] = int((trials[0][0][:, :, 0] < trials[1][0][:, :, 0]).sum())
    return report


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for key in (
        "speaker-model",
        "lines",
        "enroll",
        "natural",
        "previous-upbeat",
        "previous-gentle",
        "current",
        "upbeat",
        "gentle",
        "out",
    ):
        p.add_argument("--" + key, required=True, type=Path)
    args = p.parse_args()
    result = compare(args)
    args.out.write_text(json.dumps(result, indent=2, allow_nan=False) + "\n")
    print(result["pairs"])


if __name__ == "__main__":
    main()
