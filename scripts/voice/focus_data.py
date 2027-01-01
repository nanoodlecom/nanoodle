"""Measure targets for the 5 ms acoustic refiner, using the paired recordings.
No raw recordings or analysis frames are used at playback.
"""

import argparse
import hashlib
import json
from pathlib import Path

import numpy as np
from corpus import split
from phrases import CHARACTERS, learn_one, read_lexicon
from render_data import MEAS, WIDTH
from scipy.ndimage import gaussian_filter1d


def targets(args):
    original = (args.aligned / "index.json").read_bytes()
    index = json.loads(original)
    lex = read_lexicon(args.lexicon)
    assert index["speakers"] == list(CHARACTERS) and index["width"] == WIDTH
    args.out.mkdir(parents=True, exist_ok=False)
    parts = ["train", "dev"]
    bypart = {
        k: np.memmap(args.aligned / (k + ".bin"), mode="r", dtype="<f2").reshape(-1, WIDTH) for k in parts
    }
    info = {"format": 1, "alignment": hashlib.sha256(original).hexdigest(), "width": MEAS}
    cursor = {k: 0 for k in parts}
    start = {k: 0 for k in parts}
    with (args.out / "train.bin").open("xb") as train, (args.out / "dev.bin").open("xb") as dev:
        files = {"train": train, "dev": dev}
        for who, name in enumerate(CHARACTERS):
            for path in sorted((args.data / name).glob("*.npz")):
                with np.load(path, allow_pickle=False) as entry:
                    key = split(str(entry["prompt"]))
                    if key not in files or learn_one(entry, who, lex, with_times=True) is None:
                        continue
                    f = entry["features"]
                speaker, length = index[key][cursor[key]]
                assert speaker == who and length <= len(f)
                f = f[:length]
                raw = f[:, 0]
                voiced = np.flatnonzero(raw > 65)
                pitch = np.interp(np.arange(length), voiced, raw[voiced])
                ref = gaussian_filter1d(pitch, 2.4).clip(70, 360).astype("f")
                offset = start[key]
                paired = bypart[key][offset : offset + length, 0]
                assert np.max(abs(paired - ref)) < 0.135, path
                # Preserve the fine detail of the measured spectrum. Silence is
                # gentle at -80 dB, a lower bound for the auxiliary regression.
                target = np.column_stack(
                    [ref, f[:, 1].clip(-9.2, 0), raw > 65, f[:, 2:9].clip(0, 1), f[:, 9:].clip(-11, 2)]
                ).astype("<f2")
                assert target.shape == (length, MEAS) and np.isfinite(target).all()
                target.tofile(files[key])
                start[key] += length
                cursor[key] += 1
            print(name, cursor, start, flush=True)
    for key in parts:
        assert start[key] == len(bypart[key]) and cursor[key] == len(index[key])
        info[key] = start[key]
    (args.out / "index.json").write_text(json.dumps(info, indent=2) + "\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("aligned", "data", "lexicon", "out"):
        p.add_argument("--" + k, type=Path, required=True)
    targets(p.parse_args())
