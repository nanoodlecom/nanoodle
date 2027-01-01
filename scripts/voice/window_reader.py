"""Listen for consonants and transitions across phone boundaries during training.

A duration-independent phone classifier can give full credit to a short
consonant that gets lost during playback. Here each observation spans
about 20 milliseconds in real time. Its contribution from neighbouring
phones depends on the predicted durations. The training-only network
gets neither the sequence of text labels nor a speaker ID.
"""

import torch
from phrases import MEAS, STEPS
from torch import nn
from torch.nn import functional as F
from train import N, data_order

CHANNELS = 9 + 32


def adjacent(x):
    zero = torch.zeros_like(x[:, :1])
    return torch.cat((zero, x[:, :-1]), 1), torch.cat((x[:, 1:], zero), 1)


class Windows(nn.Module):
    def __init__(self, center, scale):
        super().__init__()
        self.register_buffer("units", torch.stack([center[0], scale[0]]))
        self.register_buffer("fraction", (torch.arange(STEPS) + 0.5) / STEPS)
        self.register_buffer("at", torch.tensor([0.0, 0.0, 0.22, 0.50, 0.78, 1.0, 1.0]))
        self.register_buffer("offset", torch.tensor([-11.0, 0.0, 0.0, 0.0, 0.0, 0.0, 11.0]))

    def forward(self, value, active):
        """Pool on the phone clock. Pause features are audible, padding is absent."""
        duration = 80.0 * (self.units[0] + self.units[1] * value[..., 0:1]).exp().clamp(0.32, 3.2)
        duration = duration * active[..., None]
        before, after = adjacent(duration)
        t = torch.cat(
            [(self.fraction - 1.0) * before, self.fraction * duration, duration + self.fraction * after],
            dim=2,
        )
        at = self.at * duration + self.offset
        distance = (at.unsqueeze(-1) - t.unsqueeze(-2)) / 8.6
        weight = torch.exp(-0.5 * distance.square()).unflatten(-1, (3, STEPS))
        extent = torch.cat([before, duration, after], -1)
        weight = (weight * extent[:, :, None, :, None]).flatten(-2)
        weight = weight / weight.sum(-1, keepdim=True).clamp_min(0.0001)

        frames = value[..., 1:].unflatten(-1, (STEPS, MEAS))
        bands = frames[..., 10:].unflatten(-1, (32, 2)).mean(-1)
        shape = bands - bands.mean(-1, keepdim=True)
        features = torch.cat([frames[..., 1:10], shape], -1)
        left, right = adjacent(features)
        x = torch.cat([left, features, right], -2)
        return (weight @ x).flatten(-2) * active[..., None]


def labels(x):
    phone = x[:, :, :N]
    token = phone.argmax(2)
    left, right = adjacent(token)
    return torch.stack([token, left, right], -1)


class WindowReader(nn.Module):
    def __init__(self, center, scale):
        super().__init__()
        self.windows = Windows(center, scale)
        self.read = nn.Sequential(
            nn.Linear(7 * CHANNELS, 224), nn.SiLU(), nn.Linear(224, 160), nn.SiLU(), nn.Linear(160, N * 3)
        )

    def recognize(self, x):
        return self.read(x).unflatten(-1, (3, N))

    def error(self, logits, target):
        ce = F.cross_entropy(logits.reshape(-1, N), target.long().reshape(-1), reduction="none")
        center, left, right = ce.reshape(-1, 3).unbind(-1)
        return center + 0.14 * (left + right)

    def forward(self, out, x, weight):
        active = x[:, :, :N].sum(-1) > 0.5
        target = labels(x)
        features = self.windows(out, active)
        cost = self.error(self.recognize(features), target).reshape(weight.shape)
        return (weight * cost).sum() / weight.sum().clamp_min(1.0)


def fit(train, dev, center, scale, steps):
    reader = WindowReader(center, scale).to(center.device)

    @torch.no_grad()
    def pairs(x, y):
        mask = y[..., 0] > 0.9
        inputs = []
        for phones, values in zip(x.split(48), y.split(48), strict=True):
            active = phones[:, :, :N].sum(2) > 0.5
            inputs.append(reader.windows(values[..., 1:], active)[values[..., 0] > 0.9])
        return torch.cat(inputs), labels(x)[mask]

    first = pairs(*train)
    batch = data_order(first, 2048)
    opt = torch.optim.AdamW(reader.parameters(), lr=0.003, weight_decay=0.08, fused=center.is_cuda)
    schedule = torch.optim.lr_scheduler.OneCycleLR(opt, 0.003, steps, pct_start=0.1)
    for i in range(steps):
        x, y = batch(i)
        loss = reader.error(reader.recognize(x), y).mean()
        opt.zero_grad(set_to_none=True)
        loss.backward()
        opt.step()
        schedule.step()
    reader.requires_grad_(False).eval()
    signal, correct = pairs(*dev)
    accuracy = (reader.recognize(signal).argmax(-1) == correct).float().mean(0)
    print("Window reader development accuracy for current, before, after", accuracy.tolist(), flush=True)
    return reader
