"""Superseded: this ran steps in a different order than the slides. Its T0 of 5 and W/5 do not hold.
See probe/slide_rules.py and docs/rule_table.md. Kept as the record of how the design got here.

Probe of the Week 2 penny exercise (slides 24 to 38). Throwaway test of whether the systems differ.
One round: stations act 3, 2, 1. A station finishes at most one job per round."""
import random
from statistics import mean


class Line:
    name = ""

    def __init__(self, p=1.0, seed=0, down=None):
        self.p, self.rng, self.down = p, random.Random(seed), down or {}
        self.t = 0
        self.shipped = 0

    def can_finish(self, s):
        if self.t in self.down.get(s, ()):
            return False
        return self.rng.random() < self.p

    def is_down(self, s):
        return self.t in self.down.get(s, ())


class OneCard(Line):
    """Slide 30 and 31. Card pools: 0 is raw pull at Station 1, then one pool per station."""

    name = "1 card"

    def __init__(self, cards=(3, 1, 2, 1), start=True, **k):
        super().__init__(**k)
        self.total = sum(cards)
        self.box = {0: 0, 1: 0, 2: 0, 3: 0}
        self.inb = {1: [0] * 3, 2: [], 3: [2]}
        self.ws = {1: 1, 2: 2, 3: 3}
        if not start:
            self.box = dict(enumerate(cards))
            self.inb, self.ws = {1: [], 2: [], 3: []}, {1: None, 2: None, 3: None}

    def step(self):
        self.t += 1
        for s in (3, 2, 1):
            if self.ws[s] is not None and self.can_finish(s):
                if s == 3:
                    self.box[3] += 1
                    self.shipped += 1
                else:
                    self.inb[s + 1].append(s)
                self.ws[s] = None
            if self.ws[s] is None and not self.is_down(s) and self.box[s] > 0 and self.inb[s]:
                self.box[self.inb[s].pop(0)] += 1
                self.box[s] -= 1
                self.ws[s] = s
            if s == 1:
                while self.box[0] > 0:
                    self.box[0] -= 1
                    self.inb[1].append(0)
        if self.ws[1] is None and self.box[1] > 0 and self.inb[1] and not self.is_down(1):
            self.box[self.inb[1].pop(0)] += 1
            self.box[1] -= 1
            self.ws[1] = 1

    def wip(self):
        return {s: len(self.inb[s]) + (self.ws[s] is not None) for s in (1, 2, 3)}

    def check(self):
        assert sum(self.box.values()) + sum(self.wip().values()) == self.total


class Conwip(Line):
    """Slide 33 and 34. Same card stays with the penny. Station 3 returns it to the front."""

    name = "CONWIP"

    def __init__(self, cap=7, **k):
        super().__init__(**k)
        self.total = cap
        n = dict(i1=3, w1=1, w2=1, i3=1, w3=1)
        self.inb = {1: n["i1"], 2: 0, 3: n["i3"]}
        self.ws = {1: 1, 2: 1, 3: 1}
        extra = cap - 7
        if extra < 0:
            self.inb, self.ws = {1: cap, 2: 0, 3: 0}, {1: 0, 2: 0, 3: 0}
            extra = 0
        self.inb[1] += extra
        self.free = 0

    def step(self):
        self.t += 1
        for s in (3, 2, 1):
            if self.ws[s] and self.can_finish(s):
                self.ws[s] = 0
                if s == 3:
                    self.shipped += 1
                    self.free += 1
                else:
                    self.inb[s + 1] += 1
            if s == 1:
                self.inb[1] += self.free
                self.free = 0
            if not self.ws[s] and self.inb[s] and not self.is_down(s):
                self.inb[s] -= 1
                self.ws[s] = 1

    def wip(self):
        return {s: self.inb[s] + self.ws[s] for s in (1, 2, 3)}

    def check(self):
        assert self.free + sum(self.wip().values()) == self.total


class Push(Conwip):
    """Slide 36 and 37. No cards. Releases follow a schedule, or a fixed rate if given."""

    name = "MRP"

    def __init__(self, schedule=None, rate=None, **k):
        super().__init__(cap=7, **k)
        self.schedule, self.rate, self.acc = schedule, rate, 0.0

    def step(self):
        self.t += 1
        for s in (3, 2, 1):
            if self.ws[s] and self.can_finish(s):
                self.ws[s] = 0
                if s == 3:
                    self.shipped += 1
                else:
                    self.inb[s + 1] += 1
            if s == 1:
                if self.schedule:
                    self.inb[1] += self.schedule[(self.t - 1) % len(self.schedule)]
                else:
                    self.acc += self.rate
                    while self.acc >= 1:
                        self.inb[1] += 1
                        self.acc -= 1
            if not self.ws[s] and self.inb[s] and not self.is_down(s):
                self.inb[s] -= 1
                self.ws[s] = 1

    def check(self):
        assert all(v >= 0 for v in self.wip().values())


class TwoCard(Line):
    """Slide 26 and 28. Inbound with M cards, workstation and outbound with P cards."""

    name = "2 card"

    def __init__(self, **k):
        super().__init__(**k)
        self.inb = {1: 4, 2: 1, 3: 2}
        self.ws = {1: 1, 2: 1, 3: 1}
        self.out = {1: 0, 2: 1, 3: 1}
        self.P = {1: 0, 2: 0, 3: 0}
        self.M = {1: 0, 2: 0, 3: 0}
        self.total = 12

    def step(self):
        self.t += 1
        for s in (3, 2, 1):
            if self.ws[s] and self.can_finish(s):
                self.ws[s] = 0
                self.out[s] += 1
            if not self.ws[s] and self.P[s] > 0 and self.inb[s] and not self.is_down(s):
                self.inb[s] -= 1
                self.M[s] += 1
                self.P[s] -= 1
                self.ws[s] = 1
            if s > 1:
                while self.M[s] > 0 and self.out[s - 1] > 0:
                    self.M[s] -= 1
                    self.inb[s] += 1
                    self.out[s - 1] -= 1
                    self.P[s - 1] += 1
            if s == 3 and self.out[3] > 0:
                self.shipped += self.out[3]
                self.P[3] += self.out[3]
                self.out[3] = 0
            if s == 1:
                self.inb[1] += self.M[1]
                self.M[1] = 0

    def wip(self):
        return {s: self.inb[s] + self.ws[s] + self.out[s] for s in (1, 2, 3)}

    def check(self):
        cards = sum(self.P.values()) + sum(self.M.values())
        pennies = sum(self.wip().values())
        assert cards + pennies == self.total


MRP_SCHED = [4, 2, 2, 1, 4, 4, 4, 4]


def trace(line, rounds, label):
    print(f"\n{label}: {line.name}")
    last = 0
    for _ in range(rounds):
        line.step()
        line.check()
        w = line.wip()
        print(f" t{line.t:>2} ship+{line.shipped - last} total {line.shipped:>2}  WIP S1 {w[1]:>2} S2 {w[2]:>2} S3 {w[3]:>2}  sum {sum(w.values()):>2}")
        last = line.shipped


def hand_checks():
    print("Penny Fab check, CONWIP deterministic, T0 = 3 rounds, rb = 1 per round")
    for cap in (1, 2, 3, 4, 7):
        c = Conwip(cap=cap)
        for _ in range(3000):
            c.step()
            c.check()
        print(f"  W={cap}: TH {c.shipped / 3000:.3f}  best case min(W/3, 1) = {min(cap / 3, 1):.3f}")


def breakdown():
    down = {2: set(range(6, 14))}
    rows = []
    for mk in (
        lambda: TwoCard(down=down),
        lambda: OneCard(down=down),
        lambda: Conwip(down=down),
        lambda: Push(schedule=[1], down=down),
        lambda: Push(schedule=MRP_SCHED, down=down),
    ):
        l = mk()
        peak = {1: 0, 2: 0, 3: 0}
        at = None
        for _ in range(40):
            l.step()
            l.check()
            if l.t == 13:
                at = l.wip()
            for s, v in l.wip().items():
                peak[s] = max(peak[s], v)
        lab = l.name + ("" if not getattr(l, "schedule", None) else f" sched{l.schedule[:3]}")
        rows.append((lab, l.shipped, at, peak, l.wip()))
    print("\nStation 2 down rounds 6 to 13 (8 rounds). 40 rounds total.")
    for r in rows:
        print(f"  {r[0]:<22} shipped {r[1]:>2}  WIP at end of outage {r[2]}  end {r[4]}")


def stochastic(p=0.8, n=200000):
    print(f"\nRandom: each station finishes with prob {p} per round. {n} rounds.")
    res = []
    for cap in (3, 4, 5, 6, 7, 9, 12):
        c = Conwip(cap=cap, p=p, seed=1)
        ws = []
        for _ in range(n):
            c.step()
            ws.append(sum(c.wip().values()) + c.free)
        res.append(("CONWIP", cap, c.shipped / n, mean(ws)))
    for cards in ((1, 1, 1, 1), (0, 1, 1, 1), (1, 2, 2, 2), (0, 2, 2, 2), (3, 1, 2, 1), (0, 3, 3, 3), (0, 4, 4, 4)):
        o = OneCard(cards=cards, start=False, p=p, seed=1)
        ws = []
        if cards[0] == 0:
            o.inb[1] = []
            # unlimited raw: pool 0 is replenished at once
            o.box[0] = 1
        for _ in range(n):
            o.step()
            ws.append(sum(o.wip().values()))
        res.append((f"1 card {cards}", sum(cards), o.shipped / n, mean(ws)))
    for rate in (0.4, 0.5, 0.6, 0.65, 0.7, 0.72, 0.75):
        m = Push(rate=rate, p=p, seed=1)
        ws = []
        for _ in range(n):
            m.step()
            ws.append(sum(m.wip().values()))
        res.append((f"Push rate {rate}", "", m.shipped / n, mean(ws[n // 2 :])))
    for r in res:
        print(f"  {r[0]:<20} TH {r[2]:.3f}  avg WIP {r[3]:7.2f}  CT by Little {r[3] / r[2]:7.2f}")


if __name__ == "__main__":
    hand_checks()
    trace(TwoCard(), 8, "Slide start")
    trace(OneCard(), 8, "Slide start")
    trace(Conwip(), 8, "Slide start")
    trace(Push(schedule=MRP_SCHED), 8, "Slide start, schedule read as 8 rounds")
    breakdown()
    stochastic()
