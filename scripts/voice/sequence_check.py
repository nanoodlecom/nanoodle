"""Verify the exported ParticleGANs independently of the training loop."""

import argparse
import hashlib
import json
import subprocess
from pathlib import Path

import torch
from sequence import GROUPS, component, source
from sequence_export import codes, packed_net


def word_key(text):
    value = 0
    for letter in text:
        value = (31 * value + ord(letter)) & 0xFFFFFFFF
    return value


def vocabulary(path, part):
    from corpus import split
    from phrases import PHONES
    from words import tensors, words

    table = words(path, PHONES)
    rows = [(w, v) for w, v in table.items() if split(w) == part]
    ids = torch.tensor([word_key(word) for word, _ in rows])
    return rows, ids, tensors(rows, "cpu")


@torch.no_grad()
def score_words(model, data):
    from words import metric

    _rows, keys, examples = data
    g = packed_net("phones", model)
    z = codes(model)

    class Decoder:
        def eval(self):
            self.offset = 0

        def __call__(self, x):
            ids = keys[self.offset : self.offset + len(x)] % len(z)
            self.offset += len(x)
            return g(x.transpose(1, 2), z[ids]).transpose(1, 2)

    return metric(Decoder(), examples)


def player(model, request):
    script = Path(__file__).with_name("sequence_probe.mjs")
    result = subprocess.run(
        ["node", str(script), str(model.resolve())],
        input=json.dumps(request, allow_nan=False, separators=(",", ":")).encode(),
        stdout=subprocess.PIPE,
        check=True,
    )
    return json.loads(result.stdout)


def spelling(root, dictionary, part):
    data = vocabulary(dictionary, part)
    phones = read(root, "phones")
    reference = score_words(phones, data)
    # Disable the game's common-word exceptions. Count only model predictions.
    actual = player(root, {"words": [word for word, _ in data[0]]})
    expected = [labels for _, labels in data[0]]
    trials = list(zip(expected, actual, strict=True))
    report = {
        "words": len(trials),
        "exact": round(sum(x == y for x, y in trials) / len(trials), 6),
        "empty": sum(not v for v in actual),
    }
    if reference != report:
        raise ValueError(f"Spelling mismatch on {part}: {reference} vs {report}")
    return report


def read(root, name):
    raw = (root / (name + ".mjs")).read_bytes()
    record = json.loads((root / (name + ".json")).read_text())
    if hashlib.sha256(raw).hexdigest() != record["sha256"]:
        raise ValueError("Unexpected module digest for " + name)
    return json.loads(raw.decode().split(" = ", 1)[1].strip().removesuffix(";"))


@torch.no_grad()
def check_player(root, group, model, x):
    if group in ("filter", "affinity"):
        # Remove the padded context surrounding a real utterance before
        # comparing unpadded player inference to the training code.
        x = x[x.abs().sum(-1) > 0]
    keys = [0, 1, 23]
    actual = player(root, {"group": group, "x": x.tolist(), "keys": keys})
    selected = codes(model)[keys]
    g = packed_net(group, model)
    expected = g(x.expand(len(keys), -1, -1), selected)
    if group == "filter":
        for field, op in (("scale", torch.mul), ("mean", torch.add)):
            v = torch.tensor(model[field])
            expected = op(expected, torch.cat((v[:1], v[1:].repeat(9))))
    real = torch.tensor(actual).view_as(expected)
    error = (real - expected).abs()
    effect = (real[0] - real[1]).abs()
    if not (error.isfinite().all() and error.mean() < 0.0001 and effect.mean() > 1e-7):
        raise ValueError(f"Check int8 player for {group}, error {error.mean()}, effect {effect.mean()}")
    return {
        "jsMAE": error.mean().item(),
        "jsMax": error.max().item(),
        "jsParticleMAE": effect.mean().item(),
    }


def check(args, group, info, weights):
    from types import SimpleNamespace

    from sequence import Sequence
    from sequence_data import dataset
    from sequence_export import quantize

    module = "phones" if group == "phones" else "voice"
    original = component(source(args.base, module), group)
    init = Sequence(group, original, info["config"]["z"], 0).eval()
    state = torch.load(getattr(args, group), weights_only=True, map_location="cpu")
    generated, metadata = quantize(state, original, len(info["rows"]))
    if generated != weights or metadata != info:
        raise ValueError("Re-export differs from release for " + group)
    group_data = {
        "phones": (args.dictionary, None),
        "filter": (args.data, None),
        "affinity": (args.data, args.gestures),
        "stability": (args.controls, None),
        "render": (args.renderer, None),
        "subband": (args.paired, args.aligned),
    }
    data, extra = group_data[group]
    options = SimpleNamespace(
        base=args.base,
        group=group,
        data=data,
        extra=extra,
        device="cpu",
        batch=info["config"]["batch"],
    )
    (_, dev), fingerprint = dataset(options, original)
    if fingerprint != info["config"]["data"]:
        raise ValueError("Check data source for " + group)
    current = packed_net(group, weights)
    exact = Sequence(group, original, info["config"]["z"], 0).eval()
    exact.load_state_dict(state["generator"])
    z = codes(weights)
    points = state["z"][info["rows"]]
    report = check_player(args.model, group, weights, dev(0).x[0])
    values = []
    with torch.no_grad():
        for i in range(args.batches):
            batch = dev(i)
            ids = (torch.arange(len(batch.x)) + i) % len(z)
            reference = init(batch.x, None)
            output = current(batch.x, z[ids])
            raw = exact(batch.x, points[ids])
            alternate = current(batch.x, z[(ids + 1) % len(z)])
            initial, _ = batch.paired(reference, reference)
            measured, _ = batch.paired(output, reference)
            response = (batch.observe(output) - batch.observe(alternate)).abs().mean()
            error = (batch.observe(output) - batch.observe(raw)).abs().mean()
            values.append(torch.stack([initial, measured, response, error]))
    metrics = torch.stack(values).mean(0)
    if not metrics.isfinite().all() or metrics[2] <= 0:
        raise ValueError("Output does not depend on its latent or is non-finite")
    report.update(
        step=info["step"],
        exported=len(z),
        prior=len(state["z"]),
        examples=len(values) * options.batch,
        baselineLoss=metrics[0].item(),
        pairedLoss=metrics[1].item(),
        particleMAE=metrics[2].item(),
        quantizationMAE=metrics[3].item(),
    )
    return {k: round(v, 9) for k, v in report.items()}


def main():
    p = argparse.ArgumentParser(description=__doc__)
    for key in (
        "model",
        "base",
        "data",
        "dictionary",
        "gestures",
        "controls",
        "renderer",
        "paired",
        "aligned",
        *GROUPS,
        "out",
    ):
        p.add_argument("--" + key, required=True, type=Path)
    p.add_argument("--batches", type=int, default=32)
    p.add_argument("--test", action="store_true", help="Score held-out words only after selection")
    args = p.parse_args()
    torch.set_num_threads(1)
    meta = json.loads((args.model / "voice.json").read_text())
    names = json.loads((args.model / "phones.json").read_text())
    if meta["particlegan"]["phones"] != names["particlegan"]:
        raise ValueError("Inconsistent pronunciation model")
    voice = read(args.model, "voice")
    result = {"model": meta["sha256"], "spelling": names["sha256"], "split": "dev"}
    for name in GROUPS:
        weights = read(args.model, "phones") if name == "phones" else component(voice, name)
        result[name] = check(args, name, meta["particlegan"][name], weights)
        print(name, result[name], flush=True)
    for part in ("dev", "test") if args.test else ("dev",):
        result["int8" + part.title()] = spelling(args.model, args.dictionary, part)
        print(part, result["int8" + part.title()], flush=True)
    with args.out.open("x") as f:
        json.dump(result, f, indent=2, allow_nan=False)
        f.write("\n")


if __name__ == "__main__":
    main()
