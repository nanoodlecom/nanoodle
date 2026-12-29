"""Build 100 Hz log-mel / mouth shape pairs from the CMU ARCTIC 0.95 releases."""

import argparse
import hashlib
import re
import subprocess
import tarfile
import wave
from pathlib import Path

import numpy as np
from scipy.fft import rfft

TRAIN = ("slt", "bdl", "clb", "rms", "awb")
HELD = ("jmk", "ksp")
# Compact English visual alphabet. Transitions are resolved in time at playback.
PHONES = {
    "rest": "pau sil ssil",
    "mbp": "m b p",
    "fv": "f v",
    "ss": "s z",
    "sh": "sh zh ch jh",
    "l": "l th dh",
    "dd": "d t n k g hh ng",
    "aa": "aa ah ae ay aw",
    "ee": "eh ey ax",
    "ih": "ih iy y",
    "oh": "ao ow oy",
    "ou": "uh uw w",
    "rr": "er r",
}
V = list(PHONES)
INDEX = {phone: i for i, phones in enumerate(PHONES.values()) for phone in phones.split()}
BANDS = 24
HZ = 16000
WINDOW = np.hanning(400).astype(np.float32)
FREQ = 700 * np.expm1(np.linspace(np.log1p(70 / 700), np.log1p(7600 / 700), BANDS + 2))
BINS = np.arange(257) * HZ / 512
FILTERS = np.stack(
    [
        np.maximum(0, np.minimum((BINS - a) / (b - a), (c - BINS) / (c - b)))
        for a, b, c in zip(FREQ, FREQ[1:], FREQ[2:])
    ],
    axis=1,
).astype(np.float32)


def features(samples):
    # Frame t is centred at t * .01 s, zero outside the clip.
    pre = np.r_[samples[:1], samples[1:] - 0.97 * samples[:-1]]
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(pre, (200, 199)), 400)[::160]
    spectrum = rfft(frames * WINDOW, 512)
    power = np.square(spectrum.real) + np.square(spectrum.imag)
    x = np.log(np.maximum(power @ FILTERS, 1e-10))
    # Local mean subtraction removes constant gain. Retain relative loudness.
    x = x - x.mean(axis=0, keepdims=True)
    return np.clip(x / 4, -4, 4)


def fetch(data, speaker):
    name = f"cmu_us_{speaker}_arctic-0.95-release.tar.bz2"
    path = data / name
    checks = Path(__file__).with_name("SHA256SUMS").read_text().splitlines()
    expected = {file: digest for digest, file in (row.split() for row in checks)}[name]
    if not path.exists():
        subprocess.run(
            ["curl", "-fS", "-o", str(path), "http://festvox.org/cmu_arctic/cmu_arctic/packed/" + name], check=True
        )
    if hashlib.sha256(path.read_bytes()).hexdigest() != expected:
        raise ValueError(f"CMU archive checksum mismatch: {path}")
    with tarfile.open(path) as archive:
        for entry in archive:
            if entry.isfile() and re.fullmatch(
                r"cmu_us_"
                + speaker
                + r"_arctic/(?:wav/\w+\.wav|lab/\w+\.lab|COPYING|AREADME|etc/txt\.done\.data)",
                entry.name,
            ):
                archive.extract(entry, data, filter="data")


def read_samples(path):
    with wave.open(str(path), "rb") as f:
        assert (f.getframerate(), f.getsampwidth(), f.getnchannels()) == (HZ, 2, 1)
        return np.frombuffer(f.readframes(f.getnframes()), dtype="<i2").astype(np.float32) / 32768


def split(text):
    # Normalise repeated prompts before splitting, including across accents.
    key = re.sub(r"[^a-z]", "", text.lower())
    fold = int(hashlib.sha256(key.encode()).hexdigest(), 16) % 10
    return {0: "test", 1: "dev"}.get(fold, "train")


def build(speaker, data, out):
    folder = data / f"cmu_us_{speaker}_arctic"
    prompts = dict(re.findall(r'\(\s*(\w+)\s+"(.*)"\s*\)', (folder / "etc/txt.done.data").read_text("latin1")))
    xs, ys, splits, ids, gestures = [], [], [], [], []
    for path in sorted((folder / "lab").glob("*.lab")):
        name = path.stem
        audio = folder / "wav" / (name + ".wav")
        if not audio.exists() or name not in prompts:
            continue
        part = split(prompts[name])
        if (speaker == "jmk" and part != "test") or (speaker == "ksp" and part == "train"):
            continue
        rows = [
            line.split() for line in path.read_text().splitlines() if line.strip() and not line.startswith("#")
        ]
        ends = np.array([float(row[0]) for row in rows])
        if not len(rows) or np.any(np.diff(ends) < 0):
            continue
        labels = np.array([INDEX[row[2]] for row in rows])
        sound = read_samples(audio)
        if not len(sound) or abs(len(sound) / HZ - ends[-1]) > 0.15:
            continue
        x = features(sound)
        y = np.r_[labels, 0][np.searchsorted(ends, np.arange(len(x)) * 0.01, side="right")]
        xs.append(x)
        ys.append(y)
        splits.append(part)
        ids.append(name)
        # Durations and loudness for designing the gesture training targets.
        level = max(0.0001, np.sqrt(np.mean(sound**2)))
        for i, (a, b, k) in enumerate(zip(np.r_[0, ends[:-1]], ends, labels)):
            if not k or b - a < 0.02 or b - a > 0.40:
                continue
            region = sound[round(HZ * a) : round(HZ * b)]
            if not len(region):
                continue
            rms = np.sqrt(np.mean(region**2))
            gestures.append(
                (
                    len(xs) - 1,
                    k,
                    b - a,
                    rms / level,
                    labels[i - 1] if i else 0,
                    labels[i + 1] if i + 1 < len(labels) else 0,
                )
            )
    if len(xs) < (50 if speaker in HELD else 900):
        raise ValueError(f"Only {len(xs)} valid utterances for {speaker}. Check the release and extraction.")
    print(speaker, len(xs), "utterances", sum(map(len, xs)), "frames", len(gestures), "segments", flush=True)
    np.savez(
        out / (speaker + ".npz"),
        features=np.concatenate(xs),
        labels=np.concatenate(ys).astype(np.int16),
        lengths=list(map(len, xs)),
        split=splits,
        names=ids,
        segments=gestures,
    )


def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--data", type=Path, default=Path("face-runs/data"))
    ap.add_argument("--out", type=Path, default=Path("face-runs"))
    ap.add_argument("--fetch", action="store_true")
    ap.add_argument("--speakers", nargs="+", default=TRAIN + HELD, choices=TRAIN + HELD)
    args = ap.parse_args()
    for path in (args.data, args.out):
        path.mkdir(exist_ok=True, parents=True)
    for speaker in args.speakers:
        if args.fetch:
            fetch(args.data, speaker)
        build(speaker, args.data, args.out)


if __name__ == "__main__":
    main()
