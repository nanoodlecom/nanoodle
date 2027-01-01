"""Measure dialogue outside the search, including cross-version cast identity.

Read local renders from audition.mjs. Reference voices and test lines must
have different words as prompts. All character profiles are synthetic.
Identity is the margin against the next closest cast member.
"""

import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path

import numpy as np
from evidence import paired
from identity import PROFILES, embed, unit
from readings import HERE, Meters, digest
from score import edits, isolated_lines, read, words
from soundalikes import classes
from soundalikes import collect as count_sounds


def prompts():
    def take(key):
        return json.loads((HERE / (key + ".json")).read_text())

    items = {k: take(k) for k in ("development", "game-lines", "clarity", "watch")}
    canonical = {k: {tuple(words(t)) for t in rows} for k, rows in items.items()}
    if len(canonical["watch"]) != len(items["watch"]) or any(
        canonical["watch"] & canonical[k] for k in ("development", "clarity", "game-lines")
    ):
        raise ValueError("Keep the extra dialogue distinct from existing prompts")
    return items


def matches(centers, speech):
    n = len(PROFILES)
    if centers.shape != (n, speech.shape[-1]) or speech.ndim != 3 or speech.shape[0] != n:
        raise ValueError("Expected four voices and four enrollment centers")
    if not np.isfinite(centers).all() or not np.isfinite(speech).all():
        raise ValueError("Nonfinite speech embeddings")
    scores = speech @ centers.T
    own = np.eye(n, dtype=bool)[:, None, :]
    margin = np.where(own, scores, -np.inf).max(-1) - np.where(own, -np.inf, scores).max(-1)
    return {
        "hits": int((margin > 0).sum()),
        "trials": margin.size,
        "perVoice": (margin > 0).sum(1).tolist(),
        "p05": float(np.percentile(margin, 5)),
        "median": float(np.median(margin)),
        "smallest": float(margin.min()),
    }


def patterns(root):
    reads = []
    for speaker in PROFILES:
        manifest = json.loads((root / "natural" / ("watch-" + speaker) / "manifest.json").read_text())
        choices = Counter(k for line in manifest["items"] for k in line["rows"])
        reads.append({"phrases": choices.total(), "distinct": len(choices), "peak": max(choices.values())})
    return reads


def read_group(root, kind, delivery, expected, model):
    clips = []
    for name in PROFILES:
        manifest, signals = read(root / delivery / f"{kind}-{name}")
        if manifest["model"] != model or manifest["vary"] != "all":
            raise ValueError("Wrong model or generator control")
        s = manifest["settings"]
        if s["speaker"] != name or s["delivery"] != delivery or s["pace"] != 100:
            raise ValueError("Voice settings changed")
        if [t for t, _ in signals] != expected or not all(
            np.isfinite(y).all() and np.max(abs(y)) > 0.01 for _, y in signals
        ):
            raise ValueError("Incomplete or misaligned game readings")
        clips.extend(signals)
    return clips


def recognize(root, expected, model):
    rows = []
    device = None
    for name in PROFILES:
        result = json.loads((root / "natural" / ("watch-" + name) / "scores.json").read_text())
        scores = result["asr"]
        if result["model"] != model or result["settings"]["speaker"] != name or scores["group"] != 1:
            raise ValueError("Supply isolated Whisper scores of the same model")
        if device and device != scores["device"]:
            raise ValueError("Inconsistent Whisper devices")
        device = scores["device"]
        pred = scores["predictions"]
        if [item["reference"] for item in pred] != expected:
            raise ValueError("Whisper prompts differ")
        for item in pred:
            tokens = words(item["reference"])
            if edits(tokens, words(item["asr"])) != item["edits"] or len(tokens) != item["words"]:
                raise ValueError("Whisper scores differ")
        rows.extend(pred)
    return rows, device


def rates(versions):
    out = []
    for who in range(-1, len(PROFILES)):
        view = slice(None) if who < 0 else slice(who, who + 1)
        rows = []
        for report in versions:
            r = {k: np.array(v)[view] for k, v in report.items()}
            row = {
                "mos": float(r["mos"].mean()),
                "words": int(r["words"].sum()),
                "ctc": int(r["ctc"].sum()),
                "folded": int(r["folded"].sum()),
                "letters": int(r["letters"].sum()),
                "characterEdits": int(r["characters"].sum()),
            }
            if "nats" in r:
                row["natsPerLetter"] = float(r["nats"].sum() / row["letters"])
            if "whisper" in r:
                row["whisper"] = int(r["whisper"].sum())
            rows.append(row)
        out.append(rows)
    return out


def run(a):
    sets = prompts()
    monitor = Meters(a.meters, a.identity, a.meter_device)
    lookup = classes(a.lexicon)
    n = len(sets["watch"])
    versions = []
    records = []
    reference = None
    whisper_device = None
    for name in a.models:
        model = digest(a.bank / name / "voice.mjs")
        root = a.renders / name

        def group(kind, delivery="natural", *, root=root, model=model):
            sounds = read_group(root, kind, delivery, sets[kind], model)
            matrix = np.stack([embed(monitor.who, y) for _, y in sounds]).reshape(
                len(PROFILES), len(sets[kind]), -1
            )
            return sounds, matrix

        _, enrollment = group("development")
        own = unit(enrollment.mean(1))
        if reference is None:
            reference = own
        data = {"name": name, "model": model, "identities": {}, "utterances": {}, "patterns": patterns(root)}
        if a.style_diagnostics:
            from contrast_check import describe, trace

            data["direction"] = {}
        for delivery in ("natural", "upbeat", "gentle"):
            lines, transformed = group("watch", delivery)
            data["identities"][delivery] = {
                "within": matches(own, transformed),
                "original": matches(reference, transformed),
            }
            h = hashlib.sha256()
            for _, wave in lines:
                h.update(wave.astype("<f4").tobytes())
            data["utterances"][delivery] = h.hexdigest()
            if delivery == "natural":
                samples = lines
            if a.style_diagnostics:
                traces = np.stack([trace(wave) for _, wave in lines]).reshape(len(PROFILES), n, -1)
                if delivery == "natural":
                    baseline = traces
                else:
                    contrast = describe(baseline, traces)
                    contrast["recognition"] = isolated_lines(
                        monitor.ctc, monitor.vocab, lines, confidence=True
                    )
                    contrast["recognition"].pop("predictions")
                    data["direction"][delivery] = contrast
                print(name, delivery, len(lines), "direction readings", flush=True)
        commands, short = group("game-lines")
        if a.style_diagnostics:
            data["short"] = isolated_lines(monitor.ctc, monitor.vocab, commands, confidence=True)
            data["short"].pop("predictions")
        data["identities"]["commands"] = {
            "within": matches(own, short),
            "original": matches(reference, short),
        }
        scores = isolated_lines(monitor.ctc, monitor.vocab, samples, confidence=True)
        decoded = scores.pop("predictions")

        def array(values):
            return np.asarray(values).reshape(len(PROFILES), n).tolist()

        matrix = {
            "mos": array([monitor.mos.run(["mos"], {"wave": y[None]})[0].item() for _, y in samples]),
            "words": array([p["words"] for p in decoded]),
            "letters": array([p["letters"] for p in decoded]),
            "nats": array([p["ctcNats"] for p in decoded]),
            "ctc": array([p["edits"] for p in decoded]),
            "characters": array([p["characterEdits"] for p in decoded]),
            "folded": array([count_sounds([p], lookup)["folded"] for p in decoded]),
        }
        if a.whisper:
            hyp, device = recognize(root, sets["watch"], model)
            if whisper_device and device != whisper_device:
                raise ValueError("Compare the same Whisper settings for each version")
            whisper_device = device
            if array([p["words"] for p in hyp]) != matrix["words"]:
                raise ValueError("Whisper and CTC transcripts use different reference words")
            matrix["whisper"] = array([p["edits"] for p in hyp])
        versions.append(matrix)
        records.append(data)
        print(name, "checked", len(samples), "natural readings and", len(short), "short commands", flush=True)
    comparisons = []
    after = versions[-1]
    for before in versions[:-1]:
        if before["words"] != after["words"] or before["letters"] != after["letters"]:
            raise ValueError("References changed")
        comparison = {}
        for k in ("mos", "ctc", "characters", "nats", "whisper"):
            if k in after:
                denominator = (
                    np.ones_like(after["mos"])
                    if k == "mos"
                    else after["letters" if k in ("characters", "nats") else "words"]
                )
                comparison[k] = paired(before[k], after[k], denominator)
        comparisons.append(comparison)
    files = [
        a.meters / "utmos.onnx",
        a.meters / "wav2vec/model.onnx",
        a.meters / "wav2vec/vocab.json",
        a.identity,
        a.lexicon,
    ]
    report = {
        "meterDevice": a.meter_device,
        "prompts": n,
        "enrollment": len(sets["development"]),
        "commands": len(sets["game-lines"]),
        "models": records,
        "views": rates(versions),
        "pairs": comparisons,
        "whisperDevice": whisper_device,
        "meters": {p.name: digest(p) for p in files},
        "lines": {k: digest(HERE / (k + ".json")) for k in sets},
    }
    with a.out.open("x") as f:
        json.dump(report, f, indent=2, allow_nan=False)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("bank", "renders", "meters", "identity", "lexicon", "out"):
        parser.add_argument("--" + key, type=Path, required=True)
    parser.add_argument("--meter-device", choices=("cpu", "cuda"), default="cpu")
    parser.add_argument(
        "--style-diagnostics",
        action="store_true",
        help="Also compare the pitch, pace and intelligibility of directed readings",
    )
    parser.add_argument(
        "--whisper", action="store_true", help="Include existing score.py --asr scores made with --group 1"
    )
    parser.add_argument("models", nargs="+", help="Model folders, original first and candidate last")
    run(parser.parse_args())
