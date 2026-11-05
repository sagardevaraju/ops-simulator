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

/** Exact floor of a / b for whole numbers, a at least 0 and b above 0, with no floating point quotient. */
function floorDiv(a: number, b: number): number {
  return (a - a % b) / b;
}

/** One draw per attempt on the hidden capacity stream, a uniform whole number from low to high. */
function attemptDraw(plantVersion: number, seed: number, attempt: number, lowPpm: number, highPpm: number): number {
  if (!Number.isInteger(lowPpm) || !Number.isInteger(highPpm) || lowPpm > highPpm) {
    throw new EngineError("invalid_settings", `range ${lowPpm} to ${highPpm}`);
  }
  const value = plantValue(plantVersion, seed, attempt, 0, STREAM.capacity, 0, 0);
  return lowPpm + floorDiv(value * (highPpm - lowPpm + 1), PPM);
}

/** The success form: the hidden line capacity itself, a uniform whole number from low to high. */
export function hiddenCapacityPpm(plantVersion: number, seed: number, attempt: number, lowPpm: number, highPpm: number): number {
  return attemptDraw(plantVersion, seed, attempt, lowPpm, highPpm);
}

/**
 * The plan form: the planner's signed error, the same draw over a signed range. Plant values do not
 * change, so plantVersion stays 1. An error at or below minus 1,000,000 would leave no plan figure.
 */
export function hiddenPlanErrorPpm(plantVersion: number, seed: number, attempt: number, lowPpm: number, highPpm: number): number {
  if (lowPpm < -999_999) throw new EngineError("invalid_settings", `planner's error ${lowPpm} below minus 999,999`);
  return attemptDraw(plantVersion, seed, attempt, lowPpm, highPpm);
}

/**
 * planCapacityPpm = floor(lineCapacityPpm x 1,000,000 / (1,000,000 + errorPpm)), where lineCapacityPpm
 * is the lowest successPpm / k. That ratio is not floored first, so at k above 1 this is
 * floor(successPpm x 1,000,000 / (k x (1,000,000 + errorPpm))), exact in whole numbers.
 */
export function planCapacityPpm(stations: readonly StationSettings[], errorPpm: number): number {
  if (stations.length === 0) throw new EngineError("invalid_settings", "no stations");
  let low = stations[0]!;
  for (const station of stations) if (station.successPpm * low.k < low.successPpm * station.k) low = station;
  return floorDiv(low.successPpm * PPM, low.k * (PPM + errorPpm));
}

/** floor(a x b / 1,000,000), refused if the product could lose whole number precision. */
function timesPpm(a: number, b: number, what: string): number {
  const product = a * b;
  if (!Number.isSafeInteger(product) || product < 0) throw new EngineError("invalid_settings", `${what} needs ${a} x ${b}, beyond exact whole numbers`);
  return floorDiv(product, PPM);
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
 *
 * With a capacity error, "Hidden capacity" in docs/plant_spec.md applies. Under the plan form, the
 * default, the stations stay as the scenario sets them and the planner's figure moves, by a signed
 * error drawn per attempt. Under the success form, the hidden line capacity sets every station's
 * successPpm, and the planner's figure is the scenario's own. Either way, orders arrive at
 * loadAtPlanPpm x the plan figure. A rate decision given as a share of plan, shareOfPlanPpm,
 * becomes params.releaseRatePpm.
 */
export function runSettings(
  scenario: Scenario,
  run: { seed: number; attempt: number; replication: number; shareOfPlanPpm?: number },
): RunSettings {
  const plantVersion = scenario.versions.plant;
  const form = scenario.capacityForm ?? "plan";
  let stations: StationSettings[] = scenario.stations;
  let plan = scenario.planCapacityPpm;
  let planErrorPpm: number | null = null;
  let orders = scenario.orders;
  if (scenario.capacityError) {
    const { lowPpm, highPpm } = scenario.capacityError;
    if (form === "plan") {
      planErrorPpm = hiddenPlanErrorPpm(plantVersion, run.seed, run.attempt, lowPpm, highPpm);
      plan = planCapacityPpm(stations, planErrorPpm);
    } else {
      const capacityPpm = hiddenCapacityPpm(plantVersion, run.seed, run.attempt, lowPpm, highPpm);
      stations = scenario.stations.map((station) => {
        const successPpm = capacityPpm * station.k;
        if (successPpm > PPM) throw new EngineError("invalid_settings", `success chance ${successPpm} above 1,000,000`);
        return { ...station, successPpm };
      });
    }
    if (orders.pattern !== "none") {
      const load = orders.loadAtPlanPpm;
      if (load === undefined || !Number.isInteger(load) || load < 0) {
        throw new EngineError("invalid_settings", "orders with a capacity error need a whole number loadAtPlanPpm");
      }
      orders = { ...orders, ratePpm: timesPpm(load, plan, "the order rate") };
    }
  }
  let params = scenario.params;
  if (run.shareOfPlanPpm !== undefined) {
    const share = run.shareOfPlanPpm;
    if (!Number.isInteger(share) || share < 0) throw new EngineError("invalid_settings", `share of plan ${share}`);
    params = { ...params, releaseRatePpm: timesPpm(share, plan, "the release rate") };
  }
  return {
    plantVersion,
    seed: run.seed,
    attempt: run.attempt,
    replication: run.replication,
    stations,
    breakdownWindows: scenario.breakdownWindows,
    orders,
    releasePacing: scenario.releasePacing,
    lineLength: scenario.lineLength,
    handOff: scenario.handOff,
    mode: scenario.mode,
    params,
    planCapacityPpm: plan,
    planErrorPpm,
  };
}
