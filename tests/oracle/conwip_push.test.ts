/**
 * Independent checks, item 42, for CONWIP and push. Expected values come from the course's laws,
 * the slides and limiting cases worked by hand in the comments, never from the code under test.
 *
 * Stochastic limits: a replication mean must be within 3.5 standard errors of a formula. They were
 * set before the first run and are not to be loosened to make a test pass.
 *
 * Raw time from release, with G the time a station takes on one job, mean k / p:
 *   literal: 3 + G1 + G2 + G3. A job released at the end of round r starts in r + 1, and each handoff
 *            to a later station waits a round, because that station already acted.
 *   none:    G1 + G2 + G3. A job released in round r starts in r, and starts at once at each station.
 * At p = 1 and k = 1 this gives 6 and 3, the T0 of W/6 and W/3.
 */
import { performance } from "node:perf_hooks";
import { describe, expect, it, vi } from "vitest";
import { noEmit, runGame } from "../../src/core/engine";
import type { HandOff, Module, Orders, ReleasePacing, RunSettings } from "../../src/core/types";
import { conwip, push } from "../../src/methods";
import { settings, station } from "../helpers/settings";

// Long stochastic runs. A limit on time says nothing about the model.
vi.setConfig({ testTimeout: 120_000 });

const line = (n: number, successPpm = 1_000_000, k = 1) => Array.from({ length: n }, () => station(successPpm, k));

function t0(handOff: HandOff, lineLength: number, p: number, k: number): number {
  const service = (lineLength * k) / p;
  return handOff === "literal" ? service + lineLength : service;
}

function throughputAt(handOff: HandOff, cards: number, lineLength = 3): number {
  const run = settings({ handOff, lineLength, stations: line(lineLength), params: { cards } });
  return runGame(conwip, run, { horizon: 3200, warmUp: 200 }).metrics.throughput;
}

function replicate(module: Module, base: RunSettings, reps: number, run: { horizon: number; warmUp: number }) {
  const results = [];
  for (let replication = 0; replication < reps; replication++) {
    results.push(runGame(module, { ...base, replication }, run).metrics);
  }
  return results;
}

function meanAndSe(values: number[]): { mean: number; se: number } {
  const mean = values.reduce((sum, x) => sum + x, 0) / values.length;
  const variance = values.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (values.length - 1);
  return { mean, se: Math.sqrt(variance / values.length) };
}

function expectNear(values: number[], want: number): void {
  const { mean, se } = meanAndSe(values);
  expect(se).toBeGreaterThan(0);
  expect(Math.abs(mean - want), `mean ${mean}, formula ${want}, standard error ${se}`).toBeLessThan(3.5 * se);
}

describe("CONWIP at capacity 1, exact", () => {
  it.each([1, 2, 3, 4, 5, 6, 7, 8, 9, 12])("literal: output is min(W/6, 1) at W = %d, from the batch start", (w) => {
    expect(throughputAt("literal", w)).toBeCloseTo(Math.min(w / 6, 1), 12);
  });
  it.each([1, 2, 3, 4, 5, 8])("none: output is min(W/3, 1) at W = %d, from the batch start", (w) => {
    expect(throughputAt("none", w)).toBeCloseTo(Math.min(w / 3, 1), 12);
  });
  it("cycle time is T0 up to the critical WIP, and grows one round per extra card after it", () => {
    const measure = (handOff: HandOff, cards: number) => {
      const run = settings({ handOff, params: { cards } });
      return runGame(conwip, run, { horizon: 2000, warmUp: 200 }).metrics;
    };
    for (const w of [1, 2, 3, 4, 5, 6]) expect(measure("literal", w).floorCycleTime).toBeCloseTo(6, 12);
    expect(measure("literal", 9).floorCycleTime).toBeCloseTo(9, 12);
    for (const w of [1, 2, 3]) expect(measure("none", w).floorCycleTime).toBeCloseTo(3, 12);
    expect(measure("none", 7).floorCycleTime).toBeCloseTo(7, 12);
  });
  it("floor WIP equals the card count at every setting once cards are out", () => {
    for (const handOff of ["literal", "none"] as const) {
      for (const w of [1, 2, 3, 5, 9]) {
        const run = settings({ handOff, params: { cards: w } });
        expect(runGame(conwip, run, { horizon: 500, warmUp: 50 }).metrics.floorWip).toBeCloseTo(w, 12);
      }
    }
  });
  it("other line lengths follow the same laws: T0 is 2L literal and L none", () => {
    for (const lineLength of [1, 2, 5, 10]) {
      for (const w of [1, 2, 3]) {
        const literal = Math.min(w / (2 * lineLength), 1);
        const none = Math.min(w / lineLength, 1);
        expect(throughputAt("literal", w, lineLength)).toBeCloseTo(literal, 9);
        expect(throughputAt("none", w, lineLength)).toBeCloseTo(none, 9);
      }
    }
  });
});

describe("CONWIP upper bound min(W/T0, p/k) under randomness", () => {
  const horizon = 20_000;
  const warmUp = 2_000;
  const cases = [
    { p: 800000, k: 1 },
    { p: 800000, k: 2 },
    { p: 500000, k: 1 },
    { p: 950000, k: 3 },
  ];
  for (const handOff of ["literal", "none"] as const) {
    for (const { p, k } of cases) {
      it(`${handOff}, p = ${p / 1e6}, k = ${k}: never above the bound`, () => {
        for (const w of [1, 2, 3, 5, 8, 30]) {
          const run = settings({ handOff, stations: line(3, p, k), params: { cards: w } });
          const metrics = replicate(conwip, run, 10, { horizon: 10_000, warmUp: 1_000 }).map((m) => m.throughput);
          const bound = Math.min(w / t0(handOff, 3, p / 1e6, k), p / 1e6 / k);
          const { mean, se } = meanAndSe(metrics);
          expect(mean - 3.5 * se, `W = ${w}, mean ${mean}, bound ${bound}`).toBeLessThanOrEqual(bound);
        }
      });
      it(`${handOff}, p = ${p / 1e6}, k = ${k}: one card runs at exactly 1 / T0`, () => {
        const run = settings({ handOff, stations: line(3, p, k), params: { cards: 1 } });
        const metrics = replicate(conwip, run, 30, { horizon, warmUp }).map((m) => m.throughput);
        expectNear(metrics, 1 / t0(handOff, 3, p / 1e6, k));
      });
    }
  }
  it("output approaches the bottleneck rate as cards grow", () => {
    const run = settings({ handOff: "none", stations: [station(900000), station(600000), station(900000)], params: { cards: 60 } });
    const metrics = replicate(conwip, run, 20, { horizon, warmUp }).map((m) => m.throughput);
    expectNear(metrics, 0.6);
  });
});

describe("service time at a station, plant spec", () => {
  it("p = 0.8, k = 2 has capacity 0.400 and SCV 0.100, the formulas p/k and (1 - p)/k", () => {
    // One station, one card, no hand off wait: every cycle time is exactly one job's service time.
    const times: number[] = [];
    const run = settings({ lineLength: 1, stations: [station(800000, 2)], handOff: "none", params: { cards: 1 } });
    runGame(conwip, run, {
      horizon: 200_000,
      warmUp: 0,
      sink: { shipped: (job, round) => times.push(round - job.released), endRound: () => {} },
    });
    const { mean } = meanAndSe(times);
    const variance = times.reduce((sum, x) => sum + (x - mean) ** 2, 0) / (times.length - 1);
    const n = times.length;
    expect(Math.abs(1 / mean - 0.4)).toBeLessThan(0.004);
    expect(Math.abs(variance / mean ** 2 - 0.1)).toBeLessThan(0.002);
    expect(n).toBeGreaterThan(70_000);
  });
});

describe("Little's Law against measured job times", () => {
  const cases: { name: string; module: Module; params: Record<string, number>; handOff: HandOff; orders?: Orders; pacing?: ReleasePacing; stations?: RunSettings["stations"] }[] = [
    { name: "CONWIP literal, no orders", module: conwip, params: { cards: 5 }, handOff: "literal", stations: line(3, 800000) },
    { name: "CONWIP none, no orders", module: conwip, params: { cards: 5 }, handOff: "none", stations: line(3, 800000) },
    { name: "CONWIP literal, k = 2", module: conwip, params: { cards: 8 }, handOff: "literal", stations: line(3, 800000, 2) },
    { name: "CONWIP none, random orders below capacity", module: conwip, params: { cards: 6 }, handOff: "none", stations: line(3, 800000), orders: { pattern: "random", ratePpm: 500000 } },
    { name: "CONWIP literal, steady orders below capacity", module: conwip, params: { cards: 6 }, handOff: "literal", stations: line(3, 800000), orders: { pattern: "steady", ratePpm: 500000 } },
    { name: "push literal, even", module: push, params: { releaseRatePpm: 600000, onArrival: 0 }, handOff: "literal", stations: line(3, 800000) },
    { name: "push none, even", module: push, params: { releaseRatePpm: 600000, onArrival: 0 }, handOff: "none", stations: line(3, 800000) },
    { name: "push none, random pacing", module: push, params: { releaseRatePpm: 600000, onArrival: 0 }, handOff: "none", stations: line(3, 800000), pacing: "random" },
    { name: "push literal, random orders", module: push, params: { releaseRatePpm: 700000, onArrival: 0 }, handOff: "literal", stations: line(3, 800000), orders: { pattern: "random", ratePpm: 500000 } },
    { name: "release on arrival, random orders", module: push, params: { releaseRatePpm: 0, onArrival: 1 }, handOff: "none", stations: line(3, 800000), orders: { pattern: "random", ratePpm: 600000 } },
  ];
  it.each(cases.map((c) => [c.name, c] as const))("%s, within 1%%", (_name, c) => {
    const run = settings({
      handOff: c.handOff,
      params: c.params,
      ...(c.stations ? { stations: c.stations } : {}),
      ...(c.orders ? { orders: c.orders } : {}),
      ...(c.pacing ? { releasePacing: c.pacing } : {}),
    });
    const { metrics } = runGame(c.module, run, { horizon: 60_000, warmUp: 5_000 });
    expect(metrics.flags.floorGrowing).toBe(false);
    expect(metrics.flags.backlogGrowing).toBe(false);
    expect(Math.abs(metrics.littleWip! - metrics.floorWip) / metrics.floorWip).toBeLessThan(0.01);
    if (c.orders) {
      expect(Math.abs(metrics.littleTotal! - metrics.openOrders) / metrics.openOrders).toBeLessThan(0.01);
    }
  });
});

describe("push, worked by hand at capacity 1", () => {
  const measure = (releaseRatePpm: number, handOff: HandOff) =>
    runGame(push, settings({ handOff, params: { releaseRatePpm, onArrival: 0 } }), { horizon: 3000, warmUp: 200 }).metrics;

  it("rate 0.5: output 0.5, cycle time 6 literal and 3 none, WIP from Little's Law", () => {
    const literal = measure(500000, "literal");
    expect(literal.throughput).toBeCloseTo(0.5, 2);
    expect(literal.floorCycleTime).toBe(6);
    expect(literal.floorWip).toBeCloseTo(3, 2);
    const none = measure(500000, "none");
    expect(none.throughput).toBeCloseTo(0.5, 2);
    expect(none.floorCycleTime).toBe(3);
    expect(none.floorWip).toBeCloseTo(1.5, 2);
  });
  it("rate 1.0 is the critical point: full output with no queue", () => {
    const literal = measure(1000000, "literal");
    expect(literal.throughput).toBe(1);
    expect(literal.floorCycleTime).toBe(6);
    expect(literal.floorWip).toBe(6);
    expect(literal.flags.floorGrowing).toBe(false);
    expect(literal.flags.loadAtOrAbove100).toBe(true);
  });
  it("rate 1.5 floods the floor: output stays 1, and the floor grows 0.5 a round and is flagged", () => {
    const metrics = measure(1500000, "none");
    expect(metrics.throughput).toBe(1);
    expect(metrics.floorGrowth).toBeCloseTo(0.5, 3);
    expect(metrics.flags.floorGrowing).toBe(true);
    expect(metrics.flags.backlogGrowing).toBe(false);
  });
});

describe("Geo/Geo/1, a closed form derived by hand", () => {
  // One station, hand off none, random pacing, so each round: service try, ship, Bernoulli(lambda)
  // arrival, start. Jobs at the end of a round form a birth and death chain on n:
  //   0 to 1 with chance lambda. n to n + 1 with chance lambda(1 - p) for n >= 1. n to n - 1 with chance p(1 - lambda).
  // Balance gives pi_0 = 1 - lambda/p and mean n = lambda(1 - lambda) / (p - lambda).
  // So by Little's Law, cycle time = (1 - lambda) / (p - lambda).
  const formula = (lambda: number, p: number) => ({ wip: (lambda * (1 - lambda)) / (p - lambda), cycle: (1 - lambda) / (p - lambda) });
  const pairs = [
    [0.5, 0.8],
    [0.3, 0.9],
    [0.7, 0.8],
  ] as const;

  it.each(pairs)("push at lambda = %d, p = %d", (lambda, p) => {
    const run = settings({
      lineLength: 1,
      stations: [station(p * 1e6)],
      handOff: "none",
      releasePacing: "random",
      params: { releaseRatePpm: lambda * 1e6, onArrival: 0 },
    });
    const metrics = replicate(push, run, 30, { horizon: 40_000, warmUp: 4_000 });
    const want = formula(lambda, p);
    expectNear(metrics.map((m) => m.floorWip), want.wip);
    expectNear(metrics.map((m) => m.floorCycleTime!), want.cycle);
    expectNear(metrics.map((m) => m.throughput), lambda);
  });

  it.each(pairs)("release on arrival at lambda = %d, p = %d, where customer wait is the same cycle time", (lambda, p) => {
    const run = settings({
      lineLength: 1,
      stations: [station(p * 1e6)],
      handOff: "none",
      orders: { pattern: "random", ratePpm: lambda * 1e6 },
      params: { releaseRatePpm: 0, onArrival: 1 },
    });
    const metrics = replicate(push, run, 30, { horizon: 40_000, warmUp: 4_000 });
    const want = formula(lambda, p);
    expectNear(metrics.map((m) => m.customerWait!), want.cycle);
    for (const m of metrics) {
      expect(m.backlog).toBe(0);
      expect(m.customerWait).toBeCloseTo(m.floorCycleTime!, 12);
    }
  });
});

describe("Geo/Geo/1 under literal, derived by hand", () => {
  // Literal adds one round to the none result, because a job released after the turn waits a
  // round before it can start: cycle time = (1 - lambda) / (p - lambda) + 1. Little's Law then gives
  // WIP = lambda x cycle time, which is checked here against the formula, not against timestamps.
  it.each([
    [0.5, 0.8],
    [0.3, 0.9],
    [0.7, 0.8],
  ] as const)("push at lambda = %d, p = %d", (lambda, p) => {
    const run = settings({
      lineLength: 1,
      stations: [station(p * 1e6)],
      handOff: "literal",
      releasePacing: "random",
      params: { releaseRatePpm: lambda * 1e6, onArrival: 0 },
    });
    const metrics = replicate(push, run, 30, { horizon: 40_000, warmUp: 4_000 });
    const cycle = (1 - lambda) / (p - lambda) + 1;
    expectNear(metrics.map((m) => m.floorCycleTime!), cycle);
    expectNear(metrics.map((m) => m.throughput), lambda);
    expectNear(metrics.map((m) => m.floorWip), lambda * cycle);
  });
});

describe("a deterministic uneven line, derived by hand", () => {
  // Two stations at capacity 1, with k = 1 and k = 3, so the second is the bottleneck at 1/3.
  // Horizon less warm up is 3000, a whole number of periods at every setting here.
  it.each([
    ["literal", 1, 1 / 6, 6],
    ["literal", 2, 1 / 3, 6],
    ["literal", 3, 1 / 3, 9],
    ["none", 1, 1 / 4, 4],
    ["none", 2, 1 / 3, 6],
    ["none", 3, 1 / 3, 9],
  ] as const)("%s at W = %d: X = %d, CT = %d", (handOff, cards, throughput, cycle) => {
    const run = settings({ handOff, lineLength: 2, stations: [station(1000000, 1), station(1000000, 3)], params: { cards } });
    const { metrics } = runGame(conwip, run, { horizon: 3200, warmUp: 200 });
    expect(metrics.throughput).toBeCloseTo(throughput, 9);
    expect(metrics.floorCycleTime).toBeCloseTo(cycle, 2);
    expect(metrics.floorWip).toBeCloseTo(cards, 9);
  });
});

describe("scale", () => {
  it("a flood of 40,000 rounds takes seconds at most, about linear in rounds", () => {
    // Took 76 s when hooks copied the jobs record. The limit only guards against that coming back.
    const run = settings({ lineLength: 5, stations: line(5, 800000), params: { releaseRatePpm: 1000000, onArrival: 0 } });
    const started = performance.now();
    const { state, metrics } = runGame(push, run, { horizon: 40_000, warmUp: 1_000 });
    expect(performance.now() - started).toBeLessThan(10_000);
    expect(state.nextJobId - 1 - state.shipped).toBeGreaterThan(7_000);
    expect(metrics.flags.floorGrowing).toBe(true);
  });
});

describe("limiting cases", () => {
  it("capacity 1, no randomness: the seed does not matter", () => {
    const measure = (seed: number) => runGame(conwip, settings({ seed, params: { cards: 4 } }), { horizon: 500, warmUp: 50 }).metrics;
    expect(measure(1)).toEqual(measure(4294967295));
  });

  it("one card: floor WIP is exactly 1 on every round, and cycle time is T0", () => {
    const run = settings({ handOff: "literal", params: { cards: 1 } });
    runGame(conwip, run, {
      horizon: 500,
      warmUp: 0,
      sink: {
        shipped: () => {},
        endRound: (state) => expect(state.nextJobId - 1 - state.shipped).toBe(1),
      },
    });
    const { metrics } = runGame(conwip, run, { horizon: 601, warmUp: 1 });
    expect(metrics.floorCycleTime).toBe(6);
    expect(metrics.throughput).toBeCloseTo(1 / 6, 12);
  });

  it("zero load: no order means no job, and nothing shows as negative", () => {
    const zero: Orders = { pattern: "steady", ratePpm: 0 };
    for (const handOff of ["literal", "none"] as const) {
      for (const [module, params] of [
        [conwip, { cards: 5 }],
        [push, { releaseRatePpm: 1000000, onArrival: 0 }],
        [push, { releaseRatePpm: 0, onArrival: 1 }],
      ] as const) {
        const { metrics, state } = runGame(module, settings({ handOff, orders: zero, params }), { horizon: 200, warmUp: 10 });
        expect(metrics.throughput).toBe(0);
        expect(metrics.floorWip).toBe(0);
        expect(metrics.backlog).toBe(0);
        expect(metrics.floorCycleTime).toBeNull();
        expect(metrics.customerWait).toBeNull();
        expect(metrics.unfinishedOrders).toBe(0);
        expect(metrics.unfinishedAgeMean).toBe(0);
        expect(metrics.unfinishedAgeMax).toBe(0);
        expect(state.nextJobId).toBe(1);
      }
    }
  });

  it("zero release rate: push makes nothing, with no orders needed", () => {
    const { metrics } = runGame(push, settings({ params: { releaseRatePpm: 0, onArrival: 0 } }), { horizon: 200, warmUp: 10 });
    expect(metrics.throughput).toBe(0);
    expect(metrics.floorWip).toBe(0);
  });

  it("capacity 0: CONWIP sits at its cap and ships nothing", () => {
    const run = settings({ stations: line(3, 0), params: { cards: 4 } });
    const { metrics } = runGame(conwip, run, { horizon: 200, warmUp: 10 });
    expect(metrics.throughput).toBe(0);
    expect(metrics.floorWip).toBe(4);
    expect(metrics.floorCycleTime).toBeNull();
  });

  it("capacity 0: push grows the floor at its release rate", () => {
    const run = settings({ stations: line(3, 0), params: { releaseRatePpm: 250000, onArrival: 0 } });
    const { metrics } = runGame(push, run, { horizon: 800, warmUp: 0 });
    expect(metrics.floorGrowth).toBeCloseTo(0.25, 3);
    expect(metrics.flags.floorGrowing).toBe(true);
  });

  it("orders above what the cap passes: the backlog grows and is flagged, while floor WIP stays at the cap", () => {
    const run = settings({ handOff: "none", stations: line(3, 500000), params: { cards: 3 }, orders: { pattern: "steady", ratePpm: 900000 } });
    const { metrics } = runGame(conwip, run, { horizon: 20000, warmUp: 2000 });
    expect(metrics.flags.backlogGrowing).toBe(true);
    expect(metrics.floorWip).toBeLessThanOrEqual(3);
    expect(metrics.heldFraction).toBeGreaterThan(0.9);
    expect(metrics.unfinishedOrders).toBeGreaterThan(1000);
    expect(metrics.unfinishedAgeMax).toBeGreaterThan(metrics.unfinishedAgeMean!);
  });

  it("downtime capacity: a saturated station runs at (p / k)(1 - q) / (1 - q + qL)", () => {
    const row = station(800000, 1, { breakdownStartPpm: 50000, breakdownLengthRounds: 6 });
    const run = settings({ lineLength: 1, stations: [row], handOff: "none", params: { cards: 3 } });
    const want = (0.8 * 0.95) / (0.95 + 0.05 * 6);
    const metrics = replicate(conwip, run, 20, { horizon: 30_000, warmUp: 1_000 });
    expectNear(metrics.map((m) => m.throughput), want);
    expect(metrics[0]!.minCapacity).toBeCloseTo(want, 12);
  });

  it("emit changes nothing, so a batch run with no listener gets the same result", () => {
    const run = settings({ stations: line(3, 800000), params: { cards: 3 } });
    let events = 0;
    const counted = runGame(conwip, run, { horizon: 300, warmUp: 0, emit: () => events++ }).state;
    const silent = runGame(conwip, run, { horizon: 300, warmUp: 0, emit: noEmit }).state;
    expect(events).toBeGreaterThan(0);
    expect(counted).toEqual(silent);
  });
});
