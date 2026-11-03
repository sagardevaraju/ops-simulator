"""Checks for probe/guard_rail_sweeps.py, written as plain asserts.

Run:  python3 probe/test_guard_rail.py     (prints PASS or FAIL per check, exits 1 on any failure)

The verdict code runs only on made up records built in this file, whose numbers are invented to pass or to break one
thing at a time. They say nothing about the plant. The simulator is blocked while those checks run, so no check here can
compute a real cell. The only simulation in this file is the smoke run, which uses a throwaway seed and prints no number.
"""
import contextlib
import copy
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import traceback
import zlib

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import guard_rail_sweeps as gs  # noqa: E402

REAL = gs.load_tests()

# The verdict checks run on these fixed numbers, not on the real file, so a choice Sagar makes there cannot break them.
FIXED = {
    "seed": 11, "bootstrap_seed": 12, "bootstrap_resamples": 400, "replications": 40,
    "plant": {"stations": 3, "capacity": 0.8, "order_rate": 0.9, "order_pattern": "steady", "release_pattern": "even"},
    "hand_offs": ["literal", "none"],
    "checks": {"HELD_MIN": 0.99, "CAP_FLOOR_TOLERANCE": 0.01, "A9_TOLERANCE": 0.005, "A2_TOLERANCE": 0.005},
    "test_a": {"horizon": 5000, "warmup": 1000,
               "references": [{"name": "near_capacity", "rate": 0.745, "cap": {"literal": 10, "none": 7}, "role": "decides"},
                              {"name": "further_out", "rate": 0.62, "cap": {"literal": 5, "none": 3}, "role": "condition"}],
               "errors": [0.05, 0.1, 0.2], "high_side_rate_error": 0.05,
               "thresholds": {"OUTPUT_SHARE_MAX": 0.25, "WIP_SHARE_MAX": 0.5}},
    "test_b": {"rates": [0.4, 0.5, 0.6, 0.65, 0.651, 0.7, 0.72, 0.745, 0.76, 0.77, 0.78, 0.78225, 0.79, 0.795],
               "report_only_rates": [0.8, 0.85], "caps": [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 12, 14, 16, 20, 24, 28, 40, 60],
               "horizons": [[5000, 1000], [20000, 4000], [40000, 8000]], "decide_horizon": 40000,
               "settle_against_horizon": 20000, "output_band": [0.6, 0.79], "gap_band": [0.7652, 0.8],
               "thresholds": {"RATIO_MIN": 0.9, "RATIO_MAX": 1.0, "REACH_MIN_FOR_GAME_CLAIM": 0.7617, "SETTLE_RATIO_MAX": 1.03, "FLOOR_GROWTH_MAX": 0.001,
                              "MIN_COUNTED": 5}},
}
SHAPE = {"literal": 0.667, "none": 0.4}    # invented curve shape: output = 0.8 W / (W + a)
MADE_UP_RATIO = 0.93                       # the invented push WIP makes the cap sit at this ratio


def fake_cap_output(w, h):
    return 0.8 * w / (w + SHAPE[h])


def fake_push_wip(r, h):
    return SHAPE[h] * r / (0.8 - r) / MADE_UP_RATIO


def _rec(cfg, test, h, method, value, hz, wu, th, wip, growth=0.0, held=1.0, rng=None, spread=1e-4):
    n = cfg["replications"]
    rng = rng or np.random.default_rng(zlib.crc32(f"{test}|{h}|{method}|{value}|{hz}".encode()))
    noise = rng.normal(0, 1, n)
    noise = (noise - noise.mean()) / noise.std(ddof=0)
    vals = {"throughput": th + spread * noise, "floor_wip": np.full(n, float(wip)) if method == "conwip" else wip + 50 * spread * noise,
            "floor_growth": growth + spread * noise, "backlog_growth": np.full(n, 0.1), "customer_wait": np.full(n, 100.0),
            "held_fraction": np.full(n, float(held))}
    return {"test": test, "cell": f"{test}|{h}|{method}={value}|horizon={hz}", "hand_off": h, "method": method, "value": value,
            "horizon": hz, "warmup": wu, "seed": cfg["seed"], "replications": n, "metrics": {}, "flags": {},
            "rep_values": {k: [float(x) for x in v] for k, v in vals.items()}}


def world(cfg=FIXED, edit=None):
    """Made up records for every cell, in a world built so both tests pass. edit(test, h, method, value, hz, fields)
    can change the invented fields of one cell, or return False to leave the cell out."""
    out = []
    for test, h, method, value, hz, wu in gs.cells_of(cfg):
        if method == "conwip":
            f = dict(th=fake_cap_output(value, h), wip=float(value), growth=0.0)
        elif value >= cfg["plant"]["capacity"]:
            f = dict(th=0.7929, wip=500.0, growth=value - 0.7929)
        else:
            f = dict(th=value, wip=fake_push_wip(value, h), growth=0.0)
        if edit and edit(test, h, method, value, hz, f) is False:
            continue
        out.append(_rec(cfg, test, h, method, value, hz, wu, **f))
    return out


@contextlib.contextmanager
def no_simulator():
    """Blocks the simulator, so a verdict check cannot compute a real cell by accident."""
    real = gs.simulate

    def blocked(*a, **k):
        raise AssertionError("a verdict check tried to simulate")
    gs.simulate = blocked
    try:
        yield
    finally:
        gs.simulate = real


def run(records, cfg=FIXED):
    with no_simulator():
        return gs.verdicts(cfg, records)


def near(v):
    return v["test_a"]["references"]["near_capacity"]["hand_offs"]


def test_a_world_built_to_pass_passes_both_tests():
    v = run(world())
    assert v["a_met"] and v["b_met"], (v["test_a"]["model_checks"], v["test_b"]["model_checks"])
    assert v["game_claim_allowed"] and v["clauses"]["low_side_output"]["state"] == "replicated on a new seed"
    assert not v["integrity"] and not v["straddles"]["A"] and not v["straddles"]["B"]


def test_hand_derived_card_plan():
    # by hand: 10 x 0.95 = 9.5 rounds up to 10, 10 x 1.05 = 10.5 to 11, 7 x 0.95 = 6.65 and 7 x 1.05 = 7.35 to 7,
    # 7 x 0.8 = 5.6 and 7 x 0.9 = 6.3 to 6, 7 x 1.1 = 7.7 and 7 x 1.2 = 8.4 to 8
    lit = {round(r["nominal"], 2): r["cap"] for r in gs.a_plan(FIXED, "literal")["card_rows"]}
    non = {round(r["nominal"], 2): r["cap"] for r in gs.a_plan(FIXED, "none")["card_rows"]}
    assert lit == {-0.05: 10, 0.05: 11, -0.1: 9, 0.1: 11, -0.2: 8, 0.2: 12}, lit
    assert non == {-0.05: 7, 0.05: 7, -0.1: 6, 0.1: 8, -0.2: 6, 0.2: 8}, non


def test_decisive_pairs_are_real_steps_of_equal_size_and_never_floods():
    for h in FIXED["hand_offs"]:
        p = gs.a_plan(FIXED, h)
        for q in p["low_pairs"]:
            assert q["cap"] != p["reference_cap"], "an unchanged cap is arithmetic and cannot decide"
            assert abs(q["rate"] / p["reference_rate"] - q["cap"] / p["reference_cap"]) < 1e-5, "the rate error must equal the real card error"
        q = p["high_pair"]
        assert q["rate"] < FIXED["plant"]["capacity"], "the high side rate must be a measured cell, not a flood"
        assert q["real_error"] >= q["rate_error"], "the card step may not be smaller than the rate step"
    assert [q["cap"] for q in gs.a_plan(FIXED, "literal")["low_pairs"]] == [9, 8]
    assert [q["cap"] for q in gs.a_plan(FIXED, "none")["low_pairs"]] == [6]


def test_a_hand_worked_output_share():
    # by hand, in the invented world: rate 0.745 to 0.596 loses 20% and cap 10 to 8 loses
    # 1 - (8 / 8.667) / (10 / 10.667) = 1.54%, so the share is 0.077
    v = run(world())
    row = [x for x in near(v)["literal"]["low"] if "cap 10 to 8" in x["cell"]][0]
    assert abs(row["estimate"] - 0.0772) < 0.001, row["estimate"]


def test_a_fails_when_a_card_error_costs_too_much_output():
    def edit(test, h, method, value, hz, f):
        if test == "A" and h == "literal" and method == "conwip" and value == 8:
            f["th"] = fake_cap_output(10, h) * 0.9     # 10% lost on a 20% error, share 0.5 against 0.25
    v = run(world(edit=edit))
    assert not v["a_met"] and v["b_met"]


def test_a_needs_both_hand_off_values():
    def edit(test, h, method, value, hz, f):
        if test == "A" and h == "none" and method == "conwip" and value == 6:
            f["th"] = fake_cap_output(7, h) * 0.9
    v = run(world(edit=edit))
    assert not v["a_met"]
    assert all(x["met"] for x in near(v)["literal"]["low"]), "literal alone still holds"


def test_a_fails_when_a_rate_error_adds_little_floor_wip():
    def edit(test, h, method, value, hz, f):
        if test == "A" and h == "literal" and method == "push" and value == 0.78225:
            f["wip"] = fake_push_wip(0.745, h) + 1.0    # the rate step adds 1 job, the card step 1: share 1 against 0.5
    v = run(world(edit=edit))
    assert not v["a_met"] and not near(v)["literal"]["high"]["met"]


def test_a_rate_step_that_lowers_wip_cannot_pass():
    def edit(test, h, method, value, hz, f):
        if test == "A" and h == "literal" and method == "push" and value == 0.78225:
            f["wip"] = fake_push_wip(0.745, h) - 1.0
    assert not run(world(edit=edit))["a_met"]


def test_a_flood_cells_cannot_rescue_the_claim():
    # the flood cell looks huge, which is arithmetic. With the measured high side cell broken the test must still fail.
    def edit(test, h, method, value, hz, f):
        if test == "A" and method == "push":
            if value > 0.8:
                f["wip"] = 100000.0
            elif value == 0.78225:
                f["wip"] = fake_push_wip(0.745, h)
    assert not run(world(edit=edit))["a_met"]


def test_a_uses_arithmetic_labels_honestly():
    v = run(world())
    for one in near(v).values():
        for row in one["table"]:
            assert row["counted"] is False, "the nominal table is reported and decides nothing"
            if row["rate"] >= 0.8:
                assert row["rate_wip"] is None and "subtraction" in row["evidence"], "a flood's level is not reported as measured"
        for x in one["low"]:
            assert x["measured"] == "cap output" and "A9" in x["arithmetic"]
        assert one["high"]["measured"] == "push floor WIP"


def test_a_straddle_is_flagged_and_not_met():
    cfg, records = FIXED, world()
    n = cfg["replications"]
    # invent a noisy cap 8 whose loss share has its interval across the threshold
    target = fake_cap_output(10, "literal") * (1 - 0.05)
    for r in records:
        if r["test"] == "A" and r["hand_off"] == "literal" and r["method"] == "conwip" and r["value"] == 8:
            z = np.random.default_rng(5).normal(0, 1, n)
            r["rep_values"]["throughput"] = [float(x) for x in target + 0.04 * (z - z.mean())]
    v = run(records)
    assert v["straddles"]["A"] and not v["a_met"]


def test_a_broken_accounting_voids_the_verdict():
    def a9(test, h, method, value, hz, f):
        if test == "A" and method == "push" and value == 0.596:
            f["th"] = 0.65
    def a2(test, h, method, value, hz, f):
        if test == "A" and method == "push" and value == 0.894:
            f["growth"] = 0.5
    def floor(test, h, method, value, hz, f):
        if test == "A" and method == "conwip" and value == 9:
            f["wip"] = 9.5
    def held(test, h, method, value, hz, f):
        if test == "A" and method == "conwip" and value == 9:
            f["held"] = 0.5
    for edit in (a9, a2, floor, held):
        v = run(world(edit=edit))
        assert not v["a_met"] and v["test_a"]["model_checks"], edit.__name__


def test_missing_cell_fails():
    a = run(world(edit=lambda t, h, m, val, hz, f: not (t == "A" and m == "push" and val == 0.78225)))
    assert not a["a_met"] and a["test_a"]["missing"]
    b = run(world(edit=lambda t, h, m, val, hz, f: not (t == "B" and m == "conwip" and val == 10 and hz == 40000)))
    assert not b["b_met"] and b["test_b"]["missing"]


def test_wrong_seed_or_replications_fail():
    records = world()
    records[0]["seed"] = 99
    v = run(records)
    assert v["integrity"] and not v["a_met"] and not v["b_met"]
    records = world()
    records[3]["rep_values"]["throughput"] = records[3]["rep_values"]["throughput"][:5]
    assert run(records)["integrity"]


def test_b_interpolation_by_hand():
    # by hand: with capacity 0.8, cells at x = 0.6 and x = 0.7 have 1 / (0.8 - x) = 5 and 10. At y = 0.68 it is
    # 1 / 0.12 = 8.333, which is (8.333 - 5) / 5 = 2 / 3 of the way, so the WIP is 2 + 6 x 2 / 3 = 6
    wip = gs.equal_output_wip(0.68, [0.6, 0.7], [2.0, 8.0], 0.8)
    assert abs(wip - (2.0 + 6.0 * 2 / 3)) < 1e-9, wip
    # linear form: 0.68 is 80% of the way
    assert abs(gs.equal_output_wip(0.68, [0.6, 0.7], [2.0, 8.0], 0.8, "linear") - 6.8) < 1e-9
    # unsorted cells give the same answer
    assert abs(gs.equal_output_wip(0.68, [0.7, 0.6], [8.0, 2.0], 0.8) - (2.0 + 6.0 * 2 / 3)) < 1e-9


def test_b_recovers_the_invented_ratio():
    v = run(world())
    rows = [r for r in v["test_b"]["hand_offs"]["literal"]["caps"] if r["counted"]]
    assert len(rows) >= 5
    for r in rows:
        assert abs(r["ratio"] - MADE_UP_RATIO) < 0.02, (r["cap"], r["ratio"])


def _scale_push(factor, low=0.0, high=1.0, hand="literal"):
    def edit(test, h, method, value, hz, f):
        if test == "B" and h == hand and method == "push" and low <= value <= high and value < 0.8:
            f["wip"] *= factor
    return edit


def test_b_fails_when_the_cap_leads_by_too_much():
    v = run(world(edit=_scale_push(0.93 / 0.75)))     # cap over push reads 0.75, below the lower bound
    assert not v["not_a_saving_met"] and v["same_curve_met"] and not v["game_claim_allowed"]
    assert v["clauses"]["not_a_wip_saving"]["state"] == "failed its test"


def test_b_fails_when_the_cap_trails_push():
    v = run(world(edit=_scale_push(0.93 / 1.08)))     # cap over push reads 1.08, above the upper bound
    assert v["not_a_saving_met"] and not v["same_curve_met"], "a ratio at or above 1 does not fail the first sentence"


def test_b_needs_both_hand_off_values():
    v = run(world(edit=_scale_push(0.93 / 1.08, hand="none")))
    assert not v["b_met"] and v["test_b"]["same_curve_failed_under"] == ["none"]
    assert v["clauses"]["same_curve"]["state"] == "failed its test"


def test_b_straddle_is_flagged_and_not_met():
    records = world()
    for r in records:
        if r["test"] == "B" and r["hand_off"] == "literal" and r["method"] == "push" and r["value"] < 0.8:
            z = np.random.default_rng(int(r["value"] * 1000)).normal(0, 1, FIXED["replications"])
            m = fake_push_wip(r["value"], "literal") * 0.93 / 0.905      # the ratio sits near 0.905, with wide noise
            r["rep_values"]["floor_wip"] = [float(x) for x in m * (1 + 0.1 * (z - z.mean()))]
    v = run(records)
    assert v["test_b"]["not_a_saving_straddles"] and not v["not_a_saving_met"]


def test_b_short_reach_blocks_any_game_claim():
    def edit(test, h, method, value, hz, f):
        if test == "B" and method == "push" and 0.745 <= value < 0.8 and hz == 40000:
            f["growth"] = 0.01
    cfg = copy.deepcopy(FIXED)
    cfg["test_b"]["thresholds"]["MIN_COUNTED"] = 2
    v = run(world(cfg, edit=edit), cfg)
    assert v["not_a_saving_met"] and not v["game_claim_allowed"]


def test_b_too_few_counted_is_named():
    def edit(test, h, method, value, hz, f):
        if test == "B" and method == "push" and value < 0.8 and hz == 40000:
            f["growth"] = 0.01
    v = run(world(edit=edit))
    assert set(v["test_b"]["too_few_counted"]) == {"literal", "none"} and not v["same_curve_met"]


def test_integrity_failure_voids_every_clause():
    records = world()
    records[0]["warmup"] = 1
    v = run(records)
    assert v["integrity"] and not v["a_met"] and not v["b_met"] and not v["game_claim_allowed"]
    for name in ("low_side_output", "high_side_wip", "not_a_wip_saving", "same_curve"):
        assert v["clauses"][name]["state"] == "void, integrity failure", name
        assert v["clauses"][name]["evidence"], name


def test_every_state_keeps_a_label_on_every_clause():
    for records in (world(), world(edit=_scale_push(0.93 / 0.75))):
        for name, c in run(records)["clauses"].items():
            if name != "approval_form":
                assert c["state"] and c["evidence"], name
    v = run(world())
    assert "arithmetic" in v["clauses"]["flood"]["evidence"]
    assert v["clauses"]["panel_charts"]["state"] == "exploratory", "a pass does not lift the panel's label"


def test_second_reference_sets_the_condition_and_decides_no_clause():
    def edit(test, h, method, value, hz, f):
        if test == "A" and h == "literal" and method == "conwip" and value == 4:
            f["th"] = fake_cap_output(5, h) * 0.85   # 15% lost on a 20% error, share 0.75
    v = run(world(edit=edit))
    assert v["a_met"] and not v["test_a"]["condition_further_out_met"]
    assert v["clauses"]["condition_around_output_0_75"]["state"] == "rail did not meet its bars further out"


def test_high_row_reports_output_gained_beside_wip_added():
    row = near(run(world()))["literal"]["high"]
    for k in ("wip_added_cap", "wip_added_rate", "output_gained_cap", "output_gained_rate"):
        assert k in row, k
    assert abs(row["wip_added_cap"] - 1) < 1e-9, "one card adds one job, by arithmetic"


def test_high_side_rate_is_labeled_if_test_b_calls_it_unsettled():
    def edit(test, h, method, value, hz, f):
        if test == "B" and method == "push" and value == 0.78225 and hz == 20000:
            f["wip"] *= 0.8
    row = near(run(world(edit=edit)))["literal"]["high"]
    assert row["rate_settled_by_test_b"] is False and "not settled" in row["rate_label"]
    assert near(run(world()))["literal"]["high"]["rate_settled_by_test_b"] is True


def test_verdicts_run_on_the_real_file_with_invented_records():
    v = run(world(REAL), REAL)
    assert not v["integrity"], v["integrity"]
    assert not v["test_a"]["missing"] and not v["test_b"]["missing"]
    assert not v["test_a"]["model_checks"] and not v["test_b"]["model_checks"], (v["test_a"]["model_checks"][:3], v["test_b"]["model_checks"][:3])
    assert v["a_met"], "the invented world is built to pass at the first reference"
    assert set(v["clauses"]) >= {"low_side_output", "high_side_wip", "flood", "not_a_wip_saving", "same_curve"}


def test_records_with_a_wrong_warmup_or_an_unknown_cell_are_rejected():
    records = world()
    records[5]["warmup"] = 999
    assert any("warm up" in p for p in run(records)["integrity"])
    records = world()
    records.append(dict(records[0], value=123, cell="x"))
    assert any("not in the file" in p for p in run(records)["integrity"])


def test_a_file_with_one_hand_off_is_refused():
    c = copy.deepcopy(REAL)
    c["hand_offs"] = ["literal"]
    assert any("both literal and none" in m for m in gs._inconsistent(c))


def test_b_not_settled_cells_do_not_count_and_nothing_above_them_counts():
    def edit(test, h, method, value, hz, f):
        if test == "B" and method == "push" and value == 0.78:
            if hz == 20000:
                f["wip"] *= 0.8      # the level is still climbing between horizons
    v = run(world(edit=edit))
    one = v["test_b"]["hand_offs"]["literal"]
    assert one["settled"][0.78]["settled"] is False
    assert v["b_met"], "cells below the first unsettled one still decide"
    assert one["reach"] is not None and one["reach"] < 0.78
    above = [r for r in one["caps"] if r.get("in_band") and r["output"] > 0.78]
    assert above and not any(r["counted"] for r in above)


def test_b_reports_a_gap_left_open():
    def edit(test, h, method, value, hz, f):
        if test == "B" and method == "push" and value >= 0.77 and value < 0.8 and hz == 40000:
            f["growth"] = 0.01    # still growing, so nothing here settled
    v = run(world(edit=edit))
    assert v["b_met"] and v["test_b"]["gap_closed"] == {"literal": False, "none": False}
    assert run(world())["test_b"]["gap_closed"] == {"literal": True, "none": True}


def test_b_too_few_counted_cells_fail():
    def edit(test, h, method, value, hz, f):
        if test == "B" and method == "push" and value < 0.8 and hz == 40000:
            f["growth"] = 0.01
    v = run(world(edit=edit))
    assert not v["b_met"]


def test_b_cap_outside_the_push_cells_is_not_compared():
    def edit(test, h, method, value, hz, f):
        if test == "B" and method == "conwip" and value == 1:
            f["th"] = 0.3     # below the slowest push cell
    v = run(world(edit=edit))
    low = [r for r in v["test_b"]["hand_offs"]["literal"]["caps"] if r["cap"] == 1][0]
    assert "ratio" not in low and low["status"] == "no push cell at this output", low


def test_b_boundary_rates_are_reported_and_never_interpolated():
    v = run(world())
    one = v["test_b"]["hand_offs"]["literal"]
    assert {(b["rate"], b["horizon"]) for b in one["boundary"]} >= {(0.8, 5000), (0.8, 40000), (0.85, 20000)}
    assert 0.8 not in one["settled"] and 0.85 not in one["settled"]


def test_load_refuses_the_gate_seed_and_nonsense():
    with tempfile.TemporaryDirectory() as d:
        for change, word in ((lambda c: c.update(seed=20261110), "gate's seed"),
                             (lambda c: c["plant"].update(order_rate=0.85), "order_rate"),
                             (lambda c: c["test_a"]["references"][0].update(rate=0.78), "high side rate"),
                             (lambda c: c["test_b"]["thresholds"].update(RATIO_MIN=1.2), "RATIO_MIN")):
            c = copy.deepcopy(REAL)
            change(c)
            p = os.path.join(d, "t.json")
            with open(p, "w", encoding="utf-8") as fh:
                json.dump(c, fh)
            try:
                gs.load_tests(p)
            except ValueError as exc:
                assert word in str(exc), exc
            else:
                raise AssertionError(f"not refused: {word}")


def test_real_file_seed_is_new():
    assert REAL["seed"] != gs.GATE_SEED and REAL["bootstrap_seed"] != gs.GATE_SEED
    assert gs.SMOKE_SEED != REAL["seed"], "smoke must never touch the test seed"


def test_real_file_builds_all_required_cells():
    b = REAL["test_b"]
    assert min(b["rates"]) == 0.4 and max(b["rates"]) == 0.795
    assert set(range(1, 21)) <= set(b["caps"])
    gap = [r for r in b["rates"] if b["gap_band"][0] <= r < b["gap_band"][1]]
    assert len(gap) >= 5, "Test B must fill the gap the report flagged"
    assert (5000, 1000) in {tuple(h) for h in b["horizons"]} and (40000, 8000) in {tuple(h) for h in b["horizons"]}
    assert b["thresholds"]["RATIO_MIN"] == 0.9 and b["thresholds"]["REACH_MIN_FOR_GAME_CLAIM"] == 0.7617
    a = REAL["test_a"]
    assert [r["rate"] for r in a["references"]] == [0.745, 0.62]
    assert a["errors"] == [0.05, 0.1, 0.2]
    assert gs.cells_of(REAL, "a") and gs.cells_of(REAL, "b")


def _temp_repo():
    d = tempfile.mkdtemp()
    subprocess.run(["git", "init", "-q", d], check=True)
    for k, v in (("user.email", "x@example.com"), ("user.name", "x")):
        subprocess.run(["git", "-C", d, "config", k, v], check=True)
    paths = {}
    for name, body in (("doc.md", "**Status: DRAFT, awaiting Sagar's approval**\n\nbody\n\n<!-- results:start -->\nresults\n"),
                       ("t.json", "{}\n"), ("a.py", "x = 1\n")):
        paths[name] = os.path.join(d, name)
        with open(paths[name], "w", encoding="utf-8") as fh:
            fh.write(body)
    return d, paths


def _commit(d):
    subprocess.run(["git", "-C", d, "add", "-A"], check=True)
    subprocess.run(["git", "-C", d, "commit", "-qm", "x"], check=True)


def test_guard_fails_closed_and_passes_only_on_a_committed_line():
    d, p = _temp_repo()
    try:
        args = dict(doc=p["doc.md"], tests=p["t.json"], code=[p["a.py"]])
        assert gs.approval_problem(**args), "nothing committed"
        _commit(d)
        assert "awaits" in gs.approval_problem(**args)
        text = open(p["doc.md"], encoding="utf-8").read().replace("**Status: DRAFT, awaiting Sagar's approval**", "**Status: fine**")
        open(p["doc.md"], "w", encoding="utf-8").write(text)
        _commit(d)
        assert "no single positive" in gs.approval_problem(**args), "deleting the draft marker approves nothing"
        h0 = gs.approval_hash(text, b"{}\n", [b"x = 1\n"])
        assumed = text.replace("**Status: fine**", f"**Status: ASSUMED under Sagar's instruction of 2026-10-31, not read by him, guard rail files sha256 {h0}**")
        open(p["doc.md"], "w", encoding="utf-8").write(assumed)
        _commit(d)
        assert gs.approval_problem(**args) is None, "the assumed form counts"
        assert gs.approval_form(p["doc.md"]) == gs.FORM_ASSUMED and "APPROVED" not in gs.FORM_ASSUMED
        h = gs.approval_hash(text, b"{}\n", [b"x = 1\n"])
        good = text.replace("**Status: fine**", f"**Status: APPROVED by Sagar on 2026-11-01, guard rail files sha256 {h}**")
        open(p["doc.md"], "w", encoding="utf-8").write(good)
        assert gs.approval_problem(**args), "an uncommitted line is not approval"
        _commit(d)
        assert gs.approval_problem(**args) is None
        assert gs.approval_form(p["doc.md"]) == gs.FORM_APPROVED
        open(p["a.py"], "w", encoding="utf-8").write("x = 2\n")
        assert "uncommitted" in gs.approval_problem(**args)
        _commit(d)
        assert "hash" in gs.approval_problem(**args), "a committed edit voids the approval"
        open(p["a.py"], "w", encoding="utf-8").write("x = 1\n")
        _commit(d)
        assert gs.approval_problem(**args) is None
        open(p["doc.md"], "a", encoding="utf-8").write("more results\n")
        _commit(d)
        assert gs.approval_problem(**args) is None, "text below the results marker does not void it"
        open(p["doc.md"], "w", encoding="utf-8").write(good.replace("body", "easier body"))
        _commit(d)
        assert "hash" in gs.approval_problem(**args)
    finally:
        shutil.rmtree(d)


def _main(argv):
    out, err = io.StringIO(), io.StringIO()
    code = 0
    with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
        try:
            gs.main(argv)
        except SystemExit as exc:
            code = exc.code
    return code, out.getvalue(), err.getvalue()


def test_report_mode_refuses_without_a_committed_approval():
    if gs.approval_problem() is None:
        return      # an approval line is committed, so the refusal no longer applies. The guard itself is tested above.
    real, suites = gs.simulate, gs.model_checks_problem

    def blocked(*a, **k):
        raise AssertionError("report mode went past the guard without approval")
    gs.simulate, gs.model_checks_problem = blocked, blocked
    try:
        code, stdout, err = _main(["--test", "all", "--mode", "report"])
    finally:
        gs.simulate, gs.model_checks_problem = real, suites
    assert code == 2 and "Refused" in err, (code, err)


def test_report_mode_allows_only_the_full_run_at_the_default_path():
    code, _, err = _main(["--test", "a", "--mode", "report"])
    assert code == 2 and "nothing less" in err
    code, _, err = _main(["--test", "all", "--mode", "report", "--out", "/tmp/x.json"])
    assert code == 2, "there is no --out"


def test_model_checks_are_a_condition_and_under_the_hash():
    assert set(gs.CHECK_SUITES) <= set(gs.CODE_FILES)
    assert {"gate_model.py", "gate_sweeps.py", "round_contract.py", "slide_rules.py", "recorded_tests.json"} <= set(gs.CODE_FILES)
    with open(gs.__file__, encoding="utf-8") as fh:
        assert "report_problem(cfg, RESULTS_PATH) or model_checks_problem()" in fh.read()


def test_report_mode_never_overwrites():
    with tempfile.NamedTemporaryFile() as fh:
        assert "never overwrites" in gs.report_problem(REAL, fh.name, pending="")
    assert gs.report_problem(REAL, "/nonexistent/x.json", pending="") is None
    assert gs.report_problem(REAL, "/nonexistent/x.json", pending="not yet") == "not yet"


def test_smoke_prints_no_numbers_and_writes_nothing():
    seen = []
    real = gs.simulate

    def spy(cfg, seed=0, reps=50, **k):
        seen.append((seed, reps, cfg.horizon))
        return real(cfg, seed=seed, reps=reps, **k)
    gs.simulate = spy
    try:
        code, stdout, err = _main(["--test", "all", "--mode", "smoke"])
    finally:
        gs.simulate = real
    assert code == 0, err
    lines = stdout.strip().splitlines()
    assert lines
    names = {gs.cell_name(c) for c in gs.cells_of(REAL)}
    for line in lines:
        assert line.startswith("ok ") and line[3:] in names, line      # only the cell's own settings in its name
    assert all(s == gs.SMOKE_SEED and r == gs.SMOKE_REPS and h == gs.SMOKE_HORIZON for s, r, h in seen), seen
    code, _, err = _main(["--test", "a", "--mode", "smoke", "--out", "/tmp/x.json"])
    assert code == 2, "there is no --out"


def test_the_cli_has_no_exploration_mode():
    code, _, _ = _main(["--test", "a", "--mode", "explore"])
    assert code == 2


def test_doc_matches_the_file_and_its_prose_was_written_for_these_numbers():
    assert os.path.isfile(gs.DOC_PATH)
    assert not gs.doc_is_stale(REAL), "run --numbers --write"
    assert gs.prose_problem() is None, gs.prose_problem()


def test_doc_refresh_changes_marked_numbers():
    with open(gs.DOC_PATH, encoding="utf-8") as fh:
        text = fh.read()
    c = copy.deepcopy(REAL)
    c["test_a"]["thresholds"]["OUTPUT_SHARE_MAX"] = 0.3
    assert gs.refreshed_doc(text, c) != text and "0.3" in gs.refreshed_doc(text, c)


def test_this_module_has_no_recorded_outcome():
    assert not os.path.exists(gs.RESULTS_PATH) or gs.approval_problem() is None, \
        "a result file exists without an approval"


def main():
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_") and callable(f)]
    bad = 0
    for name, fn in tests:
        try:
            fn()
            print(f"PASS {name}")
        except Exception:
            bad += 1
            print(f"FAIL {name}")
            traceback.print_exc()
    print(f"\n{len(tests) - bad} passed, {bad} failed")
    sys.exit(1 if bad else 0)


if __name__ == "__main__":
    main()
