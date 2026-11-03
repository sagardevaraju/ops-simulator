/**
 * Batch runs, item 13. Replications with 95% intervals, in a web worker, falling back to timed chunks
 * on the page if a browser blocks the worker. Outcomes stay in memory and go only to the caller. They
 * are never written to storage or sent anywhere.
 */
import { noEmit, runGame } from "../core/engine";
import { PLANT_VERSION } from "../core/plant";
import { isGrowing, meanSe } from "../core/stats";
import type { Metrics, RunSettings } from "../core/types";
import { getMethod } from "../methods";
import type { ExperimentCell } from "./settings";

export type Interval = { mean: number | null; se: number | null; n: number; lo: number | null; hi: number | null };

const METRIC_NAMES = [
  "throughput",
  "floorWip",
  "backlog",
  "openOrders",
  "floorCycleTime",
  "customerWait",
  "jobsMeasured",
  "unfinishedOrders",
  "unfinishedAgeMean",
  "unfinishedAgeMax",
  "backlogGrowth",
  "floorGrowth",
  "heldFraction",
  "utilization",
  "littleWip",
  "littleTotal",
] as const satisfies readonly (keyof Metrics)[];
export type MetricName = (typeof METRIC_NAMES)[number];

export type CellResult = {
  cellId: string;
  seed: number;
  attempt: number;
  replications: number;
  metrics: Record<MetricName, Interval>;
  /** From the plan: the order or release rate over the lowest capacity. Null when no rate applies. */
  load: number | null;
  flags: {
    loadAtOrAbove100: boolean;
    utilizationAtOrAbove100: boolean;
    /** The across replication test, never the single run flag in Metrics. */
    backlogGrowing: boolean;
    floorGrowing: boolean;
  };
  /** When a queue grows, its level depends on the run length, so report the growth rate instead. */
  levelIsSteady: { backlog: boolean; floorWip: boolean; customerWait: boolean };
};

export type BatchRequest = {
  cells: readonly ExperimentCell[];
  seed: number;
  replications: number;
  attempt?: number;
  /** Replication i uses key replication firstReplication + i. */
  firstReplication?: number;
};

export type BatchProgress = { doneRuns: number; totalRuns: number; cellsDone: number };

/** Two sided 97.5% points of Student's t for 1 to 30 degrees of freedom, from standard tables. */
const T_975 = [
  12.706, 4.303, 3.182, 2.776, 2.571, 2.447, 2.365, 2.306, 2.262, 2.228, 2.201, 2.179, 2.16, 2.145, 2.131, 2.12, 2.11, 2.101, 2.093, 2.086, 2.08, 2.074,
  2.069, 2.064, 2.06, 2.056, 2.052, 2.048, 2.045, 2.042,
];
const Z_975 = 1.959963984540054;

/** Student's t, since a user can ask for few replications. Above 30, the standard series in 1 / df. */
export function tCritical95(df: number): number {
  if (df <= 30) return T_975[df - 1]!;
  const z = Z_975;
  const z3 = z * z * z;
  return z + (z3 + z) / (4 * df) + (5 * z3 * z * z + 16 * z3 + 3 * z) / (96 * df * df);
}

function interval(values: readonly (number | null)[]): Interval {
  const { mean, se, n } = meanSe(values);
  if (n === 0) return { mean: null, se: null, n, lo: null, hi: null };
  if (n === 1) return { mean, se: null, n, lo: null, hi: null };
  const half = tCritical95(n - 1) * se;
  return { mean, se, n, lo: mean - half, hi: mean + half };
}

export function cellRunSettings(cell: ExperimentCell, seed: number, attempt: number, replication: number): RunSettings {
  return {
    plantVersion: PLANT_VERSION,
    seed,
    attempt,
    replication,
    stations: cell.stations,
    breakdownWindows: [],
    orders: cell.orders,
    releasePacing: cell.releasePacing,
    lineLength: cell.lineLength,
    handOff: cell.handOff,
    mode: "batch",
    params: cell.params,
    // A named cell carries its rates as the gate rounded them, so no plan figure is derived here.
    planCapacityPpm: cell.planCapacityPpm,
    planErrorPpm: null,
  };
}

function moduleOf(cell: ExperimentCell) {
  const module = getMethod(cell.method);
  if (!module) throw new Error(`no method ${cell.method}`);
  return module;
}

/** One replication. The engine is called directly, so the course check's 200,000 rounds are allowed. */
export function runReplication(cell: ExperimentCell, seed: number, attempt: number, replication: number): Metrics {
  return runGame(moduleOf(cell), cellRunSettings(cell, seed, attempt, replication), { horizon: cell.horizon, warmUp: cell.warmUp, emit: noEmit }).metrics;
}

export function summarizeCell(cell: ExperimentCell, seed: number, attempt: number, runs: readonly Metrics[]): CellResult {
  const metrics = {} as Record<MetricName, Interval>;
  for (const name of METRIC_NAMES) metrics[name] = interval(runs.map((run) => run[name]));
  const backlogGrowing = isGrowing(meanSe(runs.map((run) => run.backlogGrowth)));
  const floorGrowing = isGrowing(meanSe(runs.map((run) => run.floorGrowth)));
  const load = runs[0]?.load ?? null;
  const utilization = metrics.utilization.mean;
  return {
    cellId: cell.id,
    seed,
    attempt,
    replications: runs.length,
    metrics,
    load,
    flags: {
      loadAtOrAbove100: load !== null && load >= 1,
      utilizationAtOrAbove100: utilization !== null && utilization >= 1,
      backlogGrowing,
      floorGrowing,
    },
    levelIsSteady: { backlog: !backlogGrowing, floorWip: !floorGrowing, customerWait: !backlogGrowing && !floorGrowing },
  };
}

/** A batch that can pause between replications. Both the worker and the fallback drive this one loop. */
export function createBatch(request: BatchRequest) {
  const attempt = request.attempt ?? 0;
  const first = request.firstReplication ?? 0;
  const results: CellResult[] = [];
  const totalRuns = request.cells.length * request.replications;
  let cellAt = 0;
  let runs: Metrics[] = [];
  let doneRuns = 0;
  return {
    /** Runs for about budgetMs, and always at least one replication. Returns true when finished. */
    step(budgetMs: number, now: () => number): boolean {
      const stopAt = now() + budgetMs;
      while (cellAt < request.cells.length) {
        const cell = request.cells[cellAt]!;
        runs.push(runReplication(cell, request.seed, attempt, first + runs.length));
        doneRuns++;
        if (runs.length === request.replications) {
          results.push(summarizeCell(cell, request.seed, attempt, runs));
          runs = [];
          cellAt++;
        }
        if (now() >= stopAt) break;
      }
      return cellAt >= request.cells.length;
    },
    progress(): BatchProgress {
      return { doneRuns, totalRuns, cellsDone: cellAt };
    },
    results(): CellResult[] {
      return results;
    },
  };
}

/** Everything in one go, for tests and checks. */
export function runBatch(request: BatchRequest): CellResult[] {
  const batch = createBatch(request);
  while (!batch.step(Infinity, () => 0));
  return batch.results();
}

const clock = () => performance.now();
export class BatchCancelled extends Error {
  constructor() {
    super("batch cancelled");
    this.name = "BatchCancelled";
  }
}

/**
 * The fallback, on the page, giving way to it between slices. A slice ends between replications, so at
 * 5,000 rounds the page stays responsive, while a single 200,000 round run blocks it for its length.
 */
export async function runChunked(
  request: BatchRequest,
  options: { budgetMs?: number; onProgress?: (progress: BatchProgress) => void; signal?: AbortSignal; pause?: () => Promise<void> } = {},
): Promise<CellResult[]> {
  const batch = createBatch(request);
  const pause = options.pause ?? (() => new Promise<void>((resolve) => setTimeout(resolve, 0)));
  for (;;) {
    if (options.signal?.aborted) throw new BatchCancelled();
    const finished = batch.step(options.budgetMs ?? 12, clock);
    options.onProgress?.(batch.progress());
    if (finished) return batch.results();
    await pause();
  }
}

export type ToWorker = { type: "run"; request: BatchRequest };
export type FromWorker =
  | { type: "ready" }
  | { type: "progress"; progress: BatchProgress }
  | { type: "done"; results: CellResult[] }
  | { type: "failed"; message: string };

/** The parts of a Worker used here, so a test can pass a stand in. */
export type WorkerLike = {
  postMessage(message: ToWorker): void;
  terminate(): void;
  onmessage: ((event: { data: FromWorker }) => void) | null;
  onerror: ((event: unknown) => void) | null;
};

export type RunOptions = {
  onProgress?: (progress: BatchProgress) => void;
  signal?: AbortSignal;
  createWorker?: () => WorkerLike;
  /** How long a worker has to say it loaded before the fallback starts. Inferred. */
  readyMs?: number;
};

export type RunOutcome = { results: CellResult[]; ranIn: "worker" | "chunks" };

function defaultWorker(): WorkerLike {
  return new Worker(new URL("./worker.ts", import.meta.url), { type: "module" }) as unknown as WorkerLike;
}

/** Null means the worker never got going, so the caller should use the fallback. */
function tryWorker(request: BatchRequest, options: RunOptions): Promise<CellResult[] | null> {
  return new Promise((resolve, reject) => {
    let worker: WorkerLike;
    try {
      worker = (options.createWorker ?? defaultWorker)();
    } catch {
      resolve(null);
      return;
    }
    let settled = false;
    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      options.signal?.removeEventListener("abort", onAbort);
      worker.terminate();
      action();
    };
    const onAbort = () => finish(() => reject(new BatchCancelled()));
    const timer = setTimeout(() => finish(() => resolve(null)), options.readyMs ?? 3_000);
    if (options.signal?.aborted) {
      onAbort();
      return;
    }
    options.signal?.addEventListener("abort", onAbort);
    worker.onerror = () => finish(() => resolve(null));
    worker.onmessage = ({ data }) => {
      if (data.type === "ready") {
        clearTimeout(timer);
        worker.postMessage({ type: "run", request });
      } else if (data.type === "progress") options.onProgress?.(data.progress);
      else if (data.type === "done") finish(() => resolve(data.results));
      // The engine is deterministic, so a real failure would repeat in the fallback. Report it.
      else if (data.type === "failed") finish(() => reject(new Error(data.message)));
    };
  });
}

/** Runs a batch in a worker if the browser allows one, and otherwise in timed chunks. */
export async function runExperiment(request: BatchRequest, options: RunOptions = {}): Promise<RunOutcome> {
  const fromWorker = await tryWorker(request, options);
  if (fromWorker) return { results: fromWorker, ranIn: "worker" };
  return { results: await runChunked(request, options), ranIn: "chunks" };
}
