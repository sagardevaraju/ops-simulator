"""Gate sweeps (item 6): the sweep table in docs/design/push_pull_simulator_design.md as named configurations.

Each sweep is a function that returns a list of cells. A cell is one Config from probe/gate_model.py plus the
factors that name it. Every cell runs under both hand off values. Plant values are shared across cells, since
every cell uses the same seed, so methods meet the same machine luck at each station and round.

Modes
  smoke    4 replications, 400 rounds, at most 2 cells per sweep. Proves the code runs. Output goes to the screen,
           and is refused for any path under probe/results, so smoke numbers are never committed as results.
  explore  50 replications. Needs an explicit --out that is not the canonical results file.
  report   200 replications and 95% intervals. Refused while docs/gate_report.md still says the recorded tests
           await Sagar's approval. Writes probe/results/gate_model.json unless --out says otherwise.

Commands
  python3 probe/gate_sweeps.py --list
  python3 probe/gate_sweeps.py --sweep e3_tight_caps --mode smoke
  python3 probe/gate_sweeps.py --all --mode report            (only after approval)

Choices that the design leaves open, made here and flagged for Sagar
  * Plan capacity is the success chance of the base plant, 0.80. A capacity error scales every station's success
    chance by (1 + error). In the unbalanced line the plan capacity is the bottleneck, 0.70.
  * Caps "reset after the error" are the fixed caps scaled by (1 + error) and rounded to the nearest card. Inferred.
  * "Caps 7 and 12" are for three stations. For a line of n stations they scale by n / 3 and round.
  * Orders are steady, at load at plan times plan capacity, unless a sweep says random.
  * E5 spare capacity s means orders arrive at plan capacity / (1 + s).
  * "The bottleneck at each station" is read as three variants of the three station line, with Station 1, 2 or 3 at 0.70,
    plus the balanced five station line.
  * Fixed rate release is even paced unless a cell says random. The course robustness sweep runs both, since the
    course's open line equation assumes random arrivals.
"""
from __future__ import annotations

import argparse
import dataclasses
import datetime
import json
import os
import sys
from dataclasses import dataclass, field

import numpy as np

import gate_model as gm
from gate_model import Config, round_cap, simulate

HERE = os.path.dirname(os.path.abspath(__file__))
RESULTS_DIR = os.path.join(HERE, "results")
CANONICAL_OUT = os.path.join(RESULTS_DIR, "gate_model.json")
REPORT_DOC = os.path.join(HERE, "..", "docs", "gate_report.md")
DRAFT_MARKER = "DRAFT, awaiting Sagar's approval"

PLAN = 0.80
BOTTLENECK = 0.70
BASE_SEED = 20261110
HAND_OFFS = ("literal", "none")
FIXED_CAPS = (7, 12)
ERRORS_5 = [round(-0.20 + 0.05 * i, 2) for i in range(9)]   # -20% to +20% in 5% steps
MODES = {
    "report": {"reps": 200, "horizon": None, "warmup": None, "max_cells": None},
    "explore": {"reps": 50, "horizon": None, "warmup": None, "max_cells": None},
    "smoke": {"reps": 4, "horizon": 400, "warmup": 100, "max_cells": 2},
}


@dataclass
class Cell:
    sweep: str
    name: str
    cfg: Config
    factors: dict
    kind: str = "single"                # "single" or "pairing"
    cfg_b: Config | None = None         # pairing only
    derive: tuple = ()
    extra: dict = field(default_factory=dict)


# ----------------------------------------------------------------------------------------------------------
# Building blocks
# ----------------------------------------------------------------------------------------------------------

def plant(error=0.0, stations=3, bottleneck=None):
    """Returns (plan capacity, true capacities). The error scales every station's success chance."""
    caps = [PLAN] * stations
    if bottleneck is not None:
        caps[bottleneck - 1] = BOTTLENECK
    return min(caps), tuple(c * (1 + error) for c in caps)


def method_set(plan_cap, error, stations=3, names=None):
    """The methods compared in E2b style cells. Keys are labels, values are Config fields."""
    scale = stations / 3
    caps = [round_cap(c * scale) for c in FIXED_CAPS]
    out = {"push_plan": dict(method="push", release_rate=plan_cap),
           "push_margin": dict(method="push", release_rate=0.9 * plan_cap),
           "arrival": dict(method="arrival")}
    for c in caps:
        out[f"conwip_{c}"] = dict(method="conwip", cap=c)
    for c in caps:
        out[f"conwip_{c}_reset"] = dict(method="conwip", cap=round_cap(c * (1 + error)))
    return {k: v for k, v in out.items() if names is None or k in names}


def cell(sweep, label, factors, **cfg_fields):
    tag = "|".join(f"{k}={v:.6g}" if isinstance(v, float) else f"{k}={v}" for k, v in factors.items())
    return Cell(sweep, f"{sweep}|{label}|{tag}" if tag else f"{sweep}|{label}", Config(**cfg_fields),
                dict(factors, method_label=label))


def order_cell(sweep, label, mfields, plan_cap, true_caps, load, stations=3, error=0.0, pattern="steady", **factors):
    f = dict(factors, load_at_plan=load, error=error, stations=stations)
    return cell(sweep, label, f, stations=stations, capacity=true_caps, order_rate=load * plan_cap,
                order_pattern=pattern, **mfields)


# ----------------------------------------------------------------------------------------------------------
# The sweeps
# ----------------------------------------------------------------------------------------------------------

def sweep_course_robustness():
    """5 stations, success chance 0.05 so one job takes 20 rounds on average, work always available.
    Cap and rate at 10% steps around their best values (cap 16, rate 0.776 per course time unit)."""
    cells = []
    for x in (-0.2, -0.1, 0.0, 0.1, 0.2):
        base = dict(stations=5, capacity=0.05, horizon=200_000, warmup=20_000)
        cells.append(Cell("course_robustness", f"course_robustness|conwip|error={x}",
                          Config(method="conwip", cap=16 * (1 + x), **base), {"error": x, "method_label": "conwip"},
                          derive=("course_profit",)))
        for pat in ("random", "even"):
            cells.append(Cell("course_robustness", f"course_robustness|push_{pat}|error={x}",
                              Config(method="push", release_rate=0.776 * 0.05 * (1 + x), release_pattern=pat, **base),
                              {"error": x, "method_label": f"push_{pat}"}, derive=("course_profit",)))
    return cells


def sweep_e1_slack():
    """E1: load 0.5 to 1.0 on the base plant, four methods."""
    cells = []
    plan_cap, caps = plant()
    for load in (0.5, 0.7, 0.8, 0.9, 1.0):
        for label, mf in method_set(plan_cap, 0.0, names=("push_plan", "arrival", "conwip_7", "conwip_12")).items():
            cells.append(order_cell("e1_slack", label, mf, plan_cap, caps, load))
    return cells


def sweep_e2b_capacity_error(sweep="e2b_capacity_error", derive=(), loads=(0.9, 1.0, 1.1), errors=ERRORS_5):
    """E2b: capacity error from -20% to +20%, load at plan 0.9, 1.0, 1.1, push at plan and with a margin, caps fixed and reset."""
    cells = []
    for load in loads:
        for e in errors:
            plan_cap, caps = plant(e)
            for label, mf in method_set(plan_cap, e).items():
                c = order_cell(sweep, label, mf, plan_cap, caps, load, error=e)
                c.derive = derive
                cells.append(c)
    return cells


def sweep_lumpy_release():
    """Load 0.7 at plan, below capacity. Steady and random orders, with even and random release pacing."""
    cells = []
    plan_cap, caps = plant()
    for pat in ("steady", "random"):
        for rel in ("even", "random"):
            cells.append(order_cell("lumpy_release", f"push_plan_{rel}", dict(method="push", release_rate=plan_cap,
                                    release_pattern=rel), plan_cap, caps, 0.7, pattern=pat))
        for label, mf in method_set(plan_cap, 0.0, names=("arrival", "conwip_7", "conwip_12")).items():
            cells.append(order_cell("lumpy_release", label, mf, plan_cap, caps, 0.7, pattern=pat))
    return cells


def sweep_e3_tight_caps():
    """E3: CONWIP caps 1 to 20 at load 0.8, 0.9, 1.0."""
    cells = []
    plan_cap, caps = plant()
    for load in (0.8, 0.9, 1.0):
        for w in range(1, 21):
            cells.append(order_cell("e3_tight_caps", f"conwip_{w}", dict(method="conwip", cap=w), plan_cap, caps, load))
    return cells


def sweep_e4_cost_ratio():
    """The E2b cells again, with floor cost to outside waiting cost ratios applied afterward."""
    return sweep_e2b_capacity_error("e4_cost_ratio", derive=("cost_ratio",))


def sweep_e5_outage():
    """Spare capacity 0, 10, 20%. Outage at Station 2 from round 2,000 for 8 and 20 rounds, and a control with none."""
    cells = []
    for spare in (0.0, 0.1, 0.2):
        plan_cap, caps = plant()
        load = 1 / (1 + spare)
        for length in (0, 8, 20):
            for label, mf in method_set(plan_cap, 0.0, names=("push_plan", "arrival", "conwip_7", "conwip_12")).items():
                c = order_cell("e5_outage", label, mf, plan_cap, caps, load, spare=spare, outage_length=length)
                if length:
                    c.cfg = c.cfg.with_(outages=((2, 2000, length),))
                    c.derive = ("recovery",)
                cells.append(c)
    return cells


def sweep_other_lines():
    """E2b's main row (load at plan 1.0) on a five station line and on three station lines with one station at 0.70."""
    cells = []
    lines = [("five_balanced", 5, None), ("three_bottleneck_1", 3, 1), ("three_bottleneck_2", 3, 2),
             ("three_bottleneck_3", 3, 3)]
    for line_name, n, bn in lines:
        for e in ERRORS_5:
            plan_cap, caps = plant(e, n, bn)
            for label, mf in method_set(plan_cap, e, stations=n).items():
                cells.append(order_cell("other_lines", label, mf, plan_cap, caps, 1.0, stations=n, error=e,
                                        line=line_name))
    return cells


def sweep_e6_kanban():
    """E6: cards per loop from 1 to 6 for 1 card and 2 card, with work always available and with orders at load 0.9."""
    cells = []
    plan_cap, caps = plant()
    for c in range(1, 7):
        for method in ("one_card", "two_card"):
            cells.append(cell("e6_kanban", f"{method}_always", {"cards": c, "workload": "always_available"},
                              capacity=caps, method=method, cards=c))
            cells.append(order_cell("e6_kanban", f"{method}_orders", dict(method=method, cards=c), plan_cap, caps, 0.9,
                                    cards=c, workload="load_0.9"))
    return cells


def sweep_replan():
    """Push that replans every 10 and 50 rounds, resetting to the last measured output, beside the E2b main row."""
    cells = []
    for e in (-0.2, -0.1, 0.0, 0.1, 0.2):
        plan_cap, caps = plant(e)
        refs = method_set(plan_cap, e, names=("push_plan", "conwip_7", "conwip_12"))
        for n in (10, 50):
            refs[f"push_replan_{n}"] = dict(method="push", release_rate=plan_cap, replan_every=n)
        for label, mf in refs.items():
            cells.append(order_cell("replan", label, mf, plan_cap, caps, 1.0, error=e))
    return cells


def sweep_pairing():
    """The E2b main row with shared and unshared plant values. Method A is push at plan, method B is CONWIP 12."""
    cells = []
    for e in ERRORS_5:
        plan_cap, caps = plant(e)
        a = method_set(plan_cap, e, names=("push_plan",))["push_plan"]
        b = method_set(plan_cap, e, names=("conwip_12",))["conwip_12"]
        common = dict(stations=3, capacity=caps, order_rate=plan_cap)
        cells.append(Cell("pairing", f"pairing|push_plan_vs_conwip_12|error={e}", Config(**common, **a),
                          {"error": e, "load_at_plan": 1.0, "method_label": "push_plan_vs_conwip_12"},
                          kind="pairing", cfg_b=Config(**common, **b)))
    return cells


def sweep_recorded_tests():
    """Cells for the proposed recorded tests in docs/gate_report.md. Changes when Sagar changes the tests.
    CONWIP caps 1 to 20 beside push at plan, push with a margin and release on arrival, at load at plan 1.0
    and 1.1 with capacity error 0, +5, +10 and +20%, for steady orders (decides) and random orders (sensitivity).
    Per replication values are kept, since the report's intervals for ratios come from resampling replications."""
    cells = []
    for pattern in ("steady", "random"):
        for load in (1.0, 1.1):
            for e in (0.0, 0.05, 0.10, 0.20):
                plan_cap, caps = plant(e)
                for w in range(1, 21):
                    cells.append(order_cell("recorded_tests", f"conwip_{w}", dict(method="conwip", cap=w), plan_cap,
                                            caps, load, error=e, pattern=pattern, orders=pattern))
                for label, mf in method_set(plan_cap, e, names=("push_plan", "push_margin", "arrival")).items():
                    cells.append(order_cell("recorded_tests", label, mf, plan_cap, caps, load, error=e, pattern=pattern,
                                            orders=pattern))
    for c in cells:
        c.extra["keep_reps"] = True
    return cells


SWEEPS = {
    "course_robustness": sweep_course_robustness,
    "e1_slack": sweep_e1_slack,
    "e2b_capacity_error": sweep_e2b_capacity_error,
    "lumpy_release": sweep_lumpy_release,
    "e3_tight_caps": sweep_e3_tight_caps,
    "e4_cost_ratio": sweep_e4_cost_ratio,
    "e5_outage": sweep_e5_outage,
    "other_lines": sweep_other_lines,
    "e6_kanban": sweep_e6_kanban,
    "replan": sweep_replan,
    "pairing": sweep_pairing,
    "recorded_tests": sweep_recorded_tests,
}


def build(sweep, mode="report"):
    """The cells of a sweep, each under both hand off values, adjusted for the mode."""
    out = []
    for c in SWEEPS[sweep]():
        for h in HAND_OFFS:
            d = dataclasses.replace(c, name=f"{c.name}|hand_off={h}", cfg=c.cfg.with_(hand_off=h),
                                    cfg_b=None if c.cfg_b is None else c.cfg_b.with_(hand_off=h),
                                    factors=dict(c.factors, hand_off=h))
            out.append(d)
    m = MODES[mode]
    if m["max_cells"]:
        step = max(1, len(out) // m["max_cells"])
        out = out[::step][:m["max_cells"]]
    if m["horizon"]:
        def shrink(cfg):
            if cfg is None:
                return None
            return cfg.with_(horizon=m["horizon"], warmup=m["warmup"],
                             outages=tuple((s, 150, ln) for s, _, ln in cfg.outages))
        out = [dataclasses.replace(c, cfg=shrink(c.cfg), cfg_b=shrink(c.cfg_b)) for c in out]
    return out


# ----------------------------------------------------------------------------------------------------------
# Derived columns
# ----------------------------------------------------------------------------------------------------------

def _derive_course_profit(cell, res):
    """Profit = 100 x throughput - 1 x WIP in course time units, where one course unit is 1 / 0.05 rounds.
    This is the inferred formula in the design's robustness section."""
    rm = res.rep_metrics
    return {"course_profit": gm._summ(100 * rm["throughput"] / 0.05 - rm["floor_wip"])}


def _derive_cost_ratio(cell, res):
    """Holding cost per round: ratio x floor WIP + outside backlog. Ratio 0 is the view without a floor cost."""
    rm = res.rep_metrics
    return {f"cost_ratio_{r}": gm._summ(r * rm["floor_wip"] + rm["backlog"]) for r in (0, 0.25, 0.5, 1, 2, 4)}


def _derive_recovery(cell, res):
    """Peak and recovery of open orders (not yet shipped) and floor WIP after an outage."""
    (stn, start, length), h = cell.cfg.outages[0], res.history
    c = {k: np.cumsum(h[k], axis=0, dtype=np.int64) for k in ("arr", "rel", "shp")}
    open_orders, floor = c["arr"] - c["shp"], c["rel"] - c["shp"]
    lo = max(0, start - 500)
    base = open_orders[lo:start].mean(axis=0)
    base_floor = floor[lo:start].mean(axis=0)
    ok = open_orders[start + length:] <= base + 1
    recovered = ok.any(axis=0)
    return {"peak_open_orders_above_base": gm._summ(open_orders[start:].max(axis=0) - base),
            "peak_floor_wip_above_base": gm._summ(floor[start:].max(axis=0) - base_floor),
            "rounds_to_recover_open_orders": gm._summ(np.where(recovered, ok.argmax(axis=0), np.nan)),
            "fraction_recovered": gm._summ(recovered.astype(float))}


DERIVE = {"course_profit": _derive_course_profit, "cost_ratio": _derive_cost_ratio, "recovery": _derive_recovery}


# ----------------------------------------------------------------------------------------------------------
# Running
# ----------------------------------------------------------------------------------------------------------

def run_cell(c, mode, seed, cache):
    reps = MODES[mode]["reps"]
    need_history = "recovery" in c.derive

    def get(cfg, s):
        key = (repr(cfg), s, reps, need_history)
        if key not in cache:
            cache[key] = simulate(cfg, seed=s, reps=reps, keep_history=need_history)
        return cache[key]

    base = {"sweep": c.sweep, "cell": c.name, "factors": c.factors, "kind": c.kind}
    if c.kind == "pairing":
        a, b, bu = get(c.cfg, seed), get(c.cfg_b, seed), get(c.cfg_b, seed + 7919)
        diffs = {}
        for m in ("throughput", "floor_wip", "floor_cycle_time", "customer_wait"):
            shared = gm._summ(a.rep_metrics[m] - b.rep_metrics[m])
            unshared = gm._summ(a.rep_metrics[m] - bu.rep_metrics[m])
            ratio = (unshared["se"] / shared["se"]) ** 2 if shared["se"] else float("nan")
            diffs[m] = {"shared": shared, "unshared": unshared, "variance_ratio_unshared_over_shared": ratio}
        return dict(base, settings_a=c.cfg.as_dict(), settings_b=c.cfg_b.as_dict(), seed=seed, replications=reps,
                    differences_a_minus_b=diffs)
    res = get(c.cfg, seed)
    rec = dict(base, **res.record())
    if c.extra.get("keep_reps"):
        keys = ("throughput", "floor_wip", "backlog", "floor_cycle_time", "customer_wait", "backlog_growth")
        rec["rep_values"] = {k: [round(float(v), 6) for v in res.rep_metrics[k]] for k in keys}
    rec["derived"] = {}
    for name in c.derive:
        rec["derived"].update(DERIVE[name](c, res))
    return rec


def _refuse(msg):
    print("Refused:", msg, file=sys.stderr)
    sys.exit(2)


def main(argv=None):
    ap = argparse.ArgumentParser(description="Gate sweeps. See the module docstring.")
    ap.add_argument("--list", action="store_true", help="list the sweeps and their cell counts")
    ap.add_argument("--sweep", action="append", choices=sorted(SWEEPS), help="a sweep to run, may repeat")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--mode", choices=sorted(MODES), default="smoke")
    ap.add_argument("--seed", type=int, default=BASE_SEED)
    ap.add_argument("--out", help="JSON path. Report mode defaults to probe/results/gate_model.json")
    a = ap.parse_args(argv)
    command = "python3 probe/gate_sweeps.py " + " ".join(argv if argv is not None else sys.argv[1:])

    if a.list:
        for name in SWEEPS:
            print(f"{name:20s} {len(build(name, 'report')):5d} cells (both hand off values)  {(SWEEPS[name].__doc__ or '').strip().splitlines()[0]}")
        return
    names = list(SWEEPS) if a.all else (a.sweep or [])
    if not names:
        _refuse("name a sweep with --sweep, or use --all or --list")
    out = a.out
    canonical = out is not None and os.path.abspath(out) == os.path.abspath(CANONICAL_OUT)
    if a.mode == "smoke":
        if out and os.path.abspath(out).startswith(os.path.abspath(RESULTS_DIR)):
            _refuse("smoke runs must not be written under probe/results")
    elif a.mode == "explore":
        if not out or canonical:
            _refuse("exploration needs an explicit --out that is not the canonical results file")
    else:
        try:
            pending = DRAFT_MARKER in open(REPORT_DOC, encoding="utf-8").read()
        except OSError:
            pending = True
        if pending:
            _refuse("docs/gate_report.md still awaits Sagar's approval of the recorded tests, so no reporting run")
        out = out or CANONICAL_OUT

    cache, records = {}, []
    for name in names:
        for c in build(name, a.mode):
            records.append(run_cell(c, a.mode, a.seed, cache))
            if a.mode == "smoke":
                r = records[-1]
                m = r.get("metrics", {})
                tp = m.get("throughput", {}).get("mean", float("nan"))
                print(f"ok {c.name}  throughput {tp:.3f}" if r["kind"] == "single" else f"ok {c.name}  (pairing)")
    if out:
        payload = {"command": command, "mode": a.mode, "smoke": a.mode == "smoke", "seed": a.seed,
                   "replications": MODES[a.mode]["reps"],
                   "generated_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
                   "cells": records}
        os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
        with open(out, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=1)
        print("wrote", out)


if __name__ == "__main__":
    main()
