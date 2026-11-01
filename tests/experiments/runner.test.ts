/** Worked by hand or from standard tables in the comments, never from the runner itself. */
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { plainStation } from "../../src/core/scenario";
import { isGrowing, meanSe } from "../../src/core/stats";
import type { Metrics } from "../../src/core/types";
import { BatchCancelled, createBatch, runBatch, runChunked, runExperiment, summarizeCell, tCritical95, type FromWorker, type ToWorker, type WorkerLike } from "../../src/experiments/runner";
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

describe("intervals", () => {
  it("t values match standard tables", () => {
    expect(tCritical95(1)).toBeCloseTo(12.706, 3);
    expect(tCritical95(19)).toBeCloseTo(2.093, 3);
    expect(tCritical95(40)).toBeCloseTo(2.021, 3);
    expect(tCritical95(199)).toBeCloseTo(1.972, 3);
    expect(tCritical95(100_000)).toBeCloseTo(1.96, 3);
  });
  it("mean, standard error and interval, by hand: 2, 4, 6 gives 4, se 1.1547, half width 4.303 x 1.1547", () => {
    const runs = [2, 4, 6].map((throughput) => ({ throughput, load: null, backlogGrowth: 0, floorGrowth: 0 }) as Metrics);
    const { mean, se, lo, hi, n } = summarizeCell(cell(), 1, 0, runs).metrics.throughput;
    expect([mean, n]).toEqual([4, 3]);
    expect(se).toBeCloseTo(1.154701, 6);
    expect(lo).toBeCloseTo(4 - 4.303 * 1.154701, 5);
    expect(hi).toBeCloseTo(4 + 4.303 * 1.154701, 5);
  });
  it("one replication has a mean and no interval, and nulls are left out", () => {
    const one = summarizeCell(cell(), 1, 0, [{ throughput: 2, customerWait: null, backlogGrowth: 0, floorGrowth: 0, load: null } as Metrics]);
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
  it("a noisy cell where some single runs are flagged is not called growing by the batch", () => {
    const runs = [0.01, -0.01, 0.012, -0.012].map((floorGrowth) => ({ floorGrowth, backlogGrowth: 0, load: null, throughput: 1 }) as Metrics);
    const result = summarizeCell(cell(), 1, 0, runs);
    expect(result.flags.floorGrowing).toBe(false);
    expect(result.levelIsSteady.floorWip).toBe(true);
  });
  it("push at 0.9 on capacity 0.6 grows by about 0.3 a round, and the level is marked not steady", () => {
    const flood = cell({ method: "push", params: { onArrival: 0, releaseRatePpm: 900_000 }, stations: [1, 2, 3].map(() => plainStation(600_000)), horizon: 2000, warmUp: 200 });
    const [result] = runBatch({ cells: [flood], seed: 3, replications: 8 });
    expect(result!.flags.floorGrowing).toBe(true);
    expect(result!.flags.loadAtOrAbove100).toBe(true);
    expect(result!.levelIsSteady).toEqual({ backlog: true, floorWip: false, customerWait: false });
    expect(result!.metrics.floorGrowth.mean).toBeCloseTo(0.3, 1);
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
