"""Gate sweeps (item 6): the sweep table in docs/design/push_pull_simulator_design.md as named configurations.

Each sweep is a function that returns a list of cells. A cell is one Config from probe/gate_model.py plus the
factors that name it. Every cell runs under both hand off values. Plant values are shared across cells, since
every cell uses the same seed, so methods meet the same machine luck at each station and round.

The recorded tests (docs/gate_report.md) take every number and cell from probe/recorded_tests.json and from nothing
else. Edit that file, never this one, to change a threshold, K, the horizon, the seed or a cell.

Modes
  smoke    4 replications, 400 rounds, at most 2 cells per sweep. Proves the code runs and prints no numbers.
           Output is refused for any path under probe/results, so smoke numbers are never committed as results.
           Until the report is approved, smoke also refuses --out for any recorded test cell.
  explore  50 replications. Needs an explicit --out that is not the canonical results file. Until the report is
           approved, explore refuses the recorded_tests sweep and any cell whose settings match a recorded test cell
           (the horizon, the warm up and the hand off are ignored in that match), so nobody can look at the answer
           before the tests are fixed. probe/gate_model.py --settings applies the same match.
  report   200 replications and 95% intervals. Refused unless the report holds a positive approval line in a
           committed file (see approval_problem). Refused for any seed but the recorded one. Writes
           probe/results/gate_model.json and never overwrites a file. The one declared rerun is
           --reps 800 --rerun RTn: it runs only the cells of that test, only if the earlier result shows that test
           straddling a threshold, and writes its own file next to the first.

Commands
  python3 probe/gate_sweeps.py --list
  python3 probe/gate_sweeps.py --sweep e3_tight_caps --mode smoke
  python3 probe/gate_sweeps.py --numbers [--write]   print the table of recorded numbers, or refresh every generated
                                                     number and table in the report from the file
  python3 probe/gate_sweeps.py --approval-line       print the line Sagar pastes into the report to approve
  python3 probe/gate_sweeps.py --all --mode report    (only after approval)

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
  * The recorded tests size every cap from the planner's figure, the same wrong figure that sets the push rate.
  * "The bottleneck at each station" is read as three variants of the three station line, with Station 1, 2 or 3 at 0.70,
    plus the balanced five station line.
  * Fixed rate release is even paced unless a cell says random. The course robustness sweep runs both, since the
    course's open line equation assumes random arrivals.
"""
from __future__ import annotations

import argparse
import dataclasses
import datetime
import hashlib
import json
import math
import os
import re
import subprocess
import sys
from dataclasses import dataclass, field

import numpy as np

import gate_model as gm
from gate_model import Config, round_cap, simulate

HERE = os.path.dirname(os.path.abspath(__file__))
RESULTS_DIR = os.path.join(HERE, "results")
CANONICAL_OUT = os.path.join(RESULTS_DIR, "gate_model.json")
REPORT_DOC = os.path.join(HERE, "..", "docs", "gate_report.md")
RECORDED_PATH = os.path.join(HERE, "recorded_tests.json")
DRAFT_MARKER = "DRAFT, awaiting Sagar's approval"
APPROVED_LINE = re.compile(r"^\*\*Status: APPROVED by Sagar on (\d{4}-\d{2}-\d{2}), "
                           r"gate files sha256 ([0-9a-f]{16})\*\*[ \t]*$", re.M)
STATUS_LINE = re.compile(r"^\*\*Status: .*\*\*[ \t]*$", re.M)
RESULTS_MARKER = "<!-- results:start -->"       # the report's text from here on is not covered by the approval hash
CODE_FILES = ("gate_model.py", "gate_sweeps.py", "test_gate_model.py", "round_contract.py", "slide_rules.py")
NUMBERS_START, NUMBERS_END = "<!-- numbers:start -->", "<!-- numbers:end -->"
DERIVED_START, DERIVED_END = "<!-- derived:start -->", "<!-- derived:end -->"
CELLS_START, CELLS_END = "<!-- cells:start -->", "<!-- cells:end -->"
PROSE_FOR = re.compile(r"<!-- prose written for numbers sha256 ([0-9a-f]{16}) -->")
PROSE_NUMBER = re.compile(r"<!--n:(\w+)-->.*?<!--/n-->")

PLAN = 0.80
BOTTLENECK = 0.70
HAND_OFFS = ("literal", "none")
FIXED_CAPS = (7, 12)
ERRORS_5 = [round(-0.20 + 0.05 * i, 2) for i in range(9)]   # -20% to +20% in 5% steps
ERROR_MODES = ("success", "plan")


def _inconsistent(rec):
    """Values the tests cannot mean anything with, so the file is refused when it loads and not after a long run."""
    t, c, out = rec["thresholds"], rec["cells"], []
    checks = (
        (isinstance(t["K"], int) and t["K"] >= 0, "K must be a whole number, 0 or more"),
        (0 < t["OUTPUT_FRACTION"] <= 1, "OUTPUT_FRACTION must be above 0 and at most 1"),
        (t["BACKLOG_GROWTH_MAX"] > 0, "BACKLOG_GROWTH_MAX must be above 0"),
        (0 < t["WIP_RATIO_MAX"] < 1, "WIP_RATIO_MAX must be between 0 and 1"),
        (0 < t["OUTPUT_MATCH_MIN"] <= 1, "OUTPUT_MATCH_MIN must be above 0 and at most 1"),
        (0 < t["BINDING_MIN"] <= 1, "BINDING_MIN must be above 0 and at most 1"),
        (t["CUSTOMER_RATIO_MIN"] >= 1, "CUSTOMER_RATIO_MIN must be at least 1"),
        (0 < t["CAPTURE_MIN"] < 1, "CAPTURE_MIN must be between 0 and 1"),
        (t["BASELINE_GAP_MIN"] > 0, "BASELINE_GAP_MIN must be above 0"),
        (rec["replications"] >= 2, "replications must be at least 2, or no interval exists"),
        (rec["rerun_replications"] > rec["replications"], "rerun_replications must be above replications"),
        (0 <= rec["warmup"] < rec["horizon"], "warmup must be below horizon"),
        (c["orders_standing"] == 1, "orders_standing must be 1, orders equal to true capacity"),
        (c["orders_stable"] and all(0 < u < 1 for u in c["orders_stable"]), "orders_stable must be strictly between 0 and 1"),
        (c["errors_low_plan"] and all(e > 0 for e in c["errors_low_plan"]), "errors_low_plan must be above 0"),
        (all(e < 0 for e in c["errors_high_plan"]), "errors_high_plan must be below 0"),
        (c["error_boundary"] == 0, "error_boundary must be 0"),
        (c["errors_capture"] and set(c["errors_capture"]) <= set(c["errors_low_plan"]),
         "errors_capture must be among errors_low_plan, or RT4 has no cap to read"),
        (c["course_error"] > 0, "course_error must be above 0"),
    )
    return [msg for ok, msg in checks if not ok]


def load_recorded(path=RECORDED_PATH):
    """The recorded tests' numbers and cells, from probe/recorded_tests.json. Raises ValueError if a key is missing."""
    with open(path, encoding="utf-8") as fh:
        rec = json.load(fh)
    need = {"seed", "replications", "rerun_replications", "horizon", "warmup", "bootstrap_resamples", "bootstrap_seed",
            "thresholds", "cells"}
    thr = {"K", "OUTPUT_FRACTION", "BACKLOG_GROWTH_MAX", "WIP_RATIO_MAX", "OUTPUT_MATCH_MIN", "BINDING_MIN",
           "CUSTOMER_RATIO_MIN", "CAPTURE_MIN", "BASELINE_GAP_MIN"}
    cells = {"patterns", "decides", "orders_stable", "orders_standing", "errors_low_plan", "errors_capture",
             "error_boundary", "errors_high_plan", "cap_curve_max", "analytic_caps", "course_rate", "course_error"}
    for name, want, have in (("file", need, rec), ("thresholds", thr, rec.get("thresholds", {})),
                             ("cells", cells, rec.get("cells", {}))):
        if set(want) - set(have):
            raise ValueError(f"recorded_tests.json {name} is missing {sorted(set(want) - set(have))}")
    if rec["cells"]["decides"] not in rec["cells"]["patterns"]:
        raise ValueError("recorded_tests.json: decides must be one of the patterns")
    bad = _inconsistent(rec)
    if bad:
        raise ValueError("recorded_tests.json: " + "; ".join(bad))
    return rec


RT_TESTS = ("RT1", "RT2", "RT3", "RT4", "RT5", "RT6")
RT_DECIDED = ("RT1", "RT2", "RT3", "RT4", "RT6")          # RT5 is reported only


def configure(rec):
    """Set every recorded number and cell in this module from one parsed file. Run once below on the real file. The
    hand derived checks in probe/test_gate_model.py run it on their own fixed numbers, so an owner's choice in the real
    file cannot break them."""
    global REC, BASE_SEED, RT, RT_PATTERNS, RT_DECIDES, RT_ORDERS_BELOW, RT_ORDERS_STANDING, RT_ERRORS
    global RT_ERRORS_CAPTURE, RT_ERROR_BOUNDARY, RT_ERRORS_HIGH, RT_CAP_CURVE_MAX, RT_ANALYTIC_CAPS
    global COURSE_RATE, COURSE_ERROR, BOOT_RESAMPLES, BOOT_SEED, MODES
    REC = rec
    BASE_SEED = REC["seed"]
    RT = REC["thresholds"]                              # thresholds and K (docs/gate_report.md, "Numbers in force")
    RT_PATTERNS = tuple(REC["cells"]["patterns"])
    RT_DECIDES = REC["cells"]["decides"]
    RT_ORDERS_BELOW = tuple(REC["cells"]["orders_stable"])   # orders over true capacity: a bounded backlog is possible
    RT_ORDERS_STANDING = REC["cells"]["orders_standing"]     # orders equal true capacity: a standing backlog
    RT_ERRORS = tuple(REC["cells"]["errors_low_plan"])       # planner's figure is below true capacity by this factor
    RT_ERRORS_CAPTURE = tuple(REC["cells"]["errors_capture"])
    RT_ERROR_BOUNDARY = REC["cells"]["error_boundary"]
    RT_ERRORS_HIGH = tuple(REC["cells"]["errors_high_plan"])  # planner's figure above true capacity: analytic
    RT_CAP_CURVE_MAX = REC["cells"]["cap_curve_max"]
    RT_ANALYTIC_CAPS = tuple(REC["cells"]["analytic_caps"])
    COURSE_RATE, COURSE_ERROR = REC["cells"]["course_rate"], REC["cells"]["course_error"]
    BOOT_RESAMPLES, BOOT_SEED = REC["bootstrap_resamples"], REC["bootstrap_seed"]
    MODES = {
        "report": {"reps": REC["replications"], "horizon": None, "warmup": None, "max_cells": None},
        "explore": {"reps": 50, "horizon": None, "warmup": None, "max_cells": None},
        "smoke": {"reps": 4, "horizon": 400, "warmup": 100, "max_cells": 2},
    }


configure(load_recorded())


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
    with no variability, so it is a floor and not a recommendation. capacities is what the person sizing the cap
    believes each station can do: true capacity when the planner is right, the planner's figure when it is not."""
    return int(math.ceil(round(order_rate * raw_time(hand_off, capacities), 9)))


def headroom_cap(order_rate, hand_off, k=None, capacities=(PLAN, PLAN, PLAN)):
    return w0(order_rate, hand_off, capacities) + (RT["K"] if k is None else k)


def w0_from_record(rec):
    """W0 from a result record's own settings (true capacity), so the number in the report is computed from the
    data's settings."""
    st = rec["settings"]
    caps = st["capacity"] if isinstance(st["capacity"], (list, tuple)) else [st["capacity"]] * st["stations"]
    return w0(st["order_rate"], st["hand_off"], tuple(caps))


def high_orders(e):
    """Orders over true capacity when orders sit at a plan figure that is above true capacity (error e below zero)."""
    return 1 / (1 + e)


def plan_figure(e):
    """The planner's figure for each station's capacity when the planner's error is e (true capacity is PLAN)."""
    return PLAN / (1 + e)


def cell_caps(hand_off, k=None):
    """The headroom cap of each cell that uses one, as {(u, e): cap}. Both methods get the same information.
    Stable cells (u below 1): the planner is right, so the cap is sized from true capacity and e is None.
    Standing backlog cells (u = 1) with a planner's error e: the cap is sized from the planner's figure, the very
    figure that sets the push rate there."""
    out = {}
    for u in RT_ORDERS_BELOW:
        out[(u, None)] = headroom_cap(u * PLAN, hand_off, k)
    for e in RT_ERRORS:
        out[(RT_ORDERS_STANDING, e)] = headroom_cap(RT_ORDERS_STANDING * PLAN, hand_off, k, (plan_figure(e),) * 3)
    return out


def course_caps(hand_off, k=None):
    """The cap the course framing starts from, and the cap 20% above it (rounded to a whole card). The start is the
    headroom cap sized from the planner's figure at the course's error. Returns (cap, cap above, step as a fraction)."""
    base = headroom_cap(RT_ORDERS_STANDING * PLAN, hand_off, k, (plan_figure(COURSE_ERROR),) * 3)
    hi = round_cap(base * (1 + COURSE_ERROR))
    return base, hi, hi / base - 1


def cap_curve_max():
    """Largest cap in the CONWIP curves: the file's value, raised if a headroom cap would not fit under it."""
    most = max([RT_CAP_CURVE_MAX] + [c for h in HAND_OFFS for c in cell_caps(h).values()]
               + [course_caps(h)[1] for h in HAND_OFFS])
    return int(most)


def rt_cell(label, u, pattern, mfields, e=None, rate_over_capacity=None):
    """One recorded test cell. The plant is always the base plant at true capacity 0.80, SCV 0.20. u is the order
    rate over true capacity. e is the planner's error: the plan figure is 0.80 / (1 + e)."""
    f = {"orders": pattern, "orders_over_capacity": round(u, 6)}
    if e is not None:
        f.update(error=e, plan_capacity=round(plan_figure(e), 6), load_at_plan=round(u * (1 + e), 6))
    if rate_over_capacity is not None:
        f["rate_over_capacity"] = rate_over_capacity
    c = cell("recorded_tests", label, f, stations=3, capacity=PLAN, order_rate=u * PLAN, order_pattern=pattern,
             horizon=REC["horizon"], warmup=REC["warmup"], **mfields)
    c.extra["keep_reps"] = True
    return c


def sweep_recorded_tests():
    """Cells for the recorded tests in docs/gate_report.md, built from probe/recorded_tests.json. Changes only when
    Sagar changes that file. Base plant, true capacity 0.80, SCV 0.20, in every cell. Orders over true capacity u.
    For steady orders (decides) and random orders (sensitivity):
      * CONWIP caps 1 to the largest needed and release on arrival at the stable u and at u = 1 (standing backlog)
      * at u = 1, push at the plan figure and push at 0.9 times it, for the errors (decide) and the boundary error 0
        (the planner is right, push equals release on arrival)
      * orders at the planner's figure when that figure is above true capacity, so orders are above true capacity
        (analytic: the floor and the backlog grow by subtraction). Push at plan equals release on arrival there.
        Cells: push at plan, release on arrival, and CONWIP with the analytic caps
      * at u = 1, push at the course's rate and 20% either way (RT5, reported)
    Per replication values are kept, since the report's intervals for ratios come from resampling replications."""
    cells = []
    caps = range(1, cap_curve_max() + 1)
    for pattern in RT_PATTERNS:
        for u in RT_ORDERS_BELOW + (RT_ORDERS_STANDING,):
            for w in caps:
                cells.append(rt_cell(f"conwip_{w}", u, pattern, dict(method="conwip", cap=w)))
            cells.append(rt_cell("arrival", u, pattern, dict(method="arrival")))
        u = RT_ORDERS_STANDING
        for e in RT_ERRORS + (RT_ERROR_BOUNDARY,):
            rate = plan_figure(e)
            cells.append(rt_cell("push_plan", u, pattern, dict(method="push", release_rate=rate), e=e))
            if e > 0:
                cells.append(rt_cell("push_margin", u, pattern, dict(method="push", release_rate=0.9 * rate), e=e))
        for e in RT_ERRORS_HIGH:
            uh = high_orders(e)
            cells.append(rt_cell("push_plan", uh, pattern, dict(method="push", release_rate=plan_figure(e)), e=e))
            cells.append(rt_cell("arrival", uh, pattern, dict(method="arrival")))
            for w in RT_ANALYTIC_CAPS:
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


def boot_ci(stat, *arrays):
    """stat receives each array resampled to shape (BOOT_RESAMPLES, replications) and returns one value per resample.
    Returns (estimate on the original data, 2.5th percentile, 97.5th percentile)."""
    arrays = [np.asarray(a, dtype=float) for a in arrays]
    n = len(arrays[0])
    est = float(stat(*[a.reshape(1, -1) for a in arrays])[0])
    idx = np.random.default_rng(BOOT_SEED).integers(0, n, size=(BOOT_RESAMPLES, n))
    draws = stat(*[a[idx] for a in arrays])
    lo, hi = np.percentile(draws, [2.5, 97.5])
    return est, float(lo), float(hi)


def ratio_ci(num, den):
    return boot_ci(lambda a, b: a.mean(axis=1) / b.mean(axis=1), num, den)


def _r6(x):
    return None if x is None else round(float(x), 6)


def _key(pattern, hand_off, label, u=None, e=None, rr=None):
    """The identity of one recorded test cell in a result file."""
    return (pattern, hand_off, label, _r6(u), e, _r6(rr))


def _index(records):
    idx = {}
    for r in records:
        if r.get("sweep") != "recorded_tests":
            continue
        f = r["factors"]
        idx[_key(f["orders"], f["hand_off"], f["method_label"], f.get("orders_over_capacity"), f.get("error"),
                 f.get("rate_over_capacity"))] = r
    return idx


def _reps(rec, name):
    return np.asarray(rec["rep_values"][name], dtype=float)


def sweep_keys(pattern, hand_off):
    """Every cell of the recorded_tests sweep for one order pattern and hand off value. The full required list."""
    out = set()
    for c in sweep_recorded_tests():
        f = c.factors
        if f["orders"] == pattern:
            out.add(_key(pattern, hand_off, f["method_label"], f.get("orders_over_capacity"), f.get("error"),
                         f.get("rate_over_capacity")))
    return out


def needed_keys(test, pattern, hand_off, k=None):
    """The cells one test reads. A rerun of a test runs exactly these, and a verdict needs all of them."""
    caps = cell_caps(hand_off, k)
    K = lambda label, u=None, e=None, rr=None: _key(pattern, hand_off, label, u, e, rr)  # noqa: E731
    keys = set()
    if test == "RT1":
        for u, _ in caps:
            keys |= {K(f"conwip_{w}", u) for w in range(1, cap_curve_max() + 1)}
    elif test == "RT2":
        for e in RT_ERRORS:
            keys |= {K(f"conwip_{caps[(RT_ORDERS_STANDING, e)]}", RT_ORDERS_STANDING), K("push_plan", RT_ORDERS_STANDING, e)}
    elif test == "RT3":
        for u in RT_ORDERS_BELOW:
            keys |= {K(f"conwip_{caps[(u, None)]}", u), K("arrival", u)}
    elif test == "RT4":
        for e in RT_ERRORS_CAPTURE:
            keys |= {K(f"conwip_{caps[(RT_ORDERS_STANDING, e)]}", RT_ORDERS_STANDING), K("push_plan", RT_ORDERS_STANDING, e)}
    elif test == "RT5":
        base, hi, _ = course_caps(hand_off, k)
        keys |= {K(f"conwip_{base}", RT_ORDERS_STANDING), K(f"conwip_{hi}", RT_ORDERS_STANDING),
                 K("push_rate", RT_ORDERS_STANDING, None, COURSE_RATE),
                 K("push_rate", RT_ORDERS_STANDING, None, COURSE_RATE * (1 + COURSE_ERROR))}
    elif test == "RT6":
        for e in RT_ERRORS:
            keys |= {K("push_plan", RT_ORDERS_STANDING, e), K("arrival", RT_ORDERS_STANDING)}
    else:
        raise ValueError(f"unknown test {test}")
    return keys


def _ci_cell(name, est, lo, hi, thr, side):
    """side 'ge': met when lo >= thr. side 'le': met when hi <= thr. straddles when the interval crosses thr."""
    met = (lo >= thr) if side == "ge" else (hi <= thr)
    return {"cell": name, "estimate": est, "lo": lo, "hi": hi, "threshold": thr, "side": side, "met": bool(met),
            "straddles": bool(lo < thr < hi)}


def _missing(name, labels):
    """A required cell that is not in the records. It counts, and it fails the test."""
    return {"cell": name, "missing": sorted(labels), "met": False, "counted": True, "straddles": False}


def _cname(u, e=None):
    return f"u={u}" + ("" if e is None else f" e={e}")


def _cap_check(rec, ceiling, bounded, t):
    """Does a CONWIP cap hold the output, and where a bound is possible (orders below true capacity), the backlog?
    Output: the lower end of the interval of throughput over the ceiling output is at least OUTPUT_FRACTION.
    Backlog: the upper end of the interval of the growth per round is at most BACKLOG_GROWTH_MAX. At orders equal
    to true capacity no cap can hold the backlog (growth is orders minus output), so only output is checked there."""
    m, lo, hi = mean_ci(_reps(rec, "throughput") / ceiling)
    gmean, glo, ghi = mean_ci(_reps(rec, "backlog_growth"))
    bound = t["BACKLOG_GROWTH_MAX"]
    out_met = bool(lo >= t["OUTPUT_FRACTION"])
    growth_ok = bool(ghi <= bound) if bounded else True
    growth_straddles = bool(bounded and glo < bound < ghi)
    implied = 1 - bound / ceiling   # the output fraction the growth bound alone asks for
    # a cap that never holds an order back is release on arrival and has no outside backlog, so it passes the growth
    # bound by doing nothing. The held fraction shows the reader whether the cap did anything in this cell.
    return {"estimate": m, "lo": lo, "hi": hi, "threshold": t["OUTPUT_FRACTION"], "side": "ge",
            "held_fraction": float(_reps(rec, "held_fraction").mean()),
            "output_met": out_met, "growth_ok": growth_ok, "met": bool(out_met and growth_ok),
            "straddles": bool((lo < t["OUTPUT_FRACTION"] < hi) or growth_straddles),
            "backlog_growth": {"mean": gmean, "lo": glo, "hi": ghi, "bound": bound if bounded else None},
            "output_fraction_asked_by_growth_bound": implied if bounded else None,
            "decided_by": ("growth bound" if bounded and implied > t["OUTPUT_FRACTION"] else "output fraction")}


def _integrity(records):
    """Problems with the records as a set: other seed, horizon or warm up than the recorded ones, mixed or unknown
    replication counts, or per replication values that do not match the replication count."""
    rr = [r for r in records if r.get("sweep") == "recorded_tests"]
    problems = []
    reps = {r.get("replications") for r in rr}
    if rr and (len(reps) != 1 or not reps <= {REC["replications"], REC["rerun_replications"]}):
        problems.append(f"replication counts {sorted(map(str, reps))} are not one of the recorded counts")
    for r in rr:
        st = r.get("settings", {})
        if r.get("seed") != REC["seed"]:
            problems.append(f"{r.get('cell')}: seed {r.get('seed')} is not the recorded seed")
        if st.get("horizon") != REC["horizon"] or st.get("warmup") != REC["warmup"]:
            problems.append(f"{r.get('cell')}: horizon or warm up differs from the recorded ones")
        if len(r.get("rep_values", {}).get("throughput", [])) != r.get("replications"):
            problems.append(f"{r.get('cell')}: per replication values do not match the replication count")
    return problems[:10] + ([f"... and {len(problems) - 10} more"] if len(problems) > 10 else [])


def verdicts(records, t=None, only=None):
    """W0, the headroom caps and the verdicts of RT1 to RT6, per order pattern and hand off, from records of the
    recorded_tests sweep. Steady orders decide. Random orders are reported as a sensitivity. A required cell that is
    missing fails its test and go. `only` names one test (a declared rerun): just that test is computed, from just its
    cells, and go is not computed. Nothing here is a result until it is run on real records.
    probe/test_gate_model.py exercises it on made up records only."""
    t = dict(RT, **(t or {}))
    if only is not None and only not in RT_TESTS:
        raise ValueError(f"unknown test {only}")
    want = (only,) if only else RT_TESTS
    idx = _index(records)
    out = {"thresholds": t, "decides": RT_DECIDES, "only": only, "integrity": _integrity(records), "patterns": {}}
    for pat in RT_PATTERNS:
        if pat != RT_DECIDES and not any(k[0] == pat for k in idx):
            continue
        po = out["patterns"][pat] = {}
        for h in HAND_OFFS:
            po[h] = _verdict_one(idx, pat, h, t, want)
    decides = out["patterns"][RT_DECIDES]
    out["complete"] = bool(not out["integrity"] and not any(decides[h]["missing"] for h in HAND_OFFS))

    def decided(key):
        for h in HAND_OFFS:
            counted = [c for c in decides[h][key] if c.get("counted", True)]
            if not counted or not all(c["met"] for c in counted):
                return False
        return True

    def straddling(key):
        return any(c.get("straddles") and c.get("counted", True) for h in HAND_OFFS for c in decides[h][key])

    keys = [k for k in RT_DECIDED if k in want]
    out["summary"] = {k: bool(out["complete"] and decided(k)) for k in keys}
    out["straddles"] = {k: bool(straddling(k)) for k in keys}
    out["go"] = None if only else bool(out["summary"]["RT1"] and out["summary"]["RT2"] and out["complete"])
    return out


def _verdict_one(idx, pat, h, t, want):
    """Everything computed for one order pattern and one hand off value."""
    g = lambda label, u=None, e=None, rr=None: idx.get(_key(pat, h, label, u, e, rr))  # noqa: E731
    caps = cell_caps(h, t["K"])
    required = set()
    for k in want:
        required |= needed_keys(k, pat, h, t["K"])
    if want == RT_TESTS:
        required |= sweep_keys(pat, h)
    res = {"missing": sorted(f"{k[2]} u={k[3]} e={k[4]} rate={k[5]}" for k in required if k not in idx),
           "cells": {}, "RT1": [], "RT2": [], "RT3": [], "RT4": [], "RT5": [], "RT6": [],
           "smallest_cap_meeting_rt1": {}, "analytic_A2": []}
    for (u, e), cap in caps.items():
        planner = (plan_figure(e),) * 3 if e is not None else (PLAN,) * 3
        res["cells"][_cname(u, e)] = {"w0_from_planner_figure": w0(u * PLAN, h, planner), "cap": cap,
                                      "w0_true": w0(u * PLAN, h)}
    chk = {}
    for (u, e), cap in caps.items():
        if "RT1" in want or ("RT3" in want and u < 1):
            rec = g(f"conwip_{cap}", u)
            chk[(u, e)] = None if rec is None else _cap_check(rec, min(u * PLAN, PLAN), u < 1, t)
    if "RT1" in want:
        for (u, e), cap in caps.items():
            c = chk[(u, e)]
            res["RT1"].append(_missing(_cname(u, e), [f"conwip_{cap}"]) if c is None else dict(c, cell=_cname(u, e), cap=cap))
        for u in dict.fromkeys(u for u, _ in caps):
            ceiling = min(u * PLAN, PLAN)
            reach = [w for w in range(1, cap_curve_max() + 1)
                     if g(f"conwip_{w}", u) is not None and _cap_check(g(f"conwip_{w}", u), ceiling, u < 1, t)["met"]]
            small = min(reach) if reach else None
            res["smallest_cap_meeting_rt1"][f"u={u}"] = {
                "cap": small, "uses_growth_bound": u < 1,
                "cards_above_w0_true": None if small is None else small - w0(u * PLAN, h),
                "cards_above_w0_from_planner_figure": {
                    str(e): None if small is None else small - res["cells"][_cname(u, e)]["w0_from_planner_figure"]
                    for (uu, e) in caps if uu == u}}
    if "RT2" in want:
        u = RT_ORDERS_STANDING
        for e in RT_ERRORS:
            cap = caps[(u, e)]
            rec, push = g(f"conwip_{cap}", u), g("push_plan", u, e)
            if rec is None or push is None:
                res["RT2"].append(_missing(f"e={e}", [x for x, r in ((f"conwip_{cap}", rec), ("push_plan", push)) if r is None]))
                continue
            est, lo, hi = ratio_ci(_reps(rec, "floor_wip"), _reps(push, "floor_wip"))
            c2 = _ci_cell(f"e={e}", est, lo, hi, t["WIP_RATIO_MAX"], "le")
            te, tlo, thi = ratio_ci(_reps(rec, "throughput"), _reps(push, "throughput"))
            out_cell = _ci_cell("output match", te, tlo, thi, t["OUTPUT_MATCH_MIN"], "ge")
            held = float(_reps(rec, "held_fraction").mean())
            need_wip = cap / t["WIP_RATIO_MAX"]
            cw, clo, chi = ratio_ci(_reps(rec, "customer_wait"), _reps(push, "customer_wait"))
            c2.update(cap=cap, counted=bool(held >= t["BINDING_MIN"]), held_fraction=held,
                      wip_met=c2["met"], output_match=out_cell, met=bool(c2["met"] and out_cell["met"]),
                      straddles=bool(c2["straddles"] or out_cell["straddles"]),
                      conwip_floor_wip=float(_reps(rec, "floor_wip").mean()), push_floor_wip=float(_reps(push, "floor_wip").mean()),
                      push_floor_wip_needed=need_wip, push_floor_time_needed=need_wip * (1 + e) / PLAN,
                      push_floor_time=float(_reps(push, "floor_cycle_time").mean()),
                      reported_customer_wait_ratio_against_push={"estimate": cw, "lo": clo, "hi": chi,
                                                                 "note": "reported only, depends on the horizon where a backlog grows"})
            res["RT2"].append(c2)
    if "RT3" in want:
        for u in RT_ORDERS_BELOW:
            cap = caps[(u, None)]
            rec, arr, c1 = g(f"conwip_{cap}", u), g("arrival", u), chk.get((u, None))
            if rec is None or arr is None:
                res["RT3"].append(_missing(f"u={u}", [x for x, r in ((f"conwip_{cap}", rec), ("arrival", arr)) if r is None]))
                continue
            est, lo, hi = ratio_ci(_reps(rec, "customer_wait"), _reps(arr, "customer_wait"))
            c3 = _ci_cell(f"u={u}", est, lo, hi, t["CUSTOMER_RATIO_MIN"], "ge")
            c3["counted"] = c1["growth_ok"]   # where the backlog grows, wait depends on the horizon, so no count
            res["RT3"].append(c3)
    if "RT4" in want:
        u, ceiling = RT_ORDERS_STANDING, min(RT_ORDERS_STANDING * PLAN, PLAN)
        for e in RT_ERRORS_CAPTURE:
            cap = caps[(u, e)]
            rec, push = g(f"conwip_{cap}", u), g("push_plan", u, e)
            if rec is None or push is None:
                res["RT4"].append(_missing(f"e={e}", [x for x, r in ((f"conwip_{cap}", rec), ("push_plan", push)) if r is None]))
                continue
            est, lo, hi = boot_ci(lambda a, b: (a.mean(axis=1) - b.mean(axis=1)) / (ceiling - b.mean(axis=1)),
                                  _reps(rec, "throughput"), _reps(push, "throughput"))
            c4 = _ci_cell(f"e={e}", est, lo, hi, t["CAPTURE_MIN"], "ge")
            c4.update(cap=cap, push_throughput=float(_reps(push, "throughput").mean()), ceiling=ceiling,
                      conwip_throughput=float(_reps(rec, "throughput").mean()))
            res["RT4"].append(c4)
    if "RT5" in want:
        u = RT_ORDERS_STANDING
        base, hi_cap, step = course_caps(h, t["K"])
        p_ref, p_hi = g("push_rate", u, None, COURSE_RATE), g("push_rate", u, None, COURSE_RATE * (1 + COURSE_ERROR))
        c_ref, c_hi = g(f"conwip_{base}", u), g(f"conwip_{hi_cap}", u)
        name = "rate +20% against cap step"
        if None in (p_ref, p_hi, c_ref, c_hi):
            res["RT5"].append(_missing(name, [n for n, r in (("push_rate ref", p_ref), ("push_rate hi", p_hi),
                                                             (f"conwip_{base}", c_ref), (f"conwip_{hi_cap}", c_hi)) if r is None]))
        elif hi_cap == base:
            res["RT5"].append({"cell": name, "reported_only": True, "counted": True, "met": False, "straddles": False,
                               "note": "the cap does not change by a whole card, so there is no cap step to compare"})
        else:
            dp = _reps(p_hi, "floor_wip") - _reps(p_ref, "floor_wip")
            dc = _reps(c_hi, "floor_wip") - _reps(c_ref, "floor_wip")
            est, lo, hi = boot_ci(lambda a, b: a.mean(axis=1) / b.mean(axis=1), dp, dc)
            scale = step / COURSE_ERROR   # per percent of change in the control, since the cap step is not exactly 20%
            res["RT5"].append({"cell": name, "reported_only": True, "cap": base, "cap_above": hi_cap, "cap_step": step,
                               "rate_step": COURSE_ERROR, "extra_floor_wip_from_rate": float(dp.mean()),
                               "extra_floor_wip_from_cap": float(dc.mean()), "ratio": [est, lo, hi],
                               "ratio_per_percent_of_control_change": [est * scale, lo * scale, hi * scale]})
    if "RT6" in want:
        u = RT_ORDERS_STANDING
        for e in RT_ERRORS:
            push, arr = g("push_plan", u, e), g("arrival", u)
            if push is None or arr is None:
                res["RT6"].append(_missing(f"e={e}", [x for x, r in (("push_plan", push), ("arrival", arr)) if r is None]))
                continue
            est, lo, hi = ratio_ci(_reps(push, "floor_wip"), _reps(arr, "floor_wip"))
            gap = t["BASELINE_GAP_MIN"]
            agm, aglo, aghi = mean_ci(_reps(arr, "floor_growth"))
            pgm, pglo, pghi = mean_ci(_reps(push, "floor_growth"))
            res["RT6"].append({"cell": f"e={e}", "estimate": est, "lo": lo, "hi": hi, "threshold": [1 - gap, 1 + gap],
                               "met": bool(lo >= 1 + gap or hi <= 1 - gap),
                               "straddles": bool(lo < 1 + gap < hi or lo < 1 - gap < hi),
                               "arrival_floor_growth": {"mean": agm, "lo": aglo, "hi": aghi},
                               "push_floor_growth": {"mean": pgm, "lo": pglo, "hi": pghi},
                               "arrival_level_depends_on_horizon": bool(aglo > 0)})
    if "RT1" in want or want == RT_TESTS:
        for e in RT_ERRORS_HIGH:  # A2 check (analytic, not evidence): orders above true capacity grow by subtraction
            uh = high_orders(e)
            push, arr = g("push_plan", uh, e), g("arrival", uh)
            if push is not None and arr is not None:
                res["analytic_A2"].append({
                    "error": e, "orders_over_capacity": uh, "predicted_growth": uh * PLAN - PLAN,
                    "push_floor_growth": mean_ci(_reps(push, "floor_growth"))[0],
                    "arrival_floor_growth": mean_ci(_reps(arr, "floor_growth"))[0]})
    return res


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


# ----------------------------------------------------------------------------------------------------------
# The approval guard
# ----------------------------------------------------------------------------------------------------------

def _git(args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, check=False)


def report_body(text):
    """The part of the report the approval covers: everything before the results marker, without the status line, so
    pasting the approval line does not change its own hash and adding results later does not void it."""
    return STATUS_LINE.sub("", text.split(RESULTS_MARKER, 1)[0], count=1).encode("utf-8")


def approval_hash(report_text, recorded_bytes, code_bytes):
    """The first 16 hex digits of a sha256 over the report body, probe/recorded_tests.json and the gate code, each with
    its length so bytes cannot move from one to another. code_bytes is in CODE_FILES order. The approval line carries it."""
    h = hashlib.sha256()
    for part in (report_body(report_text), recorded_bytes, *code_bytes):
        h.update(str(len(part)).encode() + b"\n" + part)
    return h.hexdigest()[:16]


def approval_problem(report=None, recorded=None, code=None):
    """None when the recorded tests are approved, otherwise the reason they are not. This fails closed. Approved means
    all of these hold, checked with git and not with the working files alone:
      * the report is committed, and the committed copy (HEAD) holds exactly one positive approval line,
        '**Status: APPROVED by Sagar on YYYY-MM-DD, gate files sha256 <16 hex digits>**',
        and no longer holds the draft marker;
      * the committed report body, recorded_tests.json and gate code have that hash;
      * none of those files has an uncommitted change, so what runs is what was approved.
    Anything else, including git being unavailable, an unreadable file or an edit that only deletes the draft marker,
    is a refusal. The guard cannot tell who wrote the approval line. Only Sagar adds it."""
    report = os.path.abspath(report or REPORT_DOC)
    recorded = os.path.abspath(recorded or RECORDED_PATH)
    code = [os.path.abspath(p) for p in code] if code is not None else [os.path.join(HERE, n) for n in CODE_FILES]
    try:
        paths = [report, recorded, *code]
        for path in paths:
            if not os.path.isfile(path):
                return f"{path} cannot be read"
        shown = {}
        for path in paths:
            r = _git(["show", f"HEAD:./{os.path.basename(path)}"], os.path.dirname(path))
            if r.returncode != 0:
                return f"git cannot show a committed copy of {os.path.basename(path)}, so it is not approved"
            shown[path] = r.stdout
        text = shown[report].decode("utf-8")
        above = text.split(RESULTS_MARKER, 1)[0]       # results may quote these lines without touching the approval
        if DRAFT_MARKER in above:
            return "the committed report still says it awaits Sagar's approval"
        found = APPROVED_LINE.findall(above)
        if len(found) != 1:
            return "the committed report has no single positive approval line from Sagar"
        if approval_hash(text, shown[recorded], [shown[p] for p in code]) != found[0][1]:
            return "the approval line's hash is not the hash of the committed report body, numbers and gate code"
        st = _git(["status", "--porcelain", "--untracked-files=all", "--", *paths], os.path.dirname(report))
        if st.returncode != 0:
            return "git cannot report the state of the approved files"
        if st.stdout.strip():
            return "the report, recorded_tests.json or the gate code has uncommitted changes since the approval"
    except (OSError, UnicodeDecodeError, subprocess.SubprocessError) as exc:
        return f"the approval could not be checked ({exc})"
    return None


def current_approval_hash():
    """The approval hash of the working files as they are now."""
    with open(REPORT_DOC, encoding="utf-8") as fh:
        text = fh.read()
    with open(RECORDED_PATH, "rb") as fh:
        recorded = fh.read()
    code = []
    for name in CODE_FILES:
        with open(os.path.join(HERE, name), "rb") as fh:
            code.append(fh.read())
    return approval_hash(text, recorded, code)


def approval_line(today=None):
    """The line Sagar pastes into the report in place of the status line, for the files as they are now."""
    return (f"**Status: APPROVED by Sagar on {today or datetime.date.today().isoformat()}, "
            f"gate files sha256 {current_approval_hash()}**")


def run_provenance():
    """What each result file records about the code that made it: the commit and the approved hash."""
    r = _git(["rev-parse", "HEAD"], HERE)
    return {"commit": r.stdout.decode().strip() if r.returncode == 0 else None, "approval_hash": current_approval_hash(),
            "numpy": np.__version__, "python": sys.version.split()[0]}


def _sig(cfg):
    """The settings of a cell without its horizon, warm up and hand off, rounded so float noise cannot hide a match.
    A shorter run of a recorded cell, or one under the other hand off, shows the same answer, so it counts as a match."""
    r = lambda x: tuple(round(v, 4) for v in x) if isinstance(x, (tuple, list)) else (  # noqa: E731
        round(x, 4) if isinstance(x, float) else x)
    # settings a method never reads, outages that change nothing and the plant version (other luck, same plant) cannot
    # hide a match
    push = cfg.method == "push"
    return (cfg.method, cfg.stations, r(cfg.capacity), r(cfg.k), cfg.cap if cfg.method == "conwip" else None,
            cfg.cards if cfg.method in ("one_card", "two_card") else None, r(cfg.order_rate), cfg.order_pattern,
            r(cfg.release_rate) if push else None, cfg.release_pattern if push else None,
            cfg.replan_every if push else None, tuple(o for o in cfg.outages if o[2] > 0 and o[1] < cfg.horizon))


def recorded_signatures():
    """Settings of every recorded test cell, so no other route can quietly run the same cells before approval."""
    return {_sig(c.cfg) for c in SWEEPS["recorded_tests"]()}


def settings_refusal(cfg, pending=None):
    """Used by `python3 probe/gate_model.py --settings`. A reason to refuse a single run, or None."""
    pending = (approval_problem() is not None) if pending is None else pending
    if pending and _sig(cfg) in recorded_signatures():
        return "these settings match a recorded test cell, so they cannot run before Sagar approves the report"
    return None


def check_allowed(names, mode, pending=None, cells_by_sweep=None, out=None):
    """Returns a reason to refuse, or None. Before approval: report mode is refused. Explore refuses the
    recorded_tests sweep and any cell whose settings match a recorded test cell. Smoke prints nothing, but it is
    refused the same way when it is asked to write a file with --out."""
    pending = (approval_problem() is not None) if pending is None else pending
    if not pending or (mode == "smoke" and not out):
        return None
    if mode == "report":
        return "docs/gate_report.md has no committed approval line from Sagar yet, so no reporting run"
    where = "explore mode" if mode == "explore" else "smoke mode with --out"
    if "recorded_tests" in names:
        return f"the recorded_tests sweep cannot run in {where} until Sagar approves the recorded tests"
    sig = recorded_signatures()
    for name in names:
        cells = cells_by_sweep[name] if cells_by_sweep else build(name, mode)
        for c in cells:
            if _sig(c.cfg) in sig:
                return f"cell {c.name} has the settings of a recorded test cell, so it cannot run in {where} before approval"
    return None


# ----------------------------------------------------------------------------------------------------------
# The table of recorded numbers that the report quotes
# ----------------------------------------------------------------------------------------------------------

def numbers_table():
    """Markdown table of every number in probe/recorded_tests.json, flattened. The report quotes it between markers."""
    rows = []

    def walk(prefix, x):
        if isinstance(x, dict):
            for k, v in x.items():
                if not k.startswith("_"):
                    walk(f"{prefix}.{k}" if prefix else k, v)
        else:
            text = ", ".join(str(v) for v in x) if isinstance(x, list) else str(x)
            rows.append((prefix, re.sub(r"(?<![\w.])-(?=\d)", "minus ", text)))   # words, so the report has no minus signs
    walk("", REC)
    body = "\n".join(f"| {k} | {v} |" for k, v in rows)
    return f"{NUMBERS_START}\n| Name in recorded_tests.json | Value |\n| --- | --- |\n{body}\n{NUMBERS_END}"


def _pct(x):
    """A fraction as a percent, with one decimal only when it needs one."""
    return f"{round(x * 100, 1):g}%"


def _words(items):
    items = list(dict.fromkeys(items))
    return items[0] if len(items) == 1 else ", ".join(items[:-1]) + " and " + items[-1]


def go_asks():
    """What go asks in effect, by arithmetic from the numbers in force. No simulation and no result.
    Where the cap is the same across errors, all the standing backlog cells read one CONWIP record. RT2's output match
    must then hold against the fastest push, the smallest error, and that sets how much the cap must ship."""
    t = RT
    fastest = PLAN / (1 + min(RT_ERRORS))
    output = t["OUTPUT_MATCH_MIN"] * fastest
    forced = max(output, t["OUTPUT_FRACTION"] * PLAN)   # go needs RT1's floor as well as RT2's match
    caps_equal = {h: len({cell_caps(h)[(RT_ORDERS_STANDING, e)] for e in RT_ERRORS}) == 1 for h in HAND_OFFS}
    capture = {}
    for e in RT_ERRORS_CAPTURE:
        push = PLAN / (1 + e)
        capture[e] = {"push": push, "output_needed": push + t["CAPTURE_MIN"] * (PLAN - push),
                      "share_at_go_output": (forced - push) / (PLAN - push)}
    return {"output": output, "output_share": output / PLAN, "output_fraction_floor": t["OUTPUT_FRACTION"] * PLAN,
            "fraction_can_decide": bool(t["OUTPUT_FRACTION"] * PLAN > output), "capture": capture,
            "capture_output": max(c["output_needed"] for c in capture.values()),
            # with caps that differ across errors the cells read different records, so nothing forces RT4
            "capture_live": (not all(caps_equal.values())
                             or any(c["share_at_go_output"] < t["CAPTURE_MIN"] for c in capture.values())),
            "growth_asks": {u: 1 - t["BACKLOG_GROWTH_MAX"] / (u * PLAN) for u in RT_ORDERS_BELOW},
            "caps_equal": caps_equal}


def numbers_hash():
    """A hash of every recorded number. The report holds the hash of the numbers its argued sentences were written for."""
    plain = {k: v for k, v in REC.items() if not k.startswith("_")}
    return hashlib.sha256(json.dumps(plain, sort_keys=True).encode()).hexdigest()[:16]


def argument_problems(text=None):
    """Sentences that argue from the numbers cannot be generated. If the numbers differ from those the report was
    written for, --approval-line refuses until someone has reread them and run --numbers --reworded. The two cases the
    code can see are named, and the check itself covers every other change."""
    if text is None:
        with open(REPORT_DOC, encoding="utf-8") as fh:
            text = fh.read()
    found = PROSE_FOR.findall(text)
    if found == [numbers_hash()]:
        return []
    ask, out = go_asks(), ["the numbers differ from those the report's sentences were written for"]
    if ask["fraction_can_decide"]:
        out.append("the output fraction is now above the output go asks for, so 'What go really asks', RT4 and Choice 2 are wrong")
    if not all(ask["caps_equal"].values()):
        out.append("the cap now differs across errors, so the sentences that say one CONWIP record serves all errors are wrong")
    return out


def mark_reworded(path=None):
    """Record that the report's argued sentences were reread for the numbers in the file."""
    path = path or REPORT_DOC
    with open(path, encoding="utf-8") as fh:
        text = fh.read()
    if len(PROSE_FOR.findall(text)) != 1:
        raise ValueError("the report must hold exactly one line naming the numbers it was written for")
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(PROSE_FOR.sub(f"<!-- prose written for numbers sha256 {numbers_hash()} -->", text))


def prose_values():
    """The numbers quoted in the report's sentences, each computed from the file. In the report each sits between
    <!--n:name--> and <!--/n-->, so --numbers --write refreshes it and a check keeps it equal."""
    t, ask = RT, go_asks()
    return {"K": str(t["K"]), "ratio_pct": _pct(t["WIP_RATIO_MAX"]), "saving_pct": _pct(1 - t["WIP_RATIO_MAX"]),
            "ratio": f"{t['WIP_RATIO_MAX']:.2f}", "output_pct": _pct(t["OUTPUT_FRACTION"]),
            "growth": f"{t['BACKLOG_GROWTH_MAX']:g}", "match": f"{t['OUTPUT_MATCH_MIN']:.2f}",
            "binding": f"{t['BINDING_MIN']:.2f}", "customer": f"{t['CUSTOMER_RATIO_MIN']:.2f}",
            "customer_pct": _pct(t["CUSTOMER_RATIO_MIN"] - 1), "capture": f"{t['CAPTURE_MIN']:.2f}",
            "capture_pct": _pct(t["CAPTURE_MIN"]), "gap": f"{t['BASELINE_GAP_MIN']:.2f}", "gap_pct": _pct(t["BASELINE_GAP_MIN"]),
            "stable": _words(_pct(u) for u in RT_ORDERS_BELOW), "errors": _words(_pct(e) for e in RT_ERRORS),
            "errors_capture": _words(_pct(e) for e in RT_ERRORS_CAPTURE), "largest_error": _pct(max(RT_ERRORS)),
            "smallest_error": _pct(min(RT_ERRORS)), "go_output": f"{ask['output']:.3f}", "go_output_pct": _pct(ask["output_share"]),
            "capture_output": f"{ask['capture_output']:.3f}", "capture_output_pct": _pct(ask["capture_output"] / PLAN),
            "growth_pct": _words(_pct(v) for v in ask["growth_asks"].values()), "cards_wip": f"{1 / t['WIP_RATIO_MAX']:.2f}",
            "capture_live": "can" if ask["capture_live"] else "cannot",
            "capture_shares": _words(_pct(c["share_at_go_output"]) for c in ask["capture"].values()),
            "extra_cards": str(max(cell_caps("none")[(RT_ORDERS_STANDING, e)] for e in RT_ERRORS) - headroom_cap(RT_ORDERS_STANDING * PLAN, "none")),
            "orders_all": _words(f"{u:.2f}" for u in RT_ORDERS_BELOW + (RT_ORDERS_STANDING,)),
            "rt5_steps": _words(f"{_pct(course_caps(h)[2])} ({h}, {course_caps(h)[0]} to {course_caps(h)[1]})" for h in HAND_OFFS),
            "rt5_compare": ("is never smaller than" if all(course_caps(h)[2] >= COURSE_ERROR - 1e-9 for h in HAND_OFFS)
                            else "is smaller than, in at least one hand off,"),
            "horizon": f"{REC['horizon']:,}", "warmup": f"{REC['warmup']:,}", "reps": str(REC["replications"]),
            "rerun": str(REC["rerun_replications"]), "seed": str(REC["seed"]), "resamples": f"{REC['bootstrap_resamples']:,}"}


def derived_tables():
    """The report's tables that follow from the numbers: W0 and caps, and what RT2 asks of push."""
    rows = ["| Cell | Order rate | W0 literal | W0 none | Headroom cap literal | Headroom cap none |", "| --- | --- | --- | --- | --- | --- |"]
    keys = [(u, None) for u in RT_ORDERS_BELOW] + [(RT_ORDERS_STANDING, e) for e in RT_ERRORS]
    for u, e in keys:
        fig = (PLAN if e is None else plan_figure(e),) * 3
        name = f"u {u:.2f}, " + ("planner right" if e is None else f"e {_pct(e)}")
        w = [w0(u * PLAN, h, fig) for h in HAND_OFFS]
        c = [cell_caps(h)[(u, e)] for h in HAND_OFFS]
        rows.append(f"| {name} | {u * PLAN:.2f} | {w[0]} | {w[1]} | {c[0]} | {c[1]} |")
    rows += ["", "| Hand off | Cap | Push floor WIP needed | " + " | ".join(f"Push floor time needed, e {_pct(e)}" for e in RT_ERRORS) + " | Raw time at true capacity |",
             "| --- | --- | --- | " + " | ".join("---" for _ in RT_ERRORS) + " | --- |"]
    for h in HAND_OFFS:
        caps = [cell_caps(h)[(RT_ORDERS_STANDING, e)] for e in RT_ERRORS]
        need = [c / RT["WIP_RATIO_MAX"] for c in caps]
        cap_text = str(caps[0]) if len(set(caps)) == 1 else ", ".join(map(str, caps))
        need_text = f"{need[0]:.1f} jobs" if len(set(caps)) == 1 else ", ".join(f"{n:.1f}" for n in need) + " jobs"
        times = " | ".join(f"{n * (1 + e) / PLAN:.1f} rounds" for n, e in zip(need, RT_ERRORS))
        rows.append(f"| {h.capitalize()} | {cap_text} | {need_text} | {times} | {raw_time(h):.2f} |")
    return f"{DERIVED_START}\n" + "\n".join(rows) + f"\n{DERIVED_END}"


def cells_table():
    """The table of cells that carry the claim, from the file."""
    c = lambda xs, f: ", ".join(f(x) for x in xs)  # noqa: E731
    stable = _words(f"{u:.2f}" for u in RT_ORDERS_BELOW)
    curve = f"CONWIP caps 1 to {cap_curve_max()}"
    highs = [e for e in RT_ERRORS_HIGH]
    rows = ["| Group | u | e | Release rate over true capacity | Cells | Used by |", "| --- | --- | --- | --- | --- | --- |",
            f"| Stable | {stable} | none, the planner is right | not used | {curve}, release on arrival | RT1, RT3 |",
            f"| Standing backlog | {RT_ORDERS_STANDING:.2f} | {c(RT_ERRORS, _pct)} too low | {c(RT_ERRORS, lambda e: f'{1 / (1 + e):.3f}')} | The same caps and arrival, push at plan, push at 0.9 times plan | RT1, RT2, RT4, RT6 |",
            f"| Course framing | {RT_ORDERS_STANDING:.2f} | not used | {c((-COURSE_ERROR, 0.0, COURSE_ERROR), lambda x: f'{COURSE_RATE * (1 + x):.3f}')} | Push at those rates, CONWIP at the cap and one step above | RT5 |",
            f"| Boundary | {RT_ORDERS_STANDING:.2f} | {RT_ERROR_BOUNDARY:g} | {1 / (1 + RT_ERROR_BOUNDARY):.3f} | Push at plan, which equals release on arrival | Reported |",
            f"| Misjudged high | {c(highs, lambda e: f'{high_orders(e):.3f}')} | {c(highs, lambda e: _pct(-e))} too high | Above 1 | Push at plan, arrival, CONWIP with {_words(str(w) for w in RT_ANALYTIC_CAPS)} cards | Analytic, see A2 |"]
    return f"{CELLS_START}\n" + "\n".join(rows) + f"\n{CELLS_END}"


def refreshed_report(text):
    """The report with its table of numbers, its derived tables and its quoted numbers rewritten from the file."""
    for start, end, make in ((NUMBERS_START, NUMBERS_END, numbers_table), (DERIVED_START, DERIVED_END, derived_tables),
                             (CELLS_START, CELLS_END, cells_table)):
        if start in text:
            a, b = text.index(start), text.index(end) + len(end)
            text = text[:a] + make() + text[b:]
    values = prose_values()
    return PROSE_NUMBER.sub(lambda m: f"<!--n:{m.group(1)}-->{values[m.group(1)]}<!--/n-->", text)


def report_is_stale(path=None):
    with open(path or REPORT_DOC, encoding="utf-8") as fh:
        text = fh.read()
    return refreshed_report(text) != text


def sync_numbers(report=None):
    """Rewrite the generated parts of the report from the file. Returns True if the report changed."""
    path = report or REPORT_DOC
    text = open(path, encoding="utf-8").read()
    new = refreshed_report(text)
    if new != text:
        open(path, "w", encoding="utf-8").write(new)
    return new != text


def rerun_cells(test):
    """The recorded_tests cells one test reads, steady orders only (random orders never decide), both hand offs."""
    out = []
    for c in build("recorded_tests", "report"):
        h = c.factors["hand_off"]
        if c.factors["orders"] != RT_DECIDES:
            continue
        k = _key(RT_DECIDES, h, c.factors["method_label"], c.factors.get("orders_over_capacity"),
                 c.factors.get("error"), c.factors.get("rate_over_capacity"))
        if k in needed_keys(test, RT_DECIDES, h):
            out.append(c)
    return out


def main(argv=None):
    ap = argparse.ArgumentParser(description="Gate sweeps. See the module docstring.")
    ap.add_argument("--list", action="store_true", help="list the sweeps and their cell counts")
    ap.add_argument("--numbers", action="store_true", help="print the table of recorded numbers (--write refreshes the report)")
    ap.add_argument("--write", action="store_true", help="with --numbers: rewrite the table inside docs/gate_report.md")
    ap.add_argument("--approval-line", action="store_true", help="print the approval line for the report as it stands")
    ap.add_argument("--reworded", action="store_true", help="with --numbers: record that the report's sentences were reread for these numbers")
    ap.add_argument("--sweep", action="append", choices=sorted(SWEEPS), help="a sweep to run, may repeat")
    ap.add_argument("--all", action="store_true")
    ap.add_argument("--mode", choices=sorted(MODES), default="smoke")
    ap.add_argument("--seed", type=int, default=BASE_SEED)
    ap.add_argument("--reps", type=int, choices=(REC["replications"], REC["rerun_replications"]),
                    help="report mode only: the larger count is the one declared rerun and needs --rerun")
    ap.add_argument("--rerun", choices=RT_DECIDED + ("RT5",),
                    help="the one declared rerun of a single test that straddled its threshold, with the larger count")
    ap.add_argument("--out", help="JSON path. Report mode defaults to probe/results/gate_model.json and never overwrites")
    a = ap.parse_args(argv)
    command = "python3 probe/gate_sweeps.py " + " ".join(argv if argv is not None else sys.argv[1:])

    if a.numbers:
        if a.reworded:
            mark_reworded()
            print("recorded")
        elif a.write:
            print("report table refreshed" if sync_numbers() else "report table already matches")
        else:
            print(numbers_table())
        return
    if a.approval_line:
        if report_is_stale():
            _refuse("the report's numbers differ from the file. Run --numbers --write and read the report again first")
        if argument_problems():
            _refuse("; ".join(argument_problems()) + ". Reread and reword the report, then run --numbers --reworded")
        print(approval_line())
        return
    if a.list:
        for name in SWEEPS:
            print(f"{name:22s} {len(build(name, 'report')):5d} cells (both hand off values)  {(SWEEPS[name].__doc__ or '').strip().splitlines()[0]}")
        return
    if a.rerun:
        a.mode, a.sweep = "report", ["recorded_tests"]
        if a.reps != REC["rerun_replications"]:
            _refuse(f"a rerun is --reps {REC['rerun_replications']}")
        if a.out:
            _refuse("a rerun writes its own named file, so that a second rerun is refused")
    names = list(SWEEPS) if a.all else (a.sweep or [])
    if not names:
        _refuse("name a sweep with --sweep, or use --all or --list")
    if a.reps and a.mode != "report":
        _refuse("--reps is for report mode only")
    if a.mode == "report":
        if a.seed != REC["seed"]:
            _refuse(f"report mode uses the recorded seed {REC['seed']} and no other")
        if a.reps == REC["rerun_replications"] and not a.rerun:
            _refuse("the larger replication count is only for the declared rerun of one test, with --rerun")
    reason = check_allowed(names, a.mode, out=a.out)
    if reason:
        _refuse(reason)
    out = a.out
    canonical = out is not None and os.path.abspath(out) == os.path.abspath(CANONICAL_OUT)
    reps = a.reps or MODES[a.mode]["reps"]
    if a.mode == "smoke":
        if out and os.path.abspath(out).startswith(os.path.abspath(RESULTS_DIR)):
            _refuse("smoke runs must not be written under probe/results")
    elif a.mode == "explore":
        if not out or canonical:
            _refuse("exploration needs an explicit --out that is not the canonical results file")
    elif a.rerun:
        if not os.path.isfile(CANONICAL_OUT):
            _refuse("a rerun needs the first report result, which is not there")
        earlier = json.load(open(CANONICAL_OUT, encoding="utf-8"))
        if earlier.get("approval_hash") != run_provenance()["approval_hash"]:
            _refuse("the first result came from other approved files, so this is not a rerun of the same test")
        first = earlier.get("verdicts", {})
        if not first.get("straddles", {}).get(a.rerun):
            _refuse(f"the first result does not show {a.rerun} straddling a threshold, so it has no rerun")
        out = os.path.join(RESULTS_DIR, f"gate_model_rerun_{a.rerun}_{reps}.json")
    else:
        out = out or CANONICAL_OUT
    if a.mode == "report" and out and os.path.exists(out):
        _refuse(f"{out} already exists, and a report run never overwrites earlier results")

    cache, records = {}, []
    todo = [(name, c) for name in names for c in (rerun_cells(a.rerun) if a.rerun else build(name, a.mode))]
    for name, c in todo:
        records.append(run_cell(c, a.mode, a.seed, cache, reps))
        if a.mode == "smoke":
            print(f"ok {c.name}")  # no numbers in smoke mode
    if out:
        payload = {"command": command, "mode": a.mode, "smoke": a.mode == "smoke", "seed": a.seed,
                   "replications": reps, "rerun": a.rerun,
                   "generated_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
                   **run_provenance(), "cells": records}
        if a.mode == "report" and "recorded_tests" in names:
            payload["verdicts"] = verdicts(records, only=a.rerun)
        os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
        with open(out, "x" if a.mode == "report" else "w", encoding="utf-8") as fh:
            json.dump(payload, fh, indent=1)
        print("wrote", out)


if __name__ == "__main__":
    main()
