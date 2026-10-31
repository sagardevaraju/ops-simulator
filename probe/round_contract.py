"""Tests the proposed contract: finish, start, transfer and release hooks, driven by one engine.
Literal: for each station 3, 2, 1: finish, start, transfer, then release after Station 1.
None: all finish, all transfer, release, then all start, each in the order 3, 2, 1.
Modules never see the setting. Capacity 1 and no randomness. Compare with slide_rules.py and hand_off.py."""
from slide_rules import conwip as lit_conwip, one_card as lit_one, two_card as lit_two, mrp as lit_mrp, rate


class Conwip:
    def __init__(s, w, slide=False):
        s.inb = {1: 3, 2: 0, 3: 1} if slide else {1: w, 2: 0, 3: 0}
        s.ws = {1: 1, 2: 1, 3: 1} if slide else {1: 0, 2: 0, 3: 0}
        s.done = s.free = s.ship = 0
    def finish(s, k):
        if s.ws[k]:
            s.ws[k] = 0
            if k == 3:
                s.done += 1
            else:
                s.inb[k + 1] += 1
    def start(s, k):
        if s.inb[k] and not s.ws[k]:
            s.inb[k] -= 1
            s.ws[k] = 1
    def transfer(s, k):
        if k == 3:
            s.ship += s.done
            s.free += s.done
            s.done = 0
    def release(s):
        s.inb[1] += s.free
        s.free = 0


class Mrp(Conwip):
    def __init__(s, schedule=(4, 2, 2, 1, 4, 4, 4, 4)):
        super().__init__(7, True)
        s.schedule, s.t = schedule, 0
    def release(s):
        if s.t < len(s.schedule):
            s.inb[1] += s.schedule[s.t]
        s.t += 1
    def transfer(s, k):
        if k == 3:
            s.ship += s.done
            s.done = 0


class OneCard:
    def __init__(s, cards=(3, 1, 2, 1), slide=True):
        raw, c1, c2, c3 = cards
        s.box = {0: raw - 3, 1: c1 - 1, 2: c2 - 2, 3: c3 - 1} if slide else {0: raw, 1: c1, 2: c2, 3: c3}
        s.inb = {1: [0] * 3, 2: [], 3: [2]} if slide else {1: [], 2: [], 3: []}
        s.ws = {1: 1, 2: 1, 3: 1} if slide else {1: 0, 2: 0, 3: 0}
        s.done = s.ship = 0
    def finish(s, k):
        if s.ws[k]:
            s.ws[k] = 0
            if k == 3:
                s.done += 1
            else:
                s.inb[k + 1].append(k)
    def start(s, k):
        if not s.ws[k] and s.box[k] > 0 and s.inb[k]:
            s.box[s.inb[k].pop(0)] += 1
            s.box[k] -= 1
            s.ws[k] = 1
    def transfer(s, k):
        if k == 3:
            s.ship += s.done
            s.box[3] += s.done
            s.done = 0
    def release(s):
        while s.box[0] > 0:
            s.box[0] -= 1
            s.inb[1].append(0)


class TwoCard:
    def __init__(s):
        s.inb, s.ws = {1: 4, 2: 1, 3: 2}, {1: 1, 2: 1, 3: 1}
        s.out = {1: 0, 2: 1, 3: 1}
        s.P, s.M = {1: 0, 2: 0, 3: 0}, {1: 0, 2: 0, 3: 0}
        s.ship = 0
    def finish(s, k):
        if s.ws[k]:
            s.ws[k] = 0
            s.out[k] += 1
    def start(s, k):
        if s.P[k] and s.inb[k] and not s.ws[k]:
            s.P[k] -= 1
            s.inb[k] -= 1
            s.M[k] += 1
            s.ws[k] = 1
    def transfer(s, k):
        if k > 1:
            while s.M[k] and s.out[k - 1]:
                s.M[k] -= 1
                s.inb[k] += 1
                s.out[k - 1] -= 1
                s.P[k - 1] += 1
        if k == 3:
            s.ship += s.out[3]
            s.P[3] += s.out[3]
            s.out[3] = 0
    def release(s):
        s.inb[1] += s.M[1]
        s.M[1] = 0


def run_round(m, mode):
    if mode == "literal":
        for k in (3, 2, 1):
            m.finish(k)
            m.start(k)
            m.transfer(k)
        m.release()
    else:
        for k in (3, 2, 1):
            m.finish(k)
        for k in (3, 2, 1):
            m.transfer(k)
        m.release()
        for k in (3, 2, 1):
            m.start(k)


def out(make, mode, n=3000, warm=200):
    m = make()
    for t in range(n + warm):
        run_round(m, mode)
        if t == warm - 1:
            base = m.ship
    return round((m.ship - base) / n, 3)


if __name__ == "__main__":
    print("system                 literal  literal check   none")
    for w in (1, 2, 3, 4, 5, 6, 7):
        print(f"CONWIP W={w:<14} {out(lambda: Conwip(w), 'literal'):<8} {rate(lit_conwip(w)):<14.3f} {out(lambda: Conwip(w), 'none')}")
    print(f"1 card slide           {out(OneCard, 'literal'):<8} {rate(lit_one()):<14.3f} {out(OneCard, 'none')}")
    print(f"2 card slide           {out(TwoCard, 'literal'):<8} {rate(lit_two()):<14.3f} {out(TwoCard, 'none')}")
    a, b = lit_mrp(), Mrp()
    same = True
    for _ in range(20):
        r = a()
        run_round(b, "literal")
        same = same and r[0] == b.ship
    print("MRP shipped matches literal over 20 rounds:", same, "total", b.ship)
    for name, make in (("1 card", OneCard), ("2 card", TwoCard), ("CONWIP 7", lambda: Conwip(7, True))):
        print(f"8 round literal ships, {name}: {[(lambda m: [run_round(m, 'literal') or m.ship for _ in range(8)])(make())]}")
    ref1, ref2, ref3 = lit_one(), lit_two(), lit_conwip()
    print("slide_rules 8 rounds: 1 card", [ref1()[0] for _ in range(8)], "2 card", [ref2()[0] for _ in range(8)], "CONWIP", [ref3()[0] for _ in range(8)])
