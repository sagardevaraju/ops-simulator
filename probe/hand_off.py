"""Compares the None sequence with the literal figures in slide_rules.py. None removes the turn order and
frees cards before starting, so it is more than a removed wait. See probe/round_contract.py for the reference.
None: all stations finish and move (3, 2, 1), release fills Station 1, then all stations start (3, 2, 1).
Capacity 1 and no randomness. See "The round" in docs/design/push_pull_simulator_design.md."""
from slide_rules import conwip as literal_conwip, one_card as literal_one_card, two_card as literal_two_card, rate


def conwip(w, n=3000):
    inb, ws = [0, 0, 0], [0, 0, 0]
    free, ship = w, 0
    for _ in range(n):
        for s in (2, 1, 0):
            if ws[s]:
                ws[s] = 0
                if s == 2:
                    ship += 1
                    free += 1
                else:
                    inb[s + 1] += 1
        inb[0] += free
        free = 0
        for s in (2, 1, 0):
            if inb[s] and not ws[s]:
                inb[s] -= 1
                ws[s] = 1
    return ship / n


def one_card(raw, c1, c2, c3, n=3000):
    box = {0: raw, 1: c1, 2: c2, 3: c3}
    inb, ws = {1: [], 2: [], 3: []}, {1: 0, 2: 0, 3: 0}
    ship = 0
    for _ in range(n):
        for s in (3, 2, 1):
            if ws[s]:
                ws[s] = 0
                if s == 3:
                    ship += 1
                    box[3] += 1
                else:
                    inb[s + 1].append(s)
        for s in (3, 2, 1):
            if s == 1:
                while box[0] > 0:
                    box[0] -= 1
                    inb[1].append(0)
            if not ws[s] and box[s] > 0 and inb[s]:
                box[inb[s].pop(0)] += 1
                box[s] -= 1
                ws[s] = 1
    return ship / n


def two_card(n=3000, warm=200):
    inb, ws = {1: 4, 2: 1, 3: 2}, {1: 1, 2: 1, 3: 1}
    out = {1: 0, 2: 1, 3: 1}
    p, m = {1: 0, 2: 0, 3: 0}, {1: 0, 2: 0, 3: 0}
    ship = base = 0

    def collect():
        for s in (3, 2):
            while m[s] and out[s - 1]:
                m[s] -= 1
                inb[s] += 1
                out[s - 1] -= 1
                p[s - 1] += 1
        inb[1] += m[1]
        m[1] = 0

    for t in range(n):
        for s in (3, 2, 1):
            if ws[s]:
                ws[s] = 0
                out[s] += 1
        ship += out[3]
        p[3] += out[3]
        out[3] = 0
        collect()
        for s in (3, 2, 1):
            if p[s] and inb[s] and not ws[s]:
                p[s] -= 1
                inb[s] -= 1
                m[s] += 1
                ws[s] = 1
        if t == warm - 1:
            base = ship
    return (ship - base) / (n - warm)


if __name__ == "__main__":
    print("Method                 literal   none")
    for w in range(1, 8):
        print(f"CONWIP W={w:<14} {rate(literal_conwip(w)):.3f}   {conwip(w):.3f}")
    print(f"1 card (3, 1, 2, 1)    {rate(literal_one_card()):.3f}   {one_card(3, 1, 2, 1):.3f}")
    print(f"2 card, slide cards    {rate(literal_two_card()):.3f}   {two_card():.3f}")
