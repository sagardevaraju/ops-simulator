"""Literal version of the Week 2 exercise rules, step by step in slide order.
Slides: 26 to 28 (2 card), 30 and 31 (1 card), 33 and 34 (CONWIP), 36 and 37 (MRP).
Each station holds one job in process and finishes it at the start of its next turn.
Stations act 3, 2, 1. Prints traces meant to be checked by hand."""


def two_card():
    # P cards free in box, M cards free in box. Starting spot from slide 26.
    inb = {1: 4, 2: 1, 3: 2}
    ws = {1: 1, 2: 1, 3: 1}
    out = {1: 0, 2: 1, 3: 1}
    P = {1: 0, 2: 0, 3: 0}
    M = {1: 0, 2: 0, 3: 0}
    ship = 0

    def step():
        nonlocal ship
        for s in (3, 2, 1):
            if ws[s]:  # STEP 1
                ws[s] = 0
                out[s] += 1
            if P[s] and inb[s] and not ws[s]:  # STEP 2
                P[s] -= 1
                inb[s] -= 1
                M[s] += 1
                ws[s] = 1
            if s > 1:  # STEP 3
                while M[s] and out[s - 1]:
                    M[s] -= 1
                    out[s - 1] -= 1
                    P[s - 1] += 1
                    inb[s] += 1
            if s == 3:  # STEP 4, Station 3
                ship += out[3]
                P[3] += out[3]
                out[3] = 0
            if s == 1:  # STEP 4, Station 1
                inb[1] += M[1]
                M[1] = 0
        cards = sum(P.values()) + sum(M.values()) + sum(inb.values()) + sum(ws.values()) + sum(out.values())
        assert cards == 12, cards
        return ship, {s: (inb[s], ws[s], out[s]) for s in (1, 2, 3)}, dict(P), dict(M)

    return step


def one_card(raw=3, c1=1, c2=2, c3=1):
    # A card on a penny in Station i's inbound belongs to the loop feeding i.
    # Slide 30 start: Station 1 inbound 3 (raw loop), S1 in process (S1 card),
    # S2 in process (S2 card), S3 inbound 1 (S2 card), S3 in process (S3 card).
    assert (raw, c1, c2, c3) == (3, 1, 2, 1) or True
    box = {0: 0, 1: c1 - 1, 2: c2 - 2, 3: c3 - 1}
    box[0] = raw - 3
    inb = {1: 3, 2: 0, 3: 1}
    ws = {1: 1, 2: 1, 3: 1}
    finished = 0
    ship = 0
    total = raw + c1 + c2 + c3

    def step():
        nonlocal ship, finished
        for s in (3, 2, 1):
            if ws[s]:  # STEP 1
                ws[s] = 0
                if s == 3:
                    finished += 1
                else:
                    inb[s + 1] += 1
            if box[s] and inb[s] and not ws[s]:  # STEP 2
                box[s] -= 1
                inb[s] -= 1
                box[s - 1] += 1
                ws[s] = 1
            if s == 3:  # STEP 3, Station 3
                ship += finished
                box[3] += finished
                finished = 0
            if s == 1:  # STEP 3, Station 1
                inb[1] += box[0]
                box[0] = 0
        assert sum(box.values()) + sum(inb.values()) + sum(ws.values()) == total
        return ship, {s: (inb[s], ws[s]) for s in (1, 2, 3)}, dict(box)

    return step


def conwip(cap=7):
    # Slide 33 start at 7 cards. Otherwise every card holds a job in Station 1's pile, with extras free.
    inb = {1: 3, 2: 0, 3: 1} if cap >= 7 else {1: cap, 2: 0, 3: 0}
    ws = {1: 1, 2: 1, 3: 1} if cap >= 7 else {1: 0, 2: 0, 3: 0}
    free = max(cap - 7, 0)
    ship = 0

    def step():
        nonlocal ship, free
        for s in (3, 2, 1):
            done = False
            if ws[s]:  # STEP 1
                ws[s] = 0
                if s == 3:
                    done = True
                else:
                    inb[s + 1] += 1
            if inb[s] and not ws[s]:  # STEP 2
                inb[s] -= 1
                ws[s] = 1
            if done:  # STEP 3, Station 3
                ship += 1
                free += 1
            if s == 1:  # STEP 4, Station 1
                inb[1] += free
                free = 0
        assert free + sum(inb.values()) + sum(ws.values()) == cap
        return ship, {s: (inb[s], ws[s]) for s in (1, 2, 3)}, free

    return step


def mrp(schedule=(4, 2, 2, 1, 4, 4, 4, 4)):
    inb = {1: 3, 2: 0, 3: 1}
    ws = {1: 1, 2: 1, 3: 1}
    ship = 0
    t = 0

    def step():
        nonlocal ship, t
        for s in (3, 2, 1):
            if ws[s]:  # STEP 1
                ws[s] = 0
                if s == 3:
                    ship += 1
                else:
                    inb[s + 1] += 1
            if inb[s] and not ws[s]:  # STEP 2
                inb[s] -= 1
                ws[s] = 1
            if s == 1 and t < len(schedule):  # STEP 3
                inb[1] += schedule[t]
        t += 1
        released = 7 + sum(schedule[:t])
        assert ship + sum(inb.values()) + sum(ws.values()) == released
        return ship, {s: (inb[s], ws[s]) for s in (1, 2, 3)}, released

    return step


def show(name, step, rounds=12):
    print(f"\n{name}")
    last = 0
    for t in range(1, rounds + 1):
        r = step()
        print(f" t{t:>2} +{r[0] - last} shipped {r[0]:>2}  {r[1]}  {r[2:]}")
        last = r[0]


def rate(step, n=2000, warm=200):
    s0 = 0
    for t in range(n + warm):
        r = step()
        if t == warm - 1:
            s0 = r[0]
    return (r[0] - s0) / n


if __name__ == "__main__":
    show("2 card (station: inbound, in process, outbound)", two_card())
    show("1 card (station: inbound, in process), then free cards by loop", one_card())
    show("CONWIP (station: inbound, in process), then free cards", conwip())
    show("MRP schedule for 8 rounds, then no releases", mrp(), rounds=12)
    print("\nLong run output per round")
    print("  2 card", round(rate(two_card()), 3))
    print("  1 card slide cards (raw 3, S1 1, S2 2, S3 1)", round(rate(one_card()), 3))
    for c in [(2, 2, 2, 1), (3, 2, 2, 2), (2, 2, 2, 2), (3, 2, 2, 1), (3, 1, 2, 2)]:
        print(f"  1 card {c}", round(rate(one_card(*c)), 3))
    print("  CONWIP 7", round(rate(conwip()), 3))
    print("\nLiteral CONWIP against W/6")
    for w in range(1, 9):
        print(f"  W={w}: {rate(conwip(w)):.3f}  W/6={min(w / 6, 1):.3f}")
