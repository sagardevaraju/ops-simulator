/**
 * Cross check against the live Python gate model, round by round and with the same keyed random
 * values, so a difference in rules or plant shows up exactly. Fixtures come from
 * src/checks/fixtures/generate_fixtures.py, never from the TypeScript, and never from probe/results/.
 */
import { describe, expect, it } from "vitest";
import { runGame } from "../../src/core/engine";
import type { Metrics, Orders, ReleasePacing, RunSettings, State } from "../../src/core/types";
import { conwip, push } from "../../src/methods";
import { fixture, station } from "../helpers/settings";

type Cell = {
  name: string;
  seed: number;
  attempt: number;
  replication: number;
  method: string;
  stations: number;
  handOff: "literal" | "none";
  successPpm: number[];
  k: number[];
  cards: number | null;
  orders: Orders;
  releaseRatePpm: number | null;
  releasePacing: ReleasePacing;
  windows: { station: number; fromRound: number; rounds: number }[];
  horizon: number;
  warmUp: number;
  arrivals: number[];
  releases: number[];
  shipments: number[];
  metrics: Record<string, number | null>;
};

const { cells, checkedBySagar } = fixture<{ cells: Cell[]; checkedBySagar: boolean }>("gate_cells.json");

function cellSettings(cell: Cell): RunSettings {
  const params: Record<string, number> =
    cell.method === "conwip"
      ? { cards: cell.cards! }
      : cell.method === "arrival"
        ? { onArrival: 1, releaseRatePpm: 0 }
        : { onArrival: 0, releaseRatePpm: cell.releaseRatePpm! };
  return {
    plantVersion: 1,
    seed: cell.seed,
    attempt: cell.attempt,
    replication: cell.replication,
    stations: cell.successPpm.map((ppm, i) => station(ppm, cell.k[i]!)),
    breakdownWindows: cell.windows,
    orders: cell.orders,
    releasePacing: cell.releasePacing,
    lineLength: cell.stations,
    handOff: cell.handOff,
    mode: "batch",
    params,
    planCapacityPpm: 1_000_000,
    planErrorPpm: null,
  };
}

function run(cell: Cell): { metrics: Metrics; arrivals: number[]; releases: number[]; shipments: number[] } {
  const releases = new Array<number>(cell.horizon).fill(0);
  const shipments = new Array<number>(cell.horizon).fill(0);
  const arrivals = new Array<number>(cell.horizon).fill(0);
  let previous = 0;
  let previousBacklog = 0;
  const { metrics } = runGame(cell.method === "conwip" ? conwip : push, cellSettings(cell), {
    horizon: cell.horizon,
    warmUp: cell.warmUp,
    sink: {
      shipped(_job, round) {
        shipments[round - 1]!++;
      },
      endRound(state: State) {
        const made = state.nextJobId - 1;
        const i = state.round - 1;
        releases[i] = made - previous;
        previous = made;
        const backlog = state.backlog ? state.backlog.length : 0;
        arrivals[i] = state.backlog ? backlog - previousBacklog + releases[i]! : releases[i]!;
        previousBacklog = backlog;
      },
    },
  });
  return { metrics, arrivals, releases, shipments };
}

describe("TypeScript against the live gate model", () => {
  it("fixtures say they are not hand checked", () => {
    expect(checkedBySagar).toBe(false);
    expect(cells.length).toBeGreaterThanOrEqual(12);
  });

  it.each(cells.map((cell) => [cell.name, cell] as const))("%s, round by round", (_name, cell) => {
    const got = run(cell);
    expect(got.arrivals).toEqual(cell.arrivals);
    expect(got.releases).toEqual(cell.releases);
    expect(got.shipments).toEqual(cell.shipments);
  });

  it.each(cells.map((cell) => [cell.name, cell] as const))("%s, metrics", (_name, cell) => {
    const { metrics } = run(cell);
    const pairs: [string, number | null][] = [
      ["throughput", metrics.throughput],
      ["floor_wip", metrics.floorWip],
      ["backlog", metrics.backlog],
      ["floor_cycle_time", metrics.floorCycleTime],
      ["customer_wait", metrics.customerWait],
      ["unfinished_orders", metrics.unfinishedOrders],
      ["unfinished_age_mean", metrics.unfinishedAgeMean],
      ["unfinished_age_max", metrics.unfinishedAgeMax],
      ["backlog_growth", metrics.backlogGrowth],
      ["floor_growth", metrics.floorGrowth],
      ["jobs_measured", metrics.jobsMeasured],
      ["held_fraction", metrics.heldFraction],
      ["utilization", metrics.utilization],
      ["little_wip", metrics.littleWip],
      ["little_total", metrics.littleTotal],
      ["open_orders", metrics.openOrders],
    ];
    for (const [name, value] of pairs) {
      const want = cell.metrics[name] ?? null;
      if (want === null || value === null) expect([name, value]).toEqual([name, want]);
      else expect(Math.abs(value - want), name).toBeLessThan(1e-9);
    }
  });
});
