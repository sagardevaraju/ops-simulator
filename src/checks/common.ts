/** Small pieces the checks share. */
import { runGame } from "../core/engine";
import { plainStation } from "../core/scenario";
import { meanSe } from "../core/stats";
import type { HandOff, Metrics, Module, Orders, Params, ReleasePacing, RunSettings, StationSettings } from "../core/types";

export function line(n: number, successPpm = 1_000_000, k = 1): StationSettings[] {
  return Array.from({ length: n }, () => plainStation(successPpm, k));
}

export function runOf(over: Partial<RunSettings> & { params: Params }): RunSettings {
  const lineLength = over.lineLength ?? 3;
  return {
    plantVersion: 1,
    seed: 1,
    attempt: 0,
    replication: 0,
    stations: line(lineLength),
    breakdownWindows: [],
    orders: { pattern: "none", ratePpm: 0 } as Orders,
    releasePacing: "even" as ReleasePacing,
    lineLength,
    handOff: "literal" as HandOff,
    mode: "batch",
    planCapacityPpm: 1_000_000,
    planErrorPpm: null,
    ...over,
  };
}

export function replicate(module: Module, base: RunSettings, reps: number, run: { horizon: number; warmUp: number }): Metrics[] {
  const out: Metrics[] = [];
  for (let replication = 0; replication < reps; replication++) out.push(runGame(module, { ...base, replication }, run).metrics);
  return out;
}

/** Mean and standard error of one metric over replications. */
export function over(runs: readonly Metrics[], pick: (m: Metrics) => number | null) {
  return meanSe(runs.map(pick));
}

/**
 * Raw time from release, with three stations at k / p each: literal adds one round per station,
 * since a released job waits a round and each handoff waits a round. At p = 1 this is 6 and 3.
 */
export function t0(handOff: HandOff, lineLength: number, p: number, k: number): number {
  const service = (lineLength * k) / p;
  return handOff === "literal" ? service + lineLength : service;
}

/** Stochastic limit: within 3.5 standard errors. Set before the first run, not to be loosened. */
export const SE_LIMIT = 3.5;
