/**
 * When a level may be called settled. A queue's level is a figure only when the queue is stable and
 * the run is long enough to show it. The rule is built on what serves each queue, not on the plant
 * alone, since a queue fed at or above its own server's rate never settles, however short of plant
 * capacity that server is:
 *
 *   outside backlog: served by push's release rate, or by the cap's own throughput under CONWIP,
 *                    which a short companion run with work always available measures. Release on
 *                    arrival leaves no backlog at all.
 *   floor:           fed at the release rate, or at the smaller of orders and the release or cap
 *                    throughput, and served by the plant's lowest capacity, downtime included.
 *
 * Loads are whole parts per million, from exact whole number arithmetic on the plan's rates, so a load
 * of 0.9 is never read as 0.8999999. A measured server rate is rounded to parts per million first.
 */
import type { ExperimentCell } from "./settings";

export const PPM = 1_000_000;
/** At or above this load a queue is near capacity, and needs the longer run to settle. Inferred. */
export const NEAR_CAPACITY_PPM = 900_000;
/** A level settles only if drift over the window could add at most this share of it, and the longer run agrees within it. Inferred. */
export const LEVEL_SHARE = 0.05;
/** Levels under one job use one job for the share, so a near empty queue needs drift under 0.05 jobs. */
export const LEVEL_FLOOR = 1;

/** A station's capacity as an exact fraction in parts per million: (p / k) x (1 - q) / (1 - q + q L). */
function capacityFraction(station: ExperimentCell["stations"][number]): [bigint, bigint] {
  const p = BigInt(station.successPpm);
  const k = BigInt(station.k);
  const q = BigInt(station.breakdownStartPpm);
  const length = BigInt(station.breakdownLengthRounds);
  if (q === 0n || length === 0n) return [p, k];
  const big = BigInt(PPM);
  return [p * (big - q), k * (big - q + q * length)];
}

/** The lowest station capacity, as a fraction in parts per million. */
export function lineCapacityFraction(cell: ExperimentCell): [bigint, bigint] {
  let low = capacityFraction(cell.stations[0]!);
  for (const station of cell.stations) {
    const [n, d] = capacityFraction(station);
    if (n * low[1] < low[0] * d) low = [n, d];
  }
  return low;
}

/** floor(ratePpm x 1,000,000 / server), with the server a fraction in parts per million. Infinity when the server is 0. */
export function loadPpm(ratePpm: number, server: [bigint, bigint]): number {
  if (server[0] === 0n) return ratePpm > 0 ? Number.POSITIVE_INFINITY : 0;
  return Number((BigInt(ratePpm) * BigInt(PPM) * server[1]) / server[0]);
}

export type QueueLoads = {
  /** Null when the cell has no outside backlog: no order stream, or release on arrival. */
  backlogPpm: number | null;
  floorPpm: number;
  /** What served the backlog, in parts per million, for the screen. */
  backlogServerPpm: number | null;
};

/**
 * Loads on both queues. capThroughputPpm is CONWIP's own throughput with work always available,
 * measured by the companion run. Without it, CONWIP with orders cannot be judged, so null asks for one.
 */
export function queueLoads(cell: ExperimentCell, measuredOutputPpm: number, capThroughputPpm: number | null): QueueLoads | null {
  const capacity = lineCapacityFraction(cell);
  const hasOrders = cell.orders.pattern !== "none";
  const orders = cell.orders.ratePpm;
  const params = cell.params;
  if (cell.method === "push") {
    if (params.onArrival === 1) return { backlogPpm: null, floorPpm: loadPpm(orders, capacity), backlogServerPpm: null };
    const release = params.releaseRatePpm as number;
    if (!hasOrders) return { backlogPpm: null, floorPpm: loadPpm(release, capacity), backlogServerPpm: null };
    return { backlogPpm: loadPpm(orders, [BigInt(release), 1n]), floorPpm: loadPpm(Math.min(orders, release), capacity), backlogServerPpm: release };
  }
  // CONWIP: the floor never holds more than the cap, and it is fed at what the cap lets through.
  if (!hasOrders) return { backlogPpm: null, floorPpm: loadPpm(measuredOutputPpm, capacity), backlogServerPpm: null };
  if (capThroughputPpm === null) return null;
  return {
    backlogPpm: loadPpm(orders, [BigInt(capThroughputPpm), 1n]),
    floorPpm: loadPpm(Math.min(orders, capThroughputPpm), capacity),
    backlogServerPpm: capThroughputPpm,
  };
}

/** A CONWIP cell with orders needs its cap's throughput measured with work always available. */
export function needsCompanion(cell: ExperimentCell): boolean {
  return cell.method === "conwip" && cell.orders.pattern !== "none";
}

export function companionCell(cell: ExperimentCell): ExperimentCell {
  return { ...cell, id: `${cell.id} with work always available`, orders: { pattern: "none", ratePpm: 0 } };
}

export const isNear = (load: number | null) => load !== null && load >= NEAR_CAPACITY_PPM;
export const isOver = (load: number | null) => load !== null && load >= PPM;

/** The share of a level, with LEVEL_FLOOR for near empty queues. */
export const shareOf = (level: number | null) => LEVEL_SHARE * Math.max(Math.abs(level ?? 0), LEVEL_FLOOR);
