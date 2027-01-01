"""Export a self-contained quantized ParticleGAN voice for Web Audio."""

import argparse
import base64
import hashlib
import json
from itertools import product
from pathlib import Path

import numpy as np
import torch
from particles import mlp
from phrases import CHARACTERS, FILTERS, FUNCTION, STEPS
from profiles import fit
from torch import nn
from torch.nn.utils.fusion import fuse_conv_bn_eval
from train import Articulate


def compact(x):
    return json.dumps(x, allow_nan=False, separators=(",", ":"))


def encode(q):
    return base64.b64encode(q.tobytes()).decode()


def rounded(v):
    if torch.is_tensor(v):
        v = v.detach().cpu().numpy()
    return np.round(np.asarray(v, dtype="d"), 9).tolist()


def quant(v):
    v = v.detach().numpy()
    scale = np.abs(v).max(1).clip(1e-6) / 127.0
    q = np.rint(v / scale[:, None]).clip(-127, 127).astype("i1")
    return rounded(scale), encode(q), torch.from_numpy(q * scale[:, None])


def linear(layer):
    if isinstance(layer, nn.Sequential):
        layer = fuse_conv_bn_eval(layer[0], layer[1])
    bias = rounded(layer.bias.detach().numpy())
    w = layer.weight
    if isinstance(layer, nn.Conv1d):
        a, d = layer.kernel_size[0], layer.dilation[0]
        w = w.transpose(1, 2).flatten(1)
    else:
        a, d = 1, 1
    scale, payload, _ = quant(w)
    return [a, d, scale, bias, payload]


def aligner(path):
    info = torch.load(path, weights_only=True, map_location="cpu")
    c = info["config"]
    if c.get("network") != "anchors":
        raise ValueError("Expected the filter with three sub-phone anchors.")
    net = Articulate(c["features"], c["width"], c["kernels"]).eval()
    net.load_state_dict(info["model"])
    export = {
        "encoder": list(map(linear, net.encode)),
        "time": linear(net.duration),
        "expand": linear(net.expand),
        "decoder": list(map(linear, net.decode)),
        "head": linear(net.last),
    }
    width = 1 + 10 + FILTERS
    export.update(
        mean=rounded(info["center"][:width]), scale=rounded(info["scale"][:width])
    )
    print("Articulate", info["step"], len(compact(export)), "bytes", flush=True)
    return export, {"step": info["step"], "config": c, "dev": info["dev"]}


def takes(style):
    # Each choice is a row of the learned prior. Rank with the real served generator.
    # Punctuation selects a cadence. Three neighbouring takes give some variation
    # across short replies, ordinary lines and longer phrases.
    center = style.mean(0)
    reference = style.std(0).clip(0.03)
    ids = []
    for mode, end in product(["natural", "upbeat", "gentle"], [".", "!", "?", ","]):
        target = center.copy()
        if mode == "upbeat":
            target[:9] += [0.7, 0.7, 0.35, -0.2, -0.1, 0.6, 0.8, 0.1, 0]
            target[9:14] -= 0.12
            target[14:] += 0.12
        if mode == "gentle":
            target[:9] *= 0.62
            target[9:14] += 0.12
            target[14:] -= 0.095
        if end == "!":
            target[:9] += [0.45, 1.0, 0.7, -0.1, 0.8, 0.5, -0.2, -0.6, -0.85]
            target[14:] += 0.08
        if end == "?":
            target[5:9] = [-0.8, -1.1, 0.35, 2.15]
        if end == ",":
            target[5:9] = [0, -0.22, 0.4, 0.30]
            target[13] = 0.025
        z = ((style - target) / reference) ** 2
        loss = z[:, :9].mean(1) * 1.5 + z[:, 9:14].mean(1) + z[:, 14:].mean(1) * 0.5
        if end == "?":
            loss += (style[:, 8] - target[8]) ** 2 * 0.5
        if mode != "natural":
            loss += ((style[:, 9:14].mean(1) - target[9:14].mean()) / 0.06) ** 2 * 0.8
        # Even two settings with similar contours should get different takes.
        loss[ids] = np.inf
        top = np.argsort(loss, kind="stable")[:3]
        ids.extend(map(int, top))
        print(mode, end, top, style[top[0], :9].round(1), flush=True)
    return ids


@torch.no_grad()
def generator(path):
    info = torch.load(path, weights_only=True, map_location="cpu")
    c = info["config"]
    if c["speakers"] != CHARACTERS or not c.get("condition"):
        raise ValueError(
            "Expected a conditional ParticleGAN with the four speaker labels."
        )
    n = len(CHARACTERS)
    g = mlp(c["z"] + n, c["width"], c["shape"][-1]).eval()
    g.load_state_dict(info["generation"])
    assert c["pg"] == "0.20.1" and info["shift"] > 0 and len(info["particles"]) == 20000
    group = c["group"]
    table = info["particles"]
    codes = torch.eye(n) * c["condition"]

    def generate(t, code):
        return g(torch.cat((t, code.expand(len(t), -1)), dim=1))

    full = [generate(table, code) for code in codes]
    # Excitation uses precisely the same particles across identities. Each
    # delivery has its own choice of 36 real rows from the shared prior.
    if group == "delivery":
        ids = [
            takes((values * info["scale"] + info["mean"]).numpy()) for values in full
        ]
    else:
        ids = [list(range(128 if group == "pulses" else 512))] * n
    chosen = (
        [row for group_ids in ids for row in group_ids]
        if group == "delivery"
        else ids[0]
    )
    scale, encoded, z = quant(table[chosen])
    params = [linear(layer) for layer in g if isinstance(layer, nn.Linear)]
    for layer in g:
        if isinstance(layer, nn.Linear):
            layer.weight.copy_(quant(layer.weight)[2])
    parts = z.chunk(n) if group == "delivery" else [z] * n
    errors = [
        float((generate(t, code) - raw[rows]).abs().mean())
        for code, raw, t, rows in zip(codes, full, parts, ids)
    ]
    print(
        group, len(chosen), "maximum quantized MAE", round(max(errors), 6), flush=True
    )
    assert max(errors) < 0.012
    return {
        "layers": params,
        "prior": encoded,
        "z": c["z"],
        "condition": c["condition"],
        "gain": scale,
        "mean": rounded(info["mean"]),
        "scale": rounded(info["scale"]),
    }, {
        "group": group,
        "step": info["step"],
        "served": info["source"],
        "config": c,
        "shift": info["shift"],
        "priorIds": ids if group == "delivery" else len(chosen),
        "dev": info["dev"],
        "quantizationMAE": round(max(errors), 8),
    }


def build(args):
    data = args.data
    net, metadata = aligner(args.filter)
    models = {}
    genmeta = {}
    for group, k in zip(["pulses", "fricatives", "delivery"], args.steps):
        models[group], genmeta[group] = generator(
            args.particles / (group + "-" + str(k) + ".pt")
        )
        if genmeta[group]["group"] != group or genmeta[group]["step"] != k:
            raise ValueError("Unexpected particle checkpoint for " + group)
    notes = (args.credits / "NOTICE.md").read_text()

    def credit(section):
        return (
            notes.split("## " + section + "\n", 1)[1]
            .split("```text\n", 1)[1]
            .split("\n```", 1)[0]
        )

    credit_text = "Nanoodle trained three speaker-conditioned ParticleGAN generators on CMU ARCTIC. The quantized vocal filter uses CMU ARCTIC."
    if "libri" in metadata["config"]:
        credit_text += (
            " It also uses acoustic measurements and phone alignments from LibriSpeech."
        )
    credit_text += " English dictionary adapted from CMUdict. Word counts from LibriSpeech and its alignments.\n"
    credit_text += notes.split("## LibriSpeech\n", 1)[1].split("Nanoodle filtered", 1)[
        0
    ]
    credit_text += "\n\n" + "\n\n".join(
        credit(k) for k in ["SLT, BDL, AWB, JMK", "RMS", "CLB, KSP", "CMUdict"]
    )
    dictionary = (data / f"words-{args.words}.txt").read_text()
    model = dict(
        hz=16000,
        steps=STEPS,
        frequencies=FILTERS,
        readout=fit(args.labels),
        profiles=["bright", "warm", "clear", "deep"],
        common=dictionary,
        weak=" ".join(sorted(FUNCTION)),
        filter=net,
        **models,
        notice=credit_text,
    )
    js = (
        "// Trained for local inference by scripts/voice. See NOTICE.md.\nexport const VOICE = "
        + compact(model)
        + ";\n"
    )
    print("voice.mjs", len(js), hashlib.sha256(js.encode()).hexdigest(), flush=True)
    args.out.mkdir(exist_ok=True, parents=True)
    (args.out / "voice.mjs").write_text(js)
    meta = {
        "sha256": hashlib.sha256(js.encode()).hexdigest(),
        "words": len(dictionary.split()) // 2,
        "filter": metadata,
        "particlegan": genmeta,
    }
    (args.out / "voice.json").write_text(json.dumps(meta, indent=2) + "\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--data", type=Path, required=True)
    p.add_argument("--filter", type=Path, required=True)
    p.add_argument("--labels", type=Path, required=True)
    p.add_argument("--particles", type=Path, required=True)
    p.add_argument("--steps", type=int, nargs=3, required=True)
    p.add_argument("--words", type=int, default=12000)
    p.add_argument(
        "--credits",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "vendor/face",
    )
    p.add_argument("--out", type=Path, required=True)
    build(p.parse_args())
