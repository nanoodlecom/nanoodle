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
from phrases import FILTERS, FUNCTION, PHONES, STEPS
from profiles import fit, fitted_profile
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


@torch.no_grad()
def prior_scales(table, ids, codes, desired, generate, *, shared=False):
    """Fit a per-particle int8 scale to minimize error at the generator output.

    Keep the original prior indices, labels and weights. Search only the
    scale used when rounding each served vector. Every combination still
    evaluates that same prior row and caption, with no new latent samples.
    """
    rows = torch.as_tensor(ids, dtype=torch.long)
    if shared and not torch.all(rows == rows[0]):
        raise ValueError("Excitation must use the same particles for every role")
    raw = table[rows]
    base = raw.abs().amax(-1, keepdim=True).clamp_min(1.0e-6) / 127.0
    goal = torch.stack([v[k] for v, k in zip(desired, ids, strict=True)])
    best = torch.full_like(base, torch.inf)
    choice = base.clone()
    for tick in [0, *range(1, 34), *range(-1, -8, -1)]:
        scale = base * (1 + tick / 512)
        appro = (raw / scale).round().clamp(-127, 127) * scale
        value = torch.stack([generate(part, code) for part, code in zip(appro, codes, strict=True)])
        gap = (value - goal).abs().mean(-1, keepdim=True)
        if shared:
            # Optimize one rounding per latent row over the cast. The same
            # quantized particle must work with all four class conditions.
            gap = 0.6 * gap.mean(0, keepdim=True) + 0.4 * gap.amax(0, keepdim=True)
        choice = torch.where(gap < best, scale, choice)
        best = torch.minimum(best, gap)
    if shared:
        raw = raw[:1]
        choice = choice[:1]
    quantized = (raw / choice).round().clamp(-127, 127).to(torch.int8)
    return rounded(choice.flatten()), encode(quantized.numpy()), (quantized * choice).flatten(0, 1)


@torch.no_grad()
def quantize_generator(net, table, codes):
    """Choose int8 weights using only activations of the served ParticleGAN.

    Deeper generators can accumulate offsets as preceding layers round.
    Fit each layer against its original activations over all classes,
    independent of which particles will be playable. Keep its bias fixed.
    """
    from calibrated import find_quantized

    exact = torch.cat([torch.cat((table, code.expand(len(table), -1)), dim=1) for code in codes])
    y = exact
    layers = []
    for layer in net:
        if not isinstance(layer, nn.Linear):
            exact = layer(exact)
            y = layer(y)
            continue
        target = layer(exact)
        b = layer.bias.numpy().astype("d")
        w = layer.weight.numpy().astype("d")
        x = y.numpy().astype("d")
        gram = x.T @ x / len(x)
        gram.flat[:: len(gram) + 1] += max(1.0e-7, 0.008 * np.diag(gram).mean())
        delta = target.numpy() - b - x @ w.T
        adjusted = w + np.linalg.solve(gram, x.T @ delta / len(x)).T
        q, scale = find_quantized(adjusted, gram)
        layer.weight.copy_(torch.from_numpy(q * scale[:, None]))
        layers.append([1, 1, scale.tolist(), rounded(b), encode(q)])
        exact = target
        y = layer(y)
    return layers


def linear(layer, skip=0.0):
    if isinstance(layer, nn.Sequential):
        layer = fuse_conv_bn_eval(layer[0], layer[1])
    bias = rounded(layer.bias.detach().numpy())
    w = layer.weight
    if skip:
        w = w.detach().clone()
        w[:, :, w.shape[-1] // 2].diagonal().add_(skip)
    if isinstance(layer, nn.Conv1d):
        a, d = layer.kernel_size[0], layer.dilation[0]
        w = w.transpose(1, 2).flatten(1)
    else:
        a, d = 1, 1
    scale, payload, _ = quant(w)
    return [a, d, scale, bias, payload]


def scoring_layers(layers, outputs):
    if len(layers) < 2:
        raise ValueError("Need a hidden layer and an output")
    width = len(PHONES) + 20
    for i, (k, d, scale, bias, packed) in enumerate(layers):
        head = i == len(layers) - 1
        if (
            type(d) != int
            or d < 1
            or k != (1 if head else 3)
            or not scale
            or len(scale) != len(bias)
            or not np.isfinite([scale, bias]).all()
            or len(base64.b64decode(packed, validate=True)) != k * width * len(scale)
        ):
            raise ValueError("Unexpected syllable scoring layer")
        width = len(scale)
    if width != outputs:
        raise ValueError("Wrong number of gesture scores")


def validate_subband(model):
    from subband import CENTERS, FINE, LIMIT

    dims = model["dilations"]
    n = model["width"]
    rotation = model.get("rotation", 0.0)
    if (
        tuple(model["centers"]) not in (CENTERS, FINE)
        or model["limit"] != LIMIT
        or type(rotation) not in (int, float)
        or not 0.0 <= rotation <= 2.0
        or type(n) != int
        or n <= 0
        or any(type(v) != int or v < 1 for v in dims)
    ):
        raise ValueError("Invalid band calibration")
    bands = len(model["centers"])
    last = bands * 3 + 7
    layout = [(1, 1, n), *((3, d, n) for d in dims), (1, 1, bands * (2 if rotation else 1))]
    for (k, d, scale, bias, data), (kernel, spacing, size) in zip(model["layers"], layout, strict=True):
        if (
            (k, d) != (kernel, spacing)
            or len(scale) != size
            or len(bias) != size
            or not np.isfinite([scale, bias]).all()
            or min(scale) <= 0
            or len(base64.b64decode(data, validate=True)) != size * last * k
        ):
            raise ValueError("Invalid equalizer coefficients")
        last = size


def validate_affinity(rule, rows=None):
    if "offsets" in rule:
        offsets = np.asarray(rule["offsets"], dtype=float)
        if (
            not rows
            or offsets.shape != (16, rows)
            or not np.isfinite(offsets).all()
            or np.any(abs(offsets) > 1)
        ):
            raise ValueError("Expected one bounded offset per gesture in each context")
    scoring_layers(rule["layers"], 12)
    center, scale = (np.asarray(rule[k], dtype=float) for k in ("center", "scale"))
    if (
        center.shape != (12,)
        or scale.shape != (12,)
        or not np.isfinite([center, scale]).all()
        or not (scale > 0).all()
        or type(rule["plain"]) != bool
    ):
        raise ValueError("Expected twelve finite gesture features with positive scales")


def validate_accent_rank(rule):
    if "layers" in rule:
        if len(rule["layers"]) < 2 or len(rule["scale"]) != 5 or len(rule["gain"]) != 5:
            raise ValueError("Expected a temporal scorer with five outputs")
        if not np.isfinite(rule["radius"]) or rule["radius"] <= 0:
            raise ValueError("Bad accent context radius")
        scoring_layers(rule["layers"], 5)
    elif (
        np.shape(rule["kinds"]) != (len(PHONES), 8)
        or np.shape(rule["weight"]) != (len(PHONES) + 42, 5)
        or len(rule["center"]) != len(rule["weight"])
        or len(rule["scale"]) != 5
        or len(rule["gain"]) != 5
    ):
        raise ValueError("Unexpected gesture scoring dimensions")


def aligner(path):
    info = torch.load(path, weights_only=True, map_location="cpu")
    c = info["config"]
    if c.get("network") != "anchors":
        raise ValueError("Expected the filter with three sub-phone anchors.")
    net = Articulate.from_config(c).eval()
    net.load_state_dict(info["model"])
    export = {
        "encoder": list(map(linear, net.encode)),
        "time": linear(net.duration),
        "expand": linear(net.expand),
        "decoder": list(map(linear, net.decode)),
        "head": linear(net.last),
    }
    if net.shortcut:
        export["shortcut"] = net.shortcut
    if net.guided:
        export["guided"] = True
    if net.refine:
        export["fine"] = [linear(net.upsample), *map(linear, net.fine), linear(net.correct)]
    if "quantized" in info:
        for name, row in info["quantized"].items():
            group, sep, i = name.partition(".")
            if sep:
                export[group][int(i)] = row
            else:
                export[name] = row
    width = 1 + 10 + FILTERS
    export.update(mean=rounded(info["center"][:width]), scale=rounded(info["scale"][:width]))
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


def expressive_takes(style, strength):
    """Pick one real generated take per mode, ending and phrase length.

    Penalize flat contours as well as pitch errors. Score rate across the
    phrase separately from its local variation, so a short acceleration
    or a held vowel can still win. Targets never reach the synthesizer.
    """
    center = style.mean(0)
    pitch = np.array(
        [
            [1.4, 2.6, 1.0, -0.7, 0.7, 0.3, -0.7, -2.0, -3.3],
            [1.3, 4.1, 2.0, 0.0, 2.2, 1.5, -0.7, -2.6, -4.2],
            [0.4, 1.7, 0.4, -1.2, 0.0, -1.8, -0.3, 2.4, 4.7],
            [1.4, 2.1, 0.4, -0.6, 0.6, -1.0, 0.1, 1.3, 1.8],
        ]
    )
    ids = []
    for mode, end, length in product(range(3), range(4), range(3)):
        target = center.copy()
        contour = pitch[end].copy()
        if length == 0:
            contour[1:6] += [-0.4, 1.0, 1.25, -0.6, -0.4]
        if length == 2:
            contour[1:6] += [0.6, -1.0, -0.65, 0.5, 1.0]
        target[:9] = contour * ((1.0, 1.23, 0.73)[mode] * strength) + (0.0, 0.65, -0.45)[mode]
        target[9:14] += [-0.04, -0.08, -0.02, -0.07, 0.015]
        target[9:14] += (0.0, -0.115, 0.105)[mode]
        if end == 3:
            target[13] -= 0.12
        target[14:] += [0.04, 0.095, -0.05, 0.07, -0.05]
        target[14:] += (0.0, 0.13, -0.095)[mode] + 0.12 * (end == 1)
        d = style - target
        f = d[:, :9]
        loss = np.square(f).mean(1) + 0.38 * np.square(np.diff(f, axis=1)).mean(1)
        loss += (0.16, 0.2, 0.62, 0.28)[end] * np.square(f[:, -1])
        loss += 10 * np.square(d[:, 9:14]).mean(1)
        loss += 105 * np.square(d[:, 9:14].mean(1))
        loss += 3 * np.square(d[:, 14:]).mean(1)
        loss[ids] = np.inf
        ids.append(int(np.argmin(loss)))
    return ids


def accent_rows(gestures):
    """Select actual served rows by pitch motion, length and energy.

    Keep a neutral gesture, a pitch peak, downward and upward transitions
    and a dip between two accents. The gestures are predicted errors in
    semitones and natural-log energy and duration units.
    """
    templates = np.asarray(
        [
            [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
            [-0.25, 0, 0.5, 1.3, 1.6, 1.3, 0.9, 0.2, -0.15, 0.12, 0.14],
            [0.45, 0.65, 0.55, 0.3, -0.25, -0.72, -1.15, -1.4, -1.4, 0.08, 0.03],
            [-0.5, -0.65, -0.6, -0.25, 0.1, 0.75, 1.3, 1.65, 1.8, 0.13, 0.07],
            [0.1, -0.1, -0.42, -0.7, -0.9, -0.8, -0.6, -0.2, 0.05, -0.075, -0.1],
        ]
    )
    chosen = []
    for target in templates:
        d = gestures - target
        loss = np.square(d[:, :9]).mean(1) + 2.5 * np.square(d[:, 9:]).sum(1)
        loss += 0.4 * np.square(np.diff(d[:, :9], axis=1)).mean(1)
        loss[chosen] = np.inf
        chosen.append(int(np.argmin(loss)))
    return chosen


def inflection_rows(values):
    """Represent the learned distribution by *real* served particles.

    Start with different quantiles of movement. Refine the centres in a
    fixed order, then take the closest distinct row to each. Four extra
    examples retain the less frequent large rises, dips and falls.
    """
    raw = values.astype("f")
    weight = [0.4, 0.6, 0.85, 1.0, 1.0, 1.0, 0.85, 0.6, 0.4, 4, 1.5, 1.5, 1.0, 2.0, 1.0]
    if raw.shape[1] == 27:
        weight.extend([0.28, 0.48, 0.28, 1.8, 1.7, 1.15] * 2)
    x = raw * np.asarray(weight, "f")
    rank = np.argsort(0.6 * x[:, 1] + x[:, 4] - 0.3 * x[:, 6], kind="stable")
    centers = x[rank[np.linspace(0.01 * len(x), 0.99 * len(x), 28).astype(int)]]
    for _ in range(8):
        d = (centers**2).sum(1)[None, :] - 2 * (x @ centers.T)
        assignment = d.argmin(1)
        sums = np.zeros_like(centers, dtype="d")
        np.add.at(sums, assignment, x)
        count = np.bincount(assignment, minlength=len(centers))
        centers = (sums / np.maximum(count[:, None], 1)).astype("f")
    chosen = []

    def take(d):
        d[chosen] = np.inf
        chosen.append(int(d.argmin()))

    for c in centers:
        take(((x - c) ** 2).sum(1))
    for shape in (
        (-1.0, -0.65, -0.4, 0.4, 1.6, 2.4, 2.8, 2.0, 1.0),
        (1.0, 1.8, 1.6, 0.8, -0.2, -1.6, -2.5, -2.8, -2.0),
        (0.1, 0.0, 0.7, 2.0, 2.5, 2.0, 0.6, -0.2, -0.3),
        (0.6, 0.5, -0.2, -1.0, -1.6, -1.3, -1.0, 0.2, 0.5),
    ):
        take(np.square(raw[:, :9] - shape).sum(1) + 0.7 * np.square(x[:, 9:]).sum(1))
    return chosen


@torch.no_grad()
def generator(path, expressive=0, selector=None, coverage=0, breath_data=None):
    info = torch.load(path, weights_only=True, map_location="cpu")
    c = info["config"]
    from conditional import class_names

    groups = class_names(c["group"])
    if c["speakers"] != groups or not c.get("condition"):
        raise ValueError("Expected a conditional ParticleGAN with the four speaker labels.")
    n = len(groups)
    g = mlp(c["z"] + n, c["width"], c["shape"][-1], c.get("hidden", 2)).eval()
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
    connected = group == "accents" and c["shape"][-1] in (15, 27)
    has_takes = group in ("delivery", "accents")
    if coverage and not connected:
        raise ValueError("Coverage selection requires connected syllable gestures")
    progress = []
    if breath_data is not None:
        from conditional import examples
        from representative import select_breath

        if group != "fricatives":
            raise ValueError("Only fricative sources support --select-breath")
        training = examples(breath_data, group, "train")
        if hashlib.sha256(np.concatenate(training).tobytes()).hexdigest() != c["hash"]:
            raise ValueError("Expected the same frication examples used for training")
        played = [(v * info["scale"] + info["mean"]).numpy() for v in full]
        selected, fit = select_breath(played, training)
        ids = [selected] * n
    elif has_takes:
        take = accent_rows if group == "accents" else takes
        if connected:
            take = inflection_rows
        if group == "delivery" and expressive:

            def take(values):
                return expressive_takes(values, expressive)

        ids = []
        for values in full:
            style = (values * info["scale"] + info["mean"]).numpy()
            if group == "delivery" and style.shape[1] in (20, 35):
                style = style[:, :19]
            prior = take(style)
            if coverage:
                from representative import syllables

                prior, loss = syllables(style, prior, coverage)
                progress.append([loss[0], loss[-1]])
            if group == "delivery" and selector:
                if "kinds" in selector["cues"] or "layers" in selector["cues"]:
                    from routing import representatives

                    prior = representatives(style, prior, selector["cues"]["extra"])
                else:
                    from cadence import choose

                    prior = choose(style, prior)
            ids.append(prior)
    else:
        ids = [list(range(512 if group == "fricatives" else 128))] * n
    chosen = [row for group_ids in ids for row in group_ids] if has_takes else ids[0]
    scale, encoded, z = quant(table[chosen])
    params = [linear(layer) for layer in g if isinstance(layer, nn.Linear)]
    for layer in g:
        if isinstance(layer, nn.Linear):
            layer.weight.copy_(quant(layer.weight)[2])

    def compare(takes):
        parts = takes.chunk(n) if has_takes else [takes] * n
        return [
            float((generate(t, code) - raw[rows]).abs().mean())
            for code, raw, t, rows in zip(codes, full, parts, ids, strict=True)
        ]

    errors = compare(z)
    calibrated = max(errors) >= 0.0119
    if calibrated:
        scale, encoded, z = prior_scales(table, ids, codes, full, generate, shared=not has_takes)
        errors = compare(z)
    layer_fit = max(errors) >= 0.01199
    if layer_fit:
        g.load_state_dict(info["generation"])
        params = quantize_generator(g, table, codes)
        scale, encoded, z = prior_scales(table, ids, codes, full, generate, shared=not has_takes)
        errors = compare(z)
    print(group, len(chosen), "maximum quantized MAE", round(max(errors), 6), flush=True)
    if not max(errors) < 0.012:
        raise ValueError(f"ParticleGAN {group} exceeds the export error bound: {max(errors):.6f}")
    return {
        "layers": params,
        **({"cues": selector["cues"]} if group == "delivery" and selector else {}),
        **({"expressive": expressive} if group == "delivery" and expressive else {}),
        **({"syllables": len(ids[0])} if connected else {}),
        **({"periods": 12} if group == "phonation" and c["shape"][-1] == 48 else {}),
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
        **({"cues": selector["config"]} if group == "delivery" and selector else {}),
        **({"expressive": expressive} if group == "delivery" and expressive else {}),
        **({"syllables": len(ids[0])} if connected else {}),
        **({"periods": 12} if group == "phonation" and c["shape"][-1] == 48 else {}),
        **({"quantileFit": progress} if coverage else {}),
        "config": c,
        "shift": info["shift"],
        "priorIds": ids if has_takes or breath_data is not None else len(chosen),
        **({"grainFit": fit} if breath_data is not None else {}),
        "dev": info["dev"],
        **({"scaling": "served-mae"} if calibrated else {}),
        **({"weightCalibration": "served-covariance"} if layer_fit else {}),
        "quantizationMAE": round(max(errors), 8),
    }


def renderer(path, strength):
    from render_train import Correction

    info = torch.load(path, weights_only=True, map_location="cpu")
    c = info["config"]
    model = Correction.from_config(c).eval()
    model.load_state_dict(info["model"])
    net = {
        "center": rounded(model.center),
        "scale": rounded(model.scale),
        "mix": strength,
        "layers": [
            *[linear(layer, 0.72 if model.focus and i else 0.0) for i, layer in enumerate(model.layers)],
            linear(model.last),
        ],
    }
    if "quantized" in info:
        net["layers"] = info["quantized"]
    if model.focus:
        net.update(limit=model.limit, slope=0.12)
    if model.detail:
        net["detail"] = True
    if c.get("phase"):
        net["phase"] = c["phase"]
    return net, {"config": c, "step": info["step"], "dev": info["dev"], "mix": strength}


def cycles(path, strength):
    from cycles import Cycles

    info = torch.load(path, weights_only=True, map_location="cpu")
    c = info["config"]
    model = Cycles(c["width"], c["context"], c["dilations"]).eval()
    model.load_state_dict(info["model"])
    return {
        "center": rounded(model.center),
        "scale": rounded(model.scale),
        "mix": strength,
        "context": list(map(linear, model.conditions)),
        "body": [linear(model.entry), *map(linear, model.body), linear(model.out)],
    }, {"config": c, "step": info["step"], "dev": info["dev"], "mix": strength}


def build(args):
    data = args.data
    controls = {}
    if args.performance:
        from performance import check_settings, model_settings

        controls = json.loads(args.performance.read_bytes())
        check_settings(controls)
        requested = controls.copy()
        for name, component in (
            ("mix", args.renderer),
            ("movement", args.accents),
            ("ripple", args.phonation),
        ):
            if name in controls and not component:
                raise ValueError(f"Missing component for {name}")
        args.strength = controls.pop("mix", args.strength)
        args.movement = controls.pop("movement", args.movement)
        args.fluctuation = controls.pop("ripple", args.fluctuation)
    net, metadata = aligner(args.filter)
    if args.pack:
        from packing import pack_filter

        net = pack_filter(net)
        metadata["storage"] = "int8-rans12"
    models = {}
    genmeta = {}
    selector = json.loads(args.selector.read_bytes()) if args.selector else None
    for group, k in zip(["pulses", "fricatives", "delivery"], args.steps):
        models[group], genmeta[group] = generator(
            args.particles / (group + "-" + str(k) + ".pt"),
            args.expressive,
            selector,
            breath_data=args.labels if group == "fricatives" and args.select_breath else None,
        )
        if genmeta[group]["group"] != group or genmeta[group]["step"] != k:
            raise ValueError("Unexpected particle checkpoint for " + group)
    if args.accents:
        models["accents"], genmeta["accents"] = generator(args.accents, coverage=args.coverage)
        assert genmeta["accents"]["group"] == "accents"
    notes = (args.credits / "NOTICE.md").read_text()

    def credit(section):
        return notes.split("## " + section + "\n", 1)[1].split("```text\n", 1)[1].split("\n```", 1)[0]

    credit_text = "Nanoodle trained three speaker-conditioned ParticleGAN generators on CMU ARCTIC. The quantized vocal filter uses CMU ARCTIC."
    if args.accents:
        credit_text = credit_text.replace("three speaker-conditioned", "four speaker-conditioned")
    if "libri" in metadata["config"]:
        credit_text += " It also uses acoustic measurements and phone alignments from LibriSpeech."
    credit_text += (
        " English dictionary adapted from CMUdict. Word counts from LibriSpeech and its alignments.\n"
    )
    credit_text += notes.split("## LibriSpeech\n", 1)[1].split("Nanoodle filtered", 1)[0]
    credit_text += "\n\n" + "\n\n".join(
        credit(k) for k in ["SLT, BDL, AWB, JMK", "RMS", "CLB, KSP", "CMUdict"]
    )
    dictionary = (data / f"words-{args.words}.txt").read_text()
    if args.compact_words:
        from packing import pack_words

        dictionary = pack_words(dictionary)
    model = dict(
        hz=16000,
        steps=STEPS,
        frequencies=FILTERS,
        readout=(
            fitted_profile(json.loads(args.pulse_profile.read_bytes()), args.blend, args.pitch_range)
            if args.pulse_profile
            else fit(args.labels, args.blend, args.pitch_range)
        ),
        profiles=["bright", "warm", "clear", "deep"],
        common=dictionary,
        weak=" ".join(sorted(FUNCTION)),
        filter=net,
        **({"connected": True} if args.connected else {}),
        **({"reductions": args.reductions} if args.reductions else {}),
        **models,
        notice=credit_text,
    )
    if controls:
        model["performance"] = controls
    if args.renderer:
        model["render"], metadata["render"] = renderer(args.renderer, args.strength)
    if args.cycles:
        model["cycles"], metadata["cycles"] = cycles(args.cycles, args.cycle_mix)
        cc = metadata["cycles"]["config"]
        if (
            not args.renderer
            or cc["source"] != hashlib.sha256(args.renderer.read_bytes()).hexdigest()
            or cc["mix"] != args.strength
        ):
            raise ValueError("Match the spectral renderer used for waveform training.")
    if args.phonation:
        voice, info = generator(args.phonation)
        assert info["group"] == "phonation"
        model["phonation"] = dict(voice, strength=args.fluctuation)
        genmeta["phonation"] = dict(info, strength=args.fluctuation)
        number = "five" if args.accents else "four"
        model["notice"] = model["notice"].replace(
            ("four" if args.accents else "three") + " speaker-conditioned", number + " speaker-conditioned"
        )
    if args.movement is not None:
        model["accents"]["movement"] = args.movement
        genmeta["accents"]["movement"] = args.movement
    if args.alternates:
        from performance import validate_policy

        policy = json.loads(args.alternates.read_bytes())
        validate_policy(policy["model"])
        model["alternates"] = policy["model"]
        metadata["alternates"] = policy["fit"]
    if args.colour:
        from phone_colour import validate

        rule = json.loads(args.colour.read_bytes())
        validate(rule["model"])
        model["colour"] = rule["model"]
        metadata["colour"] = rule["fit"]
    if args.subband:
        post = json.loads(args.subband.read_bytes())
        validate_subband(post["model"])
        model["subband"] = post["model"]
        metadata["subband"] = post["fit"]
    if args.stability:
        if not model.get("phonation", {}).get("periods"):
            raise ValueError("Adaptive voicing needs linked periods")
        estimator = json.loads(args.stability.read_bytes())
        model["stability"] = estimator["model"]
        metadata["stability"] = estimator["fit"]
    if args.accent_rank:
        if not model.get("accents", {}).get("syllables"):
            raise ValueError("Ranking requires connected syllable gestures")
        rank = json.loads(args.accent_rank.read_bytes())
        rule = rank["model"]
        validate_accent_rank(rule)
        if "layers" in rule and model["filter"].get("guided"):
            raise ValueError("A neural gesture scorer needs the predicted acoustic frames")
        model["accents"]["rank"] = rule
        metadata["accentRank"] = rank["fit"]
    if args.affinity:
        network = json.loads(args.affinity.read_bytes())
        if not model.get("accents", {}).get("syllables"):
            raise ValueError("The context scorer needs connected syllables")
        validate_affinity(network["model"], model["accents"]["syllables"])
        model["accents"]["affinity"] = network["model"]
        metadata["affinity"] = network["fit"]
    if args.rhythm:
        calibration = json.loads(args.rhythm.read_bytes())
        weights = calibration["model"]
        k = len(PHONES)
        sizes = [k, 4 * k, 2 * k, 2 * k, 8, 12]
        if list(map(len, weights)) != sizes or not all(
            type(v) == int and abs(v) <= 300 for row in weights for v in row
        ):
            raise ValueError("Malformed phone timing table")
        model["rhythm"] = weights
        metadata["rhythm"] = calibration["fit"]
    if args.pauses:
        breath = json.loads(args.pauses.read_bytes())
        coeffs = breath["weights"]
        if not breath["fromWave"] or len(coeffs) != 25 or not np.isfinite(coeffs).all():
            raise ValueError("Fit the comma model on recorded waveforms")
        model["pauses"] = coeffs
        metadata["pauses"] = breath["stats"]
    if args.breaks:
        source = json.loads(args.breaks.read_bytes())
        division = source["model"]

        def valid(items, n):
            return len(items) == n and np.isfinite(items).all()

        if not valid(division["values"], 9) or not all(
            w and valid(v, 4) for w, v in division["words"].items()
        ):
            raise ValueError("Expected a four-word phrase boundary model")
        model["breaks"] = division
        metadata["breaks"] = {"report": source["report"], "trainingPool": source["trainingPool"]}
    if args.performance:
        check_settings(requested, model_settings(model))
    if args.tuning:
        from performance import check_tuning, model_settings

        tuning = json.loads(args.tuning.read_bytes())
        check_tuning(tuning, model_settings(model))
        model["tuning"] = tuning
    if args.pack_sources:
        from packing import pack_filter

        for key, info in [*genmeta.items(), ("render", metadata.get("render"))]:
            if info is None:
                continue
            packed = pack_filter(model[key])
            if len(compact(packed)) < len(compact(model[key])):
                model[key] = packed
                info["storage"] = "int8-rans12"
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
        **({"connected": True} if args.connected else {}),
        **({"reductions": args.reductions} if args.reductions else {}),
        "filter": metadata,
        "particlegan": genmeta,
        **({"performance": controls} if controls else {}),
        **({"tuning": tuning} if args.tuning else {}),
        **(
            {"readout": {"blend": args.blend, "pitch_range": args.pitch_range}}
            if args.blend is not None or args.pitch_range != 1.0
            else {}
        ),
    }
    (args.out / "voice.json").write_text(json.dumps(meta, indent=2) + "\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--data", type=Path, required=True)
    p.add_argument("--filter", type=Path, required=True)
    pulses = p.add_mutually_exclusive_group(required=True)
    pulses.add_argument("--labels", type=Path, help="Fit the pulse map from training measurements")
    pulses.add_argument("--pulse-profile", type=Path, help="Use an already fitted pulse map")
    p.add_argument("--particles", type=Path, required=True)
    p.add_argument("--steps", type=int, nargs=3, required=True)
    p.add_argument(
        "--reductions",
        nargs="+",
        choices=["to", "for", "of", "was", "can", "are", "your", "we're", "the", "her", "his"],
        help="Common medial pronunciations",
    )
    p.add_argument("--affinity", type=Path, help="Conditional gesture preferences from affinity.py")
    p.add_argument("--accent-rank", type=Path, help="Gesture scoring from accent_route.py or beat_rank.py")
    p.add_argument("--rhythm", type=Path, help="Measured phone duration correction from rhythm.py")
    p.add_argument("--breaks", type=Path, help="Learned boundary preferences for long lines")
    p.add_argument("--pauses", type=Path, help="Comma model from pauses.py")
    p.add_argument("--connected", action="store_true", help="Reduce unstressed to within phrases")
    p.add_argument("--tuning", type=Path, help="Per-character filter calibration from cast_search.py")
    p.add_argument("--performance", type=Path, help="Calibrated settings from hillclimb.py")
    p.add_argument("--cycles", type=Path, help="Learned waveform residual")
    p.add_argument("--cycle-mix", type=float, default=1.0)
    p.add_argument("--alternates", type=Path, help="Policy for alternate ParticleGAN takes")
    p.add_argument("--colour", type=Path, help="Compact player calibration from phone_colour.py")
    p.add_argument("--subband", type=Path, help="Optional learned player EQ from subband.py")
    p.add_argument("--stability", type=Path, help="Fit from stability.py for adaptive pulse strength")
    p.add_argument("--phonation", type=Path, help="Conditional ParticleGAN for short changes in voicing")
    p.add_argument("--fluctuation", type=float, default=1.0)
    p.add_argument("--movement", type=float, help="Amount of local pitch and duration change")
    p.add_argument(
        "--select-breath",
        action="store_true",
        help="Select 512 shared ParticleGAN rows by training grain statistics",
    )
    p.add_argument(
        "--coverage",
        type=int,
        default=0,
        help="Fit 32-96 distinct representative ParticleGAN syllables per label",
    )
    p.add_argument("--accents", type=Path, help="Speaker and stress-conditioned vowel gestures")
    p.add_argument("--blend", type=float, help="Weight of the secondary acoustic channel")
    p.add_argument("--pitch-range", type=float, default=1.0)
    p.add_argument(
        "--pack-sources", action="store_true", help="Pack source and refinement layers when smaller"
    )
    p.add_argument("--pack", action="store_true", help="Losslessly pack the int8 acoustic layers")
    p.add_argument(
        "--selector", type=Path, help="Rank whole delivery particles using sentence stress and timing"
    )
    p.add_argument("--expressive", type=float, default=0.0)
    p.add_argument("--renderer", type=Path, help="Supervised harmonic and breath corrections")
    p.add_argument("--strength", type=float, default=1.0)
    p.add_argument(
        "--compact-words",
        action="store_true",
        help="Lossless prefix compression for the pronunciation dictionary",
    )
    p.add_argument("--words", type=int, default=12000)
    p.add_argument(
        "--credits",
        type=Path,
        default=Path(__file__).resolve().parents[2] / "vendor/face",
    )
    p.add_argument("--out", type=Path, required=True)
    args = p.parse_args()
    if args.select_breath and not args.labels:
        p.error("--select-breath needs --labels")
    build(args)
