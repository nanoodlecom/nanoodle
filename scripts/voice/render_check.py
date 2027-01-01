"""Match exported game audio with the training renderer, including quantization."""

import argparse
import json
import struct
import subprocess
from copy import deepcopy
from pathlib import Path

import numpy as np
import torch
from render_train import BINS, HOP, MEAS, Correction, Synth, smooth_matrix


def transient_detail(samples, low, high):
    """Independent SciPy implementation of the two-band envelope filter."""
    from scipy.ndimage import gaussian_filter1d
    from scipy.signal import firwin

    count = len(samples) // 16
    if count < 24:
        return samples
    if len(samples) != 16 * count:
        raise ValueError("Use an integer number of milliseconds")
    bass = np.convolve(samples, firwin(33, 2650, fs=16000, window="hann"), mode="same")
    at = (np.arange(len(samples)) + 0.5) / 16 - 0.5

    def shape(x, amount):
        if not amount:
            return x
        power = (x.reshape(-1, 16) ** 2).mean(axis=1)
        floor = 1.0e-14 + 0.0015 * power.mean()
        a, b = [gaussian_filter1d(power, s) + floor for s in (1.45, 5.30)]
        gain = np.exp(amount * np.clip(0.5 * np.log(a / b), -0.96, 0.8))
        return x * np.interp(at, np.arange(count), gain)

    return shape(bass, low) + shape(samples - bass, high)


def node(tool, path, payload=b"", args=()):
    return subprocess.run(
        ["node", str(Path(__file__).with_name(tool + ".mjs")), str(path), *args],
        input=payload,
        stdout=subprocess.PIPE,
        check=True,
    ).stdout


def fixed(model, key):
    """Materialize one selected particle for the independent reference decoders."""
    if "latent" not in model:
        return model
    from base64 import b64decode, b64encode

    from packing import unpack_bytes

    def matrix(raw, width):
        return np.frombuffer(b64decode(raw, validate=True), dtype="i1").reshape(-1, width).astype("d")

    latent = model["latent"]
    z = matrix(latent["prior"], latent["z"])
    projection = matrix(latent["lift"], latent["z"])
    delta = projection @ z[key % len(z)] * latent["gain"] * latent["scale"]
    adjusted = deepcopy(model)
    counts = adjusted.pop("counts")
    for layer in adjusted["layers"]:
        layer[4] = b64encode(unpack_bytes(layer[4], counts)).decode()
    first = adjusted["layers"][0]
    first[3] = (np.asarray(first[3]) + delta).tolist()
    return adjusted


@torch.no_grad()
def check(args):
    torch.set_num_threads(1)
    voice = args.voice / "voice.mjs"
    spec = json.loads((args.voice / "voice.json").read_text())
    initial = spec.get("initialFilter", spec.get("filter"))
    post = initial.get("render")
    temporal = spec["particlegan"].get("render")
    common = spec.get("performance", {})
    phase = 0
    if temporal:
        from sequence import Sequence
        from sequence_export import codes, packed_net

        payload = json.loads(voice.read_text().split("export const VOICE = ")[1].strip()[:-1])
        render = payload["render"]
        checkpoint = torch.load(args.renderer, map_location="cpu", weights_only=True)
        cfg = checkpoint["config"]
        assert temporal["config"] == cfg and temporal["fit"] == checkpoint["fit"]
        phase = render["phase"]
        outputs = (len(render["layers"][-1][2]) - phase) // 2
        model = Sequence("render", render, cfg["z"], 0).eval()
        model.load_state_dict(checkpoint["generator"])
        quant = packed_net("render", render)
        table = codes(render)
    elif post:
        checkpoint = torch.load(args.renderer, map_location="cpu", weights_only=True)
        cfg = checkpoint["config"]
        assert post["config"] == cfg and post["step"] == checkpoint["step"]
        outputs = cfg["outputs"]
        phase = cfg.get("phase", 0)
        model = Correction.from_config(cfg).eval()
        model.load_state_dict(checkpoint["model"])
    else:
        outputs = 48
        model = Correction(outputs=outputs).eval()
    if not temporal:
        quant = deepcopy(model)
    if post and not temporal:
        # Also reproduce the *shipped* int8 weights independent of the
        # floating point model. This isolates conversion from synthesis.
        payload = json.loads(voice.read_text().split("export const VOICE = ")[1].strip()[:-1])
        from packing import unpack_bytes

        layers = payload["render"]["layers"]
        for i, (layer, row) in enumerate(zip([*quant.layers, quant.last], layers, strict=True)):
            k, d, scale, bias, encoded = row
            conv = layer[0] if isinstance(layer, torch.nn.Sequential) else layer
            assert (k, d) == (conv.kernel_size[0], conv.dilation[0])
            values = np.frombuffer(
                unpack_bytes(encoded, payload["render"].get("counts")), dtype="i1"
            ).reshape(len(scale), -1)
            kernel = (values * np.array(scale)[:, None]).reshape(len(scale), k, -1)
            conv.weight.copy_(torch.tensor(kernel.transpose(0, 2, 1)))
            conv.bias = torch.nn.Parameter(torch.tensor(bias))
            if isinstance(layer, torch.nn.Sequential):
                layer[1] = torch.nn.Identity()
                if quant.focus and i:
                    conv.weight[:, :, k // 2].diagonal().sub_(0.72)
    patch = initial.get("cycles")
    if patch:
        from cycles import Cycles

        state = torch.load(args.cycles, map_location="cpu", weights_only=True)
        cfg = state["config"]
        assert patch["step"] == state["step"] and patch["config"] == cfg
        blocks = Cycles(cfg["width"], cfg["context"], cfg["dilations"]).eval()
        blocks.load_state_dict(state["model"])
    data = node("render_probe", voice)
    offset = 0

    def read(count, kind="<f4"):
        nonlocal offset
        row = np.frombuffer(data, dtype=kind, count=count, offset=offset)
        offset += row.nbytes
        return row

    mismatches = []
    for expected in range(4):
        person, hz, states, samples = read(4, "<f8")
        speaker = int(person)
        assert speaker == expected
        perf = {**common, **spec.get("tuning", [{}] * 4)[speaker]}
        key = int(read(1, "<u4")[0])
        timbre = torch.from_numpy(read(4).copy())[None]
        t = read(int(states), "<f8")
        f = read(len(t) * MEAS).reshape(len(t), MEAS)
        ref = read(int(samples))
        count = len(ref) // HOP
        now = np.arange(count) / 200.0
        x = np.stack([np.interp(now, t, column) for column in f.T], axis=1).astype("f")
        note = (smooth_matrix(count, perf.get("smoothing", 2.4)) @ x[:, 0]).clip(-12, 12)
        x[:, 0] = (hz * 0.918 * 2 ** (note * perf.get("pitchScale", 1.0) / 12)).clip(70, 360)
        motion = None
        if (
            "phonation" in spec["particlegan"]
            and spec["particlegan"]["phonation"]["config"]["shape"][-1] == 64
        ):
            meta = spec["particlegan"]["phonation"]
            tracks = read(meta["priorIds"] * 64).reshape(-1, 4, 16)
            k = np.arange(count)
            pair, local = k // 8, k % 8
            window = (local + 0.5) * np.pi / 16
            v = (smooth_matrix(count, 0.85) @ x[:, 2]).clip(0, 1)
            amount = perf.get("ripple", meta["strength"]) * ((v - 0.38) / 0.55).clip(0, 1)
            detail = (
                tracks[pair % len(tracks), :, 8 + local] * np.cos(window)[:, None]
                + tracks[(pair + 1) % len(tracks), :, local] * np.sin(window)[:, None]
            ) * amount[:, None]
            limit = np.array([1.0, 0.13, 0.34, 0.075])
            detail = detail.clip(-limit, limit).astype("f")
            x[:, 0] = (x[:, 0].astype("d") * 2 ** (detail[:, 0].astype("d") / 12.0)).clip(70.0, 360.0)
            x[:, 1] += detail[:, 1]
            motion = torch.from_numpy(detail)[None]
        excitation = struct.pack("<II", speaker, count) + x[:, 0].tobytes()
        flags = ()
        breath = None
        if "stability" in initial:
            from stability import controls

            actual = json.loads(voice.read_text().split("export const VOICE = ")[1].strip()[:-1])
            drive, level, bend = controls(x, fixed(actual["stability"], key), perf)
            x[:, 0] = (x[:, 0].astype("d") * 2 ** (bend / 12.0)).clip(70, 360)
            excitation = struct.pack("<II", speaker, count) + x[:, 0].tobytes()
            breath = torch.from_numpy(level.astype("f"))[None]
            flags = ("--drive",)
            excitation += drive.astype("<f4").tobytes()
        if perf.get("breathPulse"):
            # Breathy voiced frames use the same smoothed voicing gate as
            # the game. Old training banks without a regulator have unit drive.
            if not flags:
                excitation += np.ones(count, dtype="<f4").tobytes()
            v = (smooth_matrix(count, 0.85) @ x[:, 2]).clip(0, 1)
            excitation += v.astype("<f4").tobytes()
            flags = ("--voiced",)
        signals = node("excite", voice, excitation, flags)
        values = np.frombuffer(signals, dtype="<f4").copy()
        colour = values[: 4 * 2 * BINS].reshape(4, 2, BINS)
        source = torch.from_numpy(values[4 * 2 * BINS :].reshape(2, count, HOP).transpose(1, 0, 2))
        synth = Synth(count, colour, outputs, phase, perf)
        frames = torch.from_numpy(x)[None]
        for tag, net in [("int8", quant), ("float", model)]:
            if temporal:
                idx = key % len(table)
                z = table[idx] if net is quant else checkpoint["z"][temporal["rows"][idx]]
                pitch = (frames[..., :1] / 150.0).log2()
                base = torch.cat([pitch, frames[..., 1:]], -1)
                norm = (base - torch.tensor(render["center"])) * torch.tensor(render["scale"])
                narrow = frames[..., 10:] - frames[..., 10:] @ synth.smooth
                profile = timbre[:, None].expand(-1, count, -1)
                inputs = torch.cat([norm, 2.5 * narrow, 3 * (profile - 0.25)], dim=-1)
                limit = render["limit"]
                delta = limit * torch.tanh(net(inputs, z[None]) / limit) * perf.get("mix", render["mix"])
            else:
                delta = net(frames, timbre) * perf.get("mix", post["mix"] if post else 0)
            raw = synth(frames, source[None], torch.tensor([speaker]), delta, motion, breath=breath)
            if patch:
                full = blocks(frames, timbre, source[None], raw)
                raw = torch.lerp(raw, full, patch["mix"])
            y = raw[0].numpy()
            if perf.get("lowAttack") or perf.get("highAttack"):
                y = transient_detail(y, perf.get("lowAttack", 0.0), perf.get("highAttack", 0.0))
            if "subband" in initial and perf.get("equalization", 1.0):
                from subband import Analysis, decode

                rule = json.loads(voice.read_text().split("export const VOICE = ")[1].strip()[:-1])["subband"]
                y = Analysis(rule["centers"])(
                    torch.as_tensor(y, dtype=torch.float32)[None],
                    timbre,
                    decode(fixed(rule, key)),
                    perf.get("equalization", 1.0),
                )[0].numpy()
            clip = np.tanh(y * (0.109 / np.sqrt((y * y).mean())))
            rms = np.sqrt(np.mean((clip - ref) ** 2))
            corr = np.corrcoef(clip, ref)[0, 1]
            print(
                speaker,
                tag,
                len(ref),
                "samples, rms error",
                round(float(rms), 7),
                "correlation",
                round(float(corr), 7),
            )
            limit = 0.0001 if tag == "int8" and not patch else 0.004
            if not (rms < limit and corr > 0.999):
                mismatches.append((speaker, tag))
    assert offset == len(data)
    if mismatches:
        raise ValueError(f"Renderer and game disagree on {mismatches}")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    p.add_argument("--voice", type=Path, required=True)
    p.add_argument("--renderer", type=Path)
    p.add_argument("--cycles", type=Path)
    check(p.parse_args())
