"""Choose a delivery policy on development dialogue before testing new lines."""

import argparse
import json
import math
from hashlib import sha256
from pathlib import Path
from statistics import mean

from performance import validate_policy


def select(studies):
    if not studies:
        raise ValueError("Need at least one development study")
    setup = studies[0]["setup"]
    policies = setup["policies"]
    folds = setup["folds"]
    if set(folds) != {"choose", "check"} or set(setup["texts"]) != set(folds["choose"] + folds["check"]):
        raise ValueError("Use only development lines to select alternate readings")
    if len(set(setup["texts"])) != sum(map(len, folds.values())) or any(
        len(lines) < 4 for lines in folds.values()
    ):
        raise ValueError("Use distinct development lines")
    if len({s["model"] for s in studies}) != len(studies):
        raise ValueError("Include each model once")
    for s in studies:
        if s["setup"] != setup or s["runtime"] != studies[0]["runtime"] or len(s["results"]) != len(policies):
            raise ValueError("Use the same texts, policies, and evaluator for each model")
    table = []
    for i, policy in enumerate(policies):
        validate_policy(policy)
        scores = []
        missed = 0
        slow = 0.0
        for s in studies:
            for name, lines in folds.items():
                data = s["results"][i][name]
                correct = data["correct"]
                if (
                    data["lines"] != len(lines)
                    or len(correct) != 4
                    or any(type(c) is not int or c < 0 or c > 4 * len(lines) for c in correct)
                    or not math.isfinite(data["score"])
                    or not 0 <= data["p95PacePct"] < math.inf
                ):
                    raise ValueError("Invalid take evidence")
                if correct[0] != s["results"][0][name]["correct"][0]:
                    raise ValueError("Each policy must share its original take")
                missed += max(0, 3 * correct[0] - sum(correct[1:]))
                slow = max(slow, data["p95PacePct"])
                scores.append(data["score"])
        table.append(
            {
                "index": i,
                "policy": policy,
                "meanScore": mean(scores),
                "deficit": missed,
                "maxP95PacePct": slow,
                "eligible": missed == 0 and slow <= 15,
            }
        )
    viable = [row for row in table if row["eligible"]]
    if not viable:
        raise ValueError("No policy maintained speaker identification and pace")
    return max(viable, key=lambda row: row["meanScore"])["index"], table


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("reports", nargs="+", type=Path)
    p.add_argument("--out", type=Path, required=True)
    p.add_argument("--control", type=int, help="Export a specific comparison instead of the winner")
    a = p.parse_args()
    raw = [f.read_bytes() for f in a.reports]
    winner, table = select([json.loads(s) for s in raw])
    chosen = winner if a.control is None else a.control
    if not 0 <= chosen < len(table):
        p.error("Unknown policy")
    fit = {"inputs": [sha256(s).hexdigest() for s in raw], "winner": winner, "chosen": chosen, "table": table}
    with a.out.open("x") as f:
        json.dump({"model": table[chosen]["policy"], "fit": fit}, f, indent=2, allow_nan=False)
        f.write("\n")
    print("Selected", winner, "exported", chosen, table[chosen])


if __name__ == "__main__":
    main()
