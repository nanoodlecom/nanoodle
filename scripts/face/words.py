"""Optional English spelling-to-mouth model for transcript-guided timing.

Train a small CTC network on CMUdict words. Its time axis is spelling, not
speech. Collapse CTC labels to a sequence of mouth shapes and let the acoustic
model find their times. The acoustic model is never conditioned on example cues.
"""

import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import string
import subprocess
import time

import numpy as np
import torch
from torch import nn

from quantized import encode
from corpus import INDEX, V, split

REV = "74790861f652b15e4ac49015a90074ad62a27690"
DIGEST = "81917843c7f44ce2b094ac63873c2c7a4cf802040792c455ba3ca406891c3d22"
ALPHABET = string.ascii_lowercase + "' "
FRAMES = 49


def words(path, phones=None, *, variant=1):
    if not path.exists():
        subprocess.run(
            [
                "curl",
                "-fLsS",
                "-o",
                str(path),
                f"https://raw.githubusercontent.com/cmusphinx/cmudict/{REV}/cmudict.dict",
            ],
            check=True,
        )
    if hashlib.sha256(path.read_bytes()).hexdigest() != DIGEST:
        raise ValueError("Check the CMUdict revision and file digest.")
    all_words = {}
    suffix = f"({variant})" if variant != 1 else ""
    for row in path.read_text().splitlines():
        word, *tokens = row.split("#")[0].split()
        if suffix:
            if not word.endswith(suffix):
                continue
            word = word.removesuffix(suffix)
        if not re.fullmatch("[a-z][a-z']{0,22}", word):
            continue
        shapes = []
        for token in tokens:
            label = token.lower().rstrip("012")
            k = INDEX[label] if phones is None else phones.index("ax" if token == "AH0" else label)
            if not shapes or k != shapes[-1]:
                shapes.append(k)
        if not shapes or len(shapes) > 2 * len(word) + 1:
            continue
        all_words[word] = shapes
    return all_words


def tensors(rows, device):
    inputs = np.zeros((len(rows), FRAMES, len(ALPHABET)), dtype=np.float32)
    labels = np.zeros((len(rows), FRAMES), dtype=np.int32)
    lengths = []
    for i, (word, target) in enumerate(rows):
        seq = " " + " ".join(word) + " "
        for j, letter in enumerate(seq):
            inputs[i, j, ALPHABET.index(letter)] = 1
        labels[i, : len(target)] = target
        lengths.append([len(seq), len(target)])
    return (
        torch.tensor(inputs, device=device),
        torch.tensor(labels, device=device),
        torch.tensor(lengths, dtype=torch.int32),
    )


def model(count=len(V)):
    blocks = []
    last = len(ALPHABET)
    for width, dilation in [(5, 1), (3, 2), (3, 3), (3, 1)]:
        blocks += [
            nn.Conv1d(last, 56, width, padding=width // 2 * dilation, dilation=dilation, bias=False),
            nn.BatchNorm1d(56),
            nn.ReLU(),
            nn.Dropout(0.12),
        ]
        last = 56
    return nn.Sequential(*blocks, nn.Conv1d(56, count, 1))


@torch.no_grad()
def metric(net, data):
    net.eval()
    x, y, lengths = data
    guesses = torch.cat([net(row.transpose(1, 2)).argmax(1) for row in x.split(1024)]).cpu()
    # Consecutive equal shapes collapse even with a blank between them.
    t = torch.arange(FRAMES)[None, :]
    guesses[t >= lengths[:, :1]] = 0
    coords = torch.where(guesses != 0, t, -1).cummax(1).values
    dense = guesses.gather(1, coords.clamp(min=0))
    dense[coords == -1] = 0
    points = (dense != 0) & (dense != torch.nn.functional.pad(dense, (1, 0))[:, :-1])
    result = torch.zeros_like(y, device="cpu", dtype=guesses.dtype)
    result[t < points.sum(1, keepdim=True)] = dense[points]
    correct = (result == y.cpu()).all(1).float().mean().item()
    return dict(words=len(x), exact=round(correct, 6), empty=int((points.sum(1) == 0).sum()))


def train(args, data, labels=V, file="words.pt"):
    torch.manual_seed(121)
    root, device = args.out, args.device
    train_set = [(w, seq) for w, seq in data.items() if split(w) == "train"]
    validation = tensors([(w, seq) for w, seq in data.items() if split(w) == "dev"], device)
    train_x, train_y, lengths = tensors(train_set, device)
    net = model(len(labels)).to(device)
    opt = torch.optim.AdamW(net.parameters(), lr=0.003)
    steps = (len(train_set) + args.batch - 1) // args.batch
    schedule = torch.optim.lr_scheduler.OneCycleLR(opt, 0.005, args.epochs * steps, pct_start=0.08)
    start = time.monotonic()
    print("Training", len(train_set), "words", len(validation[0]), "dev", device, steps, "batches")
    best = -1
    ctc = nn.CTCLoss(blank=0, zero_infinity=True)
    for epoch in range(args.epochs):
        net.train()
        losses = []
        for index in torch.randperm(len(train_set)).split(args.batch):
            sizes = lengths[index]
            idx = index.to(device)
            x, targets = train_x[idx], train_y[idx]
            p = net(x.transpose(1, 2)).permute(2, 0, 1).log_softmax(2)
            loss = ctc(p, targets, sizes[:, 0], sizes[:, 1])
            opt.zero_grad(set_to_none=True)
            loss.backward()
            nn.utils.clip_grad_norm_(net.parameters(), 2)
            opt.step()
            schedule.step()
            losses.append(loss.detach())
        dev = metric(net, validation)
        elapsed = round(time.monotonic() - start, 2)
        print(epoch + 1, round(torch.stack(losses).mean().item(), 5), dev, elapsed, flush=True)
        if dev["exact"] > best:
            best = dev["exact"]
            torch.save(
                dict(
                    model=net.state_dict(),
                    epoch=epoch + 1,
                    trainWords=len(train_set),
                    seed=121,
                    batch=args.batch,
                    dev=dev,
                    seconds=elapsed,
                    source=REV,
                    dictionarySha256=DIGEST,
                ),
                root / file,
            )


def export(args, data):
    net = model().eval()
    info = torch.load(args.out / "words.pt", map_location="cpu", weights_only=True)
    net.load_state_dict(info.pop("model"))
    rounded, layers = encode(net)
    # Exact pronunciations for short frequent words. The set of spellings is
    # chosen only from training prompts, and never from evaluation recordings.
    prompts = (args.data / "cmu_us_slt_arctic/etc/txt.done.data").read_text("latin1")
    freq = Counter(
        w
        for line in re.findall(r'"(.*)"', prompts)
        if split(line) == "train"
        for w in re.findall("[a-z]+(?:'[a-z]+)*", line.lower())
        if w in data
    )
    common = {w: data[w] for w, count in freq.most_common(1024) if count >= 2}
    group = dict(letters=ALPHABET, common=common, frames=FRAMES, layers=layers)
    js = (
        "// Generated from CMUdict by scripts/face/words.py. See NOTICE.md.\nexport const SPELLING = "
        + json.dumps(group, separators=(",", ":"))
        + ";\n"
    )
    (args.out / "words.mjs").write_text(js)
    info.update(common=len(common), sha256=hashlib.sha256(js.encode()).hexdigest())
    for name in (["dev", "test"] if args.test else ["dev"]):
        rows = [(w, s) for w, s in data.items() if split(w) == name]
        info["int8" + name.title()] = metric(rounded, tensors(rows, "cpu"))
    print(info)
    (args.out / "words.json").write_text(json.dumps(info, indent=2) + "\n")


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--out", type=Path, default=Path("face-runs"))
    p.add_argument("--data", type=Path, default=Path("face-runs/data"))
    p.add_argument("--dictionary", type=Path, default=Path("face-runs/cmudict.dict"))
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    p.add_argument("--epochs", type=int, default=36)
    p.add_argument("--batch", type=int, default=512)
    p.add_argument("--export", action="store_true")
    p.add_argument("--test", action="store_true")
    args = p.parse_args()
    args.out.mkdir(exist_ok=True, parents=True)
    dataset = words(args.dictionary)
    if not args.export:
        train(args, dataset)
    export(args, dataset)
