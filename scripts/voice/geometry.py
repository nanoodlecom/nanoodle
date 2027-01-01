"""Change coordinates for training a conditional ParticleGAN.

Partially whiten correlated measurements and optionally emphasize directions
that distinguish classes. Both matrices are fixed from training data only.
The inverse folds into the generator's last linear layer. Shapes, class
labels, learned particle table and playback cost remain unchanged.
"""

import numpy as np


def coordinates(groups, fraction, focus):
    if not 0 <= fraction <= 1 or not 1 <= focus <= 6 or len(groups) < 2:
        raise ValueError("Use a whitening fraction and class focus between 1 and 6")
    d = groups[0].shape[1]
    within = np.zeros((d, d))
    centers = []
    for x in groups:
        if x.ndim != 2 or len(x) < 2 or x.shape[1] != d or not np.isfinite(x).all():
            raise ValueError("Expected aligned class measurements")
        y = x.astype("d")
        centers.append(y.mean(0))
        y -= centers[-1]
        within += y.T @ y / (len(y) * len(groups))
    centered = np.array(centers) - np.mean(centers, axis=0)
    between = centered.T @ centered / len(groups)
    total = within + between
    power = np.trace(total)
    if power <= 0:
        raise ValueError("All classes are constant")
    if fraction == 0 and focus == 1:
        return np.eye(d, dtype="f"), np.eye(d, dtype="f")
    s, u = np.linalg.eigh(total)
    # Limit amplification of quantization and measurement noise, especially
    # when a gesture contains several near-identical pitch coordinates.
    relative = (s / (power / d)).clip(0.055)
    t = (u * relative ** (-0.5 * fraction)) @ u.T
    if focus != 1:
        s, u = np.linalg.eigh(t.T @ between @ t)
        strength = s.clip(0) / (s.clip(0) + 0.05 * power / d)
        t = t @ ((u * (1.0 + (focus - 1.0) * strength)) @ u.T)
    t *= np.sqrt(power / np.trace(t.T @ total @ t))
    return t.astype("f"), np.linalg.inv(t).astype("f")


class ConditionalScore:
    """Optional auxiliary CRPS for a *balanced* conditional ParticleGAN batch.

    Measure absolute distance to 256 equally spaced quantiles of each
    training population, with a diversity term from distinct generated
    examples of that same label. Score individual channels and first
    differences. This consumes exactly the current ParticleGAN minibatch.
    No other draws or inference parameters are introduced.
    """

    def __init__(self, groups, inverse, batch, device, bins=256):
        import torch

        self.classes = len(groups)
        self.per = batch // self.classes
        if batch % self.classes or self.per < 2 or bins < 2:
            raise ValueError("Need at least two generated examples per class")
        d = groups[0].shape[1]
        axes = np.eye(d, dtype="f")
        axes = np.column_stack([axes, np.diff(axes, axis=1)])
        if inverse is not None:
            axes = inverse @ axes
        measured = [x @ axes for x in groups]
        scale = np.concatenate(measured).std(0).clip(0.068) * 2.5
        self.axes = torch.as_tensor(axes / scale, device=device, dtype=torch.float32)
        self.prepare(measured, scale, bins, device)

    def prepare(self, measured, scale, bins, device):
        import torch

        q = (np.arange(bins) + 0.5) / bins
        data = np.stack([np.quantile(x, q, axis=0).T / scale[:, None] for x in measured])
        self.points = torch.as_tensor(data, device=device, dtype=torch.float32).contiguous()
        self.prefix = torch.nn.functional.pad(self.points.cumsum(-1), (1, 0))
        self.coefficient = (torch.arange(self.per, device=device) * 2 + 1 - self.per) / (self.per - 1.0)
        # Constant real-real term centres the population discrepancy at 0.
        rank = (torch.arange(bins, device=device) * 2 + 1 - bins) / bins
        self.offset = (self.points * rank).mean()

    def __call__(self, generated):
        if generated.ndim != 2 or generated.shape != (self.per * self.classes, self.axes.shape[0]):
            raise ValueError("Expected sorted balanced labels in one batch")
        x = (generated @ self.axes).view(self.classes, self.per, -1).transpose(1, 2).contiguous()
        return self.distance(x)

    def distance(self, x):
        import torch

        # Splitting the sorted reference at x avoids a pairwise distance matrix.
        k = torch.searchsorted(self.points, x.detach())
        m = self.points.shape[-1]
        absolute = ((2 * k - m) * x + self.prefix[..., -1:] - 2 * self.prefix.gather(-1, k)) / m
        spread = x.sort(dim=-1).values * self.coefficient
        return (absolute - spread).mean() - self.offset


class ConditionalMoments:
    """Match conditional means and raw second moments, without new samples.

    Unbiased pair averages exclude the self term of each generated example.
    Using the full empirical target moments removes noisy variation from
    the training references. The metric operates in playback coordinates
    even when the critic sees a whitened representation.
    """

    def __init__(self, groups, inverse, batch, device):
        import torch

        self.classes = len(groups)
        self.per = batch // self.classes
        if self.per < 2 or self.per * self.classes != batch:
            raise ValueError("Need two or more examples for each balanced class")
        self.width = groups[0].shape[1]
        mapping = np.eye(self.width) if inverse is None else inverse
        original = [g @ mapping for g in groups]
        scale = np.concatenate(original).std(0).clip(0.055)
        self.mapping = torch.as_tensor(mapping / scale, device=device, dtype=torch.float32)
        self.means = torch.as_tensor(
            np.stack([a.mean(0) / scale for a in original]), device=device, dtype=torch.float32
        )
        self.second = torch.as_tensor(
            np.stack([(a / scale).T @ (a / scale) / len(a) for a in original]),
            device=device,
            dtype=torch.float32,
        )
        self.constant = self.means.square().mean() + self.second.square().mean() * self.width

    def __call__(self, generated):
        if generated.shape != (self.classes * self.per, self.width):
            raise ValueError("Expected rows grouped by condition")
        x = (generated @ self.mapping).reshape(self.classes, self.per, self.width)
        # Sum the products of distinct examples in O(C n d²) work.
        p = x.mean(1)
        products = x.transpose(1, 2).bmm(x) / self.per
        norm = x.square().sum(2)
        order1 = self.per * p.square().sum(1) - norm.mean(1)
        order2 = self.per * products.square().sum((1, 2)) - norm.square().mean(1)
        mixed = (p * self.means).sum(1) + (products * self.second).sum((1, 2))
        return ((order1 + order2) / (self.per - 1) - 2 * mixed).mean() / self.width + self.constant


class ConditionalSpectrum(ConditionalScore):
    """Compare distributions of grain power after the game's normalization.

    A change in phase can reverse the sign of a fricative sample without
    an audible change of colour. Add a score on log power at three band
    widths and on mean power in eight bands. Reuse the same learned prior
    and the same projected batch as the critic. This costs nothing in JS.
    """

    def __init__(self, groups, inverse, scale, batch, device, bins=256):
        import torch

        self.classes = len(groups)
        self.per = batch // self.classes
        if batch % self.classes or self.per < 4 or bins < 2:
            raise ValueError("Need at least four grains in each class")
        if any(x.ndim != 2 or x.shape[1] != 64 or len(x) < 2 for x in groups):
            raise ValueError("Expected one 64-sample grain in each row")
        mapping = np.eye(64) if inverse is None else inverse
        self.axes = torch.as_tensor(mapping * scale, device=device, dtype=torch.float32)
        waves = 2 * np.pi * np.outer(np.arange(64), np.arange(1, 33)) / 64
        self.basis = torch.as_tensor(
            np.c_[np.cos(waves), -np.sin(waves)] / 8, device=device, dtype=torch.float32
        )
        features = [
            self.envelopes(torch.as_tensor(x, device=device, dtype=torch.float32)[None]) for x in groups
        ]
        statistics = [u[0].cpu().numpy() for u, _ in features]
        self.target = torch.stack([v[0].mean(0) for _, v in features])
        self.spread = self.target.mean(0).clamp_min(0.18)
        self.units = np.concatenate(statistics).std(0).clip(0.15) * 2.5
        self.norm = torch.as_tensor(self.units, device=device)
        self.prepare(statistics, self.units, bins, device)

    def envelopes(self, x):
        import torch

        raw = x @ self.axes
        raw = raw - raw.mean(1, keepdim=True)
        raw = raw * torch.rsqrt(raw.square().mean(-1, keepdim=True).clamp_min(1.0e-8))
        real, imag = (raw @ self.basis).chunk(2, -1)
        p = real.square() + imag.square()
        wide = p.unflatten(-1, (8, 4)).mean(-1)
        pair = p.unflatten(-1, (16, 2)).mean(-1)
        return torch.log(0.04 + torch.cat((p, pair, wide), dim=-1)), wide

    def __call__(self, generated):
        if generated.shape != (self.per * self.classes, 64):
            raise ValueError("Expected a complete balanced grain batch")
        features, wide = self.envelopes(generated.reshape(self.classes, self.per, 64))
        score = self.distance((features / self.norm).transpose(1, 2).contiguous())
        # Exclude the squared error due to finite batch size. Centering a
        # bank couples the rows slightly, so this is a variance correction
        # for the batch and is not an unbiased population estimator.
        m = (wide - self.target[:, None, :]) / self.spread
        pairs = (self.per * m.mean(1).square() - m.square().mean(1)) / (self.per - 1)
        return score + 0.25 * pairs.mean()
