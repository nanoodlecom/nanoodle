"""Align real recordings, predicted acoustic features and the game's PG sources.

The input to the acoustic filter is the labeled phone score, as in train.py.
For rendering supervision only, we retain the recorded phone lengths and pitch.
This avoids training the renderer to compensate for timing errors. No recordings
or reference features are needed at inference.
"""

import argparse
import hashlib
import json
import struct
import subprocess
from collections import defaultdict
from pathlib import Path

import numpy as np
import torch
from corpus import read_samples, split
from extract import HP
from phrases import CHARACTERS, MEAS, PHONES, STEPS, learn_one, read_lexicon
from scipy.ndimage import gaussian_filter1d
from scipy.signal import sosfilt
from train import Articulate

RATE = 16000
HOP = 80
WIDTH = MEAS + HOP * 3


def sha(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def clips(args):
    lex = read_lexicon(args.lexicon)
    for i, name in enumerate(CHARACTERS):
        counts = defaultdict(int)
        for p in sorted((args.data / name).glob("*.npz")):
            with np.load(p, allow_pickle=False) as d:
                key = split(str(d["prompt"]))
                if key not in ("train", "dev") or args.limit and counts[key] >= args.limit:
                    continue
                score = learn_one(d, i, lex, with_times=True)
                if score is None:
                    continue
                x, times = score
                raw = d["features"][:, 0]
            file = args.recordings / ("cmu_us_" + name + "_arctic") / "wav" / (p.stem + ".wav")
            wave = sosfilt(HP, read_samples(file).astype("d"))
            wave *= 0.1 / max(1.0e-6, np.sqrt(np.mean(wave**2)))
            length = min(len(wave) // HOP, len(raw))
            if length < 100:
                continue
            voice = np.flatnonzero(raw > 65)
            pitch = np.interp(np.arange(length), voice, raw[voice])
            hz = gaussian_filter1d(pitch, 2.4).clip(70, 360).astype("f")
            counts[key] += 1
            yield key, i, x, times.ravel(), hz, wave[: length * HOP].astype("f")
            if args.limit and min(counts["train"], counts["dev"]) >= args.limit:
                break


@torch.no_grad()
def encode(batch, model, center, scale, files, paths, args):
    # Use the same masked padding and normalizations as the acoustic trainer.
    inputs = np.zeros(
        (len(batch), max(len(row[2]) for row in batch), len(PHONES) + len(CHARACTERS) + 16), "f"
    )
    for i, row in enumerate(batch):
        inputs[i, : len(row[2])] = row[2]
        if args.timbre is not None:
            inputs[i, : len(row[2]), len(PHONES) : len(PHONES) + len(CHARACTERS)] = args.timbre[row[1]]
    prediction = model(torch.from_numpy(inputs)) * scale + center
    binary = b"".join(
        struct.pack("<II", speaker, len(hz)) + hz.tobytes() for _, speaker, _, _, hz, _ in batch
    )
    sources = subprocess.run(
        ["node", str(Path(__file__).with_name("excite.mjs")), str(args.voice)],
        input=binary,
        stdout=subprocess.PIPE,
        check=True,
    ).stdout
    values = np.frombuffer(sources, dtype="<f4")
    n = len(CHARACTERS) * 2 * 257
    colour = values[:n].reshape(len(CHARACTERS), 2, 257)
    for item, (key, speaker, x, times, hz, wave) in zip(prediction, batch):
        length = len(hz)
        frames = item[: len(x), 1:].numpy().reshape(-1, MEAS)
        # Keep silence quiet. At inference the planner also mutes pauses.
        silence = np.repeat(x[:, 0] > 0, STEPS)
        frames[silence, 1] = np.minimum(frames[silence, 1], -6.0)
        frames[silence, 2] = 0.0
        frames[silence, 3:10] = 1.0
        grid = np.arange(length)
        left = (np.searchsorted(times, grid) - 1).clip(0, len(times) - 2)
        weight = ((grid - times[left]) / (times[left + 1] - times[left])).clip(0, 1)[:, None]
        pred = frames[left] + weight * (frames[left + 1] - frames[left])
        pred[:, 0] = hz
        end = n + 2 * length * HOP
        excitation = values[n:end].reshape(2, length, HOP)
        n = end
        packed = np.concatenate([pred, *excitation, wave.reshape(length, HOP)], axis=1).astype("<f2")
        assert np.isfinite(packed).all() and packed.shape == (length, WIDTH)
        paths[key].append([speaker, length])
        files[key].write(packed.tobytes())
    assert n == len(values)
    return colour


def prepare(args):
    out = args.out
    out.mkdir(parents=True, exist_ok=True)
    # Calibration is deterministic and inexpensive to run on the CPU.
    torch.set_num_threads(2)
    args.timbre = None
    if args.profiles:
        profile = subprocess.run(
            ["node", str(Path(__file__).with_name("excite.mjs")), str(args.voice), "--profiles"],
            stdout=subprocess.PIPE,
            check=True,
        )
        args.timbre = json.loads(profile.stdout)
        print("Pulse-conditioned speaker channels", args.timbre, flush=True)
    ref = torch.load(args.source, map_location="cpu", weights_only=True)
    cfg = ref["config"]
    model = Articulate.from_config(cfg).eval()
    model.load_state_dict(ref["model"])
    paths = {"train": [], "dev": []}
    batch = []
    with (out / "train.bin").open("xb") as train, (out / "dev.bin").open("xb") as dev:
        files = {"train": train, "dev": dev}

        def emit():
            colour = encode(batch, model, ref["center"], ref["scale"], files, paths, args)
            batch.clear()
            print("aligned", len(paths["train"]), len(paths["dev"]), flush=True)
            return colour

        for clip in clips(args):
            batch.append(clip)
            if len(batch) == args.batch:
                colour = emit()
        if batch:
            colour = emit()
    for split_name, entries in paths.items():
        print(split_name, len(entries), "frames", sum(t for _, t in entries))
        if not entries:
            raise ValueError("Empty subset")
    result = dict(
        format=1,
        source=sha(args.source),
        voice=sha(args.voice),
        width=WIDTH,
        speakers=CHARACTERS,
        colour=colour.tolist(),
        **paths,
    )
    if args.timbre is not None:
        result["timbre"] = args.timbre
    (out / "index.json").write_text(json.dumps(result, separators=(",", ":")) + "\n")


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ["data", "recordings", "lexicon", "source", "voice", "out"]:
        parser.add_argument("--" + name, required=True, type=Path)
    parser.add_argument("--batch", type=int, default=64)
    parser.add_argument("--limit", type=int)
    parser.add_argument(
        "--profiles", action="store_true", help="Use the actual game voice profiles for the predicted filter"
    )
    prepare(parser.parse_args())
