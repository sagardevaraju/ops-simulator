/**
 * The shared module suite, item 41, run on every module in the method list. Hand traces come from
 * src/checks/fixtures/traces/, generated from probe/slide_rules.py and probe/round_contract.py.
 * Nobody has hand checked them yet, so each carries checkedBySagar: false.
 */
import { describe, expect, it } from "vitest";
import { createInitialState, drainShipped, noEmit, runGame, runRound, stationOrder } from "../../src/core/engine";
import { plantDraws, plantValue, STREAM } from "../../src/core/plant";
import { canonicalList, hashState } from "../../src/core/replay";
import type { HandOff, Module, Params, RuleEvent, RunSettings, State } from "../../src/core/types";
import { conwip, getMethod, METHODS, push } from "../../src/methods";
import { addJob, floorPpm, moveJob } from "../../src/methods/shared";
import { errorCode, fixture, settings, station } from "../helpers/settings";

const HAND_OFFS: HandOff[] = ["literal", "none"];

function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const inner of Object.values(value)) deepFreeze(inner);
  }
  return value;
}

/** Settings that make every rule of a module fire, at random capacity with orders waiting. */
function variants(module: Module): { name: string; params: Params; over: Partial<RunSettings> }[] {
  const line = [station(800000), station(700000, 2), station(900000)];
  const orders = { pattern: "random", ratePpm: 300000 } as const;
  if (module.id === "conwip") {
    return [
      { name: "no orders", params: { cards: 4 }, over: { stations: line } },
      { name: "orders", params: { cards: 2 }, over: { stations: line, orders } },
    ];
  }
  if (module.id === "kanban1") {
    return [
      { name: "no orders", params: { cards: [2, 2, 3, 2] }, over: { stations: line } },
      { name: "orders", params: { cards: [1, 2, 1, 2] }, over: { stations: line, orders } },
    ];
  }
  if (module.id === "kanban2") {
    return [
      { name: "no orders", params: { production: [2, 3, 2], move: [3, 2, 2] }, over: { stations: line } },
      { name: "orders", params: { production: [1, 2, 1], move: [2, 1, 2] }, over: { stations: line, orders } },
    ];
  }
  if (module.id === "mrp") {
    // A schedule long enough that jobs keep flowing for a whole test run, with gaps of no release.
    const schedule = Array.from({ length: 200 }, (_, i) => [1, 0, 2, 1, 0][i % 5]!);
    return [
      { name: "no orders", params: { schedule }, over: { stations: line } },
      { name: "orders", params: { schedule }, over: { stations: line, orders } },
    ];
  }
  return [
    { name: "even, no orders", params: { releaseRatePpm: 300000, onArrival: 0 }, over: { stations: line } },
    { name: "random pacing, orders", params: { releaseRatePpm: 400000, onArrival: 0 }, over: { stations: line, orders, releasePacing: "random" } },
    { name: "on arrival", params: { releaseRatePpm: 0, onArrival: 1 }, over: { stations: line, orders } },
  ];
}

describe.each(METHODS.map((module) => [module.id, module] as const))("module %s", (_id, module) => {
  it("is in the method list and lists its rules with text and a source", () => {
    expect(getMethod(module.id)).toBe(module);
    expect(module.rules.length).toBeGreaterThan(0);
    const ids = module.rules.map((rule) => rule.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const rule of module.rules) {
      expect(rule.text.length).toBeGreaterThan(0);
      expect(rule.source.length).toBeGreaterThan(0);
    }
  });

  it("every rule fires, and every event names a known rule and real zones", () => {
    const fired = new Set<string>();
    for (const handOff of HAND_OFFS) {
      for (const { params, over } of variants(module)) {
        const run = settings({ ...over, handOff, params });
        const state = createInitialState(module, run);
        const emit = (event: RuleEvent) => {
          fired.add(event.rule);
          expect(module.rules.some((rule) => rule.id === event.rule), event.rule).toBe(true);
          for (const zone of event.zones) expect(zone in state.zones || zone in state.boxes, zone).toBe(true);
        };
        runGame(module, run, { horizon: 300, warmUp: 0, emit });
      }
    }
    expect([...fired].sort()).toEqual(module.rules.map((rule) => rule.id).sort());
  });

  it("conserves jobs and cards every round, with counts never below zero, under both hand off values", () => {
    for (const handOff of HAND_OFFS) {
      for (const { params, over } of variants(module)) {
        const run = settings({ ...over, handOff, params });
        let state = createInitialState(module, run);
        for (let t = 1; t <= 500; t++) {
          state = runRound(state, module, plantDraws(run, t), run, [], noEmit);
          module.invariant(state);
          // Counted from the board itself, not from the engine's own totals.
          const onFloor = Object.keys(state.jobs).length;
          const inZones = Object.values(state.zones).reduce((sum, ids) => sum + ids.length, 0);
          expect(inZones).toBe(onFloor);
          expect(state.nextJobId - 1).toBe(onFloor + state.shipped);
          for (const count of Object.values(state.boxes)) expect(count).toBeGreaterThanOrEqual(0);
          const cardTotal = [params.cards, params.production, params.move].flat().reduce<number>((sum, n) => sum + (typeof n === "number" ? n : 0), 0);
          if (cardTotal > 0) {
            const onJobs = Object.values(state.jobs).filter((job) => job.card !== null).length;
            expect(onJobs + Object.values(state.boxes).reduce((sum, n) => sum + n, 0)).toBe(cardTotal);
          }
          if (state.backlog) {
            // Arrivals come straight from the plant function, so orders are conserved too.
            if (run.orders.pattern === "random") {
              let arrivals = 0;
              for (let r = 1; r <= t; r++) if (plantValue(1, run.seed, 0, 0, STREAM.orders, 0, r - 1) < run.orders.ratePpm) arrivals++;
              expect(state.backlog.length + onFloor + state.shipped).toBe(arrivals);
            }
            for (const arrival of state.backlog) expect(arrival).toBeLessThanOrEqual(t);
          }
        }
      }
    }
  });

  it("hooks are pure: they accept a frozen state and return the same result twice", () => {
    for (const handOff of HAND_OFFS) {
      for (const { params, over } of variants(module)) {
        const run = settings({ ...over, handOff, params });
        let state = createInitialState(module, run);
        for (let t = 1; t <= 120; t++) {
          const frozen = deepFreeze(structuredClone(state));
          for (const k of stationOrder(run.lineLength)) {
            for (const done of [true, false]) {
              expect(module.finish(frozen, k, { done }, noEmit)).toEqual(module.finish(frozen, k, { done }, noEmit));
            }
            expect(module.start(frozen, k, noEmit)).toEqual(module.start(frozen, k, noEmit));
            expect(module.transfer(frozen, k, noEmit)).toEqual(module.transfer(frozen, k, noEmit));
          }
          for (const waiting of params.onArrival === 1 ? [0, 1, 5] : [null, 0, 1, 5]) {
            for (const value of [null, 0, 999999]) {
              expect(module.release(frozen, waiting, { value }, noEmit)).toEqual(module.release(frozen, waiting, { value }, noEmit));
            }
          }
          state = runRound(frozen, module, plantDraws(run, t), run, [], noEmit);
        }
      }
    }
  });

  it("a hook never finishes a job when not done, and does not throw on an empty or wrong board", () => {
    const { params } = variants(module)[0]!;
    const empty = module.initialState(params, 3, "batch");
    const k = 2;
    expect(module.finish(empty, k, { done: true }, noEmit)).toEqual(empty);
    expect(module.start(empty, k, noEmit)).toEqual(empty);
    // Wrong boards: a bare job on the way out, a job in a machine with others waiting.
    let wrong = addJob(empty, "outbound.3", null);
    wrong = addJob(wrong, "machine.1", null);
    wrong = addJob(wrong, "inbound.1", null);
    for (const station of [1, 2, 3]) {
      expect(() => module.finish(wrong, station, { done: true }, noEmit)).not.toThrow();
      expect(() => module.finish(wrong, station, { done: false }, noEmit)).not.toThrow();
      expect(() => module.start(wrong, station, noEmit)).not.toThrow();
      expect(() => module.transfer(wrong, station, noEmit)).not.toThrow();
    }
    expect(module.start(wrong, 1, noEmit)).toEqual(wrong);
    // Only the last station ships, whatever waits in outbound.
    expect(module.transfer(wrong, 1, noEmit)).toEqual(wrong);
    expect(module.transfer(wrong, 2, noEmit)).toEqual(wrong);
    expect(module.transfer(wrong, 3, noEmit).shippedNow).toHaveLength(1);
    expect(module.finish(wrong, 1, { done: false }, noEmit)).toEqual(wrong);
  });

  it("a machine holds at most one job after any run", () => {
    const { params, over } = variants(module)[0]!;
    const run = settings({ ...over, params });
    let state = createInitialState(module, run);
    for (let t = 1; t <= 200; t++) {
      state = runRound(state, module, plantDraws(run, t), run, [], noEmit);
      for (const k of [1, 2, 3]) expect(state.zones[`machine.${k}`]!.length).toBeLessThanOrEqual(1);
    }
  });

  it("queues are first in, first out: jobs ship in id order", () => {
    const { params, over } = variants(module)[0]!;
    const shipped: number[] = [];
    runGame(module, settings({ ...over, params }), {
      horizon: 300,
      warmUp: 0,
      sink: { shipped: (job) => shipped.push(job.id), endRound: () => {} },
    });
    expect(shipped.length).toBeGreaterThan(10);
    expect(shipped).toEqual([...shipped].sort((a, b) => a - b));
  });

  it("is deterministic: the same settings give the same hash", () => {
    for (const handOff of HAND_OFFS) {
      const { params, over } = variants(module)[1]!;
      const run = settings({ ...over, handOff, params });
      const a = runGame(module, run, { horizon: 200, warmUp: 0 });
      const b = runGame(module, run, { horizon: 200, warmUp: 0 });
      expect(hashState(a.state)).toBe(hashState(b.state));
      expect(a.metrics).toEqual(b.metrics);
    }
  });

  it("a whole game run in place inside runGame matches pure rounds, board for board and hash for hash", () => {
    const breakdown = { breakdownStartPpm: 40000, breakdownLengthRounds: 3 };
    const rough = [station(800000, 1, breakdown), station(700000, 2, breakdown), station(900000, 1, breakdown)];
    for (const handOff of HAND_OFFS) {
      for (const { params, over } of variants(module)) {
        for (const stations of [over.stations!, rough]) {
          const run = settings({ ...over, stations, handOff, params, breakdownWindows: [{ station: 2, fromRound: 30, rounds: 12 }] });
          let pure = createInitialState(module, run);
          const hashes: number[] = [];
          for (let t = 1; t <= 300; t++) {
            pure = runRound(pure, module, plantDraws(run, t), run, [], noEmit);
            hashes.push(hashState(pure));
          }
          const seen: number[] = [];
          const game = runGame(module, run, {
            horizon: 300,
            warmUp: 0,
            sink: { shipped: () => {}, endRound: (state) => seen.push(hashState({ ...state, round: state.round + 1 })) },
          });
          expect(seen).toEqual(hashes);
          expect(game.state).toEqual(pure);
          expect(game.state.transient).toBeUndefined();
        }
      }
    }
  });

  it("shipping changes zones safely inside runGame, with several jobs waiting in outbound", () => {
    const { params } = variants(module)[0]!;
    let state: State = { ...module.initialState(params, 3, "batch"), transient: true };
    state = addJob(addJob(addJob(state, "outbound.3", null), "outbound.3", null), "outbound.3", null);
    const after = module.transfer(state, 3, noEmit);
    expect(after.shippedNow.map((job) => job.id)).toEqual([1, 2, 3]);
    expect(after.zones["outbound.3"]).toEqual([]);
  });

  it("a lost job throws invariant_broken", () => {
    const { params, over } = variants(module)[0]!;
    const run = settings({ ...over, params });
    let state = createInitialState(module, run);
    for (let t = 1; t <= 20; t++) state = runRound(state, module, plantDraws(run, t), run, [], noEmit);
    const id = Number(Object.keys(state.jobs)[0]);
    const zone = Object.keys(state.zones).find((key) => state.zones[key]!.includes(id))!;
    const gone = { ...state, zones: { ...state.zones, [zone]: state.zones[zone]!.filter((other) => other !== id) } };
    expect(() => module.invariant(gone)).toThrow(errorCode("invariant_broken"));
    const jobs = { ...state.jobs };
    delete jobs[id];
    expect(() => module.invariant({ ...state, jobs })).toThrow(errorCode("invariant_broken"));
    expect(() => module.invariant({ ...gone, jobs })).toThrow(errorCode("invariant_broken"));
    expect(() => module.invariant({ ...state, shipped: state.shipped + 1 })).toThrow(errorCode("invariant_broken"));
    expect(() => module.invariant({ ...state, shipped: -1 })).toThrow(errorCode("invariant_broken"));
  });

  it("a job in two zones, or two jobs in a machine, or an unsorted zone throws invariant_broken", () => {
    const { params } = variants(module)[0]!;
    let state = module.initialState(params, 3, "batch");
    state = addJob(addJob(state, "inbound.1", null), "inbound.1", null);
    expect(() => module.invariant({ ...state, zones: { ...state.zones, "inbound.1": [2, 1] } })).toThrow(errorCode("invariant_broken"));
    expect(() => module.invariant({ ...state, zones: { ...state.zones, "inbound.2": [1] } })).toThrow(errorCode("invariant_broken"));
    expect(() => module.invariant({ ...state, zones: { ...state.zones, "inbound.1": [], "machine.1": [1, 2] } })).toThrow(errorCode("invariant_broken"));
    expect(() => module.invariant({ ...state, zones: { ...state.zones, "inbound.1": [1, 2, 9] } })).toThrow(errorCode("invariant_broken"));
  });

  it("the invariant does not call a wrong but conserved board broken", () => {
    const { params } = variants(module)[0]!;
    let state = module.initialState(params, 3, "batch");
    state = addJob(state, "outbound.3", null);
    state = addJob(state, "machine.2", null);
    state = moveJob(state, 2, "machine.2", "inbound.3");
    expect(() => module.invariant(state)).not.toThrow();
  });

  it("params follow the ParamSpec shape, with one decision value", () => {
    expect(module.params.filter((spec) => spec.decision)).toHaveLength(1);
    for (const spec of module.params) {
      expect(spec.min).toBeLessThanOrEqual(spec.max);
      expect(spec.id.length).toBeGreaterThan(0);
    }
  });

  it("zones on the three station board match the zones in the state", () => {
    const { params } = variants(module)[0]!;
    const state = module.initialState(params, 3, "batch");
    const ids = [...Object.keys(state.zones), ...Object.keys(state.boxes)].sort();
    expect(module.zones.map((zone) => zone.id).sort()).toEqual(ids);
    for (const zone of module.zones) if (zone.kind === "machine") expect(zone.limit).toBe(1);
  });

  it("batch start is an empty line at any line length", () => {
    const { params } = variants(module)[0]!;
    // A byLoop param has one value per loop, so it grows with the line. The variants are for 3 stations.
    const at = (lineLength: number): Params => {
      const out: Record<string, number | number[]> = { ...params };
      for (const spec of module.params) {
        const value = params[spec.id];
        if (spec.shape === "byLoop" && Array.isArray(value)) out[spec.id] = Array.from({ length: lineLength + value.length - 3 }, (_, i) => value[i % value.length]!);
      }
      return out;
    };
    for (const lineLength of [1, 2, 3, 5, 10]) {
      const state = module.initialState(at(lineLength), lineLength, "batch");
      expect(state.round).toBe(1);
      expect(Object.keys(state.jobs)).toEqual([]);
      expect(state.progress).toHaveLength(lineLength + 1);
      for (const ids of Object.values(state.zones)) expect(ids).toEqual([]);
    }
  });

  it("keeps its hashed state whole numbers, so nothing floating reaches the hash", () => {
    const { params, over } = variants(module)[0]!;
    const { state } = runGame(module, settings({ ...over, params }), { horizon: 50, warmUp: 0 });
    for (const value of canonicalList(state)) expect(Number.isInteger(value)).toBe(true);
  });
});

describe("orders are conserved", () => {
  const run = settings({ params: { cards: 2 }, orders: { pattern: "steady", ratePpm: 1000000 } });
  const later = () => {
    let state = createInitialState(conwip, run);
    for (let t = 1; t <= 5; t++) state = runRound(state, conwip, plantDraws(run, t), run, [], noEmit);
    return state;
  };
  it("an order lost from the backlog throws invariant_broken", () => {
    const state = later();
    expect(state.backlog!.length).toBeGreaterThan(0);
    expect(() => conwip.invariant(state)).not.toThrow();
    expect(() => conwip.invariant({ ...state, backlog: state.backlog!.slice(1) })).toThrow(errorCode("invariant_broken"));
  });
  it("an order from nowhere throws invariant_broken", () => {
    const state = later();
    expect(() => conwip.invariant({ ...state, backlog: [...state.backlog!, 1] })).toThrow(errorCode("invariant_broken"));
  });
  it("counts slide setup jobs as orders already in", () => {
    const slide = settings({ mode: "slide", params: { cards: 7 }, orders: { pattern: "steady", ratePpm: 500000 } });
    let state = createInitialState(conwip, slide);
    for (let t = 1; t <= 20; t++) {
      state = runRound(state, conwip, plantDraws(slide, t), slide, [], noEmit);
      conwip.invariant(state);
    }
    expect(state.ordersIn).toBe(7 + 10);
  });
});

describe("CONWIP slide start, slide 33", () => {
  it("places 7 jobs with cards, ids in line order, no free cards", () => {
    const state = conwip.initialState({ cards: 7 }, 3, "slide");
    expect(state.zones).toEqual({
      "inbound.1": [5, 6, 7],
      "machine.1": [4],
      "inbound.2": [],
      "machine.2": [3],
      "inbound.3": [2],
      "machine.3": [1],
      "outbound.3": [],
    });
    expect(state.boxes).toEqual({ "box.C.0": 0 });
    for (const job of Object.values(state.jobs)) {
      expect(job).toMatchObject({ card: { type: "C", owner: 0 }, arrival: 0, released: 0 });
    }
    expect(state.nextJobId).toBe(8);
  });
  it("refuses a slide start at another line length, and bad card counts", () => {
    expect(() => conwip.initialState({ cards: 7 }, 5, "slide")).toThrow(errorCode("invalid_settings"));
    expect(() => conwip.initialState({ cards: 0 }, 3, "batch")).toThrow(errorCode("invalid_settings"));
    expect(() => conwip.initialState({ cards: [1] }, 3, "batch")).toThrow(errorCode("invalid_settings"));
    expect(() => conwip.initialState({ cards: 1.5 }, 3, "batch")).toThrow(errorCode("invalid_settings"));
  });
  it("a lost card throws invariant_broken, and so does one too many", () => {
    const state = conwip.initialState({ cards: 7 }, 3, "slide");
    const bare = { ...state.jobs, 1: { ...state.jobs[1]!, card: null } };
    expect(() => conwip.invariant({ ...state, jobs: bare })).toThrow(errorCode("invariant_broken"));
    expect(() => conwip.invariant({ ...state, boxes: { "box.C.0": 1 } })).toThrow(errorCode("invariant_broken"));
    expect(() => conwip.invariant({ ...state, boxes: { "box.C.0": -1 } })).toThrow(errorCode("invariant_broken"));
    // The card total balances here, 7 on jobs and -1 in the box against 6, so only the sign can catch it.
    expect(() => conwip.invariant({ ...state, params: { cards: 6 }, boxes: { "box.C.0": -1 } })).toThrow(errorCode("invariant_broken"));
    // More strays than cards in the box.
    expect(() => conwip.invariant({ ...state, strayCards: { "box.C.0": [{ type: "K", owner: 1 }] } })).toThrow(errorCode("invariant_broken"));
    expect(() => conwip.invariant({ ...state, params: { cards: [7] } })).toThrow(errorCode("invariant_broken"));
  });
});

type HandRow = { round: number; shipped: number; stations: Record<string, { inbound: number; machine: number }>; free: number };
type HandFile = { checkedBySagar: boolean; traces: { name: string; cards: number; handOff: HandOff; checkedBySagar: boolean; rows: HandRow[] }[] };
type LongFile = { checkedBySagar: boolean; traces: { name: string; cards: number; handOff: HandOff; checkedBySagar: boolean; rows: number[][] }[] };

const hand = fixture<HandFile>("traces/conwip.json");
const long = fixture<LongFile>("traces/conwip_long.json");

function rowOf(state: State): number[] {
  return [
    state.shipped,
    state.zones["inbound.1"]!.length,
    state.zones["machine.1"]!.length,
    state.zones["inbound.2"]!.length,
    state.zones["machine.2"]!.length,
    state.zones["inbound.3"]!.length,
    state.zones["machine.3"]!.length,
    state.boxes["box.C.0"]!,
  ];
}

describe("CONWIP against traces from the Python references", () => {
  it("every trace says Sagar has not checked it", () => {
    expect(hand.checkedBySagar).toBe(false);
    expect(long.checkedBySagar).toBe(false);
    for (const trace of [...hand.traces, ...long.traces]) expect(trace.checkedBySagar).toBe(false);
  });

  it.each(hand.traces.map((trace) => [trace.name, trace] as const))("slide_rules.py, 8 rounds: %s", (_name, trace) => {
    const run = settings({ mode: "slide", handOff: trace.handOff, params: { cards: trace.cards } });
    let state = createInitialState(conwip, run);
    for (const row of trace.rows) {
      state = runRound(state, conwip, plantDraws(run, row.round), run, [], noEmit);
      const s = row.stations;
      expect(rowOf(state), `round ${row.round}`).toEqual([
        row.shipped,
        s["1"]!.inbound,
        s["1"]!.machine,
        s["2"]!.inbound,
        s["2"]!.machine,
        s["3"]!.inbound,
        s["3"]!.machine,
        row.free,
      ]);
    }
  });

  it.each(long.traces.map((trace) => [trace.name, trace] as const))("round_contract.py, 300 rounds: %s", (_name, trace) => {
    const run = settings({ mode: "slide", handOff: trace.handOff, params: { cards: trace.cards } });
    let state = createInitialState(conwip, run);
    trace.rows.forEach((row, i) => {
      state = runRound(state, conwip, plantDraws(run, i + 1), run, [], noEmit);
      expect(rowOf(state), `round ${i + 1}`).toEqual(row);
    });
  });

  it("matches the Results table in docs/module_contract.md for 7 cards", () => {
    const shippedAfter = (handOff: HandOff) => {
      const run = settings({ mode: "slide", handOff, params: { cards: 7 } });
      let state = createInitialState(conwip, run);
      const out: number[] = [];
      for (let t = 1; t <= 8; t++) {
        state = runRound(state, conwip, plantDraws(run, t), run, [], noEmit);
        out.push(state.shipped);
      }
      return out;
    };
    expect(shippedAfter("literal")).toEqual([1, 2, 3, 3, 4, 5, 6, 7]);
    expect(shippedAfter("none")).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it("batch start runs one round behind the probes' pile start under literal, contradiction 4", () => {
    for (const cards of [1, 2, 3, 4, 5, 6]) {
      const pile = settings({ mode: "slide", params: { cards } });
      const batch = settings({ mode: "batch", params: { cards } });
      let a = createInitialState(conwip, pile);
      let b = createInitialState(conwip, batch);
      b = runRound(b, conwip, plantDraws(batch, 1), batch, [], noEmit);
      for (let t = 1; t <= 60; t++) {
        a = runRound(a, conwip, plantDraws(pile, t), pile, [], noEmit);
        b = runRound(b, conwip, plantDraws(batch, t + 1), batch, [], noEmit);
        expect(rowOf(a), `${cards} cards, round ${t}`).toEqual(rowOf(b));
      }
    }
  });
});

describe("push release", () => {
  const empty = (rate: number, onArrival = 0, round = 1): State => ({
    ...push.initialState({ releaseRatePpm: rate, onArrival }, 3, "batch"),
    round,
  });
  const released = (state: State, waiting: number | null, value: number | null) =>
    push.release(state, waiting, { value }, noEmit).nextJobId - state.nextJobId;

  it("even pacing, worked by hand at 0.4: 0, 0, 1, 0, 1 in rounds 1 to 5", () => {
    const got = [1, 2, 3, 4, 5].map((round) => released(empty(400000, 0, round), null, null));
    expect(got).toEqual([0, 0, 1, 0, 1]);
  });
  it("even pacing at 2.5 jobs a round, by hand: 2, 3, 2, 3", () => {
    const got = [1, 2, 3, 4].map((round) => released(empty(2500000, 0, round), null, null));
    expect(got).toEqual([2, 3, 2, 3]);
  });
  it("even pacing allows exactly floor(t x rate) jobs over t rounds", () => {
    let total = 0;
    for (let round = 1; round <= 1000; round++) total += released(empty(333333, 0, round), null, null);
    expect(total).toBe(floorPpm(1000 * 333333));
  });
  it("random pacing allows floor(rate) jobs, plus 1 when the value is below the remainder", () => {
    expect(released(empty(1300000), null, 299999)).toBe(2);
    expect(released(empty(1300000), null, 300000)).toBe(1);
    expect(released(empty(300000), null, 0)).toBe(1);
    expect(released(empty(1000000), null, 999999)).toBe(1);
    expect(released(empty(0), null, 0)).toBe(0);
  });
  it("releases at most ordersWaiting, and a chance with no order waiting is lost, not banked", () => {
    expect(released(empty(1000000), 0, null)).toBe(0);
    expect(released(empty(1000000), 0, null)).toBe(0);
    expect(released(empty(2000000), 1, null)).toBe(1);
    // Rate 1.0 for 10 rounds, orders only in the last round: one job, not ten.
    const run = settings({
      params: { releaseRatePpm: 1000000, onArrival: 0 },
      orders: { pattern: "steady", ratePpm: 100000 },
    });
    const { state } = runGame(push, run, { horizon: 10, warmUp: 0 });
    expect(state.nextJobId - 1).toBe(1);
  });
  it("release on arrival takes every waiting order and ignores the rate, and nothing with no stream", () => {
    expect(released(empty(0, 1), 7, null)).toBe(7);
    expect(released(empty(5000000, 1), 2, null)).toBe(2);
    expect(released(empty(5000000, 1), 0, null)).toBe(0);
  });
  it("release on arrival with no order stream throws, in the hook and in a run", () => {
    expect(() => released(empty(5000000, 1), null, null)).toThrow(errorCode("invalid_settings"));
    expect(() => runGame(push, settings({ params: { releaseRatePpm: 0, onArrival: 1 } }), { horizon: 2, warmUp: 0 })).toThrow(errorCode("invalid_settings"));
  });
  it("jobs carry no cards and the module has no release box", () => {
    expect(push.releaseBox).toBeNull();
    const state = push.release(empty(1000000), null, { value: null }, noEmit);
    expect(state.jobs[1]!.card).toBeNull();
    expect(() => push.invariant(drainShipped(state))).not.toThrow();
  });
  it("plays by hand from MRP's slide start with no cards, and its batch start is unchanged", () => {
    // Hand play was added on 2026-11-04 for the mode picker. Batch results are untouched.
    const slide = push.initialState({ releaseRatePpm: 1000000, onArrival: 0 }, 3, "slide");
    expect(slide.zones["inbound.1"]).toEqual([5, 6, 7]);
    expect(Object.values(slide.jobs).every((job) => job.card === null)).toBe(true);
    expect(() => push.initialState({ releaseRatePpm: 1 }, 4, "slide")).toThrow(errorCode("invalid_settings"));
    expect(push.supports).toEqual({ batch: true, handPlay: true, guided: false });
    expect(() => push.invariant({ ...empty(0), boxes: { "box.C.0": 1 } })).toThrow(errorCode("invariant_broken"));
  });
  it("a missing or bad rate throws, at the start and in the hook", () => {
    const bad: Params[] = [{ onArrival: 0 }, {}, { releaseRatePpm: 0.5 }, { releaseRatePpm: -1 }, { releaseRatePpm: [1] }];
    for (const params of bad) {
      expect(() => push.initialState(params, 3, "batch")).toThrow(errorCode("invalid_settings"));
    }
    const state = push.initialState({ releaseRatePpm: 1 }, 3, "batch");
    expect(() => push.release({ ...state, params: {} }, null, { value: null }, noEmit)).toThrow(errorCode("invalid_settings"));
  });
  it("release on arrival needs no rate, and onArrival must be 0 or 1", () => {
    expect(() => push.initialState({ onArrival: 1 }, 3, "batch")).not.toThrow();
    expect(() => push.initialState({ onArrival: 2, releaseRatePpm: 1 }, 3, "batch")).toThrow(errorCode("invalid_settings"));
  });
});
