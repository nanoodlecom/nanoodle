"""Emit signed eight-bit row-wise weights. Check them again in PyTorch."""

import argparse
import base64
import hashlib
import json
from pathlib import Path

import numpy as np
import torch
from model import Editor, measure
from samples import spec


def bundle(model):
    arrays = {}
    payload = bytearray()
    restored = {}
    for name, tensor in model.state_dict().items():
        arr = tensor.cpu().numpy().astype("<f4")
        start = len(payload)
        if arr.ndim == 2:
            scale = np.maximum(np.abs(arr).max(axis=1) / 127, np.float32(1e-10))
            q = np.rint(arr / scale[:, None]).clip(-127, 127).astype(np.int8)
            payload.extend(scale.astype("<f4").tobytes())
            payload.extend(q.tobytes())
            arr = q.astype(np.float32) * scale[:, None]
        else:
            payload.extend(arr.tobytes())
        arrays[name] = [start, *list(arr.shape)]
        restored[name] = torch.from_numpy(arr)
    packed = dict(
        spec(),
        **model.config(),
        arrays=arrays,
        sha256=hashlib.sha256(payload).hexdigest(),
        weights=base64.b64encode(payload).decode(),
    )
    model.load_state_dict(restored)
    return packed, len(payload)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("arrays", type=Path)
    parser.add_argument("weights", type=Path)
    parser.add_argument("out", type=Path)
    parser.add_argument("--test", action="store_true")
    a = parser.parse_args()
    torch.set_num_threads(1)
    dev = "cuda" if torch.cuda.is_available() else "cpu"
    ckpt = torch.load(a.weights, weights_only=True, map_location="cpu")
    model = Editor(**ckpt["cfg"])
    model.load_state_dict(ckpt["weights"])
    model.to(dev).eval()
    split = "test" if a.test else "dev"
    test = torch.from_numpy(np.load(a.arrays / (split + ".npy"))).long().to(dev)
    before = measure(model, test)
    result, size = bundle(model)
    after = measure(model, test)
    a.out.mkdir(exist_ok=True, parents=True)
    encoded = json.dumps(result, separators=(",", ":"))
    (a.out / "compact.json").write_text(encoded + "\n")
    count = sum(x.numel() for x in model.parameters())
    (a.out / "weights.mjs").write_text(
        f"// {count:,} parameters. See the compact fitter training recipe.\n"
        + "export const weights = "
        + encoded
        + ";\n"
    )
    metrics = {
        "split": split,
        "model": ckpt["cfg"],
        "step": ckpt["dev"]["step"],
        "params": sum(x.numel() for x in model.parameters()),
        "full": before,
        "int8": after,
        "bytes": size,
        "sha256": result["sha256"],
    }
    (a.out / ("quality-" + split + ".json")).write_text(json.dumps(metrics, indent=2) + "\n")
    print(json.dumps(metrics), flush=True)


if __name__ == "__main__":
    main()
