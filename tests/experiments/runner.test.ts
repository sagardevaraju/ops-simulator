/** Worked by hand or from standard tables in the comments, never from the runner itself. */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { plainStation } from "../../src/core/scenario";
import { isGrowing, meanSe } from "../../src/core/stats";
import type { Metrics } from "../../src/core/types";
import { BatchCancelled, createBatch, equivalent, runReplicationWithGrowth, MIN_SETTLED_REPLICATIONS, runBatch, runChunked, runExperiment, shownValue, summarizeCell, tCritical95, type FromWorker, type MetricName, type ReplicationRun, type ToWorker, type WorkerLike } from "../../src/experiments/runner";
import { findCell } from "../../src/experiments/settings";
import type { ExperimentCell } from "../../src/experiments/settings";
import { attachWorker } from "../../src/experiments/worker";

const cell = (over: Partial<ExperimentCell> = {}): ExperimentCell => ({
  id: "test",
  label: "test",
  factors: {},
  method: "conwip",
  params: { cards: 4 },
  handOff: "literal",
  lineLength: 3,
  stations: [1, 2, 3].map(() => plainStation(800_000)),
  orders: { pattern: "none", ratePpm: 0 },
  releasePacing: "even",
  planCapacityPpm: 800_000,
  horizon: 400,
  warmUp: 100,
  ...over,
});

const rep = (metrics: Partial<Metrics>, floorSlope = 0, backlogSlope = 0): ReplicationRun => ({
  metrics: { load: null, backlogGrowth: 0, floorGrowth: 0, ...metrics } as Metrics,
  floorSlope,
  backlogSlope,
});

describe("intervals", () => {
  it("t values match standard tables", () => {
    expect(tCritical95(1)).toBeCloseTo(12.706, 3);
    expect(tCritical95(19)).toBeCloseTo(2.093, 3);
    expect(tCritical95(40)).toBeCloseTo(2.021, 3);
    expect(tCritical95(199)).toBeCloseTo(1.972, 3);
    expect(tCritical95(100_000)).toBeCloseTo(1.96, 3);
  });
  it("mean, standard error and interval, by hand: 2, 4, 6 gives 4, se 1.1547, half width 4.303 x 1.1547", () => {
    const runs = [2, 4, 6].map((throughput) => rep({ throughput }));
    const { mean, se, lo, hi, n } = summarizeCell(cell(), 1, 0, runs).rawMetrics.throughput;
    expect([mean, n]).toEqual([4, 3]);
    expect(se).toBeCloseTo(1.154701, 6);
    expect(lo).toBeCloseTo(4 - 4.303 * 1.154701, 5);
    expect(hi).toBeCloseTo(4 + 4.303 * 1.154701, 5);
  });
  it("one replication has a mean and no interval, and nulls are left out", () => {
    const one = summarizeCell(cell(), 1, 0, [rep({ throughput: 2, customerWait: null })]);
    expect(one.rawMetrics.throughput).toEqual({ mean: 2, se: null, n: 1, lo: null, hi: null });
    expect(one.rawMetrics.customerWait.mean).toBeNull();
  });
});

describe("the growth test is across replications, as in probe/gate_model.py", () => {
  const verdict = (values: number[]) => isGrowing(meanSe(values));
  it("mean must pass 0.001 and two standard errors", () => {
    expect(verdict([0.1, 0.1, 0.1])).toBe(true);
    expect(verdict([0.0009, 0.0009, 0.0009])).toBe(false);
    expect(verdict([-0.04, 0.05, -0.03, 0.04])).toBe(false);
  });
  it("one replication uses 0.001 alone, and no data is not growing", () => {
    expect(verdict([0.002])).toBe(true);
    expect(verdict([0.001])).toBe(false);
    expect(verdict([])).toBe(false);
  });
  it("a noisy cell where some single runs are flagged is not called growing by the batch, and with 4 replications it is not settled either", () => {
    const runs = [0.01, -0.01, 0.012, -0.012].map((slope) => rep({ throughput: 1 }, slope));
    const result = summarizeCell(cell(), 1, 0, runs);
    expect(result.levels.floor).toBe("notSettled");
  });
  it("push at 0.9 on capacity 0.6 grows by about 0.3 a round, by the regression too, and no level is shown", () => {
    const flood = cell({ method: "push", params: { onArrival: 0, releaseRatePpm: 900_000 }, stations: [1, 2, 3].map(() => plainStation(600_000)), horizon: 2000, warmUp: 200 });
    const [result] = runBatch({ cells: [flood], seed: 3, replications: 8 });
    expect(result!.flags.floorGrowing).toBe(true);
    expect(result!.flags.loadAtOrAbove100).toBe(true);
    expect(result!.levels.floor).toBe("growing");
    expect(result!.growth.floor.mean).toBeCloseTo(0.3, 1);
    expect(result!.metrics.floorGrowth!.mean).toBeCloseTo(0.3, 1);
    expect(shownValue(result!, "floorWip")).toBeNull();
    expect(shownValue(result!, "throughput")).not.toBeNull();
  });
});

describe("growth by regression over the measured window", () => {
  it("is exact on a deterministic flood: capacity 1, push 2.0, none, so the floor gains exactly 1 job a round", () => {
    const flood = cell({ method: "push", params: { onArrival: 0, releaseRatePpm: 2_000_000 }, handOff: "none", stations: [1, 2, 3].map(() => plainStation(1_000_000)), horizon: 1000, warmUp: 100 });
    const run = runReplicationWithGrowth(flood, 1, 0, 0);
    expect(run.floorSlope).toBeCloseTo(1, 12);
    expect(run.backlogSlope).toBe(0);
  });
});

/** Cells found by the independent review of item 13, in its probes. */
describe("three level states, the review's cells", () => {
  const arrivalAtCapacity = (seed: number, replications: number) =>
    runBatch({ cells: [cell({ method: "push", params: { onArrival: 1, releaseRatePpm: 0 }, orders: { pattern: "steady", ratePpm: 800_000 }, horizon: 5000, warmUp: 1000 })], seed, replications })[0]!;
  it("load exactly 1.00 is never settled, at 2 replications in 40 seeds, where the old rule called it steady in 12", () => {
    for (let seed = 1; seed <= 40; seed++) {
      const result = arrivalAtCapacity(seed, 2);
      expect(result.flags.loadAtOrAbove100).toBe(true);
      expect(result.levels.floor, `seed ${seed}`).not.toBe("settled");
    }
  });
  it("a floor fed at or above capacity is never settled, even when no growth shows in the window", () => {
    const flat = Array.from({ length: 20 }, (_, i) => rep({ floorWip: 5 + (i % 3) }, 0.00001 * ((i % 3) - 1)));
    const pushAt = (releaseRatePpm: number) => cell({ method: "push", params: { onArrival: 0, releaseRatePpm } });
    const result = summarizeCell(pushAt(800_000), 1, 0, flat);
    expect(result.queueLoads?.floorPpm).toBe(1_000_000);
    expect(result.levels.floor).toBe("notSettled");
    expect(result.reasons).toContain("The floor is fed at or above the rate that serves it, so it cannot settle.");
    expect(summarizeCell(pushAt(700_000), 1, 0, flat).levels.floor).toBe("settled");
  });
  it(`fewer than ${MIN_SETTLED_REPLICATIONS} replications never settle, even far below capacity`, () => {
    const calm = cell({ method: "push", params: { onArrival: 1, releaseRatePpm: 0 }, orders: { pattern: "steady", ratePpm: 300_000 } });
    expect(runBatch({ cells: [calm], seed: 4, replications: MIN_SETTLED_REPLICATIONS - 1 })[0]!.levels.floor).toBe("notSettled");
    expect(runBatch({ cells: [calm], seed: 4, replications: MIN_SETTLED_REPLICATIONS })[0]!.levels.floor).toBe("settled");
  });
  it("E2b's cap 12 reset at plus 5% is not settled: its backlog reads about 4.4 at 5,000 rounds and 8.4 at 50,000", () => {
    const { cell: shipped } = findCell("e2b_steady_scv|conwip_12_reset|error_mode=plan|load_at_plan=1|error=0.05|stations=3|hand_off=literal")!;
    const [result] = runBatch({ cells: [shipped], seed: 20261031, replications: 20 });
    expect(result!.longRun?.horizon).toBe(50_000);
    expect(result!.levels.backlog).not.toBe("settled");
    expect(result!.metricStates.customerWait).not.toBe("settled");
    expect(shownValue(result!, "customerWait")).toBeNull();
    expect(result!.reasons.length).toBeGreaterThan(0);
  });
  it("E1's release on arrival at load 0.9 does settle, checked by the longer run", () => {
    const { cell: calm } = findCell("e1_slack|arrival|load_at_plan=0.9|error=0|stations=3|hand_off=literal")!;
    const [result] = runBatch({ cells: [calm], seed: 20261031, replications: 20 });
    expect(result!.longRun).not.toBeNull();
    expect(result!.levels).toEqual({ floor: "settled", backlog: "settled", orders: "settled" });
    expect(shownValue(result!, "customerWait")).not.toBeNull();
  });
  it("every metric has a state, and each level follows the queue it depends on", () => {
    const [result] = runBatch({ cells: [cell()], seed: 9, replications: 3 });
    const states = result!.metricStates;
    const names = Object.keys(result!.metrics) as MetricName[];
    for (const name of names) expect(states[name], name).toBeDefined();
    for (const name of ["floorWip", "floorCycleTime", "littleWip"] as const) expect(states[name]).toBe(result!.levels.floor);
    for (const name of ["customerWait", "openOrders", "unfinishedOrders", "unfinishedAgeMean", "unfinishedAgeMax", "littleTotal"] as const) expect(states[name]).toBe(result!.levels.orders);
    expect([states.throughput, states.jobsMeasured]).toEqual(["rate", "count"]);
  });
});

/** The re-check's cells. Its rule: load on each queue against what serves it. */
describe("the settle rule judges each queue by what serves it", () => {
  const pushCell = (releaseRatePpm: number, orders: { pattern: "steady" | "random"; ratePpm: number }, horizon: number) =>
    cell({ method: "push", params: { onArrival: 0, releaseRatePpm }, handOff: "none", orders, horizon, warmUp: horizon / 5 });
  it("release 0.4791 against steady orders 0.48 is not settled: the backlog drifts 0.0009 a round, under the old 0.001 floor", () => {
    for (const [horizon, reps] of [[5_000, 20], [20_000, 10]] as const) {
      const [result] = runBatch({ cells: [pushCell(479_100, { pattern: "steady", ratePpm: 480_000 }, horizon)], seed: 20261110, replications: reps });
      expect(result!.queueLoads!.backlogPpm).toBeGreaterThanOrEqual(1_000_000);
      expect(result!.levels.backlog, `${horizon}`).not.toBe("settled");
      expect(result!.metrics.customerWait).toBeNull();
    }
  });
  it("release equal to random orders at 0.48 is not settled at 100,000 rounds, where the old rule read wait 201 as settled", () => {
    const [result] = runBatch({ cells: [pushCell(480_000, { pattern: "random", ratePpm: 480_000 }, 100_000)], seed: 20261110, replications: 20 });
    expect(result!.queueLoads!.backlogPpm).toBe(1_000_000);
    expect(result!.levels.backlog).not.toBe("settled");
    expect(result!.metrics.customerWait).toBeNull();
  });
  it("CONWIP with orders near the cap's own throughput needs the longer run, though plant load is only 0.65", () => {
    // Cap 4, literal, 0.8 a station: about 0.533 a round with work always available, so orders of 0.52 load its backlog to about 0.975.
    const near = cell({ params: { cards: 4 }, orders: { pattern: "steady", ratePpm: 520_000 } });
    const [result] = runBatch({ cells: [near], seed: 5, replications: 20 });
    expect(result!.load).toBeCloseTo(0.65, 10);
    expect(result!.queueLoads!.backlogServerPpm! / 1e6).toBeCloseTo(0.535, 1);
    expect(result!.queueLoads!.backlogPpm).toBeGreaterThanOrEqual(900_000);
    expect(result!.longRun).not.toBeNull();
    expect(result!.levels.backlog).not.toBe("settled");
  });
  it("drift scales with the level and the window: 0.0009 a round on a backlog near 3 jobs is not settled, and below 100% load it is not called growing", () => {
    const runs = Array.from({ length: 20 }, (_, i) => rep({ backlog: 2.7 + 0.01 * (i % 3), floorWip: 3 + 0.01 * (i % 2) }, 0, 0.0009 + 0.00001 * ((i % 3) - 1)));
    const slow = cell({ method: "push", params: { onArrival: 0, releaseRatePpm: 600_000 }, orders: { pattern: "steady", ratePpm: 480_000 }, horizon: 5000, warmUp: 1000 });
    expect(summarizeCell(slow, 1, 0, runs).levels.backlog).toBe("notSettled");
  });
  it("a load of exactly 0.9 is near capacity, compared in whole ppm and not as 0.72 / 0.8", () => {
    const { cell: e1 } = findCell("e1_slack|arrival|load_at_plan=0.9|error=0|stations=3|hand_off=literal")!;
    expect(0.72 / 0.8 < 0.9).toBe(true);
    const [result] = runBatch({ cells: [e1], seed: 20261031, replications: 20 });
    expect(result!.queueLoads!.floorPpm).toBe(900_000);
    expect(result!.longRun).not.toBeNull();
  });
  it("with the longer run turned off, a queue near capacity is never settled", () => {
    const { cell: e1 } = findCell("e1_slack|arrival|load_at_plan=0.9|error=0|stations=3|hand_off=literal")!;
    const [result] = runBatch({ cells: [e1], seed: 20261031, replications: 20, longRun: false });
    expect(result!.levels.floor).toBe("notSettled");
    expect(result!.reasons).toContain("The floor is near capacity, and no longer run checked it.");
  });
  it("says so when the plant's round limit caps the longer run below ten times", () => {
    const runs = Array.from({ length: 20 }, () => rep({ floorWip: 3 }));
    const result = summarizeCell(cell({ horizon: 200_000, warmUp: 20_000 }), 1, 0, runs, { longRuns: runs, longHorizon: 1_000_000 });
    expect(result.longRun?.factor).toBe(5);
    expect(result.reasons.join(" ")).toMatch(/capped at 1000000 rounds, 5.0 times this run/);
  });
  it("agreement is an equivalence test: a pair too noisy to show a difference under 5% does not pass", () => {
    const i = (mean: number, se: number) => ({ mean, se, n: 20, lo: mean - 2 * se, hi: mean + 2 * se });
    expect(equivalent(i(10, 0.5), i(10.2, 0.5))).toBe(false);
    expect(equivalent(i(10, 0.05), i(10.2, 0.05))).toBe(true);
    expect(equivalent(i(10, 0.05), i(10.6, 0.05))).toBe(false);
  });
  it("settled levels match the exact value: at u 0.9 most seeds settle, each within 5% of 3 rho (1 - a) / (1 - rho)", () => {
    // Release on arrival, random orders, none: the floor is three Geo/Geo/1 stations at 0.8, so the exact value is known.
    const u = 0.9;
    const a = u * 0.8;
    const exact = (3 * u * (1 - a)) / (1 - u);
    let settled = 0;
    for (let seed = 1; seed <= 6; seed++) {
      const arrival = cell({ method: "push", params: { onArrival: 1, releaseRatePpm: 0 }, handOff: "none", orders: { pattern: "random", ratePpm: Math.round(a * 1e6) }, horizon: 5000, warmUp: 1000 });
      const [result] = runBatch({ cells: [arrival], seed: 7000 + seed, replications: 50 });
      if (result!.levels.floor !== "settled") continue;
      settled++;
      expect(Math.abs(result!.metrics.floorWip!.mean! - exact) / exact, `seed ${seed}`).toBeLessThan(0.05);
    }
    expect(settled).toBeGreaterThanOrEqual(3);
  }, 120_000);
  it("reasons never quote an unsettled level, and the screen's metrics hold no figure for it", () => {
    const { cell: shipped } = findCell("e2b_steady_scv|conwip_12_reset|error_mode=plan|load_at_plan=1|error=0.05|stations=3|hand_off=literal")!;
    const [result] = runBatch({ cells: [shipped], seed: 20261031, replications: 20 });
    const text = result!.reasons.join(" ");
    for (const name of ["backlog", "customerWait", "openOrders"] as const) {
      expect(result!.metrics[name]).toBeNull();
      expect(text).not.toContain(result!.rawMetrics[name].mean!.toFixed(2));
    }
  });
});

/** The settle check's cells, in scratchpad/settle-check/repro.test.ts. */
describe("simple guards on the settle rule", () => {
  it("rare long breakdowns: fewer than 30 per station over the run never settle", () => {
    // Station 2 starts an outage of 5,000 rounds with chance 20 per million: 10 replications of 4,000 rounds see under 1.
    const q = 20;
    const length = 5_000;
    const capacity = (0.8 * (1 - q / 1e6)) / (1 - q / 1e6 + (q / 1e6) * length);
    const rare = cell({
      method: "push",
      params: { onArrival: 1, releaseRatePpm: 0 },
      handOff: "none",
      stations: [plainStation(800_000), { ...plainStation(800_000), breakdownStartPpm: q, breakdownLengthRounds: length }, plainStation(800_000)],
      orders: { pattern: "random", ratePpm: Math.round(0.85 * capacity * 1e6) },
    });
    const [result] = runBatch({ cells: [rare], seed: 506, replications: 10 });
    expect(result!.levels.floor).toBe("notSettled");
    expect(result!.reasons.join(" ")).toMatch(/fewer than 30 breakdowns per station/);
  });
  it("a backlog the same in every replication that moves is not settled: E2b push at 0.9 and plus 10% reads 0.327, 0.323 at ten times, 0.258 at a hundred", () => {
    const { cell: det } = findCell("e2b_steady_scv|push_plan|error_mode=plan|load_at_plan=0.9|error=0.1|stations=3|hand_off=literal")!;
    const [result] = runBatch({ cells: [det], seed: 20261110, replications: 10 });
    expect(result!.rawMetrics.backlog.se).toBe(0);
    expect(result!.levels.backlog).toBe("notSettled");
    expect(result!.reasons).toContain("The outside backlog is the same in every replication but moves within the run, so more replications cannot show it has settled.");
  });
  it("a backlog exactly 0 in every replication and the longer run settles, even at load exactly 1", () => {
    // Steady orders and even release at the same rate: each order is released the round it arrives.
    const exact = cell({ method: "push", params: { onArrival: 0, releaseRatePpm: 600_000 }, orders: { pattern: "steady", ratePpm: 600_000 } });
    const [result] = runBatch({ cells: [exact], seed: 3, replications: 10 });
    expect(result!.queueLoads!.backlogPpm).toBe(1_000_000);
    expect(result!.rawMetrics.backlog).toMatchObject({ mean: 0, se: 0 });
    expect(result!.levels.backlog).toBe("settled");
  });
  it("drift is two sided: a falling sampled slope does not pass by luck", () => {
    const falling = Array.from({ length: 20 }, (_, i) => rep({ backlog: 3 + 0.01 * (i % 3), floorWip: 3 + 0.01 * (i % 2) }, 0, -0.002 + 0.00001 * ((i % 3) - 1)));
    const calm = cell({ method: "push", params: { onArrival: 0, releaseRatePpm: 600_000 }, orders: { pattern: "steady", ratePpm: 300_000 } });
    expect(summarizeCell(calm, 1, 0, falling).levels.backlog).toBe("notSettled");
  });
  it("the 5% means 5% of the level: a trend whose spread over the window is 4% of the level settles, 6% does not", () => {
    // Over a window of 4,000 rounds, a line of slope s spreads s x 4000 / sqrt(12) about its mean. On a level of 10 the share is 0.5.
    const at = (spread: number) => {
      const slope = (spread * 10 * Math.sqrt(12)) / 4000;
      const runs = Array.from({ length: 20 }, (_, i) => rep({ floorWip: 10 + 0.01 * (i % 2) }, slope * (1 + 0.001 * ((i % 3) - 1))));
      return summarizeCell(cell({ method: "push", params: { onArrival: 0, releaseRatePpm: 400_000 }, horizon: 5000, warmUp: 1000 }), 1, 0, runs, { settleGrowthMax: 1 }).levels.floor;
    };
    expect(at(0.04)).toBe("settled");
    expect(at(0.06)).toBe("notSettled");
  });
});

describe("the batch", () => {
  const request = { cells: [cell(), cell({ id: "b", params: { cards: 2 } })], seed: 9, replications: 3 };
  it("gives the same numbers however it is sliced", () => {
    const whole = runBatch(request);
    const batch = createBatch(request);
    let t = 0;
    while (!batch.step(1, () => t++));
    expect(batch.results()).toEqual(whole);
    expect(batch.progress()).toEqual({ doneRuns: 6, totalRuns: 6, cellsDone: 2 });
  });
  it("uses a different key for each replication, and honors firstReplication", () => {
    const [a] = runBatch({ ...request, cells: [cell()], replications: 2 });
    const [b] = runBatch({ ...request, cells: [cell()], replications: 1, firstReplication: 1 });
    expect(a!.metrics.throughput!.se).toBeGreaterThan(0);
    expect(b!.metrics.throughput!.mean).not.toBe(a!.metrics.throughput!.mean);
  });
  it("timed chunks match, report progress, give way, and can be cancelled", async () => {
    const seen: number[] = [];
    let pauses = 0;
    const results = await runChunked(request, {
      budgetMs: 0,
      onProgress: (p) => seen.push(p.doneRuns),
      pause: async () => void pauses++,
    });
    expect(results).toEqual(runBatch(request));
    expect(seen).toEqual([1, 2, 3, 4, 5, 6]);
    expect(pauses).toBe(5);
    const stop = new AbortController();
    stop.abort();
    await expect(runChunked(request, { signal: stop.signal })).rejects.toBeInstanceOf(BatchCancelled);
  });
});

/** A worker in the same thread, joined to the real worker code by its two message handlers. */
function standIn(): { worker: WorkerLike; terminated: () => boolean } {
  let terminated = false;
  const scope = {
    onmessage: null as ((event: { data: ToWorker }) => void) | null,
    postMessage(message: FromWorker) {
      if (!terminated) queueMicrotask(() => worker.onmessage?.({ data: message }));
    },
  };
  const worker: WorkerLike = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => queueMicrotask(() => scope.onmessage?.({ data: message })),
    terminate: () => void (terminated = true),
  };
  attachWorker(scope);
  return { worker, terminated: () => terminated };
}

describe("worker and fallback", () => {
  const request = { cells: [cell()], seed: 9, replications: 3 };
  it("the worker path gives the same numbers, and the worker is shut down", async () => {
    const { worker, terminated } = standIn();
    const outcome = await runExperiment(request, { createWorker: () => worker });
    expect(outcome.ranIn).toBe("worker");
    expect(outcome.results).toEqual(runBatch(request));
    expect(terminated()).toBe(true);
  });
  it("a browser that refuses to create a worker falls back", async () => {
    const outcome = await runExperiment(request, { createWorker: () => { throw new Error("blocked"); } });
    expect(outcome).toEqual({ ranIn: "chunks", results: runBatch(request) });
  });
  it("a worker that fails to load falls back", async () => {
    const worker: WorkerLike = { onmessage: null, onerror: null, postMessage() {}, terminate() {} };
    const pending = runExperiment(request, { createWorker: () => { queueMicrotask(() => worker.onerror?.({})); return worker; } });
    expect((await pending).ranIn).toBe("chunks");
  });
  it("a worker that never answers falls back after the wait", async () => {
    const worker: WorkerLike = { onmessage: null, onerror: null, postMessage() {}, terminate() {} };
    expect((await runExperiment(request, { createWorker: () => worker, readyMs: 5 })).ranIn).toBe("chunks");
  });
  it("an engine failure in the worker is reported, not hidden by a rerun", async () => {
    const bad = { ...request, cells: [cell({ warmUp: 400 })] };
    const { worker } = standIn();
    await expect(runExperiment(bad, { createWorker: () => worker })).rejects.toThrow(/warm up/);
  });
  it("cancelling stops the worker", async () => {
    const stop = new AbortController();
    const { worker, terminated } = standIn();
    const pending = runExperiment(request, { createWorker: () => worker, signal: stop.signal });
    stop.abort();
    await expect(pending).rejects.toBeInstanceOf(BatchCancelled);
    expect(terminated()).toBe(true);
  });
});

describe("batch outcomes are never stored", () => {
  it("nothing in src/experiments reaches storage or the network", () => {
    const folder = new URL("../../src/experiments/", import.meta.url);
    for (const name of readdirSync(folder)) {
      const text = readFileSync(new URL(name, folder), "utf8");
      expect(text, name).not.toMatch(/localStorage|sessionStorage|indexedDB|fetch\(|XMLHttpRequest|sendBeacon|WebSocket/);
    }
  });
});
