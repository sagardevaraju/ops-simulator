"""Writes the 1 card, 2 card and MRP trace fixtures the TypeScript tests compare against. Run with:

    python3 -B src/checks/fixtures/generate_mode_traces.py

Everything here comes from the independent Python references, probe/slide_rules.py and
probe/round_contract.py, imported read only, and never from the TypeScript under test.
Sagar has not hand checked these, so every trace says checkedBySagar: false.

Each row is the board at the end of a round, in the order given by "columns".
"""
import json
import os
import sys

sys.dont_write_bytecode = True
HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.abspath(os.path.join(HERE, "..", "..", ".."))
sys.path.insert(0, os.path.join(ROOT, "probe"))

import round_contract as rc  # noqa: E402
import slide_rules as sr  # noqa: E402

TRACES = os.path.join(HERE, "traces")
LONG = 300
HAND = 12


def write(path, data):
    with open(path, "w") as f:
        json.dump(data, f, indent=None)
        f.write("\n")


def one_row(result):
    shipped, board, box = result[0], result[1], result[2]
    return [shipped] + [x for k in (1, 2, 3) for x in board[k]] + [box[i] for i in (0, 1, 2, 3)]


def two_row(result):
    shipped, board, p, m = result
    return [shipped] + [x for k in (1, 2, 3) for x in board[k]] + [p[k] for k in (1, 2, 3)] + [m[k] for k in (1, 2, 3)]


def mrp_row(result):
    shipped, board, released = result
    return [shipped] + [x for k in (1, 2, 3) for x in board[k]] + [released]


def literal_rows(step, row, rounds):
    return [row(step()) for _ in range(rounds)]


def contract_rows(machine, mode, row, rounds, extra=None):
    rows = []
    for _ in range(rounds):
        rc.run_round(machine, mode)
        state = rc.state(machine)
        rows.append(row(state if extra is None else extra(machine, state)))
    return rows


def rate(make, mode, n=3000, warm=200):
    return rc.out(make, mode, n=n, warm=warm)


def trace(name, mode, source, rows, **settings):
    return {"name": name, "handOff": mode, "source": source, "checkedBySagar": False, **settings, "rows": rows}


def kanban1():
    out = {"checkedBySagar": False, "method": "kanban1",
           "columns": ["shipped", "inbound.1", "machine.1", "inbound.2", "machine.2", "inbound.3", "machine.3", "box.K.0", "box.K.1", "box.K.2", "box.K.3"],
           "traces": [], "rates": []}
    # Slide start, slide cards and the placements docs/rule_table.md lists.
    for cards in [(3, 1, 2, 1), (3, 2, 2, 2), (2, 2, 2, 2), (3, 1, 2, 2), (3, 2, 2, 1), (4, 1, 2, 1)]:
        out["traces"].append(trace(f"literal, slide start, cards {cards}", "literal", f"probe/slide_rules.py one_card{cards}",
                                   literal_rows(sr.one_card(*cards), one_row, HAND), start="slide", cards=list(cards)))
        if cards[0] < 3:
            continue  # round_contract.py's OneCard always puts 3 jobs in Station 1's pile, so it needs 3 raw cards.
        for mode in ("literal", "none"):
            out["traces"].append(trace(f"{mode}, slide start, cards {cards}, {LONG} rounds", mode, f"probe/round_contract.py OneCard({cards}), run_round {mode}",
                                       contract_rows(rc.OneCard(cards), mode, one_row, LONG), start="slide", cards=list(cards)))
    # Batch start, every card free in its owner's box, as round_contract.py checks the placements.
    for cards in [(1, 2, 2, 2), (3, 1, 2, 1), (2, 2, 2, 2), (1, 1, 1, 1), (3, 3, 3, 3)]:
        for mode in ("literal", "none"):
            out["traces"].append(trace(f"{mode}, batch start, cards {cards}, {LONG} rounds", mode, f"probe/round_contract.py OneCard({cards}, slide=False), run_round {mode}",
                                       contract_rows(rc.OneCard(cards, slide=False), mode, one_row, LONG), start="batch", cards=list(cards)))
    for cards, slide in [((3, 1, 2, 1), True), ((1, 2, 2, 2), False), ((3, 2, 2, 2), True), ((2, 2, 2, 2), False)]:
        for mode in ("literal", "none"):
            out["rates"].append({"cards": list(cards), "start": "slide" if slide else "batch", "handOff": mode,
                                 "rate": rate(lambda: rc.OneCard(cards, slide=slide), mode)})
    write(os.path.join(TRACES, "kanban1.json"), out)


def kanban2():
    out = {"checkedBySagar": False, "method": "kanban2",
           "columns": ["shipped", "inbound.1", "machine.1", "outbound.1", "inbound.2", "machine.2", "outbound.2", "inbound.3", "machine.3", "outbound.3",
                       "box.P.1", "box.P.2", "box.P.3", "box.M.1", "box.M.2", "box.M.3"],
           "traces": [], "rates": []}
    out["traces"].append(trace("literal, slide start, slide cards", "literal", "probe/slide_rules.py two_card",
                               literal_rows(sr.two_card(), two_row, HAND), start="slide", production=[1, 2, 2], move=[4, 1, 2]))
    for mode in ("literal", "none"):
        out["traces"].append(trace(f"{mode}, slide start, slide cards, {LONG} rounds", mode, f"probe/round_contract.py TwoCard, run_round {mode}",
                                   contract_rows(rc.TwoCard(), mode, two_row, LONG), start="slide", production=[1, 2, 2], move=[4, 1, 2]))
        # One Station 1 move card changed to a production card: one fewer job in Station 1's pile, one free P card.
        out["traces"].append(trace(f"{mode}, slide start, one Station 1 move card made a production card, {LONG} rounds", mode,
                                   f"probe/round_contract.py two_card_extra_production, run_round {mode}",
                                   contract_rows(rc.two_card_extra_production(), mode, two_row, LONG), start="slide", production=[2, 2, 2], move=[3, 1, 2]))
    for name, make, production, move in [("slide cards", rc.TwoCard, [1, 2, 2], [4, 1, 2]), ("one move card made a production card", rc.two_card_extra_production, [2, 2, 2], [3, 1, 2])]:
        for mode in ("literal", "none"):
            out["rates"].append({"name": name, "production": production, "move": move, "start": "slide", "handOff": mode, "rate": rate(make, mode)})
    write(os.path.join(TRACES, "kanban2.json"), out)


def mrp():
    out = {"checkedBySagar": False, "method": "mrp",
           "columns": ["shipped", "inbound.1", "machine.1", "inbound.2", "machine.2", "inbound.3", "machine.3", "released"],
           "traces": []}
    schedule = [4, 2, 2, 1, 4, 4, 4, 4]
    out["traces"].append(trace("literal, slide start, slide schedule", "literal", "probe/slide_rules.py mrp",
                               literal_rows(sr.mrp(), mrp_row, HAND), start="slide", schedule=schedule))

    def released(machine, state):
        # round_contract.py's Mrp does not report releases, so they are counted here from its own schedule.
        return state + (7 + sum(machine.schedule[: machine.t]),)

    for mode in ("literal", "none"):
        out["traces"].append(trace(f"{mode}, slide start, slide schedule, 40 rounds", mode, f"probe/round_contract.py Mrp, run_round {mode}",
                                   contract_rows(rc.Mrp(), mode, mrp_row, 40, released), start="slide", schedule=schedule))
    write(os.path.join(TRACES, "mrp.json"), out)


if __name__ == "__main__":
    os.makedirs(TRACES, exist_ok=True)
    kanban1()
    kanban2()
    mrp()
    print("Mode traces written.")
