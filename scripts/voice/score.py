"""Measure recognition errors and an optional predicted quality score on local audition files.

The models are supplied by path. None of them runs in the game, provides voice
samples, supplies targets to the generators, or needs access to the network.
"""

import argparse
import hashlib
import json
import re
import wave
from pathlib import Path

import numpy as np


def read(folder):
    info = json.loads((folder / "manifest.json").read_text())
    signals = []
    for i, item in enumerate(info["items"], 1):
        with wave.open(str(folder / f"{i:03d}.wav")) as f:
            if (f.getnchannels(), f.getsampwidth(), f.getframerate()) != (1, 2, 16000):
                raise ValueError(f"Expected 16 kHz mono PCM, clip {i}")
            y = np.frombuffer(f.readframes(f.getnframes()), dtype="<i2")
        if y.size != item["samples"]:
            raise ValueError(f"Incorrect length for clip {i}")
        signals.append((item["text"], y.astype("f") / 32768))
    return info, signals


def words(text):
    # Give numerals in the evaluation sets and their spelled forms equal credit.
    values = [
        "zero",
        "one",
        "two",
        "three",
        "four",
        "five",
        "six",
        "seven",
        "eight",
        "nine",
        "ten",
        "eleven",
        "twelve",
    ]
    counts = {str(i): word for i, word in enumerate(values)}
    counts.update({"25": "twenty five", "30": "thirty", "42": "forty two"})
    text = re.sub(r"\b\d+\b", lambda m: counts.get(m[0], m[0]), text.lower())
    return re.findall(r"[a-z]+|\d+", text.replace("’", "").replace("'", ""))


def edits(a, b):
    prev = list(range(len(a) + 1))
    for j, y in enumerate(b):
        row = [j + 1]
        for i, x in enumerate(a):
            row.append(min(row[-1] + 1, prev[i + 1] + 1, prev[i] + (x != y)))
        prev = row
    return prev[-1]


def recognize(model, signals, group):
    parts = []
    for j in range(0, len(signals), group):
        items = signals[j : j + group]
        x = np.concatenate([np.pad(y, (1120, 5600)) for _, y in items])
        ref = " ".join(text for text, _ in items)
        segments, _ = model.transcribe(
            x,
            language="en",
            temperature=0,
            beam_size=4,
            condition_on_previous_text=False,
            without_timestamps=True,
        )
        spoken = " ".join(s.text.strip() for s in segments)
        target = words(ref)
        parts.append(
            {
                "start": j + 1,
                "reference": ref,
                "asr": spoken,
                "edits": edits(target, words(spoken)),
                "words": len(target),
            }
        )
    n = sum(p["words"] for p in parts)
    mistakes = sum(p["edits"] for p in parts)
    return {
        "edits": mistakes,
        "words": n,
        "wer": round(mistakes / n, 4),
        "group": group,
        "predictions": parts,
    }


def onnx(path):
    import onnxruntime as ort

    config = ort.SessionOptions()
    config.intra_op_num_threads = 2
    config.inter_op_num_threads = 1
    with path.open("rb") as f:
        digest = hashlib.file_digest(f, "sha256").hexdigest()
    return ort.InferenceSession(str(path), config, providers=["CPUExecutionProvider"]), digest


def isolated_lines(model, vocabulary, signals):
    """Greedy English Wav2Vec2 CTC decoding. No other clips or language model."""
    vocab = {i: symbol for symbol, i in vocabulary.items()}
    if vocab.get(0) != "<pad>" or "|" not in vocabulary:
        raise ValueError("Expected the English Wav2Vec2 alphabet with blank ID 0")
    (input_name,) = [x.name for x in model.get_inputs()]
    parts = []
    for text, signal in signals:
        x = (signal - signal.mean()) / np.sqrt(signal.var() + 1e-7)
        logits = model.run(None, {input_name: x[None].astype("f")})[0][0]
        ids = logits.argmax(-1)
        # Collapse adjacent duplicates first, then drop blanks. E _ E is "ee".
        labels = ids[np.r_[True, ids[1:] != ids[:-1]]]
        heard = "".join(vocab[k] for k in labels if k).replace("|", " ").strip().lower()
        given, decoded = words(text), words(heard)
        clean = "".join(given)
        parts.append(
            {
                "reference": text,
                "asr": heard,
                "edits": edits(given, decoded),
                "words": len(given),
                "characterEdits": edits(clean, "".join(decoded)),
                "letters": len(clean),
            }
        )
    totals = {key: sum(row[key] for row in parts) for key in ("edits", "words", "characterEdits", "letters")}
    return {**totals, "predictions": parts}


def score(args):
    recognizer = rater = ctc = None
    if args.asr:
        from faster_whisper import WhisperModel

        recognizer = WhisperModel(
            str(args.asr),
            device=args.device,
            compute_type="float16" if args.device == "cuda" else "int8",
            cpu_threads=2,
            local_files_only=True,
        )
    if args.ctc:
        ctc, ctc_digest = onnx(args.ctc / "model.onnx")
        vocabulary = json.loads((args.ctc / "vocab.json").read_bytes())
    if args.utmos:
        rater, digest = onnx(args.utmos)

    for folder in args.folders:
        meta, signals = read(folder)
        report = {"model": meta["model"], "settings": meta["settings"], "lines": len(signals)}
        print(folder, len(signals), "lines", flush=True)
        if recognizer:
            asr = recognize(recognizer, signals, args.group)
            report["asr"] = dict(asr, device=args.device)
            print("  Word edits", asr["edits"], "/", asr["words"], flush=True)
        if ctc:
            lines = isolated_lines(ctc, vocabulary, signals)
            report["ctc"] = dict(lines, sha256=ctc_digest)
            print("  Single-line word edits", lines["edits"], "/", lines["words"], flush=True)
        if rater:
            scores = [
                round(float(rater.run(["mos"], {"wave": y[None]})[0].reshape(-1)[0]), 4) for _, y in signals
            ]
            mean = round(float(np.mean(scores)), 4)
            report["utmos"] = {"sha256": digest, "mean": mean, "scores": scores}
            print("  Predicted quality", mean, flush=True)
        (folder / "scores.json").write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("folders", nargs="+", type=Path)
    parser.add_argument("--asr", type=Path, help="Local faster-whisper model directory")
    parser.add_argument(
        "--ctc", type=Path, help="Local Wav2Vec2 base 960h model.onnx and vocab.json directory"
    )
    parser.add_argument("--utmos", type=Path, help="Local UTMOS22 ONNX file with wave input and mos output")
    parser.add_argument("--group", type=int, default=4, choices=range(1, 5))
    parser.add_argument("--device", choices=("cpu", "cuda"), default="cpu", help="ASR device")
    args = parser.parse_args()
    if not (args.asr or args.utmos or args.ctc):
        parser.error("Supply at least one of --asr, --ctc and --utmos")
    score(args)
