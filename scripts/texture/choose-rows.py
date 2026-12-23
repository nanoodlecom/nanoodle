#!/usr/bin/env python3
"""Choose the 1,024 particles that ship, out of the 20,000 that train.py trained.

    python scripts/texture/choose-rows.py texture-runs/tex.pt DIR                     # draws the candidates
    python scripts/texture/choose-rows.py texture-runs/tex.pt DIR --drop 15,16,17     # writes rows.json

The first call draws every particle, sorts them into 1,200 groups that look alike (k-means on ResNet-18 features) and
puts the most typical one of each group on numbered sheets. The groups only spread the choice over different
materials. Look at the sheets and list the odd ones: the second call leaves those out, then the plainest, until 1,024
are left. Needs torch, numpy and Pillow, and a GPU to finish in a minute.
"""
import argparse
import json
from pathlib import Path

import numpy as np
import torch
from PIL import Image, ImageDraw

from export import noise_for
from nets import RESNET_URL, Generator, ResNetFeatures

ROWS = Path(__file__).with_name("rows.json")


@torch.no_grad()
def candidates(checkpoint, groups, device):
    """(particle numbers, their 128 px pictures), neighbours looking alike"""
    saved = torch.load(checkpoint, map_location="cpu", weights_only=False)
    g, look = Generator().to(device), ResNetFeatures().to(device).eval()
    g.load_state_dict(saved["g"])
    resnet = torch.hub.load_state_dict_from_url(RESNET_URL, map_location="cpu", check_hash=True, weights_only=True)
    look.load_state_dict({k: v for k, v in resnet.items() if k in look.state_dict()})
    mean, std = (torch.tensor(v, device=device).view(1, 3, 1, 1) for v in ([.485, .456, .406], [.229, .224, .225]))
    noise, pictures, features = [n.to(device) for n in noise_for(1, 8)], [], []
    for z in saved["codes"].to(device).split(250):
        x = g(z, 8, [n.expand(len(z), *n.shape[1:]) for n in noise]).clamp(-1, 1)
        pictures.append(((x + 1) * 127.5 + .5).floor().clamp(0, 255).byte().permute(0, 2, 3, 1).cpu())
        maps = look((x * .5 + .5 - mean) / std)
        features.append(torch.cat([torch.cat([m.mean((2, 3)), m.std((2, 3))], 1) for m in maps] + [4 * x.mean((2, 3)).repeat(1, 20)], 1))
    pictures, f = torch.cat(pictures), torch.cat(features)
    f = (f - f.mean(0)) / (f.std(0) + 1e-6)
    centres = f[torch.randperm(len(f), generator=torch.Generator().manual_seed(0))[:groups]].clone()
    for _ in range(40):
        nearest = torch.cdist(f, centres).argmin(1)
        count = torch.bincount(nearest, minlength=groups)[:, None]
        centres = torch.where(count > 0, torch.zeros_like(centres).index_add_(0, nearest, f) / count.clamp_min(1), centres)
    far = torch.cdist(f, centres)
    nearest = far.argmin(1)
    typical = [int(i[far[i, k].argmin()]) for k in range(groups) if len(i := (nearest == k).nonzero()[:, 0])]
    typical = [typical[i] for i in torch.pca_lowrank(f[typical], 1)[0][:, 0].argsort().tolist()]
    return np.array(typical), pictures[typical].numpy()


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("checkpoint", type=Path)
    ap.add_argument("folder", type=Path)
    ap.add_argument("--drop", type=lambda s: [int(n) for n in s.split(",") if n], help="numbers on the sheets, with commas")
    ap.add_argument("--groups", type=int, default=1200)
    ap.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    args = ap.parse_args()
    args.folder.mkdir(parents=True, exist_ok=True)
    kept = args.folder / "candidates.npz"

    if args.drop is None:
        particles, pictures = candidates(args.checkpoint, args.groups, args.device)
        np.savez(kept, particles=particles, pictures=pictures)
        for start in range(0, len(particles), 240):
            sheet = Image.new("RGB", (20 * 92, 12 * 102), "white")
            pen = ImageDraw.Draw(sheet)
            for i, picture in enumerate(pictures[start:start + 240]):
                x, y = i % 20 * 92, i // 20 * 102
                sheet.paste(Image.fromarray(picture).resize((90, 90), Image.LANCZOS), (x, y))
                pen.text((x, y + 90), str(start + i), fill="black")
            sheet.save(args.folder / f"candidates-{start:04}.jpg", quality=90)
        print(f"{len(particles)} candidates are on the sheets in {args.folder}")
        return

    saved = np.load(kept)
    contrast = saved["pictures"].astype(np.float32).std((1, 2)).mean(1)
    left = [i for i in range(len(contrast)) if i not in set(args.drop)]
    if len(left) < 1024:
        raise SystemExit(f"only {len(left)} are left, and texture.mjs needs 1024: drop fewer or raise --groups")
    plain = set(sorted(left, key=lambda i: contrast[i])[:len(left) - 1024])
    ROWS.write_text(json.dumps([int(saved["particles"][i]) for i in left if i not in plain], separators=(",", ":")) + "\n")
    print(f"wrote {ROWS}: 1024 particles, without the {len(plain)} plainest")


if __name__ == "__main__":
    main()
