"""Adapt a trained refiner to the pulse and breath tracks played by the game.

On short windows, compare the distributions of changes, not only the aligned
levels. Spectral colour changes independently of loudness. The phase of each
pitch cycle can differ from the recorded one. There is no latent input.
"""

import argparse
import hashlib
import json
import time
from copy import deepcopy
from pathlib import Path

import torch
from focus import ShapeLoss
from render_train import HOP, Correction, Objective, Spectra, Synth, read_data
from torch import nn


class Dynamics(nn.Module):
    """How much movement is there over 10, 25 and 50 milliseconds?"""

    def __init__(self):
        super().__init__()
        self.filter = Spectra(320)

    @staticmethod
    def difference(x):
        a, b = x.sort(dim=1).values.chunk(2)
        return (a - b).abs().mean()

    def forward(self, y, ref):
        _, mel, amplitude = self.filter(torch.cat((y, ref)))
        # Work on a log scale and suppress changes below the noise floor.
        level = amplitude.square().mean(-1, keepdim=True).log() * 0.5
        colour = mel - mel.mean(-1, keepdim=True)
        cost = []
        for distance in (2, 5, 10):

            def movement(z, distance=distance):
                return self.difference((z[:, distance:] - z[:, :-distance]).abs())

            cost.append(0.65 * movement(colour) + 0.35 * movement(level))
        return torch.stack(cost).mean()


def train(a):
    if a.length < 42 or min(a.steps, a.batch, a.every, a.validation) <= 0:
        raise ValueError("Expected positive counts and windows of at least 42 frames")
    torch.manual_seed(0)
    torch.backends.cudnn.allow_tf32 = True
    torch.set_float32_matmul_precision("highest")
    device = torch.device(a.device)
    index = (a.data / "index.json").read_bytes()
    meta = json.loads(index)
    targets = (a.targets / "index.json").read_bytes()
    if json.loads(targets)["alignment"] != hashlib.sha256(index).hexdigest():
        raise ValueError("Use the matching focus_data.py targets")
    if meta.get("emission") != "periods":
        raise ValueError("Expected pulse-aligned frames made with revoice.py")
    seed = torch.load(a.start, map_location="cpu", weights_only=True)
    config = dict(
        seed["config"],
        index=hashlib.sha256(index).hexdigest(),
        voice=meta["voice"],
        filter=meta["source"],
        targets=hashlib.sha256(targets).hexdigest(),
        start=hashlib.sha256(a.start.read_bytes()).hexdigest(),
        batch=a.batch,
        length=a.length,
        lr=a.lr,
        cycles=a.cycles,
        steps=a.steps,
        dynamics=a.dynamics,
        seed=0,
        performance=meta["performance"],
        torch=str(torch.__version__),
    )
    if not config.get("detail") or not config.get("phase"):
        raise ValueError("Use the spectral detail and phase heads")
    net = Correction.from_config(config).to(device)
    net.load_state_dict(seed["model"])
    teacher = deepcopy(net).eval().requires_grad_(False) if a.anchor else None
    if a.anchor:
        config["anchor"] = a.anchor
    learner = None
    if a.listener:
        from phonetic import Listener

        reader = torch.load(a.listener, map_location="cpu", weights_only=True)
        if reader["config"]["labels"]["alignment"] != config["index"]:
            raise ValueError("The listener needs the same speech alignment")
        learner = Listener(reader["config"]["width"]).to(device).eval().requires_grad_(False)
        learner.load_state_dict(reader["model"])
        config["listener"] = {
            "sha256": hashlib.sha256(a.listener.read_bytes()).hexdigest(),
            "content": a.content,
            "feature": a.feature,
        }
    if a.freeze:
        config["fixed_statistics"] = True
    settings = meta["performance"]
    synth = Synth(a.length, meta["colour"], config["outputs"], config["phase"], settings).to(device)
    profiles = torch.tensor(meta["timbre"], device=device)
    loss = Objective().to(device)
    dynamics = Dynamics().to(device)
    cycles = ShapeLoss().to(device)
    train_examples, dev_examples = [
        read_data(meta, a.data, k, a.length, device, a.targets, breath=True) for k in ("train", "dev")
    ]
    opt = torch.optim.AdamW(
        net.parameters(), lr=a.lr, betas=(0.9, 0.995), weight_decay=0.025, fused=device.type == "cuda"
    )
    schedule = torch.optim.lr_scheduler.CosineAnnealingLR(opt, a.steps, eta_min=a.lr * 0.07)
    a.out.mkdir(exist_ok=False, parents=True)
    print("Adapting", config, flush=True)

    def measure(examples, step):
        x, signals, speaker, ref, truth, air = examples(step, a.batch)
        delta = net(x, profiles[speaker]) * settings["mix"]
        y = synth(x, signals, speaker, delta, breath=air)
        crop = slice(7 * HOP, -7 * HOP)
        # The recording is already normalized per utterance. Keep the
        # acoustic gain supervised as well as shape and local movement.
        wave = torch.tanh(y[:, crop] * 1.09)
        target = torch.tanh(ref[:, crop] * 1.09)
        spectral = loss(wave, target, delta)
        movement = dynamics(wave, target)
        regularity = cycles.periods(y, ref, truth)
        total = spectral + a.cycles * regularity + a.dynamics * movement
        penalty = content = features = total.new_zeros(())
        if teacher is not None:
            # Restrict drift in the actual controls, in particular the
            # phase head, which can change a great deal for similar spectra.
            baseline = teacher(x, profiles[speaker]) * settings["mix"]
            penalty = (delta - baseline).abs().mean()
            total = total + a.anchor * penalty
        if learner is not None:
            features, content = learner.compare(y[:, crop], ref[:, crop])
            total = total + a.content * content + a.feature * features
        return torch.stack((total, spectral, movement, regularity, penalty, features, content))

    @torch.no_grad()
    def evaluate():
        net.eval()
        res = torch.stack([measure(dev_examples, i) for i in range(a.validation)]).mean(0)
        net.train(not a.freeze)
        if not torch.isfinite(res).all():
            raise ValueError("Nonfinite dev loss")
        return res.tolist()

    start = time.monotonic()
    best = float("inf")
    for step in range(a.steps + 1):
        if step:
            opt.zero_grad(set_to_none=True)
            measure(train_examples, step - 1)[0].backward()
            torch.nn.utils.clip_grad_norm_(net.parameters(), 1.5)
            opt.step()
            schedule.step()
        if step % a.every == 0 or step == a.steps:
            score, spectrum, motion, period, stay, features, content = evaluate()
            if step:
                payload = {
                    "model": net.state_dict(),
                    "config": config,
                    "step": step,
                    "dev": score,
                    "shape": {"spectrum": spectrum, "motion": motion, "periods": period},
                }
                if learner is not None or teacher is not None:
                    payload["shape"].update(anchor=stay, features=features, content=content)
                torch.save(payload, a.out / f"snapshot-{step:05d}.pt")
                if score < best:
                    best = score
                    torch.save(payload, a.out / "best.pt")
            print(
                f"{step:6d} {time.monotonic() - start:7.1f}s dev {score:.6f} spectrum {spectrum:.6f} "
                f"movement {motion:.6f} periods {period:.6f} drift {stay:.6f} "
                f"features {features:.6f} content {content:.6f}",
                flush=True,
            )


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    for k in ("data", "targets", "start", "out"):
        p.add_argument("--" + k, type=Path, required=True)
    p.add_argument("--batch", type=int, default=16)
    p.add_argument("--length", type=int, default=84)
    p.add_argument("--steps", type=int, default=12000)
    p.add_argument("--every", type=int, default=2000)
    p.add_argument("--validation", type=int, default=32)
    p.add_argument("--lr", type=float, default=0.00048)
    p.add_argument("--cycles", type=float, default=0.32)
    p.add_argument("--dynamics", type=float, default=0.66)
    p.add_argument("--listener", type=Path, help="Phonetic listener fitted on the training cast")
    p.add_argument("--anchor", type=float, default=0.0)
    p.add_argument("--content", type=float, default=0.16)
    p.add_argument("--feature", type=float, default=0.14)
    p.add_argument("--freeze", action="store_true", help="Keep batch normalization statistics fixed")
    p.add_argument("--device", default="cuda" if torch.cuda.is_available() else "cpu")
    train(p.parse_args())
