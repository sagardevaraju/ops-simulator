"""Checks for probe/gate_model.py and probe/gate_sweeps.py, written as plain asserts.

Run:  python3 probe/test_gate_model.py       (prints PASS or FAIL per check, exits 1 on any failure)
  or: python3 -m pytest probe/test_gate_model.py   (if pytest is installed)

What each check stands on, since a passing test written by the same agent is weak evidence by itself:
  * hand traces and course numbers: W/6 and W/3 for CONWIP, 0.5 and 1.0 for the slide card counts, the raw time
    3 / p + 3 (literal) and 3 / p (none), the course's closed form CONWIP values, the course's profit table
  * the exact discrete queueing formula for a push line (derived in the test that uses it)
  * a second implementation: probe/round_contract.py, with random service injected, must give the same shipments
    round by round, and an explicit job by job simulation using queues of job numbers must give the same
    timestamps AND the same metrics (throughput, floor WIP, backlog, growth, cycle time, wait, unfinished orders)
  * published MurmurHash3 test vectors, and a golden key vector for the TypeScript engine (also reproduced in Node)
  * accounting identities asserted inside the engine every round, plus a check that those assertions fire
  * a mutation check: single line edits to gate_model.py (floor WIP counted from round 0, the measuring window chosen by
    release or arrival, a throughput denominator off by one, unfinished ages that skip floor jobs or run backward,
    backlog growth measured from round 0, wrong replanning, load or utilization from the wrong station, truncating
    round_cap, colliding streams, station and round swapped in the key) each fail at least one check below
Tolerances are stated next to each check. Two were set with a trial in view and are disclosed where they sit: the
five station push check (the earlier 6% tolerance was set after a trial) and the r = 0.9312 gap bounds.
"""
import json
import math
import os
import sys
import time
import traceback
from collections import deque

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gate_model as gm  # noqa: E402
import gate_sweeps as gs  # noqa: E402
import round_contract as rc  # noqa: E402
from gate_model import PPM, Config, simulate  # noqa: E402

# The hand derived checks below run on these fixed numbers, not on probe/recorded_tests.json, so a choice Sagar makes in
# that file cannot break them. They exercise the code, and the code reads whatever configure() gives it. The checks of
# the real file load it themselves. REAL_FILE keeps the real numbers for them.
REAL_FILE = gs.load_recorded()
REFERENCE = {
    "seed": 20261110, "replications": 200, "rerun_replications": 800, "horizon": 5000, "warmup": 1000,
    "bootstrap_resamples": 2000, "bootstrap_seed": 20261110,
    "thresholds": {"K": 4, "OUTPUT_FRACTION": 0.9, "BACKLOG_GROWTH_MAX": 0.005, "WIP_RATIO_MAX": 0.7, "OUTPUT_MATCH_MIN": 1.0,
                   "BINDING_MIN": 0.5, "CUSTOMER_RATIO_MIN": 1.1, "CAPTURE_MIN": 0.75, "BASELINE_GAP_MIN": 0.1},
    "cells": {"patterns": ["steady", "random"], "decides": "steady", "orders_stable": [0.9, 0.95], "orders_standing": 1.0,
              "errors_low_plan": [0.05, 0.1, 0.2], "errors_capture": [0.1, 0.2], "error_boundary": 0.0,
              "errors_high_plan": [-0.05, -0.1, -0.2], "cap_curve_max": 20, "analytic_caps": [7, 10],
              "course_rate": 0.776, "course_error": 0.2},
}
gs.configure(REFERENCE)


# ----------------------------------------------------------------------------------------------------------
# Keyed random values
# ----------------------------------------------------------------------------------------------------------

def test_murmur_published_vectors():
    f = gm.murmur3_x86_32_bytes
    fox = b"The quick brown fox jumps over the lazy dog"
    for data, seed, want in [(b"", 0, 0x0), (b"", 1, 0x514E28B7), (b"test", 0, 0xBA6BD213),
                             (b"Hello, world!", 0, 0xC0363E43), (fox, 0, 0x2E4FF723), (fox, 0x9747B28C, 0x2FA826CD),
                             (b"aaaa", 0x9747B28C, 0x5A97808A), (b"abc", 0, 0xB3DD93FA)]:
        assert f(data, seed) == want, (data, seed, hex(f(data, seed)))


def test_keyed_value_matches_scalar_reference():
    rng = np.random.default_rng(7)
    for _ in range(1500):
        key = [int(rng.integers(0, 2 ** 32)) for _ in range(7)]
        key[0], key[4], key[5] = int(rng.integers(0, 3)), int(rng.integers(0, 5)), int(rng.integers(0, 6))
        assert int(gm.keyed_value(*key)) == gm.keyed_value_scalar(*key)
    # broadcasting gives the same values as one at a time
    rounds = np.arange(50).reshape(-1, 1)
    reps = np.arange(4).reshape(1, -1)
    grid = gm.keyed_value(1, 99, 0, reps, 0, 2, rounds)
    assert grid.shape == (50, 4)
    assert all(grid[t, r] == gm.keyed_value_scalar(1, 99, 0, r, 0, 2, t) for t in range(50) for r in range(4))


def test_values_are_roughly_uniform():
    v = gm.keyed_value(1, 5, 0, np.arange(200).reshape(-1, 1), 0, 1, np.arange(500).reshape(1, -1))
    assert abs(v.mean() / PPM - 0.5) < 0.005 and 0 <= v.min() and v.max() < PPM


def test_lower_capacity_plant_is_a_subset_of_the_higher_one():
    """A plant at capacity 0.72 is the 0.80 plant with some successes removed."""
    reps = np.arange(20)
    plant = dict(method="push", release_rate=1.0)
    hi = gm._draws(Config(capacity=0.80, **plant), 3, 0, reps, 0, 500)["succ"]
    lo = gm._draws(Config(capacity=0.72, **plant), 3, 0, reps, 0, 500)["succ"]
    assert not (lo & ~hi).any()
    assert abs(lo.mean() - 0.72) < 0.01 and abs(hi.mean() - 0.80) < 0.01


# ----------------------------------------------------------------------------------------------------------
# Capacity 1, no randomness: the classroom numbers
# ----------------------------------------------------------------------------------------------------------

def _rate(cfg):
    return simulate(cfg.with_(horizon=3200, warmup=200), reps=1).mean("throughput")


def test_capacity1_conwip_is_w_over_6_literal_and_w_over_3_none():
    for w in range(1, 9):
        lit = _rate(Config(method="conwip", capacity=1.0, cap=w, hand_off="literal"))
        non = _rate(Config(method="conwip", capacity=1.0, cap=w, hand_off="none"))
        assert abs(lit - min(w / 6, 1)) < 0.002, (w, lit)
        assert abs(non - min(w / 3, 1)) < 0.002, (w, non)
        # and the same numbers as probe/round_contract.py
        assert abs(lit - rc.out(lambda: rc.Conwip(w), "literal")) < 0.002
        assert abs(non - rc.out(lambda: rc.Conwip(w), "none")) < 0.002


def test_capacity1_kanban_is_half_speed_literal_and_full_speed_none():
    one = dict(method="one_card", capacity=1.0, cards=(3, 1, 2, 1))          # slide 30 card counts
    two = dict(method="two_card", capacity=1.0, cards=((1, 2, 2), (4, 1, 2)))  # slide 26 card counts
    for name, kw, make in (("1 card", one, rc.OneCard), ("2 card", two, rc.TwoCard)):
        lit = _rate(Config(hand_off="literal", **kw))
        non = _rate(Config(hand_off="none", **kw))
        assert abs(lit - 0.5) < 0.002, (name, lit)
        assert abs(non - 1.0) < 0.002, (name, non)
        assert abs(lit - rc.out(make, "literal")) < 0.002 and abs(non - rc.out(make, "none")) < 0.002
    # rule_table.md: 1 card with 2 cards in every loop reaches 1.0 under the literal rules
    assert abs(_rate(Config(method="one_card", capacity=1.0, cards=2, hand_off="literal")) - 1.0) < 0.002


def test_capacity1_cycle_times_are_6_literal_and_3_none():
    """Release to ship is 6 rounds literal and 3 rounds none, measured from job timestamps."""
    for h, want in (("literal", 6), ("none", 3)):
        r = simulate(Config(method="conwip", capacity=1.0, cap=1, hand_off=h, horizon=600, warmup=100), reps=1)
        assert r.mean("floor_cycle_time") == want, (h, r.mean("floor_cycle_time"))


def test_raw_time_with_random_service_matches_the_hand_derivation():
    """One job alone on three stations at success chance p. Hand derived. Literal: the job waits a round in Station 1's
    pile, then each station takes a geometric number of rounds G (mean 1 / p) and hands on a round later, so release to
    ship is 3 + G1 + G2 + G3 with mean 3 / p + 3. (The design derives 3 / p + 2 from start, and the capacity 1 trace
    shows the extra round from release, 6 = 5 + 1.) None: no waits, so release to ship is G1 + G2 + G3, mean 3 / p.
    The design does not derive the none value, and this check is its only support. Tolerance: four standard errors,
    at p = 0.5 and at the base plant's p = 0.8 (6.75 and 3.75 rounds)."""
    for p in (0.5, 0.8):
        for h, want in (("literal", 3 / p + 3), ("none", 3 / p)):
            r = simulate(Config(method="conwip", capacity=p, cap=1, hand_off=h, horizon=20000, warmup=1000), reps=20)
            got, se = r.mean("floor_cycle_time"), r.se("floor_cycle_time")
            assert abs(got - want) < 4 * se, (p, h, got, want, se)
            assert se < 0.03
    assert gs.raw_time("literal") == 3 / 0.8 + 3 and gs.raw_time("none") == 3 / 0.8


def test_k_successes_gives_capacity_p_over_k():
    """A station needing k successes at success chance p has capacity p / k. One station alone, work always
    available, many cards. Tolerance: four standard errors."""
    for k, p in ((1, 0.8), (2, 0.8), (3, 0.9)):
        r = simulate(Config(method="push", stations=1, capacity=p / k, k=k, release_rate=5.0, hand_off="none",
                            horizon=20000, warmup=1000), reps=20)
        assert abs(r.mean("throughput") - p / k) < 4 * r.se("throughput") + 1e-9, (k, p, r.mean("throughput"))


# ----------------------------------------------------------------------------------------------------------
# A second implementation, step by step
# ----------------------------------------------------------------------------------------------------------

class _Ctx:
    t = 0


def _rc_reference(method, mode, p_ppm, seed, rounds, cards):
    """probe/round_contract.py with random service injected: a finish needs the keyed value to succeed.
    Returns shipments per round. Work is always available, and the line starts empty with every card free."""
    ctx = _Ctx()

    def ok(k):
        return gm.keyed_value_scalar(1, seed, 0, 0, gm.STREAM_SERVICE, k, ctx.t) < p_ppm

    if method == "conwip":
        class M(rc.Conwip):
            def finish(s, k):
                if ok(k):
                    super().finish(k)
        m = M(cards, slide=False)  # round_contract starts at 7 or more cards from the slide 33 board unless told not to
        m.inb, m.free = {1: 0, 2: 0, 3: 0}, cards
    elif method == "one_card":
        class M(rc.OneCard):
            def finish(s, k):
                if ok(k):
                    super().finish(k)
        m = M(cards, slide=False)
    else:
        class M(rc.TwoCard):
            def finish(s, k):
                if ok(k):
                    super().finish(k)
        m = M()
        pc, mc = cards
        m.inb, m.ws, m.out = ({k: 0 for k in (1, 2, 3)} for _ in range(3))
        m.P, m.M = dict(zip((1, 2, 3), pc)), dict(zip((1, 2, 3), mc))
    ships, last = [], 0
    for t in range(rounds):
        ctx.t = t
        rc.run_round(m, mode)
        ships.append(m.ship - last)
        last = m.ship
    return np.array(ships)


def test_matches_round_contract_with_random_service_round_by_round():
    p = 0.7
    cases = [("conwip", 5, dict(method="conwip", cap=5)), ("conwip", 9, dict(method="conwip", cap=9)),
             ("one_card", (3, 2, 2, 2), dict(method="one_card", cards=(3, 2, 2, 2))),
             ("one_card", (2, 1, 3, 1), dict(method="one_card", cards=(2, 1, 3, 1))),
             ("two_card", ((2, 2, 2), (3, 2, 2)), dict(method="two_card", cards=((2, 2, 2), (3, 2, 2))))]
    for method, cards, kw in cases:
        for mode in ("literal", "none"):
            for seed in (11, 12):
                cfg = Config(capacity=p, hand_off=mode, horizon=300, warmup=0, **kw)
                r = simulate(cfg, seed=seed, reps=1, keep_history=True)
                ref = _rc_reference(method, mode, int(round(p * PPM)), seed, 300, cards)
                got = r.history["shp"][:, 0].astype(int)
                assert (got == ref).all(), (method, cards, mode, seed, int(np.argmax(got != ref)))
                assert ref.sum() > 20  # the comparison is not trivially empty


def _explicit(cfg, seed, rep=0, attempt=0):
    """Job by job simulation with queues of job numbers, using the scalar keyed values and no shared code with the
    engine. Returns a dict: arr (arrival round of every job, in job order), rel (release round by job number, jobs
    that were released), shp (ship round by job number, jobs that shipped)."""
    n, T, pv, W = cfg.stations, cfg.horizon, cfg.plant_version, cfg.warmup
    pp = cfg.success_ppm()
    has_orders = cfg.order_rate is not None
    op = int(round(cfg.order_rate * PPM)) if has_orders else 0
    st = {"floor": 0, "t": 0, "rp": int(round(cfg.release_rate * PPM)) if cfg.method == "push" else 0,
          "acc": 0, "win": 0}

    def count(rate, pattern, stream, t):
        if pattern in ("steady", "even"):
            return ((t + 1) * rate) // PPM - (t * rate) // PPM
        base, frac = divmod(rate, PPM)
        return base + (1 if gm.keyed_value_scalar(pv, seed, attempt, rep, stream, 0, t) < frac else 0)

    def release_slots(t):
        if cfg.release_pattern == "even" and cfg.replan_every:  # the rate changes, so carry the remainder
            st["acc"] += st["rp"]
            k = st["acc"] // PPM
            st["acc"] -= k * PPM
            return k
        return count(st["rp"], cfg.release_pattern, gm.STREAM_RELEASE, t)

    outside, inb = deque(), {s_: deque() for s_ in range(1, n + 2)}
    mach, done = {s_: None for s_ in range(1, n + 1)}, deque()
    arr, rel, shp = [], {}, {}

    def finish(s_):
        if mach[s_] is None:
            return
        t = st["t"]
        down = any(o[0] == s_ and o[1] <= t < o[1] + o[2] for o in cfg.outages)
        if down or gm.keyed_value_scalar(pv, seed, attempt, rep, gm.STREAM_SERVICE, s_, t) >= pp[s_ - 1]:
            return
        j, r = mach[s_]
        if r > 1:
            mach[s_] = (j, r - 1)
        else:
            mach[s_] = None
            (inb[s_ + 1] if s_ < n else done).append(j)

    def start(s_):
        if mach[s_] is None and inb[s_]:
            mach[s_] = (inb[s_].popleft(), cfg.k[s_ - 1])

    def transfer(s_):
        if s_ == n:
            while done:
                shp[done.popleft()] = st["t"]
                st["floor"] -= 1
                st["win"] += 1

    def release():
        t = st["t"]
        if cfg.method == "push":
            room = release_slots(t)
        elif cfg.method == "arrival":
            room = 10 ** 9
        else:
            room = cfg.cap - st["floor"]
        for _ in range(min(room, len(outside) if has_orders else 10 ** 9)):
            if has_orders:
                j = outside.popleft()
            else:
                arr.append(t)
                j = len(arr) - 1
            rel[j] = t
            inb[1].append(j)
            st["floor"] += 1

    for t in range(T):
        st["t"] = t
        if cfg.replan_every:  # windows open at the end of the warm up and shipments are counted from there
            if t == W:
                st["win"] = 0
            elif t > W and (t - W) % cfg.replan_every == 0:
                st["rp"] = st["win"] * PPM // cfg.replan_every
                st["win"] = 0
        if has_orders:
            for _ in range(count(op, cfg.order_pattern, gm.STREAM_ORDERS, t)):
                arr.append(t)
                outside.append(len(arr) - 1)
        if cfg.hand_off == "literal":
            for s_ in range(n, 0, -1):
                finish(s_)
                start(s_)
                transfer(s_)
            release()
        else:
            for s_ in range(n, 0, -1):
                finish(s_)
            for s_ in range(n, 0, -1):
                transfer(s_)
            release()
            for s_ in range(n, 0, -1):
                start(s_)
    N = len(shp)
    assert sorted(shp) == list(range(N)), "jobs shipped out of order"
    return {"arr": arr, "rel": rel, "shp": shp}


def _shipped_times(ex):
    N = len(ex["shp"])
    return (np.array([ex["arr"][j] for j in range(N)]), np.array([ex["rel"][j] for j in range(N)]),
            np.array([ex["shp"][j] for j in range(N)]))


def _reference_metrics(cfg, ex):
    """Every metric of _block_metrics, recomputed from the explicit timestamps with plain loops and the definitions
    in the docstring of gate_model.py: a job is counted at the end of the round it arrives, is released or ships."""
    T, W = cfg.horizon, cfg.warmup
    arr, rel, shp = ex["arr"], ex["rel"], ex["shp"]
    has_orders = cfg.order_rate is not None
    cum = lambda rounds, t: sum(1 for r in rounds if r <= t)  # noqa: E731
    floors = [cum(rel.values(), t) - cum(shp.values(), t) for t in range(T)]
    backlogs = [cum(arr, t) - cum(rel.values(), t) for t in range(T)]
    out = {"throughput": sum(1 for r in shp.values() if r >= W) / (T - W),
           "floor_wip": sum(floors[W:]) / (T - W), "backlog": sum(backlogs[W:]) / (T - W),
           "backlog_growth": (backlogs[T - 1] - backlogs[W]) / max(T - 1 - W, 1),
           "floor_growth": (floors[T - 1] - floors[W]) / max(T - 1 - W, 1)}
    done = [j for j, r in shp.items() if r >= W]
    out["jobs_measured"] = len(done)
    out["floor_cycle_time"] = sum(shp[j] - rel[j] for j in done) / len(done) if done else float("nan")
    out["customer_wait"] = (sum(shp[j] - arr[j] for j in done) / len(done) if done else float("nan")) if has_orders \
        else float("nan")
    out["held_fraction"] = sum(1 for b in backlogs[W:] if b > 0) / (T - W) if has_orders else float("nan")
    open_jobs = [j for j in range(len(arr)) if j not in shp]
    out["unfinished_orders"] = len(open_jobs)
    if has_orders:
        ages = [(T - 1) - arr[j] for j in open_jobs]
        out["unfinished_age_mean"] = sum(ages) / len(ages) if ages else 0.0
        out["unfinished_age_max"] = max(ages) if ages else 0.0
    return out


def _cases_for_timestamps():
    base = dict(horizon=700, warmup=100)
    return [
        Config(method="conwip", cap=5, capacity=0.7, order_rate=0.6, order_pattern="random", hand_off="literal", **base),
        Config(method="conwip", cap=3, capacity=0.9, order_rate=0.8, hand_off="none", **base),
        Config(method="push", release_rate=0.75, capacity=0.8, order_rate=0.7, hand_off="none", **base),
        Config(method="push", release_rate=0.9, release_pattern="random", capacity=0.8, order_rate=0.85,
               order_pattern="random", hand_off="literal", **base),
        Config(method="arrival", capacity=0.45, k=2, order_rate=0.4, order_pattern="random", hand_off="literal", **base),
        Config(method="push", release_rate=0.5, release_pattern="random", capacity=0.8, hand_off="none", **base),
        Config(method="conwip", cap=4, capacity=0.8, stations=5, order_rate=0.6, hand_off="literal",
               outages=((2, 200, 15),), **base),
        Config(method="push", release_rate=1.3, capacity=0.8, replan_every=20, order_rate=0.9, hand_off="none", **base),
        Config(method="push", release_rate=0.7, capacity=0.8, replan_every=50, hand_off="literal", **base),
        Config(method="conwip", cap=2, capacity=0.8, order_rate=1.2, hand_off="literal", **base),   # a backlog that grows
        Config(method="push", release_rate=1.0, capacity=0.8, hand_off="none", **base),             # a floor that grows
    ]


def test_job_timestamps_match_an_explicit_job_by_job_simulation():
    for cfg in _cases_for_timestamps():
        for rep in (0, 3):
            r = simulate(cfg, seed=21, reps=1, rep0=rep, keep_history=True)
            got = r.job_times(0)
            want = _shipped_times(_explicit(cfg, 21, rep))
            assert len(want[0]) > 50
            for g, w in zip(got, want):
                assert (g == w).all(), (cfg.method, cfg.hand_off, rep)


def test_every_metric_matches_a_reference_recomputed_from_the_explicit_timestamps():
    """Exact agreement (to 1e-9) for throughput, floor WIP, backlog, both growth rates, cycle time, customer wait,
    jobs measured, held fraction and the unfinished order count, mean and maximum age. The window rules matter here:
    floor WIP and backlog average rounds from the end of the warm up, cycle time and wait average jobs that SHIP after
    the warm up, and growth runs from the warm up to the last round. A metric computed over the wrong window, off by
    one in a denominator, or over the wrong set of unfinished jobs differs from this reference."""
    checked = 0
    for cfg in _cases_for_timestamps():
        for rep in (0, 3):
            r = simulate(cfg, seed=21, reps=1, rep0=rep)
            ref = _reference_metrics(cfg, _explicit(cfg, 21, rep))
            for name, want in ref.items():
                got = float(r.rep_metrics[name][0])
                same = (math.isnan(got) and math.isnan(want)) or abs(got - want) < 1e-9
                assert same, (cfg.method, cfg.hand_off, rep, name, got, want)
                checked += 1
    assert checked > 200


# ----------------------------------------------------------------------------------------------------------
# Conservation, no negative WIP, Little's Law
# ----------------------------------------------------------------------------------------------------------

def _every_method_configs():
    base = dict(horizon=1200, warmup=200, capacity=0.8)
    out = []
    for h in ("literal", "none"):
        for pat in ("steady", "random"):
            kw = dict(hand_off=h, order_rate=0.7, order_pattern=pat, **base)
            out += [Config(method="push", release_rate=0.8, release_pattern="even" if pat == "steady" else "random", **kw),
                    Config(method="push", release_rate=0.8, replan_every=25, **kw),
                    Config(method="arrival", **kw), Config(method="conwip", cap=6, **kw),
                    Config(method="one_card", cards=2, **kw), Config(method="two_card", cards=2, **kw),
                    Config(method="conwip", cap=6, outages=((2, 400, 30),), **kw),
                    Config(method="one_card", cards=(3, 1, 2, 1), **kw)]
        kw = dict(hand_off=h, **base)  # work always available
        out += [Config(method="push", release_rate=0.8, release_pattern="random", **kw), Config(method="conwip", cap=6, **kw),
                Config(method="one_card", cards=2, **kw), Config(method="two_card", cards=(1, 2), **kw)]
    out.append(Config(method="conwip", cap=8, stations=5, capacity=0.4, k=2, horizon=1200, warmup=200))
    return out


def test_jobs_and_cards_are_conserved_and_wip_never_negative():
    """The engine asserts, every round: all state arrays non negative, WIP non negative, floor WIP counted from the
    state equals releases minus shipments, arrivals = outside + floor + shipped, CONWIP floor WIP at most the cap,
    1 card total cards conserved, 2 card production and move cards conserved at each station."""
    for cfg in _every_method_configs():
        r = simulate(cfg, seed=5, reps=3, checks=True, keep_history=True)
        h = r.history
        c = {k: np.cumsum(h[k], axis=0, dtype=np.int64) for k in ("arr", "rel", "shp")}
        assert (c["rel"] - c["shp"] >= 0).all(), "negative floor WIP"
        assert (c["arr"] - c["rel"] >= 0).all(), "negative outside backlog"
        assert (c["shp"][-1] > 0).all()
        if cfg.method == "conwip":
            assert (c["rel"] - c["shp"]).max() <= cfg.cap


def test_the_conservation_assertions_fire_when_a_rule_is_broken():
    """Break two rules on purpose and confirm that the checks catch them, so a pass above means something."""
    cfg = Config(method="conwip", cap=4, order_rate=0.7, horizon=300, warmup=50)
    real_room = gm._Pile.room
    gm._Pile.room = lambda self, floor: self.cfg.cap - floor + 1  # one card too many
    try:
        simulate(cfg, seed=1, reps=2, checks=True)
        raise RuntimeError("cap violation was not caught")
    except AssertionError:
        pass
    finally:
        gm._Pile.room = real_room
    real_start = gm._OneCard.on_start
    gm._OneCard.on_start = lambda self, k, can: self.box.__getitem__(k).__isub__(can)  # the old card is never returned
    try:
        simulate(Config(method="one_card", cards=2, order_rate=0.7, horizon=300, warmup=50), seed=1, reps=2, checks=True)
        raise RuntimeError("card loss was not caught")
    except AssertionError:
        pass
    finally:
        gm._OneCard.on_start = real_start


def test_littles_law_holds_within_1_percent_on_a_stable_random_run():
    """Average WIP = throughput x mean time on the floor, with times measured from job timestamps, and the same for
    floor plus outside backlog against customer wait. Stable runs with random orders at 0.6 per round and a cap that
    binds often, so an outside queue of several jobs forms and the customer check is not trivial."""
    for cap, h in ((5, "literal"), (3, "none")):
        cfg = Config(method="conwip", cap=cap, capacity=0.8, order_rate=0.6, order_pattern="random", hand_off=h,
                     horizon=30000, warmup=3000)
        r = simulate(cfg, seed=2, reps=30)
        assert not r.flags()["backlog_growing"] and not r.flags()["floor_growing"]
        assert r.mean("backlog") > 2, "the outside queue should be a real part of the check"
        wip, little = r.mean("floor_wip"), r.mean("little_wip")
        tot, little_t = r.mean("open_orders"), r.mean("little_total")
        assert abs(little / wip - 1) < 0.01, (h, wip, little)
        assert abs(little_t / tot - 1) < 0.01, (h, tot, little_t)
        assert abs(r.mean("throughput") - 0.6) < 0.005  # all orders ship, so throughput is the order rate


def test_overload_reports_growth_and_the_load_flag():
    """Capacity 1, literal, 5 cards ships 5/6 per round. Orders at 1.2 per round, so the backlog grows by 1.2 - 5/6."""
    cfg = Config(method="conwip", capacity=1.0, cap=5, order_rate=1.2, hand_off="literal", horizon=3000, warmup=500)
    r = simulate(cfg, reps=1)
    assert abs(r.mean("backlog_growth") - (1.2 - 5 / 6)) < 0.002
    assert abs(r.mean("throughput") - 5 / 6) < 0.002
    f = r.flags()
    assert f["load_at_or_above_100pct"] and f["backlog_growing"] and not f["floor_growing"]
    assert r.mean("unfinished_orders") > 1000
    # a binding cap can overload below 100% load: load 0.9 here, cap 4 serves only 4/6
    r = simulate(cfg.with_(order_rate=0.9, cap=4), reps=1)
    assert not r.flags()["load_at_or_above_100pct"] and r.flags()["backlog_growing"]
    # push above capacity floods the floor instead
    r = simulate(Config(method="push", capacity=1.0, release_rate=1.2, order_rate=1.2, hand_off="none", horizon=3000,
                        warmup=500), reps=1)
    assert r.flags()["floor_growing"] and abs(r.mean("floor_growth") - 0.2) < 0.002


def test_steady_orders_below_capacity_wait_only_the_raw_time():
    cfg = Config(method="arrival", capacity=1.0, order_rate=0.5, hand_off="literal", horizon=1000, warmup=100)
    r = simulate(cfg, reps=1)
    assert r.mean("floor_cycle_time") == 6 and r.mean("customer_wait") == 6 and r.mean("backlog") == 0
    assert abs(r.mean("throughput") - 0.5) < 0.002


def test_pacing_of_release():
    even = simulate(Config(method="push", capacity=1.0, release_rate=0.8, hand_off="none", horizon=5000, warmup=1000), reps=1)
    assert abs(even.mean("throughput") - 0.8) < 0.001
    rnd = simulate(Config(method="push", capacity=1.0, release_rate=0.8, release_pattern="random", hand_off="none",
                          horizon=5000, warmup=1000), reps=60)
    assert abs(rnd.mean("throughput") - 0.8) < 4 * rnd.se("throughput")
    assert 0.0005 < rnd.se("throughput") < 0.0012  # Bernoulli release, so sqrt(0.8 x 0.2 / 4000) / sqrt(60) is about 0.0008


def test_outage_removes_exactly_the_rounds_of_output_it_blocks():
    """Capacity 1, ample cards, work always available: Station 2 makes 1 per round. An outage of 10 rounds at Station
    2 costs exactly 10 shipments in the long run."""
    kw = dict(method="conwip", capacity=1.0, cap=20, hand_off="none", horizon=2000, warmup=100)
    a = simulate(Config(**kw), reps=1).mean("throughput") * 1900
    b = simulate(Config(outages=((2, 500, 10),), **kw), reps=1).mean("throughput") * 1900
    assert round(a - b) == 10, (a, b)


def test_runs_are_repeatable_and_independent_of_block_size():
    cfg = Config(method="conwip", cap=6, order_rate=0.7, order_pattern="random", horizon=800, warmup=100)
    a = simulate(cfg, seed=4, reps=6, block=6)
    b = simulate(cfg, seed=4, reps=6, block=2)
    c = simulate(cfg, seed=5, reps=6)
    for k in a.rep_metrics:
        assert np.array_equal(a.rep_metrics[k], b.rep_metrics[k], equal_nan=True), k
    assert not np.array_equal(a.rep_metrics["floor_wip"], c.rep_metrics["floor_wip"])


# ----------------------------------------------------------------------------------------------------------
# The course's closed forms on five stations
# ----------------------------------------------------------------------------------------------------------

COURSE_P = 0.05  # one job takes 20 rounds on average, so course time units are 20 rounds


def test_course_closed_form_conwip_five_stations():
    """TH = W / (W + 4) per course unit, so cycle time W / TH. Setting close to the equations: success chance 0.05,
    no hand off wait, whole cards. Tolerance 2%. The geometric service has SCV 0.95 and not 1, and the discrete
    round adds at most 5% to a single step, so a gap of a percent or so is expected, and the cap holds WIP at W exactly."""
    for w in (8, 16):
        r = simulate(Config(method="conwip", stations=5, capacity=COURSE_P, cap=w, hand_off="none", horizon=60000,
                            warmup=6000), seed=3, reps=60)
        th = r.mean("throughput") / COURSE_P
        ct = r.mean("floor_cycle_time") * COURSE_P
        assert abs(th / (w / (w + 4)) - 1) < 0.02, (w, th)
        assert abs(ct / (w + 4) - 1) < 0.02, (w, ct)  # W / TH = W + 4
        assert r.mean("floor_wip") == w


def _discrete_push_line(n, a, b):
    """Exact mean floor WIP and cycle time of n stations in a row, Bernoulli releases with probability a per round and
    Bernoulli service with success chance b per round (a < b), under the none hand off.
    One station: the number in system X moves as X' = X - S 1{X > 0} + A with S ~ Bernoulli(b), A ~ Bernoulli(a).
    That is a birth and death chain with up probability a (1 - b) and down probability b (1 - a) from every state
    above 0, and up probability a from 0. Balance gives pi_1 = pi_0 a / (b (1 - a)) and geometric decay with ratio
    q = a (1 - b) / (b (1 - a)). Summing, L = a (1 - a) / (b - a). Its departures are Bernoulli(a) again (the chain is
    reversible, the discrete time Burke property), so n stations in a row give n L, and Little's Law gives the cycle
    time n (1 - a) / (b - a). For a = r b with r the utilization this is close to the course's continuous n r / (1 - r)
    but a little lower, by about a factor 1 - a. Checked against the model in the test below."""
    return n * a * (1 - a) / (b - a), n * (1 - a) / (b - a)


def test_exact_discrete_push_formula_against_the_birth_and_death_chain():
    """Verifies the formula itself before it is used, by building the one station chain on states 0 .. 400 and
    solving for its stationary distribution numerically (no sampling), for a few (a, b)."""
    for a, b in ((0.0388, 0.05), (0.025, 0.05), (0.3, 0.5), (0.7, 0.8)):
        K = 600
        P = np.zeros((K + 1, K + 1))
        for x in range(K + 1):
            up = a * (1 - b) if x > 0 else a
            down = b * (1 - a) if x > 0 else 0.0
            if x == K:
                up = 0.0
            if x < K:
                P[x, x + 1] = up
            if x > 0:
                P[x, x - 1] = down
            P[x, x] = 1 - up - down
        w, v = np.linalg.eig(P.T)
        pi = np.real(v[:, np.argmin(abs(w - 1))])
        pi = pi / pi.sum()
        assert abs((np.arange(K + 1) * pi).sum() - a * (1 - a) / (b - a)) < 1e-6, (a, b)
        wip, ct = _discrete_push_line(1, a, b)
        assert abs(ct - wip / a) < 1e-9


def test_course_closed_form_push_five_stations():
    """Open line, five stations, success chance b = 0.05, random (Bernoulli) release, none hand off, whole line is
    n Geo/Geo/1 queues in a row. The model's floor WIP and cycle time must equal the exact discrete formula
    n a (1 - a) / (b - a) with a = r b, within about four standard errors (we use 4). Throughput must equal a.
    Disclosure: the earlier version of this check compared with the course's continuous formula 5 r / (1 - r) at a 6%
    tolerance, and that tolerance was set after a trial run showed the model about 4 to 5% below it. The discrete
    formula replaces it because the gap has an exact explanation (service is geometric, not exponential, and a
    round is not a continuum). The course formula gaps are asserted loosely and recorded here:
    r = 0.5 about -3%, r = 0.776 about -5%."""
    for rr in (0.5, 0.776):
        a = rr * COURSE_P
        r = simulate(Config(method="push", stations=5, capacity=COURSE_P, release_rate=a, release_pattern="random",
                            hand_off="none", horizon=100000, warmup=10000), seed=3, reps=60)
        wip_f, ct_f = _discrete_push_line(5, a, COURSE_P)
        assert abs(r.mean("floor_wip") - wip_f) < 4 * r.se("floor_wip"), (rr, r.mean("floor_wip"), wip_f, r.se("floor_wip"))
        assert abs(r.mean("floor_cycle_time") - ct_f) < 4 * r.se("floor_cycle_time"), (rr, r.mean("floor_cycle_time"), ct_f)
        assert abs(r.mean("throughput") - a) < 4 * r.se("throughput") + 1e-9
        gap = r.mean("floor_wip") / (5 * rr / (1 - rr)) - 1  # against the course's continuous formula
        assert -0.09 < gap < -0.01, (rr, gap)


def test_course_push_at_a_rate_20_percent_above_best_and_the_gap_to_the_course_value():
    """The course's +20% push row: r = 0.776 x 1.2 = 0.9312, where the course formula gives 5 r / (1 - r) = 67.7 jobs.
    Same setting as above, horizon 400,000 rounds (the line relaxes slowly this close to capacity), 60 replications.
    The exact discrete formula gives 64.5. Checked within four standard errors.
    RECORDED GAP (seed 3, one trial, for the Nov 15 simulation check tolerance): simulated mean floor WIP 63.8 with
    standard error 0.94, which is 5.7% below the course's 67.7 and 1.1% below the discrete 64.5. At r = 0.776 the gap
    to the course is 5.0%, and at r = 0.5 it is 2.9%. So a tolerance of 10% against the course's numbers would pass
    this plant at every row and 5% would not. The bound asserted below, between -9% and -2%, was chosen after that trial."""
    rr = 0.9312
    a = rr * COURSE_P
    r = simulate(Config(method="push", stations=5, capacity=COURSE_P, release_rate=a, release_pattern="random",
                        hand_off="none", horizon=400000, warmup=40000), seed=3, reps=60)
    wip_f, ct_f = _discrete_push_line(5, a, COURSE_P)
    assert abs(5 * rr / (1 - rr) - 67.7) < 0.05  # the course's figure
    assert abs(r.mean("floor_wip") - wip_f) < 4 * r.se("floor_wip"), (r.mean("floor_wip"), wip_f, r.se("floor_wip"))
    gap = r.mean("floor_wip") / 67.7 - 1
    assert -0.09 < gap < -0.02, gap
    print(f"      r = 0.9312: simulated WIP {r.mean('floor_wip'):.2f} (se {r.se('floor_wip'):.2f}), "
          f"course 67.7, gap {gap:+.1%}, discrete formula {wip_f:.2f}")


def test_course_profit_table_and_its_optima_by_the_equations():
    """Equation check only, as the design says: the arithmetic of the design's robustness table, with profit = 100 x
    throughput - WIP, throughput W / (W + 4) for CONWIP and r for push, WIP 5 r / (1 - r). Rows to 0.05."""
    rows = {-0.2: (63.4, 53.9), -0.1: (63.9, 58.3), 0.0: (64.0, 60.3), 0.1: (63.9, 56.2), 0.2: (63.6, 25.4)}
    for x, (pc, pp) in rows.items():
        w, r = 16 * (1 + x), 0.776 * (1 + x)
        assert abs((100 * w / (w + 4) - w) - pc) < 0.05, (x, "conwip")
        assert abs((100 * r - 5 * r / (1 - r)) - pp) < 0.05, (x, "push")
    ws, rs = np.linspace(8, 30, 22001), np.linspace(0.3, 0.97, 67001)
    assert abs(ws[np.argmax(100 * ws / (ws + 4) - ws)] - 16) < 0.01
    assert abs(rs[np.argmax(100 * rs - 5 * rs / (1 - rs))] - 0.776) < 0.001


def test_course_profit_simulated_and_the_derived_column():
    """The sweep's course_profit column is 100 x throughput per course unit - floor WIP, a course unit being 20 rounds.
    On a simulated cell, the column must equal that formula and CONWIP at 16 cards must land near the table's 64.0
    (tolerance 2 units, since the geometric service and whole rounds put it a little off)."""
    cfg = Config(method="conwip", stations=5, capacity=COURSE_P, cap=16, hand_off="none", horizon=60000, warmup=6000)
    res = simulate(cfg, seed=3, reps=30)
    col = gs._derive_course_profit(None, res)["course_profit"]
    want = 100 * res.rep_metrics["throughput"] / COURSE_P - res.rep_metrics["floor_wip"]
    assert abs(col["mean"] - want.mean()) < 1e-9 and col["n"] == 30
    assert abs(col["mean"] - 64.0) < 2.0, col


# ----------------------------------------------------------------------------------------------------------
# The key, the streams and a golden vector for the TypeScript engine
# ----------------------------------------------------------------------------------------------------------

# (plantVersion, seed, attempt, replication, stream, station, round), the hash as hex, the value (hash mod 1,000,000).
# The key is seven unsigned 32 bit words in little endian order and the hash is MurmurHash3_x86_32 with seed 0. Several
# pairs swap station and round, or differ in one word only, so any reordering of the key changes a value. These values
# were also reproduced by a separate Node implementation that fills a DataView with setUint32(..., true). src/core/rng.ts
# must return exactly these hashes and values.
GOLDEN_KEYS = [
    ((1, 20261110, 0, 0, 0, 1, 0), 0x89014EB7, 564279),
    ((1, 20261110, 0, 0, 0, 2, 1), 0xB46FE7B3, 232691),
    ((1, 20261110, 0, 0, 0, 1, 2), 0x84B1D4FC, 246908),
    ((1, 20261110, 0, 5, 2, 0, 1000), 0xC9CFFBA4, 850788),
    ((1, 20261110, 0, 5, 4, 0, 1000), 0x254E7C8A, 900682),
    ((2, 4294967295, 7, 199, 3, 5, 4999), 0x7E10F8F5, 41525),
    ((0, 0, 0, 0, 0, 0, 0), 0xAEFC623A, 775802),
    ((1, 12345, 3, 17, 1, 3, 77), 0x1D849E1A, 230490),
    ((1, 12345, 3, 17, 1, 77, 3), 0x2730C4FB, 507579),
    ((1, 20261110, 1, 0, 0, 1, 0), 0x7848B5D9, 31065),
    ((1, 20261110, 0, 1, 0, 1, 0), 0x730D7C72, 263666),
    ((3, 20261110, 0, 0, 0, 1, 0), 0x32BDFFC6, 312582),
]

# A short end to end vector: per round counts of arrivals, releases and shipments, seed 1, replication 0, attempt 0,
# plant version 1. The TypeScript engine must reproduce them for the same settings.
GOLDEN_RUNS = [
    (dict(method="conwip", cap=3, capacity=0.8, order_rate=0.7, order_pattern="random", hand_off="literal",
          horizon=40, warmup=10),
     "1111001001100100111101111111111011111110", "1110001011000010110010110010010110000011",
     "0000001011000010110010110010010110000011"),
    (dict(method="push", release_rate=0.6, release_pattern="random", capacity=0.8, hand_off="none", horizon=40,
          warmup=10, replan_every=10, order_rate=0.7),
     "0110110111011011011101101101110110110111", "0000110110111101111100101101011111111101",
     "0000000011000110101011111110110111101011"),
]


def test_golden_key_vector_for_the_typescript_engine():
    for key, want_hash, want_value in GOLDEN_KEYS:
        assert int(gm.keyed_hash(*key)) == want_hash, (key, hex(int(gm.keyed_hash(*key))))
        assert int(gm.keyed_value(*key)) == want_value == want_hash % PPM, key
        assert gm.keyed_value_scalar(*key) == want_value
        assert gm.murmur3_x86_32_bytes(b"".join(w.to_bytes(4, "little") for w in key), 0) == want_hash
    # swapping station and round (or any two different words) changes the value
    k = dict((tuple(g[0]), g[2]) for g in GOLDEN_KEYS)
    assert k[(1, 12345, 3, 17, 1, 3, 77)] != k[(1, 12345, 3, 17, 1, 77, 3)]
    assert k[(1, 20261110, 0, 0, 0, 2, 1)] != k[(1, 20261110, 0, 0, 0, 1, 2)]


def test_golden_run_vector_for_the_typescript_engine():
    for kw, arr, rel, shp in GOLDEN_RUNS:
        r = simulate(Config(**kw), seed=1, reps=1, keep_history=True)
        h = r.history
        assert "".join(str(int(x)) for x in h["arr"][:, 0]) == arr
        assert "".join(str(int(x)) for x in h["rel"][:, 0]) == rel
        assert "".join(str(int(x)) for x in h["shp"][:, 0]) == shp


def test_streams_are_distinct_and_never_collide():
    """Stream numbers are the contract: 0 service, 1 breakdowns, 2 orders, 3 hidden capacity, 4 release pacing. Orders
    and release pacing both use station 0, service uses stations 1 to n, so a collision of stream numbers would make two
    of them draw identical values for the same replication and round."""
    assert (gm.STREAM_SERVICE, gm.STREAM_BREAKDOWN, gm.STREAM_ORDERS, gm.STREAM_CAPACITY, gm.STREAM_RELEASE) == (0, 1, 2, 3, 4)
    rounds = np.arange(2000)
    streams = {"service": (gm.STREAM_SERVICE, 1), "orders": (gm.STREAM_ORDERS, 0), "release": (gm.STREAM_RELEASE, 0),
               "breakdown": (gm.STREAM_BREAKDOWN, 1), "capacity": (gm.STREAM_CAPACITY, 0)}
    vals = {n: gm.keyed_value(1, 9, 0, 3, st, stn, rounds) for n, (st, stn) in streams.items()}
    names = list(vals)
    for i in range(len(names)):
        for j in range(i + 1, len(names)):
            same = (vals[names[i]] == vals[names[j]]).mean()
            assert same < 0.01, (names[i], names[j], same)
    # a service station index never reproduces another station, and rounds are not interchangeable with stations
    s1, s2 = gm.keyed_value(1, 9, 0, 3, 0, 1, rounds), gm.keyed_value(1, 9, 0, 3, 0, 2, rounds)
    assert (s1 == s2).mean() < 0.01
    # the engine itself uses these streams: a run with random orders and random release changes if either stream changes
    cfg = Config(method="push", release_rate=0.5, release_pattern="random", order_rate=0.5, order_pattern="random",
                 capacity=0.8, horizon=300, warmup=50)
    h = simulate(cfg, seed=2, reps=1, keep_history=True).history
    assert (h["arr"][:, 0] != h["rel"][:, 0]).any()


def test_each_word_of_the_key_changes_the_value():
    base = (1, 20261110, 0, 4, 2, 1, 55)
    v0 = int(gm.keyed_value(*base))
    for i in range(7):
        changed = list(base)
        changed[i] += 1
        assert int(gm.keyed_value(*changed)) != v0, i
    # and the plant version is word 0 of the key, so a fix to a rule that leaves the version alone leaves machine luck alone
    assert int(gm.keyed_value(2, 5, 0, 0, 0, 1, 1)) != int(gm.keyed_value(1, 5, 0, 0, 0, 1, 1))
    cfg = Config(method="conwip", cap=4, order_rate=0.7, order_pattern="random", horizon=200, warmup=50)
    assert simulate(cfg, seed=4, reps=2, keep_history=True).history["arr"].tolist() == \
        simulate(cfg, seed=4, reps=2, keep_history=True).history["arr"].tolist()
    assert simulate(cfg.with_(plant_version=2), seed=4, reps=2, keep_history=True).history["arr"].tolist() != \
        simulate(cfg, seed=4, reps=2, keep_history=True).history["arr"].tolist()


# ----------------------------------------------------------------------------------------------------------
# Settings by hand: round_cap, load, SCV, utilization
# ----------------------------------------------------------------------------------------------------------

def test_round_cap_rounds_to_the_nearest_card_halves_up():
    cases = {0.5: 1, 1.0: 1, 1.49: 1, 1.5: 2, 2.5: 3, 12.8: 13, 14.4: 14, 17.6: 18, 19.2: 19, 8.4: 8, 5.6: 6, 7.5: 8, 16.0: 16}
    for x, want in cases.items():
        assert gm.round_cap(x) == want, (x, gm.round_cap(x))
    assert Config(method="conwip", cap=7.5).cap == 8 and Config(method="conwip", cap=12.8).cap == 13
    assert Config(method="conwip", cap=0.2).cap == 1  # never fewer than one card


def test_load_scv_and_utilization_by_hand():
    # load is order rate over the LOWEST station capacity, and capacity is already p / k
    c = Config(method="arrival", capacity=(0.8, 0.7, 0.9), order_rate=0.63)
    assert abs(c.load() - 0.9) < 1e-12
    assert abs(Config(method="push", release_rate=0.5, capacity=(0.8, 0.5, 0.9)).load() - 1.0) < 1e-12  # no orders: release rate
    c2 = Config(method="arrival", capacity=0.4, k=2, order_rate=0.3)  # success chance 0.8, capacity 0.4
    assert abs(c2.load() - 0.75) < 1e-12 and c2.success_ppm() == [800000] * 3
    assert math.isnan(Config(method="conwip", cap=3).load())
    # SCV is (1 - p) / k: 0.2 for the base plant, and it moves with the success chance
    assert all(abs(x - 0.2) < 1e-12 for x in Config(method="arrival", order_rate=0.5).scv())
    assert all(abs(x - 0.1) < 1e-12 for x in c2.scv())
    for e, want in ((0.05, 0.16), (0.10, 0.12), (0.20, 0.04)):
        assert abs(Config(method="arrival", capacity=0.8 * (1 + e), order_rate=0.5).scv()[0] - want) < 1e-12
    # utilization is throughput over the lowest capacity, measured: capacity 1, 3 cards literal ships 0.5 per round
    cfg = Config(method="conwip", capacity=(1.0, 0.5, 1.0), cap=20, hand_off="none", horizon=3000, warmup=500)
    r = simulate(cfg, reps=1)
    assert abs(r.mean("throughput") - 0.5) < 0.003
    assert abs(r.mean("utilization") - r.mean("throughput") / 0.5) < 1e-12 and 0.98 < r.mean("utilization") < 1.02
    cfg2 = Config(method="arrival", capacity=(1.0, 0.8, 1.0), order_rate=0.4, hand_off="none", horizon=3000, warmup=500)
    assert abs(simulate(cfg2, reps=1).mean("utilization") - 0.5) < 0.01  # 0.4 / 0.8, not 0.4 / 1.0
    d = Config(method="arrival", capacity=(1.0, 0.8, 1.0), order_rate=0.4).as_dict()
    assert abs(d["load"] - 0.5) < 1e-12 and d["min_capacity"] == 0.8 and len(d["scv"]) == 3


# ----------------------------------------------------------------------------------------------------------
# Hand cases for the metric conventions
# ----------------------------------------------------------------------------------------------------------

def test_unfinished_orders_use_the_wait_convention_and_include_floor_jobs():
    """Capacity 1, one order per round, release on arrival. Under none a job ships 3 rounds after arrival, so at the end
    of the last round (index T - 1) the orders that arrived in the last 3 rounds are unfinished, with waits so far of
    2, 1 and 0 rounds (ship round minus arrival round, as for a shipped job). Literal ships after 6 rounds: ages 5 to 0.
    These are floor jobs, since arrival on release leaves nothing outside."""
    for h, n, ages in (("none", 3, (2, 1, 0)), ("literal", 6, (5, 4, 3, 2, 1, 0))):
        r = simulate(Config(method="arrival", capacity=1.0, order_rate=1.0, hand_off=h, horizon=400, warmup=100), reps=1)
        assert r.mean("unfinished_orders") == n, (h, r.mean("unfinished_orders"))
        assert abs(r.mean("unfinished_age_mean") - sum(ages) / n) < 1e-12
        assert r.mean("unfinished_age_max") == ages[0]
    # a backlog outside: orders 2 per round, 3 cards under none ship 1 per round, so the backlog grows by 1 per round.
    cfg = Config(method="conwip", capacity=1.0, cap=3, order_rate=2.0, hand_off="none", horizon=300, warmup=100)
    r = simulate(cfg, reps=1, keep_history=True)
    ref = _reference_metrics(cfg, _explicit(cfg, 0, 0))
    assert r.mean("unfinished_orders") == ref["unfinished_orders"] > 200
    assert abs(r.mean("unfinished_age_max") - ref["unfinished_age_max"]) < 1e-12
    assert abs(r.mean("unfinished_age_mean") - ref["unfinished_age_mean"]) < 1e-9
    # By hand: 2 orders arrive every round, 600 in 300 rounds, and jobs ship in order, so with N shipped the oldest
    # unfinished order is job N. It arrived in round N // 2, and its age at the end of round 299 is 299 - N // 2.
    # (The old check compared the age to 299, which is the age of an order that arrived in round 0, and was disabled.)
    shipped = 600 - r.mean("unfinished_orders")
    assert r.mean("unfinished_age_max") == 299 - shipped // 2, (shipped, r.mean("unfinished_age_max"))
    assert r.mean("unfinished_age_max") < 299


def test_growth_rates_run_from_the_warm_up_to_the_last_round():
    """Capacity 1, 3 cards under none ships exactly 1 per round once full. Orders at 2 per round. Backlog grows by
    exactly 1 per round, so growth from the warm up is 1 and not the smaller figure measured from round 0."""
    cfg = Config(method="conwip", capacity=1.0, cap=3, order_rate=2.0, hand_off="none", horizon=500, warmup=100)
    r = simulate(cfg, reps=1)
    assert abs(r.mean("backlog_growth") - 1.0) < 1e-12, r.mean("backlog_growth")
    assert r.mean("floor_growth") == 0.0
    g = r.growth()
    assert g["outside_backlog"]["growing"] and not g["outside_backlog"]["level_is_steady"]
    assert not g["floor_wip"]["growing"] and g["customer_wait_is_steady"] is False
    rec = r.record()
    assert rec["growth"]["outside_backlog"]["growth_per_round"]["mean"] == 1.0
    # push above capacity floods the floor by (release - capacity) per round
    r = simulate(Config(method="push", capacity=1.0, release_rate=1.25, hand_off="none", horizon=2500, warmup=500), reps=1)
    assert abs(r.mean("floor_growth") - 0.25) < 1e-3 and r.growth()["floor_wip"]["growing"]


def test_held_fraction_says_whether_the_cap_binds():
    full = Config(method="conwip", capacity=1.0, cap=3, order_rate=2.0, hand_off="none", horizon=400, warmup=100)
    assert simulate(full, reps=1).mean("held_fraction") == 1.0
    loose = Config(method="conwip", capacity=1.0, cap=30, order_rate=0.5, hand_off="none", horizon=400, warmup=100)
    assert simulate(loose, reps=1).mean("held_fraction") == 0.0
    assert math.isnan(simulate(Config(method="conwip", capacity=1.0, cap=3, hand_off="none", horizon=400, warmup=100),
                               reps=1).mean("held_fraction"))  # no order stream


def test_floor_wip_excludes_the_warm_up_and_cycle_time_is_by_ship_round():
    """Capacity 1, one order per round, release on arrival, none: a job ships 3 rounds after release, so floor WIP is 3
    from round 2 on, and 1 and 2 in rounds 0 and 1. Over all 200 rounds it would average 2.985. With a warm up of 100
    it is exactly 3. Throughput is 100 shipments over 100 measured rounds."""
    cfg = Config(method="arrival", capacity=1.0, order_rate=1.0, hand_off="none", horizon=200, warmup=100)
    r = simulate(cfg, reps=1, keep_history=True)
    floor = np.cumsum(r.history["rel"][:, 0]) - np.cumsum(r.history["shp"][:, 0])
    assert floor[:3].tolist() == [1, 2, 3] and floor.mean() == 2.985
    assert r.mean("floor_wip") == 3.0 and r.mean("throughput") == 1.0 and r.mean("backlog") == 0.0
    # cycle time and wait count jobs that SHIP at or after the warm up, not jobs released or arrived after it. An
    # outage at Station 2 from round 90 to 109 holds up jobs released before round 100 that ship after it.
    cfg = Config(method="arrival", capacity=1.0, order_rate=0.5, hand_off="none", outages=((2, 90, 20),), horizon=300,
                 warmup=100)
    r = simulate(cfg, reps=1, keep_history=True)
    a, rl, sh = r.job_times(0)
    want = (sh - rl)[sh >= 100].mean()
    assert abs(r.mean("floor_cycle_time") - want) < 1e-12 and r.mean("jobs_measured") == (sh >= 100).sum()
    assert abs(r.mean("customer_wait") - (sh - a)[sh >= 100].mean()) < 1e-12
    assert abs(want - (sh - rl)[rl >= 100].mean()) > 0.1 and abs(want - (sh - rl)[a >= 100].mean()) > 0.1  # other windows differ


# ----------------------------------------------------------------------------------------------------------
# Push that replans
# ----------------------------------------------------------------------------------------------------------

def test_replanning_starts_after_the_warm_up_and_sets_the_rate_from_the_last_window():
    """Capacity 1, none, no orders, release 2 per round, replan every 10 rounds, warm up 50. Before round 60 the planned
    rate holds. The window opens at round 50 (the line has been full for a long time), at round 60 the rate becomes the
    shipments of rounds 50 to 59 over 10, which is 1.0, and it stays 1.0. A replan counted from round 0 would have
    used the first window, when the line was still filling."""
    cfg = Config(method="push", capacity=1.0, release_rate=2.0, replan_every=10, hand_off="none", horizon=200, warmup=50)
    rel = simulate(cfg, reps=1, keep_history=True).history["rel"][:, 0]
    assert (rel[:60] == 2).all() and (rel[60:] == 1).all(), rel[:70].tolist()
    # a rate below capacity stays put: window shipments equal the planned release
    cfg = Config(method="push", capacity=1.0, release_rate=0.5, replan_every=10, hand_off="none", horizon=300, warmup=50)
    rel = simulate(cfg, reps=1, keep_history=True).history["rel"][:, 0]
    assert rel[60:].sum() == 120 and rel[:60].sum() == 30
    # a window that ships nothing (outage at Station 3 from 60 to 69) sets the next window's rate to 0, and the rate
    # recovers because the jobs stuck on the floor ship in that next window
    cfg = Config(method="push", capacity=1.0, release_rate=1.0, replan_every=10, hand_off="none", horizon=200, warmup=50,
                 outages=((3, 60, 10),))
    h = simulate(cfg, reps=1, keep_history=True).history
    assert h["shp"][60:70, 0].sum() == 0 and (h["rel"][:70, 0] == 1).all()
    assert (h["rel"][70:80, 0] == 0).all() and (h["rel"][80:, 0] == 1).all()
    # with an empty line it stays at 0 for good: 0.025 per round releases at rounds 39, 79, ..., the job released at 39
    # ships at 42, so the window 50 to 59 releases and ships nothing, the floor is empty, and the rate becomes 0 forever
    cfg = Config(method="push", capacity=1.0, release_rate=0.025, replan_every=10, hand_off="none", horizon=300, warmup=50)
    h = simulate(cfg, reps=1, keep_history=True).history
    assert np.nonzero(h["rel"][:, 0])[0].tolist() == [39] and np.nonzero(h["shp"][:, 0])[0].tolist() == [42]
    # while a job in flight keeps the rate alive: 0.05 per round releases at 59, which ships at 62, inside the next window
    cfg = Config(method="push", capacity=1.0, release_rate=0.05, replan_every=10, hand_off="none", horizon=300, warmup=50)
    h = simulate(cfg, reps=1, keep_history=True).history
    assert h["rel"][60:70, 0].sum() == 0 and h["shp"][60:70, 0].sum() == 1 and h["rel"][70:80, 0].sum() == 1
    # an uneven window: capacity 0.8, release 2.0, rate after the first replan is the measured output over 10 rounds
    cfg = Config(method="push", capacity=0.8, release_rate=2.0, replan_every=10, hand_off="none", horizon=100, warmup=30)
    h = simulate(cfg, seed=5, reps=1, keep_history=True).history
    for t in range(40, 100, 10):  # replans at 40, 50, ...: rate = shipments in the 10 rounds before / 10, even pacing
        win = h["shp"][t - 10:t, 0].sum()
        assert h["rel"][t:t + 10, 0].sum() == win, (t, win, h["rel"][t:t + 10, 0].sum())


def test_replan_matches_the_explicit_simulation_exactly():
    for rep in (0, 1, 2):
        cfg = Config(method="push", capacity=0.8, release_rate=1.1, replan_every=25, hand_off="literal", horizon=400,
                     warmup=60, order_rate=0.7, order_pattern="random")
        r = simulate(cfg, seed=8, reps=1, rep0=rep, keep_history=True)
        ex = _explicit(cfg, 8, rep)
        want = np.array([sum(1 for v in ex["rel"].values() if v == t) for t in range(400)])
        assert (r.history["rel"][:, 0] == want).all(), rep


def test_replan_every_must_be_a_positive_whole_number_and_push_only():
    for bad in (0, -5, 2.5):
        try:
            Config(method="push", release_rate=0.5, replan_every=bad)
            raise RuntimeError(f"replan_every={bad} was accepted")
        except ValueError:
            pass
    try:
        Config(method="conwip", cap=3, replan_every=10)
        raise RuntimeError("replan on conwip was accepted")
    except ValueError:
        pass


# ----------------------------------------------------------------------------------------------------------
# Release rules that the recorded tests rely on
# ----------------------------------------------------------------------------------------------------------

def test_push_at_the_order_rate_with_even_pacing_is_release_on_arrival():
    """Why a test cell needs a release rate different from the order rate: with steady orders and even release pacing at
    the same rate, push releases on the very round an order arrives, so it IS release on arrival, round by round."""
    for h in ("literal", "none"):
        base = dict(capacity=0.8, horizon=1500, warmup=300, hand_off=h)
        a = simulate(Config(method="arrival", order_rate=0.8, **base), seed=3, reps=3, keep_history=True)
        p = simulate(Config(method="push", release_rate=0.8, order_rate=0.8, **base), seed=3, reps=3, keep_history=True)
        assert (a.history["rel"] == p.history["rel"]).all() and (a.history["shp"] == p.history["shp"]).all()
        # at 0.9 against orders 0.85 it is not the same (an order can miss a slot)
        a2 = simulate(Config(method="arrival", order_rate=0.85, **base), seed=3, reps=3, keep_history=True)
        p2 = simulate(Config(method="push", release_rate=0.9, order_rate=0.85, **base), seed=3, reps=3, keep_history=True)
        assert (a2.history["rel"] != p2.history["rel"]).any()


def test_release_on_arrival_never_ships_a_job_later_than_another_rule_with_the_same_luck():
    """The ordering behind A5. With the same plant values a job released earlier cannot ship later (a first in first
    out tandem line is monotone in its arrival times), so release on arrival has the shortest wait of any method, job
    by job, and a cap or a fixed rate can only match or lose to it."""
    for h in ("literal", "none"):
        for rep in range(4):
            base = dict(capacity=0.8, horizon=900, warmup=100, hand_off=h, order_rate=0.76, order_pattern="random")
            a = simulate(Config(method="arrival", **base), seed=3, reps=1, rep0=rep, keep_history=True).job_times(0)[2]
            for other in (Config(method="conwip", cap=7, **base), Config(method="conwip", cap=10, **base),
                          Config(method="push", release_rate=0.9, **base), Config(method="push", release_rate=0.7, **base)):
                o = simulate(other, seed=3, reps=1, rep0=rep, keep_history=True).job_times(0)[2]
                n = min(len(a), len(o))
                assert (a[:n] <= o[:n]).all(), (h, rep, other.method)


def test_a_fixed_rate_above_the_order_rate_can_release_an_order_later_than_arrival():
    """The correction to A5: with a release rate above the order rate an order can still miss its slot, so push is not
    always as good as release on arrival. Even pacing at 0.9 has a round with no slot, and an order that arrives in it
    waits a round."""
    base = dict(capacity=0.8, horizon=1500, warmup=300, hand_off="none", order_rate=0.85)
    a = simulate(Config(method="arrival", **base), seed=3, reps=1, keep_history=True).job_times(0)[1]
    p = simulate(Config(method="push", release_rate=0.9, **base), seed=3, reps=1, keep_history=True).job_times(0)[1]
    n = min(len(a), len(p))
    assert (p[:n] > a[:n]).any() and not (p[:n] < a[:n]).any()


# ----------------------------------------------------------------------------------------------------------
# gate_sweeps.py: plants, W0, cells, derived columns, verdicts, refusal rules
# ----------------------------------------------------------------------------------------------------------

def test_error_modes_separate_capacity_from_variability():
    scv = lambda e, mode: round(min(Config(method="arrival", capacity=gs.plant(e, mode=mode)[1], order_rate=0.5).scv()), 6)  # noqa: E731
    assert [scv(e, "success") for e in (0.0, 0.05, 0.10, 0.20)] == [0.2, 0.16, 0.12, 0.04]
    assert [scv(e, "plan") for e in (0.0, 0.05, 0.10, 0.20, -0.2)] == [0.2] * 5
    plan, caps = gs.plant(0.10, mode="plan")
    assert abs(plan - 0.8 / 1.1) < 1e-12 and caps == (0.8, 0.8, 0.8)
    plan, caps = gs.plant(0.10)
    assert plan == 0.8 and all(abs(c - 0.88) < 1e-12 for c in caps)
    for c in gs.build("e2b_steady_scv", "report")[:50]:
        assert abs(c.factors["scv"] - 0.2) < 1e-9 and c.factors["capacity"] == 0.8
    seen = {round(c.factors["scv"], 4) for c in gs.build("e2b_capacity_error", "report")}
    assert {0.2, 0.16, 0.12, 0.04} <= seen
    k = {(c.factors["k"], round(c.factors["scv"], 3), c.factors["capacity"]) for c in gs.build("scv_at_fixed_capacity", "report")}
    assert k == {(1, 0.6, 0.4), (2, 0.1, 0.4)}


def test_w0_and_the_headroom_cap_by_hand():
    """W0 = order rate x raw time, rounded up. Raw time 6.75 literal (3 / 0.8 + 3) and 3.75 none, with the true capacity."""
    assert abs(gs.raw_time("literal") - 6.75) < 1e-12 and abs(gs.raw_time("none") - 3.75) < 1e-12
    want = {(0.90, "literal"): 5, (0.95, "literal"): 6, (1.00, "literal"): 6,    # 4.86, 5.13, 5.40
            (0.90, "none"): 3, (0.95, "none"): 3, (1.00, "none"): 3}              # 2.70, 2.85, 3.00 (exactly 3)
    for (u, h), w in want.items():
        assert gs.w0(u * 0.8, h) == w, (u, h)
        assert gs.headroom_cap(u * 0.8, h) == w + 4
    assert gs.headroom_cap(0.8, "literal") == 10 and gs.headroom_cap(0.8, "none") == 7
    # W0 from a result record's own settings, and for an unbalanced line (raw time adds 1 / capacity per station)
    rec = {"settings": Config(method="conwip", cap=3, order_rate=0.8, hand_off="literal").as_dict()}
    assert gs.w0_from_record(rec) == 6
    assert gs.w0(0.7, "none", (0.8, 0.7, 0.8)) == int(math.ceil(0.7 * (1 / 0.8 + 1 / 0.7 + 1 / 0.8) - 1e-9)) == 3
    # a cell with a bigger loop: capacity 1, W / 6 means 6 cards are exactly enough at rate 1
    assert gs.w0(1.0, "literal", (1.0, 1.0, 1.0)) == 6 and gs.w0(1.0, "none", (1.0, 1.0, 1.0)) == 3


def test_the_cap_is_sized_from_the_same_wrong_figure_as_the_push_rate():
    """Blocker 2. At orders 0.80 the planner's figure for each station is 0.80 / (1 + e) and the raw time the planner
    believes is 3 / figure (none) or 3 / figure + 3 (literal). By hand, W0 = order rate x that, rounded up:
      e = 5%:  figure 0.7619, none 3.9375 x 0.8 = 3.15 -> 4, literal 6.9375 x 0.8 = 5.55 -> 6
      e = 10%: figure 0.7273, none 4.125 x 0.8 = 3.30 -> 4, literal 7.125 x 0.8 = 5.70 -> 6
      e = 20%: figure 0.6667, none 4.5 x 0.8 = 3.60 -> 4, literal 7.5 x 0.8 = 6.00 -> 6 (exactly 6)
    The true plant gives 3 (none, exactly 3.00) and 6 (literal, 5.40), so the planner's none cap is one card larger."""
    by_hand = {(0.05, "none"): 4, (0.10, "none"): 4, (0.20, "none"): 4,
               (0.05, "literal"): 6, (0.10, "literal"): 6, (0.20, "literal"): 6}
    for (e, h), w in by_hand.items():
        figure = 0.8 / (1 + e)
        assert gs.w0(0.8, h, (figure,) * 3) == w, (e, h)
        assert gs.cell_caps(h)[(1.0, e)] == w + 4
    assert gs.cell_caps("none")[(1.0, 0.05)] == 8 and gs.headroom_cap(0.8, "none") == 7   # larger than the true plant's
    assert gs.cell_caps("literal")[(1.0, 0.05)] == 10
    # stable cells: the planner is right, so the cap comes from true capacity
    assert gs.cell_caps("literal")[(0.9, None)] == 9 and gs.cell_caps("none")[(0.95, None)] == 7
    # and the very figure that sizes the cap is the push release rate of that error's cell
    for c in gs.sweep_recorded_tests():
        f = c.factors
        if f["method_label"] == "push_plan" and f["orders"] == "steady" and f["error"] in gs.RT_ERRORS:
            for h in gs.HAND_OFFS:
                assert gs.headroom_cap(0.8, h, capacities=(c.cfg.release_rate,) * 3) == gs.cell_caps(h)[(1.0, f["error"])]


def test_the_requirement_on_push_floor_wip_by_arithmetic():
    """Item 5. With a backlog the CONWIP floor WIP equals the cap, so RT2 asks of push: floor WIP of at least
    cap / 0.70, and by Little's Law (push ships at its release rate 0.8 / (1 + e)) a floor time of at least that
    divided by the rate. By hand: literal cap 10 needs 14.29 jobs, so 18.75, 19.64 and 21.43 rounds at e = 5, 10, 20%.
    None cap 8 needs 11.43 jobs, so 15.00, 15.71 and 17.14 rounds."""
    want = {"literal": (10, 14.2857, {0.05: 18.75, 0.10: 19.6429, 0.20: 21.4286}),
            "none": (8, 11.4286, {0.05: 15.0, 0.10: 15.7143, 0.20: 17.1429})}
    for h, (cap, jobs, times) in want.items():
        for e, rounds in times.items():
            assert gs.cell_caps(h)[(1.0, e)] == cap
            need = cap / gs.RT["WIP_RATIO_MAX"]
            assert abs(need - jobs) < 1e-4 and abs(need / (0.8 / (1 + e)) - rounds) < 1e-3, (h, e)


def test_with_a_backlog_the_conwip_floor_wip_is_the_cap():
    """Orders 0.8 a round against a cap of 2, which ships about 0.3 (literal) or 0.5 (none), so an order always waits:
    after release the floor holds exactly 2 jobs. The cap, and nothing else, sets the CONWIP floor WIP."""
    for h in ("literal", "none"):
        r = simulate(Config(method="conwip", cap=2, capacity=0.8, order_rate=0.8, hand_off=h, horizon=1500, warmup=200),
                     seed=2, reps=3, keep_history=True)
        floor = np.cumsum(r.history["rel"], axis=0) - np.cumsum(r.history["shp"], axis=0)
        waiting = np.cumsum(r.history["arr"], axis=0) - np.cumsum(r.history["rel"], axis=0) > 0
        assert waiting.sum() > 3000 and (floor[waiting] == 2).all(), h


def test_recorded_numbers_come_from_the_json_file_only():
    """Blocker 3. The module takes every threshold, K, the seed, the horizon, the warm up and the cell list from
    probe/recorded_tests.json. Proof: a copy of the probe folder with a changed file gives different caps, cells,
    seed and horizon in a fresh Python process."""
    import json
    import shutil
    import subprocess
    import tempfile
    assert gs.RT is gs.REC["thresholds"] and gs.BASE_SEED == gs.REC["seed"]
    src = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "gate_sweeps.py"), encoding="utf-8").read()
    for token in ("20261110", "0.005", "BINDING_MIN\": 0.5"):
        assert token not in src, token
    here = os.path.dirname(os.path.abspath(__file__))
    with tempfile.TemporaryDirectory() as d:
        for name in ("gate_model.py", "gate_sweeps.py", "recorded_tests.json"):
            shutil.copy(os.path.join(here, name), d)
        rec = json.loads(json.dumps(REFERENCE))
        rec["thresholds"]["K"], rec["seed"], rec["horizon"] = 6, 77, 3000
        rec["cells"]["errors_low_plan"] = [0.2]
        rec["cells"]["errors_capture"] = [0.2]
        json.dump(rec, open(os.path.join(d, "recorded_tests.json"), "w"))
        code = ("import gate_sweeps as gs; c = gs.sweep_recorded_tests(); "
                "print(gs.headroom_cap(0.8, 'literal'), gs.BASE_SEED, c[0].cfg.horizon, "
                "len([x for x in c if x.factors['method_label'] == 'push_margin']))")
        out = subprocess.run([sys.executable, "-I", "-c", f"import sys; sys.path.insert(0, {d!r}); " + code],
                             capture_output=True, text=True, check=True).stdout.split()
    assert out == [str(6 + 6), "77", "3000", "2"], out   # W0 6 + K 6, seed, horizon, 1 margin cell per pattern
    # a file that lacks a key is refused
    with tempfile.TemporaryDirectory() as d:
        bad = dict(gs.REC)
        bad = {k: v for k, v in bad.items() if k != "seed"}
        p = os.path.join(d, "r.json")
        json.dump(bad, open(p, "w"))
        try:
            gs.load_recorded(p)
            raise RuntimeError("a file without a seed was accepted")
        except ValueError:
            pass


def test_the_report_table_of_numbers_is_the_file():
    """The report quotes every recorded number in tables and sentences generated from the file. If the file changes and
    the report does not, this fails, so the two cannot drift. python3 probe/gate_sweeps.py --numbers --write refreshes it."""
    text = open(gs.REPORT_DOC, encoding="utf-8").read()
    gs.configure(REAL_FILE)
    try:
        assert gs.refreshed_report(text) == text
        assert not gs.report_is_stale()
        a, b = text.index(gs.NUMBERS_START), text.index(gs.NUMBERS_END) + len(gs.NUMBERS_END)
        assert text[a:b] == gs.numbers_table()
        a, b = text.index(gs.DERIVED_START), text.index(gs.DERIVED_END) + len(gs.DERIVED_END)
        assert text[a:b] == gs.derived_tables()
    finally:
        gs.configure(REFERENCE)
    assert "recorded_tests.json" in text
    # every quoted number names a value the code computes
    assert set(gs.PROSE_NUMBER.findall(text)) <= set(gs.prose_values())
    # the refusal when the numbers differ from those the sentences were written for
    assert gs.argument_problems(f"<!-- prose written for numbers sha256 {gs.numbers_hash()} -->") == []
    assert gs.argument_problems("<!-- prose written for numbers sha256 0000000000000000 -->") != []
    assert gs.argument_problems("no line at all") != []
    # sync_numbers repairs a stale table in a copy
    import tempfile
    with tempfile.NamedTemporaryFile("w", suffix=".md", delete=False) as fh:
        fh.write("x\n" + gs.NUMBERS_START + "\nstale\n" + gs.NUMBERS_END + "\ny\n")
    assert gs.sync_numbers(fh.name) and not gs.sync_numbers(fh.name)
    assert gs.numbers_table() in open(fh.name).read()
    os.unlink(fh.name)


def test_recorded_test_cells_are_what_the_report_says():
    cells = gs.sweep_recorded_tests()
    nconwip = gs.cap_curve_max()
    per_pattern = (3 * (nconwip + 1)      # CONWIP curves and release on arrival at u = 0.90, 0.95, 1.00
                   + 4 + 3                # push at plan for e = 5, 10, 20% and the boundary, push at 0.9 times plan
                   + 3 * (2 + 2)          # misjudged high: push at plan, arrival, two CONWIP caps
                   + 3)                   # push at the course's three rates
    assert len(cells) == 2 * per_pattern and nconwip == 20
    by = lambda **kw: [c for c in cells if all(c.factors.get(k) == v for k, v in kw.items())]  # noqa: E731
    steady = [c for c in cells if c.factors["orders"] == "steady"]
    assert {c.cfg.stations for c in cells} == {3} and {c.cfg.capacity for c in cells} == {(0.8, 0.8, 0.8)}
    assert {round(min(c.cfg.scv()), 9) for c in cells} == {0.2}  # SCV is 0.2 in every cell by construction
    assert {(c.cfg.horizon, c.cfg.warmup) for c in cells} == {(gs.REC["horizon"], gs.REC["warmup"])}
    for u in (0.9, 0.95, 1.0):
        assert len(by(orders="steady", orders_over_capacity=u, method_label="arrival")) == 1
        assert len([c for c in steady if c.factors["orders_over_capacity"] == u and c.factors["method_label"].startswith("conwip_")]) == 20
    assert sorted(c.factors["error"] for c in by(orders="steady", method_label="push_plan")) == sorted(
        [0.05, 0.10, 0.20, 0.0, -0.05, -0.10, -0.20])
    for c in by(orders="steady", method_label="push_plan"):
        e = c.factors["error"]
        assert abs(c.cfg.release_rate - 0.8 / (1 + e)) < 1e-12
        if e >= 0:
            assert c.cfg.order_rate == 0.8 and abs(c.factors["load_at_plan"] - (1 + e)) < 1e-6
        else:  # orders sit at the planner's figure, which is above true capacity
            assert abs(c.cfg.order_rate - c.cfg.release_rate) < 1e-12 and c.cfg.order_rate > 0.8
            assert abs(c.factors["load_at_plan"] - 1.0) < 1e-6
    rates = sorted(c.factors["rate_over_capacity"] for c in by(orders="steady", method_label="push_rate"))
    assert rates == [0.6208, 0.776, 0.9312]
    assert all(c.extra["keep_reps"] for c in cells)
    # CONWIP and arrival cells do not depend on the planner's error, so they are shared across errors
    assert all("error" not in c.factors for c in cells if c.factors["method_label"].startswith(("conwip", "arrival")))
    # every cell a test reads is in the sweep, for both hand offs and both patterns, and the full list is the sweep
    for pat in gs.RT_PATTERNS:
        for h in gs.HAND_OFFS:
            full = gs.sweep_keys(pat, h)
            assert len(full) == per_pattern
            for rt in gs.RT_TESTS:
                assert gs.needed_keys(rt, pat, h) <= full, rt


def test_every_decisive_push_cell_differs_from_release_on_arrival_by_mechanics():
    """Release schedules only (no throughput, no WIP, no outcome). For each push cell of the recorded tests, run push and
    release on arrival with the same orders and luck for 1,500 rounds and compare WHEN jobs are released. Decisive
    cells (planner's figure below orders) release fewer jobs than arrival, by about (orders - rate) per round, and
    in many rounds differently. Cells where the figure equals the orders (the boundary cell, and the analytic cells
    where the planner's figure is above true capacity and orders sit at that figure) ARE release on arrival, which is why
    they carry no claim. Push never releases ahead of arrival."""
    _check_decisive_push_cells()


def _check_decisive_push_cells():
    T, reps = 1500, 2
    for c in gs.sweep_recorded_tests():
        if c.factors["orders"] != "steady" or not c.factors["method_label"].startswith("push"):
            continue
        cfg = c.cfg.with_(hand_off="literal")
        differ, lag = gs.release_schedule_gap(cfg, rounds=T, reps=reps)
        lam, r = cfg.order_rate, cfg.release_rate
        label = c.factors["method_label"]
        if label == "push_plan" and abs(r - lam) < 1e-12:
            assert differ == 0 and lag == 0, "the boundary cell should equal release on arrival"
            continue
        if r < lam:
            assert differ >= 50, (c.name, differ)
            assert lag >= 0.5 * (lam - r) * T * reps, (c.name, lag)
        elif abs(r - lam) < 1e-12:
            assert differ == 0 and lag == 0, c.name  # the planner's figure equals the orders, so push is release on arrival
        else:
            assert lag >= 0, (c.name, lag)
    # push never gets ahead of arrival at any round
    cfg = gs.sweep_recorded_tests()[-1].cfg.with_(hand_off="none", horizon=800, warmup=100)
    a = simulate(cfg.with_(method="arrival", release_rate=None), seed=1, reps=2, keep_history=True).history["rel"]
    p = simulate(cfg, seed=1, reps=2, keep_history=True).history["rel"]
    assert (np.cumsum(p, axis=0) <= np.cumsum(a, axis=0)).all()


def test_derived_column_cost_ratio():
    class R:  # a stand in for Result with two known replications
        rep_metrics = {"floor_wip": np.array([2.0, 4.0]), "backlog": np.array([3.0, 5.0])}
    out = gs._derive_cost_ratio(None, R)
    for ratio in (0, 0.25, 0.5, 1, 2, 4):
        costs = [ratio * 2 + 3, ratio * 4 + 5]
        assert abs(out[f"cost_ratio_{ratio}"]["mean"] - sum(costs) / 2) < 1e-12 and out[f"cost_ratio_{ratio}"]["n"] == 2
    assert len(out) == 6


def test_derived_column_course_profit_by_hand():
    class R:
        rep_metrics = {"throughput": np.array([0.04, 0.03, 0.05]), "floor_wip": np.array([10.0, 20.0, 30.0])}
    col = gs._derive_course_profit(None, R)["course_profit"]
    assert abs(col["mean"] - (70 + 40 + 70) / 3) < 1e-9  # 100 x 0.04 / 0.05 - 10 and so on


def test_derived_column_recovery_on_a_made_up_history():
    """One arrival and one shipment per round, except Station 2's outage (rounds 600 to 609) ships nothing, and then
    2 per round for 10 rounds. Replication 0 recovers, replication 1 never ships again after the outage.
    Open orders before are 0. After the outage they are 10, then 9, 8, ... so they are back to 1 (base + 1) 8 rounds
    after the outage ends. Peak above base is 10 for both. Floor WIP is the same here because arrival is release."""
    T = 1000
    arr = np.ones((T, 2), np.int64)
    shp = np.ones((T, 2), np.int64)
    shp[600:610, :] = 0
    shp[610:620, 0] = 2
    shp[610:, 1] = 0
    cell = type("C", (), {"cfg": Config(method="arrival", order_rate=1.0, capacity=1.0, outages=((2, 600, 10),),
                                         horizon=T, warmup=100)})
    res = type("R", (), {"history": {"arr": arr, "rel": arr.copy(), "shp": shp}})
    out = gs._derive_recovery(cell, res)
    # replication 1 keeps accumulating: open orders reach 400 by the last round, replication 0 peaks at 10
    assert out["peak_open_orders_above_base"]["mean"] == (10.0 + 400.0) / 2
    rep0 = np.cumsum(arr[:, 0]) - np.cumsum(shp[:, 0])
    assert rep0[609] == 10 and rep0[618] == 1 and rep0[619] == 0
    assert out["rounds_to_recover_open_orders"]["mean"] == 8.0 and out["rounds_to_recover_open_orders"]["n"] == 1
    assert out["fraction_recovered"]["mean"] == 0.5
    assert out["peak_floor_wip_above_base"]["n"] == 2


def _noise(n):
    """Three zero mean patterns within +/- 1, so a ratio of two metrics with different patterns has a real interval."""
    a = np.linspace(-1, 1, n)
    out = [a]
    for freq in (1.3, 0.7):
        b = np.cos(freq * np.arange(n))
        out.append((b - b.mean()) / np.abs(b - b.mean()).max())
    return out


def _fake_records(overrides=None, patterns=("steady",), drop=None):
    """Made up records for the recorded_tests sweep. The numbers are invented and say nothing about the plant: they
    exist to exercise the verdict code, by making a world where every test passes and then breaking one thing.
    overrides: {(metric, label, u, e, rate, hand_off): mean}. drop: a function of a cell key that removes the cell."""
    overrides = overrides or {}
    n = gs.REC["replications"]
    na, nb, nc = _noise(n)

    def vals(metric, label, u, e, rr, h):
        head = {}
        for (uu, _), cap in gs.cell_caps(h).items():
            head[uu] = max(head.get(uu, 0), cap)
        ceiling = min(u * 0.8, 0.8)
        w = int(label.split("_")[1]) if label.startswith("conwip_") else None
        mean = {"backlog": 2.0, "floor_cycle_time": 10.0, "backlog_growth": 0.0, "floor_growth": 0.0,
                "held_fraction": 1.0 if u >= 1 else 0.2}.get(metric)
        if metric == "throughput":
            if w is not None:
                mean = ceiling * (0.985 if (u in head and w >= head[u]) else (0.9 if u not in head else 0.5))
            elif label == "arrival":
                mean = ceiling
            elif label == "push_plan":
                mean = min(0.8 / (1 + e), 0.8)
            elif label == "push_margin":
                mean = 0.7
            else:
                mean = rr * 0.8
        elif metric == "floor_wip":
            if w is not None:
                mean = float(w)                   # a binding cap holds exactly w jobs
            elif label == "arrival":
                mean = 6.0 if u < 1 else 40.0
            elif label == "push_plan":
                mean = 20.0 if e > 0 else 40.0
            elif label == "push_margin":
                mean = 8.0
            else:
                mean = {0.6208: 3.0, 0.776: 5.0, 0.9312: 17.0}.get(rr, 5.0)
        elif metric == "customer_wait":
            mean = 15.0 if w is not None else (60.0 if label == "push_plan" and e > 0 else 12.0)
        elif metric == "floor_growth":
            if label == "push_plan" and e < 0:
                mean = 0.8 / (1 + e) - 0.8
            elif label == "arrival":
                mean = (u - 1) * 0.8 if u > 1 else (0.01 if u == 1 else 0.0)
        mean = overrides.get((metric, label, u, e, rr, h), mean)
        pattern = nb if label.startswith("push") else (nc if label == "arrival" else na)
        return list(np.round(mean + 0.01 * mean * pattern, 6))

    recs = []
    for c in gs.sweep_recorded_tests():
        f = c.factors
        if f["orders"] not in patterns:
            continue
        for h in ("literal", "none"):
            u, e, rr, lab = f["orders_over_capacity"], f.get("error"), f.get("rate_over_capacity"), f["method_label"]
            if drop and drop(gs._key(f["orders"], h, lab, u, e, rr)):
                continue
            rv = {m: vals(m, lab, u, e, rr, h) for m in ("throughput", "floor_wip", "backlog", "floor_cycle_time",
                                                          "customer_wait", "backlog_growth", "floor_growth", "held_fraction")}
            recs.append({"sweep": "recorded_tests", "cell": c.name + "|" + h, "factors": dict(f, hand_off=h),
                         "settings": c.cfg.with_(hand_off=h).as_dict(), "seed": gs.REC["seed"], "replications": n,
                         "rep_values": rv, "metrics": {"throughput": {"mean": float(np.mean(rv["throughput"]))}}})
    return recs


def test_verdicts_in_a_world_built_to_pass():
    v = gs.verdicts(_fake_records())
    assert v["summary"] == {"RT1": True, "RT2": True, "RT3": True, "RT4": True, "RT6": True}
    assert v["go"] is True and v["complete"] and v["integrity"] == [] and not any(v["straddles"].values())
    assert "RT5" not in v["summary"] and "RT5" not in v["straddles"]       # RT5 is reported only
    lit, non = v["patterns"]["steady"]["literal"], v["patterns"]["steady"]["none"]
    assert lit["cells"]["u=0.9"] == {"w0_from_planner_figure": 5, "cap": 9, "w0_true": 5}
    assert lit["cells"]["u=1.0 e=0.05"] == {"w0_from_planner_figure": 6, "cap": 10, "w0_true": 6}
    assert non["cells"]["u=1.0 e=0.2"] == {"w0_from_planner_figure": 4, "cap": 8, "w0_true": 3}   # the planner's figure adds a card
    assert [c["cell"] for c in lit["RT1"]] == ["u=0.9", "u=0.95", "u=1.0 e=0.05", "u=1.0 e=0.1", "u=1.0 e=0.2"]
    assert [c["cell"] for c in lit["RT2"]] == ["e=0.05", "e=0.1", "e=0.2"] and [c["cell"] for c in lit["RT3"]] == ["u=0.9", "u=0.95"]
    assert [c["cell"] for c in lit["RT4"]] == ["e=0.1", "e=0.2"] and len(lit["RT5"]) == 1 and len(lit["RT6"]) == 3
    assert abs(lit["RT2"][0]["estimate"] - 0.5) < 0.01 and abs(non["RT2"][0]["estimate"] - 0.4) < 0.01
    # the direct answer: in the made up world the headroom cap is the smallest that works
    small = lit["smallest_cap_meeting_rt1"]
    assert small["u=0.9"]["cap"] == 9 and small["u=0.9"]["cards_above_w0_true"] == 4 and small["u=1.0"]["cap"] == 10
    assert small["u=1.0"]["cards_above_w0_from_planner_figure"] == {"0.05": 4, "0.1": 4, "0.2": 4}
    assert len(lit["analytic_A2"]) == 3 and all(abs(a["predicted_growth"] - (a["orders_over_capacity"] - 1) * 0.8) < 1e-12
                                                  for a in lit["analytic_A2"])
    assert all(abs(a["push_floor_growth"] - a["predicted_growth"]) < 1e-3 for a in lit["analytic_A2"])


def test_rt2_requires_matched_output_so_a_cap_that_ships_less_cannot_pass():
    """Blocker 1. A cap that ships 3% less than push at e = 5% and holds half the WIP used to give a go. Now it fails."""
    v = gs.verdicts(_fake_records({("throughput", "conwip_10", 1.0, None, None, "literal"): 0.74}))
    c = v["patterns"]["steady"]["literal"]["RT2"][0]          # e = 5%: push ships 0.8 / 1.05 = 0.762, the cap 0.74
    assert c["cell"] == "e=0.05" and c["wip_met"] is True and c["output_match"]["met"] is False and c["met"] is False
    assert abs(c["output_match"]["estimate"] - 0.74 / (0.8 / 1.05)) < 1e-3
    assert v["summary"]["RT1"] is True      # 0.74 is 92.5% of the ceiling, so RT1 alone would have let it through
    assert v["summary"]["RT2"] is False and v["go"] is False
    # at the threshold the output cell is flagged as straddling
    v = gs.verdicts(_fake_records({("throughput", "conwip_10", 1.0, None, None, "literal"): 0.8 / 1.05}))
    assert v["patterns"]["steady"]["literal"]["RT2"][0]["output_match"]["straddles"] and v["straddles"]["RT2"]


def test_rt2_reports_the_push_floor_wip_it_needs_and_a_cap_that_does_not_bind_is_not_counted():
    v = gs.verdicts(_fake_records())
    lit = v["patterns"]["steady"]["literal"]["RT2"]
    assert [c["cap"] for c in lit] == [10, 10, 10]
    assert all(abs(c["push_floor_wip_needed"] - 10 / 0.7) < 1e-9 for c in lit)
    assert [round(c["push_floor_time_needed"], 3) for c in lit] == [18.75, 19.643, 21.429]
    assert all("reported_customer_wait_ratio_against_push" in c for c in lit)
    assert all(abs(c["reported_customer_wait_ratio_against_push"]["estimate"] - 15.0 / 60.0) < 0.01 for c in lit)
    v = gs.verdicts(_fake_records({("held_fraction", "conwip_10", 1.0, None, None, "literal"): 0.1}))
    cells = v["patterns"]["steady"]["literal"]["RT2"]
    assert all(not c["counted"] for c in cells) and not v["summary"]["RT2"] and not v["go"]   # nothing counted is not support
    v = gs.verdicts(_fake_records({("floor_wip", "push_plan", 1.0, 0.2, None, "literal"): 11.0}))   # push WIP below 10 / 0.7
    assert not v["summary"]["RT2"] and v["summary"]["RT1"] and not v["go"]


def test_rt1_growth_bound_decides_in_stable_cells_and_not_the_90_percent():
    """Item 7. In a stable cell the bound of 0.005 jobs a round asks for about 99.3% of the ceiling, so the 90% never
    decides there. By hand: 1 - 0.005 / 0.72 = 0.9931 at u = 0.90 and 1 - 0.005 / 0.76 = 0.9934 at u = 0.95."""
    v = gs.verdicts(_fake_records())
    c9, c95, c10 = v["patterns"]["steady"]["literal"]["RT1"][0], v["patterns"]["steady"]["literal"]["RT1"][1], \
        v["patterns"]["steady"]["literal"]["RT1"][2]
    assert abs(c9["output_fraction_asked_by_growth_bound"] - (1 - 0.005 / 0.72)) < 1e-12 and 0.9930 < c9["output_fraction_asked_by_growth_bound"] < 0.9932
    assert 0.9934 < c95["output_fraction_asked_by_growth_bound"] < 0.9935
    assert c9["decided_by"] == c95["decided_by"] == "growth bound" and c10["decided_by"] == "output fraction"
    assert c10["backlog_growth"]["bound"] is None and c9["backlog_growth"]["bound"] == 0.005
    # output at 95% of the ceiling passes the 90% and still fails RT1 when the backlog grows 0.02 a round
    v = gs.verdicts(_fake_records({("throughput", "conwip_10", 0.95, None, None, "literal"): 0.95 * 0.76,
                                   ("backlog_growth", "conwip_10", 0.95, None, None, "literal"): 0.02}))
    c = v["patterns"]["steady"]["literal"]["RT1"][1]
    assert c["output_met"] is True and c["growth_ok"] is False and c["met"] is False and not v["summary"]["RT1"]
    # and the cell no longer counts for RT3, since its wait depends on the horizon
    assert [c["counted"] for c in v["patterns"]["steady"]["literal"]["RT3"]] == [True, False]
    assert v["summary"]["RT3"] is True       # only the counted cell decides
    # growth at orders equal to capacity is reported and does not decide
    v = gs.verdicts(_fake_records({("backlog_growth", "conwip_10", 1.0, None, None, "literal"): 0.05}))
    assert v["summary"]["RT1"] and v["patterns"]["steady"]["literal"]["RT1"][2]["backlog_growth"]["mean"] > 0.04
    # output short at the 90% line fails RT1 in a standing backlog cell
    v = gs.verdicts(_fake_records({("throughput", "conwip_10", 1.0, None, None, "none"): 0.8 * 0.85,
                                   ("throughput", "conwip_8", 1.0, None, None, "none"): 0.8 * 0.85}))
    assert not v["summary"]["RT1"] and not v["go"]


def test_the_direct_answer_smallest_cap_also_has_to_satisfy_the_growth_bound():
    """Item 11. A cap of 9 at u = 0.95 reaches 96% of the ceiling but its backlog grows 0.01 a round, so the smallest
    cap that works there is 10. Without the growth rule the answer would be 9. At u = 1 there is no growth bound."""
    w = {("throughput", "conwip_9", 0.95, None, None, "literal"): 0.96 * 0.76,
         ("backlog_growth", "conwip_9", 0.95, None, None, "literal"): 0.01,
         ("throughput", "conwip_9", 1.0, None, None, "literal"): 0.96 * 0.8,
         ("backlog_growth", "conwip_9", 1.0, None, None, "literal"): 0.03}
    small = gs.verdicts(_fake_records(w))["patterns"]["steady"]["literal"]["smallest_cap_meeting_rt1"]
    assert small["u=0.95"]["cap"] == 10 and small["u=0.95"]["cards_above_w0_true"] == 4 and small["u=0.95"]["uses_growth_bound"]
    assert small["u=1.0"]["cap"] == 9 and not small["u=1.0"]["uses_growth_bound"]
    assert small["u=1.0"]["cards_above_w0_true"] == 3 and small["u=1.0"]["cards_above_w0_from_planner_figure"]["0.05"] == 3


def test_rt3_is_one_sentence_about_stable_cells_against_release_on_arrival():
    """Item 8. RT3 no longer joins a saving at one load to a wait at another. It is a stable cell comparison with release
    on arrival, and the customer wait against push at plan is reported inside the cells where RT2 measures the saving."""
    v = gs.verdicts(_fake_records())
    lit = v["patterns"]["steady"]["literal"]
    assert [c["cell"] for c in lit["RT3"]] == ["u=0.9", "u=0.95"] and all(abs(c["estimate"] - 15 / 12) < 0.01 for c in lit["RT3"])
    assert all("reported_customer_wait_ratio_against_push" in c for c in lit["RT2"])
    v = gs.verdicts(_fake_records({("customer_wait", "conwip_10", 0.95, None, None, "none"): 12.5,
                                   ("customer_wait", "conwip_7", 0.95, None, None, "none"): 12.5}))
    assert not v["summary"]["RT3"] and v["go"]          # a failed sub claim does not touch go


def test_rt4_can_still_fail_when_go_holds():
    """Final review, finding 1. All standing backlog cells read one CONWIP record, so RT2 at e = 5% forces the cap to ship
    0.8 / 1.05 = 0.762. By hand that recovers (0.762 - 0.727) / (0.8 - 0.727) = 0.476 of the gap at e = 10% and
    (0.762 - 0.667) / (0.8 - 0.667) = 0.714 at e = 20%. So a threshold of 0.50 could barely fail under a go, and 0.75
    can fail in both cells. It asks for output of 0.727 + 0.75 x 0.0727 = 0.782 at e = 10%, the stricter cell."""
    ask = gs.go_asks()
    assert abs(ask["output"] - 0.8 / 1.05) < 1e-12 and not ask["fraction_can_decide"] and ask["capture_live"]
    assert abs(ask["capture"][0.1]["share_at_go_output"] - 0.476) < 1e-3 and abs(ask["capture"][0.2]["share_at_go_output"] - 0.714) < 1e-3
    assert abs(ask["capture_output"] - 0.7818) < 1e-3
    # RT4 needs every cell, so it can fail if any one cell's share is below the threshold. At 0.60 the e = 10% cell can
    # (0.476) and the e = 20% cell cannot (0.714). At 0.45 neither can
    # RT1's floor counts too: at an output fraction of 0.99 go forces 0.792, the shares are 0.89 and 0.94, and 0.75 cannot fail
    for capture, fraction, live in ((0.60, 0.9, True), (0.45, 0.9, False), (0.75, 0.99, False)):
        low = json.loads(json.dumps(REFERENCE))
        low["thresholds"].update(CAPTURE_MIN=capture, OUTPUT_FRACTION=fraction)
        gs.configure(low)
        try:
            assert gs.go_asks()["capture_live"] is live and gs.prose_values()["capture_live"] == ("can" if live else "cannot")
        finally:
            gs.configure(REFERENCE)
    v = gs.verdicts(_fake_records())
    c10, c20 = v["patterns"]["steady"]["literal"]["RT4"]
    assert abs(c10["estimate"] - (0.788 - 0.8 / 1.1) / (0.8 - 0.8 / 1.1)) < 0.01 and abs(c20["estimate"] - (0.788 - 0.8 / 1.2) / (0.8 - 0.8 / 1.2)) < 0.01
    # the case that matters: the cap ships just above what RT2 needs, go holds, and RT4 fails in both cells
    just = 0.765
    w = {("throughput", "conwip_10", 1.0, None, None, h): just for h in gs.HAND_OFFS}
    w.update({("throughput", "conwip_8", 1.0, None, None, "none"): just})
    v = gs.verdicts(_fake_records(w))
    assert [c["met"] for c in v["patterns"]["steady"]["literal"]["RT4"]] == [False, False] and not v["summary"]["RT4"]
    assert v["summary"]["RT1"] and v["summary"]["RT2"] and v["go"] is True
    # RT4 can fail alone when push ships more than planned, and go does not change
    v = gs.verdicts(_fake_records({("throughput", "push_plan", 1.0, 0.1, None, "literal"): 0.76}))
    assert v["patterns"]["steady"]["literal"]["RT4"][0]["met"] is False and v["go"] is True
    # on the threshold is a straddle
    v = gs.verdicts(_fake_records({("throughput", "conwip_10", 1.0, None, None, "literal"): 0.8 / 1.2 + 0.75 * (0.8 - 0.8 / 1.2)}))
    assert v["straddles"]["RT4"]


def test_go_needs_the_output_the_report_says_and_the_90_percent_never_decides():
    """Final review, finding 1. A cap shipping 92.5% of capacity meets RT1 and fails go, through RT2's output match. A
    cap shipping 0.765 passes. Any output below 90% fails RT1 and also fails RT2, so the 90% cannot change go."""
    below = {("throughput", "conwip_10", 1.0, None, None, "literal"): 0.74}
    v = gs.verdicts(_fake_records(below))
    assert v["summary"]["RT1"] and not v["summary"]["RT2"] and not v["go"]
    assert gs.go_asks()["output_fraction_floor"] < gs.go_asks()["output"]
    v = gs.verdicts(_fake_records({("throughput", "conwip_10", 1.0, None, None, "literal"): 0.68}))
    assert not v["summary"]["RT1"] and not v["summary"]["RT2"]


def test_a_stable_cap_that_never_holds_an_order_passes_the_growth_bound_and_says_so():
    """Final review, finding 2. Release on arrival has no outside backlog, so a cap that never binds passes the stable
    half of RT1. The record reports the held fraction, so the reader can see that the cap did nothing."""
    w = {("held_fraction", "conwip_9", 0.9, None, None, "literal"): 0.0}
    v = gs.verdicts(_fake_records(w))
    c = v["patterns"]["steady"]["literal"]["RT1"][0]
    assert c["cell"] == "u=0.9" and c["met"] is True and c["held_fraction"] == 0.0 and c["growth_ok"] is True
    assert all("held_fraction" in c for c in v["patterns"]["steady"]["literal"]["RT1"])
    assert v["patterns"]["steady"]["literal"]["RT1"][2]["held_fraction"] == 1.0
    text = open(gs.REPORT_DOC, encoding="utf-8").read()
    assert "does not create a growing backlog" in text and "keeps the backlog from growing" not in text


def test_the_report_defines_hand_off():
    """Final review, finding 5. Go requires both hand off values, so the report has to say what they are."""
    text = open(gs.REPORT_DOC, encoding="utf-8").read()
    assert "* **Hand off:**" in text and "**Literal**" in text and "**None**" in text


def test_release_settings_cannot_hide_a_recorded_cell():
    """Final review. Release settings mean nothing to CONWIP or release on arrival, so changing one is the same plant."""
    base = dict(capacity=0.8, order_rate=0.72)
    for extra in (dict(release_pattern="random"), dict(release_rate=0.5)):   # Config itself refuses replan_every here
        assert gs.settings_refusal(Config(method="conwip", cap=7, **base, **extra), pending=True) is not None, extra
        assert gs.settings_refusal(Config(method="arrival", **base, **extra), pending=True) is not None, extra
    # for push the same setting does change the plant
    assert gs.settings_refusal(Config(method="push", release_rate=0.8 / 1.05, order_rate=0.8, release_pattern="random"), pending=True) is None


def test_the_real_file_runs_end_to_end_on_made_up_records():
    """The hand checks use fixed numbers, so this is the check on the file itself: every cell a test reads is in its
    sweep, the decisive push cells differ from release on arrival by mechanics, and the verdict code finishes. It says
    nothing about go, since the records are made up."""
    gs.configure(REAL_FILE)
    try:
        for pat in gs.RT_PATTERNS:
            for h in gs.HAND_OFFS:
                for rt in gs.RT_TESTS:
                    assert gs.needed_keys(rt, pat, h) <= gs.sweep_keys(pat, h), (rt, pat, h)
        _check_decisive_push_cells()
        v = gs.verdicts(_fake_records())
        assert v["complete"] and v["integrity"] == [] and set(v["summary"]) == set(gs.RT_DECIDED)
        for rt in gs.RT_DECIDED:
            assert gs.rerun_cells(rt)
    finally:
        gs.configure(REFERENCE)


def test_a_file_with_values_that_make_no_sense_is_refused_when_it_loads():
    """Second review of the fixes. Each of these passed the load and the suite, and some fixed a no go before any run."""
    import tempfile
    cases = [("cells", "errors_capture", [0.15]), ("cells", "orders_stable", [0.9, 1.0]), ("cells", "orders_stable", [1.05]),
             ("cells", "orders_standing", 0.99), ("top", "replications", 1), ("thresholds", "BINDING_MIN", 1.5),
             ("cells", "errors_low_plan", [0.0, 0.2]), ("cells", "errors_low_plan", [-0.1, 0.2]), ("cells", "errors_high_plan", [0.1]),
             ("cells", "error_boundary", 0.1), ("top", "rerun_replications", 200), ("thresholds", "CAPTURE_MIN", 1.2),
             ("thresholds", "CAPTURE_MIN", -0.1), ("thresholds", "OUTPUT_MATCH_MIN", 1.2), ("thresholds", "BACKLOG_GROWTH_MAX", -0.01)]
    with tempfile.TemporaryDirectory() as d:
        path = os.path.join(d, "r.json")
        for group, key, value in cases:
            bad = json.loads(json.dumps(REFERENCE))
            (bad if group == "top" else bad[group])[key] = value
            json.dump(bad, open(path, "w"))
            try:
                gs.load_recorded(path)
                raise RuntimeError(f"{key} = {value} was accepted")
            except ValueError as e:
                assert "recorded_tests.json" in str(e), (key, value, e)
        json.dump(REFERENCE, open(path, "w"))
        assert gs.load_recorded(path) == REFERENCE
    assert set(gs.CODE_FILES) >= {"gate_model.py", "gate_sweeps.py", "test_gate_model.py", "round_contract.py", "slide_rules.py"}


def test_the_settings_guard_ignores_what_a_method_never_reads():
    """Final review nits. None of these changes the plant, so none may hide a recorded cell."""
    base = dict(method="conwip", cap=7, capacity=0.8, order_rate=0.72)
    for extra in (dict(cards=3), dict(plant_version=2), dict(outages=((2, 100, 0),)), dict(outages=((2, 99999, 5),)),
                  dict(order_rate=0.720002)):
        assert gs.settings_refusal(Config(**dict(base, **extra)), pending=True) is not None, extra
    assert gs.settings_refusal(Config(method="arrival", cap=7, capacity=0.8, order_rate=0.72), pending=True) is not None
    assert gs.settings_refusal(Config(**dict(base, outages=((2, 100, 5),))), pending=True) is None   # a real outage differs


def test_the_owners_choices_break_no_check_and_refresh_the_report():
    """Final review, finding 4. A copy of the project with other numbers: the generated parts of the report follow, the
    report is stale until refreshed, the approval line refuses a stale report, and hand derived checks still pass."""
    import glob
    import json
    import shutil
    import subprocess
    import tempfile
    here = os.path.dirname(os.path.abspath(__file__))
    with tempfile.TemporaryDirectory() as d:
        os.makedirs(os.path.join(d, "probe"))
        os.makedirs(os.path.join(d, "docs"))
        for f in glob.glob(os.path.join(here, "*.py")):
            shutil.copy(f, os.path.join(d, "probe"))
        shutil.copy(gs.REPORT_DOC, os.path.join(d, "docs", "gate_report.md"))
        rec = json.loads(json.dumps(REAL_FILE))
        rec["thresholds"].update(K=3, WIP_RATIO_MAX=0.8, CAPTURE_MIN=0.4, OUTPUT_MATCH_MIN=0.98, OUTPUT_FRACTION=0.85)
        rec["cells"].update(errors_low_plan=[0.1, 0.2], errors_capture=[0.2], orders_stable=[0.85])
        rec["horizon"] = 4000
        json.dump(rec, open(os.path.join(d, "probe", "recorded_tests.json"), "w"))
        run = lambda *a: subprocess.run([sys.executable, *a], cwd=os.path.join(d, "probe"), capture_output=True, text=True)  # noqa: E731
        r = run("gate_sweeps.py", "--approval-line")
        assert r.returncode == 2 and "differ" in r.stderr, r.stderr
        r = run("gate_sweeps.py", "--numbers", "--write")
        assert r.returncode == 0, r.stderr
        text = open(os.path.join(d, "docs", "gate_report.md"), encoding="utf-8").read()
        assert "<!--n:K-->3<!--/n-->" in text and "<!--n:ratio_pct-->80%<!--/n-->" in text and "<!--n:horizon-->4,000<!--/n-->" in text
        assert "| u 0.85, planner right |" in text and "u 0.90, planner right" not in text and "e 5%" not in text.split(gs.DERIVED_END)[0].split(gs.DERIVED_START)[1]
        # the generated parts are fresh, but the sentences were written for other numbers, so approval is refused
        r = run("gate_sweeps.py", "--approval-line")
        assert r.returncode == 2 and "reread" in r.stderr.lower(), r.stderr
        assert run("gate_sweeps.py", "--numbers", "--reworded").returncode == 0
        assert run("gate_sweeps.py", "--approval-line").returncode == 0
        r = run("test_gate_model.py", "--only", "test_verdicts_in_a_world_built_to_pass,test_w0_and_the_headroom_cap_by_hand,"
                "test_rt4_can_still_fail_when_go_holds,test_the_report_table_of_numbers_is_the_file,"
                "test_the_real_file_runs_end_to_end_on_made_up_records")
        assert r.returncode == 0 and "5 passed, 0 failed" in r.stdout, r.stdout + r.stderr
        # the two cases the code can see are named in the refusal, and every other change is refused as well
        for change, cells, word in ((dict(OUTPUT_FRACTION=0.99), dict(errors_low_plan=[0.1, 0.2], errors_capture=[0.2]), "output fraction"),
                                    (dict(K=5), dict(errors_low_plan=[0.05, 0.25], errors_capture=[0.25]), "differs across errors"),
                                    (dict(CUSTOMER_RATIO_MIN=1.3), dict(errors_low_plan=[0.1, 0.2], errors_capture=[0.2]), "written for")):
            rec["thresholds"].update(dict(OUTPUT_FRACTION=0.85, K=3, CUSTOMER_RATIO_MIN=1.1), **change)
            rec["cells"].update(cells)
            json.dump(rec, open(os.path.join(d, "probe", "recorded_tests.json"), "w"))
            assert run("gate_sweeps.py", "--numbers", "--write").returncode == 0
            r = run("gate_sweeps.py", "--approval-line")
            assert r.returncode == 2 and word in r.stderr, (change, r.stdout, r.stderr)
            assert run("gate_sweeps.py", "--numbers", "--reworded").returncode == 0
            assert run("gate_sweeps.py", "--approval-line").returncode == 0


def test_rt5_is_reported_and_never_decides():
    """Item 10. Cap steps are exactly 20% (literal, 10 to 12) or 25% (none, 8 to 10), never smaller than the 20% rate
    step, so the comparison does not favour the cap. The ratio is also given per percent of change in the control.
    Made up WIP: rate step adds 12 jobs, a 2 card step adds 2, so the ratio is 6 and per percent 6 (literal) or 7.5 (none)."""
    v = gs.verdicts(_fake_records())
    lit, non = v["patterns"]["steady"]["literal"]["RT5"][0], v["patterns"]["steady"]["none"]["RT5"][0]
    assert (lit["cap"], lit["cap_above"], round(lit["cap_step"], 6)) == (10, 12, 0.2)
    assert (non["cap"], non["cap_above"], round(non["cap_step"], 6)) == (8, 10, 0.25)
    assert lit["cap_step"] >= lit["rate_step"] - 1e-12 and non["cap_step"] >= non["rate_step"]
    assert abs(lit["ratio"][0] - 6.0) < 0.1 and abs(lit["ratio_per_percent_of_control_change"][0] - 6.0) < 0.1
    assert abs(non["ratio"][0] - 6.0) < 0.1 and abs(non["ratio_per_percent_of_control_change"][0] - 7.5) < 0.15
    assert lit["reported_only"] and "met" not in lit
    bad = gs.verdicts(_fake_records({("floor_wip", "push_rate", 1.0, None, 0.9312, "literal"): 8.0}))
    assert bad["go"] is True and bad["summary"] == v["summary"]       # nothing RT5 does changes a verdict
    assert bad["patterns"]["steady"]["literal"]["RT5"][0]["ratio"][0] < 2


def test_rt6_uses_the_whole_interval_and_reports_growth_at_load_1():
    v = gs.verdicts(_fake_records())
    c = v["patterns"]["steady"]["literal"]["RT6"][0]
    assert c["met"] and c["threshold"] == [0.9, 1.1] and abs(c["estimate"] - 0.5) < 0.01
    assert c["arrival_floor_growth"]["mean"] > 0 and c["arrival_level_depends_on_horizon"] is True
    assert "mean" in c["push_floor_growth"]
    # a push floor WIP within 10% of release on arrival fails, and an interval across the line straddles
    v = gs.verdicts(_fake_records({("floor_wip", "arrival", 1.0, None, None, "literal"): 21.0}))
    assert not v["summary"]["RT6"] and v["go"]
    v = gs.verdicts(_fake_records({("floor_wip", "arrival", 1.0, None, None, "literal"): 20.0 / 0.9}))
    assert v["straddles"]["RT6"] and not v["summary"]["RT6"] and v["go"]


def test_missing_cells_fail_the_verdict_and_the_full_cell_list_is_required():
    """Item 12. Dropping any one cell the sweep builds, even one no test reads, fails go. Dropping a cell a test reads
    fails that test."""
    full = gs.verdicts(_fake_records())
    assert full["go"] is True
    # a cell that RT1 and RT3 read
    v = gs.verdicts(_fake_records(drop=lambda k: k == gs._key("steady", "literal", "conwip_10", 0.95)))
    assert v["go"] is False and v["complete"] is False and not v["summary"]["RT1"] and not v["summary"]["RT3"]
    assert v["patterns"]["steady"]["literal"]["RT1"][1]["missing"] == ["conwip_10"]
    assert any("conwip_10" in m for m in v["patterns"]["steady"]["literal"]["missing"])
    # a cell that no test reads (push at 0.9 times plan) still makes the list incomplete
    v = gs.verdicts(_fake_records(drop=lambda k: k[2] == "push_margin" and k[1] == "none"))
    assert v["go"] is False and v["complete"] is False and not any(v["summary"].values())
    # a missing push cell fails RT2, RT4 and RT6, and a missing release on arrival cell fails RT3 and RT6
    v = gs.verdicts(_fake_records(drop=lambda k: k[1] == "none" and k[2] == "push_plan" and k[4] == 0.2))
    assert [c["cell"] for c in v["patterns"]["steady"]["none"]["RT2"] if c.get("missing")] == ["e=0.2"]
    assert not v["summary"]["RT2"] and not v["summary"]["RT4"] and not v["summary"]["RT6"]
    v = gs.verdicts(_fake_records(drop=lambda k: k[2] == "arrival" and k[3] == 0.9))
    assert not v["summary"]["RT3"] and not v["go"]
    # a whole hand off value, or all steady orders, missing
    assert gs.verdicts(_fake_records(drop=lambda k: k[1] == "none"))["go"] is False
    only_random = gs.verdicts(_fake_records(patterns=("random",)))
    assert only_random["go"] is False and not any(only_random["summary"].values())
    # missing random cells do not touch go, since random orders never decide
    v = gs.verdicts(_fake_records(patterns=("steady", "random"), drop=lambda k: k[0] == "random" and k[2] == "arrival"))
    assert v["go"] is True and set(v["patterns"]) == {"steady", "random"} and v["patterns"]["random"]["literal"]["missing"]


def test_straddling_is_flagged_for_every_threshold_a_test_can_cross():
    """Item 13. The flag covers the output fraction and the growth bound (RT1), the WIP ratio and the output match
    (RT2), the customer ratio (RT3), the capture share (RT4) and the gap (RT6). Each is made to sit on its threshold."""
    assert not any(gs.verdicts(_fake_records())["straddles"].values())
    cases = {
        "RT1": {("backlog_growth", "conwip_10", 0.95, None, None, "literal"): 0.005},              # growth bound
        "RT1 output": {("throughput", "conwip_10", 1.0, None, None, "literal"): 0.9 * 0.8},       # 90% of the ceiling
        "RT2": {("floor_wip", "push_plan", 1.0, 0.2, None, "literal"): 10 / 0.7},                  # 0.70
        "RT3": {("customer_wait", "conwip_10", 0.95, None, None, "literal"): 1.1 * 12.0},          # 1.10
        "RT4": {("throughput", "conwip_10", 1.0, None, None, "literal"): 0.8 / 1.2 + 0.75 * (0.8 - 0.8 / 1.2)},
        "RT6": {("floor_wip", "arrival", 1.0, None, None, "literal"): 20.0 / 1.1},                 # push over arrival 1.10
    }
    for name, ov in cases.items():
        v = gs.verdicts(_fake_records(ov))
        key = name.split()[0]
        assert v["straddles"][key] is True, name
        assert v["summary"][key] is False, name
        if name == "RT1":
            c = v["patterns"]["steady"]["literal"]["RT1"][1]
            assert c["straddles"] and not c["growth_ok"]
    # a rerun is for a test that straddles: a clear pass or a clear fail is not flagged
    clear_fail = gs.verdicts(_fake_records({("customer_wait", "conwip_10", 0.95, None, None, "literal"): 13.0}))
    assert clear_fail["straddles"]["RT3"] is False and clear_fail["summary"]["RT3"] is False


def test_records_with_another_seed_horizon_or_replication_count_are_refused_by_the_verdict():
    recs = _fake_records()
    recs[3]["seed"] = 1
    v = gs.verdicts(recs)
    assert v["integrity"] and "seed" in v["integrity"][0] and not v["go"] and not v["complete"]
    recs = _fake_records()
    recs[5]["settings"]["horizon"] = 300
    assert gs.verdicts(recs)["integrity"] and not gs.verdicts(recs)["go"]
    recs = _fake_records()
    for r in recs:
        r["replications"] = 4
    assert gs.verdicts(recs)["integrity"] and not gs.verdicts(recs)["go"]
    recs = _fake_records()
    recs[0]["rep_values"]["throughput"] = recs[0]["rep_values"]["throughput"][:10]
    assert gs.verdicts(recs)["integrity"]


def test_a_declared_rerun_computes_only_the_named_test_from_only_its_cells():
    """Item 15. A rerun of RT2 reads the cells RT2 reads and gives RT2 alone. It has no go."""
    fake = _fake_records()
    need = {h: gs.needed_keys("RT2", "steady", h) for h in gs.HAND_OFFS}
    part = [r for r in fake if gs._key(r["factors"]["orders"], r["factors"]["hand_off"], r["factors"]["method_label"],
                                       r["factors"]["orders_over_capacity"], r["factors"].get("error"),
                                       r["factors"].get("rate_over_capacity")) in need[r["factors"]["hand_off"]]]
    assert len(part) == 2 * 4          # per hand off: one cap cell (shared by the three errors) and three push at plan cells
    v = gs.verdicts(part, only="RT2")
    assert v["only"] == "RT2" and v["go"] is None and v["summary"] == {"RT2": True} and v["complete"]
    assert v["patterns"]["steady"]["literal"]["RT1"] == [] and len(v["patterns"]["steady"]["literal"]["RT2"]) == 3
    assert gs.verdicts(part)["complete"] is False and gs.verdicts(part)["go"] is False     # a full verdict needs every cell
    short = [r for r in part if not (r["factors"]["method_label"] == "push_plan" and r["factors"]["hand_off"] == "none"
                                     and r["factors"].get("error") == 0.1)]
    assert gs.verdicts(short, only="RT2")["summary"] == {"RT2": False}
    try:
        gs.verdicts(part, only="RT9")
        raise RuntimeError("an unknown test was accepted")
    except ValueError:
        pass
    # rerun_cells picks exactly the cells of the test, steady orders, both hand offs
    cells = gs.rerun_cells("RT2")
    assert {c.factors["orders"] for c in cells} == {"steady"} and len(cells) == len(part)


def _tmp_repo(report_text, recorded_text, commit=True):
    import subprocess
    import tempfile
    d = tempfile.mkdtemp()
    os.makedirs(os.path.join(d, "docs"))
    os.makedirs(os.path.join(d, "probe"))
    paths = (os.path.join(d, "docs", "gate_report.md"), os.path.join(d, "probe", "recorded_tests.json"))
    for p, t in zip(paths + (os.path.join(d, "probe", "code.py"),), (report_text, recorded_text, "x = 1\n")):
        with open(p, "w") as fh:
            fh.write(t)
    git = lambda *a: subprocess.run(["git", "-c", "user.name=t", "-c", "user.email=t@t", "-c", "commit.gpgsign=false", *a],  # noqa: E731
                                    cwd=d, capture_output=True, check=True)
    git("init", "-q")
    if commit:
        git("add", "-A")
        git("commit", "-q", "-m", "x")
    return d, paths, git


def test_the_approval_guard_fails_closed():
    """Item 14 and final review finding 3. Approved means a positive approval line in the committed report, a matching
    hash of the committed report body, numbers and code, and no uncommitted change to any. Everything else is a refusal."""
    import shutil
    import tempfile
    rec = '{"a": 1}\n'
    code_text = "x = 1\n"
    body = "# Gate Report\n\n{status}\n\nBody.\n\n" + gs.RESULTS_MARKER + "\n\nNone.\n"
    h = gs.approval_hash(body.format(status="**Status: anything**"), rec.encode(), [code_text.encode()])
    line = f"**Status: APPROVED by Sagar on 2026-11-09, gate files sha256 {h}**"
    good = body.format(status=line)
    draft = body.format(status=f"**Status: {gs.DRAFT_MARKER}**")
    gs_problem = gs.approval_problem

    def problem(rp, jp):
        return gs_problem(rp, jp, [os.path.join(os.path.dirname(jp), "code.py")])

    made = []

    def repo(*a, **k):
        d, paths, git = _tmp_repo(*a, **k)
        made.append(d)
        return d, paths, git

    try:
        d, (rp, jp), git = repo(good, rec)
        assert problem(rp, jp) is None                  # the one way in
        # the draft marker, or no line at all, is refused
        d, (rp, jp), _ = repo(draft, rec)
        assert "awaits" in problem(rp, jp)
        d, (rp, jp), _ = repo("# Gate Report\n\nStatus: reviewed.\n", rec)              # the marker was just deleted
        assert "no single positive approval line" in problem(rp, jp)
        d, (rp, jp), _ = repo(f"# R\n\n`{line}`\n", rec)                                  # a mention is not a line
        assert problem(rp, jp) is not None
        d, (rp, jp), _ = repo(f"# R\n\n{line}\n\n{line}\n", rec)                          # two lines
        assert problem(rp, jp) is not None
        d, (rp, jp), _ = repo(good.replace("APPROVED", "approved"), rec)
        assert problem(rp, jp) is not None
        # a committed change to the code, the numbers or the report body voids it, and the results section does not
        for target, edit in ((lambda rp, jp: os.path.join(os.path.dirname(jp), "code.py"), "go = True\n"),
                             (lambda rp, jp: jp, '{"a": 9}\n')):
            d, (rp, jp), git = repo(good, rec)
            open(target(rp, jp), "w").write(edit)
            git("commit", "-qam", "change")
            assert "hash" in problem(rp, jp)
        d, (rp, jp), git = repo(good, rec)
        open(rp, "w").write(good.replace("Body.", "Easier body."))
        git("commit", "-qam", "change")
        assert "hash" in problem(rp, jp)
        d, (rp, jp), git = repo(good, rec)
        open(rp, "a").write("Results here.\n")
        git("commit", "-qam", "results")
        assert problem(rp, jp) is None
        # a results marker moved up takes text out of the body, so it voids. A second marker below the first does not
        d, (rp, jp), git = repo(good, rec)
        open(rp, "w").write(good.replace("Body.", gs.RESULTS_MARKER + "\n\nBody."))
        git("commit", "-qam", "moved")
        assert "hash" in problem(rp, jp)
        d, (rp, jp), git = repo(good, rec)
        open(rp, "a").write(gs.RESULTS_MARKER + "\n")
        git("commit", "-qam", "second")
        assert problem(rp, jp) is None
        # results may quote the draft marker or an approval line
        d, (rp, jp), git = repo(good, rec)
        open(rp, "a").write(f"Quoted: {gs.DRAFT_MARKER}\n\n{line}\n")
        git("commit", "-qam", "quote")
        assert problem(rp, jp) is None
        # an uncommitted change to the code is refused
        d, (rp, jp), git = repo(good, rec)
        open(os.path.join(os.path.dirname(jp), "code.py"), "a").write("# edit\n")
        assert "uncommitted" in problem(rp, jp)
        # a wrong hash (the file changed after approval, committed or not)
        d, (rp, jp), _ = repo(good, '{"a": 2}\n')
        assert "hash" in problem(rp, jp)
        # an approval written but not committed
        d, (rp, jp), _ = repo(good, rec, commit=False)
        assert "git cannot show" in problem(rp, jp)
        d, (rp, jp), git = repo(draft, rec)
        open(rp, "w").write(good)                                                          # edited in place, not committed
        assert problem(rp, jp) is not None
        # committed approval, then an uncommitted edit to either file
        d, (rp, jp), git = repo(good, rec)
        open(jp, "w").write('{"a": 3}\n')
        assert "uncommitted" in problem(rp, jp)
        d, (rp, jp), git = repo(good, rec)
        open(rp, "a").write("more\n")
        assert "uncommitted" in problem(rp, jp)
        # not a repository at all, a missing file, a missing git
        plain = tempfile.mkdtemp()
        made.append(plain)
        os.makedirs(os.path.join(plain, "docs"))
        open(os.path.join(plain, "docs", "gate_report.md"), "w").write(good)
        open(os.path.join(plain, "docs", "recorded_tests.json"), "w").write(rec)
        open(os.path.join(plain, "docs", "code.py"), "w").write(code_text)
        assert gs.approval_problem(os.path.join(plain, "docs", "gate_report.md"), os.path.join(plain, "docs", "recorded_tests.json")) is not None
        assert "cannot be read" in gs.approval_problem(os.path.join(plain, "nope.md"), jp)
        from unittest import mock
        d, (rp, jp), _ = repo(good, rec)
        with mock.patch.object(gs.subprocess, "run", side_effect=FileNotFoundError("git")):
            assert problem(rp, jp) is not None
    finally:
        for d in made:
            shutil.rmtree(d, ignore_errors=True)
    # the line Sagar pastes has the form the guard accepts
    pasted = gs.approval_line("2026-11-09")
    assert gs.APPROVED_LINE.fullmatch(pasted) and pasted.endswith(f"sha256 {gs.current_approval_hash()}**")
    # pasting the line in place of the status line does not change the hash
    text = open(gs.REPORT_DOC, encoding="utf-8").read()
    assert gs.report_body(text) == gs.report_body(gs.STATUS_LINE.sub(pasted, text, count=1))


def test_explore_smoke_and_report_refuse_before_approval():
    names = ["recorded_tests"]
    assert "recorded_tests" in gs.check_allowed(names, "explore", pending=True)
    assert gs.check_allowed(names, "explore", pending=False) is None
    assert gs.check_allowed(["e1_slack"], "report", pending=True) is not None and gs.check_allowed(["e1_slack"], "report", pending=False) is None
    # a sweep that would run recorded test cells under another name is refused too
    for n in ("e3_tight_caps", "e1_slack", "e2b_steady_scv"):
        assert "recorded test cell" in gs.check_allowed([n], "explore", pending=True), n
    assert gs.check_allowed(["e6_kanban", "course_robustness", "lumpy_release", "other_lines", "scv_at_fixed_capacity"],
                            "explore", pending=True) is None
    assert "recorded test cell" in gs.check_allowed(["e5_outage"], "explore", pending=True)  # its no outage controls match
    # smoke prints no numbers, so it runs. With --out it writes numbers, so it is refused for recorded cells
    assert gs.check_allowed(names, "smoke", pending=True) is None
    assert gs.check_allowed(["e3_tight_caps"], "smoke", pending=True) is None
    assert "recorded_tests" in gs.check_allowed(names, "smoke", pending=True, out="/tmp/x.json")
    assert "recorded test cell" in gs.check_allowed(["e3_tight_caps"], "smoke", pending=True, out="/tmp/x.json")
    assert gs.check_allowed(["e6_kanban"], "smoke", pending=True, out="/tmp/x.json") is None
    assert gs.check_allowed(names, "smoke", pending=False, out="/tmp/x.json") is None
    # the end to end command line refuses with exit code 2, whatever the real state of the report
    import contextlib
    import io
    from unittest import mock
    with mock.patch.object(gs, "approval_problem", return_value="not approved"):
        for argv in (["--sweep", "recorded_tests", "--mode", "explore", "--out", "/tmp/never_written.json"],
                     ["--sweep", "recorded_tests", "--mode", "smoke", "--out", "/tmp/never_written.json"],
                     ["--sweep", "e3_tight_caps", "--mode", "report"]):
            try:
                with contextlib.redirect_stderr(io.StringIO()):
                    gs.main(argv)
                raise RuntimeError(f"{argv} ran before approval")
            except SystemExit as e:
                assert e.code == 2, argv
        assert not os.path.exists("/tmp/never_written.json")
        # gate_model.py --settings applies the same match, shorter horizon and other hand off included
        assert gs.settings_refusal(Config(method="arrival", order_rate=0.72, horizon=300, warmup=50, hand_off="none")) is not None
        assert gs.settings_refusal(Config(method="conwip", cap=7, capacity=0.8, order_rate=0.95 * 0.8)) is not None
        assert gs.settings_refusal(Config(method="arrival", order_rate=0.5)) is None
    assert gs.settings_refusal(Config(method="arrival", order_rate=0.72), pending=False) is None
    # the real command line of gate_model.py refuses too: run it from a copy of the folder, which has no committed
    # report beside it and so can never count as approved, whatever state the real report is in
    import json
    import shutil
    import subprocess
    import tempfile
    here = os.path.dirname(os.path.abspath(__file__))
    with tempfile.TemporaryDirectory() as d:
        for name in ("gate_model.py", "gate_sweeps.py"):
            shutil.copy(os.path.join(here, name), d)
        json.dump(REFERENCE, open(os.path.join(d, "recorded_tests.json"), "w"))
        run = lambda cfg: subprocess.run([sys.executable, os.path.join(d, "gate_model.py"), "--settings", cfg, "--reps", "2"],  # noqa: E731
                                         capture_output=True, text=True)
        r = run('{"method": "arrival", "order_rate": 0.72, "horizon": 300, "warmup": 50}')
        assert r.returncode == 2 and "Refused" in r.stderr and r.stdout == ""
        r = run('{"method": "arrival", "order_rate": 0.5, "horizon": 300, "warmup": 50}')
        assert r.returncode == 0 and '"throughput"' in r.stdout


def test_report_mode_rules_seed_overwrite_and_the_one_declared_rerun():
    """Item 15, with the approval stubbed and the runner replaced by made up records, in a temporary results folder."""
    import contextlib
    import io
    import json
    import shutil
    import tempfile
    from unittest import mock
    fake = {gs._key(r["factors"]["orders"], r["factors"]["hand_off"], r["factors"]["method_label"],
                    r["factors"]["orders_over_capacity"], r["factors"].get("error"), r["factors"].get("rate_over_capacity")): r
            for r in _fake_records(patterns=("steady", "random"))}
    ran = []

    def stub(c, mode, seed, cache, reps=None):
        f = c.factors
        ran.append((c.name, reps))
        return fake[gs._key(f["orders"], f["hand_off"], f["method_label"], f.get("orders_over_capacity"), f.get("error"),
                            f.get("rate_over_capacity"))]

    def run(argv):
        err = io.StringIO()
        try:
            with contextlib.redirect_stderr(err), contextlib.redirect_stdout(io.StringIO()):
                gs.main(argv)
            return 0, err.getvalue()
        except SystemExit as e:
            return e.code, err.getvalue()

    d = tempfile.mkdtemp()
    try:
        canon = os.path.join(d, "gate_model.json")
        with mock.patch.object(gs, "approval_problem", return_value=None), mock.patch.object(gs, "RESULTS_DIR", d), \
                mock.patch.object(gs, "CANONICAL_OUT", canon), mock.patch.object(gs, "run_cell", stub):
            # other seeds are refused in report mode, and the recorded seed is the default
            code, err = run(["--sweep", "pairing", "--mode", "report", "--seed", "5"])
            assert code == 2 and str(gs.REC["seed"]) in err and not ran
            # the larger count is only for a declared rerun
            code, err = run(["--sweep", "pairing", "--mode", "report", "--reps", "800"])
            assert code == 2 and "--rerun" in err and not ran
            # a rerun needs a first result that shows the test straddling
            code, err = run(["--rerun", "RT2", "--reps", "800"])
            assert code == 2 and "first report result" in err
            same = gs.run_provenance()["approval_hash"]
            json.dump({"approval_hash": "0" * 16, "verdicts": {"straddles": {"RT2": True}}}, open(canon, "w"))
            code, err = run(["--rerun", "RT2", "--reps", "800"])
            assert code == 2 and "other approved files" in err and not ran
            json.dump({"approval_hash": same, "verdicts": {"straddles": {"RT2": False}}}, open(canon, "w"))
            code, err = run(["--rerun", "RT2", "--reps", "800"])
            assert code == 2 and "straddling" in err and not ran
            # a rerun asks for the larger count
            json.dump({"approval_hash": same, "verdicts": {"straddles": {"RT2": True}}}, open(canon, "w"))
            code, err = run(["--rerun", "RT2", "--reps", "200"])
            assert code == 2 and "800" in err and not ran
            # a report run never overwrites the first result
            code, err = run(["--sweep", "recorded_tests", "--mode", "report"])
            assert code == 2 and "never overwrites" in err and not ran
            before = open(canon).read()
            # the declared rerun of RT2 runs only RT2's cells, with 800 replications, in its own file
            code, err = run(["--rerun", "RT2", "--reps", "800"])
            assert code == 0, err
            out = os.path.join(d, "gate_model_rerun_RT2_800.json")
            payload = json.load(open(out))
            assert payload["rerun"] == "RT2" and payload["replications"] == 800 and payload["seed"] == gs.REC["seed"]
            assert payload["approval_hash"] == same and "commit" in payload and "numpy" in payload
            assert len(payload["cells"]) == 2 * 4 and {r for _, r in ran} == {800}
            assert payload["verdicts"]["only"] == "RT2" and payload["verdicts"]["go"] is None and payload["verdicts"]["summary"] == {"RT2": True}
            assert open(canon).read() == before                        # the first result is untouched
            # and only once
            code, err = run(["--rerun", "RT2", "--reps", "800"])
            assert code == 2 and "already exists" in err
            # a full report run writes the canonical file once, with a verdict, and a second run is refused
            os.remove(canon)
            ran.clear()
            code, err = run(["--sweep", "recorded_tests", "--mode", "report"])
            assert code == 0, err
            v = json.load(open(canon))["verdicts"]
            assert v["go"] is True and set(v["straddles"]) == set(gs.RT_DECIDED) and len(ran) == 340
            code, err = run(["--sweep", "recorded_tests", "--mode", "report"])
            assert code == 2
    finally:
        shutil.rmtree(d, ignore_errors=True)


def test_ratio_interval_uses_paired_resampling_of_replications():
    x = np.array([1.0, 2.0, 3.0, 4.0, 5.0] * 8)
    est, lo, hi = gs.ratio_ci(x * 2, x)
    assert est == 2.0 and lo == 2.0 and hi == 2.0  # pairing: the same replications resampled, so a constant ratio is exact
    est, lo, hi = gs.ratio_ci(x, np.ones_like(x))
    assert abs(est - 3.0) < 1e-12 and lo < 3.0 < hi and 2.5 < lo and hi < 3.5
    m, lo, hi = gs.mean_ci(np.array([1.0, 3.0] * 20))
    assert m == 2.0 and abs((hi - m) - 1.96 * np.std([1.0, 3.0] * 20, ddof=1) / math.sqrt(40)) < 1e-12
    assert gs.ratio_ci(x, x * 1.0) == gs.ratio_ci(x, x * 1.0)  # fixed seed, repeatable


def test_smoke_prints_no_numbers_and_builds_every_sweep():
    import io
    import contextlib
    for name in gs.SWEEPS:
        cells = gs.build(name, "smoke")
        assert 0 < len(cells) <= 2 and all(c.cfg.horizon == 400 for c in cells)
        assert len(gs.build(name, "report")) % 2 == 0  # both hand off values
    buf = io.StringIO()
    with contextlib.redirect_stdout(buf):
        gs.main(["--sweep", "e5_outage", "--mode", "smoke"])
    assert "throughput" not in buf.getvalue() and buf.getvalue().count("ok ") == 2
    rec = gs.run_cell(gs.build("e1_slack", "smoke")[0], "smoke", 1, {})
    assert rec["factors"]["scv"] == 0.2 and rec["growth"]["outside_backlog"]["level_is_steady"] is True  # load 0.5, stable


# ----------------------------------------------------------------------------------------------------------

def main():
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_") and callable(f)]
    if "--only" in sys.argv:
        want = sys.argv[sys.argv.index("--only") + 1].split(",")
        tests = [(n, f) for n, f in tests if n in want]
    failed = 0
    for name, fn in tests:
        t0 = time.time()
        try:
            fn()
            print(f"PASS {name} ({time.time() - t0:.1f}s)")
        except Exception:
            failed += 1
            print(f"FAIL {name}")
            traceback.print_exc()
    print(f"\n{len(tests) - failed} passed, {failed} failed")
    return 1 if failed else 0


if __name__ == "__main__":
    sys.exit(main())
