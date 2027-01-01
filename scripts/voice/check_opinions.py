"""Validate the optional held-back scores against the actual game recordings."""

import argparse
import json
from pathlib import Path

import numpy as np
from evidence import paired
from meters import FOLDS


def validate(game, scores):
    names = [m["name"] for m in game["models"]]
    if len(scores) != len(FOLDS) or sorted(v["fold"] for v in scores) != list(range(len(FOLDS))):
        raise ValueError("Use each fold once")
    byfold = []
    prompts = json.loads(Path(__file__).with_name("watch.json").read_text())
    if len(prompts) != game["prompts"]:
        raise ValueError("Use the same number of game lines")
    for report in sorted(scores, key=lambda v: v["fold"]):
        if (
            report["weights"] != FOLDS[report["fold"]]
            or report["collection"] != "watch"
            or report["window"] != "fixed-20-50-80"
            or report["mix"]
            or report["prompts"] != prompts
            or set(report["models"]) != set(names)
        ):
            raise ValueError("Check scores, prompts and scoring protocol")
        rows = []
        for model in game["models"]:
            row = report["models"][model["name"]]
            if row["voice"] != model["model"] or row["signals"] != model["utterances"]["natural"]:
                raise ValueError("Different signals in held-back check")
            v = np.asarray(row["values"])
            if v.shape != (4, len(prompts)) or not np.isfinite(v).all() or abs(v.mean() - row["mean"]) > 1e-6:
                raise ValueError("Invalid ratings")
            rows.append(v)
        byfold.append(rows)
    means = np.mean(byfold, axis=0)
    comparisons = [paired(old, means[-1], np.ones_like(old)) for old in means[:-1]]
    return {
        "window": scores[0]["window"],
        "folds": len(scores),
        "predictions": np.mean(byfold, axis=(2, 3)).tolist(),
        "views": [means.mean((1, 2)).tolist(), *means.mean(2).T.tolist()],
        "comparisons": comparisons,
    }


if __name__ == "__main__":
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--scores", nargs="+", type=Path, required=True)
    p.add_argument("--game", type=Path, required=True)
    p.add_argument("--out", type=Path, required=True)
    a = p.parse_args()
    data = validate(json.loads(a.game.read_text()), [json.loads(path.read_text()) for path in a.scores])
    with a.out.open("x") as f:
        json.dump(data, f, indent=2, allow_nan=False)
    print("Paired UTMOSv2", data["views"][0])
