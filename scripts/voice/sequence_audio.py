"""Compare paired recordings with the differentiable game audio path."""

import hashlib
import json
from types import SimpleNamespace

import torch
from render_train import HOP, Objective, Spectra, Synth, read_data, smooth_matrix
from sequence_data import Batch


class Sound:
    """Use band levels and motion as critic observations for both filters."""

    def __init__(self, device):
        self.measure = Spectra(400).to(device)
        self.loss = Objective().to(device)

    def levels(self, wave):
        bands = self.measure(wave)[1]
        return torch.cat([bands.mean(1) + 4.5, bands.diff(dim=1).abs().mean(1) * 2], 1)

    def batch(self, x, profile, reference, render):
        context = torch.cat([x[:, x.size(1) // 2], profile], 1)
        target = self.levels(reference)

        def observe(out):
            return self.levels(render(out)[0])

        def paired(out, original):
            wave, delta = render(out)
            return self.loss(wave, reference, delta), (out - original).square().mean()

        return Batch(x, context, target, observe, paired)


def rendering(a, model):
    raw = (a.data / "index.json").read_bytes()
    meta = json.loads(raw)
    length = 76
    inside = slice(23 * HOP, -23 * HOP)
    synth = Synth(length, meta["colour"], 64, model["phase"]).to(a.device)
    center = torch.tensor(model["center"], device=a.device)
    scale = torch.tensor(model["scale"], device=a.device)
    smooth = torch.as_tensor(smooth_matrix(64, 3.65).T, dtype=torch.float32, device=a.device)
    profiles = torch.tensor(meta["timbre"], device=a.device)
    sound = Sound(a.device)
    limit = model["limit"]

    def partition(part):
        get = read_data(meta, a.data, part, length, a.device)

        def sample(k):
            frames, signals, speakers, wave = get(k, a.batch)
            pitch = (frames[..., :1] / 150.0).log2()
            base = (torch.cat([pitch, frames[..., 1:]], -1) - center) * scale
            contrast = frames[..., 10:] - frames[..., 10:] @ smooth
            profile = profiles[speakers]
            colour = profile[:, None].expand(-1, length, -1)
            x = torch.cat([base, 2.5 * contrast, 3.0 * (colour - 0.25)], -1)

            def play(out):
                change = limit * torch.tanh(out / limit)
                audio = synth(frames, signals, speakers, change)
                return audio[:, inside], change[:, 23:-23]

            return sound.batch(x, profile, wave[:, inside], play)

        return sample

    return tuple(map(partition, ("train", "dev"))), hashlib.sha256(raw).hexdigest()


def subbands(a, model):
    from band_tune import RMS, STRIDE, compress, read_pair
    from subband import HOP as STEP
    from subband import Analysis

    raw = (a.data / "index.json").read_bytes()
    meta = json.loads(raw)
    args = SimpleNamespace(paired=a.data, aligned=a.extra, span=72, batch=a.batch)
    analysis = Analysis(model["centers"]).to(a.device)
    border = (sum(model["dilations"]) + 12) // 2
    inside = slice(STRIDE * border, -STRIDE * border)
    sound = Sound(a.device)
    limit = model["limit"]

    def partition(part):
        get = read_pair(args, meta, part, a.device)

        def sample(k):
            dry, ref, profile = get(k)
            power = dry.new_full((len(dry),), RMS**2)
            length = torch.full((len(dry),), dry.size(1), device=a.device)
            _, _, _, levels, total = analysis.measure(dry, length, power)
            x = analysis.features(levels, total, profile, length // STEP)

            def play(out):
                gain, angle = (limit * torch.tanh(out / limit)).chunk(2, dim=-1)
                delta = torch.cat([gain, angle * model["rotation"]], dim=-1)

                def predicted(_features):
                    return delta

                predicted.rotation = model["rotation"]
                wave = analysis(dry, profile, predicted, mean_power=power)
                return torch.tanh(wave[:, inside]), delta[:, 2 * border : -2 * border]

            return sound.batch(x, profile, compress(ref[:, inside]), play)

        return sample

    return tuple(map(partition, ("train", "dev"))), hashlib.sha256(raw).hexdigest()
