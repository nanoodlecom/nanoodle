"""Export the six temporal ParticleGANs together with the five source ParticleGANs."""

import argparse
import hashlib
import json
from base64 import b64decode, b64encode
from copy import deepcopy
from pathlib import Path

import numpy as np
import particlegan as pg
import torch
from packing import pack_filter
from sequence import GROUPS, START, Sequence, component, rows, source


def encoded(tensor):
    return b64encode(tensor.contiguous().numpy().tobytes()).decode()


def compact(tensor, digits):
    return tensor.double().numpy().round(digits).tolist()


def row_ids(state, count):
    config = state["config"]
    z = state["z"]
    recipe = pg.get_recipe(
        "bispf_optimized",
        z_dim=config["z"],
        num_particles=20000,
        prior_kind="particles",
    )
    original = pg.init.deterministic_orthogonal_(recipe.make_prior(), seed=config["seed"]).z
    candidates = (z != original).any(-1).nonzero().flatten()
    if len(candidates) != state["fit"]["changedRows"] or len(candidates) < count:
        raise ValueError("Too few updated particles or an inconsistent initialization")
    # Different components must not replay the same part of a shared
    # deterministic initialization. Spread each subset over the trained bank.
    lane = torch.arange(count)
    offset = GROUPS.index(config["group"])
    ids = candidates[(lane * len(GROUPS) + offset) * len(candidates) // (count * len(GROUPS))]
    return ids, original[ids]


def int8(value):
    if not value.isfinite().all() or value.abs().max() == 0:
        raise ValueError("Empty or invalid projection")
    unit = round(value.abs().max().item() / 127, 12)
    q = torch.round(value / unit).clamp(-127, 127).to(torch.int8)
    return encoded(q), unit, q.float() * unit


def codes(model):
    latent = model["latent"]
    packed = np.frombuffer(b64decode(latent["prior"], validate=True), dtype="i1")
    return torch.from_numpy(packed.astype("f").reshape(-1, latent["z"])) * latent["gain"]


def packed_net(name, model):
    latent = model["latent"]
    g = Sequence(name, model, latent["z"], 0)
    matrix = np.frombuffer(b64decode(latent["lift"], validate=True), dtype="i1")
    with torch.no_grad():
        g.lift.weight.copy_(torch.from_numpy(matrix.astype("f")).view_as(g.lift.weight) * latent["scale"])
    return g.eval()


@torch.no_grad()
def quantize(state, template, count=64):
    cfg, evidence = state["config"], state["fit"]
    group, dim = cfg["group"], cfg["z"]
    if cfg["init"] != START["phones" if group == "phones" else "voice"]:
        raise ValueError("Mismatched initial weights")
    if "prior_update='learned'" not in cfg["recipe"] or "model='gan'" not in cfg["recipe"]:
        raise ValueError("Expected conditional ParticleGAN with a learned prior")
    net = Sequence(group, template, dim, cfg["amount"])
    net.load_state_dict(state["generator"])
    model = deepcopy(template)
    model.pop("counts", None)
    for target, layer in zip(rows(model), net.convs, strict=True):
        # Tensor layout is (out, in, tap), the player expects (out, tap, in).
        w = layer.weight.view(len(layer.bias), -1, layer.k).transpose(1, 2).flatten(1)
        # Stay close to the initial quantization grid. Choosing a new
        # min/max grid would round already quantized channels a second time.
        unit = torch.tensor(target[2], dtype=w.dtype).clamp_min(1e-10)
        for _ in range(3):
            q = (w / unit[:, None]).round().clamp(-127, 127)
            divisor = q.square().sum(1)
            unit = torch.where(divisor > 0, (w * q).sum(1) / divisor.clamp_min(1), unit)
        target[2:] = [
            compact(unit, 9),
            compact(layer.bias, 8),
            encoded(q.to(torch.int8)),
        ]
    if "quantized" in state:
        if state["calibration"]["rows"] != count:
            raise ValueError("Calibrate against the selected particle count")
        for target, layer in zip(rows(model), state["quantized"], strict=True):
            target[:] = layer
    ids, initial = row_ids(state, count)
    selected = state["z"][ids]
    prior, gain, points = int8(selected)
    lift, scale, matrix = int8(net.lift.weight)
    if points.unique(dim=0).size(0) != count:
        raise ValueError("Repeated particles after rounding")
    model["latent"] = {
        "z": dim,
        "prior": prior,
        "gain": gain,
        "lift": lift,
        "scale": scale,
    }
    model = pack_filter(model)
    check = packed_net(group, model)
    assert torch.equal(points, codes(model)) and torch.equal(matrix, check.lift.weight)
    exact = net.lift(selected)
    decoded = check.lift(points)
    assert decoded.std(0).mean() > 0
    meta = {
        "group": group,
        "step": evidence["step"],
        "config": cfg,
        "fit": evidence,
        "shift": evidence["priorRms"],
        "rows": ids.tolist(),
        "changedInt8Rows": int((points != torch.round(initial / gain).clamp(-127, 127) * gain).any(-1).sum()),
        "projectionMAE": (exact - decoded).abs().mean().item(),
        "projectionSpread": decoded.std(0).mean().item(),
    }
    if "calibration" in state:
        meta["calibration"] = state["calibration"]
    return model, meta


def module_bytes(name, value):
    label = "CMUdict and aligned speech" if name == "voice" else "CMUdict"
    header = "// Conditional ParticleGANs trained on " + label + " by scripts/voice. See NOTICE.md.\n"
    body = json.dumps(value, allow_nan=False, separators=(",", ":"))
    return (header + f"export const {name.upper()} = " + body + ";\n").encode()


def build(base, checkpoints, count=64, settings=None):
    voice, phones = (source(base, key) for key in ("voice", "phones"))
    meta, spelling = (json.loads((base / (key + ".json")).read_text()) for key in ("voice", "phones"))
    for name in GROUPS:
        state = torch.load(checkpoints[name], map_location="cpu", weights_only=True)
        if state["config"]["group"] != name:
            raise ValueError("Wrong generator for " + name)
        root = phones if name == "phones" else voice
        old = component(root, name)
        generated, info = quantize(state, old, count)
        old.clear()
        old.update(generated)
        meta["particlegan"][name] = info
    if settings:
        from performance import check_settings, model_settings

        check_settings(settings, model_settings(voice))
        voice["performance"].update(settings)
        meta["performance"].update(settings)
    # This notice goes inside the exported HTML. Retain the source credits
    # and license texts from the verified initialization.
    voice["notice"] = (
        "Nanoodle trained ten conditional ParticleGANs on CMU ARCTIC speech and one on "
        "CMUdict pronunciations. The acoustic model also uses measurements and phone "
        "alignments from LibriSpeech. English dictionary adapted from CMUdict. Word counts "
        "from LibriSpeech and its alignments.\n\n" + voice["notice"].split("\n\n", 1)[1]
    )
    # Keep the exact initialization provenance separate from this training run.
    meta["initialFilter"] = meta.pop("filter")
    spelling = {
        "initial": spelling,
        **{k: spelling[k] for k in ("common", "alternate", "dictionarySha256")},
    }
    spelling["particlegan"] = meta["particlegan"]["phones"]
    return {"voice": (voice, meta), "phones": (phones, spelling)}


def export(models, out):
    out.mkdir(parents=True, exist_ok=False)
    total = 0
    for name, (model, meta) in models.items():
        code = module_bytes(name, model)
        meta["sha256"] = hashlib.sha256(code).hexdigest()
        (out / (name + ".mjs")).write_bytes(code)
        (out / (name + ".json")).write_text(json.dumps(meta, indent=2, allow_nan=False) + "\n")
        print(name, len(code), meta["sha256"], flush=True)
        total += len(code)
    print("bytes", total, flush=True)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--base", required=True, type=Path)
    p.add_argument("--out", required=True, type=Path)
    p.add_argument(
        "--settings",
        type=Path,
        help="Shared performance controls selected on development lines",
    )
    for name in GROUPS:
        p.add_argument("--" + name, type=Path, required=True)
    a = p.parse_args()
    torch.set_num_threads(1)
    settings = json.loads(a.settings.read_text()) if a.settings else None
    models = build(a.base, {name: getattr(a, name) for name in GROUPS}, settings=settings)
    export(models, a.out)


if __name__ == "__main__":
    main()
