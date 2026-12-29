"""Screen ParticleGAN particles on the training set. Export the generators, not a lookup table."""

import argparse
import base64
import hashlib
import json
from pathlib import Path

import numpy as np
import torch

from gestures import GROUPS, pool, segments
from prosody import features, predict, select


def quantize(x):
    scale = np.maximum(np.max(np.abs(x), axis=1) / 127, 1e-10)
    q = np.rint(x / scale[:, None]).astype("i1")
    return q * scale[:, None], [scale.tolist(), base64.b64encode(q.tobytes()).decode()]


def choices(generated, train):
    # Conservative central take plus seven alternatives. A quantile on the
    # dominant channel and two timing coordinates keeps the takes interpretable.
    target = np.mean(train, axis=0)
    dominant = target[:-2].argmax()
    selected = []
    for loud, attack, release in [
        (50, 50, 50),
        (10, 25, 30),
        (90, 75, 70),
        (50, 10, 15),
        (50, 90, 85),
        (70, 15, 70),
        (30, 75, 25),
        (90, 25, 40),
    ]:
        goal = target.copy()
        if selected:
            for axis, q in [(dominant, loud), (-2, attack), (-1, release)]:
                goal[axis] = np.percentile(train[:, axis], q)
        cost = np.mean(((generated - goal) / np.maximum(0.04, train.std(0))) ** 2, axis=1)
        cost[selected] = np.inf
        selected.append(int(cost.argmin()))
    return selected


def mae(x, y):
    return round(float(np.mean(np.abs(x - y))), 6)


def screen(root, group, data):
    saved = torch.load(root / (group + ".pt"), map_location="cpu", weights_only=True)  # own checkpoints only
    c = saved["config"]
    if saved["step"] != c["steps"]:
        raise ValueError("Finish training before exporting " + group)
    labels, axes = c["labels"], c["axes"]
    if {k: hashlib.sha256(v.tobytes()).hexdigest() for k, v in data.items()} != c["data"]:
        raise ValueError("The training set has changed.")
    params = {k: v.numpy() for k, v in saved["g"].items()}
    z = saved["particles"].float().numpy()
    layers = []
    full, served = z, z
    for i in [0, 2, 4]:
        weight, bias = params[f"{i}.weight"], params[f"{i}.bias"]
        if i == 4 and "center" in c:
            # Fold the inverse training normalization into the output rows.
            factor = 2 * np.asarray(c["scale"], dtype=np.float32)
            weight = weight * factor[:, None]
            bias = bias * factor + 2 * np.asarray(c["center"], dtype=np.float32) - 1
        w, (scale, encoded) = quantize(weight)
        layers.append([scale, encoded, bias.tolist()])
        full = full @ weight.T + bias
        served = served @ w.T + bias
        if i < 4:
            full = np.maximum(0.2 * full, full)
            served = np.maximum(0.2 * served, served)

    def decode(x):
        return ((x + 1) / 2).reshape(-1, len(labels), len(axes)).clip(0, 1)

    reference, samples = decode(full), decode(served)
    if not np.isfinite(samples).all():
        raise ValueError("Nonfinite gestures")
    selected, latents = [], []
    for k, label in enumerate(labels):
        indexes = choices(samples[:, k], data[label])
        selected.append(samples[indexes, k])
        latents.append(z[indexes])
    selected = np.stack(selected)
    model = dict(
        labels=labels,
        axes=axes,
        layers=layers,
        z=z.shape[1],
        takes=selected.shape[1],
        particles=base64.b64encode(np.array(latents).astype("<f4").tobytes()).decode(),
    )

    return model, selected, samples, mae(reference, samples), c, saved["seconds"], z


def context_codes(nets, labels, train, data):
    tables = {}
    for name, net in zip(labels, nets):
        samples = net[2][:, 0]
        ids = select(data[name], features(train, name), samples)
        net[0]["context"] = base64.b64encode(net[6][ids].astype("<f4").tobytes()).decode()
        tables[name] = samples[ids]
    return tables


def context_scores(tables, labels, held, test, selected, centers):
    report, reference, all_data = {}, {}, []
    for i, name in enumerate(labels):
        x = features(held, name)
        y = predict(x, tables[name])
        target = test[name]
        static = np.broadcast_to(selected[i, 0], target.shape)
        mean = np.broadcast_to(centers[i], target.shape)
        all_data.append((target, static, mean, y))
        reference[name] = dict(x=x[:24].tolist(), y=y[:24].tolist())
        report[name] = dict(staticMAE=mae(static, target), contextMAE=mae(y, target))
    target, static, mean, y = (np.concatenate(cols) for cols in zip(*all_data))
    scores = dict(
        segments=len(y),
        staticMAE=mae(static, target),
        contextMAE=mae(y, target),
        meanMAE=mae(mean, target),
        staticPoseMAE=mae(static[:, :-2], target[:, :-2]),
        contextPoseMAE=mae(y[:, :-2], target[:, :-2]),
        perGesture=report,
    )
    return scores, reference


def export(root, group, separate, split):
    data = pool(root, group, "train")
    labels = list(data)
    if separate:
        nets = [screen(root, k, {k: v}) for k, v in data.items()]
    else:
        nets = [screen(root, group, data)]
    models = [x[0] for x in nets]
    selected = np.concatenate([x[1] for x in nets])
    samples = np.concatenate([x[2] for x in nets], axis=1)
    quantization = float(np.mean([x[3] for x in nets]))
    c = {k: v for k, v in nets[0][4].items() if k not in ("center", "scale", "data", "labels")}
    c["labels"] = labels
    c["data"] = {k: v for net in nets for k, v in net[4]["data"].items()}
    tables = (
        context_codes(nets, labels, segments(root, "train"), data) if separate and group != "expression" else {}
    )
    # The evaluation set enters only here. Agreement with designed target controls is
    # not evidence that a performance looks natural or matches a human actor.
    test = pool(root, group, split)
    centers = np.array([data[k].mean(0) for k in labels])
    actual = np.array([test[k].mean(0) for k in labels])
    spread = np.array([test[k].std(0) for k in labels])

    def closest(x):
        return np.sum((x[..., None, :-2] - centers[:, :-2]) ** 2, axis=-1).argmin(axis=-1)

    neighbors = closest(selected) == np.arange(len(labels))[:, None]
    fractions = np.arange(0.025, 1, 0.05)
    q = np.quantile(samples, fractions, axis=0)
    qt = np.stack([np.quantile(test[k], fractions, axis=0) for k in labels], axis=1)
    report = dict(
        stepsPerNetwork=c["steps"],
        networks=len(nets),
        seconds=round(sum(net[5] for net in nets), 2),
        config=c,
        trainCount={k: len(data[k]) for k in labels},
        testCount={k: len(test[k]) for k in labels},
        particlesPerNetwork=len(samples),
        quantizationMAE=round(quantization, 6),
        quantileMAE=mae(q, qt),
        constantQuantileMAE=mae(centers[None], qt),
        generatorMeanMAE=mae(samples.mean(0), actual),
        generatorStdMAE=mae(samples.std(0), spread),
        testStd=round(float(spread.mean()), 6),
        generatorStd=round(float(samples.std(0).mean()), 6),
        centerTakeMAE=mae(selected[:, 0, :], actual),
        trainMeanMAE=mae(centers, actual),
        wrongHeadMAE=mae(np.roll(selected[:, 0, :], 1, axis=0), actual),
        nearestTrainCenter=int(neighbors.sum()),
        selected=neighbors.size,
        meanErrors={label: mae(samples[:, k].mean(0), actual[k]) for k, label in enumerate(labels)},
    )
    reference = {}
    if tables:
        report["context"], reference = context_scores(
            tables, labels, segments(root, split), test, selected, centers
        )
        print("Context", {k: v for k, v in report["context"].items() if k != "perGesture"})
    print(group, {k: v for k, v in report.items() if not isinstance(v, dict)})
    return models, report, selected.tolist(), reference


def main(root, separate, split):
    models, measures, reference = [], {"split": split, "individual": separate}, {}
    context = {}
    for group in GROUPS:
        block, measures[group], reference[group], cases = export(root, group, separate, split)
        context.update(cases)
        models.extend(block)
    js = (
        "// Generated by scripts/face/export.py. See NOTICE.md.\nexport const GENERATORS = "
        + json.dumps(models, separators=(",", ":"))
        + ";\n"
    )
    (root / "gestures.mjs").write_text(js)
    measures["sha256"] = hashlib.sha256(js.encode()).hexdigest()
    (root / "gestures.json").write_text(json.dumps(measures, indent=2) + "\n")
    (root / "prosody-reference.json").write_text(json.dumps(context) + "\n")
    (root / "gesture-reference.json").write_text(json.dumps(reference) + "\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", type=Path, default=Path("face-runs"))
    p.add_argument("--individual", action="store_true")
    p.add_argument("--split", choices=["dev", "test"], default="dev")
    args = p.parse_args()
    main(args.out, args.individual, args.split)
