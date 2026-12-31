"""Deterministic measurements for the voice. Training data is kept off the site."""

import argparse
import os
import re
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path
from time import monotonic

import numpy as np
import pyworld as pw
from corpus import INDEX, read_samples, split
from scipy.fft import irfft, rfft
from scipy.signal import butter, sosfilt

PHONES = ["pau"] + sorted(k for k, v in INDEX.items() if v)
RATE = 16000
NFFT = 1024
FILTERS = 64
# Nonuniform frequencies for formants down to 100 Hz and sibilants up to 8 kHz.
GRID = np.expm1(np.linspace(0, np.log1p(8000 / 950), FILTERS)) * 950
ix = GRID * (NFFT / RATE)
ib = np.minimum(np.floor(ix).astype(int), NFFT // 2 - 1)
fi = ix - ib
apfreq = np.array([250, 1000, 2000, 3000, 4000, 6000, 7500])
HP = butter(2, 65, "highpass", fs=RATE, output="sos")
W = 512
WIN = np.hanning(W)


def minimum(logamp):
    # minimum-phase log magnitude response from a real cepstrum
    c = irfft(logamp, axis=-1)
    c[:, 1 : W // 2] *= 2
    c[:, W // 2 + 1 :] = 0
    return np.exp(rfft(c, axis=-1))


def excitations(x, sp, f0, phones, ap):
    # Flatten the spectrum, undo the filter phase, and retain the
    # short local excitation waveforms. Train a *distribution* over
    # these targets. No original waveforms will enter a voice package.
    e = np.sqrt(sp.mean(axis=1))
    good = (phones > 0) & (e > 0.012)
    measured = ((f0 > 75) & (f0 < 310) & (ap[:, 1] < 0.30)) | ((f0 == 0) & (e > 0.017))
    frameids = np.where(good & measured)[0][::4]
    if len(frameids) < 1:
        return np.zeros((0, 48), dtype="f"), np.zeros((0, 64), dtype="f")
    frames = np.lib.stride_tricks.sliding_window_view(np.pad(x, W // 2), W)
    local = frames[np.minimum(frameids * 80, len(x))] * WIN
    power = sp[frameids, ::2]
    # Don't boost narrow spectral zeros from the recording.
    filt = minimum(0.5 * np.log(power + power.mean(1, keepdims=True) * 1e-4 + 1e-9))
    res = irfft(rfft(local, axis=-1) / filt, axis=-1)
    voiced = f0[frameids] > 0
    r = res[voiced]
    ctr = W // 2
    peak = np.abs(r[:, ctr - 66 : ctr + 67]).argmax(1) + (ctr - 66)
    pulses = r[np.arange(len(r))[:, None], peak[:, None] + np.arange(-19, 29)]
    pulses *= np.sign(pulses[:, 19:20])
    energy = np.sqrt(np.sum(pulses**2, 1, keepdims=True)).clip(1e-6)
    pulses = pulses / energy
    pulses = pulses[pulses[:, 19] > 0.42]
    # Unvoiced sound is much less structured. Keep contiguous segments,
    # including the actual variation of their first differences.
    fric = res[~voiced, ctr - 32 : ctr + 32]
    fric /= np.sqrt(np.mean(fric**2, axis=1, keepdims=True)).clip(1e-6)
    return pulses.astype("f"), fric.astype("f")


def measure_speech(x):
    x = sosfilt(HP, x)
    rms = np.sqrt(np.mean(x**2))
    if rms < 1e-5:
        return "silent"
    x *= 0.1 / rms
    f0, t = pw.dio(x, RATE, f0_floor=70, f0_ceil=425, frame_period=5.0)
    f0 = pw.stonemask(x, f0, t, RATE)
    sp = pw.cheaptrick(x, f0, t, RATE, fft_size=NFFT)
    ap = pw.d4c(x, f0, t, RATE, fft_size=NFFT)[:, np.rint(apfreq * NFFT / RATE).astype(int)]
    logsp = 0.5 * np.log(sp[:, ib] * (1 - fi) + sp[:, ib + 1] * fi + 1.0e-10)
    energy = 0.5 * np.log(np.mean(sp, 1) + 1.0e-10)
    features = np.concatenate([f0[:, None], energy[:, None], ap, logsp], 1).astype("f")
    return features, f0, t, sp, ap, x


def one(job):
    path, prompt, speaker, base = job
    out = base / speaker / (path.stem + ".npz")
    if out.is_file():
        return "cached"
    wavefile = path.parent.parent / "wav" / (path.stem + ".wav")
    if not wavefile.exists():
        return "no wave"
    rows = [row.split() for row in path.read_text().splitlines() if row.strip() and not row.startswith("#")]
    ends = np.array([float(row[0]) for row in rows])
    labels = np.array([PHONES.index(p) if p in PHONES else 0 for _, _, p in rows])
    x = read_samples(wavefile).astype("float64")
    if (
        len(x) < RATE * 0.3
        or len(ends) < 3
        or abs(len(x) / RATE - ends[-1]) > 0.15
        or np.any(np.diff(ends) < 0)
    ):
        return "bad alignment"
    measured = measure_speech(x)
    if isinstance(measured, str):
        return measured
    features, f0, t, sp, ap, x = measured
    phoneid = labels[np.searchsorted(ends, t).clip(0, len(labels) - 1)]
    pulses, fricatives = excitations(x, sp, f0, phoneid, ap)
    assert np.isfinite(features).all(), path
    with open(str(out) + ".tmp", "wb") as f:
        np.savez(
            f,
            prompt=prompt,
            labels=labels,
            ends=ends,
            features=features,
            pulses=pulses,
            fricatives=fricatives,
        )
    os.replace(str(out) + ".tmp", out)
    return split(prompt)


def build(speakers, arctic, base, workers=4):
    from collections import Counter

    for speaker in speakers:
        start = monotonic()
        root = arctic / f"cmu_us_{speaker}_arctic"
        prompts = dict(
            re.findall(r'\(\s*(\w+)\s+"(.*)"\s*\)', (root / "etc/txt.done.data").read_text("latin1"))
        )
        folder = base / speaker
        folder.mkdir(exist_ok=True, parents=True)
        jobs = [
            (path, prompts[path.stem], speaker, base)
            for path in sorted((root / "lab").glob("*.lab"))
            if path.stem in prompts
        ]
        records = Counter()
        with ProcessPoolExecutor(max_workers=workers) as pool:
            for i, r in enumerate(pool.map(one, jobs, chunksize=4), 1):
                records[r] += 1
                if i % 150 == 0 or i == len(jobs):
                    print(speaker, i, dict(records), round(monotonic() - start, 1), "seconds", flush=True)
        assert jobs


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("speakers", nargs="+")
    p.add_argument("--data", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--workers", type=int, default=4)
    args = p.parse_args()
    build(args.speakers, args.data, args.out, args.workers)
