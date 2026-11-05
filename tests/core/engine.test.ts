import { describe, expect, it } from "vitest";
import {
  beginRound,
  createInitialState,
  finishStation,
  isDown,
  noEmit,
  ORDERS_PER_RUN,
  runGame,
  runRound,
  stampNewJobs,
  stationOrder,
  summarize,
} from "../../src/core/engine";
import { createMetrics, stationCapacity } from "../../src/core/metrics";
import { hiddenCapacityPpm, plantDraws, plantValue, runSettings, STREAM } from "../../src/core/plant";
import type { Module, RuleEvent, RunSettings, Scenario, State } from "../../src/core/types";
import { conwip, push } from "../../src/methods";
import { addJob } from "../../src/methods/shared";
import { errorCode, settings, station } from "../helpers/settings";

const noDraws = (round: number) => plantDraws({ plantVersion: 1, seed: 1, attempt: 0, replication: 0 }, round);

/** Advances n rounds and returns each round's state, before the round number moves on. */
function roundsOf(module: Module, run: RunSettings, n: number): State[] {
  let state = createInitialState(module, run);
  const out: State[] = [];
  for (let t = 1; t <= n; t++) {
    state = runRound(state, module, plantDraws(run, t), run, [], noEmit);
    out.push(state);
  }
  return out;
}

describe("settings", () => {
  const base = { params: { cards: 1 } };
  it.each([
    ["line length", { lineLength: 0, stations: [] }],
    ["row count", { stations: [station()] }],
    ["success chance", { stations: [station(1000001), station(), station()] }],
    ["fractional success", { stations: [station(0.5), station(), station()] }],
    ["k", { stations: [station(1000000, 0), station(), station()] }],
    ["breakdown chance", { stations: [station(1, 1, { breakdownStartPpm: -1 }), station(), station()] }],
    ["breakdown length", { stations: [station(1, 1, { breakdownLengthRounds: 1.5 }), station(), station()] }],
    ["random order rate", { orders: { pattern: "random", ratePpm: 1000001 } }],
    ["order rate", { orders: { pattern: "steady", ratePpm: 0.5 } }],
  ] as [string, Partial<RunSettings>][])("%s is refused", (_name, over) => {
    expect(() => createInitialState(conwip, settings({ ...base, ...over }))).toThrow(errorCode("invalid_settings"));
  });
  it("starts backlog empty with an order stream and null without one", () => {
    expect(createInitialState(conwip, settings(base)).backlog).toBeNull();
    expect(createInitialState(conwip, settings({ ...base, orders: { pattern: "steady", ratePpm: 1 } })).backlog).toEqual([]);
  });
  it("explicit station order runs from L down to 1", () => {
    expect(stationOrder(3)).toEqual([3, 2, 1]);
    expect(stationOrder(1)).toEqual([1]);
  });
});

describe("the round order, read from emitted events", () => {
  function phases(handOff: "literal" | "none"): string[] {
    const events: RuleEvent[] = [];
    const run = settings({ mode: "slide", handOff, params: { cards: 7 } });
    runRound(createInitialState(conwip, run), conwip, plantDraws(run, 1), run, [], (event) => events.push(event));
    return events.map((event) => `${event.phase}${event.station}`);
  }
  it("literal: station 3 finish, start, transfer, then station 2, station 1, then release", () => {
    expect(phases("literal")).toEqual(["finish3", "start3", "transfer3", "finish2", "finish1", "start1", "release1"]);
  });
  it("none: all finish, transfer, release, all start", () => {
    expect(phases("none")).toEqual(["finish3", "finish2", "finish1", "transfer3", "release1", "start3", "start2", "start1"]);
  });
});

describe("k successes per job, plant spec", () => {
  const one = (successPpm: number, k: number) =>
    settings({ lineLength: 1, stations: [station(successPpm, k)], handOff: "none", params: { cards: 1 } });

  it("an empty machine wastes its value, and the counter stays put", () => {
    const run = one(1000000, 2);
    const state = createInitialState(conwip, run);
    const after = finishStation(state, conwip, plantDraws(run, 1), run, 1, noEmit);
    expect(after.progress[1]).toBe(0);
  });

  it("at capacity 1 and k = 3, a job takes exactly 3 rounds in the machine", () => {
    const states = roundsOf(conwip, one(1000000, 3), 7);
    // Round 1: released and started. Tries in rounds 2, 3, 4. Ships in round 4.
    expect(states.map((state) => state.shipped)).toEqual([0, 0, 0, 1, 1, 1, 2]);
    expect(states.map((state) => state.progress[1])).toEqual([0, 1, 2, 0, 1, 2, 0]);
  });

  it("a job started this round first tries next round, worked by hand for both hand off values", () => {
    const shipped = (handOff: "literal" | "none") =>
      roundsOf(conwip, { ...one(1000000, 1), handOff }, 6).map((state) => state.shipped);
    // None. Round 1: released and started, no try yet. Each later round: ship, release, start.
    expect(shipped("none")).toEqual([0, 1, 2, 3, 4, 5]);
    // Literal. Round 1: released after the turn. Round 2: started. Round 3: finished and shipped,
    // and the next job released after the turn. So one job every 2 rounds.
    expect(shipped("literal")).toEqual([0, 0, 1, 1, 2, 2]);
  });

  it("0 never succeeds and 1,000,000 always does", () => {
    expect(roundsOf(conwip, one(0, 1), 100).at(-1)!.shipped).toBe(0);
    expect(roundsOf(conwip, one(1000000, 1), 100).at(-1)!.shipped).toBe(99);
  });

  it("a value equal to the chance does not succeed, since success is value < successPpm", () => {
    const value = plantValue(1, 1, 0, 0, STREAM.service, 1, 1);
    const shippedAt = (successPpm: number) => {
      const run = one(successPpm, 1);
      let state = createInitialState(conwip, run);
      state = runRound(state, conwip, plantDraws(run, 1), run, [], noEmit);
      return runRound(state, conwip, plantDraws(run, 2), run, [], noEmit).shipped;
    };
    expect(shippedAt(value)).toBe(0);
    expect(shippedAt(value + 1)).toBe(1);
  });

  it("a station's finish uses that station's value at key round t - 1, read by hand", () => {
    const run = one(500000, 1);
    let state = createInitialState(conwip, run);
    state = runRound(state, conwip, plantDraws(run, 1), run, [], noEmit);
    const value = plantValue(1, 1, 0, 0, STREAM.service, 1, 1);
    state = runRound(state, conwip, plantDraws(run, 2), run, [], noEmit);
    expect(state.shipped).toBe(value < 500000 ? 1 : 0);
  });

  it("refuses plant values meant for another round", () => {
    const run = one(1000000, 1);
    expect(() => beginRound(createInitialState(conwip, run), noDraws(2), run)).toThrow(errorCode("invariant_broken"));
  });

  it("a plant at lower capacity gets a subset of the successes of the same plant at higher capacity", () => {
    const events = (successPpm: number) => {
      const out: number[] = [];
      const run = settings({ lineLength: 1, stations: [station(successPpm)], handOff: "none", params: { cards: 50 } });
      runGame(conwip, run, { horizon: 2000, warmUp: 0, sink: { shipped: (_job, round) => out.push(round), endRound: () => {} } });
      return out;
    };
    const low = events(720000);
    const high = new Set(events(800000));
    expect(low.length).toBeGreaterThan(1000);
    expect(low.length).toBeLessThan(high.size);
    for (const round of low) expect(high.has(round)).toBe(true);
  });
});

describe("breakdowns", () => {
  const conwipOn = (over: Partial<RunSettings>) => settings({ lineLength: 1, stations: [station()], handOff: "none", params: { cards: 1 }, ...over });

  it("an admin window stops progress in exactly its game rounds, and the job stays stuck", () => {
    const run = conwipOn({ breakdownWindows: [{ station: 1, fromRound: 2, rounds: 3 }] });
    const states = roundsOf(conwip, run, 7);
    // Job released in round 1. Down in 2, 3, 4. Ships in 5. Next job released in 5, ships in 6.
    expect(states.map((state) => state.shipped)).toEqual([0, 0, 0, 0, 1, 2, 3]);
    const state = createInitialState(conwip, run);
    expect([1, 2, 4, 5].map((round) => isDown({ ...state, round }, run, 1))).toEqual([false, true, true, false]);
  });

  it("an empty down machine still loads its next job, which sits there", () => {
    const run = settings({
      lineLength: 1,
      stations: [station()],
      handOff: "literal",
      params: { cards: 2 },
      breakdownWindows: [{ station: 1, fromRound: 2, rounds: 2 }],
    });
    const states = roundsOf(conwip, run, 4);
    // Round 1 releases two jobs after the turn. Round 2 is down, and the empty machine loads job 1.
    expect(states[0]!.zones["machine.1"]).toEqual([]);
    expect(states[1]!.zones["machine.1"]).toEqual([1]);
    expect(states[2]!.zones["machine.1"]).toEqual([1]);
    expect(states[2]!.shipped).toBe(0);
    expect(states[3]!.shipped).toBe(1);
  });

  it("slide 35's breakdown: output stops and all other jobs pile up in front of Station 2", () => {
    const run = settings({ handOff: "literal", mode: "slide", params: { cards: 7 }, breakdownWindows: [{ station: 2, fromRound: 1, rounds: 10 }] });
    const states = roundsOf(conwip, run, 10);
    // Station 2 holds job 3 stuck. Station 3 ships job 1 and job 2, then runs dry. By hand: 7 cards,
    // 2 shipped and replaced, so 1 job is stuck and the other 6 wait in inbound.2.
    expect(states.map((state) => state.shipped)).toEqual([1, 2, 2, 2, 2, 2, 2, 2, 2, 2]);
    expect(states[9]!.zones["machine.2"]).toEqual([3]);
    expect(states[9]!.zones["inbound.2"]!.length).toBe(6);
    expect(states[9]!.zones["inbound.1"]).toEqual([]);
    expect(states[9]!.zones["machine.1"]).toEqual([]);
  });

  it("a random outage lasts lengthRounds, and draws only when the station is up", () => {
    const row = station(1000000, 1, { breakdownStartPpm: 100000, breakdownLengthRounds: 4 });
    const run = conwipOn({ stations: [row] });
    let state = createInitialState(conwip, run);
    let lengths = 0;
    let run_ = 0;
    const seen: number[] = [];
    for (let t = 1; t <= 3000; t++) {
      state = beginRound(state, plantDraws(run, t), run);
      const left = state.downLeft[1]!;
      if (left > 0) {
        run_++;
        expect(left).toBeLessThanOrEqual(4);
      } else if (run_ > 0) {
        seen.push(run_);
        run_ = 0;
        lengths++;
      }
      state = { ...state, round: t + 1 };
    }
    expect(lengths).toBeGreaterThan(50);
    // An outage is 4 rounds, or a whole number of 4s when a new one starts at once.
    for (const length of seen) expect(length % 4).toBe(0);
  });

  it("a press is held and takes effect at the next round's start, as the larger of the two", () => {
    const run = conwipOn({});
    let state = createInitialState(conwip, run);
    state = runRound(state, conwip, plantDraws(run, 1), run, [{ kind: "breakdown", station: 1, rounds: 2 }], noEmit);
    expect(state.pendingDown[1]).toBe(2);
    expect(state.downLeft[1]).toBe(0);
    state = runRound(state, conwip, plantDraws(run, 2), run, [], noEmit);
    expect(state.pendingDown[1]).toBe(0);
    expect(state.downLeft[1]).toBe(2);
    expect(state.shipped).toBe(0);
    state = runRound(state, conwip, plantDraws(run, 3), run, [], noEmit);
    expect(state.downLeft[1]).toBe(1);
    expect(state.shipped).toBe(0);
    state = runRound(state, conwip, plantDraws(run, 4), run, [], noEmit);
    expect(state.downLeft[1]).toBe(0);
    expect(state.shipped).toBe(1);
  });

  it("a press sets the larger of what is left and the press's rounds", () => {
    const run = conwipOn({});
    const start = createInitialState(conwip, run);
    const held = { ...start, round: 2, downLeft: [0, 4], pendingDown: [0, 1] };
    expect(beginRound(held, plantDraws(run, 2), run).downLeft[1]).toBe(3);
    const longer = { ...start, round: 2, downLeft: [0, 2], pendingDown: [0, 5] };
    expect(beginRound(longer, plantDraws(run, 2), run).downLeft[1]).toBe(5);
  });

  it("the breakdown value is keyed on the game round minus 1, computed from the plant function", () => {
    const row = station(1000000, 1, { breakdownStartPpm: 400000, breakdownLengthRounds: 2 });
    const run = settings({ seed: 9, attempt: 3, replication: 4, params: { cards: 1 }, stations: [station(), row, station()] });
    const start = createInitialState(conwip, run);
    let down = 0;
    for (let round = 1; round <= 300; round++) {
      const begun = beginRound({ ...start, round }, plantDraws(run, round), run);
      const value = plantValue(1, 9, 3, 4, STREAM.breakdown, 2, round - 1);
      expect(begun.downLeft[2], `round ${round}`).toBe(value < 400000 ? 2 : 0);
      expect(begun.downLeft[1]).toBe(0);
      if (value < 400000) down++;
    }
    expect(down).toBeGreaterThan(50);
    expect(down).toBeLessThan(250);
  });

  it("progress survives an outage at k above 1, worked by hand", () => {
    const run = settings({
      lineLength: 1,
      stations: [station(1000000, 2)],
      handOff: "none",
      params: { cards: 1 },
      breakdownWindows: [{ station: 1, fromRound: 3, rounds: 2 }],
    });
    const states = roundsOf(conwip, run, 5);
    // Round 1 starts. Round 2 is the first success. Rounds 3 and 4 are down. Round 5 is the second.
    expect(states.map((state) => state.progress[1])).toEqual([0, 1, 1, 1, 0]);
    expect(states.map((state) => state.shipped)).toEqual([0, 0, 0, 0, 1]);
  });

  it("an empty machine still loads while downLeft is above 0, from a press", () => {
    const run = settings({ lineLength: 1, stations: [station()], handOff: "literal", params: { cards: 2 } });
    let state = createInitialState(conwip, run);
    state = runRound(state, conwip, plantDraws(run, 1), run, [{ kind: "breakdown", station: 1, rounds: 2 }], noEmit);
    expect(state.zones["machine.1"]).toEqual([]);
    state = runRound(state, conwip, plantDraws(run, 2), run, [], noEmit);
    expect(state.downLeft[1]).toBe(2);
    expect(state.zones["machine.1"]).toEqual([1]);
    state = runRound(state, conwip, plantDraws(run, 3), run, [], noEmit);
    expect(state.shipped).toBe(0);
    state = runRound(state, conwip, plantDraws(run, 4), run, [], noEmit);
    expect(state.shipped).toBe(1);
  });

  it("an empty machine still loads while downLeft is above 0, from a random outage", () => {
    const row = station(1000000, 1, { breakdownStartPpm: 1000000, breakdownLengthRounds: 3 });
    const run = settings({ lineLength: 1, stations: [row], handOff: "literal", params: { cards: 2 } });
    const states = roundsOf(conwip, run, 10);
    expect(states[1]!.downLeft[1]).toBe(2);
    expect(states[1]!.zones["machine.1"]).toEqual([1]);
    // q = 1, so it goes down again every time an outage ends, and capacity is 0.
    expect(states[9]!.shipped).toBe(0);
    expect(stationCapacity(row)).toBe(0);
  });

  it("a press is not overridden by a new outage draw", () => {
    const row = station(1000000, 1, { breakdownStartPpm: 1000000, breakdownLengthRounds: 5 });
    const run = conwipOn({ stations: [row] });
    const start = createInitialState(conwip, run);
    let state = beginRound({ ...start, pendingDown: [0, 2] }, plantDraws(run, 1), run);
    expect(state.downLeft[1]).toBe(2);
    state = beginRound({ ...state, round: 2 }, plantDraws(run, 2), run);
    expect(state.downLeft[1]).toBe(1);
    state = beginRound({ ...state, round: 3 }, plantDraws(run, 3), run);
    expect(state.downLeft[1]).toBe(5);
  });

  it("two presses take the larger, in either order", () => {
    const run = conwipOn({});
    for (const [first, second] of [
      [3, 1],
      [1, 3],
    ] as const) {
      const state = runRound(
        createInitialState(conwip, run),
        conwip,
        plantDraws(run, 1),
        run,
        [
          { kind: "breakdown", station: 1, rounds: first },
          { kind: "breakdown", station: 1, rounds: second },
        ],
        noEmit,
      );
      expect(state.pendingDown[1]).toBe(3);
    }
  });

  it("a station in a window or press draws no new outage", () => {
    const row = station(1000000, 1, { breakdownStartPpm: 1000000, breakdownLengthRounds: 5 });
    const run = conwipOn({ stations: [row], breakdownWindows: [{ station: 1, fromRound: 1, rounds: 2 }] });
    let state = createInitialState(conwip, run);
    state = beginRound(state, plantDraws(run, 1), run);
    expect(state.downLeft[1]).toBe(0);
    state = beginRound({ ...state, round: 2 }, plantDraws(run, 2), run);
    expect(state.downLeft[1]).toBe(0);
    state = beginRound({ ...state, round: 3 }, plantDraws(run, 3), run);
    expect(state.downLeft[1]).toBe(5);
  });

  it("capacity including downtime is (p / k) x (1 - q) / (1 - q + q x L)", () => {
    const row = station(800000, 2, { breakdownStartPpm: 200000, breakdownLengthRounds: 4 });
    // 0.4 x 0.8 / (0.8 + 0.8) = 0.2
    expect(stationCapacity(row)).toBeCloseTo(0.2, 12);
    expect(stationCapacity(station(720000))).toBeCloseTo(0.72, 12);
  });
});

describe("orders, plant spec", () => {
  it("steady, by hand at 0.5: arrivals in rounds 2, 4, 6", () => {
    const run = settings({ params: { cards: 1 }, orders: { pattern: "steady", ratePpm: 500000 } });
    let state = createInitialState(conwip, run);
    const counts: number[] = [];
    for (let t = 1; t <= 6; t++) {
      const begun = beginRound(state, noDraws(t), run);
      counts.push(begun.backlog!.length - state.backlog!.length);
      state = { ...begun, round: t + 1 };
    }
    expect(counts).toEqual([0, 1, 0, 1, 0, 1]);
    expect(state.backlog).toEqual([2, 4, 6]);
  });
  it("steady at more than one a round", () => {
    const run = settings({ params: { cards: 1 }, orders: { pattern: "steady", ratePpm: 1500000 } });
    const state = beginRound(createInitialState(conwip, run), noDraws(1), run);
    expect(state.backlog).toEqual([1]);
    expect(beginRound({ ...state, round: 2 }, noDraws(2), run).backlog).toEqual([1, 2, 2]);
  });
  it("random: a value equal to the rate brings no order", () => {
    const value = plantValue(1, 1, 0, 0, STREAM.orders, 0, 0);
    const arrivals = (ratePpm: number) => {
      const run = settings({ params: { cards: 1 }, orders: { pattern: "random", ratePpm } });
      return beginRound(createInitialState(conwip, run), plantDraws(run, 1), run).backlog!.length;
    };
    expect(arrivals(value)).toBe(0);
    expect(arrivals(value + 1)).toBe(1);
  });
  it("random, by hand: one order exactly when the orders value is below the rate", () => {
    const run = settings({ params: { cards: 1 }, orders: { pattern: "random", ratePpm: 500000 } });
    let state = createInitialState(conwip, run);
    for (let t = 1; t <= 50; t++) {
      const before = state.backlog!.length;
      state = beginRound(state, plantDraws(run, t), run);
      const value = plantValue(1, 1, 0, 0, STREAM.orders, 0, t - 1);
      expect(state.backlog!.length - before).toBe(value < 500000 ? 1 : 0);
      state = { ...state, round: t + 1 };
    }
  });
});

describe("a longer horizon leaves earlier rounds unchanged", () => {
  it("the first 200 rounds of a 500 round run match a 200 round run, board for board", () => {
    const run = settings({ stations: [station(800000), station(700000), station(900000)], params: { cards: 4 } });
    const short = roundsOf(conwip, run, 200);
    const long = roundsOf(conwip, run, 500).slice(0, 200);
    expect(long).toEqual(short);
  });
  it("stations 1 to 3 of a longer line get the same service values, so Station 1's first job leaves on the same round", () => {
    const firstShip = (lineLength: number) => {
      const run = settings({
        lineLength,
        stations: Array.from({ length: lineLength }, () => station(500000)),
        handOff: "none",
        params: { cards: 1 },
      });
      const leaves: number[] = [];
      let state = createInitialState(conwip, run);
      for (let t = 1; t <= 50 && leaves.length === 0; t++) {
        const before = state.zones["machine.1"]!.length;
        state = runRound(state, conwip, plantDraws(run, t), run, [], noEmit);
        if (before === 1 && state.zones["machine.1"]!.length === 0) leaves.push(t);
      }
      return leaves;
    };
    expect(firstShip(5)).toEqual(firstShip(3));
    expect(firstShip(3)).toHaveLength(1);
  });
});

describe("timestamps", () => {
  it("a job's arrival is its order's round, and its release is the round it entered", () => {
    const run = settings({
      params: { cards: 1 },
      orders: { pattern: "steady", ratePpm: 1000000 },
      handOff: "none",
      lineLength: 1,
      stations: [station()],
    });
    const seen: [number, number, number][] = [];
    runGame(conwip, run, { horizon: 6, warmUp: 0, sink: { shipped: (job, round) => seen.push([job.arrival, job.released, round]), endRound: () => {} } });
    // One card, one station. Order 1 released in round 1, ships in 2. Order 2 released in 2, ships in 3.
    expect(seen).toEqual([
      [1, 1, 2],
      [2, 2, 3],
      [3, 3, 4],
      [4, 4, 5],
      [5, 5, 6],
    ]);
  });
  it("with orders piling up, jobs take the oldest order first", () => {
    const run = settings({
      params: { cards: 1 },
      orders: { pattern: "steady", ratePpm: 2000000 },
      handOff: "none",
      lineLength: 1,
      stations: [station()],
    });
    const seen: [number, number][] = [];
    runGame(conwip, run, { horizon: 5, warmUp: 0, sink: { shipped: (job) => seen.push([job.arrival, job.released]), endRound: () => {} } });
    expect(seen).toEqual([
      [1, 1],
      [1, 2],
      [2, 3],
      [2, 4],
    ]);
  });
  it("with no order stream, arrival is the release round", () => {
    const { state } = runGame(conwip, settings({ params: { cards: 2 } }), { horizon: 1, warmUp: 0 });
    expect(state.jobs[1]).toMatchObject({ arrival: 1, released: 1 });
  });
  it("a release beyond the orders waiting throws, and so do broken counts", () => {
    const run = settings({ params: { cards: 3 }, orders: { pattern: "steady", ratePpm: 1000000 } });
    const before = beginRound(createInitialState(conwip, run), noDraws(1), run);
    const tooMany = addJob(addJob(before, "inbound.1", null), "inbound.1", null);
    expect(() => stampNewJobs(before, tooMany)).toThrow(errorCode("release_exceeds_orders"));
    expect(() => stampNewJobs(tooMany, before)).toThrow(errorCode("invariant_broken"));
    expect(() => stampNewJobs(before, { ...before, nextJobId: before.nextJobId + 1 })).toThrow(errorCode("invariant_broken"));
    expect(stampNewJobs(before, before)).toBe(before);
  });
  it("a module that releases too many is caught by the engine", () => {
    const greedy: Module = { ...conwip, release: (state) => addJob(state, "inbound.1", { type: "C", owner: 0 }) };
    const run = settings({ params: { cards: 3 }, orders: { pattern: "steady", ratePpm: 100000 } });
    expect(() => runRound(createInitialState(greedy, run), greedy, plantDraws(run, 1), run, [], noEmit)).toThrow(errorCode("release_exceeds_orders"));
  });
  it("a module that drops an order is caught, in a single round and inside runGame", () => {
    const dropping: Module = {
      ...conwip,
      release: (state) => (state.backlog && state.backlog.length > 0 ? { ...state, backlog: state.backlog.slice(1) } : state),
    };
    const run = settings({ params: { cards: 3 }, orders: { pattern: "steady", ratePpm: 1000000 } });
    expect(() => runRound(createInitialState(dropping, run), dropping, plantDraws(run, 1), run, [], noEmit)).toThrow(errorCode("invariant_broken"));
    expect(() => runGame(dropping, run, { horizon: 5, warmUp: 0 })).toThrow(errorCode("invariant_broken"));
  });
  it("a module that loses a job is caught inside runGame too", () => {
    const leaky: Module = {
      ...conwip,
      start: (state, station, emit) => {
        const next = conwip.start(state, station, emit);
        return next === state ? state : { ...next, zones: { ...next.zones, [`machine.${station}`]: [] } };
      },
    };
    expect(() => runGame(leaky, settings({ mode: "slide", params: { cards: 7 } }), { horizon: 3, warmUp: 0 })).toThrow(errorCode("invariant_broken"));
  });
  it("a module that loses a card is caught inside runGame at large WIP, by the sampled check or the last one", () => {
    const leaky: Module = {
      ...conwip,
      transfer: (state, station, emit) => {
        const next = conwip.transfer(state, station, emit);
        return next === state ? state : { ...next, boxes: { ...next.boxes, "box.C.0": 0 } };
      },
    };
    const run = settings({ handOff: "none", params: { cards: 100 } });
    expect(() => runGame(leaky, run, { horizon: 40, warmUp: 0 })).toThrow(errorCode("invariant_broken"));
  });
  it("inside runGame at large WIP, a lost job is caught in that very round by the counts", () => {
    const dropAt50: Module = {
      ...push,
      release: (state, waiting, draw, emit) => {
        const next = push.release(state, waiting, draw, emit);
        if (state.round !== 50) return next;
        return { ...next, zones: { ...next.zones, "inbound.1": next.zones["inbound.1"]!.slice(1) } };
      },
    };
    const run = settings({ lineLength: 1, stations: [station()], params: { releaseRatePpm: 5000000, onArrival: 0 } });
    let lastRound = 0;
    const sink = {
      shipped: () => {},
      endRound: (state: State) => {
        lastRound = state.round;
      },
    };
    // About 200 jobs by round 50, so the full check runs only every dozen rounds or so.
    expect(() => runGame(dropAt50, run, { horizon: 100, warmUp: 0, sink })).toThrow(errorCode("invariant_broken"));
    expect(lastRound).toBe(49);
  });
  it("inside runGame, a card lost in the last round is caught by the check at the end of the game", () => {
    const loseAt40: Module = {
      ...conwip,
      transfer: (state, station, emit) => {
        const next = conwip.transfer(state, station, emit);
        return state.round === 40 && next !== state ? { ...next, boxes: { ...next.boxes, "box.C.0": 0 } } : next;
      },
    };
    // 100 cards, so the full check runs every 6 rounds, and round 40 is not one of them.
    const run = settings({ handOff: "none", params: { cards: 100 } });
    let reached = 0;
    const sink = {
      shipped: () => {},
      endRound: (state: State) => {
        reached = state.round;
      },
    };
    expect(() => runGame(loseAt40, run, { horizon: 40, warmUp: 0, sink })).toThrow(errorCode("invariant_broken"));
    expect(reached).toBe(40);
  });
  it("a module that loses a job is caught at the end of the round", () => {
    const leaky: Module = {
      ...conwip,
      start: (state, station, emit) => {
        const next = conwip.start(state, station, emit);
        return next === state ? state : { ...next, zones: { ...next.zones, [`machine.${station}`]: [] } };
      },
    };
    const run = settings({ mode: "slide", params: { cards: 7 } });
    expect(() => runRound(createInitialState(leaky, run), leaky, plantDraws(run, 1), run, [], noEmit)).toThrow(errorCode("invariant_broken"));
  });
});

describe("summary and metrics plumbing", () => {
  it("summary counts every job on the floor", () => {
    const run = settings({ mode: "slide", params: { cards: 7 } });
    const state = createInitialState(conwip, run);
    expect(summarize(state)).toEqual({ round: 1, wip: 7, shipped: 0 });
    expect(summarize(roundsOf(conwip, run, 1)[0]!)).toEqual({ round: 2, wip: 7, shipped: 1 });
  });

  it("no measured round gives zeros, nulls and no flags", () => {
    const run = settings({ params: { cards: 1 } });
    const collector = createMetrics(run, 0);
    const metrics = collector.finish(createInitialState(conwip, run));
    expect(metrics).toMatchObject({ rounds: 0, throughput: 0, floorWip: 0, floorCycleTime: null, customerWait: null, heldFraction: null, load: null });
    expect(metrics.flags.utilizationAtOrAbove100).toBe(false);
  });

  it("capacity 0 with work coming flags the load, and shows nothing below zero", () => {
    const run = settings({ lineLength: 1, stations: [station(0)], params: { cards: 2 }, orders: { pattern: "steady", ratePpm: 500000 } });
    const { metrics } = runGame(conwip, run, { horizon: 100, warmUp: 10 });
    expect(metrics.utilization).toBeNull();
    expect(metrics.load).toBe(Infinity);
    expect(metrics.flags.loadAtOrAbove100).toBe(true);
    expect(metrics.throughput).toBe(0);
    expect(metrics.floorWip).toBe(2);
  });

  it("capacity 0 with no work coming is not overload", () => {
    const run = settings({ lineLength: 1, stations: [station(0)], params: { cards: 2 }, orders: { pattern: "steady", ratePpm: 0 } });
    const { metrics } = runGame(conwip, run, { horizon: 100, warmUp: 10 });
    expect(metrics.load).toBe(0);
    expect(metrics.flags.loadAtOrAbove100).toBe(false);
  });

  it("an outage of no rounds does not stop a station, and gives a real capacity and not NaN", () => {
    const row = station(800000, 1, { breakdownStartPpm: 1000000, breakdownLengthRounds: 0 });
    expect(stationCapacity(row)).toBeCloseTo(0.8, 12);
    const run = settings({ lineLength: 1, stations: [row], params: { releaseRatePpm: 900000, onArrival: 0 } });
    const { metrics } = runGame(push, run, { horizon: 2000, warmUp: 100 });
    expect(metrics.minCapacity).toBeCloseTo(0.8, 12);
    expect(metrics.load).toBeCloseTo(1.125, 12);
    expect(metrics.flags.loadAtOrAbove100).toBe(true);
  });

  it("a growth flag trips above 0.001 jobs a round and not at it", () => {
    const run = settings({ params: { cards: 1 }, orders: { pattern: "steady", ratePpm: 0 } });
    const base = createInitialState(conwip, run);
    const growth = (rounds: number, field: "backlog" | "floor") => {
      const collector = createMetrics(run, 0);
      for (let round = 1; round <= rounds; round++) {
        const last = round === rounds ? 1 : 0;
        collector.endRound({
          ...base,
          round,
          backlog: field === "backlog" ? new Array<number>(last).fill(1) : [],
          nextJobId: 1 + (field === "floor" ? last : 0),
        });
      }
      return collector.finish(base);
    };
    // One job more over a span of 1,000 rounds is exactly 0.001. Over 999 rounds it is above.
    expect(growth(1001, "backlog").backlogGrowth).toBe(0.001);
    expect(growth(1001, "backlog").flags.backlogGrowing).toBe(false);
    expect(growth(1000, "backlog").flags.backlogGrowing).toBe(true);
    expect(growth(1001, "floor").flags.floorGrowing).toBe(false);
    expect(growth(1000, "floor").flags.floorGrowing).toBe(true);
  });

  it("runs exactly at the orders per run limit, 2,000,000 orders over the run", () => {
    // 4 rounds at 500,000,000,000 parts per million is 500,000 orders a round, 2,000,000 in all.
    const run = settings({ params: { cards: 1 }, orders: { pattern: "steady", ratePpm: 500_000_000_000 } });
    const { state } = runGame(conwip, run, { horizon: 4, warmUp: 0 });
    expect(state.ordersIn).toBe(ORDERS_PER_RUN);
    expect(ORDERS_PER_RUN).toBe(2_000_000);
  });

  it("refuses one part per million past the orders per run limit, before any round runs", () => {
    const run = settings({ params: { cards: 1 }, orders: { pattern: "steady", ratePpm: 500_000_000_001 } });
    expect(() => runGame(conwip, run, { horizon: 4, warmUp: 0 })).toThrow(errorCode("invalid_settings"));
    // The validator's own scale: 100,000 rounds allow 20 orders a round and no more.
    const at = settings({ params: { cards: 1 }, orders: { pattern: "steady", ratePpm: 20_000_000 } });
    const past = settings({ params: { cards: 1 }, orders: { pattern: "steady", ratePpm: 20_000_001 } });
    expect(() => runGame(conwip, past, { horizon: 100_000, warmUp: 0 })).toThrow(errorCode("invalid_settings"));
    expect(() => runGame(conwip, at, { horizon: 1, warmUp: 0 })).not.toThrow();
  });

  it("applies the limit to random orders too, and not without an order stream", () => {
    const random = settings({ params: { cards: 1 }, orders: { pattern: "random", ratePpm: 1_000_000 } });
    expect(() => runGame(conwip, random, { horizon: 2_000_001, warmUp: 0 })).toThrow(errorCode("invalid_settings"));
    const none = settings({ params: { cards: 1 }, orders: { pattern: "none", ratePpm: 9_000_000_000 } });
    expect(() => runGame(conwip, none, { horizon: 10, warmUp: 0 })).not.toThrow();
  });

  it.each([
    [10, 10],
    [10, 11],
    [10, -1],
    [10, 1.5],
    [1.5, 0],
  ])("horizon %d and warm up %d are refused", (horizon, warmUp) => {
    expect(() => runGame(conwip, settings({ params: { cards: 1 } }), { horizon, warmUp })).toThrow(errorCode("invalid_settings"));
  });

  it("warm up leaves earlier rounds out of the window", () => {
    const run = settings({ lineLength: 1, stations: [station()], handOff: "none", params: { cards: 1 } });
    const { metrics } = runGame(conwip, run, { horizon: 10, warmUp: 4 });
    expect(metrics.rounds).toBe(10);
    // One card, one station: one ship a round from round 2. Rounds 5 to 10 are measured.
    expect(metrics.jobsMeasured).toBe(6);
    expect(metrics.throughput).toBe(1);
    expect(metrics.floorWip).toBe(1);
    expect(metrics.floorCycleTime).toBe(1);
    expect(metrics.unfinishedOrders).toBe(1);
    expect(metrics.unfinishedAgeMean).toBeNull();
  });

  it("flags utilization at 100%", () => {
    const run = settings({ lineLength: 1, stations: [station()], handOff: "none", params: { cards: 1 } });
    expect(runGame(conwip, run, { horizon: 10, warmUp: 1 }).metrics.flags.utilizationAtOrAbove100).toBe(true);
  });

  it("load uses the order rate, or for push with no orders the release rate", () => {
    const base = { lineLength: 1, stations: [station(800000)] };
    const withOrders = settings({ ...base, params: { releaseRatePpm: 0, onArrival: 1 }, orders: { pattern: "steady", ratePpm: 400000 } });
    expect(runGame(push, withOrders, { horizon: 10, warmUp: 1 }).metrics.load).toBeCloseTo(0.5, 12);
    const noOrders = settings({ ...base, params: { releaseRatePpm: 800000, onArrival: 0 } });
    const metrics = runGame(push, noOrders, { horizon: 10, warmUp: 1 }).metrics;
    expect(metrics.load).toBeCloseTo(1, 12);
    expect(metrics.flags.loadAtOrAbove100).toBe(true);
    const cards = settings({ ...base, params: { cards: 2 } });
    expect(runGame(conwip, cards, { horizon: 10, warmUp: 1 }).metrics.load).toBeNull();
  });
});

describe("settings from a scenario", () => {
  const scenario: Scenario = {
    schema: 1,
    label: "test",
    versions: { app: 1, engine: 1, plant: 1, methods: 1 },
    method: "conwip",
    params: { cards: 3 },
    lineLength: 3,
    mode: "batch",
    handOff: "none",
    handPlaySeed: 1,
    decisionSeed: 7,
    stations: [station(800000, 2), station(800000), station(800000)],
    breakdownWindows: [],
    capacityError: null,
    planCapacityPpm: 800000,
    orders: { pattern: "none", ratePpm: 0 },
    releasePacing: "even",
    horizon: 100,
    warmUp: 10,
    replications: 1,
    guidedRounds: 2,
    decision: null,
  };
  const balanced = [station(800000), station(800000), station(800000)];
  const planForm: Scenario = {
    ...scenario,
    stations: balanced,
    capacityError: { lowPpm: -200000, highPpm: 200000 },
    orders: { pattern: "steady", ratePpm: 0, loadAtPlanPpm: 950000 },
  };

  it("passes settings through with no capacity error, with the scenario's own plan figure", () => {
    const run = runSettings(scenario, { seed: 7, attempt: 1, replication: 2 });
    expect(run).toMatchObject({ plantVersion: 1, seed: 7, attempt: 1, replication: 2, handOff: "none", lineLength: 3 });
    expect(run.stations).toBe(scenario.stations);
    expect(run.orders).toBe(scenario.orders);
    expect(run.planCapacityPpm).toBe(800000);
    expect(run.planErrorPpm).toBeNull();
  });

  it("plan form, the default: the plant stays put and the planner's figure moves, by hand", () => {
    // Seed 7, attempt 2 draws value 159,673, so the error is -136,131 and the plan is 926,066 (plant.test.ts).
    const run = runSettings(planForm, { seed: 7, attempt: 2, replication: 5 });
    expect(run.stations).toBe(balanced);
    expect(run.planErrorPpm).toBe(-136131);
    expect(run.planCapacityPpm).toBe(926066);
    // Orders at floor(950,000 x 926,066 / 1,000,000) = floor(879,762.7).
    expect(run.orders).toEqual({ pattern: "steady", ratePpm: 879762, loadAtPlanPpm: 950000 });
    expect(runSettings({ ...planForm, capacityForm: "plan" }, { seed: 7, attempt: 2, replication: 5 })).toEqual(run);
  });

  it("plan form: attempts move the figure, replications do not", () => {
    const at = (attempt: number, replication: number) => runSettings(planForm, { seed: 7, attempt, replication });
    expect(at(2, 0)).toMatchObject({ planErrorPpm: -136131, planCapacityPpm: 926066 });
    const figures = new Set([0, 1, 2, 3, 4, 5].map((attempt) => at(attempt, 0).planCapacityPpm));
    expect(figures.size).toBeGreaterThan(1);
  });

  it("plan form: a rate given as a share of plan becomes releaseRatePpm, by hand", () => {
    const push = { ...planForm, method: "push", params: { onArrival: 0 } };
    const run = runSettings(push, { seed: 7, attempt: 2, replication: 0, shareOfPlanPpm: 900000 });
    // floor(900,000 x 926,066 / 1,000,000) = floor(833,459.4).
    expect(run.params).toEqual({ onArrival: 0, releaseRatePpm: 833459 });
    expect(runSettings(push, { seed: 7, attempt: 2, replication: 0, shareOfPlanPpm: 1000000 }).params.releaseRatePpm).toBe(926066);
    // With no capacity error, the share is of the scenario's own plan figure, 800,000.
    const fixed = { ...push, capacityError: null };
    expect(runSettings(fixed, { seed: 7, attempt: 2, replication: 0, shareOfPlanPpm: 900000 }).params.releaseRatePpm).toBe(720000);
  });

  it("plan form: refuses orders with no load at plan, bad shares, and products past whole number precision", () => {
    const noLoad = { ...planForm, orders: { pattern: "steady", ratePpm: 500000 } } as Scenario;
    expect(() => runSettings(noLoad, { seed: 7, attempt: 2, replication: 0 })).toThrow(errorCode("invalid_settings"));
    expect(() => runSettings(planForm, { seed: 7, attempt: 2, replication: 0, shareOfPlanPpm: -1 })).toThrow(errorCode("invalid_settings"));
    // An error near minus 1,000,000 makes the plan huge, about 800,000 x 1,000,000.
    const extreme = { ...planForm, capacityError: { lowPpm: -999999, highPpm: -999999 }, orders: { ...planForm.orders, loadAtPlanPpm: 1000000000 } };
    expect(() => runSettings(extreme, { seed: 7, attempt: 2, replication: 0 })).toThrow(errorCode("invalid_settings"));
    // With no order stream, load at plan is not needed.
    const none = { ...planForm, orders: { pattern: "none", ratePpm: 0 } } as Scenario;
    expect(runSettings(none, { seed: 7, attempt: 2, replication: 0 }).orders).toBe(none.orders);
  });

  it("plan form: a random rate above 1,000,000 is refused when the run starts", () => {
    // Error -200,000 gives plan 1,000,000, and load 1.2 then gives a random rate of 1,200,000.
    const fast = { ...planForm, capacityError: { lowPpm: -200000, highPpm: -200000 }, orders: { pattern: "random", ratePpm: 0, loadAtPlanPpm: 1200000 } } as Scenario;
    const run = runSettings(fast, { seed: 7, attempt: 2, replication: 0 });
    expect(run.orders.ratePpm).toBe(1200000);
    expect(() => createInitialState(conwip, run)).toThrow(errorCode("invalid_settings"));
  });

  it("success form: the hidden figure sets every station as successPpm = capacity x k, as before", () => {
    const success: Scenario = { ...scenario, capacityForm: "success", capacityError: { lowPpm: 300000, highPpm: 400000 } };
    const capacity = hiddenCapacityPpm(1, 7, 2, 300000, 400000);
    // 300000 + floor(159,673 x 100,001 / 1,000,000) = 300000 + 15,967.
    expect(capacity).toBe(315967);
    const run = runSettings(success, { seed: 7, attempt: 2, replication: 5 });
    expect(run.stations.map((row) => row.successPpm)).toEqual([capacity * 2, capacity, capacity]);
    expect(run.planCapacityPpm).toBe(800000);
    expect(run.planErrorPpm).toBeNull();
    // Attempts differ, replications do not, since intervals hold capacity fixed.
    expect(runSettings(success, { seed: 7, attempt: 2, replication: 0 }).stations).toEqual(run.stations);
    expect(runSettings(success, { seed: 7, attempt: 3, replication: 5 }).stations).not.toEqual(run.stations);
  });

  it("success form: orders at load at plan use the scenario's plan figure", () => {
    const success: Scenario = {
      ...scenario,
      capacityForm: "success",
      capacityError: { lowPpm: 300000, highPpm: 400000 },
      orders: { pattern: "steady", ratePpm: 0, loadAtPlanPpm: 950000 },
    };
    expect(runSettings(success, { seed: 7, attempt: 2, replication: 0 }).orders.ratePpm).toBe(760000);
  });

  it("success form: refuses a hidden figure that needs a chance above 1,000,000", () => {
    const hidden: Scenario = { ...scenario, capacityForm: "success", capacityError: { lowPpm: 900000, highPpm: 950000 } };
    expect(() => runSettings(hidden, { seed: 7, attempt: 0, replication: 0 })).toThrow(errorCode("invalid_settings"));
  });
});
