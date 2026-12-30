"""Causal transformer with a joint token and scalar-copy softmax."""

import math

import torch
from samples import PTR, SIZE, SOURCE, STEPS
from torch import nn
from torch.nn import functional as F


def angles(limit, width):
    a = torch.arange(limit, dtype=torch.float32)[:, None] * torch.pow(
        10000.0, -2 * torch.arange(width // 2, dtype=torch.float32) / width
    )
    return torch.stack([torch.cos(a), torch.sin(a)], dim=-1)


def rotate(x, rot):
    v = x.view(*x.shape[:-1], -1, 2)
    a, b = v.unbind(-1)
    c, s = rot.to(x.dtype).unbind(-1)
    return torch.stack([a * c - b * s, b * c + a * s], dim=-1).flatten(-2)


class Block(nn.Module):
    def __init__(self, width):
        super().__init__()
        self.at_norm = nn.LayerNorm(width)
        self.qkv = nn.Linear(width, width * 3, bias=False)
        self.project = nn.Linear(width, width, bias=False)
        self.ff_norm = nn.LayerNorm(width)
        self.up = nn.Linear(width, 2 * width)
        self.down = nn.Linear(2 * width, width)

    def forward(self, x, mask, rotation):
        b, l, d = x.size()
        q, k, v = self.qkv(self.at_norm(x)).view(b, l, 3, d // 16, 16).permute(2, 0, 3, 1, 4).unbind(0)
        mixed = F.scaled_dot_product_attention(rotate(q, rotation), rotate(k, rotation), v, attn_mask=mask)
        x = x + self.project(mixed.transpose(1, 2).reshape(b, l, d))
        return x + self.down(F.relu(self.up(self.ff_norm(x))))


class Editor(nn.Module):
    def __init__(self, width=64, layers=4):
        super().__init__()
        self.width = width
        self.layers = layers
        self.table = nn.Embedding(SIZE, width)
        nn.init.normal_(self.table.weight, std=0.22)
        self.blocks = nn.ModuleList([Block(width) for _ in range(layers)])
        self.norm = nn.LayerNorm(width)
        self.generate = nn.Linear(width, PTR)
        self.query = nn.Linear(width, width, bias=False)
        self.key = nn.Linear(width, width, bias=False)
        L = SOURCE + len(STEPS)
        self.register_buffer("rotation", angles(L, 16), persistent=False)
        self.register_buffer("causal", torch.ones(L, L, dtype=torch.bool).tril(), persistent=False)

    def forward(self, ids):
        mask = self.causal & ids[:, None, None, :].ne(0)
        x = self.table(ids)
        for block in self.blocks:
            x = block(x, mask, self.rotation)
        x = self.norm(x)
        tok = x[:, SOURCE:, :]
        symbols = self.generate(tok)
        pointer = self.query(tok) @ self.key(x[:, :SOURCE, :]).transpose(1, 2)
        return torch.cat([symbols, pointer * (1 / math.sqrt(self.width))], dim=-1)

    def loss(self, packed):
        x = packed[:, : -len(STEPS)]
        y = packed[:, -len(STEPS) :]
        out = self(x)
        return F.cross_entropy(out.flatten(0, 1), y.flatten())

    def config(self):
        return {"layers": self.layers, "width": self.width}


@torch.no_grad()
def measure(model, data, batch=256):
    matches = []
    diff = []
    for piece in data.split(batch):
        target = piece[:, -len(STEPS) :]
        out = model(piece[:, : -len(STEPS)])
        v, ix = out.topk(2)
        diff.append(v[:, :, 0] - v[:, :, 1])
        matches.append(ix[:, :, 0] == target)
    correct = torch.cat(matches)
    low = torch.cat(diff).min(dim=1).values
    return {
        "total": len(data),
        "exact": correct.all(1).sum().item(),
        "misses": (~correct).sum(0).tolist(),
        "minimum_margin": round(low.min().item(), 3),
    }
