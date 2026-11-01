"""Guard rail tests: the two recorded tests in docs/guard_rail_tests.md, Test A (equal size error) and Test B (same curve).

This file imports probe/gate_model.py and changes nothing in it. It holds no number of its own: every number and cell
comes from probe/guard_rail_tests.json. The tests use a seed that the gate never used, so they do not reuse the data
that suggested them.

Modes
  smoke   4 replications, 400 rounds, a few cells, on a throwaway seed that is not the test seed. Proves the code runs,
          prints only the names of the cells, and writes no file.
  report  Refused unless docs/guard_rail_tests.md holds a positive approval line in a committed file (approval_problem).
          Writes probe/results/guard_rail_tests.json and never overwrites a file.
There is no exploration mode. Nothing here can show these cells before approval.

Commands
  python3 probe/guard_rail_sweeps.py --list
  python3 probe/guard_rail_sweeps.py --test all --mode smoke
  python3 probe/guard_rail_sweeps.py --numbers [--write | --reworded]
  python3 probe/guard_rail_sweeps.py --approval-line
  python3 probe/guard_rail_sweeps.py --test all --mode report      (only after approval)

What this guard cannot stop: gate_model.py is under the gate's approval hash, so its own --settings route does not know
these cells. Anyone can also call simulate() directly. The guard makes a report run refuse, and it records what ran. It
cannot make a person keep from looking.
"""
from __future__ import annotations

import argparse
import datetime
import hashlib
import json
import os
import re
import subprocess
import sys

import numpy as np

from gate_model import Config, round_cap, simulate

HERE = os.path.dirname(os.path.abspath(__file__))
TESTS_PATH = os.path.join(HERE, "guard_rail_tests.json")
DOC_PATH = os.path.join(HERE, "..", "docs", "guard_rail_tests.md")
RESULTS_PATH = os.path.join(HERE, "results", "guard_rail_tests.json")
CODE_FILES = ("guard_rail_sweeps.py", "test_guard_rail.py", "gate_model.py")
GATE_SEED = 20261110        # the seed whose data suggested these tests. Refused here, always.
SMOKE_SEED = 1              # smoke never touches the test seed
SMOKE_REPS, SMOKE_HORIZON, SMOKE_WARMUP, SMOKE_CELLS = 4, 400, 100, 4
DRAFT_MARKER = "DRAFT, awaiting Sagar's approval"
APPROVED_LINE = re.compile(r"^\*\*Status: APPROVED by Sagar on (\d{4}-\d{2}-\d{2}), "
                           r"guard rail files sha256 ([0-9a-f]{16})\*\*[ \t]*$", re.M)
STATUS_LINE = re.compile(r"^\*\*Status: .*\*\*[ \t]*$", re.M)
RESULTS_MARKER = "<!-- results:start -->"
NUMBERS_START, NUMBERS_END = "<!-- numbers:start -->", "<!-- numbers:end -->"
PAIRS_START, PAIRS_END = "<!-- pairs:start -->", "<!-- pairs:end -->"
PROSE_FOR = re.compile(r"<!-- prose written for numbers sha256 ([0-9a-f]{16}) -->")
PROSE_NUMBER = re.compile(r"<!--n:(\w+)-->.*?<!--/n-->")
REP_KEYS = ("throughput", "floor_wip", "floor_growth", "backlog_growth", "customer_wait", "held_fraction")


def _inconsistent(cfg):
    """Values the tests cannot mean anything with, refused when the file loads and not after a long run."""
    a, b, p = cfg["test_a"], cfg["test_b"], cfg["plant"]
    ta, tb = a["thresholds"], b["thresholds"]
    top = a["reference_rate"] * (1 + max(a["errors"]))
    checks = (
        (cfg["seed"] != GATE_SEED, "seed must not be the gate's seed, since those data suggested these tests"),
        (cfg["bootstrap_seed"] != GATE_SEED, "bootstrap_seed must not be the gate's seed"),
        (cfg["replications"] >= 2, "replications must be at least 2, or no interval exists"),
        (p["order_rate"] > top, "order_rate must be above the highest rate tested, or orders would cap the rate"),
        (p["order_rate"] > max(b["rates"] + b["report_only_rates"]), "order_rate must be above every rate in Test B"),
        (p["order_rate"] > p["capacity"], "order_rate must be above capacity, so an order always waits"),
        (a["high_side_rate_error"] in a["errors"], "high_side_rate_error must be one of errors"),
        (a["reference_rate"] * (1 + a["high_side_rate_error"]) < p["capacity"],
         "the high side rate must stay below capacity, or its floor is arithmetic and not measured"),
        (0 < ta["OUTPUT_SHARE_MAX"] < 1, "OUTPUT_SHARE_MAX must be between 0 and 1"),
        (0 < ta["WIP_SHARE_MAX"] < 1, "WIP_SHARE_MAX must be between 0 and 1"),
        (0 < tb["RATIO_MIN"] < tb["RATIO_MAX"], "RATIO_MIN must be above 0 and below RATIO_MAX"),
        (tb["SETTLE_RATIO_MAX"] > 1, "SETTLE_RATIO_MAX must be above 1"),
        (tb["FLOOR_GROWTH_MAX"] > 0, "FLOOR_GROWTH_MAX must be above 0"),
        (tb["MIN_COUNTED"] >= 1, "MIN_COUNTED must be at least 1"),
        (b["decide_horizon"] in [h for h, _ in b["horizons"]], "decide_horizon must be one of horizons"),
        (b["settle_against_horizon"] in [h for h, _ in b["horizons"]], "settle_against_horizon must be one of horizons"),
        (b["settle_against_horizon"] < b["decide_horizon"], "settle_against_horizon must be below decide_horizon"),
        (all(w < h for h, w in b["horizons"]) and a["warmup"] < a["horizon"], "every warm up must be below its horizon"),
        (b["rates"] == sorted(b["rates"]) and max(b["rates"]) < p["capacity"], "rates must rise and stay below capacity"),
        (all(r >= p["capacity"] for r in b["report_only_rates"]), "report_only_rates must be at or above capacity"),
        (b["output_band"][0] < b["output_band"][1] <= p["capacity"], "output_band must rise and stay at or below capacity"),
        (any(abs(r - a["reference_rate"] * (1 + a["high_side_rate_error"])) < 1e-9 for r in b["rates"]),
         "Test B's rates must include the high side rate, so its long run level is reported"),
    )
    return [msg for ok, msg in checks if not ok]


def load_tests(path=TESTS_PATH):
    with open(path, encoding="utf-8") as fh:
        cfg = json.load(fh)
    need = {"seed", "bootstrap_seed", "bootstrap_resamples", "replications", "plant", "hand_offs", "checks", "test_a", "test_b"}
    if need - set(cfg):
        raise ValueError(f"guard_rail_tests.json is missing {sorted(need - set(cfg))}")
    bad = _inconsistent(cfg)
    if bad:
        raise ValueError("guard_rail_tests.json: " + "; ".join(bad))
    return cfg


# ----------------------------------------------------------------------------------------------------------
# Cells
# ----------------------------------------------------------------------------------------------------------

def _rate(x):
    return round(float(x), 6)


def a_plan(cfg, hand_off):
    """What Test A compares for one hand off value, from the file alone, with no simulation.
    card_rows: each nominal error in both directions, the whole card count it rounds to, and the real size of that step.
    low_pairs: real card steps down, each against a rate off by the same real size. These decide.
    high_pair: the smallest real card step up, against the rate off by high_side_rate_error, whose floor is measured."""
    a = cfg["test_a"]
    ref_rate, ref_cap = a["reference_rate"], a["reference_cap"][hand_off]
    capacity = cfg["plant"]["capacity"]
    rows = []
    for e in a["errors"]:
        for sign in (-1, 1):
            nominal = sign * e
            cap = round_cap(ref_cap * (1 + nominal))
            rate = _rate(ref_rate * (1 + nominal))
            rows.append({"nominal": nominal, "cap": cap, "real_card_error": cap / ref_cap - 1,
                         "cap_unchanged": cap == ref_cap, "rate": rate, "rate_floods": rate >= capacity})
    down = sorted({r["cap"] for r in rows if r["cap"] < ref_cap}, reverse=True)
    up = sorted({r["cap"] for r in rows if r["cap"] > ref_cap})
    low_pairs = [{"cap": c, "real_error": c / ref_cap - 1, "rate": _rate(ref_rate * c / ref_cap)} for c in down]
    high_pair = {"cap": up[0], "real_error": up[0] / ref_cap - 1, "rate": _rate(ref_rate * (1 + a["high_side_rate_error"])),
                 "rate_error": a["high_side_rate_error"]}
    rates = sorted({_rate(ref_rate)} | {r["rate"] for r in rows} | {p["rate"] for p in low_pairs})
    caps = sorted({ref_cap} | {r["cap"] for r in rows})
    return {"reference_rate": _rate(ref_rate), "reference_cap": ref_cap, "card_rows": rows, "low_pairs": low_pairs,
            "high_pair": high_pair, "rates": rates, "caps": caps}


def _config(cfg, hand_off, method, value, horizon, warmup):
    p = cfg["plant"]
    fields = dict(method="push", release_rate=value) if method == "push" else dict(method="conwip", cap=value)
    return Config(stations=p["stations"], capacity=p["capacity"], order_rate=p["order_rate"],
                  order_pattern=p["order_pattern"], release_pattern=p["release_pattern"], hand_off=hand_off,
                  horizon=horizon, warmup=warmup, **fields)


def cells_of(cfg, which="all"):
    """Every cell a test runs, as (test, hand_off, method, value, horizon, warmup)."""
    out = []
    for h in cfg["hand_offs"]:
        if which in ("a", "all"):
            plan = a_plan(cfg, h)
            a = cfg["test_a"]
            out += [("A", h, "conwip", c, a["horizon"], a["warmup"]) for c in plan["caps"]]
            out += [("A", h, "push", r, a["horizon"], a["warmup"]) for r in plan["rates"]]
        if which in ("b", "all"):
            b = cfg["test_b"]
            for hz, wu in b["horizons"]:
                out += [("B", h, "conwip", c, hz, wu) for c in b["caps"]]
                out += [("B", h, "push", _rate(r), hz, wu) for r in b["rates"] + b["report_only_rates"]]
    return out


def cell_name(cell):
    test, h, method, value, hz, _ = cell
    return f"{test}|{h}|{method}={value}|horizon={hz}"


def run_cell(cfg, cell, seed, reps, cache):
    """One record with its per replication values, since intervals resample replications. Both tests read the same luck."""
    test, h, method, value, hz, wu = cell
    key = (h, method, value, hz, wu, seed, reps)
    if key not in cache:
        cache[key] = simulate(_config(cfg, h, method, value, hz, wu), seed=seed, reps=reps)
    res = cache[key]
    return {"test": test, "cell": cell_name(cell), "hand_off": h, "method": method, "value": value, "horizon": hz,
            "warmup": wu, "seed": seed, "replications": reps, "metrics": res.summary(), "flags": res.flags(),
            "rep_values": {k: [round(float(v), 6) for v in res.rep_metrics[k]] for k in REP_KEYS}}


# ----------------------------------------------------------------------------------------------------------
# Verdicts, computed from records. probe/test_guard_rail.py runs these on made up records only.
# ----------------------------------------------------------------------------------------------------------

def _index(records):
    return {(r["test"], r["hand_off"], r["method"], r["value"], r["horizon"]): r for r in records}


def _reps(rec, name):
    return np.asarray(rec["rep_values"][name], dtype=float)


def _indices(cfg, n):
    return np.random.default_rng(cfg["bootstrap_seed"]).integers(0, n, size=(cfg["bootstrap_resamples"], n))


def _boot(cfg, stat, *arrays):
    """stat takes one mean per array, as numbers or as one value per resample. Returns estimate, 2.5th and 97.5th
    percentiles. The same replications are drawn for every array, since all cells share machine luck."""
    arrays = [np.asarray(a, dtype=float) for a in arrays]
    est = float(stat(*[a.mean() for a in arrays]))
    idx = _indices(cfg, len(arrays[0]))
    draws = np.asarray(stat(*[a[idx].mean(axis=1) for a in arrays]), dtype=float)
    with np.errstate(invalid="ignore"):         # an infinite share is allowed, and it reads as not met
        lo, hi = np.percentile(draws, [2.5, 97.5])
    return est, float(lo), float(hi)


def _mean_ci(x):
    x = np.asarray(x, dtype=float)
    se = x.std(ddof=1) / np.sqrt(len(x)) if len(x) > 1 else float("nan")
    return float(x.mean()), float(x.mean() - 1.96 * se), float(x.mean() + 1.96 * se)


def _below(name, est, lo, hi, thr):
    """Met only when the whole interval is at or below the threshold. A crossing interval is not met."""
    return {"cell": name, "estimate": est, "lo": lo, "hi": hi, "threshold": thr, "side": "at most",
            "met": bool(hi <= thr), "straddles": bool(lo < thr < hi)}


def _safe_share(num, den):
    """Share of one change in another. A change in the denominator at or below 0 means the premise did not hold, so the
    share reads as infinite and cannot pass."""
    num, den = np.asarray(num, dtype=float), np.asarray(den, dtype=float)
    return np.where(den > 0, num / np.where(den > 0, den, 1.0), np.inf)


def _common_checks(cfg, recs, name, out):
    """Accounting that must hold in every cell. A failure here is a bug or a wrong setting, so no verdict stands."""
    c = cfg["checks"]
    for r in recs:
        if _reps(r, "held_fraction").mean() < c["HELD_MIN"]:
            out.append(f"{name}: {r['cell']} does not have a standing backlog")
        if r["method"] == "conwip" and abs(_reps(r, "floor_wip").mean() - r["value"]) > c["CAP_FLOOR_TOLERANCE"]:
            out.append(f"{name}: {r['cell']} floor WIP is not its cap")


def verdict_a(cfg, idx):
    """Test A. Decides on measured cells only: cap output on the low side and push floor WIP on the high side."""
    a, c = cfg["test_a"], cfg["checks"]
    t = a["thresholds"]
    res = {"hand_offs": {}, "missing": [], "model_checks": []}
    for h in cfg["hand_offs"]:
        plan = a_plan(cfg, h)
        hz = a["horizon"]
        g = lambda m, v: idx.get(("A", h, m, v, hz))  # noqa: E731
        need = [("conwip", v) for v in plan["caps"]] + [("push", v) for v in plan["rates"]]
        gone = [f"{h} {m}={v}" for m, v in need if g(m, v) is None]
        res["missing"] += gone
        one = {"plan": plan, "low": [], "high": None, "table": []}
        res["hand_offs"][h] = one
        if gone:
            continue
        recs = [g(m, v) for m, v in need]
        _common_checks(cfg, recs, f"A {h}", res["model_checks"])
        capacity = cfg["plant"]["capacity"]
        for r in plan["rates"]:
            rec = g("push", r)
            th = _reps(rec, "throughput").mean()
            if r <= plan["reference_rate"] and abs(th / r - 1) > c["A9_TOLERANCE"]:
                res["model_checks"].append(f"A {h}: push at {r} does not ship at its rate (A9)")
            if r > capacity and abs(_reps(rec, "floor_growth").mean() - (r - th)) > c["A2_TOLERANCE"]:
                res["model_checks"].append(f"A {h}: push at {r} floor growth is not rate minus output (A2)")
        ref_cap, ref_rate = g("conwip", plan["reference_cap"]), g("push", plan["reference_rate"])
        tc, tr = _reps(ref_cap, "throughput"), _reps(ref_rate, "throughput")
        for p in plan["low_pairs"]:
            cap_t, rate_t = _reps(g("conwip", p["cap"]), "throughput"), _reps(g("push", p["rate"]), "throughput")
            stat = lambda c0, c1, r0, r1: _safe_share((c0 - c1) / c0, (r0 - r1) / r0)  # noqa: E731
            est, lo, hi = _boot(cfg, stat, tc, cap_t, tr, rate_t)
            one["low"].append(dict(_below(f"{h}: cap {plan['reference_cap']} to {p['cap']} against rate "
                                          f"{plan['reference_rate']} to {p['rate']}, real error {p['real_error']:+.1%}",
                                          est, lo, hi, t["OUTPUT_SHARE_MAX"]), measured="cap output", arithmetic="push output (A9)"))
        p = plan["high_pair"]
        wc0, wc1 = _reps(ref_cap, "floor_wip"), _reps(g("conwip", p["cap"]), "floor_wip")
        wr0, wr1 = _reps(ref_rate, "floor_wip"), _reps(g("push", p["rate"]), "floor_wip")
        stat = lambda c0, c1, r0, r1: _safe_share(c1 - c0, r1 - r0)  # noqa: E731
        est, lo, hi = _boot(cfg, stat, wc0, wc1, wr0, wr1)
        one["high"] = dict(_below(f"{h}: cap {plan['reference_cap']} to {p['cap']} ({p['real_error']:+.1%}) against rate "
                                  f"{plan['reference_rate']} to {p['rate']} ({p['rate_error']:+.1%})", est, lo, hi,
                                  t["WIP_SHARE_MAX"]), measured="push floor WIP", arithmetic="cap floor WIP",
                           rate_floor_growth=_mean_ci(_reps(g("push", p["rate"]), "floor_growth")),
                           output_change_cap=float(_reps(g("conwip", p["cap"]), "throughput").mean() / tc.mean() - 1),
                           output_change_rate=float(_reps(g("push", p["rate"]), "throughput").mean() / tr.mean() - 1))
        for row in plan["card_rows"]:
            cap, rate = g("conwip", row["cap"]), g("push", row["rate"])
            floods = row["rate_floods"]
            one["table"].append({
                "nominal": row["nominal"], "cap": row["cap"], "real_card_error": row["real_card_error"],
                "cap_output_change": float(_reps(cap, "throughput").mean() / tc.mean() - 1),
                "cap_wip": float(_reps(cap, "floor_wip").mean()), "rate": row["rate"],
                "rate_output_change": float(_reps(rate, "throughput").mean() / tr.mean() - 1),
                "rate_wip": None if floods else float(_reps(rate, "floor_wip").mean()),
                "rate_floor_growth": float(_reps(rate, "floor_growth").mean()),
                "counted": False,
                "evidence": ("rounding left the cap unchanged, so arithmetic" if row["cap_unchanged"] else "cap output measured")
                            + ("; rate floods, growth is subtraction (A2)" if floods else "; rate output A9, rate WIP measured")})
    decisive = [x for one in res["hand_offs"].values() for x in one["low"] + ([one["high"]] if one["high"] else [])]
    res["straddles"] = any(x["straddles"] for x in decisive)
    res["met"] = bool(not res["missing"] and not res["model_checks"] and decisive and all(x["met"] for x in decisive))
    return res


def _xform(x, capacity):
    return 1.0 / (capacity - np.minimum(x, capacity - 1e-6))


def equal_output_wip(y, xs, vs, capacity, form="inverse_gap"):
    """Push floor WIP at output y, interpolated between push cells stated in advance. xs are the push cells' measured
    outputs. "inverse_gap" (decides) is linear in 1 / (capacity minus output), the shape of a queue near capacity.
    "linear" (reported only) is linear in output."""
    order = np.argsort(xs)
    xs, vs = np.asarray(xs, dtype=float)[order], np.asarray(vs, dtype=float)[order]
    if form == "linear":
        return float(np.interp(y, xs, vs))
    return float(np.interp(_xform(y, capacity), _xform(xs, capacity), vs))


def verdict_b(cfg, idx):
    """Test B. Cap floor WIP over push floor WIP at the cap's own output, at the long horizon, on settled cells only."""
    b, plant_cap = cfg["test_b"], cfg["plant"]["capacity"]
    t = b["thresholds"]
    long_h, short_h = b["decide_horizon"], b["settle_against_horizon"]
    res = {"hand_offs": {}, "missing": [], "model_checks": []}
    rates = [_rate(r) for r in b["rates"]]
    for h in cfg["hand_offs"]:
        g = lambda m, v, hz=long_h: idx.get(("B", h, m, v, hz))  # noqa: E731
        need = [(m, v, hz) for hz, _ in b["horizons"] for m, vs in
                (("conwip", b["caps"]), ("push", rates + [_rate(r) for r in b["report_only_rates"]])) for v in vs]
        gone = [f"{h} {m}={v} horizon={hz}" for m, v, hz in need if g(m, v, hz) is None]
        res["missing"] += gone
        one = {"caps": [], "settled": {}, "counted": 0, "reach": None, "gap_counted": 0, "boundary": []}
        res["hand_offs"][h] = one
        if gone:
            continue
        _common_checks(cfg, [g(m, v, hz) for m, v, hz in need], f"B {h}", res["model_checks"])
        X = np.array([_reps(g("push", r), "throughput") for r in rates])
        V = np.array([_reps(g("push", r), "floor_wip") for r in rates])
        xm = X.mean(axis=1)
        if np.any(np.diff(xm) <= 0):
            res["model_checks"].append(f"B {h}: push output does not rise with its rate")
        for r in rates:
            est, lo, hi = _boot(cfg, lambda a, s: a / s, _reps(g("push", r), "floor_wip"), _reps(g("push", r, short_h), "floor_wip"))
            gm_, glo, ghi = _mean_ci(_reps(g("push", r), "floor_growth"))
            one["settled"][r] = {"long_over_short": est, "lo": lo, "hi": hi, "floor_growth": gm_, "growth_hi": ghi,
                                 "settled": bool(hi <= t["SETTLE_RATIO_MAX"] and ghi <= t["FLOOR_GROWTH_MAX"])}
        settled = np.array([one["settled"][r]["settled"] for r in rates])
        idxs = _indices(cfg, X.shape[1])
        Xb, Vb = X[:, idxs].mean(axis=2), V[:, idxs].mean(axis=2)     # rates by resamples
        open_band = True
        for w in b["caps"]:
            rec = g("conwip", w)
            yr, cr = _reps(rec, "throughput"), _reps(rec, "floor_wip")
            y, c = float(yr.mean()), float(cr.mean())
            row = {"cap": w, "output": y, "floor_wip": c, "status": "no push cell at this output", "counted": False}
            one["caps"].append(row)
            if not (xm.min() < y < xm.max()):
                continue
            hi_i = int(np.searchsorted(np.sort(xm), y))
            order = np.argsort(xm)
            both_settled = bool(settled[order[hi_i - 1]] and settled[order[hi_i]])
            row.update(ratio=c / equal_output_wip(y, xm, V.mean(axis=1), plant_cap),
                       ratio_linear=c / equal_output_wip(y, xm, V.mean(axis=1), plant_cap, "linear"),
                       settled=both_settled)
            yb, cb = yr[idxs].mean(axis=1), cr[idxs].mean(axis=1)
            draws = [cb[i] / equal_output_wip(yb[i], Xb[:, i], Vb[:, i], plant_cap) for i in range(len(yb))]
            lo, hi = np.percentile(draws, [2.5, 97.5])
            row.update(lo=float(lo), hi=float(hi))
            row["in_band"] = bool(b["output_band"][0] <= y <= b["output_band"][1])
            row["in_gap"] = bool(b["gap_band"][0] <= y <= b["gap_band"][1])
            row["status"] = "out of band" if not row["in_band"] else "counted"
            if row["in_band"]:
                if not both_settled:
                    open_band = False     # nothing above the first unsettled comparison counts
                if open_band:
                    row["counted"] = True
                    row["met"] = bool(lo >= t["RATIO_MIN"] and hi <= t["RATIO_MAX"])
                    row["straddles"] = bool(lo < t["RATIO_MIN"] < hi or lo < t["RATIO_MAX"] < hi)
                    one["counted"] += 1
                    one["gap_counted"] += int(row["in_gap"])
                    one["reach"] = y
                else:
                    row["status"] = "not settled, not counted"
            if len(b["horizons"]) > 1:
                sx = np.array([_reps(g("push", r, b["horizons"][0][0]), "throughput").mean() for r in rates])
                sv = np.array([_reps(g("push", r, b["horizons"][0][0]), "floor_wip").mean() for r in rates])
                sr = g("conwip", w, b["horizons"][0][0])
                sy = float(_reps(sr, "throughput").mean())
                if sx.min() < sy < sx.max():
                    row["ratio_game_horizon"] = float(_reps(sr, "floor_wip").mean()) / equal_output_wip(sy, sx, sv, plant_cap)
        for r in [_rate(r) for r in b["report_only_rates"]]:
            for hz, _ in b["horizons"]:
                rec = g("push", r, hz)
                one["boundary"].append({"rate": r, "horizon": hz, "output": float(_reps(rec, "throughput").mean()),
                                        "floor_wip_level_depends_on_horizon": float(_reps(rec, "floor_wip").mean()),
                                        "floor_growth": float(_reps(rec, "floor_growth").mean())})
    counted = [row for one in res["hand_offs"].values() for row in one["caps"] if row["counted"]]
    enough = all(one["counted"] >= t["MIN_COUNTED"] for one in res["hand_offs"].values())
    res["straddles"] = any(row.get("straddles") for row in counted)
    res["gap_closed"] = {h: bool(one["gap_counted"]) for h, one in res["hand_offs"].items()}
    res["met"] = bool(not res["missing"] and not res["model_checks"] and enough and all(row["met"] for row in counted))
    return res


def _integrity(cfg, records):
    """Problems with the records as a set. Any problem fails both tests."""
    out = []
    for r in records:
        if r.get("seed") != cfg["seed"]:
            out.append(f"{r.get('cell')}: seed {r.get('seed')} is not the test seed")
        if r.get("replications") != cfg["replications"]:
            out.append(f"{r.get('cell')}: replication count differs from the file")
        if len(r.get("rep_values", {}).get("throughput", [])) != r.get("replications"):
            out.append(f"{r.get('cell')}: per replication values do not match the replication count")
    return out[:10] + ([f"... and {len(out) - 10} more"] if len(out) > 10 else [])


def verdicts(cfg, records):
    idx = _index(records)
    problems = _integrity(cfg, records)
    a, b = verdict_a(cfg, idx), verdict_b(cfg, idx)
    return {"integrity": problems, "test_a": a, "test_b": b, "a_met": bool(a["met"] and not problems),
            "b_met": bool(b["met"] and not problems), "straddles": {"A": a["straddles"], "B": b["straddles"]},
            "note": "A straddling test is not met. These tests have no rerun."}


# ----------------------------------------------------------------------------------------------------------
# The approval guard, the same approach as probe/gate_sweeps.py
# ----------------------------------------------------------------------------------------------------------

def _git(args, cwd):
    return subprocess.run(["git", *args], cwd=cwd, capture_output=True, check=False)


def doc_body(text):
    """What the approval covers: the doc above the results marker, without the status line."""
    return STATUS_LINE.sub("", text.split(RESULTS_MARKER, 1)[0], count=1).encode("utf-8")


def approval_hash(doc_text, tests_bytes, code_bytes):
    h = hashlib.sha256()
    for part in (doc_body(doc_text), tests_bytes, *code_bytes):
        h.update(str(len(part)).encode() + b"\n" + part)
    return h.hexdigest()[:16]


def approval_problem(doc=None, tests=None, code=None):
    """None when the tests are approved, otherwise why not. Fails closed, and checks with git and not the working files:
    the committed doc holds exactly one positive approval line and no draft marker, the committed doc body, numbers and
    code have that hash, and none has an uncommitted change. The guard cannot tell who wrote the line. Only Sagar adds it."""
    doc = os.path.abspath(doc or DOC_PATH)
    tests = os.path.abspath(tests or TESTS_PATH)
    code = [os.path.abspath(p) for p in code] if code is not None else [os.path.join(HERE, n) for n in CODE_FILES]
    try:
        paths = [doc, tests, *code]
        shown = {}
        for path in paths:
            if not os.path.isfile(path):
                return f"{path} cannot be read"
            r = _git(["show", f"HEAD:./{os.path.basename(path)}"], os.path.dirname(path))
            if r.returncode != 0:
                return f"git cannot show a committed copy of {os.path.basename(path)}, so it is not approved"
            shown[path] = r.stdout
        text = shown[doc].decode("utf-8")
        above = text.split(RESULTS_MARKER, 1)[0]
        if DRAFT_MARKER in above:
            return "the committed doc still says it awaits Sagar's approval"
        found = APPROVED_LINE.findall(above)
        if len(found) != 1:
            return "the committed doc has no single positive approval line from Sagar"
        if approval_hash(text, shown[tests], [shown[p] for p in code]) != found[0][1]:
            return "the approval line's hash is not the hash of the committed doc body, numbers and code"
        st = _git(["status", "--porcelain", "--untracked-files=all", "--", *paths], os.path.dirname(doc))
        if st.returncode != 0:
            return "git cannot report the state of the approved files"
        if st.stdout.strip():
            return "the doc, the numbers or the code has uncommitted changes since the approval"
    except (OSError, UnicodeDecodeError, subprocess.SubprocessError) as exc:
        return f"the approval could not be checked ({exc})"
    return None


def current_approval_hash():
    with open(DOC_PATH, encoding="utf-8") as fh:
        text = fh.read()
    with open(TESTS_PATH, "rb") as fh:
        tests = fh.read()
    code = []
    for name in CODE_FILES:
        with open(os.path.join(HERE, name), "rb") as fh:
            code.append(fh.read())
    return approval_hash(text, tests, code)


def approval_line(today=None):
    return (f"**Status: APPROVED by Sagar on {today or datetime.date.today().isoformat()}, "
            f"guard rail files sha256 {current_approval_hash()}**")


# ----------------------------------------------------------------------------------------------------------
# Numbers the doc quotes
# ----------------------------------------------------------------------------------------------------------

def _pct(x):
    return f"{x * 100:.0f}%"


def _signed(x):
    return "no change" if x == 0 else f"{'plus' if x > 0 else 'minus'} {abs(x) * 100:.1f}%"


def numbers_table(cfg):
    rows = []

    def walk(prefix, node):
        for k, v in node.items():
            if k == "_readme":
                continue
            name = f"{prefix}{k}"
            if isinstance(v, dict):
                walk(name + ".", v)
            elif isinstance(v, list):
                rows.append((name, ", ".join(str(x) if not isinstance(x, list) else f"{x[0]} with warm up {x[1]}" for x in v)))
            else:
                rows.append((name, str(v)))
    walk("", cfg)
    return "\n".join(["| Name in guard_rail_tests.json | Value |", "| --- | --- |"] + [f"| {a} | {b} |" for a, b in rows])


def pairs_table(cfg):
    lines = ["| Hand off | Nominal error | Cards after rounding | Real card error | Rate at the same nominal error | Rate above capacity? |",
             "| --- | --- | --- | --- | --- | --- |"]
    for h in cfg["hand_offs"]:
        for r in a_plan(cfg, h)["card_rows"]:
            lines.append(f"| {h.capitalize()} | {_signed(r['nominal'])} | {r['cap']}{' (unchanged)' if r['cap_unchanged'] else ''} | "
                         f"{_signed(r['real_card_error'])} | {r['rate']} | {'Yes, subtraction' if r['rate_floods'] else 'No, measured'} |")
    lines += ["", "| Hand off | Side | Card step | Real card error | Rate step | Rate error | Measured | Arithmetic |",
              "| --- | --- | --- | --- | --- | --- | --- | --- |"]
    for h in cfg["hand_offs"]:
        p = a_plan(cfg, h)
        for q in p["low_pairs"]:
            lines.append(f"| {h.capitalize()} | Low, decides | {p['reference_cap']} to {q['cap']} | {_signed(q['real_error'])} | "
                         f"{p['reference_rate']} to {q['rate']} | {_signed(q['real_error'])} | Cap output | Rate output (A9) |")
        q = p["high_pair"]
        lines.append(f"| {h.capitalize()} | High, decides | {p['reference_cap']} to {q['cap']} | {_signed(q['real_error'])} | "
                     f"{p['reference_rate']} to {q['rate']} | {_signed(q['rate_error'])} | Rate floor WIP | Cap floor WIP (equals the cap) |")
    return "\n".join(lines)


def prose_values(cfg):
    a, b = cfg["test_a"], cfg["test_b"]
    ta, tb = a["thresholds"], b["thresholds"]
    hz = dict(b["horizons"])
    return {
        "seed": str(cfg["seed"]), "reps": str(cfg["replications"]), "resamples": f"{cfg['bootstrap_resamples']:,}",
        "orders": str(cfg["plant"]["order_rate"]), "ref_rate": str(a["reference_rate"]),
        "ref_cap_literal": str(a["reference_cap"]["literal"]), "ref_cap_none": str(a["reference_cap"]["none"]),
        "errors": ", ".join(_pct(e) for e in a["errors"]), "output_share": str(ta["OUTPUT_SHARE_MAX"]),
        "wip_share": str(ta["WIP_SHARE_MAX"]), "high_rate": str(_rate(a["reference_rate"] * (1 + a["high_side_rate_error"]))),
        "high_error": _pct(a["high_side_rate_error"]), "a_horizon": f"{a['horizon']:,}", "a_warmup": f"{a['warmup']:,}",
        "rate_first": str(b["rates"][0]), "rate_last": str(b["rates"][-1]), "cap_first": str(b["caps"][0]),
        "cap_last": str(b["caps"][-1]), "band_low": str(b["output_band"][0]), "band_high": str(b["output_band"][1]),
        "gap_low": str(b["gap_band"][0]), "gap_high": str(b["gap_band"][1]), "ratio_min": str(tb["RATIO_MIN"]),
        "ratio_max": str(tb["RATIO_MAX"]), "settle": str(tb["SETTLE_RATIO_MAX"]), "growth": str(tb["FLOOR_GROWTH_MAX"]),
        "min_counted": str(tb["MIN_COUNTED"]), "long": f"{b['decide_horizon']:,}", "long_warmup": f"{hz[b['decide_horizon']]:,}",
        "short": f"{b['settle_against_horizon']:,}", "game": f"{b['horizons'][0][0]:,}",
        "extra_caps": ", ".join(str(c) for c in b["caps"] if c > 20), "boundary": " and ".join(str(r) for r in b["report_only_rates"]),
    }


def numbers_hash(path=TESTS_PATH):
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()[:16]


def _replace_between(text, start, end, body):
    head, rest = text.split(start, 1)
    _, tail = rest.split(end, 1)
    return f"{head}{start}\n{body}\n{end}{tail}"


def refreshed_doc(text, cfg):
    text = _replace_between(text, NUMBERS_START, NUMBERS_END, numbers_table(cfg))
    text = _replace_between(text, PAIRS_START, PAIRS_END, pairs_table(cfg))
    values = prose_values(cfg)
    return PROSE_NUMBER.sub(lambda m: f"<!--n:{m.group(1)}-->{values[m.group(1)]}<!--/n-->", text)


def doc_is_stale(cfg, path=DOC_PATH):
    with open(path, encoding="utf-8") as fh:
        text = fh.read()
    return refreshed_doc(text, cfg) != text


def prose_problem(path=DOC_PATH, tests=TESTS_PATH):
    """Sentences argue from the numbers, so a changed number needs a declared rereading before approval."""
    with open(path, encoding="utf-8") as fh:
        found = PROSE_FOR.findall(fh.read())
    if len(found) != 1:
        return "the doc has no single line saying which numbers its sentences were written for"
    if found[0] != numbers_hash(tests):
        return "the numbers changed since the doc's sentences were written"
    return None


def mark_reworded(path=DOC_PATH):
    with open(path, encoding="utf-8") as fh:
        text = fh.read()
    with open(path, "w", encoding="utf-8") as fh:
        fh.write(PROSE_FOR.sub(f"<!-- prose written for numbers sha256 {numbers_hash()} -->", text, count=1))


def _refuse(msg):
    print("Refused:", msg, file=sys.stderr)
    sys.exit(2)


def report_problem(cfg, out, pending=None):
    """A reason to refuse a report run, or None."""
    why = approval_problem() if pending is None else pending
    if why:
        return why
    if cfg["seed"] == GATE_SEED:
        return "the test seed is the gate's seed"
    if os.path.exists(out):
        return f"{out} already exists, and a report run never overwrites earlier results"
    return None


def main(argv=None):
    ap = argparse.ArgumentParser(description="Guard rail tests. See the module docstring.")
    ap.add_argument("--list", action="store_true", help="list the cell counts, with no outcomes")
    ap.add_argument("--numbers", action="store_true", help="print the numbers, or with --write refresh the doc")
    ap.add_argument("--write", action="store_true")
    ap.add_argument("--reworded", action="store_true", help="with --numbers: record that the sentences were reread")
    ap.add_argument("--approval-line", action="store_true", help="print the line Sagar pastes into the doc to approve")
    ap.add_argument("--test", choices=("a", "b", "all"))
    ap.add_argument("--mode", choices=("smoke", "report"), default="smoke")
    ap.add_argument("--out", help="report mode only")
    a = ap.parse_args(argv)
    cfg = load_tests()
    if a.numbers:
        if a.reworded:
            mark_reworded()
            print("recorded")
        elif a.write:
            with open(DOC_PATH, encoding="utf-8") as fh:
                text = fh.read()
            with open(DOC_PATH, "w", encoding="utf-8") as fh:
                fh.write(refreshed_doc(text, cfg))
            print("doc refreshed")
        else:
            print(numbers_table(cfg))
        return
    if a.approval_line:
        if doc_is_stale(cfg):
            _refuse("the doc's numbers differ from the file. Run --numbers --write and read the doc again first")
        why = prose_problem()
        if why:
            _refuse(why + ". Reread and reword the doc, then run --numbers --reworded")
        print(approval_line())
        return
    if a.list:
        for which, name in (("a", "Test A"), ("b", "Test B")):
            print(f"{name}: {len(cells_of(cfg, which))} cells, both hand off values")
        return
    if not a.test:
        _refuse("name a test with --test, or use --list")
    cells = cells_of(cfg, a.test)
    cache = {}
    if a.mode == "smoke":
        if a.out:
            _refuse("a smoke run writes no file")
        step = max(1, len(cells) // SMOKE_CELLS)
        for c in cells[::step][:SMOKE_CELLS]:
            run_cell(cfg, c[:4] + (SMOKE_HORIZON, SMOKE_WARMUP), SMOKE_SEED, SMOKE_REPS, cache)
            print(f"ok {cell_name(c)}")     # no numbers in smoke mode
        return
    out = a.out or RESULTS_PATH
    why = report_problem(cfg, out)
    if why:
        _refuse(why)
    records = [run_cell(cfg, c, cfg["seed"], cfg["replications"], cache) for c in cells]
    r = _git(["rev-parse", "HEAD"], HERE)
    payload = {"command": "python3 probe/guard_rail_sweeps.py " + " ".join(argv if argv is not None else sys.argv[1:]),
               "seed": cfg["seed"], "replications": cfg["replications"],
               "generated_utc": datetime.datetime.now(datetime.timezone.utc).isoformat(timespec="seconds"),
               "commit": r.stdout.decode().strip() if r.returncode == 0 else None, "approval_hash": current_approval_hash(),
               "cells": records}
    if a.test == "all":
        payload["verdicts"] = verdicts(cfg, records)
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    with open(out, "x", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=1)
    print("wrote", out)


if __name__ == "__main__":
    main()
