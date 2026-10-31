"""Gate sweeps (item 6): the sweep table in docs/design/push_pull_simulator_design.md as named configurations.

Each sweep is a function that returns a list of cells. A cell is one Config from probe/gate_model.py plus the
factors that name it. Every cell runs under both hand off values. Plant values are shared across cells, since
every cell uses the same seed, so methods meet the same machine luck at each station and round.

Modes
  smoke    4 replications, 400 rounds, at most 2 cells per sweep. Proves the code runs and prints no numbers.
           Output is refused for any path under probe/results, so smoke numbers are never committed as results.
  explore  50 replications. Needs an explicit --out that is not the canonical results file. While
           docs/gate_report.md still says the recorded tests await Sagar's approval, explore refuses the
           recorded_tests sweep and any cell whose settings match a recorded test cell, so nobody can look at
           the answer before the tests are fixed.
  report   200 replications and 95% intervals (--reps 800 for the one declared rerun). Refused while the report
           still awaits approval. Writes probe/results/gate_model.json unless --out says otherwise, and adds the
           recorded test verdicts and W0 computed from the results by verdicts() below.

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
  * Error modes. "success" is the design's form: capacity error scales every station's success chance, so SCV moves
    with capacity (0.20, 0.16, 0.12, 0.04 at errors 0, +5, +10, +20%). "plan" keeps the plant fixed at 0.80, so SCV
    stays 0.20, and moves the planner's figure instead: plan capacity = 0.80 / (1 + error). Only ratios to true
    capacity matter to rates and caps, so "plan" separates capacity error from variability. The recorded tests use
    "plan". Every record lists the capacity and SCV of its plant.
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
import math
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
ERROR_MODES = ("success", "plan")
# The recorded tests (docs/gate_report.md). Fixed once Sagar approves the report.
RT = {"K": 4,                       # headroom cards above W0
      "OUTPUT_FRACTION": 0.90,      # RT1: CONWIP output over the ceiling output
      "BACKLOG_GROWTH_MAX": 0.005,  # RT1: jobs per round, where orders are below true capacity
      "WIP_RATIO_MAX": 0.70,        # RT2: CONWIP floor WIP over push floor WIP
      "BINDING_MIN": 0.50,          # RT2: share of rounds an order is held outside, else the cap does not bind
      "CUSTOMER_RATIO_MIN": 1.10,   # RT3: CONWIP customer wait over release on arrival
      "THROUGHPUT_RATIO_MIN": 1.03,  # RT4: CONWIP throughput over push at plan
      "ROBUSTNESS_RATIO_MIN": 3.0,  # RT5: extra floor WIP from a 20% high rate over a 20% high cap
      "BASELINE_GAP_MIN": 0.10}     # RT6: push at plan against release on arrival
RT_ORDERS_BELOW = (0.90, 0.95)      # orders over true capacity: stable cells, a bounded backlog is possible
RT_ORDERS_STANDING = 1.0            # orders equal true capacity: a standing backlog
RT_ERRORS = (0.05, 0.10, 0.20)      # planner's figure is below true capacity by this factor, at orders 1.0
RT_ERRORS_RT4 = (0.10, 0.20)
RT_ERRORS_HIGH = (-0.05, -0.10, -0.20)  # planner's figure above true capacity: analytic
COURSE_RATE, COURSE_ERROR = 0.776, 0.20  # the course's best rate over capacity, and its 20% either way
BOOT_RESAMPLES, BOOT_SEED = 2000, 20261110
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

def plant(error=0.0, stations=3, bottleneck=None, mode="success"):
    """Returns (plan capacity, true capacities).
    mode "success": the error scales every station's success chance, so capacity and SCV both move.
    mode "plan": the plant stays at 0.80 (SCV steady) and the plan figure is true capacity / (1 + error)."""
    if mode not in ERROR_MODES:
        raise ValueError(f"mode must be one of {ERROR_MODES}")
    caps = [PLAN] * stations
    if bottleneck is not None:
        caps[bottleneck - 1] = BOTTLENECK
    if mode == "plan":
        return min(caps) / (1 + error), tuple(caps)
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


def sweep_e2b_capacity_error(sweep="e2b_capacity_error", derive=(), loads=(0.9, 1.0, 1.1), errors=ERRORS_5,
                             mode="success"):
    """E2b: capacity error from -20% to +20%, load at plan 0.9, 1.0, 1.1, push at plan and with a margin, caps fixed and reset."""
    cells = []
    for load in loads:
        for e in errors:
            plan_cap, caps = plant(e, mode=mode)
            for label, mf in method_set(plan_cap, e).items():
                c = order_cell(sweep, label, mf, plan_cap, caps, load, error=e, error_mode=mode)
                c.derive = derive
                cells.append(c)
    return cells


def sweep_e2b_steady_scv():
    """E2b again with the plant fixed at 0.80 and the planner's figure moved, so SCV stays 0.20 at every error."""
    return sweep_e2b_capacity_error("e2b_steady_scv", mode="plan")


def sweep_scv_at_fixed_capacity():
    """Variability alone: capacity 0.40 per station reached with k = 1 (success chance 0.40, SCV 0.60) and with
    k = 2 (success chance 0.80, SCV 0.10). Orders at load 0.9 and 1.0 of 0.40. Push at plan and with a margin,
    release on arrival, and caps 7 and 12. Capacity 0.80 cannot be reached with k above 1, since the success
    chance would pass 1."""
    cells = []
    for k in (1, 2):
        for load in (0.9, 1.0):
            for label, mf in method_set(0.4, 0.0, names=("push_plan", "push_margin", "arrival", "conwip_7", "conwip_12")).items():
                cells.append(cell("scv_at_fixed_capacity", label, {"k": k, "load_at_plan": load},
                                  stations=3, capacity=0.4, k=k, order_rate=load * 0.4, **mf))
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
    """Push that replans every 10 and 50 rounds after the warm up, resetting to the last measured output, beside the E2b main row."""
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


# ----------------------------------------------------------------------------------------------------------
# W0 and the recorded tests' cells
# ----------------------------------------------------------------------------------------------------------

def raw_time(hand_off, capacities=(PLAN, PLAN, PLAN), ks=(1, 1, 1)):
    """Release to ship time of one job alone on the line. Each station adds k / p = 1 / capacity rounds. Under the
    literal hand off every station adds one more round (a job waits a round before it can start), so n more in all.
    Hand traces: capacity 1 gives 6 literal and 3 none. Random service gives 3 / p + 3 and 3 / p, measured in
    probe/test_gate_model.py."""
    base = sum(1 / c for c in capacities)
    return base + (len(capacities) if hand_off == "literal" else 0)


def w0(order_rate, hand_off, capacities=(PLAN, PLAN, PLAN)):
    """Tightest workable cap: order rate times raw release to ship time, rounded up to a whole card. Little's Law
    with no variability, so it is a floor and not a recommendation."""
    return int(math.ceil(round(order_rate * raw_time(hand_off, capacities), 9)))


def headroom_cap(order_rate, hand_off, k=None, capacities=(PLAN, PLAN, PLAN)):
    return w0(order_rate, hand_off, capacities) + (RT["K"] if k is None else k)


def w0_from_record(rec):
    """W0 from a result record's own settings, so the number in the report is computed from the data's settings."""
    st = rec["settings"]
    caps = st["capacity"] if isinstance(st["capacity"], (list, tuple)) else [st["capacity"]] * st["stations"]
    return w0(st["order_rate"], st["hand_off"], tuple(caps))


def high_orders(e):
    """Orders over true capacity when orders sit at a plan figure that is above true capacity (error e below zero)."""
    return 1 / (1 + e)


def rt_cell(label, u, pattern, mfields, e=None, rate_over_capacity=None):
    """One recorded test cell. The plant is always the base plant at true capacity 0.80, SCV 0.20. u is the order
    rate over true capacity. e is the planner's error: the plan figure is 0.80 / (1 + e)."""
    f = {"orders": pattern, "orders_over_capacity": u}
    if e is not None:
        f.update(error=e, plan_capacity=round(PLAN / (1 + e), 6), load_at_plan=round(u * (1 + e), 6))
    if rate_over_capacity is not None:
        f["rate_over_capacity"] = rate_over_capacity
    c = cell("recorded_tests", label, f, stations=3, capacity=PLAN, order_rate=u * PLAN, order_pattern=pattern, **mfields)
    c.extra["keep_reps"] = True
    return c


def sweep_recorded_tests():
    """Cells for the recorded tests in docs/gate_report.md. Changes only when Sagar changes the tests.
    Base plant, true capacity 0.80, SCV 0.20, in every cell. Orders over true capacity u. For steady orders (decides)
    and random orders (sensitivity):
      * CONWIP caps 1 to 20 and release on arrival at u = 0.90, 0.95 (stable) and 1.0 (standing backlog)
      * at u = 1.0, push at the plan figure and push at 0.9 times it, for errors +5, +10, +20% (decide) and 0 (boundary,
        the planner is right, push equals release on arrival)
      * orders at the planner's figure when that figure is above true capacity, errors -5, -10, -20%, so orders are
        1.053, 1.111 and 1.25 of true capacity (analytic: the floor and the backlog grow by subtraction). Push at plan
        equals release on arrival there. Cells: push at plan, release on arrival, and CONWIP with 7 and 10 cards
      * at u = 1.0, push at 0.621, 0.776 and 0.931 of true capacity, the course's best rate and 20% either way
    Per replication values are kept, since the report's intervals for ratios come from resampling replications."""
    cells = []
    for pattern in ("steady", "random"):
        for u in RT_ORDERS_BELOW + (RT_ORDERS_STANDING,):
            for w in range(1, 21):
                cells.append(rt_cell(f"conwip_{w}", u, pattern, dict(method="conwip", cap=w)))
            cells.append(rt_cell("arrival", u, pattern, dict(method="arrival")))
        u = RT_ORDERS_STANDING
        for e in RT_ERRORS + (0.0,):
            plan_cap = PLAN / (1 + e)
            cells.append(rt_cell("push_plan", u, pattern, dict(method="push", release_rate=plan_cap), e=e))
            if e > 0:
                cells.append(rt_cell("push_margin", u, pattern, dict(method="push", release_rate=0.9 * plan_cap), e=e))
        for e in RT_ERRORS_HIGH:
            uh = high_orders(e)
            cells.append(rt_cell("push_plan", uh, pattern, dict(method="push", release_rate=PLAN / (1 + e)), e=e))
            cells.append(rt_cell("arrival", uh, pattern, dict(method="arrival")))
            for w in (7, 10):
                cells.append(rt_cell(f"conwip_{w}", uh, pattern, dict(method="conwip", cap=w)))
        for x in (-COURSE_ERROR, 0.0, COURSE_ERROR):
            r = round(COURSE_RATE * (1 + x), 6)
            cells.append(rt_cell("push_rate", u, pattern, dict(method="push", release_rate=r * PLAN), rate_over_capacity=r))
    return cells


def release_schedule_gap(cfg, rounds=1500, reps=2, seed=1):
    """Mechanics only, no outcome: how does the push cell's release schedule differ from release on arrival at the
    same orders and the same luck? Returns (rounds with a different number of releases, how many jobs push has
    released fewer than arrival by the last round, summed over replications). Looks at release counts only."""
    short = cfg.with_(horizon=rounds, warmup=min(cfg.warmup, rounds - 1))
    arrival = short.with_(method="arrival", release_rate=None)
    a = simulate(arrival, seed=seed, reps=reps, keep_history=True).history["rel"].astype(np.int64)
    p = simulate(short, seed=seed, reps=reps, keep_history=True).history["rel"].astype(np.int64)
    return int((a != p).any(axis=1).sum()), int((a.sum(axis=0) - p.sum(axis=0)).sum())


SWEEPS = {
    "course_robustness": sweep_course_robustness,
    "e1_slack": sweep_e1_slack,
    "e2b_capacity_error": sweep_e2b_capacity_error,
    "e2b_steady_scv": sweep_e2b_steady_scv,
    "scv_at_fixed_capacity": sweep_scv_at_fixed_capacity,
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
                                    factors=dict(c.factors, hand_off=h, capacity=round(min(c.cfg.capacity), 6),
                                                 scv=round(min(c.cfg.scv()), 6)))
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
# Recorded test verdicts, computed from result records
# ----------------------------------------------------------------------------------------------------------
# One ratio method throughout. A ratio is the mean over replications of the numerator metric divided by the mean over
# replications of the denominator metric. Its interval comes from resampling replication numbers with replacement
# BOOT_RESAMPLES times, the same numbers for numerator and denominator since methods share machine luck, and taking
# the 2.5th and 97.5th percentiles. A plain mean has mean plus or minus 1.96 standard errors. A threshold is met only
# when the whole interval lies on the supporting side.

def mean_ci(x):
    x = np.asarray(x, dtype=float)
    se = x.std(ddof=1) / math.sqrt(len(x)) if len(x) > 1 else float("nan")
    return float(x.mean()), float(x.mean() - 1.96 * se), float(x.mean() + 1.96 * se)


def boot_ci(stat, *arrays, resamples=BOOT_RESAMPLES, seed=BOOT_SEED):
    """stat receives each array resampled to shape (resamples, replications) and returns one value per resample.
    Returns (estimate on the original data, 2.5th percentile, 97.5th percentile)."""
    arrays = [np.asarray(a, dtype=float) for a in arrays]
    n = len(arrays[0])
    est = float(stat(*[a.reshape(1, -1) for a in arrays])[0])
    idx = np.random.default_rng(seed).integers(0, n, size=(resamples, n))
    draws = stat(*[a[idx] for a in arrays])
    lo, hi = np.percentile(draws, [2.5, 97.5])
    return est, float(lo), float(hi)


def ratio_ci(num, den):
    return boot_ci(lambda a, b: a.mean(axis=1) / b.mean(axis=1), num, den)


def _index(records):
    idx = {}
    for r in records:
        if r.get("sweep") != "recorded_tests":
            continue
        f = r["factors"]
        key = (f["orders"], f["hand_off"], f["method_label"], f.get("orders_over_capacity"), f.get("error"),
               f.get("rate_over_capacity"))
        idx[key] = r
    return idx


def _reps(rec, name):
    return np.asarray(rec["rep_values"][name], dtype=float)


def _ci_cell(name, est, lo, hi, thr, side):
    """side 'ge': met when lo >= thr. side 'le': met when hi <= thr. straddles when the interval crosses thr."""
    met = (lo >= thr) if side == "ge" else (hi <= thr)
    return {"cell": name, "estimate": est, "lo": lo, "hi": hi, "threshold": thr, "side": side, "met": bool(met),
            "straddles": bool(lo < thr < hi)}


def verdicts(records, t=None):
    """W0 and the verdicts of RT1 to RT6, per order pattern and hand off, from records of the recorded_tests sweep.
    Steady orders decide. Random orders are reported as a sensitivity. Nothing here is a result until it is run on
    real records. probe/test_gate_model.py exercises it on made up records only."""
    t = dict(RT, **(t or {}))
    idx = _index(records)
    out = {"thresholds": t, "decides": "steady", "patterns": {}}
    patterns = sorted({k[0] for k in idx})
    for pat in patterns:
        po = out["patterns"][pat] = {}
        for h in HAND_OFFS:
            g = lambda label, u=None, e=None, rr=None: idx.get((pat, h, label, u, e, rr))  # noqa: E731
            res = {"w0": {}, "headroom_cap": {}, "RT1": [], "RT2": [], "RT3": [], "RT4": [], "RT5": [], "RT6": [],
                   "smallest_cap_reaching_output": {}, "analytic_A2": []}
            for u in RT_ORDERS_BELOW + (RT_ORDERS_STANDING,):
                lam = u * PLAN
                W0, cap = w0(lam, h), headroom_cap(lam, h, t["K"])
                res["w0"][u], res["headroom_cap"][u] = W0, cap
                ceiling = min(lam, PLAN)
                cur = [(w, g(f"conwip_{w}", u)) for w in range(1, 21)]
                reach = [w for w, r in cur if r is not None and r["metrics"]["throughput"]["mean"] >= t["OUTPUT_FRACTION"] * ceiling]
                res["smallest_cap_reaching_output"][u] = {"cap": min(reach) if reach else None,
                                                          "cards_above_w0": (min(reach) - W0) if reach else None}
                rec = g(f"conwip_{cap}", u)
                if rec is None:
                    continue
                # RT1: output over the ceiling, and a bounded backlog where one is possible (orders below capacity)
                m, lo, hi = mean_ci(_reps(rec, "throughput") / ceiling)
                c1 = _ci_cell(f"u={u}", m, lo, hi, t["OUTPUT_FRACTION"], "ge")
                gm_, glo, ghi = mean_ci(_reps(rec, "backlog_growth"))
                c1["backlog_growth"] = {"mean": gm_, "hi": ghi, "bound": t["BACKLOG_GROWTH_MAX"] if u < 1 else None}
                c1["growth_ok"] = bool(ghi <= t["BACKLOG_GROWTH_MAX"]) if u < 1 else True
                c1["met"] = bool(c1["met"] and c1["growth_ok"])
                res["RT1"].append(c1)
                if u < 1:
                    # RT3: customer wait, CONWIP over release on arrival, counted only where the backlog is bounded
                    arr = g("arrival", u)
                    if arr is not None:
                        est, lo, hi = ratio_ci(_reps(rec, "customer_wait"), _reps(arr, "customer_wait"))
                        c3 = _ci_cell(f"u={u}", est, lo, hi, t["CUSTOMER_RATIO_MIN"], "ge")
                        c3["counted"] = c1["growth_ok"]
                        res["RT3"].append(c3)
                    continue
                held = float(_reps(rec, "held_fraction").mean())
                binding = held >= t["BINDING_MIN"]
                for e in RT_ERRORS:
                    push = g("push_plan", u, e)
                    if push is None:
                        continue
                    est, lo, hi = ratio_ci(_reps(rec, "floor_wip"), _reps(push, "floor_wip"))
                    c2 = _ci_cell(f"e={e}", est, lo, hi, t["WIP_RATIO_MAX"], "le")
                    c2.update(counted=binding, held_fraction=held)
                    res["RT2"].append(c2)
                    if e in RT_ERRORS_RT4:
                        est, lo, hi = ratio_ci(_reps(rec, "throughput"), _reps(push, "throughput"))
                        res["RT4"].append(_ci_cell(f"e={e}", est, lo, hi, t["THROUGHPUT_RATIO_MIN"], "ge"))
                    arr = g("arrival", u)
                    if arr is not None:
                        est, lo, hi = ratio_ci(_reps(push, "floor_wip"), _reps(arr, "floor_wip"))
                        c6 = {"cell": f"e={e}", "estimate": est, "lo": lo, "hi": hi,
                              "met": bool((lo > 1 or hi < 1) and abs(est - 1) >= t["BASELINE_GAP_MIN"])}
                        res["RT6"].append(c6)
                # RT5: the course's framing, rate error against cap error, standing backlog
                ref = round(COURSE_RATE, 6)
                hi_rate = round(COURSE_RATE * (1 + COURSE_ERROR), 6)
                p_ref, p_hi = g("push_rate", u, None, ref), g("push_rate", u, None, hi_rate)
                c_ref, c_hi = g(f"conwip_{cap}", u), g(f"conwip_{round_cap(cap * (1 + COURSE_ERROR))}", u)
                if None not in (p_ref, p_hi, c_ref, c_hi) and c_hi is not c_ref:
                    dp = _reps(p_hi, "floor_wip") - _reps(p_ref, "floor_wip")
                    dc = _reps(c_hi, "floor_wip") - _reps(c_ref, "floor_wip")
                    est, lo, hi = boot_ci(lambda a, b: a.mean(axis=1) / b.mean(axis=1), dp, dc)
                    c5 = _ci_cell("rate +20% against cap +20%", est, lo, hi, t["ROBUSTNESS_RATIO_MIN"], "ge")
                    c5.update(extra_floor_wip_from_rate=float(dp.mean()), extra_floor_wip_from_cap=float(dc.mean()))
                    res["RT5"].append(c5)
            for e in RT_ERRORS_HIGH:  # A2 check (analytic, not evidence): orders above true capacity grow by subtraction
                uh = high_orders(e)
                push, arr = g("push_plan", uh, e), g("arrival", uh)
                if push is not None and arr is not None:
                    res["analytic_A2"].append({
                        "error": e, "orders_over_capacity": uh, "predicted_growth": uh * PLAN - PLAN,
                        "push_floor_growth": mean_ci(_reps(push, "floor_growth"))[0],
                        "arrival_floor_growth": mean_ci(_reps(arr, "floor_growth"))[0]})
            po[h] = res
    steady = out["patterns"].get("steady", {})
    def all_met(key):
        cells = [c for h in HAND_OFFS if h in steady for c in steady[h][key] if c.get("counted", True)]
        return bool(cells) and all(c["met"] for c in cells) and all(
            any(c.get("counted", True) for c in steady[h][key]) for h in HAND_OFFS if h in steady)
    out["summary"] = {k: all_met(k) for k in ("RT1", "RT2", "RT3", "RT4", "RT5", "RT6")} if steady else {}
    out["go"] = bool(out["summary"] and out["summary"]["RT1"] and out["summary"]["RT2"])
    return out


# ----------------------------------------------------------------------------------------------------------
# Running
# ----------------------------------------------------------------------------------------------------------

def run_cell(c, mode, seed, cache, reps=None):
    reps = reps or MODES[mode]["reps"]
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
        keys = ("throughput", "floor_wip", "backlog", "floor_cycle_time", "customer_wait", "backlog_growth",
                "floor_growth", "held_fraction")
        rec["rep_values"] = {k: [round(float(v), 6) for v in res.rep_metrics[k]] for k in keys}
    rec["derived"] = {}
    for name in c.derive:
        rec["derived"].update(DERIVE[name](c, res))
    return rec


def _refuse(msg):
    print("Refused:", msg, file=sys.stderr)
    sys.exit(2)


def draft_pending(path=None):
    """True while the report still says the recorded tests await approval (or cannot be read)."""
    try:
        return DRAFT_MARKER in open(path or REPORT_DOC, encoding="utf-8").read()
    except OSError:
        return True


def recorded_signatures():
    """Settings (as text, without the hand off) of every recorded test cell, so no other sweep can quietly
    run the same cells before approval."""
    return {repr(c.cfg.with_(hand_off="literal")) for c in SWEEPS["recorded_tests"]()}


def check_allowed(names, mode, pending=None, cells_by_sweep=None):
    """Returns a reason to refuse, or None. Before approval, explore and report refuse the recorded_tests sweep
    and any cell whose settings match a recorded test cell."""
    pending = draft_pending() if pending is None else pending
    if mode == "smoke" or not pending:
        return None
    if mode == "report":
        return "docs/gate_report.md still awaits Sagar's approval of the recorded tests, so no reporting run"
    if "recorded_tests" in names:
        return "the recorded_tests sweep cannot run in explore mode until Sagar approves the recorded tests"
    sig = recorded_signatures()
    for name in names:
        cells = cells_by_sweep[name] if cells_by_sweep else build(name, mode)
        for c in cells:
            if repr(c.cfg.with_(hand_off="literal")) in sig:
                return f"cell {c.name} has the settings of a recorded test cell, so it cannot run before approval"
    return None


def main(argv=None):
    ap = argparse.ArgumentParser(description="Gate sweeps. See the module docstring.")
    ap.add_argument("--list", action="store_true", help="list the sweeps and their cell counts")
    ap.add_argument("--sweep", action="append", choices=sorted(SWEEPS), help="a sweep to run, may repeat")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--mode", choices=sorted(MODES), default="smoke")
    ap.add_argument("--seed", type=int, default=BASE_SEED)
    ap.add_argument("--reps", type=int, choices=(200, 800), help="report mode only: 800 is the one declared rerun")
    ap.add_argument("--out", help="JSON path. Report mode defaults to probe/results/gate_model.json")
    a = ap.parse_args(argv)
    command = "python3 probe/gate_sweeps.py " + " ".join(argv if argv is not None else sys.argv[1:])

    if a.list:
        for name in SWEEPS:
            print(f"{name:22s} {len(build(name, 'report')):5d} cells (both hand off values)  {(SWEEPS[name].__doc__ or '').strip().splitlines()[0]}")
        return
    names = list(SWEEPS) if a.all else (a.sweep or [])
    if not names:
        _refuse("name a sweep with --sweep, or use --all or --list")
    if a.reps and a.mode != "report":
        _refuse("--reps is for report mode only")
    reason = check_allowed(names, a.mode)
    if reason:
        _refuse(reason)
    out = a.out
    canonical = out is not None and os.path.abspath(out) == os.path.abspath(CANONICAL_OUT)
    if a.mode == "smoke":
        if out and os.path.abspath(out).startswith(os.path.abspath(RESULTS_DIR)):
            _refuse("smoke runs must not be written under probe/results")
    elif a.mode == "explore":
        if not out or canonical:
            _refuse("exploration needs an explicit --out that is not the canonical results file")
    else:
        out = out or CANONICAL_OUT
    reps = a.reps or MODES[a.mode]["reps"]

    cache, records = {}, []
    for name in names:
        for c in build(name, a.mode):
            records.append(run_cell(c, a.mode, a.seed, cache, reps))
            if a.mode == "smoke":
                print(f"ok {c.name}")  # no numbers in smoke mode
    if out:
        payload = {"command": command, "mode": a.mode, "smoke": a.mode == "smoke", "seed": a.seed,
                   "replications": reps,
                   "generated_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
                   "cells": records}
        if a.mode == "report" and "recorded_tests" in names:
            payload["verdicts"] = verdicts(records)
        os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
        with open(out, "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=1)
        print("wrote", out)


if __name__ == "__main__":
    main()
