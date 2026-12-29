"""Portable inference tensors for offline research, separate from the game.

The archive contains generator weights, all learned latent particles and
the three temporal models. No pickled objects, optimizer state, recordings,
animation files, per-example targets or source character geometry.
"""

import argparse
import base64
import json
from pathlib import Path

import numpy as np

GESTURES = "aa ee ih oh ou mbp fv ss sh l dd rr happy worried surprised focused blink wink".split()
TEMPORAL = ["speech", "words", "opening"]


def verify(value):
    if value.dtype.kind not in "fi" or not np.isfinite(value).all():
        raise ValueError("Expected finite weights.")


def pack(args):
    import torch

    root = args.runs
    store = {}
    raw = (root / "gestures.mjs").read_text().split("export const GENERATORS = ", 1)[1]
    models = json.loads(raw.strip().removesuffix(";"))
    assert [m["labels"] for m in models] == [[g] for g in GESTURES]
    for name in GESTURES + TEMPORAL:
        path = (args.speech or root / "speech.pt") if name == "speech" else root / (name + ".pt")
        state = torch.load(path, map_location="cpu", weights_only=True)
        if name in GESTURES:
            meta = {k: state[k] for k in ("config", "step", "seconds")}
            assert meta["config"]["labels"] == [name] and meta["step"] == meta["config"]["steps"]
            params = state["g"]
            z = state["particles"].numpy()
            store[name + ".particles"] = z
            model = models[GESTURES.index(name)]
            index = {v.tobytes(): i for i, v in enumerate(z)}
            for key in ("particles", "context"):
                if key not in model:
                    continue
                vectors = np.frombuffer(base64.b64decode(model[key]), "<f4").reshape(-1, z.shape[1])
                indices = [index[v.tobytes()] for v in vectors]
                store[name + (".takes" if key == "particles" else ".anchors")] = np.asarray(indices, dtype="<i4")
        else:
            params = state.pop("model")
            meta = state
        for key, value in params.items():
            store[name + ".weights." + key] = value.numpy()
        store[name + ".json"] = np.array(json.dumps(meta))
    for key, value in store.items():
        if not key.endswith(".json"):
            verify(value)
    args.out.parent.mkdir(exist_ok=True, parents=True)
    with args.out.open("xb") as f:
        np.savez_compressed(f, **store)
    with np.load(args.out, allow_pickle=False) as data:
        assert set(data.files) == set(store)
        for k, v in store.items():
            assert np.array_equal(v, data[k])
    print("Verified", len(store), "arrays", args.out.stat().st_size, "bytes")


def unpack(args):
    import torch

    args.out.mkdir(exist_ok=True, parents=True)
    with np.load(args.archive, allow_pickle=False) as z:
        for name in GESTURES + TEMPORAL:
            prefix = name + ".weights."
            meta = json.loads(z[name + ".json"].item())
            params = {}
            for k in z.files:
                if not k.startswith(prefix):
                    continue
                value = z[k]
                verify(value)
                params[k[len(prefix) :]] = torch.from_numpy(value)
            if name in GESTURES:
                assert meta["config"]["labels"] == [name]
                particles = z[name + ".particles"]
                verify(particles)
                meta.update(g=params, particles=torch.from_numpy(particles))
            else:
                meta.update(model=params)
            with (args.out / (name + ".pt")).open("xb") as f:
                torch.save(meta, f)
    print("Restored 18 generators and three temporal models for inference and export.")


def pose(args):
    # NumPy-only example. Output is before clipping for lip seal, eyelids
    # and target-rig limits. Game users should call the regular face API.
    with np.load(args.archive, allow_pickle=False) as z:
        name = args.gesture
        config = json.loads(z[name + ".json"].item())["config"]
        particles = z[name + ".particles"]
        k = int(z[name + ".takes"][args.take - 1]) if args.particle is None else args.particle
        if not 0 <= k < len(particles):
            raise ValueError("Particle index out of range.")
        h = particles[k]
        for i in (0, 2, 4):
            prefix = f"{name}.weights.{i}."
            h = z[prefix + "weight"] @ h + z[prefix + "bias"]
            if i < 4:
                h = np.maximum(0.2 * h, h)
        result = np.clip(h * config["scale"] + config["center"], 0, 1)
        print(json.dumps(dict(gesture=name, particle=k, raw=dict(zip(config["axes"], result.tolist()))), indent=2))


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    group = p.add_subparsers(required=True)
    a = group.add_parser("pack")
    a.add_argument("--runs", type=Path, default=Path("face-runs"))
    a.add_argument("--speech", type=Path)
    a.add_argument("--out", type=Path, required=True)
    a.set_defaults(run=pack)
    b = group.add_parser("unpack")
    b.add_argument("archive", type=Path)
    b.add_argument("--out", type=Path, required=True)
    b.set_defaults(run=unpack)
    c = group.add_parser("pose")
    c.add_argument("archive", type=Path)
    c.add_argument("gesture", choices=GESTURES)
    selection = c.add_mutually_exclusive_group()
    selection.add_argument("--take", type=int, choices=range(1, 9), default=1)
    selection.add_argument("--particle", type=int)
    c.set_defaults(run=pose)
    args = p.parse_args()
    args.run(args)
