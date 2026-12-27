"""The generator and critic that trained vendor/texture/texture-net.json.

The generator's attribute names (inp, mix, b.N.c, b.N.f, rgb, col) are the weight names in texture-net.json, which
vendor/texture/texture.mjs reads. The order of the layers is part of the recipe: the deterministic initialisation
numbers parameters by position.
"""
import math

import torch
import torch.nn.functional as F
from torch import nn

CODE = 32   # numbers per particle
WAVES = 4   # lattice waves: 1 to 4 cycles per 128 px, on x and y, sine and cosine = 16 input channels
RESNET_URL = "https://download.pytorch.org/models/resnet18-f37072fd.pth"  # torchvision's ImageNet ResNet-18


class WrapConv(nn.Conv2d):
    """3x3 convolution that wraps around the edges, so every picture tiles by construction."""

    def __init__(self, i, o):
        super().__init__(i, o, 3, padding=0)

    def forward(self, x):
        x = torch.cat((x[:, :, -1:], x, x[:, :, :1]), 2)
        return super().forward(torch.cat((x[:, :, :, -1:], x, x[:, :, :, :1]), 3))


class Block(nn.Module):
    """Convolution, pixel norm, then a gain and an amount of noise chosen by the particle."""

    def __init__(self, i, o):
        super().__init__()
        self.c = WrapConv(i, o)
        self.f = nn.Linear(CODE, 2 * o)

    def forward(self, x, z, noise):
        gain, amount = self.f(z)[:, :, None, None].chunk(2, 1)
        x = self.c(x)
        x = x / (x.pow(2).mean(1, keepdim=True) + 1e-4).sqrt()
        return F.leaky_relu(x * (1 + gain) + amount * noise, .2)


def lattice_waves(shift, h, w):
    """Sines and cosines with whole cycles across an h x w grid. shift: batch x 2 phases in [0, 1).

    (Above 128 px, texture.mjs lets their phase drift slowly so the pattern does not repeat. Training stays at 128.)
    """
    out = []
    for axis, n in ((0, w), (1, h)):
        p = torch.arange(n, device=shift.device) / n
        for k in range(1, WAVES + 1):
            cycles = max(1, math.floor(k * n / 8 + .5))
            a = 2 * math.pi * (cycles * p[None] + k * shift[:, axis:axis + 1])
            a = a[:, None, :].expand(-1, h, -1) if axis == 0 else a[:, :, None].expand(-1, -1, w)
            out += [a.sin(), a.cos()]
    return torch.stack(out, 1)


# Network 2 is also given finer waves, at the start of these blocks: block -> cycles per 128 px. Each has at least 2.6
# pixels of that block's grid per cycle. Network 1 has only the 1 to 4 cycles of lattice_waves().
FINE = {2: (3, 4, 5, 6), 4: (5, 6, 7, 8, 9, 10, 11, 12), 6: (10, 12, 14, 16, 18, 20, 22, 24)}


def fine_waves(shift, h, w, rows, columns, cycles):
    """lattice_waves() for a finer h x w grid over the same rows x columns cells, moved by the same shift."""
    out = []
    for axis, n, cells in ((0, w, columns), (1, h, rows)):
        p = torch.arange(n, device=shift.device) / n
        for k in cycles:
            a = 2 * math.pi * (max(1, math.floor(k * cells / 8 + .5)) * p[None] + k * shift[:, axis:axis + 1])
            a = a[:, None, :].expand(-1, h, -1) if axis == 0 else a[:, :, None].expand(-1, -1, w)
            out += [a.sin(), a.cos()]
    return torch.stack(out, 1)


class Generator(nn.Module):
    """Particle (32 numbers) + noise + lattice waves -> RGB in [-1, 1], 16 px per grid cell.

    net=2 is the network new textures use. net=1 is the one before it, which still draws the textures saved with it.
    """

    def __init__(self, net=2):
        super().__init__()
        self.fine = FINE if net == 2 else {}
        c = (112, 104, 80, 56, 32)
        self.inp = nn.Linear(CODE, c[0])
        self.mix = WrapConv(c[0] + 16 + 4 * WAVES, c[0])
        blocks = []
        for k in range(4):
            blocks += [Block(c[max(k - 1, 0)] + 4 * len(self.fine.get(2 * k, ())), c[k]), Block(c[k], c[k])]
        self.b = nn.ModuleList(blocks + [Block(c[3], c[4])])
        self.rgb = nn.Conv2d(c[4], 3, 1)
        self.col = nn.Linear(CODE, 3)  # the material's overall colour

    @staticmethod
    def noise(batch, h, w, device):
        """Everything random in a picture besides the particle: wave shift, start noise, one plane per block."""
        out = [torch.rand(batch, 2, device=device), torch.randn(batch, 16, h, w, device=device)]
        for i in range(9):
            if i in (2, 4, 6, 8):
                h, w = h * 2, w * 2
            out.append(torch.randn(batch, 1, h, w, device=device))
        return out

    def forward(self, z, grid=8, noise=None):
        """grid: cells, or (rows, columns). The default, 8, draws the 128 px crops of training."""
        h, w = (grid, grid) if isinstance(grid, int) else grid
        noise = self.noise(len(z), h, w, z.device) if noise is None else noise
        x = self.inp(z)[:, :, None, None].expand(-1, -1, h, w)
        x = torch.cat([x, noise[1].to(x.dtype), lattice_waves(noise[0], h, w).to(x.dtype)], 1)
        x = F.leaky_relu(self.mix(x), .2)
        for i, block in enumerate(self.b):
            if i in (2, 4, 6, 8):
                x = F.interpolate(x, scale_factor=2, mode="nearest")
            if i in self.fine:
                x = torch.cat([x, fine_waves(noise[0], *x.shape[2:], h, w, self.fine[i]).to(x.dtype)], 1)
            x = block(x, z, noise[2 + i].to(x.dtype))
        return self.rgb(x) + self.col(z)[:, :, None, None]


class BasicBlock(nn.Module):
    """ResNet's two-convolution block, with torchvision's weight names."""

    def __init__(self, i, o, stride):
        super().__init__()
        self.conv1, self.bn1 = nn.Conv2d(i, o, 3, stride, 1, bias=False), nn.BatchNorm2d(o)
        self.conv2, self.bn2 = nn.Conv2d(o, o, 3, 1, 1, bias=False), nn.BatchNorm2d(o)
        self.downsample = nn.Sequential(nn.Conv2d(i, o, 1, stride, bias=False), nn.BatchNorm2d(o)) if stride > 1 else None

    def forward(self, x):
        y = self.bn2(self.conv2(F.relu(self.bn1(self.conv1(x)))))
        return F.relu(y + (x if self.downsample is None else self.downsample(x)))


class ResNetFeatures(nn.Module):
    """ResNet-18 up to layer3, returning four feature maps."""

    def __init__(self):
        super().__init__()
        self.conv1, self.bn1 = nn.Conv2d(3, 64, 7, 2, 3, bias=False), nn.BatchNorm2d(64)
        self.layer1 = nn.Sequential(BasicBlock(64, 64, 1), BasicBlock(64, 64, 1))
        self.layer2 = nn.Sequential(BasicBlock(64, 128, 2), BasicBlock(128, 128, 1))
        self.layer3 = nn.Sequential(BasicBlock(128, 256, 2), BasicBlock(256, 256, 1))

    def forward(self, x):
        a = F.relu(self.bn1(self.conv1(x)))
        b = self.layer1(F.max_pool2d(a, 3, 2, 1))
        c = self.layer2(b)
        return a, b, c, self.layer3(c)


class Critic(nn.Module):
    """Frozen ImageNet features with small trainable heads. Used in training only; none of it is shipped."""

    def __init__(self, resnet_weights=None):
        """resnet_weights: a torchvision ResNet-18 state dict. None leaves the backbone random (smoke tests)."""
        super().__init__()
        self.backbone = ResNetFeatures()
        if resnet_weights is not None:
            own = self.backbone.state_dict()
            self.backbone.load_state_dict({k: v for k, v in resnet_weights.items() if k in own})
        self.backbone.requires_grad_(False).eval()
        self.register_buffer("mean", torch.tensor([.485, .456, .406]).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor([.229, .224, .225]).view(1, 3, 1, 1))
        self.heads = nn.ModuleList([nn.Sequential(nn.Conv2d(c, 64, 1), nn.LeakyReLU(.2), nn.Conv2d(64, 64, 3, 2), nn.LeakyReLU(.2))
                                    for c in (64, 64, 128, 256)])
        self.hidden = nn.Linear(64 * 4 * 2, 64)
        self.score = nn.Linear(64, 1)

    def train(self, mode=True):
        super().train(mode)
        self.backbone.eval()
        return self

    def forward(self, x):
        stats = []
        for head, f in zip(self.heads, self.backbone((x * .5 + .5 - self.mean) / self.std)):
            y = head(f).float()
            stats += [y.mean((2, 3)), (y.var((2, 3)) + 1e-4).sqrt()]  # texture statistics, not layout
        return self.score(F.leaky_relu(self.hidden(torch.cat(stats, 1)), .2))
