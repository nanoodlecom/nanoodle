"""Resume interrupted measurements without mutating the original run.

A replay consumes an ordered prefix of complete trials. Every proposed
experiment must match the previous key, including its prompt fold. Recompute
all rankings and guard decisions in order, even on a fully cached run.
"""

import hashlib
import json
from concurrent.futures import Future


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), allow_nan=False)


def fingerprint(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


class Journal:
    def __init__(self, dest, context, source=None):
        signature = {"version": 1, "context": fingerprint(context)}
        self.count = 0
        self.used = 0
        self.source = source
        self.dest = dest
        if source is not None:
            prior = json.loads((source / "context.json").read_bytes())
            if prior != signature:
                raise ValueError(
                    "The saved trials require the same voice, player, meters, prompts, "
                    "scorer versions, objective and search settings"
                )
            if dest.resolve() == source.resolve():
                raise ValueError("Resume into a fresh output directory")
        dest.mkdir(parents=True, exist_ok=False)
        (dest / "context.json").write_text(canonical(signature) + "\n")

    def __enter__(self):
        self.inputs = None
        self.file = (self.dest / "trials.jsonl").open("x", encoding="utf8", newline="\n")
        if self.source is not None:
            try:
                self.inputs = (self.source / "trials.jsonl").open("rb")
            except Exception:
                self.file.close()
                raise
        return self

    def __exit__(self, kind, value, traceback):
        self.file.close()
        if self.inputs is not None:
            with self.inputs:
                if kind is None and self._next() is not None:
                    raise ValueError(
                        "The saved run contains more trials. Use at least the previous round count"
                    )

    def _next(self):
        if self.inputs is None:
            return None
        line = self.inputs.readline()
        # A torn final write isn't a committed observation. Evaluate it again.
        if not line.endswith(b"\n"):
            return None
        row = json.loads(line)
        checksum = row.pop("trialDigest", None)
        if checksum != fingerprint(row) or row.get("index") != self.used:
            raise ValueError(f"Damaged or out-of-order measurement at index {self.used}")
        return row

    def submit(self, expectation, pool, fn, *args):
        row = self._next()
        if row is None:
            return pool.submit(fn, *args)
        for key, value in expectation.items():
            if row.get(key) != value:
                raise ValueError(f"Saved measurement {self.used} has different {key}")
        self.used += 1
        future = Future()
        future.set_result(row)
        return future

    def append(self, row):
        if row["index"] != self.count:
            raise ValueError("Measurements must be written in proposal order")
        value = dict(row, trialDigest=fingerprint(row))
        # Preserve speaker and setting order for existing tools.
        self.file.write(json.dumps(value, separators=(",", ":"), allow_nan=False) + "\n")
        self.file.flush()
        self.count += 1
