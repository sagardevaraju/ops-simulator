"""Tests the proposed contract: finish, start, transfer and release hooks, driven by one engine.
Literal: for each station 3, 2, 1: finish, start, transfer, then release after Station 1.
None: all finish, all transfer, release, then all start, each in the order 3, 2, 1.
Modules never see the setting. Capacity 1 and no randomness. Compare with slide_rules.py and hand_off.py."""
from slide_rules import conwip as lit_conwip, one_card as lit_one, two_card as lit_two, mrp as lit_mrp, rate


class Conwip:
    def __init__(s, w, slide=None):
        # Slide 33 start at 7 or more cards, matching slide_rules.py. Otherwise jobs wait at Station 1.
        slide = w >= 7 if slide is None else slide
        s.inb = {1: 3, 2: 0, 3: 1} if slide else {1: w, 2: 0, 3: 0}
        s.ws = {1: 1, 2: 1, 3: 1} if slide else {1: 0, 2: 0, 3: 0}
        s.done = s.ship = 0
        s.free = max(w - 7, 0) if slide else 0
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


def state(m):
    """Full board in the form slide_rules.py returns, so the two can be compared exactly."""
    if isinstance(m, TwoCard):
        return m.ship, {k: (m.inb[k], m.ws[k], m.out[k]) for k in (1, 2, 3)}, dict(m.P), dict(m.M)
    if isinstance(m, OneCard):
        return m.ship, {k: (len(m.inb[k]), m.ws[k]) for k in (1, 2, 3)}, dict(m.box)
    if isinstance(m, Mrp):
        return m.ship, {k: (m.inb[k], m.ws[k]) for k in (1, 2, 3)}
    return m.ship, {k: (m.inb[k], m.ws[k]) for k in (1, 2, 3)}, m.free


def assert_matches_literal(name, make, literal, rounds=300):
    m, step = make(), literal()
    for t in range(1, rounds + 1):
        run_round(m, "literal")
        got, want = state(m), step()
        assert got == tuple(want[: len(got)]), f"{name} differs at round {t}: {got} against {want}"


def no_turn_order(m):
    for k in (3, 2, 1):
        m.finish(k)
    for k in (3, 2, 1):
        m.start(k)
    for k in (3, 2, 1):
        m.transfer(k)
    m.release()


def ship_first(m):
    for k in (3, 2, 1):
        m.finish(k)
        m.transfer(k)
        if k == 1:
            m.release()
        m.start(k)


def out_with(make, round_fn, n=3000, warm=240):
    m = make()
    for t in range(n + warm):
        round_fn(m)
        if t == warm - 1:
            base = m.ship
    return round((m.ship - base) / n, 3)


def two_card_extra_production():
    m = TwoCard()
    m.inb[1] -= 1
    m.P[1] += 1
    return m


if __name__ == "__main__":
    for w in range(1, 9):
        assert_matches_literal(f"CONWIP {w}", lambda: Conwip(w), lambda: lit_conwip(w))
        assert out(lambda: Conwip(w), "literal") == round(min(w / 6, 1), 3), w
        assert out(lambda: Conwip(w), "none") == round(min(w / 3, 1), 3), w
    assert_matches_literal("1 card", OneCard, lit_one)
    assert_matches_literal("2 card", TwoCard, lit_two)
    assert_matches_literal("MRP", Mrp, lit_mrp)

    expected = [("1 card", OneCard, 0.5, 0.5, 0.5, 1.0), ("2 card", TwoCard, 0.5, 0.5, 0.5, 1.0)]
    print("method     literal  no turn order  ship first  none")
    for name, make, lit, a, b, none in expected:
        row = out(make, "literal"), out_with(make, no_turn_order), out_with(make, ship_first), out(make, "none")
        print(f"{name:<10} {row[0]:<8} {row[1]:<14} {row[2]:<11} {row[3]}")
        assert row == (lit, a, b, none), name
    print("CONWIP W    literal  no turn order  ship first  none")
    for w in range(1, 10):
        make = lambda: Conwip(w)
        row = out(make, "literal"), out_with(make, no_turn_order), out_with(make, ship_first), out(make, "none")
        print(f"{w:<11} {row[0]:<8} {row[1]:<14} {row[2]:<11} {row[3]}")
        assert row == tuple(round(min(w / d, 1), 3) for d in (6, 4, 5, 3)), w

    # The two reasons bind on different loops: each change alone frees different 1 card placements.
    def one(cards):
        return lambda: OneCard(cards, slide=False)

    assert (out(one((3, 1, 2, 2)), "literal"), out_with(one((3, 1, 2, 2)), no_turn_order)) == (0.5, 1.0)
    assert (out(one((3, 2, 2, 1)), "literal"), out_with(one((3, 2, 2, 1)), ship_first)) == (0.5, 1.0)
    # Stations 1, 2 and 3 each need 2 cards under literal rules, and the raw loop needs 1.
    for raw in (1, 2, 3):
        for a in (1, 2, 3):
            for b in (1, 2, 3):
                for c in (1, 2, 3):
                    want = 1.0 if min(a, b, c) >= 2 else 0.5
                    assert out(one((raw, a, b, c)), "literal") == want, (raw, a, b, c)

    placed = out(lambda: OneCard((1, 2, 2, 2), slide=False), "literal")
    extra = out(two_card_extra_production, "literal")
    print(f"1 card, same 7 cards placed 1, 2, 2, 2: {placed}")
    print(f"2 card, one move card changed to production: {extra}")
    assert placed == 1.0 and extra == 1.0
    print("All checks passed.")
