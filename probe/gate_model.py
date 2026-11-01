"""Gate model (item 5): a fast Python cross check of the production control rules.

Written apart from the TypeScript engine. It follows "The round", "Plant and seeds" and "Hand off setting" in
docs/design/push_pull_simulator_design.md, and starts from probe/probe3.py (orders, release queue, customer wait),
probe/round_contract.py (the finish, start, transfer and release hooks) and probe/slide_rules.py (slide order).

What is modeled
  * A line of n stations that act in the order n, ..., 1. Each station holds one job in process.
  * A station has a success chance p per round, and a job needs k successes, so the station's capacity is p / k
    jobs per round and its SCV is (1 - p) / k. Capacity 1 with k = 1 is the classroom's no randomness case.
  * hand_off "literal": for each station n..1 finish, start, transfer, then release after Station 1.
    hand_off "none": all stations finish, then all transfer, then release, then all start, each in the order n..1.
  * Methods: push (fixed release rate), arrival (release on arrival), conwip, one_card, two_card.
  * Orders: absent (work is always available), steady (even spacing) or random (independent draws each round).
    The release rate for push is separate from the order rate and has its own pacing, even or random.
  * Queues are first in, first out and no job can overtake another, so the j-th job released is the j-th job to
    ship. A job's timestamps are therefore found from the cumulative counts of orders, releases and shipments by
    round. They give measured floor cycle time (ship minus release) and customer wait (ship minus order arrival).
  * The batch start: the line is empty and every card sits free in its owner's box.

Keyed random values (the contract the TypeScript rng must reproduce)
  value = MurmurHash3_x86_32(key bytes, seed 0) mod 1,000,000, where the key is seven unsigned 32 bit words in
  little endian order: plantVersion, seed, attempt, replication, stream, station, round.
  Streams: 0 service, 1 breakdowns (unused here), 2 orders, 3 hidden capacity (unused here), 4 release pacing.
  Stream 4 is an addition made here, since the design lists four streams but pacing of fixed rate release needs
  its own. Station is 1 to n for service and 0 for orders and release pacing.
  A station's service succeeds in a round when its value is below its success chance in parts per million. A good
  draw at an idle station is wasted, so a plant at capacity 0.72 is the 0.80 plant with some successes removed.

Inferred rules, not from a slide
  * With an order stream, a fixed rate release opportunity with no order waiting is lost, not banked.
  * 1 card and CONWIP release only when an order waits. With no order stream, work is always available.
  * 2 card releases through the free move cards of Station 1, again only when an order waits.
  * Push that replans: replanning starts after the warm up. The first window opens at round `warmup`, so the line
    has had the warm up to fill, and every replan_every rounds from then the release rate becomes the shipments of
    the window just ended divided by the window length. It can ratchet down. A window that ships nothing sets the
    next window's rate to 0, and the rate can recover only if jobs still on the floor ship in that window, so with an
    empty line it stays at 0 for good. Before the first replan the planned release rate holds. An earlier version started its first window at
    round 0, which measured a line still filling and set the rate far too low.
  * An outage window gives its station no successes, so a job in process stays stuck, as on slides 29 and 32.

Conventions for the metrics (all in rounds, all from job timestamps)
  * A job that arrives, is released or ships in round t is counted at the end of round t. Customer wait is ship round
    minus arrival round, so a job that arrives and ships in one round waits 0.
  * An order that has not shipped by the end of the run has waited so far (last round) minus its arrival round, the
    same convention, so an order that arrives in the last round has age 0. Unfinished orders include orders still
    outside and jobs on the floor.
  * Throughput, floor WIP and backlog are averaged over rounds warmup .. horizon - 1. Cycle time and wait are averaged
    over jobs that SHIP in that window. Growth rates are the change from round `warmup` to the last round, divided by
    the number of rounds between them.
  * held_fraction is the share of measured rounds with at least one order waiting outside after release. For CONWIP
    that is the share of rounds in which the cap held an order back, so it says whether the cap binds.
  * Capacity of a station is p / k jobs per round and its SCV is (1 - p) / k. A plant whose success chance p changes
    changes both. Cells that must keep SCV steady keep the plant fixed and move the planner's figure (gate_sweeps.py).

Only the standard library and NumPy are used.
"""
from __future__ import annotations

import argparse
import dataclasses
import json
import math
import struct
import sys
from dataclasses import dataclass

import numpy as np

PPM = 1_000_000
BIG = 10 ** 9
STREAM_SERVICE, STREAM_BREAKDOWN, STREAM_ORDERS, STREAM_CAPACITY, STREAM_RELEASE = 0, 1, 2, 3, 4
METHODS = ("push", "arrival", "conwip", "one_card", "two_card")
CHUNK = 1024  # rounds of random values generated at a time
HISTORY_BUDGET = 20_000_000  # rounds times replications held in memory at once


# ----------------------------------------------------------------------------------------------------------
# Keyed random values
# ----------------------------------------------------------------------------------------------------------

_C1, _C2 = np.uint32(0xCC9E2D51), np.uint32(0x1B873593)


def _rotl(x, r):
    return (x << np.uint32(r)) | (x >> np.uint32(32 - r))


def _mix(h, word):
    k = word * _C1
    k = _rotl(k, 15)
    k = k * _C2
    h = h ^ k
    h = _rotl(h, 13)
    return h * np.uint32(5) + np.uint32(0xE6546B64)


def keyed_hash(plant_version, seed, attempt, replication, stream, station, rnd):
    """MurmurHash3_x86_32 of the seven word key, seed 0. Arguments broadcast together. Returns uint32."""
    words = [np.asarray(w, dtype=np.uint64).astype(np.uint32)
             for w in (plant_version, seed, attempt, replication, stream, station, rnd)]
    with np.errstate(over="ignore"):
        h = np.uint32(0)
        for w in words:
            h = _mix(h, w)
        h = h ^ np.uint32(28)
        h = h ^ (h >> np.uint32(16))
        h = h * np.uint32(0x85EBCA6B)
        h = h ^ (h >> np.uint32(13))
        h = h * np.uint32(0xC2B2AE35)
        h = h ^ (h >> np.uint32(16))
    return h


def keyed_value(*key):
    """The keyed value in 0 .. 999,999."""
    return (keyed_hash(*key) % np.uint32(PPM)).astype(np.int64)


def murmur3_x86_32_bytes(data: bytes, seed: int = 0) -> int:
    """Plain scalar MurmurHash3_x86_32, for checking the vectorized version against published test vectors."""
    m = 0xFFFFFFFF
    c1, c2 = 0xCC9E2D51, 0x1B873593
    h = seed & m
    n = len(data) // 4
    for i in range(n):
        k = struct.unpack_from("<I", data, 4 * i)[0]
        k = (k * c1) & m
        k = ((k << 15) | (k >> 17)) & m
        k = (k * c2) & m
        h ^= k
        h = ((h << 13) | (h >> 19)) & m
        h = (h * 5 + 0xE6546B64) & m
    tail = data[4 * n:]
    k = 0
    for i, b in enumerate(tail):
        k |= b << (8 * i)
    if tail:
        k = (k * c1) & m
        k = ((k << 15) | (k >> 17)) & m
        k = (k * c2) & m
        h ^= k
    h ^= len(data)
    h ^= h >> 16
    h = (h * 0x85EBCA6B) & m
    h ^= h >> 13
    h = (h * 0xC2B2AE35) & m
    h ^= h >> 16
    return h


def keyed_value_scalar(plant_version, seed, attempt, replication, stream, station, rnd) -> int:
    """Scalar reference for keyed_value, built on the plain byte version."""
    key = struct.pack("<7I", plant_version, seed, attempt, replication, stream, station, rnd)
    return murmur3_x86_32_bytes(key, 0) % PPM


# ----------------------------------------------------------------------------------------------------------
# Settings
# ----------------------------------------------------------------------------------------------------------

def round_cap(x) -> int:
    """Simulation rounds fractional caps to the nearest card, halves up."""
    return int(math.floor(x + 0.5))


def _as_tuple(x, n, name):
    if isinstance(x, (list, tuple, np.ndarray)):
        x = tuple(x)
        if len(x) != n:
            raise ValueError(f"{name} needs {n} values, got {len(x)}")
        return x
    return (x,) * n


@dataclass(frozen=True)
class Config:
    method: str = "conwip"
    stations: int = 3
    capacity: object = 0.8          # jobs per round per station, a number or one per station
    k: object = 1                   # successes needed per job, a number or one per station
    hand_off: str = "literal"       # "literal" or "none"
    cap: object = None              # CONWIP card count, fractions round to the nearest card
    cards: object = None            # one_card: int or n + 1 values (raw, station 1..n). two_card: int or (P values, M values)
    order_rate: object = None       # jobs per round, None means work is always available
    order_pattern: str = "steady"   # "steady" or "random"
    release_rate: object = None     # push only, jobs per round
    release_pattern: str = "even"   # "even" or "random"
    replan_every: object = None     # push only, rounds
    outages: tuple = ()             # tuples of (station, first round, length in rounds)
    horizon: int = 5000
    warmup: int = 1000
    plant_version: int = 1

    def __post_init__(self):
        n = self.stations
        if self.method not in METHODS:
            raise ValueError(f"method must be one of {METHODS}")
        if self.hand_off not in ("literal", "none"):
            raise ValueError("hand_off must be literal or none")
        if self.order_pattern not in ("steady", "random") or self.release_pattern not in ("even", "random"):
            raise ValueError("bad pattern")
        if not (0 <= self.warmup < self.horizon):
            raise ValueError("warmup must be below horizon")
        object.__setattr__(self, "capacity", _as_tuple(self.capacity, n, "capacity"))
        object.__setattr__(self, "k", _as_tuple(self.k, n, "k"))
        object.__setattr__(self, "outages", tuple(tuple(o) for o in self.outages))
        for c, k in zip(self.capacity, self.k):
            if not (0 < c * k <= 1 + 1e-12):
                raise ValueError(f"capacity {c} with k {k} needs a success chance in (0, 1]")
        if self.method == "conwip":
            if self.cap is None:
                raise ValueError("conwip needs cap")
            object.__setattr__(self, "cap", max(1, round_cap(self.cap)))
        if self.method == "push" and self.release_rate is None:
            raise ValueError("push needs release_rate")
        if self.method == "arrival" and self.order_rate is None:
            raise ValueError("release on arrival needs an order stream")
        if self.method == "one_card":
            if self.cards is None:
                raise ValueError("one_card needs cards")
            object.__setattr__(self, "cards", tuple(int(c) for c in _as_tuple(self.cards, n + 1, "cards")))
        if self.method == "two_card":
            if self.cards is None:
                raise ValueError("two_card needs cards")
            if isinstance(self.cards, int):
                pm = ((self.cards,) * n, (self.cards,) * n)
            else:
                pm = (_as_tuple(self.cards[0], n, "P cards"), _as_tuple(self.cards[1], n, "M cards"))
            object.__setattr__(self, "cards", (tuple(int(c) for c in pm[0]), tuple(int(c) for c in pm[1])))
        if self.replan_every is not None:
            if self.method != "push":
                raise ValueError("replan_every is for push only")
            if int(self.replan_every) != self.replan_every or self.replan_every < 1:
                raise ValueError("replan_every must be a whole number of rounds, at least 1")

    def with_(self, **kw):
        return dataclasses.replace(self, **kw)

    def success_ppm(self):
        out = []
        for c, k in zip(self.capacity, self.k):
            out.append(int(round(c * k * PPM)))
        return out

    def scv(self):
        """Squared coefficient of variation of one job's service time at each station, (1 - p) / k."""
        return tuple((1 - c * k) / k for c, k in zip(self.capacity, self.k))

    def load(self):
        """Order rate over the lowest station capacity. For push without orders, the release rate over capacity."""
        rate = self.order_rate if self.order_rate is not None else (self.release_rate if self.method == "push" else None)
        if rate is None:
            return float("nan")
        return rate / min(self.capacity)

    def as_dict(self):
        d = dataclasses.asdict(self)
        d["load"] = self.load()
        d["scv"] = list(self.scv())
        d["min_capacity"] = min(self.capacity)
        return d


# ----------------------------------------------------------------------------------------------------------
# Random draws for a block of replications
# ----------------------------------------------------------------------------------------------------------

def _draws(cfg, seed, attempt, reps, t0, t1):
    n = cfg.stations
    rnd = np.arange(t0, t1).reshape(-1, 1, 1)
    rep = reps.reshape(1, 1, -1)
    stn = np.arange(1, n + 1).reshape(1, -1, 1)
    p = np.array(cfg.success_ppm(), dtype=np.int64).reshape(1, -1, 1)
    succ = keyed_value(cfg.plant_version, seed, attempt, rep, STREAM_SERVICE, stn, rnd) < p
    for (stn_o, start, length) in cfg.outages:
        lo, hi = max(start, t0), min(start + length, t1)
        if lo < hi:
            succ[lo - t0:hi - t0, stn_o - 1, :] = False
    out = {"succ": succ, "orders": None, "release": None}
    r2 = reps.reshape(1, -1)
    t2 = np.arange(t0, t1).reshape(-1, 1)
    if cfg.order_rate is not None and cfg.order_pattern == "random":
        out["orders"] = keyed_value(cfg.plant_version, seed, attempt, r2, STREAM_ORDERS, 0, t2)
    if cfg.method == "push" and cfg.release_pattern == "random":
        out["release"] = keyed_value(cfg.plant_version, seed, attempt, r2, STREAM_RELEASE, 0, t2)
    return out


def _pace(rate_ppm, pattern, acc, val):
    """Jobs allowed this round at a rate in parts per million. Even pacing carries the remainder in acc."""
    if pattern == "even":
        acc += rate_ppm
        k = acc // PPM
        acc -= k * PPM
        return k
    base = rate_ppm // PPM
    return base + (val < (rate_ppm - base * PPM))


# ----------------------------------------------------------------------------------------------------------
# The line: state and the finish, start, transfer and release hooks, vectorized over replications
# ----------------------------------------------------------------------------------------------------------

class _Line:
    """Common station state. Index 0 is unused for per station lists so that station numbers match the slides."""

    def __init__(self, cfg, B):
        n = cfg.stations
        z = lambda: np.zeros(B, np.int64)  # noqa: E731
        self.cfg, self.n, self.B = cfg, n, B
        self.kk = (None,) + tuple(cfg.k)
        self.inb = [None] + [z() for _ in range(n)]
        self.rem = [None] + [z() for _ in range(n)]  # successes still needed, 0 means idle
        self.done = z()
        self.ship_now = z()

    def finish(self, k, succ):
        rem = self.rem[k]
        hit = succ & (rem > 0)
        rem -= hit
        fin = hit & (rem == 0)
        self.on_finish(k, fin)

    def start(self, k):
        can = (self.rem[k] == 0) & (self.inb[k] > 0)
        extra = self.extra_start(k)
        if extra is not None:
            can &= extra
        self.inb[k] -= can
        self.rem[k] += can * self.kk[k]
        self.on_start(k, can)

    def extra_start(self, k):
        return None

    def on_start(self, k, can):
        pass

    def on_finish(self, k, fin):
        if k < self.n:
            self.inb[k + 1] += fin
        else:
            self.done += fin

    def floor_state(self):
        busy = sum((self.rem[k] > 0).astype(np.int64) for k in range(1, self.n + 1))
        return sum(self.inb[1:]) + busy + self.done

    def room(self, floor):
        return BIG

    def release(self, nrel):
        self.inb[1] += nrel

    def transfer(self, k):
        pass

    def arrays(self):
        return list(self.inb[1:]) + list(self.rem[1:]) + [self.done]

    def check(self, floor):
        pass


class _Pile(_Line):
    """Push, release on arrival and CONWIP. One pile per station. CONWIP cards ride with the job."""

    def transfer(self, k):
        if k == self.n:
            self.ship_now = self.done
            self.done = np.zeros(self.B, np.int64)

    def room(self, floor):
        if self.cfg.method == "conwip":
            return self.cfg.cap - floor
        return BIG

    def check(self, floor):
        if self.cfg.method == "conwip":
            assert (floor <= self.cfg.cap).all(), "more jobs than cards"


class _OneCard(_Line):
    """1 card kanban. box[0] is the raw loop, box[k] holds Station k's free cards.
    A job in Station k's machine holds a Station k card. A job waiting in Station k's inbound pile holds a card of
    loop k minus 1, which returns to its owner when Station k takes the job (docs/rule_table.md)."""

    def __init__(self, cfg, B):
        super().__init__(cfg, B)
        self.box = [np.full(B, c, np.int64) for c in cfg.cards]
        self.total = sum(cfg.cards)

    def extra_start(self, k):
        return self.box[k] > 0

    def on_start(self, k, can):
        self.box[k] -= can
        self.box[k - 1] += can

    def transfer(self, k):
        if k == self.n:
            self.ship_now = self.done
            self.box[self.n] += self.done
            self.done = np.zeros(self.B, np.int64)

    def room(self, floor):
        return self.box[0]

    def release(self, nrel):
        self.box[0] -= nrel
        self.inb[1] += nrel

    def arrays(self):
        return super().arrays() + list(self.box)

    def check(self, floor):
        assert (sum(self.box) + floor == self.total).all(), "1 card cards not conserved"


class _TwoCard(_Line):
    """2 card kanban. P[k] and M[k] are free production and move cards at Station k. A job in inbound k holds a
    move card of k. A job in the machine or in outbound k holds a production card of k."""

    def __init__(self, cfg, B):
        super().__init__(cfg, B)
        pc, mc = cfg.cards
        self.pc, self.mc = (None,) + pc, (None,) + mc
        self.P = [None] + [np.full(B, c, np.int64) for c in pc]
        self.M = [None] + [np.full(B, c, np.int64) for c in mc]
        self.out = [None] + [np.zeros(B, np.int64) for _ in range(self.n)]

    def on_finish(self, k, fin):
        self.out[k] += fin

    def extra_start(self, k):
        return self.P[k] > 0

    def on_start(self, k, can):
        self.P[k] -= can
        self.M[k] += can

    def transfer(self, k):
        if k > 1:
            m = np.minimum(self.M[k], self.out[k - 1])
            self.M[k] -= m
            self.inb[k] += m
            self.out[k - 1] -= m
            self.P[k - 1] += m
        if k == self.n:
            self.ship_now = self.out[k].copy()
            self.P[k] += self.out[k]
            self.out[k][:] = 0

    def floor_state(self):
        return super().floor_state() + sum(self.out[1:])

    def room(self, floor):
        return self.M[1]

    def release(self, nrel):
        self.M[1] -= nrel
        self.inb[1] += nrel

    def arrays(self):
        return super().arrays() + list(self.P[1:]) + list(self.M[1:]) + list(self.out[1:])

    def check(self, floor):
        for k in range(1, self.n + 1):
            busy = (self.rem[k] > 0)
            assert (self.P[k] + busy + self.out[k] == self.pc[k]).all(), f"production cards at station {k}"
            assert (self.M[k] + self.inb[k] == self.mc[k]).all(), f"move cards at station {k}"


def _make_line(cfg, B):
    return {"one_card": _OneCard, "two_card": _TwoCard}.get(cfg.method, _Pile)(cfg, B)


# ----------------------------------------------------------------------------------------------------------
# Running a block of replications
# ----------------------------------------------------------------------------------------------------------

def _run_block(cfg, seed, attempt, reps, checks):
    """Returns per round counts of orders, releases and shipments, each shaped (rounds, replications)."""
    B, T, n = len(reps), cfg.horizon, cfg.stations
    line = _make_line(cfg, B)
    has_orders = cfg.order_rate is not None
    order_ppm = int(round(cfg.order_rate * PPM)) if has_orders else 0
    rel_ppm = np.full(B, int(round(cfg.release_rate * PPM)) if cfg.release_rate is not None else 0, np.int64)
    acc_o, acc_r = np.zeros(B, np.int64), np.zeros(B, np.int64)
    win_ship = np.zeros(B, np.int64)
    arr_tot, rel_tot, ship_tot = (np.zeros(B, np.int64) for _ in range(3))
    zero = np.zeros(B, np.int64)
    arr_h, rel_h, shp_h = (np.zeros((T, B), np.int16) for _ in range(3))
    literal = cfg.hand_off == "literal"
    stations_down = range(n, 0, -1)
    method, replan, W = cfg.method, cfg.replan_every, cfg.warmup

    for t0 in range(0, T, CHUNK):
        t1 = min(T, t0 + CHUNK)
        dr = _draws(cfg, seed, attempt, reps, t0, t1)
        for t in range(t0, t1):
            i = t - t0
            if replan:
                if t == W:  # the first window opens now, after the warm up
                    win_ship = np.zeros(B, np.int64)
                elif t > W and (t - W) % replan == 0:
                    rel_ppm = win_ship * PPM // replan
                    win_ship = np.zeros(B, np.int64)
            if has_orders:
                n_ord = _pace(order_ppm, "even" if cfg.order_pattern == "steady" else "random", acc_o,
                              None if dr["orders"] is None else dr["orders"][i])
                arr_tot += n_ord
                arr_h[t] = n_ord
                backlog = arr_tot - rel_tot
            else:
                backlog = BIG
            line.ship_now = zero
            succ = dr["succ"][i]
            if literal:
                for k in stations_down:
                    line.finish(k, succ[k - 1])
                    line.start(k)
                    line.transfer(k)
            else:
                for k in stations_down:
                    line.finish(k, succ[k - 1])
                for k in stations_down:
                    line.transfer(k)
            ship_tot += line.ship_now
            win_ship += line.ship_now
            floor = rel_tot - ship_tot
            if method == "push":
                room = _pace(rel_ppm, cfg.release_pattern, acc_r, None if dr["release"] is None else dr["release"][i])
            else:
                room = line.room(floor)
            n_rel = np.minimum(room, backlog)
            line.release(n_rel)
            rel_tot += n_rel
            if not literal:
                for k in stations_down:
                    line.start(k)
            rel_h[t] = n_rel
            shp_h[t] = line.ship_now
            if checks:
                floor = rel_tot - ship_tot
                for a in line.arrays():
                    assert (a >= 0).all(), "negative state"
                assert (floor >= 0).all(), "negative WIP"
                assert (line.floor_state() == floor).all(), "floor count differs from the state"
                if has_orders:
                    assert ((arr_tot - rel_tot) >= 0).all(), "negative backlog"
                    assert (arr_tot == (arr_tot - rel_tot) + line.floor_state() + ship_tot).all(), "jobs not conserved"
                line.check(floor)
    if not has_orders:
        arr_h = rel_h
    return arr_h, rel_h, shp_h


def job_times(c_arr, c_rel, c_ship):
    """Timestamps of the jobs that shipped, from one replication's cumulative counts by round.
    Job j arrived in the first round whose cumulative arrivals exceed j, and likewise for release and shipment."""
    jobs = np.arange(int(c_ship[-1]))
    return (np.searchsorted(c_arr, jobs, side="right"),
            np.searchsorted(c_rel, jobs, side="right"),
            np.searchsorted(c_ship, jobs, side="right"))


def _block_metrics(cfg, arr, rel, shp):
    T, B = rel.shape
    W = cfg.warmup
    has_orders = cfg.order_rate is not None
    names = ("throughput", "floor_wip", "backlog", "floor_cycle_time", "customer_wait", "unfinished_orders",
             "unfinished_age_mean", "unfinished_age_max", "backlog_growth", "floor_growth", "jobs_measured",
             "held_fraction")
    m = {name: np.full(B, np.nan) for name in names}
    span = max(T - 1 - W, 1)
    for r in range(B):
        c_arr = np.cumsum(arr[:, r], dtype=np.int64)
        c_rel = np.cumsum(rel[:, r], dtype=np.int64)
        c_shp = np.cumsum(shp[:, r], dtype=np.int64)
        floor, backlog = c_rel - c_shp, c_arr - c_rel
        m["throughput"][r] = shp[W:, r].sum() / (T - W)
        m["floor_wip"][r] = floor[W:].mean()
        m["backlog"][r] = backlog[W:].mean()
        m["held_fraction"][r] = (backlog[W:] > 0).mean() if has_orders else np.nan
        m["backlog_growth"][r] = (backlog[T - 1] - backlog[W]) / span
        m["floor_growth"][r] = (floor[T - 1] - floor[W]) / span
        a_t, r_t, s_t = job_times(c_arr, c_rel, c_shp)
        inwin = s_t >= W
        m["jobs_measured"][r] = inwin.sum()
        if inwin.any():
            m["floor_cycle_time"][r] = (s_t - r_t)[inwin].mean()
            if has_orders:
                m["customer_wait"][r] = (s_t - a_t)[inwin].mean()
        n_ship, n_arr = int(c_shp[-1]), int(c_arr[-1])
        if has_orders:
            open_t = np.searchsorted(c_arr, np.arange(n_ship, n_arr), side="right")
            ages = (T - 1) - open_t  # waited so far, the same convention as ship round minus arrival round
            m["unfinished_orders"][r] = ages.size
            m["unfinished_age_mean"][r] = ages.mean() if ages.size else 0.0
            m["unfinished_age_max"][r] = ages.max() if ages.size else 0.0
        else:
            m["unfinished_orders"][r] = floor[-1]
    m["utilization"] = m["throughput"] / min(cfg.capacity)
    m["little_wip"] = m["throughput"] * m["floor_cycle_time"]
    m["little_total"] = m["throughput"] * m["customer_wait"]
    m["open_orders"] = m["backlog"] + m["floor_wip"]
    return m


def _summ(x):
    x = np.asarray(x, dtype=float)
    ok = x[~np.isnan(x)]
    if ok.size == 0:
        return {"mean": float("nan"), "se": float("nan"), "n": 0}
    se = float(ok.std(ddof=1) / math.sqrt(ok.size)) if ok.size > 1 else float("nan")
    return {"mean": float(ok.mean()), "se": se, "n": int(ok.size)}


class Result:
    """Per replication metrics for one cell. Intervals are mean plus or minus 1.96 standard errors."""

    def __init__(self, cfg, seed, attempt, reps, rep_metrics, history):
        self.cfg, self.seed, self.attempt, self.reps = cfg, seed, attempt, reps
        self.rep_metrics, self.history = rep_metrics, history

    def mean(self, name):
        return _summ(self.rep_metrics[name])["mean"]

    def se(self, name):
        return _summ(self.rep_metrics[name])["se"]

    def summary(self):
        return {name: _summ(v) for name, v in self.rep_metrics.items()}

    def flags(self):
        """Load at or above 100%, and a backlog or floor that keeps growing (mean growth above two standard errors
        and above 0.001 jobs per round). When growing, the app reports the growth rate, not a steady level."""
        s = self.summary()
        def grow(key):
            se = s[key]["se"]
            return bool(s[key]["mean"] > (max(2 * se, 1e-3) if se == se else 1e-3))  # a single replication has no se
        return {"load_at_or_above_100pct": bool(self.cfg.load() >= 1.0),
                "backlog_growing": grow("backlog_growth"), "floor_growing": grow("floor_growth")}

    def growth(self):
        """Growth rates, in jobs per round, with a flag for each queue that keeps growing. When a queue is growing,
        its mean level depends on the horizon, so the level is marked as not steady and the rate is what to report."""
        s, f = self.summary(), self.flags()
        return {"outside_backlog": {"growth_per_round": s["backlog_growth"], "growing": f["backlog_growing"],
                                    "level_is_steady": not f["backlog_growing"]},
                "floor_wip": {"growth_per_round": s["floor_growth"], "growing": f["floor_growing"],
                              "level_is_steady": not f["floor_growing"]},
                "customer_wait_is_steady": not f["backlog_growing"] and not f["floor_growing"]}

    def record(self):
        return {"settings": self.cfg.as_dict(), "seed": self.seed, "attempt": self.attempt,
                "replications": int(len(self.reps)), "metrics": self.summary(), "flags": self.flags(),
                "growth": self.growth()}

    def job_times(self, i):
        """Arrival, release and ship rounds of the jobs that shipped in replication i (history required)."""
        h = self.history
        cs = [np.cumsum(h[key][:, i], dtype=np.int64) for key in ("arr", "rel", "shp")]
        return job_times(*cs)


def simulate(cfg, seed=0, reps=50, attempt=0, rep0=0, keep_history=False, checks=False, block=None):
    """Run reps replications. Replication i uses key replication = rep0 + i, so blocks and reruns agree.
    checks asserts conservation and non negative state every round, and is slow."""
    if not (0 <= seed <= 0xFFFFFFFF):
        raise ValueError("seed must be a whole number from 0 to 4,294,967,295")
    T = cfg.horizon
    block = block or max(1, min(reps, HISTORY_BUDGET // T))
    parts, hist = [], []
    for b0 in range(0, reps, block):
        ids = np.arange(rep0 + b0, rep0 + min(reps, b0 + block), dtype=np.int64)
        arr, rel, shp = _run_block(cfg, seed, attempt, ids, checks)
        parts.append(_block_metrics(cfg, arr, rel, shp))
        if keep_history:
            hist.append((arr, rel, shp))
    rep_metrics = {name: np.concatenate([p[name] for p in parts]) for name in parts[0]}
    history = None
    if keep_history:
        history = {key: np.concatenate([h[j] for h in hist], axis=1) for j, key in enumerate(("arr", "rel", "shp"))}
    return Result(cfg, seed, attempt, np.arange(rep0, rep0 + reps), rep_metrics, history)


# ----------------------------------------------------------------------------------------------------------
# Small demonstration, not a result
# ----------------------------------------------------------------------------------------------------------

def _demo():
    print("Capacity 1, no randomness: throughput per round (literal, none). Compare probe/round_contract.py")
    for w in range(1, 8):
        out = [simulate(Config(method="conwip", capacity=1.0, cap=w, hand_off=h, horizon=3200, warmup=200),
                        reps=1).mean("throughput") for h in ("literal", "none")]
        print(f"  CONWIP W={w}: {out[0]:.3f} {out[1]:.3f}")


if __name__ == "__main__":
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("--demo", action="store_true", help="print the capacity 1 table")
    ap.add_argument("--settings", help="JSON of Config fields to run once and print")
    ap.add_argument("--reps", type=int, default=20)
    ap.add_argument("--seed", type=int, default=0)
    a = ap.parse_args()
    if a.settings:
        cfg = Config(**json.loads(a.settings))
        import gate_sweeps  # the same guard as gate_sweeps.py: settings of a recorded test cell wait for approval
        why = gate_sweeps.settings_refusal(cfg)
        if why:
            print("Refused:", why, file=sys.stderr)
            sys.exit(2)
        print(json.dumps(simulate(cfg, seed=a.seed, reps=a.reps).record(), indent=1))
    else:
        _demo()
