#!/usr/bin/env python3
"""Download the materials listed in vendor/texture/SOURCES.json and write the training file.

    python scripts/texture/build-data.py               # all 3,804: about 100 GB down, 3 GB kept in the cache
    python scripts/texture/build-data.py --limit 6     # the first 6 of each source, to try it

Each picture is a colour map, box-filtered to 512 x 512, and must match the hash in SOURCES.json (the hashes were made
with Pillow 13.0.0; another decoder may give other pixels). The output holds every picture at 512, 384 and 256 px,
their names and families, and how often to draw each: a family in proportion to the square root of its size, and
MatSynth's own blends and colour variants at half weight. Needs numpy, Pillow, pyarrow and fsspec. Pictures are
cached, so a stopped run carries on.
"""
import argparse
import hashlib
import io
import json
import sys
import time
import urllib.request
import zipfile
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import numpy as np
from PIL import Image

import matsynth

ROOT = Path(__file__).resolve().parents[2]
AGENT = matsynth.AGENT
Image.MAX_IMAGE_PIXELS = None  # some maps are 8192 px


def fetch(url, byte_range=None):
    headers = dict(AGENT, Range=byte_range) if byte_range else AGENT
    return urllib.request.urlopen(urllib.request.Request(url, headers=headers), timeout=60)


class RemoteFile(io.RawIOBase):
    """A file on a web server that zipfile can seek in, so only the colour map of an ambientCG zip is downloaded."""

    def __init__(self, url):
        with fetch(url, "bytes=-65536") as r:  # the zip's table of contents is at the end
            self.url, self.tail = r.geturl(), r.read()
            self.size, self.pos = int(r.headers["Content-Range"].rsplit("/", 1)[1]), 0

    def seekable(self):
        return True

    def seek(self, offset, whence=0):
        self.pos = offset + (0, self.pos, self.size)[whence]
        return self.pos

    def tell(self):
        return self.pos

    def read(self, n=-1):
        end = self.size if n < 0 else min(self.size, self.pos + n)
        start = self.size - len(self.tail)
        if end <= self.pos:
            return b""
        if self.pos >= start:
            data = self.tail[self.pos - start:end - start]
        else:
            with fetch(self.url, f"bytes={self.pos}-{end - 1}") as r:
                data = r.read()
        self.pos += len(data)
        return data


def colour_map(url):
    """The JPEG bytes behind a SOURCES.json address: the file itself, or the colour map inside a zip."""
    if not url.endswith(".zip"):
        with fetch(url) as r:
            return r.read()
    with zipfile.ZipFile(RemoteFile(url)) as z:
        return z.read(next(n for n in z.namelist() if n.endswith("_Color.jpg")))


def pixels(picture):
    """512 x 512 x 3, uint8. A long strip tiles, so it is first repeated to a square."""
    image = Image.open(io.BytesIO(picture)).convert("RGB")
    w, h = image.size
    if w != h:
        times = round(max(w, h) / min(w, h))
        image = Image.fromarray(np.tile(np.asarray(image), (1, times, 1) if h > w else (times, 1, 1)))
    return np.asarray(image.resize((512, 512), Image.BOX))


def matches(x, digest):
    return x.shape == (512, 512, 3) and hashlib.sha256(x.tobytes()).hexdigest().startswith(digest)


def keep(cache, row, picture):
    """None once the picture is in the cache, or what is wrong with it."""
    x = pixels(picture)
    if not matches(x, row[1]):
        return "the picture does not match its hash (the file changed, or your picture decoder differs)"
    part = cache / f"{row[0]}.part.npy"
    np.save(part, x)
    part.replace(cache / f"{row[0]}.npy")  # a stopped run leaves no half file
    return None


def single(cache, row, url):
    """One material that has its own address: {name: what went wrong, or None}"""
    for attempt in range(3):
        try:
            return {row[0]: keep(cache, row, colour_map(url))}
        except Exception as error:  # network trouble, a moved file, a changed zip
            reason = f"{type(error).__name__}: {error}"
            time.sleep(2 * attempt)
    return {row[0]: reason}


def shared(cache, name, rows):
    """The materials of one MatSynth file. rows: {place in the file: row of SOURCES.json}"""
    out = {row[0]: "not found in its file" for row in rows.values()}
    try:
        for place, picture in matsynth.pictures(name, rows):
            out[rows[place][0]] = keep(cache, rows[place], picture)
    except Exception as error:
        out = {k: v and f"{name}: {type(error).__name__}: {error}" for k, v in out.items()}
    return out


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--sources", type=Path, default=ROOT / "vendor/texture/SOURCES.json")
    ap.add_argument("--out", type=Path, default=Path("texture-runs/materials.npz"))
    ap.add_argument("--cache", type=Path, help="downloaded pictures (default: images/ beside --out)")
    ap.add_argument("--limit", type=int, help="only the first N of each source")
    ap.add_argument("--jobs", type=int, default=6, help="downloads at once")
    ap.add_argument("--allow-missing", action="store_true", help="write the file without the pictures that failed")
    args = ap.parse_args()
    cache = args.cache or args.out.parent / "images"
    cache.mkdir(parents=True, exist_ok=True)
    args.out.parent.mkdir(parents=True, exist_ok=True)

    wanted, jobs, files = [], [], {}
    for source in json.loads(args.sources.read_text())["sources"].values():
        for row in source["images"][:args.limit]:
            wanted.append((row, source.get("weight", 1)))
            saved = cache / f"{row[0]}.npy"
            if saved.exists() and matches(np.load(saved), row[1]):
                continue
            if "{file}" in source["url"]:  # row[4] is "file:place"
                name, place = row[4].split(":")
                files.setdefault(name, {})[int(place)] = row
            else:
                jobs.append((single, row, row[5] if len(row) > 5 else source["url"].replace("{id}", row[0])))
    jobs += [(shared, name, rows) for name, rows in files.items()]
    print(f"{len(wanted)} materials, {len(jobs)} downloads", flush=True)
    bad = {}
    with ThreadPoolExecutor(args.jobs) as pool:
        for i, result in enumerate(pool.map(lambda job: job[0](cache, *job[1:]), jobs), 1):
            for name, reason in result.items():
                if reason:
                    bad[name] = reason
                    print(f"{name}: {reason}", file=sys.stderr, flush=True)
            if i % 100 == 0 or i == len(jobs):
                print(f"{i} of {len(jobs)} downloads, {len(bad)} pictures failed", flush=True)
    good = [(row, share) for row, share in wanted if row[0] not in bad]
    if not good or bad and not args.allow_missing:
        sys.exit(f"{len(bad)} pictures failed; nothing written. Run again, or add --allow-missing.")

    big = np.stack([np.load(cache / f"{row[0]}.npy") for row, _ in good])
    family, share = np.array([row[2] for row, _ in good]), np.array([share for _, share in good], float)
    _, group = np.unique(family, return_inverse=True)
    weight = share / np.sqrt(np.bincount(group, share))[group]
    np.savez(args.out, x512=big, x384=np.stack([Image.fromarray(x).resize((384, 384), Image.LANCZOS) for x in big]),
             x256=np.stack([Image.fromarray(x).resize((256, 256), Image.BOX) for x in big]),
             weight=weight / weight.sum(), names=np.array([row[0] for row, _ in good]), family=family)
    print(f"wrote {args.out}: {len(good)} materials")


if __name__ == "__main__":
    main()
