/**
 * 1 card kanban, 2 card kanban and MRP against traces recorded from the Python references,
 * probe/slide_rules.py and probe/round_contract.py, by src/checks/fixtures/generate_mode_traces.py.
 * The board is compared round by round. The throughput table in docs/rule_table.md is checked on
 * the TypeScript engine directly, as course numbers rather than as recorded output. Nobody has hand
 * checked the traces yet, so each carries checkedBySagar: false.
 */
import { describe, expect, it } from "vitest";
import { createInitialState, noEmit, runGame, runRound } from "../../src/core/engine";
import { plantDraws } from "../../src/core/plant";
import { canonicalList } from "../../src/core/replay";
import type { HandOff, Mode, Module, Params, State } from "../../src/core/types";
import { kanban1, kanban2, mrp } from "../../src/methods";
import { errorCode, fixture, settings } from "../helpers/settings";

type Trace = { name: string; handOff: HandOff; start: Mode; checkedBySagar: boolean; rows: number[][]; cards?: number[]; production?: number[]; move?: number[]; schedule?: number[] };
type TraceFile = { checkedBySagar: boolean; method: string; columns: string[]; traces: Trace[]; rates?: { rate: number; handOff: HandOff; start: Mode; cards?: number[]; production?: number[]; move?: number[] }[] };

const files: [Module, TraceFile][] = [
  [kanban1, fixture<TraceFile>("traces/kanban1.json")],
  [kanban2, fixture<TraceFile>("traces/kanban2.json")],
  [mrp, fixture<TraceFile>("traces/mrp.json")],
];

function paramsOf(trace: { cards?: number[]; production?: number[]; move?: number[]; schedule?: number[] }): Params {
  if (trace.cards) return { cards: trace.cards };
  if (trace.production && trace.move) return { production: trace.production, move: trace.move };
  return { schedule: trace.schedule! };
}

/** The board in the fixture's own columns. "released" is every job made, slide setup jobs included. */
function rowOf(state: State, columns: string[]): number[] {
  return columns.map((column) => {
    if (column === "shipped") return state.shipped;
    if (column === "released") return state.nextJobId - 1;
    if (column.startsWith("box.")) return state.boxes[column]!;
    return state.zones[column]!.length;
  });
}

function run(module: Module, params: Params, handOff: HandOff, mode: Mode, rounds: number, each?: (state: State, round: number) => void): State {
  const go = settings({ mode, handOff, params });
  let state = createInitialState(module, go);
  for (let t = 1; t <= rounds; t++) {
    state = runRound(state, module, plantDraws(go, t), go, [], noEmit);
    each?.(state, t);
  }
  return state;
}

/** Long run output per round at capacity 1 with no randomness, measured after a warm up. */
function longRun(module: Module, params: Params, handOff: HandOff, mode: Mode): number {
  const { metrics } = runGame(module, settings({ mode, handOff, params }), { horizon: 2200, warmUp: 200 });
  return metrics.throughput;
}

describe.each(files.map(([module, file]) => [module.id, module, file] as const))("%s against the Python traces", (_id, module, file) => {
  it("names its method and says Sagar has not checked it", () => {
    expect(file.method).toBe(module.id);
    expect(file.checkedBySagar).toBe(false);
    for (const trace of file.traces) expect(trace.checkedBySagar).toBe(false);
    expect(file.traces.length).toBeGreaterThan(0);
  });

  it.each(file.traces.map((trace) => [trace.name, trace] as const))("%s", (_name, trace) => {
    run(module, paramsOf(trace), trace.handOff, trace.start, trace.rows.length, (state, t) => {
      expect(rowOf(state, file.columns), `round ${t}`).toEqual(trace.rows[t - 1]);
      // Station L ships within its own turn, so nothing is left on the finished pile at a round's end.
      expect(state.zones["outbound.3"], `round ${t}`).toEqual([]);
      module.invariant(state);
    });
  });

  it.each((file.rates ?? []).map((r) => [JSON.stringify(r), r] as const))("long run output matches the Python: %s", (_name, r) => {
    expect(longRun(module, paramsOf(r), r.handOff, r.start)).toBeCloseTo(r.rate, 3);
  });
});

describe("the throughput table in docs/rule_table.md, on the TypeScript engine", () => {
  const cases: [string, Module, Params, Mode, number][] = [
    ["1 card, slide cards, 7 cards", kanban1, { cards: [3, 1, 2, 1] }, "slide", 0.5],
    ["1 card, 1 extra card at Station 1", kanban1, { cards: [3, 2, 2, 1] }, "slide", 0.5],
    ["1 card, 1, 2, 2, 2 cards, 7 in total", kanban1, { cards: [1, 2, 2, 2] }, "batch", 1.0],
    ["1 card, 2 cards at Stations 1, 2 and 3, 2 raw cards", kanban1, { cards: [2, 2, 2, 2] }, "batch", 1.0],
    ["1 card, 2 cards at Stations 1, 2 and 3, 3 raw cards", kanban1, { cards: [3, 2, 2, 2] }, "slide", 1.0],
    ["2 card, slide cards, 12 cards", kanban2, { production: [1, 2, 2], move: [4, 1, 2] }, "slide", 0.5],
    ["2 card, one Station 1 move card changed to a production card", kanban2, { production: [2, 2, 2], move: [3, 1, 2] }, "slide", 1.0],
  ];
  it.each(cases)("%s: %s gives the table's rate under literal", (_name, module, params, mode, want) => {
    expect(longRun(module, params, "literal", mode)).toBeCloseTo(want, 3);
  });

  it("all six single moves of one card from the slide's 1 card placement stay at 0.5", () => {
    const slide = [3, 1, 2, 1];
    const moved: number[][] = [];
    for (let from = 0; from < 4; from++) {
      for (let to = 0; to < 4; to++) {
        if (from === to || slide[from]! < 2) continue;
        const cards = slide.slice();
        cards[from]!--;
        cards[to]!++;
        moved.push(cards);
      }
    }
    expect(moved).toHaveLength(6);
    for (const cards of moved) expect(longRun(kanban1, { cards }, "literal", "batch"), JSON.stringify(cards)).toBeCloseTo(0.5, 3);
  });

  it("under literal rules Stations 1, 2 and 3 each need 2 cards, and the raw loop needs 1", () => {
    for (const raw of [1, 2, 3]) {
      for (const a of [1, 2, 3]) {
        for (const b of [1, 2, 3]) {
          for (const c of [1, 2, 3]) {
            const want = Math.min(a, b, c) >= 2 ? 1.0 : 0.5;
            expect(longRun(kanban1, { cards: [raw, a, b, c] }, "literal", "batch"), `${raw}, ${a}, ${b}, ${c}`).toBeCloseTo(want, 3);
          }
        }
      }
    }
  });

  it("under none, the slide placements reach 1.0 for 1 card and 2 card", () => {
    expect(longRun(kanban1, { cards: [3, 1, 2, 1] }, "none", "slide")).toBeCloseTo(1.0, 3);
    expect(longRun(kanban2, { production: [1, 2, 2], move: [4, 1, 2] }, "none", "slide")).toBeCloseTo(1.0, 3);
  });
});

describe("the Results table in docs/module_contract.md", () => {
  const shippedAfter = (module: Module, params: Params, handOff: HandOff) => {
    const out: number[] = [];
    run(module, params, handOff, "slide", 8, (state) => out.push(state.shipped));
    return out;
  };
  it("2 card ships 2, 2, 3, 4, 5, 6, 7, 8 literal and 2, 3, 4, 5, 6, 7, 8, 9 none", () => {
    const slide = { production: [1, 2, 2], move: [4, 1, 2] };
    expect(shippedAfter(kanban2, slide, "literal")).toEqual([2, 2, 3, 4, 5, 6, 7, 8]);
    expect(shippedAfter(kanban2, slide, "none")).toEqual([2, 3, 4, 5, 6, 7, 8, 9]);
  });
  it("1 card ships 1, 1, 2, 2, 3, 3, 4, 4 literal and 1 to 8 none", () => {
    expect(shippedAfter(kanban1, { cards: [3, 1, 2, 1] }, "literal")).toEqual([1, 1, 2, 2, 3, 3, 4, 4]);
    expect(shippedAfter(kanban1, { cards: [3, 1, 2, 1] }, "none")).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });
  it("MRP ships 1, 2, 3, 3, 4, 5, 6, 7 literal and 1 to 8 none, then stops with 25 released", () => {
    const slide = { schedule: [4, 2, 2, 1, 4, 4, 4, 4] };
    expect(shippedAfter(mrp, slide, "literal")).toEqual([1, 2, 3, 3, 4, 5, 6, 7]);
    expect(shippedAfter(mrp, slide, "none")).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    for (const handOff of ["literal", "none"] as const) {
      const state = run(mrp, slide, handOff, "slide", 60);
      expect(state.nextJobId - 1 - 7).toBe(25);
      // Everything released eventually ships, and the floor empties.
      expect(state.shipped).toBe(32);
    }
  });
  it("the paper sketch of 2 card, rounds 1 and 2, under both values", () => {
    const sketch = (handOff: HandOff) => {
      const rows: string[] = [];
      run(kanban2, { production: [1, 2, 2], move: [4, 1, 2] }, handOff, "slide", 2, (s) => {
        const n = (z: string) => s.zones[z]!.length;
        rows.push([1, 2, 3].map((k) => `${n(`inbound.${k}`)},${n(`machine.${k}`)},${n(`outbound.${k}`)}`).join(" / ") + ` P ${[1, 2, 3].map((k) => s.boxes[`box.P.${k}`]).join("")} M ${[1, 2, 3].map((k) => s.boxes[`box.M.${k}`]).join("")} shipped ${s.shipped}`);
      });
      return rows;
    };
    expect(sketch("literal")).toEqual(["4,0,1 / 1,0,2 / 2,0,0 P 002 M 000 shipped 2", "4,1,0 / 1,1,1 / 2,1,0 P 001 M 000 shipped 2"]);
    expect(sketch("none")).toEqual(["4,0,1 / 1,0,2 / 1,1,0 P 001 M 001 shipped 2", "4,0,1 / 0,1,1 / 1,1,0 P 001 M 011 shipped 3"]);
  });
});

describe("slide starts", () => {
  it("1 card, slide 30: cards by the loop docs/rule_table.md gives them, ids in line order", () => {
    const state = kanban1.initialState({ cards: [3, 1, 2, 1] }, 3, "slide");
    expect(state.zones).toEqual({ "inbound.1": [5, 6, 7], "machine.1": [4], "inbound.2": [], "machine.2": [3], "inbound.3": [2], "machine.3": [1], "outbound.3": [] });
    const owners = [1, 2, 3, 4, 5, 6, 7].map((id) => state.jobs[id]!.card);
    expect(owners).toEqual([3, 2, 2, 1, 0, 0, 0].map((owner) => ({ type: "K", owner })));
    expect(state.boxes).toEqual({ "box.K.0": 0, "box.K.1": 0, "box.K.2": 0, "box.K.3": 0 });
  });
  it("2 card, slide 26: P 1, 2, 2 and M 4, 1, 2 on the board, none free", () => {
    const state = kanban2.initialState({ production: [1, 2, 2], move: [4, 1, 2] }, 3, "slide");
    const where = (zone: string) => state.zones[zone]!.map((id) => `${state.jobs[id]!.card!.type}${state.jobs[id]!.card!.owner}`);
    expect([1, 2, 3].map((k) => [where(`inbound.${k}`), where(`machine.${k}`), where(`outbound.${k}`)])).toEqual([
      [["M1", "M1", "M1", "M1"], ["P1"], []],
      [["M2"], ["P2"], ["P2"]],
      [["M3", "M3"], ["P3"], ["P3"]],
    ]);
    expect(state.zones["outbound.3"]).toEqual([1]);
    expect(Object.values(state.boxes).every((n) => n === 0)).toBe(true);
  });
  it("MRP, slide 36: the CONWIP places with no cards", () => {
    const state = mrp.initialState({ schedule: [4, 2, 2, 1, 4, 4, 4, 4] }, 3, "slide");
    expect(state.zones["inbound.1"]).toEqual([5, 6, 7]);
    expect(Object.values(state.jobs).every((job) => job.card === null)).toBe(true);
    expect(state.boxes).toEqual({});
  });
  it("refuses bad settings", () => {
    expect(() => kanban1.initialState({ cards: [3, 1, 2] }, 3, "batch")).toThrow(errorCode("invalid_settings"));
    expect(() => kanban1.initialState({ cards: [3, 1, 0, 1] }, 3, "batch")).toThrow(errorCode("invalid_settings"));
    expect(() => kanban1.initialState({ cards: [3, 0, 2, 1] }, 3, "slide")).toThrow(errorCode("invalid_settings"));
    expect(() => kanban1.initialState({ cards: 7 }, 3, "batch")).toThrow(errorCode("invalid_settings"));
    expect(() => kanban1.initialState({ cards: [3, 1, 2, 1] }, 4, "slide")).toThrow(errorCode("invalid_settings"));
    expect(() => kanban2.initialState({ production: [1, 2, 2] }, 3, "batch")).toThrow(errorCode("invalid_settings"));
    expect(() => kanban2.initialState({ production: [1, 1, 2], move: [4, 1, 2] }, 3, "slide")).toThrow(errorCode("invalid_settings"));
    expect(() => mrp.initialState({ schedule: [] }, 3, "batch")).toThrow(errorCode("invalid_settings"));
    expect(() => mrp.initialState({ schedule: [1, -1] }, 3, "batch")).toThrow(errorCode("invalid_settings"));
    expect(() => mrp.initialState({ schedule: 4 }, 3, "batch")).toThrow(errorCode("invalid_settings"));
  });
  it("a lost card throws invariant_broken in both kanban modules", () => {
    const one = kanban1.initialState({ cards: [3, 1, 2, 1] }, 3, "slide");
    expect(() => kanban1.invariant({ ...one, jobs: { ...one.jobs, 1: { ...one.jobs[1]!, card: null } } })).toThrow(errorCode("invariant_broken"));
    const two = kanban2.initialState({ production: [1, 2, 2], move: [4, 1, 2] }, 3, "slide");
    expect(() => kanban2.invariant({ ...two, boxes: { ...two.boxes, "box.M.2": 1 } })).toThrow(errorCode("invariant_broken"));
  });
  it("hashes only whole numbers, with list params written as length then values", () => {
    const state = mrp.initialState({ schedule: [4, 2] }, 3, "slide");
    expect(canonicalList(state).slice(0, 4)).toEqual([1, 2, 4, 2]);
  });
});

describe("cards stay with their own loop", () => {
  it("1 card: a stray card in a station's box does not let it start", () => {
    const state = kanban1.initialState({ cards: [3, 1, 2, 1] }, 3, "batch");
    const loaded: State = { ...state, nextJobId: 2, jobs: { 1: { id: 1, card: { type: "K", owner: 0 }, arrival: 0, released: 0 } }, zones: { ...state.zones, "inbound.2": [1] }, boxes: { ...state.boxes, "box.K.0": 2, "box.K.2": 3 }, strayCards: { "box.K.2": [{ type: "K", owner: 1 }, { type: "K", owner: 1 }, { type: "K", owner: 3 }] } };
    expect(kanban1.start(loaded, 2, noEmit)).toEqual(loaded);
  });
  it("2 card: the move card a started job held goes back to its own box, and the production card goes on", () => {
    let state = kanban2.initialState({ production: [1, 2, 2], move: [4, 1, 2] }, 3, "slide");
    state = { ...state, zones: { ...state.zones, "machine.3": [], "outbound.3": [1, 2] }, boxes: { ...state.boxes, "box.P.3": 1 } };
    const started = kanban2.start(state, 3, noEmit);
    expect(started.zones["machine.3"]).toEqual([3]);
    expect(started.jobs[3]!.card).toEqual({ type: "P", owner: 3 });
    expect(started.boxes["box.M.3"]).toBe(1);
    expect(started.boxes["box.P.3"]).toBe(0);
  });
});
