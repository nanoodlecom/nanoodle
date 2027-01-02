"""Fit the int8 grid to the trained generator using only training inputs.

A weight can be represented accurately in isolation yet affect many correlated
bands at once. Match the actual activations of the deployed sequence of
quantized layers, including the learned projection of each serving particle.
"""

import argparse
import hashlib
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import torch
from calibrated import fit
from sequence import Sequence, component, source
from sequence_data import dataset
from sequence_export import codes, encoded, packed_net, quantize


def capture(net, index, conditions, z):
    """Collect at most 16k rows in the player's (tap, channel) order."""
    layer = net.convs[index]
    samples = []
    padding = (layer.k // 2) * layer.d

    def record(_, args):
        v = torch.nn.functional.pad(args[0], (padding, padding))
        patches = v.unfold(2, 1 + 2 * padding, 1)[..., :: layer.d]
        samples.append(patches.permute(0, 2, 3, 1).flatten(0, 1).flatten(1))

    hook = layer.register_forward_pre_hook(record)
    try:
        net(conditions, z)
    finally:
        hook.remove()
    (x,) = samples
    step = max(1, len(x) // 16000)
    return x[::step].double().numpy()


@torch.no_grad()
def calibrate(a):
    state = torch.load(a.checkpoint, map_location="cpu", weights_only=True)
    if "quantized" in state:
        raise ValueError("Supply a pre-calibration checkpoint")
    config = state["config"]
    name, count = config["group"], 64
    module = "phones" if name == "phones" else "voice"
    template = component(source(a.base, module), name)
    options = SimpleNamespace(
        base=a.base,
        group=name,
        data=a.data,
        extra=a.extra,
        batch=config["batch"],
        device="cpu",
    )
    # Some paired data preparations compute training-only normalization.
    # No evaluation batch can contribute to fitting the conversion.
    with torch.enable_grad():
        (train, dev), digest = dataset(options, template)
    if digest != config["data"]:
        raise ValueError("Calibration data differs from training")
    exported, info = quantize(state, template, count)
    net = Sequence(name, template, config["z"], 0)
    net.load_state_dict(state["generator"])
    quant = packed_net(name, exported)
    z, table = state["z"][info["rows"]], codes(exported)
    n = a.samples
    ids = torch.arange(n) % count
    inputs = torch.cat([train(k).x for k in range((n + options.batch - 1) // options.batch)])[:n]
    calibrated = []
    for i, (layer, target) in enumerate(zip(net.convs, quant.convs, strict=True)):
        exact = capture(net, i, inputs, z[ids])
        rounded = capture(quant, i, inputs, table[ids])
        w = layer.weight.view(len(layer.bias), -1, layer.k).transpose(1, 2).flatten(1).double().numpy()
        goal = exact @ w.T + layer.bias.double().numpy()
        if i == 0:
            shift = net.lift(z[ids]) - quant.lift(table[ids])
            expanded = shift.repeat_interleave(inputs.size(1), dim=0)
            goal += expanded[:: max(1, len(expanded) // 16000)].double().numpy()
        limit = a.limit if w.size >= 12000 and i + 1 != len(net.convs) else 127
        q, scale, bias = fit(rounded, goal, w, limit)
        raw = torch.from_numpy(q)
        actual = (raw.float() * torch.from_numpy(scale).float()[:, None]).view(len(bias), layer.k, -1)
        target.weight.copy_(actual.transpose(1, 2).flatten(1))
        target.bias.copy_(torch.from_numpy(bias))
        calibrated.append([layer.k, layer.d, scale.tolist(), bias.tolist(), encoded(raw)])
    state["quantized"] = calibrated
    state["calibration"] = {
        "sha256": hashlib.sha256(a.checkpoint.read_bytes()).hexdigest(),
        "samples": n,
        "rows": count,
        "limit": a.limit,
    }
    test = dev(0).x
    chosen = torch.arange(len(test)) % count
    old = packed_net(name, exported)
    goal = net(test, z[chosen])
    before = (goal - old(test, table[chosen])).abs().mean().item()
    after = (goal - quant(test, table[chosen])).abs().mean().item()
    if not np.isfinite(after):
        raise ValueError("Non-finite quantized activations")
    print(
        name,
        state["fit"]["step"],
        "development MAE",
        round(before, 7),
        "to",
        round(after, 7),
        flush=True,
    )
    with a.out.open("xb") as f:
        torch.save(state, f)


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for key in ("base", "checkpoint", "data", "out"):
        p.add_argument("--" + key, required=True, type=Path)
    p.add_argument("--extra", type=Path)
    p.add_argument("--limit", type=int, default=127)
    p.add_argument("--samples", type=int, default=256)
    a = p.parse_args()
    if not 1 <= a.limit <= 127 or a.samples < 64:
        p.error("Use a 1 to 127 int8 limit and at least 64 conditions")
    torch.set_num_threads(1)
    calibrate(a)


if __name__ == "__main__":
    main()
