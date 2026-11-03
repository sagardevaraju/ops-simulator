/**
 * Item 42's cross check against probe/results/gate_model.json, on 5 cells chosen and committed in
 * fixtures/cross_check_choice.json before any run. Nothing here may be changed to make it pass.
 */
import { runBatch, type CellResult, type MetricName } from "../experiments/runner";
import type { Params } from "../core/types";
import type { ExperimentCell } from "../experiments/settings";
import cellFile from "./fixtures/cross_check_cells.json";
import choice from "./fixtures/cross_check_choice.json";
import { fmt, type CaseResult, type Check } from "./types";

type Summary = { mean: number | null; se: number | null; n: number };
type RecordedCell = {
  cell: string; seed: number; replications: number; method: string; stations: number; handOff: "literal" | "none";
  successPpm: number[]; k: number[]; cards: number | null; orders: { pattern: "none" | "steady" | "random"; ratePpm: number };
  releaseRatePpm: number | null; releasePacing: "even" | "random"; horizon: number; warmUp: number;
  metrics: Record<string, Summary>;
  flags: { backlog_growing: boolean; floor_growing: boolean };
};
const recorded = cellFile as unknown as { cells: RecordedCell[]; commit: string };

const NAMES: Record<string, MetricName> = {
  throughput: "throughput",
  floor_wip: "floorWip",
  floor_cycle_time: "floorCycleTime",
  customer_wait: "customerWait",
  backlog_growth: "backlogGrowth",
  floor_growth: "floorGrowth",
};

export function crossCheckCell(rec: RecordedCell): ExperimentCell {
  const params: Params =
    rec.method === "conwip" ? { cards: rec.cards! } : rec.method === "arrival" ? { onArrival: 1, releaseRatePpm: 0 } : { onArrival: 0, releaseRatePpm: rec.releaseRatePpm! };
  return {
    id: rec.cell,
    label: rec.cell,
    factors: {},
    method: rec.method === "conwip" ? "conwip" : "push",
    params,
    handOff: rec.handOff,
    lineLength: rec.stations,
    stations: rec.successPpm.map((successPpm, i) => ({ successPpm, k: rec.k[i]!, breakdownStartPpm: 0, breakdownLengthRounds: 0 })),
    orders: rec.orders,
    releasePacing: rec.releasePacing,
    planCapacityPpm: 0,
    horizon: rec.horizon,
    warmUp: rec.warmUp,
  };
}

export type CrossRow = {
  cell: string;
  metric: string;
  recordMean: number | null;
  recordSe: number | null;
  /** On the fresh seed. */
  tsMean: number | null;
  tsSe: number | null;
  difference: number | null;
  lo: number | null;
  hi: number | null;
  includesZero: boolean;
  /** On the record's own seed, where the keys give the same plant values. */
  sameSeedMean: number | null;
  sameSeedExact: boolean;
};

export type CrossCheckOutcome = { rows: CrossRow[]; flags: { cell: string; record: string; sameSeed: string; agree: boolean }[] };

/** The two batches: the fresh seed, and the record's own seed. */
export function runCrossCheckBatches(): { fresh: CellResult[]; same: CellResult[] } {
  const cells = recorded.cells.map(crossCheckCell);
  return {
    fresh: runBatch({ cells, seed: choice.freshSeed, replications: choice.replications }),
    same: runBatch({ cells, seed: choice.recordSeed, replications: choice.replications }),
  };
}

export function runCrossCheck(): CrossCheckOutcome {
  const { fresh, same } = runCrossCheckBatches();
  return compare(fresh, same);
}

/** Pure, so it can be checked on made up numbers. */
export function compare(fresh: readonly CellResult[], same: readonly CellResult[]): CrossCheckOutcome {
  const rows: CrossRow[] = [];
  const flags: CrossCheckOutcome["flags"] = [];
  recorded.cells.forEach((rec, i) => {
    const a = fresh[i]!;
    const b = same[i]!;
    for (const name of [...choice.metrics, "backlog_growth", "floor_growth"]) {
      const r = rec.metrics[name]!;
      const t = a.rawMetrics[NAMES[name]!];
      const s = b.rawMetrics[NAMES[name]!];
      const decides = choice.metrics.includes(name);
      let difference: number | null = null;
      let lo: number | null = null;
      let hi: number | null = null;
      if (decides && r.mean !== null && t.mean !== null && r.se !== null && t.se !== null) {
        difference = t.mean - r.mean;
        const half = choice.zCritical * Math.sqrt(t.se * t.se + r.se * r.se);
        lo = difference - half;
        hi = difference + half;
      }
      const bothMissing = r.mean === null && t.mean === null;
      rows.push({
        cell: rec.cell,
        metric: name,
        recordMean: r.mean,
        recordSe: r.se,
        tsMean: t.mean,
        tsSe: t.se,
        difference,
        lo,
        hi,
        includesZero: !decides || bothMissing || (lo !== null && hi !== null && lo <= 0 && hi >= 0),
        sameSeedMean: s.mean,
        sameSeedExact: (r.mean === null && s.mean === null) || (r.mean !== null && s.mean !== null && Math.abs(r.mean - s.mean) <= 1e-9),
      });
    }
    const recordFlags = `backlog ${rec.flags.backlog_growing ? "grows" : "steady"}, floor ${rec.flags.floor_growing ? "grows" : "steady"}`;
    const ourFlags = `backlog ${b.flags.backlogGrowing ? "grows" : "steady"}, floor ${b.flags.floorGrowing ? "grows" : "steady"}`;
    flags.push({ cell: rec.cell, record: recordFlags, sameSeed: ourFlags, agree: recordFlags === ourFlags });
  });
  return { rows, flags };
}

export function crossCheckCases(outcome: CrossCheckOutcome): CaseResult[] {
  const out: CaseResult[] = [];
  for (const row of outcome.rows) {
    const short = row.cell.split("|").slice(0, 2).join(" ");
    if (choice.metrics.includes(row.metric)) {
      out.push({
        name: `${short}, ${row.metric}, fresh seed ${choice.freshSeed}`,
        expected: "99% interval of the difference includes 0",
        actual: row.difference === null ? "no value" : `${fmt(row.difference, 5)} from ${fmt(row.lo, 5)} to ${fmt(row.hi, 5)}`,
        pass: row.includesZero,
      });
    }
    out.push({
      name: `${short}, ${row.metric}, record seed ${choice.recordSeed}`,
      expected: `${fmt(row.recordMean, 6)} exactly`,
      actual: fmt(row.sameSeedMean, 6),
      pass: row.sameSeedExact,
    });
  }
  for (const flag of outcome.flags) {
    out.push({ name: `${flag.cell.split("|").slice(0, 2).join(" ")}, growth flags`, expected: flag.record, actual: flag.sameSeed, pass: flag.agree });
  }
  return out;
}

export const crossCheck: Check = {
  id: "cross-check",
  group: "Python gate model",
  title: "The engine against the recorded gate results, on 5 cells chosen before any run",
  evidence: "Python gate model, which the TypeScript was built to match, so shared errors cannot show",
  tier: "slow",
  checkedBySagar: false,
  note: `${choice.rule} Recorded at commit ${recorded.commit}. The TypeScript was built to match the gate model, so this shows the two agree and the record reproduces, not that either is right. The independent checks are the chains derived by hand.`,
  run: () => crossCheckCases(runCrossCheck()),
};
