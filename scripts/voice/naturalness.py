"""Compare real and rendered readings of the same text in physical units.

All five groups get equal weight. Each entry is a per-utterance statistic.
Pitch is relative so the analysis does not reward copying a reader's identity.
This is a diagnostic distance to speech, not a listener's opinion score.
"""

import numpy as np
import pyworld as pw
from scipy import signal
from scipy.fft import rfft
from scipy.ndimage import gaussian_filter1d as blur

HZ = 16000
HOP = 80
HIGH = signal.butter(2, 65, "highpass", fs=HZ, output="sos")
WINDOW = np.hanning(512).astype("f")
# Scale floors in semitones, dB, fractions or seconds keep an unusually quiet
# subset of the recordings from dominating the whole comparison.
GROUPS = {
    "intonation": {"pitchRangeST": 1.0, "pitchMotionST": 0.3, "pitchSweepST": 0.45, "flatFraction": 0.07},
    "rhythm": {
        "speechSeconds": 0.24,
        "quietFraction": 0.055,
        "levelRangeDB": 3.0,
        "levelMotionDB": 1.0,
        "syllableFraction": 0.05,
    },
    "pulses": {
        "pitchRippleST": 0.04,
        "periodicityDB": 1.6,
        "upperPeriodicityDB": 1.5,
        "pulseVariationDB": 1.3,
    },
    "resonance": {"contrastDB": 0.42, "midTiltDB": 2.8, "highTiltDB": 3.5, "upperCrestDB": 0.75},
    "articulation": {
        "voicedChangeDB": 0.32,
        "transitionDB": 0.7,
        "onsetDB": 1.5,
        "consonantDB": 3.0,
        "voicedFraction": 0.055,
    },
}
KEYS = [k for section in GROUPS.values() for k in section]
FLOOR = np.array([s for section in GROUPS.values() for s in section.values()])
RANGES = {g: [KEYS.index(k) for k in keys] for g, keys in GROUPS.items()}


def piecewise(x, n):
    return np.lib.stride_tricks.sliding_window_view(np.pad(x, (n // 2, n // 2)), n)[::HOP]


def repeat_signal(x, indices, hz):
    # Compare adjacent periods at a fractional pitch lag. Use a whole local
    # period on each side of the centre and normalize their individual powers.
    lag = (HZ / hz)[:, None]
    time = indices[:, None] * HOP + np.arange(-115, 116)[None, :] - lag / 2

    def take(start):
        j = start.astype("i4")
        return x[j] + (x[j + 1] - x[j]) * (start - j)

    a, b = take(time), take(time + lag)
    window = 0.5 + 0.5 * np.cos(np.pi * np.minimum(1, np.abs(np.arange(-115, 116)) / lag))
    corr = (a * b * window).sum(1) / np.sqrt((a * a * window).sum(1) * (b * b * window).sum(1) + 1.0e-15)
    return -10 * np.log10((1.0 - corr).clip(1e-4, 1.0))


def describe(samples, contours=None, coupling=None, nuclei=None, cycles=None):
    x = np.asarray(samples, dtype="d")
    if x.ndim != 1 or x.size < 4800 or not np.isfinite(x).all():
        raise ValueError("Expected at least 300 ms of finite 16 kHz mono speech")
    x = signal.sosfilt(HIGH, x)
    x /= max(1e-6, np.mean(x**2) ** 0.5)
    f0, t = pw.dio(x, HZ, f0_floor=70, f0_ceil=425, frame_period=5.0)
    f0 = pw.stonemask(x, f0, t, HZ)
    if coupling is not None or nuclei is not None or cycles is not None:
        energy = np.mean(piecewise(x, 320) ** 2, axis=1)
        if coupling is not None:
            from breath_check import from_pitch

            coupling.append(from_pitch(x, f0, energy))
        if cycles is not None:
            from coherence import from_pitch as lock

            cycles.append(lock(x, f0, energy))
        if nuclei is not None:
            from beats import measure_nuclei

            labels, store = nuclei
            store.append(measure_nuclei(t, f0, energy, labels))
    y = x.astype("f")
    rms = 10 * np.log10(np.maximum(1e-8, np.mean(piecewise(y, 320) ** 2, axis=1)))
    active = np.flatnonzero(rms > -22)
    if len(active) < 32 or len(f0) != len(rms):
        raise ValueError("Insufficient active speech")
    lo, hi = active[0], active[-1] + 1
    span = slice(lo, hi)
    good = (f0 > 72) & (f0 < 375) & (rms > -10)
    ids = np.flatnonzero(good)
    if len(ids) < 16:
        raise ValueError("Insufficient voiced frames")
    pitch = 12.0 * np.log2(np.interp(np.arange(len(f0)), ids, f0[ids]))
    slow = blur(pitch, 3.0)
    sweep = np.abs(slow[6:] - slow[:-6])[good[6:] & good[:-6]]
    if len(sweep) < 5:
        raise ValueError("Insufficient contiguous speech")
    ripple = np.abs(pitch - blur(pitch, 1.6))[good]
    level = rms[span].clip(-34, 14)
    motion = np.abs(level[6:] - level[:-6])
    envelope = np.sqrt(np.power(10.0, level / 20))
    power = (
        abs(rfft((envelope - envelope.mean()) * np.hanning(len(envelope)), n=max(600, len(envelope)))) ** 2
    )
    hz = np.linspace(0, 100, len(power))
    pulse = power[(hz >= 2) & (hz <= 7)].sum() / max(1e-7, power[(hz > 1) & (hz <= 21)].sum())
    # Ignore the very first and last frames where a lag leaves the signal.
    mids = ids[(ids >= 4) & (ids < len(f0) - 4)][::2]
    if len(mids) < 5:
        raise ValueError("Too few full periods")
    regularity = repeat_signal(x, mids, f0[mids])
    upper = repeat_signal(signal.lfilter([1, -0.97], [1], x), mids, f0[mids])
    # Analyse the spectral envelope directly on the audio. These measurements
    # are independent of the generator's own formants, pitch and air estimates.
    p = abs(rfft(piecewise(y, 512) * WINDOW, axis=1)) ** 2
    high = 10 * np.log10((p[:, 100:232].mean(1) + 0.0001) / (p[:, 3:32].mean(1) + 0.0001))
    mid = 10 * np.log10((p[:, 40:96].mean(1) + 0.0001) / (p[:, 3:32].mean(1) + 0.0001))
    band = 10 * np.log10(blur(p[:, 2:194], 2.8, axis=1) + 0.0001)
    env = band - blur(band, 11, axis=1)
    shape = band - band.mean(1, keepdims=True)
    flux = np.abs(shape[2:] - shape[:-2]).mean(1)
    connected = flux[good[2:] & good[:-2]]
    if not len(connected):
        raise ValueError("No adjacent voiced frames")
    unvoiced = high[(rms > -22) & (f0 < 65)]
    # Report these diagnostics separately from the fixed 22-feature score.
    # Pitch is measured relative to this line, so neither a higher speaker
    # nor a longer line earns extra diversity. There is one vote per line.
    if contours is not None:
        motion_rate = np.abs(blur(rms, 2.5, order=1))[good]
        steady, changing = np.percentile(motion_rate, [25, 75])
        course = blur(slow - np.median(pitch[good]), 6.0)
        relative = np.interp(np.linspace(ids[0], ids[-1], 24), np.arange(len(pitch)), course)
        contours.append(
            np.round(
                np.r_[
                    np.percentile(ripple[motion_rate <= steady], 75),
                    np.percentile(ripple[motion_rate >= changing], 75),
                    relative,
                ],
                6,
            )
        )
    measures = {
        "pitchRangeST": np.percentile(slow[good], 90) - np.percentile(slow[good], 10),
        "pitchMotionST": np.median(sweep),
        "pitchSweepST": np.percentile(sweep, 90),
        "flatFraction": np.mean(sweep < 0.18),
        "pitchRippleST": np.percentile(ripple, 75),
        "speechSeconds": len(level) / 200,
        "quietFraction": np.mean(level < -20),
        "levelRangeDB": np.percentile(level, 85) - np.percentile(level, 15),
        "levelMotionDB": np.median(motion),
        "syllableFraction": pulse,
        "periodicityDB": np.median(regularity),
        "upperPeriodicityDB": np.median(upper),
        "pulseVariationDB": np.percentile(regularity, 85) - np.percentile(regularity, 15),
        "contrastDB": np.median(env[good].std(1)),
        "midTiltDB": np.median(mid[good]),
        "highTiltDB": np.median(high[good]),
        "upperCrestDB": np.percentile(env[good, 32:], 96),
        "voicedChangeDB": np.median(connected),
        "transitionDB": np.percentile(flux[lo : hi - 2], 90),
        "onsetDB": np.percentile(level[6:] - level[:-6], 90),
        "consonantDB": np.percentile(unvoiced, 70) if len(unvoiced) else np.percentile(high[span], 95),
        "voicedFraction": good[span].mean(),
    }
    values = np.asarray([measures[k] for k in KEYS])
    if not np.isfinite(values).all():
        raise ValueError("Non-finite acoustic measurement")
    return np.round(values, 6)


def scales(calibration):
    """Freeze the within-reader median absolute deviation at calibration."""
    x = np.asarray(calibration)
    if x.ndim != 3 or min(x.shape[:2]) < 1 or x.shape[2] != len(KEYS) or not np.isfinite(x).all():
        raise ValueError("Use finite speaker by sentence by feature measurements")
    centered = x - np.median(x, axis=1, keepdims=True)
    robust = np.quantile(abs(centered), 0.5, axis=(0, 1)) / 0.67449
    return np.maximum(robust, FLOOR)


def compare(target, rendered, scale):
    """Per-attribute Wasserstein-1 distance in units of natural variation.

    Inputs are reader x common prompt x feature. Sort each feature across prompts,
    never across speakers. For speech duration also match each actual sentence.
    """
    target, rendered, scale = map(np.asarray, (target, rendered, scale))
    if target.shape != rendered.shape or len(target.shape) != 3 or target.shape[-1] != len(KEYS):
        raise ValueError("Use corresponding speech arrays and identical prompts")
    if scale.shape != (len(KEYS),) or (scale <= 0).any() or min(target.shape[:2]) < 1:
        raise ValueError("Expected nonempty recordings and one positive scale per measurement")
    if not all(np.isfinite(v).all() for v in (target, rendered, scale)):
        raise ValueError("Nonfinite input to acoustic comparison")
    j = KEYS.index("speechSeconds")
    if (target[..., j] <= 0).any() or (rendered[..., j] <= 0).any():
        raise ValueError("Recordings must have positive durations")
    steps = np.abs(np.sort(target, axis=1) - np.sort(rendered, axis=1)) / scale
    steps[..., j] = np.abs(rendered[..., j] / target[..., j] - 1) / 0.14
    # Bound the influence of a single pitch tracking error on a short list.
    distance = steps.clip(0, 4).mean(1)
    groups = {k: distance[:, v].mean(-1) for k, v in RANGES.items()}
    byspeaker = np.stack(list(groups.values())).mean(0)
    return {
        "gap": float(byspeaker.mean()),
        "perVoice": byspeaker.tolist(),
        "groups": {k: float(g.mean()) for k, g in groups.items()},
        "features": {k: float(x) for k, x in zip(KEYS, distance.mean(0))},
    }


def prosody(traces):
    """Additional pitch dynamics, used only when the search explicitly opts in.

    Compare all pairs of pitch contours within each speaker. The distance
    is RMS in semitones on a vowel-to-vowel, duration-normalized time axis.
    """
    from scipy.spatial.distance import pdist

    x = np.asarray(traces)
    if x.ndim != 3 or x.shape[1] < 2 or x.shape[-1] != 26 or not np.isfinite(x).all():
        raise ValueError("Expected speaker x sentence x contour readings")
    early = x[:, :, 2:6].mean(-1)
    late = x[:, :, -4:].mean(-1)
    arcs = x[:, :, 2:]
    pairs = np.array([pdist(row).mean() / np.sqrt(24) for row in arcs])
    return {
        "steadyRippleST": x[..., 0].mean(1).tolist(),
        "movingRippleST": x[..., 1].mean(1).tolist(),
        "variationST": pairs.tolist(),
        "declineST": (early - late).mean(1).tolist(),
    }
