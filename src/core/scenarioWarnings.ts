/**
 * The browser only half of the validator, item 11. It warns and never refuses, and it may run the
 * engine, so the server does not import it.
 */
import { runGame } from "./engine";
import { stationCapacity } from "./metrics";
import { planCapacityPpm, PPM, runSettings } from "./plant";
import { isGrowing, meanSe } from "./stats";
import type { Module, Scenario } from "./types";

export type ScenarioWarning = {
  code: "utilization_at_or_above_100" | "tight_cap_output" | "tight_cap_backlog";
  text: string;
  /** The figure behind the warning: load, share of the ceiling, or growth per round. */
  value: number;
};

const floorPpm = (product: number) => (product - (product % PPM)) / PPM;

/**
 * The order rate the scenario can bring, at its worst. With a capacity error under the plan form that is
 * the low end of the range, where the plan figure and so the orders are largest. Nothing hidden is read.
 */
function worstOrderRatePpm(scenario: Scenario): number {
  const { orders, capacityError } = scenario;
  if (!capacityError || orders.loadAtPlanPpm === undefined) return orders.ratePpm;
  const plan = (scenario.capacityForm ?? "plan") === "plan" ? planCapacityPpm(scenario.stations, capacityError.lowPpm) : scenario.planCapacityPpm;
  return floorPpm(orders.loadAtPlanPpm * plan);
}

/** The lowest capacity with downtime. Under the success form, the low end of the hidden range sets it. */
function worstCapacity(scenario: Scenario): number {
  const success = scenario.capacityError && scenario.capacityForm === "success";
  return Math.min(
    ...scenario.stations.map((row) => stationCapacity(success ? { ...row, successPpm: scenario.capacityError!.lowPpm * row.k } : row)),
  );
}

/** Order rate over the lowest station capacity with downtime, or for push with no orders the release rate. */
export function plannedLoad(scenario: Scenario): number | null {
  const capacity = worstCapacity(scenario);
  let rate: number | null = null;
  if (scenario.orders.pattern !== "none") rate = worstOrderRatePpm(scenario) / PPM;
  else if (typeof scenario.params.releaseRatePpm === "number" && scenario.params.onArrival !== 1) rate = scenario.params.releaseRatePpm / PPM;
  if (rate === null) return null;
  if (capacity > 0) return rate / capacity;
  return rate > 0 ? Infinity : 0;
}

const DRY_RUN = { replications: 5, horizon: 2_000, warmUpShare: 5, outputShare: 0.9 };

/**
 * The stated plant, with the planner exactly right. A dry run never reads hidden capacity, so a
 * warning cannot leak a hidden figure.
 */
function statedPlant(scenario: Scenario): Scenario {
  if (!scenario.capacityError) return scenario;
  const plan = (scenario.capacityForm ?? "plan") === "plan" ? planCapacityPpm(scenario.stations, 0) : scenario.planCapacityPpm;
  const orders = scenario.orders.loadAtPlanPpm === undefined ? scenario.orders : { ...scenario.orders, ratePpm: floorPpm(scenario.orders.loadAtPlanPpm * plan) };
  return { ...scenario, capacityError: null, planCapacityPpm: plan, orders };
}

/** A short seeded run. The 90% is RT1's output figure, and the run's size is a judgment. */
function tightCapWarnings(scenario: Scenario, module: Module, load: number | null): ScenarioWarning[] {
  if (scenario.mode !== "batch" || !module.params.some((spec) => spec.unit === "cards")) return [];
  const plain = statedPlant(scenario);
  const capacity = Math.min(...plain.stations.map(stationCapacity));
  if (capacity <= 0) return [];
  const horizon = Math.min(plain.horizon, DRY_RUN.horizon);
  const warmUp = Math.min(plain.warmUp, Math.floor(horizon / DRY_RUN.warmUpShare));
  const output: number[] = [];
  const growth: number[] = [];
  for (let replication = 0; replication < DRY_RUN.replications; replication++) {
    const settings = runSettings(plain, { seed: plain.decisionSeed, attempt: 0, replication });
    const { metrics } = runGame(module, settings, { horizon, warmUp });
    output.push(metrics.throughput);
    growth.push(metrics.backlogGrowth);
  }
  const out: ScenarioWarning[] = [];
  const hasOrders = plain.orders.pattern !== "none";
  const ceiling = hasOrders ? Math.min(plain.orders.ratePpm / PPM, capacity) : capacity;
  const share = ceiling > 0 ? meanSe(output).mean / ceiling : 1;
  if (share < DRY_RUN.outputShare) {
    out.push({
      code: "tight_cap_output",
      text: `In a short trial run this cap ships ${Math.round(share * 100)}% of what the line could ship. The cap may be too tight.`,
      value: share,
    });
  }
  const backlog = meanSe(growth);
  if (hasOrders && load !== null && load < 1 && isGrowing(backlog)) {
    out.push({
      code: "tight_cap_backlog",
      text: `Orders are below capacity, but in a short trial run the cap lets the outside backlog grow by ${backlog.mean.toFixed(3)} jobs a round.`,
      value: backlog.mean,
    });
  }
  return out;
}

/** Warnings only. Call it on a scenario that validateScenario has accepted. */
export function scenarioWarnings(scenario: Scenario, module: Module): ScenarioWarning[] {
  const out: ScenarioWarning[] = [];
  const load = plannedLoad(scenario);
  if (load !== null && load >= 1) {
    const where = scenario.capacityError ? " at the low end of the planner's error range" : "";
    out.push({
      code: "utilization_at_or_above_100",
      text: `Utilization is ${Number.isFinite(load) ? `${(load * 100).toFixed(1)}%` : "without limit, since capacity is 0"}${where}, with downtime included in capacity. A queue will keep growing.`,
      value: load,
    });
  }
  return [...out, ...tightCapWarnings(scenario, module, load)];
}
