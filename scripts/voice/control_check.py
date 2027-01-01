"""Verify the timing, pitch and level control path through the exported int8 decoder."""

import argparse
import base64
import json
import subprocess
from copy import deepcopy
from pathlib import Path

import numpy as np
import torch
from export_voice import linear
from phrases import CHARACTERS, MEAS, STEPS
from train import Articulate


def int8_reference(source, calibrated=None):
    # Simulate the actual quantized kernels in torch. Check full precision
    # separately so weight rounding cannot disguise a porting error.
    net = deepcopy(source)

    def quantize(name, layer):
        _, _, scale, bias, encoded = calibrated[name] if calibrated else linear(layer)
        conv = layer[0] if isinstance(layer, torch.nn.Sequential) else layer
        weights = np.frombuffer(base64.b64decode(encoded), dtype="i1")
        kernel = conv.kernel_size[0]
        dequant = weights.reshape(len(scale), -1) * np.array(scale)[:, None]
        conv.weight.copy_(torch.from_numpy(dequant.reshape(len(scale), kernel, -1).transpose(0, 2, 1)))
        conv.bias = torch.nn.Parameter(torch.tensor(bias))
        if isinstance(layer, torch.nn.Sequential):
            layer[1] = torch.nn.Identity()

    from calibrated import acoustic_layout

    for name, layer, _ in acoustic_layout(net):
        quantize(name, layer)
    return net


@torch.no_grad()
def check(args):
    torch.set_num_threads(1)
    state = torch.load(args.source, map_location="cpu", weights_only=True)
    c = state["config"]
    assert c["guided"]
    net = Articulate.from_config(c).eval()
    net.load_state_dict(state["model"])
    original = net
    net = int8_reference(original, state.get("quantized"))
    for name in CHARACTERS:
        with np.load(args.data / (name + "-phrases.npz")) as bank:
            n = bank["devn"][0]
            x = bank["devx"][:n]
        features = torch.from_numpy(x)[None]
        base = net(features)
        change = torch.zeros_like(base)
        where = int(np.flatnonzero(x[:, -9] > 0.5)[0])
        change[:, where, 0] = 0.11
        shape = change[:, :, 1:].reshape(1, n, STEPS, MEAS)
        shape[:, where, :, 0] = torch.tensor([-0.5, -0.5, 0.0, 0.6, 1.5, 1.6, 1.0, 0.7, 0.25])
        shape[:, where, :, 1] = torch.tensor([0.0, 0.1, 0.2, 0.2, 0.25, 0.2, 0.15, 0.1, 0.0])
        normalized = change / state["scale"]
        controls = net.guides(torch.cat([normalized[:, :, :1], normalized], -1))
        hook = net.duration.register_forward_hook(
            lambda _, inputs, result, controls=controls: result + controls.transpose(1, 2)
        )
        moved = net(features)
        hook.remove()
        expected = (torch.cat([base, moved]) * state["scale"] + state["center"]).numpy()
        payload = json.dumps({"x": x.flatten().tolist(), "emphasis": change.flatten().tolist()})
        js = subprocess.run(
            ["node", str(Path(__file__).with_name("control_probe.mjs")), str(args.model), str(c["features"])],
            input=payload.encode(),
            stdout=subprocess.PIPE,
            check=True,
        )
        rendered = np.frombuffer(js.stdout, dtype="<f4").reshape(expected.shape)
        loss = np.abs(expected - rendered).mean()
        fp = (original(features) * state["scale"] + state["center"]).numpy()
        quant = abs(rendered[0] - fp[0]).mean()
        delta = np.diff(rendered, axis=0)[0]
        diff = abs(delta - np.diff(expected, axis=0)[0])
        effect = abs(delta[where, 1:].reshape(-1, MEAS)[:, 10:]).mean()
        print(
            name,
            "fp32",
            round(float(quant), 6),
            "mae",
            round(float(loss), 6),
            "control",
            round(float(diff.mean()), 6),
            "spectral effect",
            round(float(effect), 6),
        )
        assert np.isfinite(rendered).all() and abs(delta[where, 0] - 0.11) < 2.0e-6
        assert loss < 0.0001 and diff.mean() < 0.0001 and effect > 0.005


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    for key in ("data", "source", "model"):
        parser.add_argument("--" + key, type=Path, required=True)
    check(parser.parse_args())
