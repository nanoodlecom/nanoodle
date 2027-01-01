"""Derive reproducible natural-speech targets on four matching ARCTIC readings."""

import argparse
import hashlib
import json
import re
from concurrent.futures import ProcessPoolExecutor
from pathlib import Path

import numpy as np
from corpus import read_samples, split
from naturalness import KEYS, compare, describe, scales

NAMES = ("slt", "bdl", "clb", "rms")


def sha(blob):
    return hashlib.sha256(blob).hexdigest()


def aligned(root, part):
    byreader = []
    for name in NAMES:
        folder = root / f"cmu_us_{name}_arctic"
        prompts = re.findall(r'\(\s*(\w+)\s+"(.*)"\s*\)', (folder / "etc/txt.done.data").read_text("latin1"))
        entries = {}
        for stem, raw in prompts:
            text = " ".join(raw.split())
            path = folder / "wav" / (stem + ".wav")
            if split(text) != part or not (4 <= len(text.split()) <= 12) or not path.is_file():
                continue
            if re.search(r"[^a-zA-Z ',.?!-]", text):
                continue
            entries[text] = path
        byreader.append(entries)
    common = set.intersection(*(set(m) for m in byreader))
    return [(text, [m[text] for m in byreader]) for text in sorted(common, key=lambda s: sha(s.encode()))]


def measure(pair, profiles=False, coupling=False, lexicon=None, cycles=False, modulation=False):
    text, paths = pair
    labels = []
    if lexicon is not None:
        from beats import annotate

        labels = [annotate(text, path, lexicon) for path in paths]
    nuclei = []
    try:
        traces = [] if profiles else None
        pulses = [] if coupling else None
        locking = [] if cycles else None
        clips = [read_samples(path) for path in paths]
        rows = [
            describe(wave, traces, pulses, (labels[j][0], nuclei) if labels else None, locking).tolist()
            for j, wave in enumerate(clips)
        ]
    except ValueError:
        return None
    row = {"text": text, "measurements": rows, "audio": [sha(p.read_bytes()) for p in paths]}
    if labels:
        row["nuclei"] = nuclei
        row["labels"] = [h for _, h in labels]
    if cycles:
        row["cycles"] = np.asarray(locking).round(8).tolist()
    if modulation:
        from modulation import measure as rates

        row["modulation"] = [rates(x).tolist() for x in clips]
    if profiles:
        row["traces"] = np.asarray(traces).tolist()
    if coupling:
        row["coupling"] = np.asarray(pulses).round(8).tolist()
    return row


def build(a):
    from functools import partial

    if a.split == "test" and not a.calibration:
        raise ValueError("Use the development scale for a test comparison")
    rows = aligned(a.recordings, a.split)
    lexicon = None
    if a.modulation and not a.cycles:
        raise ValueError("--modulation needs the --cycles calibration")
    if a.cycles and not a.beats:
        raise ValueError("--cycles needs the --beats calibration")
    if a.beats:
        from phrases import read_lexicon

        # Only send words in this partition to each process.
        vocabulary = {w for text, _ in rows for w in re.findall("[a-z]+(?:'[a-z]+)*", text.lower())}
        lexicon = {k: v for k, v in read_lexicon(a.beats).items() if k in vocabulary}
        a.coupling = True
    with ProcessPoolExecutor(a.jobs) as pool:
        data = [
            r
            for r in pool.map(
                partial(
                    measure,
                    profiles=a.profiles or a.coupling,
                    coupling=a.coupling,
                    lexicon=lexicon,
                    cycles=a.cycles,
                    modulation=a.modulation,
                ),
                rows,
            )
            if r
        ]
    if len(data) < 32:
        raise ValueError(f"Only {len(data)} suitable matched prompts")
    x = np.stack([d["measurements"] for d in data], axis=1)
    if a.split == "dev":
        scale = scales(x)
    else:
        ref = json.loads(a.calibration.read_bytes())
        if (
            ref["split"] != "dev"
            or ref["keys"] != KEYS
            or ref["readers"] != list(NAMES)
            or {d["text"] for d in data} & {d["text"] for d in ref["items"]}
        ):
            raise ValueError("Separate calibration and audit prompts")
        scale = np.array(ref["scale"])
    assert compare(x, x, scale)["gap"] == 0.0
    info = {
        "version": 1,
        "readers": NAMES,
        "split": a.split,
        "keys": KEYS,
        "scale": scale.tolist(),
        "items": data,
    }
    if a.beats:
        info["lexicon"] = sha(a.beats.read_bytes())
    print(a.split, len(data), "common prompts across", len(NAMES), "readers")
    print("Scale", np.round(scale, 3))
    output = json.dumps(info, allow_nan=False, separators=(",", ":")) + "\n"
    a.out.parent.mkdir(exist_ok=True, parents=True)
    with a.out.open("x") as f:
        f.write(output)
    print("Calibration digest", sha(output.encode()))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--recordings", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument(
        "--beats", type=Path, metavar="CMUDICT", help="Include vowel events and pulse measurements"
    )
    p.add_argument("--modulation", action="store_true", help="Include acoustic envelope changes at six rates")
    p.add_argument("--cycles", action="store_true", help="Include frequency-dependent cycle dynamics")
    p.add_argument(
        "--coupling", action="store_true", help="Include pitch diagnostics and subband pulse energy moments"
    )
    p.add_argument("--profiles", action="store_true", help="Include independent pitch dynamics diagnostics")
    p.add_argument("--jobs", type=int, default=4)
    p.add_argument("--split", choices=["dev", "test"], default="dev")
    p.add_argument("--calibration", type=Path)
    build(p.parse_args())
