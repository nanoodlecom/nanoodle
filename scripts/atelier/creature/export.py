"""Quantize the live generator, select learned rows and evaluate a fresh sample."""

import argparse
import base64
import json
from hashlib import sha256
from pathlib import Path

import numpy as np
import torch
from train import FAMILIES, FEATURES, design, network

ROWS = 256


def q8(x):
    scale = np.maximum(np.abs(x).max(1), 1e-8).astype("<f") / 127
    q = np.rint(x / scale[:, None]).clip(-127, 127).astype("i1")
    return scale.tobytes() + q.tobytes(), q * scale[:, None]


def distances(x, y):
    d2 = (x * x).sum(1)[:, None] + (y * y).sum(1)[None, :] - 2 * x @ y.T
    return np.sqrt(np.maximum(d2, 0) / x.shape[1])


def fresh(seed, size):
    return design(size, torch.Generator().manual_seed(seed), torch.device("cpu")).numpy()


def rmse(x):
    return np.sqrt(np.mean(x * x))


def choose(labels, candidates):
    # Labels reflect the learned six tag scores. For every family take the
    # closest distinct quantized output to each of 255 design draws plus its
    # mean. Retain only well-formed rows with an unambiguous family tag.
    result = []
    metrics = {}
    for i, family in enumerate(FAMILIES):
        ref = labels[labels[:, -len(FAMILIES) + i] > 0]
        mean = ref.mean(0, keepdims=True)
        tag_error = np.abs(candidates[:, -len(FAMILIES):] - mean[:, -len(FAMILIES):]).max(1)
        eligibility = (
            (tag_error < .55) &
            (candidates[:, :2] @ mean[0, :2] > .9) &
            (np.abs(candidates[:, 2:len(FEATURES)]).max(1) < 2.15)
        )
        eligible = np.flatnonzero(eligibility)
        if len(eligible) < ROWS:
            raise ValueError(f"Too few learned particles in {family}: {len(eligible)}")
        targets = np.concatenate([mean, ref[:ROWS - 1]], 0)
        pool = candidates[eligible]
        # Nearest-neighbor selection alone over-favors rows near the center.
        # Also match each target's distance from the family mean. Select
        # whole particles without modifying their codes or the trained net.
        d = distances(targets, pool) + np.abs(distances(targets, mean) - distances(pool, mean).T)
        for row in d:
            pick = row.argmin()
            result.append(int(eligible[pick]))
            d[:, pick] = np.inf
        metrics[family] = {"eligible": len(eligible), "selected": ROWS}
    assert len(set(result)) == len(result)
    return result, metrics


def measure(x, held, baseline, score):
    for i, family in enumerate(FAMILIES):
        ref = held[held[:, -len(FAMILIES) + i] > 0, :len(FEATURES)]
        rows = x[i * ROWS:(i + 1) * ROWS, :len(FEATURES)]
        direct = baseline[baseline[:, -len(FAMILIES) + i] > 0, :len(FEATURES)]
        mu = rmse(rows.mean(0) - ref.mean(0))
        nearest = np.median(distances(ref, rows).min(1))
        constant = np.median(distances(ref, direct.mean(0, keepdims=True)))
        synthetic = np.median(distances(ref, direct[:ROWS]).min(1))
        score[family].update({
            "evaluation_draws": len(ref),
            "mean_rmse": round(float(mu), 5),
            "median_coverage": round(float(nearest), 5),
            "median_coverage_family_mean": round(float(constant), 5),
            "median_coverage_direct_draws": round(float(synthetic), 5),
            "spread_ratio": round(float(rmse(rows.std(0)) / rmse(ref.std(0))), 5),
        })
        if not (nearest < constant and mu < .3):
            raise ValueError(f"Poor fit for {family}: {score[family]}")


@torch.inference_mode()
def main():
    ap = argparse.ArgumentParser(description=__doc__)
    ap.add_argument("--out", type=Path, default=Path("creature-runs"))
    ap.add_argument("--module", type=Path)
    ap.add_argument("--metrics", type=Path)
    args = ap.parse_args()
    state = torch.load(args.out / "creature.pt", map_location="cpu", weights_only=False)  # own checkpoint only
    cfg = state["config"]
    if state["step"] != cfg["steps"]:
        raise ValueError("Use a finished run.")
    if cfg["train"] != sha256(Path(__file__).with_name("train.py").read_bytes()).hexdigest():
        raise ValueError("Training source changed.")
    g = network(cfg["latent"], cfg["outputs"], cfg["width"]).eval()
    g.load_state_dict(state["g"])
    original = g(state["particles"]).numpy()
    payload = b""
    for layer in g:
        if isinstance(layer, torch.nn.Linear):
            packed, weights = q8(layer.weight.detach().numpy())
            payload += packed + layer.bias.detach().numpy().astype("<f").tobytes()
            layer.weight.copy_(torch.from_numpy(weights))
    z = state["particles"].numpy()
    _, decoded = q8(z)
    candidates = g(torch.from_numpy(decoded)).numpy()
    picks, score = choose(fresh(2000, 16384), candidates)
    payload += q8(z[picks])[0]
    actual = candidates[picks]
    # Separate streams for the final evaluation and the two analytical
    # baselines. They are not used to rank or choose particles.
    measure(actual, fresh(4000, 8192), fresh(5000, 16384), score)
    record = {
        "recipe": "unified_v22", "steps": state["step"], "seed": cfg["seed"], "batch": cfg["batch"],
        "train_sha256": cfg["train"], "torch": cfg["torch"], "pg": cfg["pg"],
        "architecture": [cfg["latent"], cfg["width"], cfg["width"], cfg["outputs"]],
        "bytes": len(payload), "sha256": sha256(payload).hexdigest(),
        "prior": len(z), "retained": len(picks),
        "rmse_vs_live": float(rmse(original[picks] - actual)), "families": score,
    }
    code = (
        "// Generated by nanoodle/scripts/atelier/creature/export.py with ParticleGAN "
        + cfg["pg"] + " unified_v22. Row scales and biases are little-endian float32.\n"
        + f"export const LAYERS = {json.dumps(record['architecture'])};\n"
        + f"export const FAMILIES = {json.dumps(FAMILIES)};\n"
        + f"export const ROWS = {ROWS};\n"
        + 'export const DATA = "' + base64.b64encode(payload).decode() + '";\n'
    )
    record["module_bytes"] = len(code.encode())
    record["module_sha256"] = sha256(code.encode()).hexdigest()
    if len(payload) != 59392 or record["module_bytes"] > 81000:
        raise ValueError("Check the architecture and the weight budget before exporting.")
    (args.module or args.out / "net.mjs").write_text(code)
    # Kept beside the checkpoint for an independent comparison with JS.
    np.array(actual, dtype="<f").tofile(args.out / "reference.f32")
    (args.out / "rows.json").write_text(json.dumps(picks))
    info = json.dumps(record, indent=2)
    print(info)
    (args.metrics or args.out / "results.json").write_text(info + "\n")


if __name__ == "__main__":
    main()
