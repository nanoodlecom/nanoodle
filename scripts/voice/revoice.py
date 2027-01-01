"""Rebuild the excitation tracks with the exact candidate's ParticleGANs.

Reuse the aligned 5 ms acoustic plans and waveform targets. The phrase model
and pulse identity head must be unchanged. Only the excitation banks and their
strength change. Every 10 ms of synthesis overlaps two windows, so concatenate
complete phrases before taking short training examples.
"""

import argparse
import hashlib
import json
import struct
import subprocess
from pathlib import Path

import numpy as np
from naturalness import HOP
from scipy.ndimage import gaussian_filter1d
from stability import controls

MEAS = 74
BINS = 257
WIDTH = MEAS + 3 * HOP


def generate(args):
    src = (args.aligned / "index.json").read_bytes()
    info = json.loads(src)
    if info["width"] != WIDTH or "timbre" not in info:
        raise ValueError("Expected render_data.py with --profiles")
    voice = args.voice.read_bytes()
    model = json.loads(voice.decode().split("export const VOICE = ", 1)[1].strip()[:-1])
    tuning = model.get("tuning")
    if tuning is not None:
        from performance import check_tuning, model_settings

        check_tuning(tuning, model_settings(model))
    if not model["phonation"].get("periods") or not model.get("stability"):
        raise ValueError("Use linked periods and a fitted stability predictor")
    path = Path(__file__).with_name("excite.mjs")

    def run(mode, buf=b""):
        return subprocess.run(
            ["node", str(path), str(args.voice), mode], input=buf, stdout=subprocess.PIPE, check=True
        ).stdout

    profiles = json.loads(run("--profiles"))
    np.testing.assert_allclose(info["timbre"], profiles, atol=1.0e-5, rtol=0)
    settings = {"ripple": model["phonation"]["strength"], "mix": model["render"]["mix"]}
    settings.update(model.get("performance", {}))
    if tuning is not None:
        info["tuning"] = tuning
    elif "tuning" in info:
        del info["tuning"]
    out = args.out
    out.mkdir(exist_ok=False, parents=True)
    info.update(
        parent=hashlib.sha256(src).hexdigest(),
        voice=hashlib.sha256(voice).hexdigest(),
        performance=settings,
        emission="periods",
    )
    n = 2 * 4 * BINS
    for key in ("train", "dev"):
        old = np.memmap(args.aligned / (key + ".bin"), mode="r", dtype="<f2").reshape(-1, WIDTH)
        with (out / (key + ".bin")).open("xb") as file, (out / (key + "-breath.bin")).open("xb") as mix:
            start = 0
            for b in range(0, len(info[key]), args.batch):
                sizes = info[key][b : b + args.batch]
                content = []
                for speaker, length in sizes:
                    clip = old[start : start + length]
                    start += length
                    x = clip[:, :MEAS].astype("f")
                    # This is paired supervision with *measured* pitch, so
                    # only use the excitation responses from the regulator.
                    params = {**settings, **tuning[speaker]} if tuning is not None else settings
                    drive, breath, _ = controls(x, model["stability"], params)
                    mix.write(breath.astype("<f4").tobytes())
                    voice_level = gaussian_filter1d(x[:, 2], 0.85, radius=3, mode="reflect").clip(0, 1)
                    content.append(
                        struct.pack("<II", speaker, length)
                        + x[:, 0].tobytes()
                        + drive.astype("<f4").tobytes()
                        + voice_level.astype("<f4").tobytes()
                    )
                value = np.frombuffer(run("--voiced", b"".join(content)), dtype="<f4")
                new = old[start - sum(l for _, l in sizes) : start].copy()
                info["colour"] = value[:n].reshape(4, 2, BINS).tolist()
                off = n
                t = 0
                for speaker, length in sizes:
                    end = off + 2 * HOP * length
                    new[t : t + length, MEAS : MEAS + 2 * HOP] = (
                        value[off:end].reshape(2, length, HOP).transpose(1, 0, 2).reshape(length, -1)
                    )
                    off = end
                    t += length
                if off != len(value) or not np.isfinite(new).all():
                    raise ValueError("Corrupt paired samples")
                file.write(new.tobytes())
                if b % (args.batch * 4) == 0:
                    print(key, b + len(sizes), start, flush=True)
            assert start == len(old)
            print(key, "frames", start, flush=True)
    (out / "index.json").write_text(json.dumps(info, indent=2) + "\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("aligned", "voice", "out"):
        p.add_argument("--" + k, type=Path, required=True)
    p.add_argument("--batch", type=int, default=112)
    generate(p.parse_args())
