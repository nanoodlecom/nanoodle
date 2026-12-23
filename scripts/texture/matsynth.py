"""Colour maps from the MatSynth data set on Hugging Face, without downloading its 439 files whole.

Each parquet file holds about 13 materials with all their maps. The colour maps sit together in one compressed page of
about 200 MB, and only that page is fetched. Needs pyarrow and fsspec.
"""
import time
import urllib.request

import fsspec
import pyarrow
import pyarrow.parquet

BASE = "https://huggingface.co/datasets/gvecchio/MatSynth/resolve/main/data/"
AGENT = {"User-Agent": "texture-data-builder/1.0"}


def fetch(url, start, size):
    for attempt in range(4):
        try:
            request = urllib.request.Request(url, headers=dict(AGENT, Range=f"bytes={start}-{start + size - 1}"))
            with urllib.request.urlopen(request, timeout=90) as r:
                return r.read()
        except OSError as error:
            last = error
            time.sleep(1.5 * (attempt + 1))
    raise last


class Compact:
    """Just enough of Thrift's compact protocol to read a parquet page header."""

    def __init__(self, data):
        self.data, self.at = data, 0

    def varint(self):
        value = shift = 0
        while True:
            byte = self.data[self.at]
            self.at += 1
            value |= (byte & 127) << shift
            shift += 7
            if byte < 128:
                return value

    def integer(self):
        v = self.varint()
        return (v >> 1) ^ -(v & 1)

    def value(self, kind):
        if kind in (1, 2):  # true, false
            return kind == 1
        if kind in (4, 5, 6):  # 16, 32 and 64 bit integers
            return self.integer()
        if kind == 12:
            return self.struct()
        if kind in (9, 10):  # list, set
            byte = self.data[self.at]
            self.at += 1
            for _ in range(self.varint() if byte >> 4 == 15 else byte >> 4):
                self.value(byte & 15)
        elif kind in (3, 7, 8):  # byte, double, bytes
            self.at += {3: 1, 7: 8}.get(kind) or self.varint()
        else:
            raise ValueError(f"unknown Thrift type {kind}")

    def struct(self):
        fields, number = {}, 0
        while True:
            byte = self.data[self.at]
            self.at += 1
            if not byte:
                return fields
            number = number + (byte >> 4) if byte >> 4 else self.integer()
            fields[number] = self.value(byte & 15)


def pictures(name, rows):
    """Yields (row, PNG bytes) for the wanted rows of one parquet file, such as train-00000-of-00431."""
    url = f"{BASE}{name}.parquet"
    with fsspec.filesystem("https").open(url, block_size=2 ** 18) as f:
        group = pyarrow.parquet.ParquetFile(f).metadata.row_group(0)
    column = next(c for c in map(group.column, range(group.num_columns)) if c.path_in_schema == "basecolor.bytes")
    start = column.dictionary_page_offset
    head = Compact(fetch(url, start, 256))
    fields = head.struct()  # 1 kind, 2 unpacked size, 3 packed size, 7 dictionary header
    if fields[1] != 2 or column.compression != "SNAPPY" or fields[7][1] != column.num_values:
        raise ValueError(f"{name}: the pictures are not stored one after another in one Snappy page")
    page = pyarrow.Codec("snappy").decompress(fetch(url, start + head.at, fields[3]), fields[2], asbytes=True)
    at = 0
    for row in range(max(rows) + 1):  # each picture follows its length
        size = int.from_bytes(page[at:at + 4], "little")
        if row in rows:
            yield row, page[at + 4:at + 4 + size]
        at += 4 + size
