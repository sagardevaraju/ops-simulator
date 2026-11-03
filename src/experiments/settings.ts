/**
 * Named settings that the deck cites, item 13. Each cell mirrors one cell of probe/gate_sweeps.py and
 * carries that cell's name, so a number can be traced to its recorded twin and rerun alone.
 * tests/experiments/settings.test.ts compares every cell with probe/results/gate_model.json.
 *
 * Only CONWIP and push exist so far. E4 to E6 ship later. E7 and E8 are the recorded tests in
 * docs/guard_rail_tests.md, which ran on the Python gate model and are not named settings here.
 */
import { CURRENT_VERSIONS, baseScenario, plainStation } from "../core/scenario";
import type { HandOff, Orders, Params, ReleasePacing, Scenario, StationSettings } from "../core/types";

export type ExperimentCell = {
  /** The cell's name in probe/results/gate_model.json. */
  id: string;
  label: string;
  factors: Record<string, string | number>;
  method: "push" | "conwip";
  params: Params;
  handOff: HandOff;
  lineLength: number;
  stations: StationSettings[];
  orders: Orders;
  releasePacing: ReleasePacing;
  planCapacityPpm: number;
  horizon: number;
  warmUp: number;
};

export type NamedSetting = {
  id: string;
  title: string;
  question: string;
  /** "measured", "arithmetic" or "exploratory", from "Experiments the app ships" in the design. */
  evidence: string;
  seed: number;
  replications: number;
  /** True only for the 200,000 round course check, which calls the engine directly, by Sagar's decision. */
  skipsValidator: boolean;
  cells: ExperimentCell[];
};

/**
 * The gate's seed, so a named setting reproduces its recorded twin. Every named setting uses it. The
 * record runs about 2 standard errors low on CONWIP output on this seed, as the exact chains show in
 * docs/mapping_outputs.md section 7 for cap 10 literal and cap 8 none, and the cross check found the
 * same at cap 10 literal. So a deck number from a named setting carries that luck, and says so.
 */
export const RECORD_SEED = 20261110;
const REPLICATIONS = 200;
const HORIZON = 5_000;
const WARM_UP = 1_000;
const PLAN = 0.8;
const HAND_OFFS: readonly HandOff[] = ["literal", "none"];
const ERRORS = [-0.2, -0.15, -0.1, -0.05, 0, 0.05, 0.1, 0.15, 0.2];

const toPpm = (rate: number) => Math.round(rate * 1_000_000);
/** Halves up, as round_cap in probe/gate_model.py. */
const roundCap = (cards: number) => Math.floor(cards + 0.5);
/** The text probe/gate_sweeps.py writes for a float, %.6g, for the values used here. */
const tag = (value: number) => String(Number(value.toPrecision(6)));

type Lever = { label: string; method: "push" | "conwip"; params: Params; pacing?: ReleasePacing };

const pushAt = (label: string, rate: number, pacing: ReleasePacing = "even"): Lever => ({
  label,
  method: "push",
  params: { onArrival: 0, releaseRatePpm: toPpm(rate) },
  pacing,
});
const capAt = (label: string, cards: number): Lever => ({ label, method: "conwip", params: { cards } });
const arrival: Lever = { label: "arrival", method: "push", params: { onArrival: 1, releaseRatePpm: 0 } };

type Plant = { plan: number; capacity: number };

/**
 * The two forms of the planner's error, kept in this one place. Plan form, the decided one: the plant
 * stays at 0.80, SCV 0.20, and the planner's figure moves. Success form: capacity and SCV both move.
 */
function planForm(error: number): Plant {
  return { plan: PLAN / (1 + error), capacity: PLAN };
}
function successForm(error: number): Plant {
  return { plan: PLAN, capacity: PLAN * (1 + error) };
}

function leversAt(plan: number, error: number): Lever[] {
  return [
    pushAt("push_plan", plan),
    pushAt("push_margin", 0.9 * plan),
    arrival,
    capAt("conwip_7", 7),
    capAt("conwip_12", 12),
    capAt("conwip_7_reset", roundCap(7 * (1 + error))),
    capAt("conwip_12_reset", roundCap(12 * (1 + error))),
  ];
}

type OrderCell = { sweep: string; lever: Lever; plant: Plant; load: number; error: number; handOff: HandOff; errorMode?: string };

function orderCell({ sweep, lever, plant, load, error, handOff, errorMode }: OrderCell): ExperimentCell {
  const mode = errorMode ? `error_mode=${errorMode}|` : "";
  return {
    id: `${sweep}|${lever.label}|${mode}load_at_plan=${tag(load)}|error=${tag(error)}|stations=3|hand_off=${handOff}`,
    label: lever.label,
    factors: { load, error, handOff },
    method: lever.method,
    params: lever.params,
    handOff,
    lineLength: 3,
    stations: [1, 2, 3].map(() => plainStation(toPpm(plant.capacity))),
    orders: { pattern: "steady", ratePpm: toPpm(load * plant.plan) },
    releasePacing: lever.pacing ?? "even",
    planCapacityPpm: toPpm(plant.plan),
    horizon: HORIZON,
    warmUp: WARM_UP,
  };
}

function e1Cells(): ExperimentCell[] {
  const cells: ExperimentCell[] = [];
  for (const load of [0.5, 0.7, 0.8, 0.9, 1]) {
    for (const lever of [pushAt("push_plan", PLAN), arrival, capAt("conwip_7", 7), capAt("conwip_12", 12)]) {
      for (const handOff of HAND_OFFS) cells.push(orderCell({ sweep: "e1_slack", lever, plant: successForm(0), load, error: 0, handOff }));
    }
  }
  return cells;
}

function e2bCells(sweep: string, errorMode: string, form: (error: number) => Plant): ExperimentCell[] {
  const cells: ExperimentCell[] = [];
  for (const load of [0.9, 1, 1.1]) {
    for (const error of ERRORS) {
      const plant = form(error);
      for (const lever of leversAt(plant.plan, error)) {
        for (const handOff of HAND_OFFS) cells.push(orderCell({ sweep, lever, plant, load, error, handOff, errorMode }));
      }
    }
  }
  return cells;
}

function e3Cells(): ExperimentCell[] {
  const cells: ExperimentCell[] = [];
  for (const load of [0.8, 0.9, 1]) {
    for (let cards = 1; cards <= 20; cards++) {
      for (const handOff of HAND_OFFS) cells.push(orderCell({ sweep: "e3_tight_caps", lever: capAt(`conwip_${cards}`, cards), plant: successForm(0), load, error: 0, handOff }));
    }
  }
  return cells;
}

/** The course's five station line: success chance 0.05, so one course time unit is 20 rounds. */
export const COURSE = { successPpm: 50_000, stations: 5, horizon: 200_000, warmUp: 20_000, roundsPerUnit: 20, bestCap: 16, bestRate: 0.776 };

function courseCells(): ExperimentCell[] {
  const cells: ExperimentCell[] = [];
  for (const x of [-0.2, -0.1, 0, 0.1, 0.2]) {
    const rate = (COURSE.bestRate * COURSE.successPpm * (1 + x)) / 1_000_000;
    const levers = [capAt("conwip", roundCap(COURSE.bestCap * (1 + x))), pushAt("push_random", rate, "random"), pushAt("push_even", rate, "even")];
    for (const lever of levers) {
      for (const handOff of HAND_OFFS) {
        cells.push({
          id: `course_robustness|${lever.label}|error=${Number.isInteger(x) ? x.toFixed(1) : x}|hand_off=${handOff}`,
          label: lever.label,
          factors: { error: x, handOff },
          method: lever.method,
          params: lever.params,
          handOff,
          lineLength: COURSE.stations,
          stations: Array.from({ length: COURSE.stations }, () => plainStation(COURSE.successPpm)),
          orders: { pattern: "none", ratePpm: 0 },
          releasePacing: lever.pacing ?? "even",
          planCapacityPpm: COURSE.successPpm,
          horizon: COURSE.horizon,
          warmUp: COURSE.warmUp,
        });
      }
    }
  }
  return cells;
}

/** RT5's cells: u 1.00, the course's rate as a share of capacity, and the cap step from course_caps in the sweeps. */
function rt5Cells(): ExperimentCell[] {
  const cells: ExperimentCell[] = [];
  const caps: Record<HandOff, number[]> = { literal: [10, 12], none: [8, 10] };
  const build = (name: string, lever: Lever, handOff: HandOff): ExperimentCell => ({
    ...orderCell({ sweep: "recorded_tests", lever, plant: successForm(0), load: 1, error: 0, handOff }),
    id: `recorded_tests|${lever.label}|orders=steady|orders_over_capacity=1|${name}hand_off=${handOff}`,
    factors: { handOff },
  });
  for (const handOff of HAND_OFFS) {
    for (const share of [0.6208, 0.776, 0.9312]) cells.push(build(`rate_over_capacity=${share}|`, pushAt("push_rate", share * PLAN), handOff));
    for (const cards of caps[handOff]) cells.push(build("", capAt(`conwip_${cards}`, cards), handOff));
  }
  return cells;
}

const guardRailLabels = new Set(["push_plan", "push_margin", "arrival", "conwip_7", "conwip_12"]);

export const NAMED_SETTINGS: readonly NamedSetting[] = [
  {
    id: "E1",
    title: "When does push equal pull?",
    question: "Orders against capacity, on the base plant.",
    evidence: "measured, partly arithmetic (A10)",
    seed: RECORD_SEED,
    replications: REPLICATIONS,
    skipsValidator: false,
    cells: e1Cells(),
  },
  {
    id: "E2a.course",
    title: "Which mistake hurts more, on the course's own terms?",
    question: "Rate or cap, 20% either way around its best value, with work always available, on the course's five station line.",
    evidence: "course equations, reported beside the simulation",
    seed: RECORD_SEED,
    // The record has 200. At 200,000 rounds a run is long, so the app runs 20 and the interval says so.
    replications: 20,
    skipsValidator: true,
    cells: courseCells(),
  },
  {
    id: "E2a.rt5",
    title: "The same comparison on the base plant",
    question: "RT5's cells: the rate step against the cap step, at orders equal to capacity.",
    evidence: "reported only, RT5",
    seed: RECORD_SEED,
    replications: REPLICATIONS,
    skipsValidator: false,
    cells: rt5Cells(),
  },
  {
    id: "E2b",
    title: "What changes when capacity is misjudged and orders matter?",
    question: "The planner's error from 20% low to 20% high, with the plant fixed at 0.80 and SCV 0.20.",
    evidence: "measured, and arithmetic for floor growth at u of 1.00 or above",
    seed: RECORD_SEED,
    replications: REPLICATIONS,
    skipsValidator: false,
    cells: e2bCells("e2b_steady_scv", "plan", planForm),
  },
  {
    id: "E2b.successForm",
    title: "E2b with the error applied to the success chance",
    question: "The same errors, with capacity and SCV both moving. A sensitivity check on E2b, not the base comparison.",
    evidence: "measured",
    seed: RECORD_SEED,
    replications: REPLICATIONS,
    skipsValidator: false,
    cells: e2bCells("e2b_capacity_error", "success", successForm),
  },
  {
    id: "E3",
    title: "How tight is too tight?",
    question: "Card count from 1 to 20, at load 0.8, 0.9 and 1.0.",
    evidence: "measured",
    seed: RECORD_SEED,
    replications: REPLICATIONS,
    skipsValidator: false,
    cells: e3Cells(),
  },
  {
    id: "GuardRail",
    title: "The guard rail comparison",
    question: "A rate and a cap against the planner's error, at orders of 1.1 times plan, the decision game's load and baselines. Not Test A or Test B.",
    evidence: "exploratory in every state, since the recorded tests in docs/guard_rail_tests.md check errors around a stated reference and not these curves",
    seed: RECORD_SEED,
    replications: REPLICATIONS,
    skipsValidator: false,
    cells: e2bCells("e2b_steady_scv", "plan", planForm).filter((cell) => cell.factors.load === 1.1 && guardRailLabels.has(cell.label)),
  },
];

export function namedSetting(id: string): NamedSetting | undefined {
  return NAMED_SETTINGS.find((setting) => setting.id === id);
}

export function findCell(cellId: string): { setting: NamedSetting; cell: ExperimentCell } | undefined {
  for (const setting of NAMED_SETTINGS) {
    const cell = setting.cells.find((candidate) => candidate.id === cellId);
    if (cell) return { setting, cell };
  }
  return undefined;
}

/**
 * One cell as a scenario, so a named setting can be opened, shared or changed. The course check's
 * cells run 200,000 rounds, above the limit for scenarios people type, so they have no scenario and
 * no share link: they run only through runBatch, which calls the engine directly, by Sagar's decision.
 */
export function cellScenario(setting: NamedSetting, cell: ExperimentCell): Scenario {
  if (setting.skipsValidator) throw new Error(`${setting.id} runs only through runBatch, never as a scenario or share link`);
  return baseScenario({
    label: setting.id,
    versions: CURRENT_VERSIONS,
    method: cell.method,
    params: cell.params,
    lineLength: cell.lineLength,
    handOff: cell.handOff,
    decisionSeed: setting.seed,
    stations: cell.stations,
    planCapacityPpm: cell.planCapacityPpm,
    orders: cell.orders,
    releasePacing: cell.releasePacing,
    horizon: cell.horizon,
    warmUp: cell.warmUp,
    replications: setting.replications,
  });
}
