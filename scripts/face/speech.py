"""Train a small English acoustic classifier, independent of the facial generators."""

import argparse
import hashlib
import json
import time
from pathlib import Path

import numpy as np
import torch
from torch import nn

from quantized import encode
from corpus import BANDS, TRAIN, HELD, V


def network(width=64, long=False):
    layers = []
    inputs = BANDS
    schedule = [(5, 1), (3, 2), (3, 4), (3, 7)]
    if long:
        schedule.append((3, 3))
    for size, dilation in schedule + [(3, 1)]:
        layers += [
            nn.Conv1d(inputs, width, size, padding=size // 2 * dilation, dilation=dilation, bias=False),
            nn.BatchNorm1d(width),
            nn.ReLU(),
            nn.Dropout(0.15),
        ]
        inputs = width
    return nn.Sequential(*layers, nn.Conv1d(width, len(V), 1))


def examples(root, speakers, split, device):
    x, y, lengths = [], [], []
    for name in speakers:
        with np.load(root / (name + ".npz")) as src:
            segs = src["split"] == split
            frames = segs.repeat(src["lengths"])
            x.append(src["features"][frames])
            y.append(src["labels"][frames])
            lengths.extend(src["lengths"][segs])
    x = torch.as_tensor(np.concatenate(x), device=device)
    y = torch.as_tensor(np.concatenate(y), device=device, dtype=torch.long)
    return x, y, np.array(lengths)


def padded(data, device):
    x, y, lengths = data
    xx = torch.zeros(len(lengths), lengths.max(), BANDS, device=device)
    yy = torch.full(xx.shape[:2], -100, device=device, dtype=torch.long)
    mask = torch.arange(yy.shape[1], device=device)[None, :] < torch.as_tensor(lengths, device=device)[:, None]
    xx[mask], yy[mask] = x, y
    return xx, yy, lengths


def measure(truth, pred):
    mat = np.bincount(truth * len(V) + pred, minlength=len(V) ** 2).reshape(len(V), len(V))
    f1 = np.diag(mat) * 2 / np.maximum(mat.sum(1) + mat.sum(0), 1)
    rate = mat.diagonal().sum() / mat.sum()
    speech = mat.diagonal()[1:].sum() / mat[1:].sum()
    return dict(
        frames=len(truth),
        accuracy=round(float(rate), 5),
        speechAccuracy=round(float(speech), 5),
        macroF1=round(float(f1.mean()), 5),
        f1=dict(zip(V, f1.round(5).tolist())),
        majority=round(float(mat.sum(1).max() / mat.sum()), 5),
    )


@torch.no_grad()
def evaluate(net, data):
    net.eval()
    xx, yy, lengths = data
    votes = []
    for batch in xx.split(64):
        votes.append(net(batch.transpose(1, 2)).argmax(1))
    keep = yy >= 0
    return measure(yy[keep].cpu().numpy(), torch.cat(votes)[keep].cpu().numpy())


def train(root, device, epochs, augment=None):
    torch.manual_seed(0)
    net = network().to(device)
    data = examples(root, TRAIN, "train", device)
    dev = padded(examples(root, TRAIN, "dev", device), device)
    x, y, lengths = padded(data, device)
    weight = torch.bincount(data[1]).float().pow(-0.3)
    weight /= weight.mean()
    print(
        f"{len(lengths)} utterances, {lengths.sum()} frames, {sum(p.numel() for p in net.parameters())} parameters"
    )
    optimizer = torch.optim.AdamW(net.parameters(), lr=0.003, weight_decay=0.008)
    batch_size, span = 80, 176
    batches = int(lengths.sum() / (batch_size * span)) + 1
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 0.004, epochs * batches, pct_start=0.08)
    best = -1
    tic = time.monotonic()
    idx = torch.arange(span, device=device)[None, :]
    limit = torch.as_tensor(lengths, device=device)
    ramp = torch.linspace(-1, 1, BANDS, device=device)
    band = torch.arange(BANDS, device=device)[None, :]
    freq = torch.linspace(np.log1p(70 / 700), np.log1p(7600 / 700), BANDS + 2, device=device)[1:-1]
    for epoch in range(epochs):
        net.train()
        losses = []
        for _ in range(batches):
            b = torch.randint(len(lengths), (batch_size, 1), device=device)
            start = (torch.rand_like(b, dtype=torch.float32) * (limit[b] - span + 65).clamp(min=1)).long() - 32
            t = idx + start
            if augment:
                # Re-time the labels together with the speech.
                speed = 1 + (0.06 if augment == "mild" else 0.085) * torch.randn(
                    (batch_size, 1), device=device
                ).clamp(-2, 2)
                t = start + torch.round(idx * speed).long()
            bad = (t < 0) | (t >= limit[b])
            t = t.clamp(0, x.size(1) - 1)
            a, target = x[b, t], y[b, t]
            if augment:
                # Vary the apparent vocal-tract length by warping the mel filter
                # centres. Use independent band dropout and compression.
                warp = torch.exp(
                    (0.05 if augment == "mild" else 0.093)
                    * torch.randn((batch_size, 1), device=device).clamp(-2, 2)
                )
                shifted = (torch.log1p(torch.expm1(freq) * warp) - freq[0]) / (freq[1] - freq[0])
                shifted = shifted.clamp(0, BANDS - 1.001)
                pos = shifted.long()[:, None, :].expand(-1, span, -1)
                a = torch.lerp(a.gather(2, pos), a.gather(2, pos + 1), (shifted - shifted.floor())[:, None, :])
                start_band = torch.randint(BANDS, (batch_size, 1), device=device)
                erase = (band - start_band).abs() <= torch.randint(
                    -5 if augment == "mild" else -2, 2, (batch_size, 1), device=device
                )
                a = a.masked_fill(erase[:, None, :], 0)
                a = a.clamp(min=-1.2 - 1.8 * torch.rand((batch_size, 1, 1), device=device))
            # Gain, slight spectral tilt, and local noise vary independently per utterance.
            aug = torch.randn((3, batch_size, 1, 1), device=device)
            a = a * (1 + 0.13 * aug[0]) + 0.13 * aug[1] + 0.12 * aug[2] * ramp
            a += 0.08 * torch.randn_like(a)
            pred = net(a.masked_fill(bad[:, :, None], 0).transpose(1, 2))
            loss = nn.functional.cross_entropy(pred, target.masked_fill(bad, -100), weight, label_smoothing=0.015)
            optimizer.zero_grad(set_to_none=True)
            loss.backward()
            optimizer.step()
            schedule.step()
            losses.append(loss.detach())
        result = evaluate(net, dev)
        print(
            f"{epoch + 1:3d} {time.monotonic()-tic:.1f}s   loss {torch.stack(losses).mean():.4f}   "
            f"dev {result['accuracy']:.4f}   speech {result['speechAccuracy']:.4f}   macro F1 {result['macroF1']:.4f}"
        )
        if result["macroF1"] > best:
            best = result["macroF1"]
            torch.save(
                dict(
                    model=net.state_dict(),
                    epoch=epoch + 1,
                    epochs=epochs,
                    trainFrames=int(lengths.sum()),
                    utterances=len(lengths),
                    augment=augment,
                    dev=result,
                ),
                root / "speech.pt",
            )


class Average(nn.Module):
    def __init__(self, models):
        super().__init__()
        self.models = nn.ModuleList(models)

    def forward(self, x):
        return sum(net(x) for net in self.models) / len(self.models)


def load(root, other=None):
    models, layers, details = [], [], []
    for path in [root / "speech.pt"] + ([other] if other else []):
        saved = torch.load(path, weights_only=True, map_location="cpu")
        net = network(**saved.get("config", {})).eval()
        net.load_state_dict(saved.pop("model"))
        quantized, weights = encode(net)
        models.append(quantized)
        layers.append(weights)
        details.append(saved)
    return Average(models).eval(), layers, details


def export(root, device, test, other, cache=None):
    cache = cache or root
    net, layers, details = load(root, other)
    net = net.to(device)
    info = dict(
        architecture="mean logits of temporal CNNs, 24 log-mel bands at 100 Hz, int8 per output",
        models=details,
        evaluation="frame argmax on padded batches before temporal smoothing",
    )
    source = "CMU ARCTIC and LibriSpeech" if any(d.get("datasets") for d in details) else "CMU ARCTIC"
    js = (
        f"// Generated by scripts/face/speech.py from {source}. See NOTICE.md.\nexport const ACOUSTIC = "
        + json.dumps(dict(names=V, models=layers), separators=(",", ":"))
        + ";\n"
    )
    (root / "acoustic.mjs").write_text(js)
    info["sha256"] = hashlib.sha256(js.encode()).hexdigest()
    info["int8Dev"] = evaluate(net, padded(examples(cache, TRAIN, "dev", device), device))
    print("Served development set", info["int8Dev"])
    if test:
        info["test"] = {}
        for speakers in [TRAIN, *[(s,) for s in HELD]]:
            metrics = evaluate(net, padded(examples(cache, speakers, "test", device), device))
            info["test"]["+".join(speakers)] = metrics
            print(speakers, metrics)
    (root / "acoustic.json").write_text(json.dumps(info, indent=2) + "\n")
    x = examples(cache, TRAIN[:1], "dev", device)[0][:400]
    with torch.no_grad():
        logits = net(x.T[None])[0].T
    np.savez(root / "speech-reference.npz", x=x.cpu().numpy(), logits=logits.cpu().numpy())


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path("face-runs"))
    parser.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    parser.add_argument("--epochs", type=int, default=70)
    parser.add_argument("--export", action="store_true")
    parser.add_argument("--test", action="store_true")
    parser.add_argument("--cache", type=Path, help="CMU feature directory for export if different from --out.")
    parser.add_argument("--also", type=Path, help="Average scores with a second local speech checkpoint.")
    parser.add_argument("--augment", choices=("mild", "strong"))
    args = parser.parse_args()
    if not args.export:
        train(args.out, args.device, args.epochs, args.augment)
    export(args.out, args.device, args.test, args.also, args.cache)
