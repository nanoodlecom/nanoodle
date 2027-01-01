"""Calibrate per-output int8 kernels using only the training inputs.

Minimize the error caused by rounding after convolution. The target is the floating point network on the same
examples. Correct for upstream rounding and choose signed bytes by coordinate
descent on the observed input covariance. The game's decoder stays unchanged.
"""

import argparse
import base64
import hashlib
import json
from copy import deepcopy
from pathlib import Path

import numpy as np
import torch
from render_train import Correction, read_data
from torch import nn
from torch.nn.utils.fusion import fuse_conv_bn_eval


def find_quantized(w, gram, limit=127):
    # Solve separately for each output channel. One positive scale is shared
    # by all the code points in a row, including the residual connection.
    scale = np.maximum(1.0e-7, abs(w).max(axis=1)) / limit
    choices = np.linspace(0.972, 1.056, 22)
    sizes = scale[:, None, None] * choices[None, :, None]
    errors = w[:, None, :] - np.rint(w[:, None, :] / sizes).clip(-limit, limit) * sizes
    costs = ((errors @ gram) * errors).sum(-1)
    s = scale * choices[np.argmin(costs, axis=1)]
    q = np.rint(w / s[:, None]).clip(-limit, limit)
    order = np.argsort(-np.diag(gram), kind="stable")
    for iteration in range(4):
        # Adjust each entry after accounting for correlated error in all
        # other inputs. Recalculate scales in closed form between passes.
        derivative = (q * s[:, None] - w) @ gram
        for j in order if iteration % 2 == 0 else order[::-1]:
            best = q[:, j] - derivative[:, j] / (gram[j, j] * s)
            new = np.rint(best).clip(-limit, limit)
            delta = (new - q[:, j]) * s
            q[:, j] = new
            derivative += delta[:, None] * gram[j]
        z = q @ gram
        s = np.maximum(1.0e-9, (z * w).sum(1) / (z * q).sum(1).clip(1.0e-14))
    return q.astype("i1"), np.round(s, 9)


def fit(x, y, weight, limit=127):
    # The unpenalized bias matches the mean, so only centered examples
    # enter the covariance. Damping controls poorly observed directions.
    mx = x.mean(0)
    my = y.mean(0)
    x = x - mx
    residual = (y - my) - x @ weight.T
    gram = x.T @ x / len(x)
    gram.flat[:: len(gram) + 1] += max(1.0e-6, 0.013 * np.diag(gram).mean())
    adjusted = weight + np.linalg.solve(gram, x.T @ residual / len(x)).T
    q, scale = find_quantized(adjusted, gram, limit)
    bias = np.round(my - (q * scale[:, None]) @ mx, 9)
    return q, scale, bias


def convolution(layer):
    return layer[0] if isinstance(layer, nn.Sequential) else layer


def design(x, conv):
    d = conv.dilation[0]
    k = conv.kernel_size[0]
    p = (k // 2) * d
    z = torch.nn.functional.pad(x, (p, p)).unfold(2, 1 + 2 * p, 1)[..., ::d]
    return z.permute(0, 2, 3, 1).flatten(0, 1).flatten(1).numpy().astype("d")


def matrices(layer, skip):
    c = fuse_conv_bn_eval(layer[0], layer[1]) if isinstance(layer, nn.Sequential) else layer
    w = c.weight.permute(0, 2, 1).clone()
    if skip:
        w[:, w.shape[1] // 2].diagonal().add_(skip)
    return w.flatten(1).numpy().astype("d"), c.bias.numpy().astype("d")


def install(layer, q, s, b, skip):
    c = convolution(layer)
    w = (q * s[:, None]).reshape(len(s), c.kernel_size[0], -1)
    c.weight.copy_(torch.from_numpy(w.transpose(0, 2, 1)))
    if skip:
        c.weight[:, :, c.kernel_size[0] // 2].diagonal().sub_(skip)
    c.bias = nn.Parameter(torch.tensor(b, dtype=torch.float32))
    if isinstance(layer, nn.Sequential):
        layer[1] = nn.Identity()


def encode(layer, q, s, b):
    conv = convolution(layer)
    return [
        conv.kernel_size[0],
        conv.dilation[0],
        s.tolist(),
        b.tolist(),
        base64.b64encode(q.tobytes()).decode("ascii"),
    ]


def capture(net, layer, inputs):
    seen = []

    def observe(module, args):
        seen.append(args[0])

    hook = convolution(layer).register_forward_pre_hook(observe)
    try:
        net(*inputs)
    finally:
        hook.remove()
    assert len(seen) == 1
    sample = design(seen[0], convolution(layer))
    return sample[:: max(1, len(sample) // 15000)]


def calibrate(net, inputs, layout, limit=127):
    quant = deepcopy(net)
    output = {}
    for (name, layer, skip), (alias, device, _) in zip(layout(net), layout(quant), strict=True):
        assert alias == name
        original = capture(net, layer, inputs)
        x = capture(quant, device, inputs)
        w, b = matrices(layer, skip)
        y = original @ w.T + b
        # Preserve both prediction heads and short first layers. Compress
        # the large internal convolutions where the parameter cost lies.
        bound = limit if len(w) * w.shape[1] >= 12000 and name not in ("head", "last") else 127
        q, s, bias = fit(x, y, w, bound)
        install(device, q, s, bias, skip)
        output[name] = encode(layer, q, s, bias)
        residual = np.mean(abs(y - x @ (s[:, None] * q).T - bias))
        print(name, "average preactivation error", round(residual, 7), flush=True)
    return output, quant


def acoustic_layout(net):
    for i, layer in enumerate(net.encode):
        yield f"encoder.{i}", layer, 0.0
    yield "time", net.duration, 0.0
    yield "expand", net.expand, 0.0
    for i, layer in enumerate(net.decode):
        yield f"decoder.{i}", layer, 0.0
    yield "head", net.last, 0.0
    if net.refine:
        for i, layer in enumerate([net.upsample, *net.fine, net.correct]):
            yield f"fine.{i}", layer, 0.0


def calibrate_acoustic(a, source, config):
    from phrases import CHARACTERS, PHONES
    from train import Articulate

    assert a.batch % 4 == 0 and 0 <= a.blend < 0.5

    def inputs(part):
        examples = []
        for index, name in enumerate(CHARACTERS):
            with np.load(a.data / (name + "-phrases.npz")) as bank:
                n = bank[part + "n"]
                x = bank[part + "x"]
                starts = n.cumsum() - n
                for i in np.linspace(0, len(n) - 1, a.batch // 4, dtype=int):
                    sample = x[starts[i] : starts[i] + n[i]].copy()
                    sample[:, len(PHONES) + index] = 1.0 - a.blend
                    sample[:, len(PHONES) + (index + 2) % 4] = a.blend
                    examples.append(torch.from_numpy(sample))
        return (nn.utils.rnn.pad_sequence(examples, batch_first=True),)

    net = Articulate.from_config(config).eval()
    net.load_state_dict(source["model"])
    params, converted = calibrate(net, inputs("train"), acoustic_layout, a.limit)
    dev = inputs("dev")
    active = dev[0].abs().sum(-1) > 0
    error = (net(*dev) - converted(*dev))[active].abs().mean().item()
    print("Development normalized acoustic MAE", error, flush=True)
    if error > 0.035 or not np.isfinite(error):
        raise ValueError("Excessive acoustic calibration error")
    source["quantized"] = params
    config["calibration"] = dict(
        source=hashlib.sha256(a.source.read_bytes()).hexdigest(),
        samples=a.batch,
        mae=error,
        **({"limit": a.limit} if a.limit != 127 else {}),
        blend=a.blend,
    )
    with a.out.open("xb") as f:
        torch.save(source, f)


def render_layout(net):
    for i, layer in enumerate(net.layers):
        yield str(i), layer, 0.72 if i and net.focus else 0.0
    yield "last", net.last, 0.0


@torch.no_grad()
def run(a):
    if not 31 <= a.limit <= 127:
        raise ValueError("Use a positive quantization limit from 31 to 127")
    torch.set_num_threads(1)
    source = torch.load(a.source, weights_only=True, map_location="cpu")
    config = source["config"]
    if "quantized" in source:
        raise ValueError("Use an uncalibrated checkpoint")
    if config.get("network") == "anchors":
        calibrate_acoustic(a, source, config)
        return
    metadata = (a.data / "index.json").read_bytes()
    if hashlib.sha256(metadata).hexdigest() != config["index"]:
        raise ValueError("Different paired training data")
    index = json.loads(metadata)
    if not config.get("detail"):
        raise ValueError("Supply the renderer with speaker channels")
    device = torch.device("cpu")

    def aligned(split):
        x, _, speaker, _ = read_data(index, a.data, split, 64, device)(0, a.batch)
        return x, torch.tensor(index["timbre"])[speaker]

    net = Correction.from_config(config).eval()
    net.load_state_dict(source["model"])
    params, converted = calibrate(net, aligned("train"), render_layout, a.limit)
    dev = aligned("dev")
    error = (net(*dev) - converted(*dev)).abs().mean().item()
    print("Development correction MAE", error, flush=True)
    if error > 0.02 or not np.isfinite(error):
        raise ValueError("Excessive calibration error")
    source["quantized"] = list(params.values())
    config["calibration"] = dict(
        source=hashlib.sha256(a.source.read_bytes()).hexdigest(),
        samples=a.batch,
        mae=error,
        **({"limit": a.limit} if a.limit != 127 else {}),
    )
    with a.out.open("xb") as f:
        torch.save(source, f)


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("data", "source", "out"):
        p.add_argument("--" + k, type=Path, required=True)
    p.add_argument(
        "--limit", type=int, default=127, help="Smaller cap to pack large convolutions more tightly"
    )
    p.add_argument("--blend", type=float, default=0.29)
    p.add_argument("--batch", type=int, default=144)
    run(p.parse_args())
