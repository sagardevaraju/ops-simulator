/**
 * The plant function, docs/plant_spec.md. A plant is a seed plus settings. Values are computed
 * when needed and never stored, so a longer horizon leaves earlier values unchanged.
 */
import { EngineError } from "./errors";
import { murmur3Words } from "./rng";
import type { RunSettings, Scenario, StationSettings } from "./types";

export const PLANT_VERSION = 1;
export const PPM = 1_000_000;
export const MAX_SEED = 4_294_967_295;

export const STREAM = { service: 0, breakdown: 1, orders: 2, capacity: 3, release: 4 } as const;

function inRange(name: string, value: number, low: number, high: number): void {
  if (!Number.isInteger(value) || value < low || value > high) {
    throw new EngineError("plant_index_out_of_range", `${name} ${value}, allowed ${low} to ${high}`);
  }
}

/**
 * value = MurmurHash3_x86_32(key, hashSeed = 0) mod 1,000,000. Round here is the key's round,
 * which is the game round minus 1. The stream table limits station and round per stream, and
 * hidden capacity forces replication to 0, so intervals hold capacity fixed.
 */
export function plantValue(
  plantVersion: number,
  seed: number,
  attempt: number,
  replication: number,
  stream: number,
  station: number,
  round: number,
): number {
  inRange("plantVersion", plantVersion, 1, 65_535);
  inRange("seed", seed, 0, MAX_SEED);
  inRange("attempt", attempt, 0, 9_999);
  inRange("replication", replication, 0, 9_999);
  inRange("stream", stream, 0, 4);
  inRange("round", round, 0, PPM);
  const perStation = stream === STREAM.service || stream === STREAM.breakdown;
  inRange("station", station, perStation ? 1 : 0, perStation ? 10 : 0);
  if (stream === STREAM.capacity) inRange("round", round, 0, 0);
  const rep = stream === STREAM.capacity ? 0 : replication;
  return murmur3Words([plantVersion, seed, attempt, rep, stream, station, round]) % PPM;
}

/** Leading zeros are dropped, so 007 and 7 are one seed. */
export function normalizeSeed(entry: string | number): number {
  const text = typeof entry === "number" ? String(entry) : entry.trim();
  if (!/^[0-9]+$/.test(text)) throw new EngineError("plant_index_out_of_range", `seed ${text}`);
  const digits = text.replace(/^0+(?=[0-9])/, "");
  if (digits.length > 10) throw new EngineError("plant_index_out_of_range", `seed ${text}`);
  const seed = Number(digits);
  inRange("seed", seed, 0, MAX_SEED);
  return seed;
}

/** One figure per attempt, a uniform whole number from low to high. The product stays below 2^53. */
export function hiddenCapacityPpm(
  plantVersion: number,
  seed: number,
  attempt: number,
  lowPpm: number,
  highPpm: number,
): number {
  const value = plantValue(plantVersion, seed, attempt, 0, STREAM.capacity, 0, 0);
  const scaled = value * (highPpm - lowPpm + 1);
  return lowPpm + (scaled - scaled % PPM) / PPM;
}

/** One round's plant values, by game round. Each is computed only when asked for. */
export type PlantDraws = {
  round: number;
  service(station: number): number;
  breakdown(station: number): number;
  orders(): number;
  release(): number;
};

type DrawKey = { plantVersion: number; seed: number; attempt: number; replication: number };

export function plantDraws(key: DrawKey, gameRound: number): PlantDraws {
  const { plantVersion, seed, attempt, replication } = key;
  const round = gameRound - 1;
  return {
    round: gameRound,
    service: (station) => plantValue(plantVersion, seed, attempt, replication, STREAM.service, station, round),
    breakdown: (station) => plantValue(plantVersion, seed, attempt, replication, STREAM.breakdown, station, round),
    orders: () => plantValue(plantVersion, seed, attempt, replication, STREAM.orders, 0, round),
    release: () => plantValue(plantVersion, seed, attempt, replication, STREAM.release, 0, round),
  };
}

/**
 * Settings for one run of a scenario. The caller passes the seed that applies, since hand play,
 * solo decisions and a session's secret attempt seeds each come from a different place.
 * With a capacity error, the line's hidden figure sets every station.
 */
export function runSettings(
  scenario: Scenario,
  run: { seed: number; attempt: number; replication: number },
): RunSettings {
  const plantVersion = scenario.versions.plant;
  let stations: StationSettings[] = scenario.stations;
  if (scenario.capacityError) {
    const { lowPpm, highPpm } = scenario.capacityError;
    const capacityPpm = hiddenCapacityPpm(plantVersion, run.seed, run.attempt, lowPpm, highPpm);
    stations = scenario.stations.map((station) => {
      const successPpm = capacityPpm * station.k;
      if (successPpm > PPM) throw new EngineError("invalid_settings", `success chance ${successPpm} above 1,000,000`);
      return { ...station, successPpm };
    });
  }
  return {
    plantVersion,
    seed: run.seed,
    attempt: run.attempt,
    replication: run.replication,
    stations,
    breakdownWindows: scenario.breakdownWindows,
    orders: scenario.orders,
    releasePacing: scenario.releasePacing,
    lineLength: scenario.lineLength,
    handOff: scenario.handOff,
    mode: scenario.mode,
    params: scenario.params,
  };
}
