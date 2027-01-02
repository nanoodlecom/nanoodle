"""Conditional temporal generators for game speech, initialized from a released voice.

Each generator has its own learned ParticleGAN prior. One latent vector is
shared by all frames of a word or phrase, so timing is coherent within it.
The projection and every convolution participate in the same generator update.
"""

import hashlib
import json
import math

import numpy as np
import torch
from packing import unpack_bytes
from torch import nn
from torch.nn import functional as F

GROUPS = ("phones", "filter", "affinity", "render", "stability", "subband")
START = {
    "voice": "14ccdbdf883f98e9be7ceec84d9035a203aff1d680d96d2fcf707f3389a9a87e",
    "phones": "7ba91da28a9c750dd4878750b89c888b897ed7b2b7056c1a8f72976b87275dd3",
}


def source(root, module):
    raw = (root / (module + ".mjs")).read_bytes()
    if hashlib.sha256(raw).hexdigest() != START[module]:
        raise ValueError("Use the Studio 3 weights as initialization for " + module)
    return json.loads(raw.decode().split(" = ", 1)[1].strip().removesuffix(";"))


def component(voice, name):
    if name == "phones":
        return voice
    if name == "affinity":
        return voice["accents"]["affinity"]
    return voice[name]


def rows(model):
    if "layers" in model:
        return model["layers"]
    return [
        *model["encoder"],
        model["time"],
        model["expand"],
        *model["decoder"],
        model["head"],
        *model["fine"],
    ]


def decode(layer, counts):
    k, d, scale, bias, payload = layer
    q = np.frombuffer(unpack_bytes(payload, counts), dtype="i1").reshape(len(scale), k, -1)
    w = (q * np.asarray(scale, "d")[:, None, None]).astype("f")
    return (
        k,
        d,
        torch.from_numpy(w.transpose(0, 2, 1).copy()),
        torch.tensor(bias, dtype=torch.float32),
    )


class Tap(nn.Module):
    def __init__(self, layer, counts):
        super().__init__()
        k, d, w, b = decode(layer, counts)
        self.k = k
        self.d = d
        self.weight = nn.Parameter(w.flatten(1))
        self.bias = nn.Parameter(b)

    def forward(self, x):
        w = self.weight.view(len(self.bias), -1, self.k)
        return F.conv1d(x, w, self.bias, padding=(self.k // 2) * self.d, dilation=self.d)


class Sequence(nn.Module):
    def __init__(self, name, model, z_dim, amount):
        super().__init__()
        self.name = name
        self.convs = nn.ModuleList(Tap(v, model.get("counts")) for v in rows(model))
        self.shortcut = model.get("shortcut", 0)
        self.slope = {"filter": 0.0, "render": 0.12, "phones": 0.0}.get(name, 0.1)
        channels = len(self.convs[0].bias)
        self.lift = nn.Linear(z_dim, channels, bias=False)
        # Fixed cosine basis gives every input a path through the nonlinearity
        # from the first step. ParticleGAN then trains the whole projection.
        i = torch.arange(channels, dtype=torch.float32)[:, None]
        basis = torch.cos((i + 0.5) * (1 + torch.arange(z_dim)) * (math.pi / channels))
        with torch.no_grad():
            self.lift.weight.copy_(basis * amount * math.sqrt(2.0 / z_dim))

    def forward(self, condition, z):
        value = condition.transpose(1, 2)
        y = self.convs[0](value)
        if z is not None:
            y = y + self.lift(z).unsqueeze(-1)
        y = F.leaky_relu(y, self.slope)
        if self.name == "filter":
            return self.acoustics(value, y)
        valid = value.abs().sum(1, keepdim=True) > 0 if self.name == "affinity" else None
        if valid is not None:
            y = y * valid
        for j in range(1, len(self.convs) - 1):
            y = F.leaky_relu(self.convs[j](y), self.slope)
            if valid is not None:
                y = y * valid
        return self.convs[-1](y).transpose(1, 2)

    def acoustics(self, inputs, y):
        valid = inputs.abs().sum(1, keepdim=True) > 0
        y = y * valid
        local = y[:, : self.shortcut]
        n, _, length = y.shape
        for j in range(1, 7):
            y = F.relu(self.convs[j](y)) * valid
        duration = self.convs[7](y).transpose(1, 2)

        def upsample(x):
            return x.reshape(n, 3, -1, x.size(2)).permute(0, 2, 3, 1).flatten(2)

        anchors = valid.repeat_interleave(3, dim=2)
        y = upsample(F.relu(self.convs[8](torch.cat([y, local], dim=1)))) * anchors
        for j in (9, 10):
            y = F.relu(self.convs[j](y)) * anchors
        rough = self.convs[11](y).transpose(1, 2).reshape(n, length * 9, -1)
        steps = anchors.repeat_interleave(3, dim=2)
        y = upsample(F.relu(self.convs[12](y))) * steps
        for j in (13, 14):
            y = F.relu(self.convs[j](y)) * steps
        detail = self.convs[15](y).transpose(1, 2)
        return torch.cat([duration, (rough + detail).reshape(n, length, -1)], dim=2)
