"""Check how well reference voices identify synthesised speech on different lines.

Uses a local WeSpeaker ONNX evaluator and kaldi-native-fbank. No recordings,
speaker embeddings or evaluator weights enter training or the game.
"""

import argparse
import json
from pathlib import Path

import kaldi_native_fbank as knf
import numpy as np
from score import onnx, read

PROFILES = ("bright", "warm", "clear", "deep")


def unit(x):
    return x / np.linalg.norm(x, axis=-1, keepdims=True).clip(1e-8)


def embed(model, waveform):
    options = knf.FbankOptions()
    options.frame_opts.samp_freq = 16000
    options.frame_opts.frame_length_ms = 25
    options.frame_opts.frame_shift_ms = 10
    options.frame_opts.window_type = "hamming"
    options.frame_opts.snip_edges = True
    options.frame_opts.dither = 0
    options.mel_opts.num_bins = 80
    bank = knf.OnlineFbank(options)
    bank.accept_waveform(16000, (waveform * 32768).tolist())
    bank.input_finished()
    features = np.stack([bank.get_frame(i) for i in range(bank.num_frames_ready)])
    features -= features.mean(0)
    (embedding,) = model.run(None, {"input_features": features[None]})
    if not np.isfinite(embedding).all() or embedding.shape != (1, 256):
        raise ValueError("Unexpected embedding")
    return unit(embedding[0])


def evaluate(args):
    model, digest = onnx(args.onnx)
    if digest != "fe9ad5d8200b998ab627916b27e792f03f72b514867f8f60c79fff98fda6e395":
        raise ValueError("Use the pinned WeSpeaker ResNet34 ONNX model")
    report = {"evaluator": digest, "profiles": list(PROFILES)}
    prompts = {}

    def batch(prefix):
        groups = []
        for name in PROFILES:
            meta, signals = read(Path(str(prefix) + "-" + name))
            if meta["settings"]["speaker"] != name:
                raise ValueError("The manifest does not match the folder's speaker")
            vary = meta.get("vary", "all")
            if vary != report.setdefault("vary", vary):
                raise ValueError(
                    "Use the same voice control in every reference and test render"
                )
            if meta["model"] != report.setdefault("model", meta["model"]):
                raise ValueError("Reference and test must use the same model")
            texts = [text for text, _ in signals]
            if texts != prompts.setdefault(prefix, texts):
                raise ValueError("Use the same prompts for all speakers")
            print(name, len(texts), "lines", flush=True)
            groups.append(np.stack([embed(model, x) for _, x in signals]))
        return np.stack(groups)

    enrolled = batch(args.enroll)
    centers = unit(enrolled.mean(axis=1))
    tests = batch(args.test)
    if set(prompts[args.enroll]) & set(prompts[args.test]):
        raise ValueError("Keep reference and evaluation texts separate")
    results = {}
    for index, name in enumerate(PROFILES):
        scores = tests[index] @ centers.T
        predictions = scores.argmax(1)
        others = np.delete(scores, index, axis=1).max(axis=1)
        matched = scores[:, index]
        results[name] = {
            "identified": int((predictions == index).sum()),
            "lines": len(predictions),
            "confusion": np.bincount(predictions, minlength=len(PROFILES)).tolist(),
            "meanCorrect": round(float(matched.mean()), 5),
            "meanBestOther": round(float(others.mean()), 5),
            "medianMargin": round(float(np.median(matched - others)), 5),
        }
    report["referenceLines"] = enrolled.shape[1]
    report["referenceCosines"] = np.round((centers @ centers.T).astype("d"), 4).tolist()
    report["results"] = results
    text = json.dumps(report, indent=2) + "\n"
    if args.out:
        args.out.write_text(text)
    print(text)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--onnx", type=Path, required=True)
    parser.add_argument("--enroll", type=Path, required=True)
    parser.add_argument("--test", type=Path, required=True)
    parser.add_argument("--out", type=Path)
    evaluate(parser.parse_args())
