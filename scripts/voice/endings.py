"""Can the recognizer distinguish a final consonant in running game speech?

Compare two otherwise identical prompts. Evaluate *both* alternatives on
*both* waveforms. An evaluator that always favors the common spelling
cannot pass a pair. Track the difference of log odds as well as both
decisions. These are constrained English ASR comparisons, independent of
greedy whole-line transcriptions. They do not measure listener judgments.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from readings import digest, load, runtime, samples
from score import transcript_loss, words


def contrasts(part, suite="endings"):
    if suite not in {"endings", "stops"}:
        raise ValueError("Unknown contrast suite")
    path = Path(__file__).with_name(suite + ".json")
    source = json.loads(path.read_bytes())
    used = set()
    result = []
    for group, items in source.items():
        for kind, frame, plain, longer in items:
            if frame.count("*") != 1 or plain == longer:
                raise ValueError("Expected a minimal pair")
            pair = tuple(frame.replace("*", x) for x in (plain, longer))
            for text in pair:
                key = tuple(words(text))
                if not key or key in used:
                    raise ValueError("Repeated prompt")
                used.add(key)
            if group == part:
                result.append((kind, pair))
    if not result:
        raise ValueError("Unknown set")
    return result, digest(path)


def odds(model, vocabulary, clip, pair):
    """Nats favoring the longer reading over the shorter reading."""
    x = (clip - clip.mean()) / np.sqrt(clip.var() + 1.0e-7)
    logits = model.run(None, {model.get_inputs()[0].name: x[None].astype("f")})[0][0]

    def loss(text):
        labels = [vocabulary[k] for k in "|".join(words(text)).upper()]
        return transcript_loss(logits, labels, vocabulary["|"], vocabulary.get("'"))

    v = loss(pair[0]) - loss(pair[1])
    if not np.isfinite(v):
        raise ValueError("Too few frames for a paired reading")
    return v


def totals(values):
    x = np.asarray(values, dtype="d")
    if x.ndim != 2 or x.shape[0] < 1 or x.shape[1] != 2 or not np.isfinite(x).all():
        raise ValueError("Paired scores must be finite")
    shift = x[:, 1] - x[:, 0]
    ok = x * np.array([-1.0, 1.0]) > 0.0
    # Equal waveforms have zero separation, even with strongly biased logits.
    return {
        "pairs": len(x),
        "both": int(ok.all(1).sum()),
        "short": int(ok[:, 0].sum()),
        "long": int(ok[:, 1].sum()),
        "separated": int((shift > 0).sum()),
        "medianChange": float(np.median(shift)),
        "pairLoss": float(np.logaddexp(0.0, -shift).mean()),
    }


def measure(path, player, tests, model, vocab, settings=None, delivery="natural", cache=None):
    texts = [text for _, pair in tests for text in pair]
    clips, timing = samples(path, settings or {}, texts, delivery, player=player)
    if cache is None:
        cache = {}

    def reading(clip, pair):
        key = (pair, hashlib.sha256(clip.tobytes()).digest())
        if key not in cache:
            cache[key] = odds(model, vocab, clip, pair)
        return cache[key]

    info = []
    index = iter(clips)
    for speaker in range(4):
        for kind, pair in tests:
            values = [reading(next(index), pair) for _ in pair]
            info.append({"speaker": speaker, "group": kind, "texts": pair, "odds": values})

    def stats(records):
        return totals([r["odds"] for r in records])

    return {
        "all": stats(info),
        "render": timing,
        "weights": digest(path),
        "player": runtime(player),
        "settings": settings or {},
        "byVoice": [stats([r for r in info if r["speaker"] == s]) for s in range(4)],
        "byGroup": {
            k: stats([r for r in info if r["group"] == k]) for k in sorted({r["group"] for r in info})
        },
        "details": info,
    }


def evaluate(a):
    players = {name: Path(p) for name, p in a.player}
    cases = json.loads(a.cases.read_text()) if a.cases else [{"name": k, "model": k} for k in a.models]
    if not cases or set(players) - {c["model"] for c in cases}:
        raise ValueError("Unknown player")
    if a.part == "check" and a.cases:
        raise ValueError("Only frozen voices on the check set")
    tests, prompts = contrasts(a.part, a.suite)
    folder = a.meters / "wav2vec"
    asr = load(folder / "model.onnx", a.meter_device)
    vocab = json.loads((folder / "vocab.json").read_bytes())
    result = {
        "suite": a.suite,
        "part": a.part,
        "delivery": a.delivery,
        "recognizer": digest(folder / "model.onnx"),
        "vocabulary": digest(folder / "vocab.json"),
        "device": a.meter_device,
        "prompts": prompts,
        "results": {},
    }
    cache = {}
    for case in cases:
        label, key = case["name"], case["model"]
        if label in result["results"]:
            raise ValueError("Repeated voice")
        stats = measure(
            a.bank / key / "voice.mjs",
            players.get(key),
            tests,
            asr,
            vocab,
            case.get("settings"),
            a.delivery,
            cache,
        )
        result["results"][label] = stats
        s = stats["all"]
        print(
            label,
            "both",
            s["both"],
            "/",
            s["pairs"],
            "correct direction",
            s["separated"],
            "loss",
            round(s["pairLoss"], 4),
            {k: d["both"] for k, d in stats["byGroup"].items()},
            flush=True,
        )
    with a.out.open("x") as f:
        json.dump(result, f, indent=2, allow_nan=False)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--bank", type=Path, required=True)
    p.add_argument("--meters", type=Path, required=True)
    p.add_argument("--suite", choices=("endings", "stops"), default="endings")
    p.add_argument("--part", choices=("dev", "check"), default="dev")
    p.add_argument("--meter-device", choices=("cpu", "cuda"), default="cpu")
    p.add_argument("--delivery", choices=("natural", "upbeat", "gentle"), default="natural")
    group = p.add_mutually_exclusive_group(required=True)
    group.add_argument("--models", nargs="+")
    group.add_argument("--cases", type=Path)
    p.add_argument("--player", nargs=2, action="append", default=[])
    p.add_argument("--out", type=Path, required=True)
    evaluate(p.parse_args())
