"""Quantize the HNDL conditioning layers and export a portable game voice."""

import argparse
import base64
import hashlib
import json
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import torch

from direction import BASE, NAMES, Delivery, codes, ctx, neutral, read_voice
from sequence_export import export, module_bytes

PARTS = ("input", "gate", "up", "down", "out")


def pack(tensor):
    values = tensor.detach().numpy()
    scale = np.abs(values).max() / 127
    if not (scale > 0 and np.isfinite(scale)):
        raise ValueError("Empty or non-finite delivery projection")
    signed = np.rint(values / scale).clip(-127, 127).astype("i1")
    return [float(scale), base64.b64encode(signed.tobytes()).decode()]


def install(network, cue):
    """Recreate the five learned matrices from their signed bytes."""
    if cue["labels"] != list(NAMES) or cue["width"] != network.z:
        raise ValueError("Unexpected delivery input")
    for p, name in zip(network.learned().values(), PARTS, strict=True):
        scale, encoded = cue[name]
        data = np.frombuffer(base64.b64decode(encoded, validate=True), dtype="i1")
        if not np.isfinite(scale) or scale <= 0 or data.size != p.numel():
            raise ValueError("Invalid conditioning weights for " + name)
        with torch.no_grad():
            p.copy_(torch.tensor(data.copy()).view_as(p) * scale)


def served(voice):
    """The four speaker-specific banks, in adjacent Upbeat and Gentle pairs."""
    z = codes(voice).view(len(voice["profiles"]), -1, voice["delivery"]["z"])
    return z.repeat_interleave(2, 0).flatten(0, 1), ctx(z.shape[1], "cpu")


@torch.no_grad()
def quantize(voice, checkpoint):
    cfg = checkpoint["config"]
    net = Delivery(voice, SimpleNamespace(**cfg)).eval()
    state = checkpoint["projection"]
    weights = net.learned()
    if cfg["base"] != BASE or cfg["spec"] != net.spec or cfg["labels"] != list(NAMES):
        raise ValueError("Mismatched HNDL spec, input labels or base voice")
    if weights.keys() != state.keys():
        raise ValueError("Expected the five HNDL conditioning matrices")
    for name, p in weights.items():
        if p.shape != state[name].shape:
            raise ValueError("Mismatched matrix shape for " + name)
        p.copy_(state[name])
    cue = {"labels": list(NAMES), "width": net.z}
    for name, tensor in zip(PARTS, weights.values(), strict=True):
        cue[name] = pack(tensor)
    z, label = served(voice)
    original = net(z, neutral(label))
    raw = net(z, label)
    install(net, cue)
    rounded = net(z, label)
    torch.testing.assert_close(net(z, neutral(label)), original, rtol=0, atol=0)
    if not torch.isfinite(rounded).all():
        raise ValueError("Non-finite generated performance")
    # Express error in standard deviations so units are comparable across
    # the nine pitch, five duration, five energy and one register outputs.
    error = float((rounded - raw).abs().mean())
    info = {
        "step": checkpoint["step"],
        "config": cfg,
        "priorMAE": checkpoint["prior_mae"],
        "parameters": sum(t.numel() for t in weights.values()),
        "normalizedMAE": error,
    }
    return cue, info


def build(base, checkpoint):
    voice = read_voice(base)
    record = json.loads((base / "voice.json").read_bytes())
    phones = json.loads((base / "phones.json").read_bytes())
    code = (base / "phones.mjs").read_bytes()
    spelling = json.loads(code.decode().split(" = ", 1)[1].strip().removesuffix(";"))
    profile = record["particlegan"]["delivery"]
    if record["sha256"] != BASE or profile["config"]["hash"] != checkpoint["config"]["source"]:
        raise ValueError("Unexpected delivery training data")
    if (
        phones["sha256"] != hashlib.sha256(code).hexdigest()
        or phones["particlegan"] != record["particlegan"]["phones"]
    ):
        raise ValueError("Mismatched spelling model")
    cue, details = quantize(voice, checkpoint)
    # Keep the rest of the voice and all served latent rows byte-identical.
    voice["delivery"] = {"direction": cue, **voice["delivery"]}
    profile["direction"] = details
    size = len(module_bytes("voice", voice)) + len(code)
    if size > 1240 * 1024:
        raise ValueError("Voice exceeds the game's size budget")
    return {"voice": (voice, record), "phones": (spelling, phones)}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ("base", "checkpoint", "out"):
        parser.add_argument("--" + name, required=True, type=Path)
    args = parser.parse_args()
    torch.set_num_threads(1)
    state = torch.load(args.checkpoint, weights_only=True, map_location="cpu")
    export(build(args.base, state), args.out)


if __name__ == "__main__":
    main()
