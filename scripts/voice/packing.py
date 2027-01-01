"""Lossless byte rANS for the int8 acoustic filter, one table per network."""

from base64 import b64decode, b64encode
from collections import Counter
from itertools import accumulate

BITS = 12
TOTAL = 1 << BITS
LOWER = 1 << 23


def pack_filter(model):
    """Return a new filter dictionary. The uncompressed layers remain usable."""
    if "counts" in model:
        raise ValueError("The filter is already packed")
    out = {**model}
    layers = []
    for key in ("encoder", "decoder", "fine", "time", "expand", "head", "layers"):
        if key not in model:
            continue
        if key in ("time", "expand", "head"):
            layer = model[key].copy()
            out[key] = layer
            layers.append(layer)
        else:
            out[key] = [layer.copy() for layer in model[key]]
            layers.extend(out[key])
    blocks = [b64decode(row[-1], validate=True) for row in layers]
    if not blocks or not all(blocks):
        raise ValueError("Expected nonempty int8 layers")
    histogram = Counter(b"".join(blocks))
    n = sum(histogram.values())
    # Give every occurring byte at least one slot. Distribute the rest by
    # largest remainder with stable tie breaking in byte order.
    counts = [0] * 256
    remainders = []
    for symbol, mass in sorted(histogram.items()):
        q, r = divmod(mass * (TOTAL - len(histogram)), n)
        counts[symbol] = q + 1
        remainders.append((r, symbol))
    for _, symbol in sorted(remainders, reverse=True)[: TOTAL - sum(counts)]:
        counts[symbol] += 1
    assert sum(counts) == TOTAL
    start = list(accumulate(counts, initial=0))
    out["counts"] = counts
    for raw, row in zip(blocks, layers):
        state = LOWER
        stream = bytearray()
        for v in reversed(raw):
            freq = counts[v]
            while state >= freq * ((LOWER >> BITS) << 8):
                stream.append(state & 255)
                state >>= 8
            quotient, remainder = divmod(state, freq)
            state = (quotient << BITS) + remainder + start[v]
        payload = state.to_bytes(4, "big") + stream[::-1]
        row[-1] = [len(raw), b64encode(payload).decode()]
    return out


def pack_words(words):
    """Front-code adjacent spellings and their phone sequences independently."""
    import os

    alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_"
    tokens = words.split()
    if len(tokens) % 2 or not tokens:
        raise ValueError("Expected spelling and pronunciation pairs.")
    rows = []
    prev = last = ""
    for text, pron in zip(tokens[::2], tokens[1::2]):
        i = min(7, len(os.path.commonprefix((prev, text))))
        j = min(7, len(pron) - 1, len(os.path.commonprefix((last, pron))))
        # Always retain one phone, so whitespace still separates every pair.
        rows.extend((alphabet[i * 8 + j] + text[i:], pron[j:]))
        prev, last = text, pron
    return "~" + " ".join(rows)


def unpack_bytes(payload, counts=None):
    """Independently decode the JavaScript weight stream for verification."""
    if counts is None:
        return b64decode(payload, validate=True)
    if len(counts) != 256 or sum(counts) != TOTAL or min(counts) < 0:
        raise ValueError("Invalid rANS table")
    length, encoded = payload
    src = b64decode(encoded, validate=True)
    if not 0 < length <= 4194304 or len(src) < 4:
        raise ValueError("Invalid weight payload")
    offsets = list(accumulate(counts, initial=0))
    symbols = bytes(c for c, n in enumerate(counts) for _ in range(n))
    state, cursor = int.from_bytes(src[:4], "big"), 4
    out = bytearray()
    for _ in range(length):
        slot = state % TOTAL
        v = symbols[slot]
        out.append(v)
        state = (state // TOTAL) * counts[v] + slot - offsets[v]
        while state < LOWER:
            if cursor >= len(src):
                raise ValueError("Truncated rANS payload")
            state = 256 * state + src[cursor]
            cursor += 1
    if state != LOWER or cursor != len(src):
        raise ValueError("Incorrect rANS termination")
    return bytes(out)
