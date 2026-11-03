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

/**
 * A level's state. growing: the queue keeps growing, so report its growth rate. settled: the upper end
 * of its growth interval is below the settle bound, with enough replications, a load below 100%, and,
 * near capacity, a ten times longer run that agrees. notSettled: neither, so its level depends on the
 * run length and is never shown as a stable figure.
 */
export type LevelState = "growing" | "settled" | "notSettled";
/** Rates and counts are reported as they are. Every level metric has a LevelState. */
export type MetricState = LevelState | "rate" | "count";

export type CellResult = {
  cellId: string;
  seed: number;
  attempt: number;
  replications: number;
  metrics: Record<MetricName, Interval>;
  /** The state of every metric, so a screen never shows an unsettled level as a figure. */
  metricStates: Record<MetricName, MetricState>;
  /** From the plan: the order or release rate over the lowest capacity. Null when no rate applies. */
  load: number | null;
  /** Growth per round, from a least squares line over every measured round of each replication. */
  growth: { floor: Interval; backlog: Interval };
  levels: { floor: LevelState; backlog: LevelState; orders: LevelState };
  /** Why a level is not settled, in words, for the screen and the deck. */
  reasons: string[];
  /** The longer run near capacity, or null when none ran. */
  longRun: { horizon: number; replications: number; floorWip: Interval; backlog: Interval; customerWait: Interval } | null;
  /**
   * The gate's own flags, first and last measured round and the across replication test of
   * probe/gate_model.py, kept so the cross check compares like with like. Screens use levels.
   */
  flags: {
    loadAtOrAbove100: boolean;
    utilizationAtOrAbove100: boolean;
    backlogGrowing: boolean;
    floorGrowing: boolean;
  };
};

export type BatchRequest = {
  cells: readonly ExperimentCell[];
  seed: number;
  replications: number;
  attempt?: number;
  /** Replication i uses key replication firstReplication + i. */
  firstReplication?: number;
  /** Jobs a round. The decision game's decision.settleGrowthMax, RT1's 0.005, by default. */
  settleGrowthMax?: number;
  /** The longer run for cells near capacity. On by default. */
  longRun?: boolean;
};

export type BatchProgress = { doneRuns: number; totalRuns: number; cellsDone: number };

/** RT1's bound, the default settle bound, jobs a round. */
export const SETTLE_GROWTH_MAX = 0.005;
/** Fewer replications than this never settle. At load 1.00, 5 replications called a growing floor steady in 1 of 40 seeds, 10 in none. */
export const MIN_SETTLED_REPLICATIONS = 10;
/** Load or utilization at or above this counts as near capacity, inferred. */
export const NEAR_CAPACITY = 0.9;
export const LONG_RUN = { factor: 10, replications: 20, maxHorizon: 1_000_000 };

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

/** One replication's metrics, with the slope of each queue over the measured window. */
export type ReplicationRun = { metrics: Metrics; floorSlope: number; backlogSlope: number };

/**
 * Least squares slope of a level against the round, over every measured round, kept as running sums
 * so nothing is stored. Rounds are centred on the window's middle so the sums stay small.
 */
function slopeTracker(warmUp: number, horizon: number) {
  const middle = (warmUp + 1 + horizon) / 2;
  let n = 0;
  let st = 0;
  let stt = 0;
  const sy = [0, 0];
  const sty = [0, 0];
  return {
    add(round: number, floor: number, backlog: number) {
      const t = round - middle;
      n++;
      st += t;
      stt += t * t;
      sy[0]! += floor;
      sy[1]! += backlog;
      sty[0]! += t * floor;
      sty[1]! += t * backlog;
    },
    slopes(): [number, number] {
      const denominator = n * stt - st * st;
      if (n < 2 || denominator === 0) return [0, 0];
      return [(n * sty[0]! - st * sy[0]!) / denominator, (n * sty[1]! - st * sy[1]!) / denominator];
    },
  };
}

/** One replication. The engine is called directly, so the course check's 200,000 rounds are allowed. */
export function runReplicationWithGrowth(cell: ExperimentCell, seed: number, attempt: number, replication: number): ReplicationRun {
  const tracker = slopeTracker(cell.warmUp, cell.horizon);
  const { metrics } = runGame(moduleOf(cell), cellRunSettings(cell, seed, attempt, replication), {
    horizon: cell.horizon,
    warmUp: cell.warmUp,
    emit: noEmit,
    sink: {
      shipped() {},
      endRound(state) {
        if (state.round > cell.warmUp) tracker.add(state.round, state.nextJobId - 1 - state.shipped, state.backlog ? state.backlog.length : 0);
      },
    },
  });
  const [floorSlope, backlogSlope] = tracker.slopes();
  return { metrics, floorSlope, backlogSlope };
}

export function runReplication(cell: ExperimentCell, seed: number, attempt: number, replication: number): Metrics {
  return runReplicationWithGrowth(cell, seed, attempt, replication).metrics;
}

const RATES: readonly MetricName[] = ["throughput", "utilization", "backlogGrowth", "floorGrowth"];
const FLOOR_LEVELS: readonly MetricName[] = ["floorWip", "floorCycleTime", "littleWip"];
const BACKLOG_LEVELS: readonly MetricName[] = ["backlog", "heldFraction"];
const ORDER_LEVELS: readonly MetricName[] = ["customerWait", "openOrders", "unfinishedOrders", "unfinishedAgeMean", "unfinishedAgeMax", "littleTotal"];

function combine(a: LevelState, b: LevelState): LevelState {
  if (a === "growing" || b === "growing") return "growing";
  return a === "settled" && b === "settled" ? "settled" : "notSettled";
}

/** True when the cell should get the longer run: load, or measured utilization, near capacity. */
export function nearCapacity(load: number | null, utilization: number | null): boolean {
  return (load !== null && load >= NEAR_CAPACITY) || (utilization !== null && utilization >= NEAR_CAPACITY);
}

export function longRunCell(cell: ExperimentCell): ExperimentCell {
  const horizon = Math.min(cell.horizon * LONG_RUN.factor, LONG_RUN.maxHorizon);
  const warmUp = Math.floor((cell.warmUp * horizon) / cell.horizon);
  return { ...cell, horizon, warmUp };
}

function agrees(a: Interval, b: Interval): boolean {
  if (a.mean === null && b.mean === null) return true;
  if (a.mean === null || b.mean === null || a.se === null || b.se === null) return false;
  return Math.abs(a.mean - b.mean) <= Z_975 * Math.sqrt(a.se * a.se + b.se * b.se);
}

export function summarizeCell(
  cell: ExperimentCell,
  seed: number,
  attempt: number,
  runs: readonly ReplicationRun[],
  options: { settleGrowthMax?: number; longRuns?: readonly ReplicationRun[] | null; longHorizon?: number } = {},
): CellResult {
  const bound = options.settleGrowthMax ?? SETTLE_GROWTH_MAX;
  const metrics = {} as Record<MetricName, Interval>;
  for (const name of METRIC_NAMES) metrics[name] = interval(runs.map((run) => run.metrics[name]));
  const load = runs[0]?.metrics.load ?? null;
  const utilization = metrics.utilization.mean;
  const hasOrders = cell.orders.pattern !== "none";
  const loadAtOrAbove100 = load !== null && load >= 1;
  const growth = { floor: interval(runs.map((r) => r.floorSlope)), backlog: interval(runs.map((r) => r.backlogSlope)) };
  const reasons: string[] = [];

  const longRuns = options.longRuns ?? null;
  const long = longRuns
    ? {
        horizon: options.longHorizon ?? 0,
        replications: longRuns.length,
        floorWip: interval(longRuns.map((r) => r.metrics.floorWip)),
        backlog: interval(longRuns.map((r) => r.metrics.backlog)),
        customerWait: interval(longRuns.map((r) => r.metrics.customerWait)),
      }
    : null;
  const longGrowth = longRuns ? { floor: interval(longRuns.map((r) => r.floorSlope)), backlog: interval(longRuns.map((r) => r.backlogSlope)) } : null;

  const state = (which: "floor" | "backlog"): LevelState => {
    if (which === "backlog" && !hasOrders) return "settled"; // no order stream, so no outside queue at all
    const g = growth[which];
    const label = which === "floor" ? "floor" : "outside backlog";
    if (isGrowing({ mean: g.mean ?? Number.NaN, se: g.se ?? Number.NaN, n: g.n })) {
      reasons.push(`The ${label} keeps growing, by ${g.mean!.toFixed(4)} jobs a round.`);
      return "growing";
    }
    if (loadAtOrAbove100) {
      reasons.push(`Load is at or above 100%, so the ${label} cannot settle.`);
      return "notSettled";
    }
    if (runs.length < MIN_SETTLED_REPLICATIONS) {
      reasons.push(`Fewer than ${MIN_SETTLED_REPLICATIONS} replications cannot show the ${label} has settled.`);
      return "notSettled";
    }
    const upper = g.hi ?? Number.POSITIVE_INFINITY;
    if (upper > bound) {
      reasons.push(`The ${label}'s growth could be as high as ${upper.toFixed(4)} jobs a round, above ${bound}.`);
      return "notSettled";
    }
    if (long && longGrowth) {
      const level = which === "floor" ? "floorWip" : "backlog";
      const longUpper = longGrowth[which].hi ?? Number.POSITIVE_INFINITY;
      if (longUpper > bound || !agrees(metrics[level], long[level])) {
        reasons.push(`Near capacity, a run of ${long.horizon} rounds moves the ${label} from ${metrics[level].mean?.toFixed(2)} to ${long[level].mean?.toFixed(2)}, so it has not settled.`);
        return "notSettled";
      }
    }
    return "settled";
  };
  const floor = state("floor");
  const backlog = state("backlog");
  let orders = combine(floor, backlog);
  if (orders === "settled" && long && hasOrders && !agrees(metrics.customerWait, long.customerWait)) {
    reasons.push(`Near capacity, a run of ${long.horizon} rounds moves customer wait from ${metrics.customerWait.mean?.toFixed(2)} to ${long.customerWait.mean?.toFixed(2)}.`);
    orders = "notSettled";
  }

  const metricStates = {} as Record<MetricName, MetricState>;
  for (const name of METRIC_NAMES) {
    if (RATES.includes(name)) metricStates[name] = "rate";
    else if (name === "jobsMeasured") metricStates[name] = "count";
    else if (FLOOR_LEVELS.includes(name)) metricStates[name] = floor;
    else if (BACKLOG_LEVELS.includes(name)) metricStates[name] = backlog;
    else if (ORDER_LEVELS.includes(name)) metricStates[name] = orders;
    else throw new Error(`no state rule for ${name}`);
  }

  return {
    cellId: cell.id,
    seed,
    attempt,
    replications: runs.length,
    metrics,
    metricStates,
    load,
    growth,
    levels: { floor, backlog, orders },
    reasons,
    longRun: long,
    flags: {
      loadAtOrAbove100,
      utilizationAtOrAbove100: utilization !== null && utilization >= 1,
      backlogGrowing: isGrowing(meanSe(runs.map((run) => run.metrics.backlogGrowth))),
      floorGrowing: isGrowing(meanSe(runs.map((run) => run.metrics.floorGrowth))),
    },
  };
}

/** What a screen may show for a metric: the interval when it is a rate, a count or a settled level, otherwise null. */
export function shownValue(result: CellResult, name: MetricName): Interval | null {
  const state = result.metricStates[name];
  return state === "rate" || state === "count" || state === "settled" ? result.metrics[name] : null;
}

/** A batch that can pause between replications. Both the worker and the fallback drive this one loop. */
export function createBatch(request: BatchRequest) {
  const attempt = request.attempt ?? 0;
  const first = request.firstReplication ?? 0;
  const results: CellResult[] = [];
  let totalRuns = request.cells.length * request.replications;
  let cellAt = 0;
  let runs: ReplicationRun[] = [];
  let longRuns: ReplicationRun[] | null = null;
  let longCell: ExperimentCell | null = null;
  let doneRuns = 0;

  const finishCell = (cell: ExperimentCell) => {
    results.push(summarizeCell(cell, request.seed, attempt, runs, { settleGrowthMax: request.settleGrowthMax, longRuns, longHorizon: longCell?.horizon }));
    runs = [];
    longRuns = null;
    longCell = null;
    cellAt++;
  };

  return {
    /** Runs for about budgetMs, and always at least one replication. Returns true when finished. */
    step(budgetMs: number, now: () => number): boolean {
      const stopAt = now() + budgetMs;
      while (cellAt < request.cells.length) {
        const cell = request.cells[cellAt]!;
        if (longRuns && longCell) {
          longRuns.push(runReplicationWithGrowth(longCell, request.seed, attempt, first + longRuns.length));
          doneRuns++;
          if (longRuns.length === Math.min(request.replications, LONG_RUN.replications)) finishCell(cell);
        } else {
          runs.push(runReplicationWithGrowth(cell, request.seed, attempt, first + runs.length));
          doneRuns++;
          if (runs.length === request.replications) {
            const utilization = meanSe(runs.map((run) => run.metrics.utilization)).mean;
            const load = runs[0]!.metrics.load;
            const wantLong = request.longRun !== false && runs.length >= MIN_SETTLED_REPLICATIONS && !(load !== null && load >= 1) && nearCapacity(load, utilization);
            if (wantLong) {
              longCell = longRunCell(cell);
              longRuns = [];
              totalRuns += Math.min(request.replications, LONG_RUN.replications);
            } else finishCell(cell);
          }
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
