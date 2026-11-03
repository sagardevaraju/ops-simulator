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
import { companionCell, isNear, isOver, needsCompanion, PPM, queueLoads, shareOf, type QueueLoads } from "./settle";
import { LEVEL_SHARE } from "./settle";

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
 * A level's state. growing: the queue keeps growing, so report its growth rate. settled: shown as a
 * figure, under every condition in src/experiments/settle.ts and summarizeCell. notSettled: neither,
 * so its level depends on the run length and is never shown as a figure.
 */
export type LevelState = "growing" | "settled" | "notSettled";
/** Rates and counts are reported as they are. Every level metric has a LevelState. */
export type MetricState = LevelState | "rate" | "count";

export type CellResult = {
  cellId: string;
  seed: number;
  attempt: number;
  replications: number;
  /** What a screen may show: rates, counts and settled levels. An unsettled level is null here. */
  metrics: Record<MetricName, Interval | null>;
  /** Every figure as measured, for checks against a record only. Never for a screen or the deck. */
  rawMetrics: Record<MetricName, Interval>;
  /** The state of every metric. */
  metricStates: Record<MetricName, MetricState>;
  /** The plant load from the plan, as in Metrics.load: the order or release rate over the lowest capacity. */
  load: number | null;
  /** Each queue's load against what serves it, in parts per million. */
  queueLoads: QueueLoads | null;
  /** Growth per round, from a least squares line over every measured round of each replication. */
  growth: { floor: Interval; backlog: Interval };
  levels: { floor: LevelState; backlog: LevelState; orders: LevelState };
  /** Why a level is not settled, in words. These never quote an unsettled level. */
  reasons: string[];
  /** The longer run near capacity, or null when none ran. factor is below 10 when the plant's round limit capped it. */
  longRun: { horizon: number; factor: number; replications: number } | null;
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
  /** The longer run for queues near capacity. On by default. Off, such a queue is never settled. */
  longRun?: boolean;
};

export type BatchProgress = { doneRuns: number; totalRuns: number; cellsDone: number };

/** RT1's bound, the default settle bound, jobs a round. */
export const SETTLE_GROWTH_MAX = 0.005;
/** Fewer replications than this never settle. At load 1.00, 5 replications called a growing floor steady in 1 of 40 seeds, 10 in none. */
export const MIN_SETTLED_REPLICATIONS = 10;
export const LONG_RUN = { factor: 10, replications: 20, maxHorizon: 1_000_000 };
/** Replications of the companion run that measures a cap's own throughput. */
export const COMPANION_REPLICATIONS = 10;
/** Breakdowns per station a run must cover, over all replications, before a level can settle. */
export const BREAKDOWN_CYCLES = 30;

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

export function longRunCell(cell: ExperimentCell): ExperimentCell {
  const horizon = Math.min(cell.horizon * LONG_RUN.factor, LONG_RUN.maxHorizon);
  const warmUp = Math.floor((cell.warmUp * horizon) / cell.horizon);
  return { ...cell, horizon, warmUp };
}

/**
 * Equivalence, not merely no difference: the whole 95% interval of the difference between the two runs
 * must lie within LEVEL_SHARE of the longer run's level. A noisy pair therefore fails, as it should.
 */
export function equivalent(base: Interval, long: Interval): boolean {
  if (base.mean === null && long.mean === null) return true;
  if (base.mean === null || long.mean === null || base.se === null || long.se === null) return false;
  const half = Z_975 * Math.sqrt(base.se * base.se + long.se * long.se);
  return Math.abs(base.mean - long.mean) + half <= shareOf(long.mean);
}

type Queue = "floor" | "backlog";
const LEVEL_OF: Record<Queue, MetricName> = { floor: "floorWip", backlog: "backlog" };
const LABEL: Record<Queue, string> = { floor: "floor", backlog: "outside backlog" };

export type SummaryOptions = {
  settleGrowthMax?: number;
  /** The longer run's replications, or null when none ran. */
  longRuns?: readonly ReplicationRun[] | null;
  longHorizon?: number;
  /** False when the caller turned the longer run off. */
  longRunAllowed?: boolean;
  /** CONWIP with orders: the cap's own throughput with work always available, parts per million. */
  capThroughputPpm?: number | null;
};

export function summarizeCell(cell: ExperimentCell, seed: number, attempt: number, runs: readonly ReplicationRun[], options: SummaryOptions = {}): CellResult {
  const bound = options.settleGrowthMax ?? SETTLE_GROWTH_MAX;
  const raw = {} as Record<MetricName, Interval>;
  for (const name of METRIC_NAMES) raw[name] = interval(runs.map((run) => run.metrics[name]));
  const load = runs[0]?.metrics.load ?? null;
  const output = toPpm(raw.throughput.mean);
  const loads = queueLoads(cell, output, options.capThroughputPpm ?? null);
  const window = cell.horizon - cell.warmUp;
  const growth = { floor: interval(runs.map((r) => r.floorSlope)), backlog: interval(runs.map((r) => r.backlogSlope)) };
  const longRuns = options.longRuns ?? null;
  const longRaw = longRuns
    ? { floorWip: interval(longRuns.map((r) => r.metrics.floorWip)), backlog: interval(longRuns.map((r) => r.metrics.backlog)), customerWait: interval(longRuns.map((r) => r.metrics.customerWait)) }
    : null;
  const longGrowth = longRuns ? { floor: interval(longRuns.map((r) => r.floorSlope)), backlog: interval(longRuns.map((r) => r.backlogSlope)) } : null;
  const longWindow = options.longHorizon ? options.longHorizon - Math.floor((cell.warmUp * options.longHorizon) / cell.horizon) : 0;
  const reasons: string[] = [];

  /** Every replication gave the same level, so its standard error is 0 and says nothing about run length. */
  const identical = (x: Interval) => x.n >= 2 && x.se === 0;
  /** Breakdown cycles per station over all replications: fewer than BREAKDOWN_CYCLES and rare outages may not have shown. */
  const thinBreakdowns = cell.stations.some((st) => st.breakdownStartPpm > 0 && (runs.length * window * st.breakdownStartPpm) / PPM < BREAKDOWN_CYCLES);
  /** A line's slope times the window, over the square root of 12, is its spread about its own mean, so it is compared with the level as the level's own error is. Two sided. */
  const drift = (g: Interval, span: number) => (Math.max(Math.abs(g.lo ?? Infinity), Math.abs(g.hi ?? Infinity)) * span) / Math.sqrt(12);

  const state = (queue: Queue): LevelState => {
    const label = LABEL[queue];
    const queueLoad = loads === null ? null : queue === "floor" ? loads.floorPpm : loads.backlogPpm;
    if (queue === "backlog" && loads !== null && loads.backlogPpm === null) return "settled"; // no outside queue at all
    if (loads === null) {
      reasons.push(`The ${label}'s load could not be judged.`);
      return "notSettled";
    }
    const g = growth[queue];
    const levelInterval = raw[LEVEL_OF[queue]];
    const share = shareOf(levelInterval.mean);
    const longLevel = longRaw ? (queue === "floor" ? longRaw.floorWip : longRaw.backlog) : null;
    const longG = longGrowth ? longGrowth[queue] : null;

    // The same in every replication: replications add nothing, so only an exactly constant level, held
    // in the longer run too, settles. A deterministic level that varies can depend on the run length far
    // past ten times, as E2b's push backlog at 0.9 and plus 10% does: 0.327, then 0.323 at ten times, 0.258 at a hundred.
    if (identical(levelInterval)) {
      const constant = g.mean === 0 && g.se === 0;
      if (constant && longLevel && longG && identical(longLevel) && longLevel.mean === levelInterval.mean && longG.mean === 0 && longG.se === 0) return "settled";
      reasons.push(
        constant
          ? `The ${label} is the same in every replication, and ${longLevel ? "a longer run did not hold it there" : "no longer run checked it"}.`
          : `The ${label} is the same in every replication but moves within the run, so more replications cannot show it has settled.`,
      );
      return "notSettled";
    }
    if (isOver(queueLoad)) {
      const rising = g.lo !== null && g.lo > 0;
      reasons.push(rising ? `The ${label} keeps growing, by ${g.mean!.toFixed(4)} jobs a round.` : `The ${label} is fed at or above the rate that serves it, so it cannot settle.`);
      return rising ? "growing" : "notSettled";
    }
    if (runs.length < MIN_SETTLED_REPLICATIONS) {
      reasons.push(`Fewer than ${MIN_SETTLED_REPLICATIONS} replications cannot show the ${label} has settled.`);
      return "notSettled";
    }
    if (thinBreakdowns) {
      reasons.push(`Random breakdowns are rare here: the run covers fewer than ${BREAKDOWN_CYCLES} breakdowns per station, so the ${label} may not have seen a long one.`);
      return "notSettled";
    }
    if (Math.max(Math.abs(g.lo ?? Infinity), Math.abs(g.hi ?? Infinity)) > bound) {
      reasons.push(`The ${label}'s growth could be as large as ${bound} jobs a round or more.`);
      return "notSettled";
    }
    if (drift(g, window) > share) {
      reasons.push(`Over the ${window} measured rounds, drift could move the ${label} by more than ${LEVEL_SHARE * 100}%.`);
      return "notSettled";
    }
    // Near capacity, a ten times longer run must show the same level.
    if (isNear(queueLoad)) {
      if (options.longRunAllowed === false || !longLevel || !longG) {
        reasons.push(`The ${label} is near capacity, and no longer run checked it.`);
        return "notSettled";
      }
      if (drift(longG, longWindow) > shareOf(longLevel.mean) || !equivalent(levelInterval, longLevel)) {
        reasons.push(`A run of ${options.longHorizon} rounds did not show the same ${label} within ${LEVEL_SHARE * 100}%.`);
        return "notSettled";
      }
    }
    return "settled";
  };
  const floor = state("floor");
  const backlog = state("backlog");
  let orders = combine(floor, backlog);
  const nearAny = loads !== null && (isNear(loads.floorPpm) || isNear(loads.backlogPpm) || identical(raw.floorWip) || identical(raw.backlog));
  if (orders === "settled" && nearAny && cell.orders.pattern !== "none" && (!longRaw || !equivalent(raw.customerWait, longRaw.customerWait))) {
    reasons.push(`Near capacity, a run of ${options.longHorizon} rounds did not show the same customer wait within ${LEVEL_SHARE * 100}%.`);
    orders = "notSettled";
  }
  if (longRuns && options.longHorizon !== undefined && options.longHorizon < cell.horizon * LONG_RUN.factor) {
    reasons.push(`The longer run was capped at ${options.longHorizon} rounds, ${(options.longHorizon / cell.horizon).toFixed(1)} times this run, by the plant's round limit.`);
  }

  const metricStates = {} as Record<MetricName, MetricState>;
  const metrics = {} as Record<MetricName, Interval | null>;
  for (const name of METRIC_NAMES) {
    if (RATES.includes(name)) metricStates[name] = "rate";
    else if (name === "jobsMeasured") metricStates[name] = "count";
    else if (FLOOR_LEVELS.includes(name)) metricStates[name] = floor;
    else if (BACKLOG_LEVELS.includes(name)) metricStates[name] = backlog;
    else if (ORDER_LEVELS.includes(name)) metricStates[name] = orders;
    else throw new Error(`no state rule for ${name}`);
    const st = metricStates[name];
    metrics[name] = st === "rate" || st === "count" || st === "settled" ? raw[name] : null;
  }

  return {
    cellId: cell.id,
    seed,
    attempt,
    replications: runs.length,
    metrics,
    rawMetrics: raw,
    metricStates,
    load,
    queueLoads: loads,
    growth,
    levels: { floor, backlog, orders },
    reasons,
    longRun: longRuns && options.longHorizon !== undefined ? { horizon: options.longHorizon, factor: options.longHorizon / cell.horizon, replications: longRuns.length } : null,
    flags: {
      loadAtOrAbove100: load !== null && load >= 1,
      utilizationAtOrAbove100: raw.utilization.mean !== null && raw.utilization.mean >= 1,
      backlogGrowing: isGrowing(meanSe(runs.map((run) => run.metrics.backlogGrowth))),
      floorGrowing: isGrowing(meanSe(runs.map((run) => run.metrics.floorGrowth))),
    },
  };
}

/** What a screen may show for a metric: the interval when it is a rate, a count or a settled level, otherwise null. */
export function shownValue(result: CellResult, name: MetricName): Interval | null {
  return result.metrics[name];
}

type Phase = "base" | "companion" | "long";

/** A measured rate as whole parts per million, 0 when there is none. */
const toPpm = (rate: number | null) => (rate !== null && Number.isFinite(rate) ? Math.round(rate * PPM) : 0);

/** A batch that can pause between replications. Both the worker and the fallback drive this one loop. */
export function createBatch(request: BatchRequest) {
  const attempt = request.attempt ?? 0;
  const first = request.firstReplication ?? 0;
  const results: CellResult[] = [];
  let totalRuns = request.cells.length * request.replications;
  let cellAt = 0;
  let phase: Phase = "base";
  let runs: ReplicationRun[] = [];
  let companion: ReplicationRun[] = [];
  let longRuns: ReplicationRun[] = [];
  let capThroughputPpm: number | null = null;
  let doneRuns = 0;
  const longCount = Math.min(request.replications, LONG_RUN.replications);
  const companionCount = Math.min(request.replications, COMPANION_REPLICATIONS);

  const finishCell = (cell: ExperimentCell, withLong: boolean) => {
    const long = withLong ? longRunCell(cell) : null;
    results.push(
      summarizeCell(cell, request.seed, attempt, runs, {
        settleGrowthMax: request.settleGrowthMax,
        longRuns: withLong ? longRuns : null,
        longHorizon: long?.horizon,
        longRunAllowed: request.longRun !== false,
        capThroughputPpm,
      }),
    );
    runs = [];
    companion = [];
    longRuns = [];
    capThroughputPpm = null;
    phase = "base";
    cellAt++;
  };

  /** After the base runs and any companion: is a longer run wanted? */
  const wantsLong = (cell: ExperimentCell): boolean => {
    if (request.longRun === false || runs.length < MIN_SETTLED_REPLICATIONS) return false;
    const output = toPpm(meanSe(runs.map((r) => r.metrics.throughput)).mean);
    const loads = queueLoads(cell, output, capThroughputPpm);
    if (!loads) return false;
    const near = (l: number | null) => isNear(l) && !isOver(l);
    // An exactly constant level is held only if the longer run holds it too.
    const constant = (name: "floorWip" | "backlog", slope: "floorSlope" | "backlogSlope") =>
      runs.every((r) => r.metrics[name] === runs[0]!.metrics[name] && r[slope] === 0);
    return near(loads.floorPpm) || near(loads.backlogPpm) || constant("floorWip", "floorSlope") || (loads.backlogPpm !== null && constant("backlog", "backlogSlope"));
  };

  const advance = (cell: ExperimentCell) => {
    if (phase === "base" && runs.length === request.replications) {
      if (needsCompanion(cell)) {
        phase = "companion";
        totalRuns += companionCount;
        return;
      }
    } else if (phase === "companion" && companion.length === companionCount) {
      capThroughputPpm = toPpm(meanSe(companion.map((r) => r.metrics.throughput)).mean);
    } else if (phase === "long") {
      if (longRuns.length === longCount) finishCell(cell, true);
      return;
    } else return;
    if (wantsLong(cell)) {
      phase = "long";
      totalRuns += longCount;
    } else finishCell(cell, false);
  };

  return {
    /** Runs for about budgetMs, and always at least one replication. Returns true when finished. */
    step(budgetMs: number, now: () => number): boolean {
      const stopAt = now() + budgetMs;
      while (cellAt < request.cells.length) {
        const cell = request.cells[cellAt]!;
        if (phase === "base") runs.push(runReplicationWithGrowth(cell, request.seed, attempt, first + runs.length));
        else if (phase === "companion") companion.push(runReplicationWithGrowth(companionCell(cell), request.seed, attempt, first + companion.length));
        else longRuns.push(runReplicationWithGrowth(longRunCell(cell), request.seed, attempt, first + longRuns.length));
        doneRuns++;
        advance(cell);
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
