"""Score, tune and audition an exported four-voice Network on CPU or CUDA.

Only the meters subcommand with --download needs network access. The default
reference contains measurements of CMU ARCTIC speech. No recordings, training
GPU, or text-to-speech service are used. Supply only your own trusted engine.
"""

import argparse
import hashlib
import json
import os
import subprocess
import sys
import wave
from pathlib import Path
from tempfile import TemporaryDirectory

from performance import AXES, FILTER_AXES, blend, check_settings, check_tuning, model_settings, shared_axes

HERE = Path(__file__).resolve().parent
LAB = HERE.parents[2]
MARK = "export const VOICE = "
PROFILES = ("bright", "warm", "clear", "deep")
DEFAULT = HERE.parents[1] / "vendor" / "face" / "voice.mjs"
if not DEFAULT.exists():
    DEFAULT = LAB / "bank" / "studio" / "voice.mjs"
REFERENCE = HERE / "calibration-dev.json"
METER_DIR = Path(os.getenv("XDG_CACHE_HOME") or Path.home() / ".cache") / "nanoodle" / "voice-meters"


def dump(value):
    return json.dumps(value, separators=(",", ":"), allow_nan=False)


def exported(path):
    """The lab reads the JSON constant as data. Never import a submitted script."""
    src = path.read_bytes()
    prefix, ok, body = src.decode("utf8").partition(MARK)
    body = body.strip()
    if (
        not ok
        or not body.endswith(";")
        or not all(not line.strip() or line.strip().startswith("//") for line in prefix.splitlines())
    ):
        raise ValueError("Use a plain Nanoodle voice.mjs export")
    data = json.loads(body[:-1])
    if data.get("hz") != 16000 or data.get("profiles") != list(PROFILES):
        raise ValueError("Expected the four 16 kHz voices in their original order")
    settings = model_settings(data)
    if "tuning" in data:
        check_tuning(data["tuning"], settings)
    for key in ("pulses", "fricatives", "delivery"):
        if not data.get(key, {}).get("layers"):
            raise ValueError("Missing ParticleGAN generator " + key)
    return data, hashlib.sha256(src).hexdigest()


def voice_file(path):
    return path / "voice.mjs" if path.is_dir() else path


def copy_to_bank(base, name, source):
    dest = base / name
    dest.mkdir()
    data, sha = exported(source)
    # Emit only the JSON we just parsed, including the original license notice.
    (dest / "voice.mjs").write_text(MARK + dump(data) + ";\n", encoding="utf-8")
    return {
        "sourceSha256": sha,
        "preparedSha256": hashlib.sha256((dest / "voice.mjs").read_bytes()).hexdigest(),
    }


def changed(model, controls):
    available = model_settings(model)
    if isinstance(controls, list):
        check_tuning(controls, available)
        return dict(model, tuning=controls)
    check_settings(controls, available)
    return dict(model, performance={**model.get("performance", {}), **controls})


def apply(base, controls, out):
    """Apply bounded controls. Leave every generator and embedded prior intact."""
    model, sha = exported(base)
    if isinstance(controls, dict) and "voice" in controls:
        if controls["voice"] != sha or "controls" not in controls:
            raise ValueError("These listening choices belong to another model")
        controls = controls["controls"]
    revised = changed(model, controls)
    return save_voice(revised, out)


def save_voice(revised, out):
    content = (
        "// Local voice. All embedded model credits and licenses apply.\n" + MARK + dump(revised) + ";\n"
    )
    with out.open("x", encoding="utf-8", newline="\n") as f:
        f.write(content)
    return hashlib.sha256(content.encode()).hexdigest()


def script(name, *args):
    subprocess.run([sys.executable, "-u", str(HERE / (name + ".py")), *map(str, args)], check=True)


def meters(a):
    from meters import PRIMARY, obtain, verify

    for filename, (remote, expected) in PRIMARY.items():
        dest = a.meters / filename
        if getattr(a, "download", False):
            obtain(dest, remote, expected)
        else:
            verify(dest, expected)
        print("Verified", filename, expected, flush=True)


def audition(a, base):
    """Render in the Game player. Only Node and the Python standard library are required."""
    if not 1 <= len(a.line.strip()) <= 256 or not 75 <= a.pace <= 125:
        raise ValueError("Use 1 to 256 characters and a pace from 75 to 125")
    path = base / "input" / "voice.mjs"
    request = {
        "texts": [a.line],
        "delivery": a.delivery,
        "pace": a.pace,
        "parameters": {},
        "take": a.take,
        "cues": True,
        "logTakes": True,
        "pronunciations": "\n".join(a.pronounce),
    }
    header, pcm = subprocess.run(
        ["node", HERE / "reading.mjs", path],
        input=dump(request).encode(),
        stdout=subprocess.PIPE,
        check=True,
        timeout=60,
    ).stdout.split(b"\n", 1)
    entries = json.loads(header)
    if sum(entry[0] * 2 for entry in entries) != len(pcm) or [r[2]["speaker"] for r in entries] != list(
        PROFILES
    ):
        raise ValueError("Unexpected audio size or speaker order")
    info = {
        "line": a.line,
        "hz": 16000,
        "pace": a.pace,
        "delivery": a.delivery,
        "take": a.take,
        "pronunciations": a.pronounce,
        "pcm": hashlib.sha256(pcm).hexdigest(),
        "takes": [],
    }
    a.out.mkdir(parents=True, exist_ok=False)
    offset = 0
    for size, _, cues, rows in entries:
        name = cues["speaker"] + ".wav"
        end = offset + size * 2
        with wave.open(str(a.out / name), "wb") as w:
            w.setparams((1, 2, 16000, 0, "NONE", "NONE"))
            w.writeframes(pcm[offset:end])
        info["takes"].append(dict(file=name, samples=size, rows=rows, **cues))
        offset = end
    (a.out / "timings.json").write_text(json.dumps(info, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    print("Four WAVs and word, phone and mouth timings", a.out, info["pcm"])


def controls(path):
    """Control ranges, effective values per voice and legal search scopes."""
    model, _ = exported(path)
    base = model_settings(model)
    tuning = model.get("tuning")
    shared = shared_axes(base, tuning)
    cast = FILTER_AXES.intersection(base)
    rows = tuning if tuning is not None else [{} for _ in PROFILES]
    return {
        k: {
            "step": AXES[k][0],
            "minimum": AXES[k][1],
            "maximum": AXES[k][2],
            "scopes": [mode for mode, axes in (("shared", shared), ("cast", cast)) if k in axes],
            "values": {name: row.get(k, base[k]) for name, row in zip(PROFILES, rows, strict=True)},
        }
        for k in sorted(base)
    }


def prove(out, delivery):
    """Re-render the exported winner using its own tuning on both training folds."""
    from readings import samples

    report = json.loads((out / "result.json").read_bytes())
    for key in ("winner", "confirmed"):
        row = report[key]
        lines = report["texts"][row["fold"]]
        _, timing = samples(out / "voice.mjs", {}, lines, delivery, overrides=report.get("overrides"))
        if timing["pcm"] != row["render"]["pcm"]:
            raise ArithmeticError("Export and measured samples differ on " + row["fold"])
        print("Matched", key, 4 * len(lines), "readings", timing["pcm"], flush=True)


def evaluate(a, base, seen):
    meters(a)
    core = (
        "--meters",
        a.meters,
        "--identity",
        a.meters / "wespeaker.onnx",
        "--jobs",
        a.jobs,
        "--reference",
        a.reference,
        "--out",
        a.out,
        "--meter-device",
        a.meter_device,
    )
    if a.dialogue:
        core = (*core, "--dialogue", a.dialogue)
    if a.no_meter_cache:
        core = (*core, "--no-meter-cache")
    if a.resume_from:
        core = (*core, "--resume-from", a.resume_from)
    if a.command == "score":
        models = [{"name": key, "model": key} for key in seen]
        manifest = base / "list.json"
        manifest.write_text(dump(models))
        script(
            "hillclimb",
            *core,
            "--bank",
            base,
            "--fold",
            a.fold,
            "--details",
            "--delivery",
            a.delivery,
            "--compare",
            manifest,
        )
    else:
        path = base / "input" / "voice.mjs"
        model, _ = exported(path)
        params = model_settings(model)
        options = (
            *core,
            "--rounds",
            a.rounds,
            "--step",
            a.step,
            "--expression",
            a.expression,
            "--coupling",
            a.coupling,
            "--beats",
            a.beats,
            "--peaks",
            a.peaks,
            "--clarity",
            a.clarity,
        )
        if a.modulation:
            options = (*options, "--modulation", a.modulation)
        if a.cycles:
            options = (*options, "--cycles", a.cycles)
        if a.scope == "cast":
            names = (FILTER_AXES & set(params)) if a.axes is None else set(a.axes)
            if not names or names - (FILTER_AXES & set(params)):
                raise ValueError("Choose supported per-voice controls")
            script(
                "cast_search", *options, "--model", path, "--axes", *sorted(names), "--shortlist", a.shortlist
            )
            controls = "tuning.json"
        else:
            available = shared_axes(params, model.get("tuning"))
            names = available if a.axes is None else set(a.axes)
            if not names or names - available:
                raise ValueError("Choose shared controls from " + ", ".join(sorted(available)))
            fixed = sorted(set(params) - names)
            script(
                "hillclimb",
                *options,
                "--bank",
                base,
                "--model",
                "input",
                "--balanced",
                "--fold",
                "first",
                "--promote",
                "second",
                "--shortlist",
                a.shortlist,
                "--preserve",
                "pulses",
                "intonation",
                "rhythm",
                "articulation",
                "resonance",
                *(["--fixed", *fixed] if fixed else []),
            )
            controls = "settings.json"
        sha = apply(path, json.loads((a.out / controls).read_bytes()), a.out / "voice.mjs")
        prove(a.out, "natural")
        print("Verified voice.mjs", sha)
    from reporting import write

    write(a.out, a.reference)
    (a.out / "inputs.json").write_text(json.dumps(seen, indent=2) + "\n")


def contrasts(a, base, seen):
    """Compare both spellings on each of the two recordings of a minimal pair."""
    a.out.mkdir(parents=True)
    report = a.out / "result.json"
    script(
        "endings",
        "--bank",
        base,
        "--meters",
        a.meters,
        "--part",
        a.part,
        "--suite",
        a.suite,
        "--meter-device",
        a.meter_device,
        "--delivery",
        a.delivery,
        "--models",
        *seen,
        "--out",
        report,
    )
    from reporting import contrasts_table

    data = json.loads(report.read_bytes())
    (a.out / "report.md").write_text(contrasts_table(data), encoding="utf-8")
    (a.out / "inputs.json").write_text(json.dumps(seen, indent=2) + "\n")


def main():
    p = argparse.ArgumentParser(description=__doc__)
    actions = p.add_subparsers(dest="command", required=True)
    for name, helptext in (
        ("meters", "Verify pinned offline evaluators, optionally fetch them"),
        ("blend", "Move the four voices toward another export's settings, keeping the original networks"),
        ("contrasts", "Check if a recognizer can tell apart word endings in pairs of readings"),
        ("controls", "List searchable controls, ranges and current values as JSON"),
        ("score", "Measure one or more voices on the same fixed set"),
        ("climb", "Search on two disjoint sets and recheck the exported voice"),
        ("apply", "Apply saved shared or per-speaker settings or listening choices"),
        ("audition", "Save four WAV files and the matching words, phones and mouth cues"),
    ):
        cmd = actions.add_parser(name, help=helptext)
        if name != "meters":
            cmd.add_argument("--model", type=Path, default=DEFAULT, help="Input voice.mjs or its directory")
        if name not in {"meters", "controls"}:
            cmd.add_argument(
                "--out", type=Path, required=True, help="New file for apply or blend, new directory otherwise"
            )
        if name == "blend":
            cmd.add_argument("other", type=Path)
            cmd.add_argument(
                "--fraction",
                type=float,
                default=0.5,
                help="0 keeps the starting settings, 1 uses the other settings",
            )
        if name in {"score", "climb", "meters", "contrasts"}:
            cmd.add_argument("--meters", type=Path, default=METER_DIR)
        if name in {"score", "climb"}:
            cmd.add_argument("--reference", type=Path, default=REFERENCE)
            cmd.add_argument(
                "--dialogue",
                type=Path,
                help="Use your own dialogue with the matched recordings on development folds",
            )
        if name in {"score", "climb", "contrasts"}:
            cmd.add_argument(
                "--meter-device",
                choices=("cpu", "cuda"),
                default="cpu",
                help="Use CUDA for the three ONNX speech evaluators if installed",
            )
        if name in {"score", "climb"}:
            cmd.add_argument(
                "--no-meter-cache", action="store_true", help="Recompute scores for identical clips"
            )
            cmd.add_argument("--jobs", type=int, default=2)
            cmd.add_argument(
                "--resume-from",
                type=Path,
                help="Reuse the matching prefix of an earlier run in a fresh output directory",
            )
        if name in {"score", "audition", "contrasts"}:
            cmd.add_argument("--delivery", choices=("natural", "upbeat", "gentle"), default="natural")
        if name == "meters":
            cmd.add_argument("--download", action="store_true")
        if name == "contrasts":
            cmd.add_argument("--suite", choices=("endings", "stops"), default="endings")
            cmd.add_argument("--part", choices=("dev", "check"), default="dev")
        if name in {"score", "contrasts"}:
            cmd.add_argument(
                "--also", type=Path, nargs="+", default=[], help="Other voices for this same engine"
            )
        if name == "score":
            cmd.add_argument(
                "--fold",
                choices=("fold0", "first", "second", "training", "qualification", "confirmation", "audit"),
                default="qualification",
            )
        if name == "apply":
            cmd.add_argument("settings", type=Path)
        if name == "climb":
            cmd.add_argument("--expression", type=float, default=2.1, help="Pitch and emphasis cost")
            cmd.add_argument("--coupling", type=float, default=30.0, help="Pulse energy cost")
            cmd.add_argument(
                "--peaks", type=float, default=0.0, help="Optional cost on word emphasis compared with speech"
            )
            cmd.add_argument(
                "--beats", type=float, default=10.0, help="Cost of changes between matching vowel pairs"
            )
            cmd.add_argument(
                "--clarity", type=float, default=27.0, help="Transcript cost in points per nat per letter"
            )
            cmd.add_argument(
                "--shortlist",
                type=int,
                default=6,
                help="Candidates on the second set, per voice in cast mode",
            )
            cmd.add_argument(
                "--modulation",
                type=float,
                default=0.0,
                help="Optional penalty on the rate of changes in volume",
            )
            cmd.add_argument(
                "--cycles",
                type=float,
                default=0.0,
                help="Optional cycle-dynamics penalty with a --cycles calibration",
            )
            cmd.add_argument("--scope", choices=("shared", "cast"), default="shared")
            cmd.add_argument("--rounds", type=int, default=2)
            cmd.add_argument("--step", type=float, default=0.83)
            cmd.add_argument("--axes", nargs="+", help="Only move these controls, e.g. melody stress timing")
        if name == "audition":
            cmd.add_argument("line")
            cmd.add_argument(
                "--take",
                type=int,
                choices=(1, 2, 3, 4),
                default=1,
                help="Select an alternate ParticleGAN delivery",
            )
            cmd.add_argument("--pace", type=int, default=100, help="Game pace from 75 to 125")
            cmd.add_argument(
                "--pronounce",
                action="append",
                default=[],
                help='Game pronunciation, e.g. "Nyx = nicks" (repeatable)',
            )
    a = p.parse_args()
    if a.command == "meters":
        meters(a)
        return
    if a.command == "controls":
        print(json.dumps(controls(voice_file(a.model)), indent=2, allow_nan=False))
        return
    if a.out.exists():
        raise FileExistsError("Choose a fresh output path")
    model = voice_file(a.model)
    if a.command == "blend":
        left = exported(model)[0]
        point, tuning = blend(left, exported(voice_file(a.other))[0], a.fraction)
        output = dict(left, performance=point, tuning=tuning)
        print("Saved", a.out, save_voice(output, a.out))
        return
    if a.command == "apply":
        print("Saved", a.out, apply(model, json.loads(a.settings.read_bytes()), a.out))
        return
    os.environ.setdefault("NANOODLE_JS", str(LAB / "nanoodle-js"))
    face = HERE.parent / "face"
    sys.path.insert(0, str(face))
    os.environ["PYTHONPATH"] = os.pathsep.join([str(face), *filter(None, [os.environ.get("PYTHONPATH")])])
    for key in ("OPENBLAS_NUM_THREADS", "OMP_NUM_THREADS", "MKL_NUM_THREADS"):
        os.environ[key] = "1"
    with TemporaryDirectory() as folder:
        base = Path(folder)
        seen = {"input": copy_to_bank(base, "input", model)}
        for j, item in enumerate(getattr(a, "also", []), 1):
            label = f"other{j}"
            seen[label] = copy_to_bank(base, label, voice_file(item))
        if a.command == "audition":
            audition(a, base)
        elif a.command == "contrasts":
            contrasts(a, base, seen)
        else:
            evaluate(a, base, seen)


if __name__ == "__main__":
    main()
