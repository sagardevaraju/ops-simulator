"""Copies the 5 cross check cells, chosen in cross_check_choice.json before any run, out of the record.
Run with:

    python3 -B src/checks/fixtures/extract_cross_check.py

This is the only fixture that reads probe/results/. It copies settings and summary values as written,
and converts rates to parts per million the way probe/gate_model.py does, int(round(x x 1,000,000)).
Python wrote NaN for a missing value, and this writes null.
"""
import json
import math
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
PPM = 1_000_000


def clean(x):
    return None if x is None or (isinstance(x, float) and math.isnan(x)) else x


def main():
    choice = json.load(open(os.path.join(HERE, "cross_check_choice.json")))
    record = json.load(open(os.path.join(ROOT, choice["recordFile"])))
    keep = choice["metrics"] + ["backlog_growth", "floor_growth"]
    out = {"checkedBySagar": False, "source": choice["recordFile"], "commit": record["commit"], "recordSeed": record["seed"], "cells": []}
    for pick in choice["cells"]:
        found = [c for c in record["cells"] if c["cell"] == pick["cell"]
                 and ("orderPattern" not in pick or c["settings"]["order_pattern"] == pick["orderPattern"])]
        if len(found) != 1:
            raise SystemExit(f"{pick['cell']}: {len(found)} matches")
        c = found[0]
        s = c["settings"]
        out["cells"].append({
            "cell": c["cell"],
            "seed": c["seed"], "attempt": c["attempt"], "replications": c["replications"],
            "method": s["method"], "stations": s["stations"], "handOff": s["hand_off"],
            "successPpm": [int(round(cap * k * PPM)) for cap, k in zip(s["capacity"], s["k"])], "k": s["k"],
            "cards": s["cap"] if s["method"] == "conwip" else None,
            "orders": {"pattern": "none", "ratePpm": 0} if s["order_rate"] is None else
                      {"pattern": s["order_pattern"], "ratePpm": int(round(s["order_rate"] * PPM))},
            "releaseRatePpm": None if s["release_rate"] is None else int(round(s["release_rate"] * PPM)),
            "releasePacing": s["release_pattern"],
            "horizon": s["horizon"], "warmUp": s["warmup"],
            "metrics": {name: {k: clean(v) for k, v in c["metrics"][name].items()} for name in keep},
            "flags": c["flags"],
        })
    with open(os.path.join(HERE, "cross_check_cells.json"), "w") as f:
        json.dump(out, f, indent=1)
        f.write("\n")
    print("Cross check cells written.")


if __name__ == "__main__":
    main()
