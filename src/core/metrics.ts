/**
 * Measured results, from "Metrics and their boundaries" in the design. These stay out of the
 * hash, so ordinary numbers are fine. Conventions match probe/gate_model.py: game rounds
 * warmUp + 1 to horizon are measured, levels are sampled at the end of each round, and cycle
 * time and wait are averaged over jobs that ship in that window.
 */
import type { Job, Metrics, RunSettings, State } from "./types";
import { PPM } from "./plant";

/** Above this many jobs per round, a single run calls a queue growing, as gate_model.py does. */
const GROWTH_LIMIT = 1e-3;

export type MetricsSink = {
  shipped(job: Job, round: number): void;
  endRound(state: State): void;
};

export type MetricsCollector = MetricsSink & { finish(state: State): Metrics };

/**
 * Capacity including random downtime: (p / k) x (1 - q) / (1 - q + q x L).
 * Admin windows and presses are one off events, so they are not part of the long run figure.
 */
export function stationCapacity(station: RunSettings["stations"][number]): number {
  const base = station.successPpm / PPM / station.k;
  const q = station.breakdownStartPpm / PPM;
  // An outage of no rounds never stops the station, and q = 1 with L = 0 would otherwise be 0 / 0.
  if (q === 0 || station.breakdownLengthRounds === 0) return base;
  const up = 1 - q;
  return (base * up) / (up + q * station.breakdownLengthRounds);
}

function releaseRate(settings: RunSettings): number | null {
  if (settings.orders.pattern !== "none") return settings.orders.ratePpm / PPM;
  const rate = settings.params.releaseRatePpm;
  if (settings.params.onArrival === 1 || typeof rate !== "number") return null;
  return rate / PPM;
}

export function createMetrics(settings: RunSettings, warmUp: number): MetricsCollector {
  const hasOrders = settings.orders.pattern !== "none";
  let rounds = 0;
  let measured = 0;
  let shippedInWindow = 0;
  let sumCycle = 0;
  let sumWait = 0;
  let sumFloor = 0;
  let sumBacklog = 0;
  let heldRounds = 0;
  let firstFloor = 0;
  let firstBacklog = 0;
  let lastFloor = 0;
  let lastBacklog = 0;
  let lastRound = 0;

  return {
    shipped(job, round) {
      if (round <= warmUp) return;
      shippedInWindow++;
      sumCycle += round - job.released;
      sumWait += round - job.arrival;
    },

    endRound(state) {
      rounds++;
      lastRound = state.round;
      lastFloor = state.nextJobId - 1 - state.shipped;
      lastBacklog = state.backlog ? state.backlog.length : 0;
      if (state.round <= warmUp) return;
      if (measured === 0) {
        firstFloor = lastFloor;
        firstBacklog = lastBacklog;
      }
      measured++;
      sumFloor += lastFloor;
      sumBacklog += lastBacklog;
      if (lastBacklog > 0) heldRounds++;
    },

    finish(state) {
      const span = Math.max(measured - 1, 1);
      const throughput = measured > 0 ? shippedInWindow / measured : 0;
      const floorWip = measured > 0 ? sumFloor / measured : 0;
      const backlog = measured > 0 ? sumBacklog / measured : 0;
      const floorCycleTime = shippedInWindow > 0 ? sumCycle / shippedInWindow : null;
      const customerWait = hasOrders && shippedInWindow > 0 ? sumWait / shippedInWindow : null;
      const backlogGrowth = (lastBacklog - firstBacklog) / span;
      const floorGrowth = (lastFloor - firstFloor) / span;
      const minCapacity = Math.min(...settings.stations.map(stationCapacity));
      const utilization = minCapacity > 0 ? throughput / minCapacity : null;
      const rate = releaseRate(settings);
      let load: number | null = null;
      if (rate !== null) load = minCapacity > 0 ? rate / minCapacity : rate > 0 ? Infinity : 0;

      let unfinishedOrders = lastFloor;
      let unfinishedAgeMean: number | null = null;
      let unfinishedAgeMax: number | null = null;
      if (hasOrders) {
        const ages = [...(state.backlog ?? []), ...Object.values(state.jobs).map((job) => job.arrival)].map(
          (arrival) => lastRound - arrival,
        );
        unfinishedOrders = ages.length;
        unfinishedAgeMean = ages.length > 0 ? ages.reduce((sum, age) => sum + age, 0) / ages.length : 0;
        unfinishedAgeMax = ages.reduce((most, age) => Math.max(most, age), 0);
      }

      return {
        rounds,
        throughput,
        floorWip,
        backlog,
        openOrders: backlog + floorWip,
        floorCycleTime,
        customerWait,
        jobsMeasured: shippedInWindow,
        unfinishedOrders,
        unfinishedAgeMean,
        unfinishedAgeMax,
        backlogGrowth,
        floorGrowth,
        heldFraction: hasOrders && measured > 0 ? heldRounds / measured : null,
        minCapacity,
        utilization,
        load,
        littleWip: floorCycleTime === null ? null : throughput * floorCycleTime,
        littleTotal: customerWait === null ? null : throughput * customerWait,
        flags: {
          utilizationAtOrAbove100: utilization !== null && utilization >= 1,
          loadAtOrAbove100: load !== null && load >= 1,
          backlogGrowing: backlogGrowth > GROWTH_LIMIT,
          floorGrowing: floorGrowth > GROWTH_LIMIT,
        },
      };
    },
  };
}
