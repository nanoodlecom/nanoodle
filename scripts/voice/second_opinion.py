"""Offline UTMOSv2 sensitivity check on complete, fixed game exports.

Fixed speech windows remove crop randomness from a paired comparison.
No window choice or score feeds back into training, selection or synthesis.
See METRICS.md for details and differences from the upstream evaluation.
"""

import argparse
import hashlib
import json
import time
from pathlib import Path

import numpy as np
from meters import FOLDS, verify
from scipy import fft, sparse
from score import read

SPEAKERS = ("bright", "warm", "clear", "deep")
LENGTH = 22400
N = 4096
STEP = 32
SIZES = (4096, 2048, 1024, 512)
DOMAIN = np.eye(10, dtype="f")[[1]]


def mel():
    # The Slaney scale has linear spacing below 1 kHz and logarithmic
    # spacing thereafter. Normalize each triangle to a constant area.
    f = np.arange(N // 2 + 1) * 16000 / N
    log_step = np.log(6.4) / 27.0
    ticks = np.linspace(0, 15 + np.log(8.0) / log_step, 514)
    p = np.where(ticks <= 15, ticks * 1000 / 15, 1000 * np.exp((ticks - 15) * log_step))
    left, middle, right = (p[i : i + 512, None] for i in range(3))
    v = np.maximum(0.0, np.minimum((f - left) / (middle - left), (right - f) / (right - middle)))
    return sparse.csr_matrix((v * 2 / (right - left)).astype("f"))


def antialias(src, dest):
    s = src / dest
    at = (np.arange(dest) + 0.5) * s - 0.5
    weights = (1.0 - abs(at[:, None] - np.arange(src)) / max(1.0, s)).clip(0, 1)
    return sparse.csr_matrix((weights / weights.sum(1, keepdims=True)).astype("f"))


BANDS = mel()
RESIZE = antialias(LENGTH // STEP + 1, 512)
WINDOWS = [np.hanning(size + 1)[:-1].astype("f") for size in SIZES]


def slice_at(x, n, fraction):
    if len(x) <= n:
        x = np.tile(x, 1 + n // len(x))
    first = round((len(x) - n) * fraction)
    return x[first : first + n]


def image(y, window):
    # Centered 4096-point STFT. Zero-pad each window symmetrically up
    # to 4096 in frequency analysis. A time shift leaves power invariant.
    span = len(window)
    chunks = np.lib.stride_tricks.sliding_window_view(np.pad(y, span // 2), span)[::STEP]
    power = abs(fft.rfft(chunks * window, n=N, axis=1)) ** 2
    level = 10 * np.log10(np.maximum(BANDS @ power.T, 1e-10))
    db = (level - level.max()).clip(-80, 0)
    return (RESIZE @ (1.0 + db.T / 80)).T


def features(samples):
    x = np.asarray(samples, dtype="f")
    if x.ndim != 1 or len(x) == 0 or not np.isfinite(x).all() or x.std() < 1e-7:
        raise ValueError("Expected 16 kHz mono speech")
    wave = slice_at(x, 48000, 0.5)
    wave = (wave - wave.mean()) / np.sqrt(wave.var() + 1e-7)
    spectra = np.stack(
        [image(slice_at(x, LENGTH, position), w) for position in (0.20, 0.80) for w in WINDOWS]
    )
    return {
        "wave": wave[None].astype("f"),
        "specs": np.ascontiguousarray(spectra[None], dtype="f"),
        "domain": DOMAIN,
    }


def session(path, device):
    import onnxruntime as ort

    config = ort.SessionOptions()
    config.intra_op_num_threads = 1
    config.inter_op_num_threads = 1
    config.log_severity_level = 3
    providers = ["CPUExecutionProvider"]
    if device == "cuda":
        options = {
            "use_tf32": 0,
            "arena_extend_strategy": "kSameAsRequested",
            "gpu_mem_limit": 2_700_000_000,
            "cudnn_conv_algo_search": "HEURISTIC",
        }
        providers.insert(0, ("CUDAExecutionProvider", options))
    model = ort.InferenceSession(str(path), config, providers=providers)
    if device == "cuda" and model.get_providers()[0] != "CUDAExecutionProvider":
        raise RuntimeError("GPU evaluator did not load")
    return model


def compare(a):
    import onnxruntime as ort

    if a.limit < 0 or a.limit and a.collection != "development" or len(set(a.models)) != len(a.models):
        raise ValueError("Use distinct models. Only development can be shortened.")
    start = time.monotonic()
    data = {}
    texts = None
    result = {
        "window": "fixed-20-50-80",
        "mix": False,
        "device": a.device,
        "onnxruntime": ort.__version__,
        "collection": a.collection,
        "fold": a.fold,
        "weights": FOLDS[a.fold],
        "models": {},
    }
    path = a.meters / f"utmosv2_fold{a.fold}.onnx"
    verify(path, FOLDS[a.fold])
    model = session(path, a.device)
    print("Meter loaded", a.device, a.fold, round(time.monotonic() - start, 2), flush=True)
    for name in a.models:
        ratings = []
        fingerprint = hashlib.sha256()
        voice = None
        for speaker in SPEAKERS:
            info, clips = read(a.renders / name / "natural" / (a.collection + "-" + speaker))
            clips = clips[: a.limit or None]
            prompts = [t for t, _ in clips]
            if texts is None:
                texts = prompts
            if not prompts or prompts != texts or info["settings"]["speaker"] != speaker:
                raise ValueError("Inconsistent test lines or speakers")
            if voice is not None and info["model"] != voice:
                raise ValueError("Mixed voice exports")
            voice = info["model"]
            values = []
            for _, x in clips:
                fingerprint.update(x.astype("<f4").tobytes())
                mos = float(model.run(None, features(x))[0].item())
                if not np.isfinite(mos):
                    raise ValueError("Invalid quality estimate")
                values.append(mos)
            ratings.append(values)
            print(
                name,
                speaker,
                len(values),
                round(np.mean(values), 4),
                round(time.monotonic() - start, 1),
                flush=True,
            )
        data[name] = np.asarray(ratings)
        result["models"][name] = {
            "voice": voice,
            "signals": fingerprint.hexdigest(),
            "values": ratings,
            "mean": float(data[name].mean()),
        }
    result["prompts"] = texts
    with a.out.open("x") as file:
        json.dump(result, file, indent=2, allow_nan=False)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("renders", "meters", "out"):
        p.add_argument("--" + key, type=Path, required=True)
    p.add_argument("--device", choices=("cpu", "cuda"), default="cpu")
    p.add_argument("--models", nargs="+", required=True)
    p.add_argument("--collection", choices=("development", "watch", "game-lines"), default="watch")
    p.add_argument("--limit", type=int, default=0)
    p.add_argument("--fold", type=int, choices=range(len(FOLDS)), default=0)
    compare(p.parse_args())
