"""Pitch-synchronous supervision for the speech filter during training.

Compare how rapidly successive voiced periods lose coherence in five
frequency bands. Pool stable vowels, entrances and releases separately.
This uses aligned training tracks. The offline listener in coherence.py
instead estimates its own pitch from each complete synthesized line.
"""

import numpy as np
import torch
from coherence import BANDS
from naturalness import HOP, HZ
from scipy import signal
from torch import nn
from torch.nn import functional as F


class CycleLoss(nn.Module):
    def __init__(self, resolution=96):
        super().__init__()
        if resolution < 32 or resolution % 2:
            raise ValueError("Use at least 32 samples per period and an even resolution")
        self.resolution = resolution
        # Linear phase and centred windows keep a common clock across bands.
        filters = np.stack([signal.firwin(129, b, pass_zero=False, fs=HZ) for b in BANDS])
        self.register_buffer("filters", torch.tensor(filters[:, None], dtype=torch.float32))
        self.register_buffer("offset", (torch.arange(resolution * 5) / resolution - 2.5).float())
        taper = torch.hann_window(resolution * 2, periodic=False)
        self.register_buffer("window", taper / taper.sum())

    def stats(self, wave, grid):
        bands = F.conv1d(wave[:, None], self.filters, padding=64)
        value = F.grid_sample(bands[:, :, None, :], grid, align_corners=True, mode="bilinear")
        power = value.square().unflatten(-1, (5, self.resolution)).mean(-1)
        # Clip relative to the reading level. Silent regions cannot dominate
        # a log ratio, and a global gain does not change the measurements.
        total = wave.square().mean(-1).clamp_min(1.0e-8)[:, None, None, None]
        floor = total * 1.0e-6
        energy = (power / total + 1.0e-6).log()
        roughness = energy.diff(n=2, dim=-1).abs().mean(-1)

        def coherence(lag):
            start = (3 - lag) * self.resolution // 2
            a = value[..., start : start + 2 * self.resolution]
            b = value[..., start + lag * self.resolution : start + (lag + 2) * self.resolution]
            m = self.window
            left = (a.square() * m).sum(-1) + floor[..., 0]
            right = (b.square() * m).sum(-1) + floor[..., 0]
            agreement = (a * b * m).sum(-1) * (left * right).rsqrt()
            return -(1.0 - agreement).clamp(0.001, 1.3).log() * 0.5

        return torch.stack((coherence(1), coherence(3), energy.mean(-1) * 0.34, roughness), -1)

    def forward(self, y, reference, labels):
        """The first and third tracks are frequency in Hz and voiced fraction."""
        frames = labels.shape[1]
        if y.shape != reference.shape or y.shape != (len(labels), frames * HOP) or frames < 20:
            raise ValueError("Need matching voiced tracks and waveforms, at least 100 ms")
        with torch.no_grad():
            at = torch.arange(8, frames - 8, 3, device=y.device)
            pitch = labels[:, at, 0].clamp(70.0, 360.0)
            position = at[None, :, None] * HOP + self.offset * (HZ / pitch[:, :, None])
            x = 2 * position / (y.shape[1] - 1) - 1
            grid = torch.stack((x, torch.zeros_like(x)), dim=-1)
            voice = labels[..., 2].clamp(0, 1)
            before, now, after = [voice[:, at + i] for i in (-5, 0, 5)]
            core = before * now * after
            rise = (1 - before) * now
            fall = now * (1 - after)
            weight = torch.stack((core, rise, fall), 0)[:, :, None, :, None]
            target = self.stats(reference, grid)
        delta = self.stats(y, grid) - target
        # Both a matching local shape and an unbiased average matter.
        count = weight.sum((1, 3)).clamp_min(1.0)
        local = (delta.square() + 0.015**2).sqrt() - 0.015
        per = (local * weight).sum((1, 3)) / count
        bias = (delta * weight).sum((1, 3)) / count
        return (per + 0.9 * bias.square()).mean()
