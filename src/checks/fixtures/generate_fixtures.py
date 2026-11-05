"""Writes the fixtures the TypeScript tests compare against. Run with:

    python3 -B src/checks/fixtures/generate_fixtures.py

Everything here comes from the independent Python references and from hand worked lists, and never
from the TypeScript under test. probe/ is imported read only. probe/results/ is never read.
Sagar has not hand checked these, so every trace says checkedBySagar: false.
"""
import json
import os
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "probe"))

import gate_model as gm  # noqa: E402
import gate_sweeps  # noqa: E402
import round_contract as rc  # noqa: E402
import slide_rules as sr  # noqa: E402

TRACES = os.path.join(HERE, "traces")


def write(path, data, indent=1):
    with open(path, "w") as f:
        json.dump(data, f, indent=indent)
        f.write("\n")


def literal_rows(step, rounds):
    rows = []
    for t in range(1, rounds + 1):
        shipped, board, free = step()
        rows.append({"round": t, "shipped": shipped,
                     "stations": {str(k): {"inbound": v[0], "machine": v[1]} for k, v in board.items()}, "free": free})
    return rows


def contract_rows(machine, mode, rounds):
    """Compact rows: shipped, then inbound and machine for Stations 1, 2 and 3, then free cards."""
    rows = []
    for _ in range(rounds):
        rc.run_round(machine, mode)
        shipped, board, free = rc.state(machine)
        rows.append([shipped] + [x for k in (1, 2, 3) for x in board[k]] + [free])
    return rows


def traces():
    """The 8 round traces meant for Sagar's hand check, and 300 round full boards under both values."""
    os.makedirs(TRACES, exist_ok=True)
    hand = {"checkedBySagar": False, "method": "conwip", "traces": []}
    long = {"checkedBySagar": False, "method": "conwip",
            "columns": ["shipped", "inbound.1", "machine.1", "inbound.2", "machine.2", "inbound.3", "machine.3", "free"],
            "traces": []}
    for w in range(1, 10):
        start = "slide 33" if w >= 7 else "every card holds a job in Station 1's pile, as in the probes"
        hand["traces"].append({"name": f"literal, {w} cards", "cards": w, "handOff": "literal", "start": start,
                               "source": f"probe/slide_rules.py conwip({w})", "checkedBySagar": False,
                               "rows": literal_rows(sr.conwip(w), 8)})
        for mode in ("literal", "none"):
            long["traces"].append({"name": f"{mode}, {w} cards", "cards": w, "handOff": mode, "start": start,
                                   "source": f"probe/round_contract.py Conwip({w}), run_round {mode}",
                                   "checkedBySagar": False, "rows": contract_rows(rc.Conwip(w), mode, 300)})
    write(os.path.join(TRACES, "conwip.json"), hand)
    write(os.path.join(TRACES, "conwip_long.json"), long, indent=None)


# One list per cell, none of them a recorded test cell. All are checked with settings_refusal below.
CELLS = [
    dict(name="conwip literal", seed=11, cfg=dict(method="conwip", capacity=0.8, cap=4, hand_off="literal", horizon=400, warmup=100)),
    dict(name="conwip none k2 steady orders", seed=12, cfg=dict(method="conwip", capacity=0.45, k=2, cap=5, hand_off="none", order_rate=0.37, order_pattern="steady", horizon=400, warmup=100)),
    dict(name="conwip literal random orders", seed=13, cfg=dict(method="conwip", capacity=0.83, cap=3, hand_off="literal", order_rate=0.61, order_pattern="random", horizon=400, warmup=50)),
    dict(name="conwip uneven line with an outage", seed=14, cfg=dict(method="conwip", capacity=(0.91, 0.71, 0.86), cap=6, hand_off="literal", outages=((2, 50, 20),), horizon=300, warmup=30)),
    dict(name="conwip none five stations other attempt", seed=15, attempt=2, rep0=3, cfg=dict(method="conwip", stations=5, capacity=0.77, cap=9, hand_off="none", horizon=300, warmup=30)),
    dict(name="push even no orders", seed=21, cfg=dict(method="push", capacity=0.75, release_rate=0.7, hand_off="literal", horizon=400, warmup=100)),
    dict(name="push random pacing random orders", seed=22, cfg=dict(method="push", capacity=0.82, release_rate=0.63, release_pattern="random", order_rate=0.55, order_pattern="random", hand_off="none", horizon=400, warmup=100)),
    dict(name="push even, chances lost to no orders", seed=23, cfg=dict(method="push", capacity=0.8, release_rate=0.9, order_rate=0.5, order_pattern="steady", hand_off="literal", horizon=400, warmup=100)),
    dict(name="push over capacity grows the floor", seed=24, cfg=dict(method="push", capacity=0.6, release_rate=0.9, hand_off="none", horizon=400, warmup=100)),
    dict(name="push two stations k3", seed=25, cfg=dict(method="push", stations=2, capacity=0.3, k=3, release_rate=0.27, hand_off="literal", horizon=400, warmup=100)),
    dict(name="arrival random orders", seed=31, cfg=dict(method="arrival", capacity=0.81, order_rate=0.6, order_pattern="random", hand_off="none", horizon=400, warmup=100)),
    dict(name="arrival steady orders k2 literal", seed=32, cfg=dict(method="arrival", capacity=0.41, k=2, order_rate=0.3, order_pattern="steady", hand_off="literal", horizon=400, warmup=100)),
]

METRICS = ("throughput", "floor_wip", "backlog", "floor_cycle_time", "customer_wait", "unfinished_orders",
           "unfinished_age_mean", "unfinished_age_max", "backlog_growth", "floor_growth", "jobs_measured", "held_fraction",
           "utilization", "little_wip", "little_total", "open_orders")


def clean(x):
    x = float(x)
    return None if x != x else x


def gate_cells():
    out = {"checkedBySagar": False, "source": "probe/gate_model.py simulate, live, never probe/results/", "cells": []}
    for cell in CELLS:
        cfg = gm.Config(**cell["cfg"])
        why = gate_sweeps.settings_refusal(cfg, pending=True)
        if why:
            raise SystemExit(f"{cell['name']}: {why}")
        attempt, rep0 = cell.get("attempt", 0), cell.get("rep0", 0)
        result = gm.simulate(cfg, seed=cell["seed"], reps=1, attempt=attempt, rep0=rep0, keep_history=True, checks=True)
        h = result.history
        out["cells"].append({
            "name": cell["name"], "seed": cell["seed"], "attempt": attempt, "replication": rep0,
            "method": cfg.method, "stations": cfg.stations, "handOff": cfg.hand_off,
            "successPpm": cfg.success_ppm(), "k": list(cfg.k),
            "cards": cfg.cap if cfg.method == "conwip" else None,
            "orders": {"pattern": "none", "ratePpm": 0} if cfg.order_rate is None else
                      {"pattern": cfg.order_pattern, "ratePpm": int(round(cfg.order_rate * gm.PPM))},
            "releaseRatePpm": None if cfg.release_rate is None else int(round(cfg.release_rate * gm.PPM)),
            "releasePacing": cfg.release_pattern,
            "windows": [{"station": s, "fromRound": first + 1, "rounds": length} for s, first, length in cfg.outages],
            "horizon": cfg.horizon, "warmUp": cfg.warmup,
            "arrivals": h["arr"][:, 0].tolist(), "releases": h["rel"][:, 0].tolist(), "shipments": h["shp"][:, 0].tolist(),
            "metrics": {name: clean(result.rep_metrics[name][0]) for name in METRICS},
        })
    write(os.path.join(HERE, "gate_cells.json"), out, indent=None)


def fnv1a(words):
    h = 0x811C9DC5
    for w in words:
        for shift in (0, 8, 16, 24):
            h ^= (w >> shift) & 0xFF
            h = (h * 0x01000193) & 0xFFFFFFFF
    return h


def hashes():
    """The canonical list written out by hand from docs/module_contract.md, for CONWIP's slide start
    at 7 cards and for the board after literal round 1, worked through by hand:
    Station 3 finishes job 1, starts job 2, ships job 1 and frees its card.
    Station 2 finishes job 3 into inbound.3, with nothing to start.
    Station 1 finishes job 4 into inbound.2, starts job 5, and job 8 is released in round 1."""
    c = 4  # the card type code for C
    zero = [0, 0, 0, 0]
    start = (
        [1, 7, 8, 0] + zero + zero + zero
        + [3, 5, 6, 7] + [0] + [1, 2]   # inbound.1, inbound.2, inbound.3
        + [1, 4] + [1, 3] + [1, 1]      # machine.1, machine.2, machine.3
        + [0]                           # outbound.3
        + [0]                           # box.C.0
        + [j for i in range(1, 8) for j in (i, c, 0, 0, 0)]
        + [4294967295]
    )
    after_one = (
        [2, 7, 9, 1] + zero + zero + zero
        + [3, 6, 7, 8] + [1, 4] + [1, 3]  # inbound.1, inbound.2, inbound.3
        + [1, 5] + [0] + [1, 2]           # machine.1, machine.2, machine.3
        + [0]                             # outbound.3
        + [0]                             # box.C.0
        + [j for i in range(2, 8) for j in (i, c, 0, 0, 0)]
        + [8, c, 0, 1, 1]
        + [4294967295]
    )
    write(os.path.join(HERE, "hashes.json"), {
        "checkedBySagar": False,
        "source": "lists written by hand from docs/module_contract.md, FNV 1a in Python",
        "conwipSlideStart": {"list": start, "hash": fnv1a(start)},
        "conwipAfterLiteralRoundOne": {"list": after_one, "hash": fnv1a(after_one)},
    })


if __name__ == "__main__":
    traces()
    gate_cells()
    hashes()
    print("Fixtures written.")
