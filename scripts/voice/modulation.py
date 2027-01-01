"""Measure syllables, attacks and flutter in the audio amplitude envelopes.

All scales are in hertz. A slow, even reading and a crisp one can have
the same duration and level histogram. Compare how quickly each part of
the spectrum changes, using the audio that actually reaches the listener.
"""

import argparse
import json
from pathlib import Path

import numpy as np
from scipy import signal
from scipy.fft import next_fast_len, rfft

HZ = 16000
STEP = 32
SR = HZ // STEP
BANDS = ((90, 7400), (90, 550), (550, 1450), (1450, 2850), (2850, 4700), (4700, 7400))
FILTERS = [signal.butter(3, band, "bandpass", fs=HZ, output="sos") for band in BANDS]
RATES = ((1.5, 3), (3, 6), (6, 12), (12, 24), (24, 48), (48, 96))


def envelopes(x):
    # Average the sub-band energy over 8 ms. A square-root followed by
    # one more square-root reduces the weight of a single hard transient.
    # Set the floor 55 dB below the mean power of the whole reading.
    if x.ndim != 1 or len(x) < HZ // 5 or not np.isfinite(x).all():
        raise ValueError("Need finite mono speech at 16 kHz")
    x = x.astype("d")
    x -= x.mean()
    norm = np.sqrt(np.mean(x**2))
    if not norm > 1e-10:
        raise ValueError("Need audible speech")
    x /= norm
    n = STEP * 4
    win = np.hanning(n)
    win /= win.sum()
    traces = []
    for sos in FILTERS:
        filtered = signal.sosfilt(sos, x)
        frames = np.lib.stride_tricks.sliding_window_view(np.pad(filtered**2, n // 2), n)[::STEP]
        power = frames @ win
        traces.append((power + 10**-5.5) ** 0.25)
    e = np.asarray(traces)
    active = np.flatnonzero(e[0] > 0.2 * e[0].max())
    if len(active) < 20:
        raise ValueError("Too little active speech")
    return e[:, active[0] : active[-1] + 1]


def describe(e):
    # Taper only the outer 7.5% at either end to suppress leakage while
    # retaining most of the initial attack. Fill to a common FFT resolution.
    window = signal.windows.tukey(e.shape[-1], alpha=0.15)
    relative = e / np.average(e, axis=1, weights=window)[:, None] - 1.0
    n = next_fast_len(max(SR * 4, len(window)))
    hz = np.fft.rfftfreq(n, d=1 / SR)
    psd = np.abs(rfft(relative * window, n=n, axis=1)) ** 2 * (2 / n) / (window @ window)
    bands = np.array([psd[:, (hz >= lo) & (hz < hi)].sum(1) for lo, hi in RATES])
    return (10 * np.log10(np.maximum(bands.T, 1e-10))).round(6)


def measure(x):
    return describe(envelopes(x))


def compare(first, second):
    if (
        first.shape != second.shape
        or first.ndim != 4
        or first.shape[-2:] != (len(BANDS), len(RATES))
        or not first.size
        or not np.isfinite(first).all()
        or not np.isfinite(second).all()
    ):
        raise ValueError("Compare the same voices, prompts and modulation bands")
    shift = (second - first).mean(axis=(0, 1))
    dist = np.abs(np.sort(first, axis=1) - np.sort(second, axis=1))
    return {
        "gapDB": float(dist.mean()),
        "byVoice": dist.mean((1, 2, 3)).round(6).tolist(),
        "byRate": dist.mean((0, 1, 2)).round(6).tolist(),
        "offsetDB": shift.round(6).tolist(),
        "signedByRate": shift.mean(0).round(6).tolist(),
        "means": second.mean((0, 1)).round(6).tolist(),
    }


def read(path):
    with np.load(path, allow_pickle=False) as data:
        counts = data["lengths"]
        x = data["data"]
        texts = data["text"].tolist()
    if len(counts) != len(texts) * 4 or (counts <= 0).any() or counts.sum() != len(x):
        raise ValueError("Need four readings of each prompt")
    return texts, np.split(x, counts.cumsum()[:-1])


def main(a):
    result = {}
    texts, real = read(a.recorded)

    def stack(rows):
        return np.stack(rows).reshape(4, len(texts), len(BANDS), len(RATES))

    def report(title, rows):
        if title in result:
            raise ValueError("Duplicate model name")
        value = result[title] = compare(ref, rows)
        print(title, round(value["gapDB"], 3), np.round(value["signedByRate"], 2), flush=True)
        if a.arrays:
            np.save(a.arrays / (title + "-rates.npy"), rows)

    baseline = [envelopes(y) for y in real]
    ref = stack([describe(x) for x in baseline])
    report("recorded", ref)
    if a.controls:
        from scipy.ndimage import gaussian_filter1d

        for ms in (3, 7, 12):
            report(
                "smoothed" + str(ms),
                stack([describe(gaussian_filter1d(x, ms * SR / 1000.0, axis=-1)) for x in baseline]),
            )
        for rate in (4, 17, 42):
            report(
                "tremolo" + str(rate),
                stack(
                    [
                        measure(x * (1 + 0.6 * np.sin(np.arange(len(x)) * (rate * 2 * np.pi / HZ))))
                        for x in real
                    ]
                ),
            )
    for model in a.models:
        names, signals = read(model)
        if names != texts:
            raise ValueError("Mismatch in prompt order")
        report(model.stem, stack([measure(y) for y in signals]))
    with a.out.open("x") as file:
        json.dump({"bands": BANDS, "rates": RATES, "results": result}, file, indent=2, allow_nan=False)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("recorded", type=Path)
    p.add_argument("models", type=Path, nargs="+")
    p.add_argument("--arrays", type=Path)
    p.add_argument("--controls", action="store_true")
    p.add_argument("--out", type=Path, required=True)
    main(p.parse_args())
