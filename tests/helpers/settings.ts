import { readFileSync } from "node:fs";
import { expect } from "vitest";
import type { RunSettings, StationSettings } from "../../src/core/types";

export function station(successPpm = 1_000_000, k = 1, extra: Partial<StationSettings> = {}): StationSettings {
  return { successPpm, k, breakdownStartPpm: 0, breakdownLengthRounds: 0, ...extra };
}

/** Settings with capacity 1 and no randomness, unless a test says otherwise. */
export function settings(over: Partial<RunSettings> = {}): RunSettings {
  const lineLength = over.lineLength ?? 3;
  return {
    plantVersion: 1,
    seed: 1,
    attempt: 0,
    replication: 0,
    stations: Array.from({ length: lineLength }, () => station()),
    breakdownWindows: [],
    orders: { pattern: "none", ratePpm: 0 },
    releasePacing: "even",
    lineLength,
    handOff: "literal",
    mode: "batch",
    params: {},
    planCapacityPpm: 1_000_000,
    planErrorPpm: null,
    ...over,
  };
}

export function fixture<T>(name: string): T {
  return JSON.parse(readFileSync(new URL(`../../src/checks/fixtures/${name}`, import.meta.url), "utf8")) as T;
}

export const errorCode = (name: string) => expect.objectContaining({ code: name });
