"""Score exported speech. Keep all recognition and identity nets outside the game."""

import hashlib
import json
import os
import platform
import sqlite3
import subprocess
from contextlib import closing, contextmanager
from importlib.metadata import version
from pathlib import Path
from tempfile import TemporaryDirectory

import numpy as np
import onnxruntime as ort
from identity import embed, unit
from naturalness import KEYS, compare, describe, prosody
from score import isolated_lines, transcription_totals

HERE = Path(__file__).parent


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def runtime(player=None, device="cpu"):
    """Reproduce a search without storing local pathnames or device identifiers."""
    engine = Path(player or os.environ.get("NANOODLE_JS", HERE.parents[2] / "nanoodle-js")) / "src"
    modules = (
        "data-url",
        "errors",
        "face/temporal",
        "face/align",
        "page-assets/face/words",
        "page-assets/face/acoustic",
        "voice/plan",
        "voice/network",
        "voice/settings",
        "voice/source",
        "voice/wave",
        "voice/english",
    )
    libraries = ("numpy", "scipy", "pyworld", "onnxruntime", "kaldi-native-fbank")
    return {
        "engine": {key: digest(engine / (key + ".mjs")) for key in modules},
        "phones": digest(HERE.parents[1] / "vendor/face/phones.mjs"),
        "node": subprocess.check_output(["node", "--version"], text=True).strip(),
        "python": platform.python_version(),
        "packages": {k: ort.__version__ if k == "onnxruntime" else version(k) for k in libraries},
        "meterDevice": device,
    }


class ReleasingMeter:
    """Periodically release temporary CUDA buffers for variable-length audio.

    A run can have many thousands of slightly different sequence lengths.
    Free unused regions between batches without padding any utterances.
    """

    def __init__(self, session):
        self.session = session
        self.shrink = ort.RunOptions()
        self.shrink.add_run_config_entry("memory.enable_memory_arena_shrinkage", "gpu:0")
        self.calls = 0

    def get_inputs(self):
        return self.session.get_inputs()

    def run(self, outputs, feeds):
        self.calls = (self.calls + 1) % 12
        return self.session.run(outputs, feeds, None if self.calls else self.shrink)


def load(path, device="cpu"):
    config = ort.SessionOptions()
    config.intra_op_num_threads = 1
    config.inter_op_num_threads = 1
    config.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    providers = ["CPUExecutionProvider"]
    if device == "cuda":
        config.log_severity_level = 3
        options = {
            "use_tf32": 0,
            "arena_extend_strategy": "kSameAsRequested",
            "gpu_mem_limit": 1_500_000_000,
            "cudnn_conv_algo_search": "HEURISTIC",
        }
        providers.insert(0, ("CUDAExecutionProvider", options))
    elif device != "cpu":
        raise ValueError("Use cpu or cuda for speech evaluators")
    model = ort.InferenceSession(str(path), config, providers=providers)
    if device == "cuda" and model.get_providers()[0] != "CUDAExecutionProvider":
        raise RuntimeError("CUDA requested but unavailable. Check the ONNX Runtime GPU installation.")
    return ReleasingMeter(model) if device == "cuda" else model


@contextmanager
def meter_cache(enabled=True):
    """Share only synthetic clip scores between jobs in this search.

    The file has a fresh lifetime per run, therefore the engine and meters
    cannot change under a saved key. No audio is stored. Pool shutdown comes
    before removing the file, including on an interrupted comparison.
    """
    if not enabled:
        yield None
        return
    with TemporaryDirectory(prefix="voice-metrics-") as directory:
        path = Path(directory) / "clips.sqlite"
        with closing(sqlite3.connect(path)) as db:
            db.execute("PRAGMA journal_mode=WAL")
            db.execute("CREATE TABLE clips (key BLOB PRIMARY KEY, mos REAL, vector BLOB, transcript TEXT)")
        yield path


class Meters:
    def __init__(self, root, identity, device="cpu", cache=None):
        self.mos = load(root / "utmos.onnx", device)
        self.ctc = load(root / "wav2vec/model.onnx", device)
        self.vocab = json.loads((root / "wav2vec/vocab.json").read_text())
        self.who = load(identity, device)
        self.cache = sqlite3.connect(cache, timeout=60.0) if cache else None

    def score(self, signals):
        """Reuse identical PCM and transcripts, never scores across different clips."""
        if self.cache is None:
            return self.infer(signals)
        keys = []
        rows = []
        missing = []
        for i, (text, samples) in enumerate(signals):
            h = hashlib.sha256(samples.tobytes())
            h.update(hashlib.sha256(text.encode("utf-8")).digest())
            keys.append(h.digest())
            row = self.cache.execute(
                "SELECT mos,vector,transcript FROM clips WHERE key=?", (keys[-1],)
            ).fetchone()
            if row is None:
                missing.append(i)
                rows.append(None)
            else:
                mos, vector, transcript = row
                rows.append((mos, np.frombuffer(vector, dtype="<f4"), json.loads(transcript)))
        if missing:
            predicted = self.infer([signals[i] for i in missing])
            inserts = []
            for i, (mos, vector, transcript) in zip(missing, predicted, strict=True):
                rows[i] = (mos, vector, transcript)
                inserts.append(
                    (keys[i], mos, vector.astype("<f4").tobytes(), json.dumps(transcript, allow_nan=False))
                )
            # Never hold the database lock while running a network. Two
            # workers may finish the same clip concurrently.
            with self.cache:
                self.cache.executemany("INSERT OR IGNORE INTO clips VALUES (?,?,?,?)", inserts)
        return rows

    def infer(self, signals):
        ratings = [self.mos.run(["mos"], {"wave": x[None]})[0].item() for _, x in signals]
        ids = [embed(self.who, x) for _, x in signals]
        errors = isolated_lines(self.ctc, self.vocab, signals, confidence=True)
        return list(zip(ratings, ids, errors["predictions"], strict=True))


def samples(
    model, settings, texts, delivery, tuning=None, player=None, alignment=None, choices=None, overrides=None
):
    request = json.dumps(
        {
            "parameters": settings,
            "texts": texts,
            "delivery": delivery,
            "tuning": tuning,
            "alignment": alignment is not None,
            "observe": choices is not None,
            "lines": [overrides.get(t) for t in texts] if overrides else None,
        }
    )
    data = subprocess.run(
        ["node", str(HERE / "reading.mjs"), str(model)],
        input=request.encode(),
        env=dict(os.environ, NANOODLE_JS=str(player.resolve())) if player else None,
        stdout=subprocess.PIPE,
        check=True,
        timeout=300,
    ).stdout
    stats, pcm = data.split(b"\n", 1)
    raw = np.frombuffer(pcm, dtype="<i2").astype("f") / 32768
    entries = json.loads(stats)
    if alignment is not None:
        alignment.extend(r[2] for r in entries)
    if choices is not None:
        choices.extend(r[-1] for r in entries)
    counts, ms = np.asarray([r[:2] for r in entries]).T
    assert counts.sum() == len(raw) and len(counts) == 4 * len(texts)
    signals = np.split(raw, np.cumsum(counts.astype(int))[:-1])
    duration = counts / 16000
    return signals, {
        "seconds": sum(duration).item(),
        "medianMs": float(np.median(ms)),
        "p95Ms": float(np.percentile(ms, 95)),
        "realtime": float(ms.sum() / 1000 / duration.sum()),
        "pcm": hashlib.sha256(pcm).hexdigest(),
        "peak": float(abs(raw).max()),
    }


def gesture_usage(choices):
    """Describe selected ParticleGAN rows within each label, never across labels.

    Every voice has four independent banks. Average the largest share and
    the exponential of Shannon entropy over speakers with observations.
    This is a repetition diagnostic only. It does not enter selection.
    """
    if not choices or len(choices) % 4:
        raise ValueError("Use the same prompts for all four voices")
    sizes = {count for line in choices for _, _, count in line}
    if not sizes:
        return None
    if len(sizes) != 1:
        raise ValueError("Expected equal numbers of gestures per label")
    size = sizes.pop()
    if type(size) != int or not 1 <= size <= 1024:
        raise ValueError("Invalid gesture bank")
    counts = np.zeros((4, 4, size), dtype=int)
    for j, events in enumerate(choices):
        for category, index, _ in events:
            if type(category) != int or type(index) != int or not (0 <= category < 4 and 0 <= index < size):
                raise ValueError("Unknown gesture index or label")
            counts[j * 4 // len(choices), category, index] += 1

    def tally(banks):
        totals = banks.sum(1)
        if not totals.any():
            return {"count": 0, "voices": 0}
        use = banks[totals > 0] / totals[totals > 0, None]
        entropy = -(use * np.log(np.maximum(1.0e-16, use))).sum(1)
        return {
            "count": int(totals.sum()),
            "voices": len(use),
            "topShare": float(use.max(1).mean()),
            "effective": float(np.exp(entropy).mean()),
            "distinct": float((use > 0).sum(1).mean()),
        }

    return {
        "rows": size,
        "counts": counts.tolist(),
        "categories": [tally(x) for x in counts.transpose(1, 0, 2)],
    }


def identities(embeddings):
    # Leave the tested sentence out of ALL four centroids.
    speakers, lines, _ = embeddings.shape
    if speakers < 2 or lines < 2 or not np.isfinite(embeddings).all():
        raise ValueError("Need finite embeddings from multiple speakers and prompts")
    centers = unit(embeddings.sum(1, keepdims=True) - embeddings)
    scores = np.einsum("sld,tld->slt", embeddings, centers)
    matched = np.arange(speakers)[:, None, None] == np.arange(speakers)[None, None, :]
    margin = np.where(matched, scores, -np.inf).max(-1) - np.where(matched, -np.inf, scores).max(-1)
    return {
        "hits": int((margin > 0).sum()),
        "trials": int(margin.size),
        "p05": float(np.percentile(margin, 5)),
        "smallest": float(np.min(margin)),
        "perVoice": (margin > 0).sum(1).tolist(),
    }


def objective(mos, gap, words, identity):
    # A search utility with explicit costs, never reported as a human rating.
    # A full point of predicted quality is worth 20 units. Tenths of normal
    # variation cost 1.4 units, and transcription and identity errors cost more.
    cer = words["characterEdits"] / words["letters"]
    wer = words["edits"] / words["words"]
    loss = 14 * gap + 45 * cer + 13 * wer + 80 * (1.0 - identity["hits"] / identity["trials"])
    return 20 * mos - loss


def subset(reference, tracks, game):
    if reference["keys"] != KEYS:
        raise ValueError("Recalibrate for these measurements")
    selected = [reference["items"][j] for j in tracks]
    texts = [d["text"] for d in selected] + game
    if len(set(texts)) != len(texts) or len(selected) < 2 or any(not t.strip() for t in texts):
        raise ValueError("Use distinct spoken prompts and at least two matched recordings")
    real = np.stack([d["measurements"] for d in selected], axis=1)
    scale = np.array(reference["scale"])
    if not (
        scale.shape == (len(KEYS),)
        and np.isfinite(scale).all()
        and (scale > 0).all()
        and real.shape == (4, len(selected), len(KEYS))
        and np.isfinite(real).all()
    ):
        raise ValueError("Invalid calibration or measurement data")
    if "traces" in selected[0]:
        target = np.stack([d["traces"] for d in selected], axis=1)
        if "coupling" in selected[0]:
            reference_pulses = np.stack([d["coupling"] for d in selected], axis=1)
            if "nuclei" in selected[0]:
                anchors = [[d["nuclei"][j] for d in selected] for j in range(4)]
                group = (texts, real, scale, prosody(target), reference_pulses, anchors)
                if "cycles" in selected[0]:
                    cycles = np.stack([d["cycles"] for d in selected], axis=1)
                    if "modulation" in selected[0]:
                        return (*group, cycles, np.stack([d["modulation"] for d in selected], axis=1))
                    return (*group, cycles)
                return group
            return texts, real, scale, prosody(target), reference_pulses
        return texts, real, scale, prosody(target)
    return texts, real, scale


def game_scores(decoded, overrides):
    """Count errors on the actual game lines separately for each character."""
    n = len(decoded) // 4
    if not n or 4 * n != len(decoded):
        raise ValueError("Missing game readings")
    parts = [[r for r in decoded[i * n : i * n + n] if r["reference"] in overrides] for i in range(4)]
    keys = [r["reference"] for r in parts[0]]
    if not keys or any(keys != [r["reference"] for r in part] for part in parts):
        raise ValueError("Each speaker needs matching game dialogue")
    metrics = transcription_totals([r for part in parts for r in part], confidence=True)
    del metrics["predictions"]
    misses = [
        {"speaker": i, "reference": r["reference"], "asr": r["asr"], "edits": r["edits"]}
        for i, part in enumerate(parts)
        for r in part
        if r["edits"]
    ]
    return dict(
        metrics,
        readings=len(keys) * 4,
        misses=misses,
        perVoice=[sum(r["edits"] for r in part) for part in parts],
    )


def measure(
    meters,
    model,
    settings,
    selection,
    delivery="natural",
    details=False,
    tuning=None,
    player=None,
    overrides=None,
):
    texts, real, scale, *independent = selection
    n = len(texts)
    cues = [] if len(independent) > 2 else None
    choices = [] if details else None
    samples16, timings = samples(model, settings, texts, delivery, tuning, player, cues, choices, overrides)
    traces = [] if independent else None
    pulses = [] if len(independent) > 1 else None
    events = [[] for _ in range(4)]
    locking = [] if len(independent) > 3 else None

    def features(i, wave):
        anchors = (cues[i], events[i // n]) if cues else None
        return describe(wave, traces, pulses, anchors, locking)

    acoustic = np.stack([features(i, x) for i, x in enumerate(samples16) if i % n < real.shape[1]])
    acoustic = acoustic.reshape(4, real.shape[1], -1)
    quality = compare(real, acoustic, scale)
    # Always render fresh audio. Combining different voices can change
    # the identity test even when a single reading was an exact repeat.
    rows = meters.score(list(zip(texts * 4, samples16, strict=True)))
    mos = np.asarray([r[0] for r in rows]).reshape(4, n)
    ids = identities(np.stack([r[1] for r in rows]).reshape(4, n, -1))
    decoded = [r[2] for r in rows]
    errors = transcription_totals(decoded, confidence=True)
    del errors["predictions"]
    byspeaker = [sum(p["edits"] for p in decoded[k * n : (k + 1) * n]) for k in range(4)]
    errors["perVoice"] = byspeaker
    score = objective(float(mos.mean()), quality["gap"], errors, ids)
    result = {
        "settings": settings,
        "utility": score,
        "quality": quality,
        "mos": float(mos.mean()),
        "perVoice": mos.mean(1).tolist(),
        "words": errors,
        "identity": ids,
        "render": timings,
    }
    if overrides:
        result["dialogue"] = game_scores(decoded, overrides)
    if independent:
        extra = prosody(np.stack(traces).reshape(4, real.shape[1], -1))
        result["prosody"] = {"recorded": independent[0], "synthesized": extra}
    if cues:
        from beats import dynamics, emphasis

        result["beats"] = dynamics(independent[2], events)
        result["peaks"] = emphasis(independent[2], events)
    if locking is not None:
        from coherence import compare as compare_cycles

        measured = np.stack(locking).reshape(independent[3].shape)
        result["cycles"] = compare_cycles(independent[3], measured)
        if details:
            result["perCycle"] = measured.round(8).tolist()
    if len(independent) > 4:
        from modulation import compare as compare_rates
        from modulation import measure as envelope

        rates = np.stack([envelope(x) for i, x in enumerate(samples16) if i % n < real.shape[1]])
        rates = rates.reshape(independent[4].shape)
        result["modulation"] = compare_rates(independent[4], rates)
        if details:
            result["perModulation"] = rates.tolist()
    if pulses is not None:
        from breath_check import compare as compare_coupling

        heard = np.stack(pulses).reshape(4, real.shape[1], 4, 4)
        result["coupling"] = compare_coupling(independent[1], heard)
        if details:
            result["moments"] = heard.round(8).tolist()
    if details:
        usage = gesture_usage(choices)
        if usage:
            result["gestures"] = usage
        result.update(measurements=acoustic.tolist(), ratings=mos.tolist(), ctc=decoded)
    return result


def format_result(r):
    q = r["quality"]
    e = r["words"]
    i = r["identity"]
    return (
        f"score {r.get('merit', r['utility']):.3f} base {r['utility']:.3f} gap {q['gap']:.4f} UTMOS {r['mos']:.4f} "
        f"words {e['edits']}/{e['words']} chars {e['characterEdits']}/{e['letters']} "
        f"voices {i['hits']}/{i['trials']} margin {i['p05']:.3f} "
        f"RTF {r['render']['realtime']:.3f}"
    )
