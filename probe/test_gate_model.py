"""Checks for probe/gate_model.py, written as plain asserts.

Run:  python3 probe/test_gate_model.py       (prints PASS or FAIL per check, exits 1 on any failure)
  or: python3 -m pytest probe/test_gate_model.py   (if pytest is installed)

What each check stands on, since a passing test written by the same agent is weak evidence by itself:
  * hand traces and course numbers: W/6 and W/3 for CONWIP, 0.5 and 1.0 for the slide card counts, the raw time
    3 / p + 3 derived by hand in the design, the course's closed form CONWIP and push values on five stations
  * a second implementation: probe/round_contract.py, with random service injected, must give the same shipments
    round by round, and an explicit job by job simulation using queues of job numbers must give the same timestamps
  * published MurmurHash3 test vectors for the keyed random values
  * accounting identities (conserved jobs and cards, no negative WIP) asserted inside the engine every round, plus a
    check that those assertions actually fire when a rule is broken
Tolerances are stated next to each check. None was loosened to make a check pass.
"""
import math
import os
import sys
import time
import traceback
from collections import deque

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import gate_model as gm  # noqa: E402
import round_contract as rc  # noqa: E402
from gate_model import PPM, Config, simulate  # noqa: E402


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
    """One job alone on three stations at success chance p. Hand derived: release to ship is 3 / p + 3 literal
    (3 / p + 2 from start, as in the design) and 3 / p none. Tolerance: four standard errors."""
    p = 0.5
    for h, want in (("literal", 3 / p + 3), ("none", 3 / p)):
        r = simulate(Config(method="conwip", capacity=p, cap=1, hand_off=h, horizon=20000, warmup=1000), reps=20)
        got, se = r.mean("floor_cycle_time"), r.se("floor_cycle_time")
        assert abs(got - want) < 4 * se, (h, got, want, se)
        assert se < 0.03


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
        m = M(cards)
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
    """Job by job simulation with queues of job numbers, using the scalar keyed values. Returns arrival, release and
    ship rounds of the jobs that shipped."""
    n, T, pv = cfg.stations, cfg.horizon, cfg.plant_version
    pp = cfg.success_ppm()
    has_orders = cfg.order_rate is not None
    op = int(round(cfg.order_rate * PPM)) if has_orders else 0
    rp = int(round(cfg.release_rate * PPM)) if cfg.method == "push" else 0

    def count(rate, pattern, stream, t):
        if pattern in ("steady", "even"):
            return ((t + 1) * rate) // PPM - (t * rate) // PPM
        base, frac = divmod(rate, PPM)
        return base + (1 if gm.keyed_value_scalar(pv, seed, attempt, rep, stream, 0, t) < frac else 0)

    outside, inb = deque(), {s: deque() for s in range(1, n + 2)}
    mach, done = {s: None for s in range(1, n + 1)}, deque()
    arr, rel, shp = [], {}, {}
    st = {"floor": 0, "t": 0}

    def finish(s):
        if mach[s] is None:
            return
        t = st["t"]
        down = any(o[0] == s and o[1] <= t < o[1] + o[2] for o in cfg.outages)
        if down or gm.keyed_value_scalar(pv, seed, attempt, rep, gm.STREAM_SERVICE, s, t) >= pp[s - 1]:
            return
        j, r = mach[s]
        if r > 1:
            mach[s] = (j, r - 1)
        else:
            mach[s] = None
            (inb[s + 1] if s < n else done).append(j)

    def start(s):
        if mach[s] is None and inb[s]:
            mach[s] = (inb[s].popleft(), cfg.k[s - 1])

    def transfer(s):
        if s == n:
            while done:
                shp[done.popleft()] = st["t"]
                st["floor"] -= 1

    def release():
        t = st["t"]
        if cfg.method == "push":
            room = count(rp, cfg.release_pattern, gm.STREAM_RELEASE, t)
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
        if has_orders:
            for _ in range(count(op, cfg.order_pattern, gm.STREAM_ORDERS, t)):
                arr.append(t)
                outside.append(len(arr) - 1)
        if cfg.hand_off == "literal":
            for s in range(n, 0, -1):
                finish(s)
                start(s)
                transfer(s)
            release()
        else:
            for s in range(n, 0, -1):
                finish(s)
            for s in range(n, 0, -1):
                transfer(s)
            release()
            for s in range(n, 0, -1):
                start(s)
    N = len(shp)
    assert sorted(shp) == list(range(N)), "jobs shipped out of order"
    return (np.array([arr[j] for j in range(N)]), np.array([rel[j] for j in range(N)]),
            np.array([shp[j] for j in range(N)]))


def test_job_timestamps_match_an_explicit_job_by_job_simulation():
    base = dict(horizon=700, warmup=100)
    cases = [
        Config(method="conwip", cap=5, capacity=0.7, order_rate=0.6, order_pattern="random", hand_off="literal", **base),
        Config(method="conwip", cap=3, capacity=0.9, order_rate=0.8, hand_off="none", **base),
        Config(method="push", release_rate=0.75, capacity=0.8, order_rate=0.7, hand_off="none", **base),
        Config(method="push", release_rate=0.9, release_pattern="random", capacity=0.8, order_rate=0.85,
               order_pattern="random", hand_off="literal", **base),
        Config(method="arrival", capacity=0.45, k=2, order_rate=0.4, order_pattern="random", hand_off="literal", **base),
        Config(method="push", release_rate=0.5, release_pattern="random", capacity=0.8, hand_off="none", **base),
        Config(method="conwip", cap=4, capacity=0.8, stations=5, order_rate=0.6, hand_off="literal",
               outages=((2, 200, 15),), **base),
    ]
    for cfg in cases:
        for rep in (0, 3):
            r = simulate(cfg, seed=21, reps=1, rep0=rep, keep_history=True)
            got = r.job_times(0)
            want = _explicit(cfg, 21, rep)
            assert len(want[0]) > 50
            for g, w in zip(got, want):
                assert (g == w).all(), (cfg.method, cfg.hand_off, rep)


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


def test_course_closed_form_push_five_stations():
    """Open line WIP = 5 r / (1 - r), cycle time 5 / (1 - r), with r in course units and random release (Poisson in the
    limit). Setting: success chance 0.05, no hand off wait. Tolerance 6%. The discrete line has service SCV 0.95 and
    Bernoulli arrivals with SCV 1 - 0.039, so queueing is expected to run a few percent below the exponential formula,
    about 4% at r = 0.776, which is the same order as p. Throughput must equal r."""
    for rr in (0.5, 0.776):
        r = simulate(Config(method="push", stations=5, capacity=COURSE_P, release_rate=rr * COURSE_P,
                            release_pattern="random", hand_off="none", horizon=100000, warmup=10000), seed=3, reps=60)
        wip, ct = r.mean("floor_wip"), r.mean("floor_cycle_time") * COURSE_P
        assert abs(r.mean("throughput") / COURSE_P / rr - 1) < 0.01
        assert abs(wip / (5 * rr / (1 - rr)) - 1) < 0.06, (rr, wip)
        assert abs(ct / (5 / (1 - rr)) - 1) < 0.06, (rr, ct)
        assert wip <= 5 * rr / (1 - rr) * 1.01  # the direction predicted from the lower variability


# ----------------------------------------------------------------------------------------------------------

def main():
    tests = [(n, f) for n, f in sorted(globals().items()) if n.startswith("test_") and callable(f)]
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
