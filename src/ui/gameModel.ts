/**
 * The decision game's rules as plain data, item 23, with the values under "Decision game" in the
 * design: the plan form on the base plant, orders at 1.1 times plan, 5,000 rounds after a warm up of
 * 1,000, 200 replications, and the objective of at most 12 jobs on the floor, at least 90% of the
 * ceiling and, where orders are below capacity, a backlog growing by at most 0.005 a round. No DOM
 * here, so the rules can be tested on their own.
 */
import { hiddenPlanErrorPpm, planCapacityPpm, PLANT_VERSION } from "../core/plant";
import { plainStation } from "../core/scenario";
import type { Params } from "../core/types";
import type { CellResult, Interval } from "../experiments/runner";
import type { ExperimentCell } from "../experiments/settings";

export const GAME = {
  capacityPpm: 800_000,
  loadAtPlanPpm: 1_100_000,
  errorLowPpm: -200_000,
  errorHighPpm: 200_000,
  horizon: 5_000,
  warmUp: 1_000,
  replications: 200,
  floorLimit: 12,
  shareMin: 0.9,
  backlogGrowthMax: 0.005,
  paceMin: 60,
  paceMax: 120,
  paceStep: 5,
  cardsMin: 1,
  cardsMax: 20,
} as const;

const PPM = 1_000_000;
const STATIONS = [1, 2, 3].map(() => plainStation(GAME.capacityPpm));

export type Lever = { kind: "pace"; pct: number } | { kind: "cards"; cards: number } | { kind: "arrival" };

export type Plan = {
  seed: number;
  attempt: number;
  /** The record's e: capacity over plan minus 1. The plan figure is capacity / (1 + e). */
  errorPpm: number;
  planPpm: number;
  ordersPpm: number;
};

export function drawPlan(seed: number, attempt: number): Plan {
  const errorPpm = hiddenPlanErrorPpm(PLANT_VERSION, seed, attempt, GAME.errorLowPpm, GAME.errorHighPpm);
  const planPpm = planCapacityPpm(STATIONS, errorPpm);
  return { seed, attempt, errorPpm, planPpm, ordersPpm: Math.floor((GAME.loadAtPlanPpm * planPpm) / PPM) };
}

/**
 * How far off the plan was, on the design system's base: (plan minus capacity) over plan, in percent.
 * Plus means the plan was too high, so the line can do less than the plan said. This is minus e.
 */
export function planErrorPct(plan: Plan): number {
  return ((plan.planPpm - GAME.capacityPpm) / plan.planPpm) * 100;
}

export function leverId(lever: Lever): string {
  return lever.kind === "pace" ? `pace_${lever.pct}` : lever.kind === "cards" ? `cards_${lever.cards}` : "arrival";
}

export function sameLever(a: Lever, b: Lever): boolean {
  return leverId(a) === leverId(b);
}

/** One choice on this attempt's line, as a cell the batch runner can run. */
export function leverCell(plan: Plan, lever: Lever): ExperimentCell {
  const params: Params =
    lever.kind === "pace"
      ? { onArrival: 0, releaseRatePpm: Math.floor((lever.pct * 10_000 * plan.planPpm) / PPM) }
      : lever.kind === "arrival"
        ? { onArrival: 1, releaseRatePpm: 0 }
        : { cards: lever.cards };
  return {
    id: `game|seed=${plan.seed}|attempt=${plan.attempt}|${leverId(lever)}`,
    label: leverId(lever),
    factors: { errorPpm: plan.errorPpm },
    method: lever.kind === "cards" ? "conwip" : "push",
    params,
    handOff: "literal",
    lineLength: 3,
    stations: STATIONS,
    orders: { pattern: "steady", ratePpm: plan.ordersPpm },
    releasePacing: "even",
    planCapacityPpm: plan.planPpm,
    horizon: GAME.horizon,
    warmUp: GAME.warmUp,
  };
}

/** The baselines the design always draws: push at the plan rate, release on arrival, and caps 7 and 12. */
export const BASELINES: Lever[] = [{ kind: "pace", pct: 100 }, { kind: "arrival" }, { kind: "cards", cards: 7 }, { kind: "cards", cards: 12 }];

/** The planner sized cap, W0 plus 4 from the plan figure: 10 cards when e is 0 or above, 11 below. */
export function plannerSizedCards(plan: Plan): number {
  return plan.errorPpm >= 0 ? 10 : 11;
}

/** Halves up, as round_cap in probe/gate_model.py. */
const roundCards = (cards: number) => Math.floor(cards + 0.5);

/** The same 20% mistake on each lever, from its sensible starting point: the plan rate, and the planner sized cap. */
export function guardRailLevers(plan: Plan): { pace: [Lever, Lever, Lever]; cards: [Lever, Lever, Lever] } {
  const c = plannerSizedCards(plan);
  return {
    pace: [{ kind: "pace", pct: 80 }, { kind: "pace", pct: 100 }, { kind: "pace", pct: 120 }],
    cards: [{ kind: "cards", cards: roundCards(c * 0.8) }, { kind: "cards", cards: c }, { kind: "cards", cards: roundCards(c * 1.2) }],
  };
}

// ---------- What happened, in plain terms ----------

export type Range = { mean: number; lo: number | null; hi: number | null };

export type FloorOutcome =
  | { kind: "settled"; jobs: Range; pinned: boolean }
  | { kind: "climbing"; per100: Range }
  | { kind: "unclear" };

export type WaitOutcome = { kind: "settled"; rounds: Range } | { kind: "climbing" } | { kind: "unclear" };

export type Goal = { verdict: "met" | "missed" | "edge"; reasons: string[] };

export type Outcome = {
  /** Jobs shipped each round as a percent of the plan figure. */
  shippedPct: Range;
  /** Shipped as a share of what the line could really ship: orders or capacity, whichever is less. */
  ceilingShare: Range;
  floor: FloorOutcome;
  wait: WaitOutcome;
  goal: Goal;
};

const scaled = (i: Interval | null, by: number): Range => ({ mean: (i?.mean ?? 0) * by, lo: i?.lo === null || i?.lo === undefined ? null : i.lo * by, hi: i?.hi === null || i?.hi === undefined ? null : i.hi * by });

export function ceilingPpm(plan: Plan): number {
  return Math.min(plan.ordersPpm, GAME.capacityPpm);
}

export function outcomeOf(plan: Plan, lever: Lever, result: CellResult): Outcome {
  const throughput = result.metrics.throughput;
  const shippedPct = scaled(throughput, (100 * PPM) / plan.planPpm);
  const ceilingShare = scaled(throughput, PPM / ceilingPpm(plan));

  let floor: FloorOutcome;
  if (result.levels.floor === "growing") floor = { kind: "climbing", per100: scaled(result.growth.floor, 100) };
  else if (result.levels.floor === "settled" && result.metrics.floorWip?.mean !== null && result.metrics.floorWip) {
    const level = result.metrics.floorWip;
    const pinned = lever.kind === "cards" && level.mean === lever.cards && (level.se === 0 || level.se === null);
    floor = { kind: "settled", jobs: scaled(level, 1), pinned };
  } else floor = { kind: "unclear" };

  let wait: WaitOutcome;
  if (result.levels.orders === "growing") wait = { kind: "climbing" };
  else if (result.levels.orders === "settled" && result.metrics.customerWait?.mean !== null && result.metrics.customerWait) wait = { kind: "settled", rounds: scaled(result.metrics.customerWait, 1) };
  else wait = { kind: "unclear" };

  return { shippedPct, ceilingShare, floor, wait, goal: goalOf(plan, ceilingShare, floor, result) };
}

const pct = (x: number) => `${Math.round(x * 100)}%`;

/** The private verdict, judged on the interval over the replications. A straddle is "too close to call". */
function goalOf(plan: Plan, share: Range, floor: FloorOutcome, result: CellResult): Goal {
  const reasons: string[] = [];
  let edge = false;
  const low = share.lo ?? share.mean;
  const high = share.hi ?? share.mean;
  if (high < GAME.shareMin) reasons.push(`You shipped ${pct(share.mean)} of what the line could really ship, short of 90%.`);
  else if (low < GAME.shareMin) edge = true;

  if (floor.kind === "climbing") reasons.push("The floor kept filling up.");
  else if (floor.kind === "unclear") edge = true;
  else {
    const top = floor.jobs.hi ?? floor.jobs.mean;
    const bottom = floor.jobs.lo ?? floor.jobs.mean;
    if (bottom > GAME.floorLimit) reasons.push("More than 12 jobs were waiting on the floor.");
    else if (top > GAME.floorLimit) edge = true;
  }

  if (plan.ordersPpm < GAME.capacityPpm) {
    const g = result.growth.backlog;
    if ((g.lo ?? g.mean ?? 0) > GAME.backlogGrowthMax) reasons.push("Orders piled up outside the line.");
    else if ((g.hi ?? g.mean ?? 0) > GAME.backlogGrowthMax) edge = true;
  }
  if (reasons.length) return { verdict: "missed", reasons };
  if (edge) return { verdict: "edge", reasons: ["Too close to call, so it doesn't count as met."] };
  return { verdict: "met", reasons: [] };
}

/** Jobs shipped a round, the run's own average, from its share of the plan. */
export function shippedPerRound(plan: Plan, outcome: Outcome): number {
  return (outcome.shippedPct.mean * plan.planPpm) / (100 * PPM);
}

/**
 * Little's Law on the run's own averages: the rounds a job spends on the floor are the jobs on the
 * floor over the jobs shipped a round. Only a floor that leveled off has a steady time. A floor
 * still climbing, or one the run couldn't read, gives null.
 */
export function roundsOnFloor(plan: Plan, outcome: Outcome): number | null {
  const rate = shippedPerRound(plan, outcome);
  if (outcome.floor.kind !== "settled" || rate <= 0) return null;
  return outcome.floor.jobs.mean / rate;
}

// ---------- Guesses and their score ----------

export type Prediction = { shippedPct: number; settles: boolean; floorJobs: number | null };

/**
 * 100 minus the mean absolute percent error, floored at 0, as under Goals in the design. Output always
 * counts. Whether the floor settles scores 100 or 0, and only when the run could tell. The floor count
 * counts only when the floor did settle and the player said it would.
 */
export function scoreOf(prediction: Prediction, outcome: Outcome): { score: number; parts: number } {
  const parts: number[] = [];
  const close = (guess: number, actual: number) => Math.max(0, 100 - (Math.abs(guess - actual) / Math.abs(actual || 1)) * 100);
  parts.push(close(prediction.shippedPct, outcome.shippedPct.mean));
  if (outcome.floor.kind !== "unclear") {
    const settled = outcome.floor.kind === "settled";
    parts.push(prediction.settles === settled ? 100 : 0);
    if (settled && prediction.settles && prediction.floorJobs !== null && outcome.floor.kind === "settled") parts.push(close(prediction.floorJobs, outcome.floor.jobs.mean));
  }
  return { score: Math.round(parts.reduce((a, b) => a + b, 0) / parts.length), parts: parts.length };
}

// ---------- Words ----------

export function leverWords(lever: Lever): string {
  if (lever.kind === "pace") return `a pace of ${lever.pct}% of the plan`;
  if (lever.kind === "arrival") return "every order let straight in";
  return `${lever.cards} ${lever.cards === 1 ? "card" : "cards"}`;
}

export function leverShort(lever: Lever): string {
  if (lever.kind === "pace") return `Pace ${lever.pct}%`;
  if (lever.kind === "arrival") return "Every order straight in";
  return `${lever.cards} ${lever.cards === 1 ? "card" : "cards"}`;
}

export function planHeadline(plan: Plan): { big: string; under: string } {
  const e = Math.round(planErrorPct(plan));
  if (e === 0) return { big: "The plan was right on.", under: "So the line could do just what the plan said." };
  if (e > 0) return { big: `The plan was ${e}% too high.`, under: "So the line could really do less than the plan said." };
  return { big: `The plan was ${-e}% too low.`, under: "So the line could really do more than the plan said." };
}

export function planChip(plan: Plan): string {
  const e = Math.round(planErrorPct(plan));
  return e === 0 ? "Plan right on" : e > 0 ? `Plan ${e}% high` : `Plan ${-e}% low`;
}

/** A whole percent. */
export const percent = (x: number) => `${Math.round(x)}%`;

/** A range of percents, or null when both ends round to the same number. */
export function percentRange(r: Range): string | null {
  if (r.lo === null || r.hi === null) return null;
  const lo = Math.round(r.lo);
  const hi = Math.round(r.hi);
  return lo === hi ? null : `${lo}% to ${hi}%`;
}

/** Jobs to one decimal, as the design system sets for floor counts. */
export const jobs = (x: number) => x.toFixed(1);

/** Growth every 100 rounds, in words a player can picture. */
export function per100Words(per100: number): string {
  const n = per100 >= 10 ? Math.round(per100) : Math.round(per100 * 10) / 10;
  return `about ${n} more every 100 rounds`;
}
