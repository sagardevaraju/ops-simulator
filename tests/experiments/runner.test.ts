/** Worked by hand or from standard tables in the comments, never from the runner itself. */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { plainStation } from "../../src/core/scenario";
import { isGrowing, meanSe } from "../../src/core/stats";
import type { Metrics } from "../../src/core/types";
import { BatchCancelled, createBatch, runReplicationWithGrowth, MIN_SETTLED_REPLICATIONS, runBatch, runChunked, runExperiment, shownValue, summarizeCell, tCritical95, type FromWorker, type MetricName, type ReplicationRun, type ToWorker, type WorkerLike } from "../../src/experiments/runner";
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
    const { mean, se, lo, hi, n } = summarizeCell(cell(), 1, 0, runs).metrics.throughput;
    expect([mean, n]).toEqual([4, 3]);
    expect(se).toBeCloseTo(1.154701, 6);
    expect(lo).toBeCloseTo(4 - 4.303 * 1.154701, 5);
    expect(hi).toBeCloseTo(4 + 4.303 * 1.154701, 5);
  });
  it("one replication has a mean and no interval, and nulls are left out", () => {
    const one = summarizeCell(cell(), 1, 0, [rep({ throughput: 2, customerWait: null })]);
    expect(one.metrics.throughput).toEqual({ mean: 2, se: null, n: 1, lo: null, hi: null });
    expect(one.metrics.customerWait.mean).toBeNull();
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
    expect(result!.metrics.floorGrowth.mean).toBeCloseTo(0.3, 1);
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
  it("a load at or above 100% is never settled, even when no growth shows in the window", () => {
    const flat = Array.from({ length: 20 }, (_, i) => rep({ load: 1, floorWip: 5 + (i % 3) }, 0.0001 * ((i % 3) - 1)));
    const result = summarizeCell(cell(), 1, 0, flat);
    expect(result.levels.floor).toBe("notSettled");
    expect(result.reasons).toContain("Load is at or above 100%, so the floor cannot settle.");
    const below = summarizeCell(cell(), 1, 0, flat.map((r) => ({ ...r, metrics: { ...r.metrics, load: 0.99 } })));
    expect(below.levels.floor).toBe("settled");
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
    expect(result!.reasons.join(" ")).toMatch(/50000 rounds/);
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
    expect(a!.metrics.throughput.se).toBeGreaterThan(0);
    expect(b!.metrics.throughput.mean).not.toBe(a!.metrics.throughput.mean);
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
