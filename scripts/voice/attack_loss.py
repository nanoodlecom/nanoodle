"""Training-only objective for the speed of amplitude changes in speech.

Use the same frequency boundaries as modulation.py. Training clips are
short, so this objective keeps only the four bands above 6 Hz. A causal
128-sample FIR approximation to each Butterworth filter lets autograd
work directly on the waveform emitted by the learned renderer.
"""

import numpy as np
import torch
from modulation import FILTERS, RATES, SR, STEP
from scipy import signal
from torch import nn
from torch.nn import functional as F


class EnvelopeLoss(nn.Module):
    def __init__(self, length):
        super().__init__()
        if length < 4000 or length % STEP:
            raise ValueError("Need at least 250 ms aligned to the 2 ms measurement grid")
        impulse = np.zeros(128)
        impulse[0] = 1.0
        kernels = np.stack([signal.sosfilt(s, impulse) for s in FILTERS])
        self.register_buffer("kernels", torch.from_numpy(kernels[:, None, ::-1].astype("f")))
        win = np.hanning(STEP * 4)
        self.register_buffer("bandWindow", torch.tensor(win / win.sum(), dtype=torch.float32)[None, None])
        self.length = length
        n = length // STEP + 1
        self.n = 2 ** (max(n, 512) - 1).bit_length()
        t = signal.windows.tukey(n, alpha=0.28)
        self.register_buffer("timeWindow", torch.from_numpy(t.astype("f")))
        f = np.fft.rfftfreq(self.n, 1 / SR)
        pooling = np.stack([(f >= lo) & (f < hi) for lo, hi in RATES[2:]], axis=1)
        self.register_buffer("group", torch.from_numpy(pooling.astype("f")))
        self.register_buffer("weights", torch.tensor([0.30, 0.70, 1.0, 1.0]))

    def features(self, wave):
        if wave.ndim != 2 or wave.shape[-1] != self.length:
            raise ValueError("Different clip length")
        x = wave - wave.mean(-1, keepdim=True)
        x = x * (x.square().mean(-1, keepdim=True) + 1.0e-9).rsqrt()
        bands = F.conv1d(F.pad(x[:, None], (self.kernels.shape[-1] - 1, 0)), self.kernels)
        power = F.conv1d(
            bands.reshape(-1, 1, self.length).square(), self.bandWindow, padding=2 * STEP, stride=STEP
        ).reshape(len(wave), len(FILTERS), -1)
        e = (power + 10**-5.5).pow(0.25)
        w = self.timeWindow
        relative = e * w.sum() / (e * w).sum(-1, keepdim=True) - 1.0
        power = torch.fft.rfft(w * relative, n=self.n, dim=-1).abs().square()
        energy = (power @ self.group) * (2 / self.n) / w.square().sum()
        return (energy + 1.0e-6).log()

    def forward(self, generated, reference):
        a = self.features(generated)
        with torch.no_grad():
            b = self.features(reference)
            active = reference.square().mean(-1, keepdim=True).gt(1.0e-6)[:, :, None]
        residual = (a - b) * active
        # Local matching protects individual phones. The second moment
        # across recordings detects persistent losses in fast dynamics.
        count = active.sum().clamp_min(1)
        local = (torch.sqrt(residual.square() + 0.12**2) - 0.12).sum(0) / count
        systematic = (residual.sum(0) / count).square()
        return ((local + 0.55 * systematic) * self.weights).mean()
