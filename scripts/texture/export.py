#!/usr/bin/env python3
"""Pack a checkpoint from train.py into texture-net.json, the weights the browser loads.

    python scripts/texture/export.py texture-runs/tex.pt                    # into texture-runs/export/
    python scripts/texture/export.py texture-runs/tex.pt --install          # and into the repo, with its checks
    python scripts/texture/export.py texture-runs/tex.pt --sheets DIR       # every particle, to choose the shelf from

What ships is the live generator, as the recipe serves it, and the 1,024 particles listed in rows.json, chosen by eye
from the 20,000 that were trained (choose-rows.py). Matrices become int8 with one float32 scale per row, 127 steps
each way for the particle table and, for the generator, the most steps up to 53 that keep the text within 900,000
bytes (50 for the shipped weights). Then deflate and base64. With --install, PyTorch also draws
two pictures from the packed weights, with the module's own random numbers, so that scripts/check-texture.mjs can
tell whether the browser code still agrees with it. Needs torch and numpy (and Pillow for --sheets). Runs on a CPU.
"""
import argparse
import base64
import hashlib
import json
import math
import re
import sys
import zlib
from pathlib import Path

import numpy as np
import torch

from nets import Generator

ROOT = Path(__file__).resolve().parents[2]
LIMIT = 900_000
JOBS = [{"particle": 50, "seed": 1}, {"blend": [50, 906, .4], "seed": 7}]  # the pictures check-texture.mjs holds


def pack(weights, levels):
    """(file text, payload checksum, the weights as the browser will see them), with int8 rows of +-levels"""
    head, body, layout, seen = [], [], [], {}
    for name, v in weights.items():
        if v.ndim > 1:
            steps = 127 if name == "table" else levels
            column = (-1,) + (1,) * (v.ndim - 1)
            scale = v.abs().flatten(1).max(1)[0].clamp(min=1e-8) / steps
            q = (v / scale.view(column)).round().clamp(-steps, steps)
            head.append(scale.numpy().astype("<f4").tobytes())
            body.append(q.numpy().astype(np.int8).tobytes())
            seen[name] = q * scale.view(column)
        else:
            head.append(v.numpy().astype("<f4").tobytes())
            seen[name] = v
        layout.append([name, list(v.shape)])
    raw = b"".join(head + body)  # all floats first, so that the browser can view them in place

    def deflate(strategy):
        c = zlib.compressobj(9, zlib.DEFLATED, -15, 9, strategy)
        return c.compress(raw) + c.flush()

    packed = min((deflate(s) for s in (0, 1, 2)), key=len)
    rows, code = weights["table"].shape
    digest = hashlib.sha256(raw).hexdigest()
    text = json.dumps({
        "format": "nanoodle-texture-net-v1",
        "model": f"ParticleGAN: {rows} of 20,000 learned particles of {code} numbers, trained with ParticleGAN 0.19.1's "
                 "published recipe, unified_v21, for 200,000 steps in batches of 64.",
        "licence": "Weights trained only on the CC0-1.0 images listed in SOURCES.json",
        "encoding": f"little-endian float32 scales and biases, then int8 weights (at most {levels} steps per row, 127 "
                    "for the particle table), deflate-raw, base64",
        "sha256": digest, "bytes": len(raw), "layout": layout, "data": base64.b64encode(packed).decode(),
    }, separators=(",", ":")) + "\n"
    return text, digest, seen


def fit(weights):
    """pack() with as many steps as the size limit allows: (levels, text, checksum, weights as seen).

    Each new checkpoint compresses differently. Under 32 steps it gives up, and the caller reports the size.
    """
    for levels in range(53, 31, -1):
        packed = pack(weights, levels)
        if len(packed[0]) <= LIMIT:
            break
    return (levels, *packed)


def seeded(seed):
    """texture.mjs's random numbers: (the wave shift, a function returning the next n normal values)."""
    state, mask = seed & 0xFFFFFFFF, 0xFFFFFFFF

    def uniform():
        nonlocal state
        state = (state + 0x6D2B79F5) & mask
        t = ((state ^ state >> 15) * (1 | state)) & mask
        t = ((t + (((t ^ t >> 7) * (61 | t)) & mask)) & mask) ^ t
        return (t ^ t >> 14) / 4294967296

    shift = [uniform(), uniform()]

    def normal(n):
        a = np.empty(n + 1, np.float32)
        for i in range(0, n, 2):
            r, t = math.sqrt(-2 * math.log(1 - uniform())), 2 * math.pi * uniform()
            a[i], a[i + 1] = r * math.cos(t), r * math.sin(t)
        return torch.from_numpy(a[:n])

    return shift, normal


def noise_for(seed, cells):
    """The noise texture.mjs uses for one square picture of cells x cells (16 px each)."""
    shift, normal = seeded(seed)
    size = cells
    out = [torch.tensor([shift], dtype=torch.float32), normal(16 * size * size).view(1, 16, size, size)]
    for i in range(9):
        if i in (2, 4, 6, 8):
            size *= 2
        out.append(normal(size * size).view(1, 1, size, size))
    return out


def code_for(table, job):
    """The 32 numbers of a job, as code() in texture.mjs works them out."""
    if "blend" not in job:
        return table[job["particle"]]
    a, b, t = job["blend"]
    a, b = table[a], table[b]
    z = a * (1 - t) + b * t
    return z * (a.norm() * (1 - t) + b.norm() * t) / z.norm()  # keep the length, or middles turn grey


@torch.no_grad()
def draw(g, z, noise, cells):
    """RGB uint8 pictures, batch x side x side x 3."""
    x = g(z, cells, [n.expand(len(z), *n.shape[1:]) for n in noise])
    return ((x.permute(0, 2, 3, 1) + 1) * 127.5 + .5).floor().clamp(0, 255).byte().numpy()


def replace_once(text, pattern, new):
    text, n = re.subn(pattern, lambda m: m[1] + new + m[2], text)
    if n != 1:
        sys.exit(f"--install: expected one match for {pattern}, found {n}")
    return text


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("checkpoint", type=Path)
    ap.add_argument("--out", type=Path, help="folder (default: export/ beside the checkpoint)")
    ap.add_argument("--install", action="store_true",
                    help="write vendor/texture/texture-net.json, its checksum in texture.mjs and the check's pictures")
    ap.add_argument("--sheets", type=Path, metavar="DIR", help="also write contact sheets of every particle")
    args = ap.parse_args()

    saved = torch.load(args.checkpoint, map_location="cpu", weights_only=True)
    rows = json.loads(Path(__file__).with_name("rows.json").read_text())
    levels, text, digest, seen = fit({**{k: v.float() for k, v in saved["g"].items()}, "table": saved["codes"][rows].float()})
    table = seen.pop("table")
    g = Generator()
    g.load_state_dict(seen)

    out = args.out or args.checkpoint.parent / "export"
    out.mkdir(parents=True, exist_ok=True)
    (out / "texture-net.json").write_text(text)
    print(f"{out / 'texture-net.json'}: {len(text):,} bytes at {levels} steps per row, payload SHA-256 {digest}")
    if len(text) > LIMIT:
        print(f"over the limit of {LIMIT:,} bytes that check-texture.mjs enforces")

    if args.sheets:
        from PIL import Image, ImageDraw
        args.sheets.mkdir(parents=True, exist_ok=True)
        noise = noise_for(1, 8)  # 128 px with seed 1, as the shelf draws them
        for start in range(0, len(table), 256):
            sheet = Image.new("RGB", (16 * 130, 16 * 142))
            pen = ImageDraw.Draw(sheet)
            for first in range(start, min(start + 256, len(table)), 32):
                for i, picture in enumerate(draw(g, table[first:first + 32], noise, 8), first):
                    x, y = (i - start) % 16 * 130, (i - start) // 16 * 142
                    sheet.paste(Image.fromarray(picture), (x, y + 12))
                    pen.text((x + 1, y), str(i), fill=(255, 255, 255))
            sheet.save(args.sheets / f"particles-{start:04}.png")
        print(f"sheets of all {len(table)} particles are in {args.sheets}")

    if args.install:  # last, so that a refusal here still leaves the file and the sheets
        if len(text) > LIMIT:
            sys.exit("--install: nothing changed")
        module, check = ROOT / "vendor/texture/texture.mjs", ROOT / "scripts/check-texture.mjs"
        new_module = replace_once(module.read_text(), r'(WEIGHTS_SHA256 = ")[0-9a-f]{64}(")', digest)
        new_check = check.read_text()
        for job in JOBS:
            rgb = draw(g, code_for(table, job)[None], noise_for(job["seed"], 2), 2)[0]
            new_check = replace_once(new_check, rf'(job: {re.escape(json.dumps(job))}, rgb: ")[A-Za-z0-9+/=]*(")',
                                     base64.b64encode(rgb.tobytes()).decode())
        (ROOT / "vendor/texture/texture-net.json").write_text(text)
        module.write_text(new_module)
        check.write_text(new_check)
        print("installed. For new weights, choose the shelf again: see vendor/texture/README.md")


if __name__ == "__main__":
    main()
