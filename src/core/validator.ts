/**
 * One versioned validator, in two parts, item 11 of the design.
 *
 * Shared with the server: validateScenario, shape and limits, with no engine run. The server may not
 * reach src/methods, so the method list is an argument. With no list, a method id is checked as text
 * and params against general limits. The browser passes the list and gets the module's ParamSpec too.
 *
 * Browser only: scenarioWarnings, which warns and never refuses.
 */
import { runGame } from "./engine";
import { stationCapacity } from "./metrics";
import { PPM, runSettings } from "./plant";
import { CURRENT_VERSIONS, LIMITS, SCENARIO_FIELDS, SCENARIO_SCHEMA } from "./scenario";
import { isGrowing, meanSe } from "./stats";
import type { Module, Scenario, ValidationResult, Versions } from "./types";

type Bag = Record<string, unknown>;

/** What the validator reads from a module, as plain data. */
export type MethodEntry = Pick<Module, "id" | "params" | "supports">;

export type ValidateOptions = { methods?: readonly MethodEntry[]; versions?: Versions };

function isBag(value: unknown): value is Bag {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWhole(value: unknown, low: number, high: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= low && value <= high;
}

function unknownKeys(bag: Bag, allowed: readonly string[], where: string): string[] {
  return Object.keys(bag)
    .filter((key) => !allowed.includes(key))
    .map((key) => `${where} has an unknown field ${key}`);
}

function versionProblems(raw: Bag, expected: Versions): string[] {
  if (raw.schema !== SCENARIO_SCHEMA) return [`schema must be ${SCENARIO_SCHEMA}`];
  const versions = raw.versions;
  if (!isBag(versions)) return ["versions must be an object"];
  const names = ["app", "engine", "plant", "methods"] as const;
  return [
    ...unknownKeys(versions, names, "versions"),
    ...names.filter((name) => versions[name] !== expected[name]).map((name) => `versions.${name} must be ${expected[name]}`),
  ];
}

function stationProblems(raw: Bag, line: number): string[] {
  const stations = raw.stations;
  if (!Array.isArray(stations)) return ["stations must be a list"];
  if (stations.length !== line) return [`stations needs one row per station, ${line}`];
  const out: string[] = [];
  stations.forEach((row: unknown, i) => {
    const where = `stations[${i}]`;
    if (!isBag(row)) {
      out.push(`${where} must be an object`);
      return;
    }
    out.push(...unknownKeys(row, ["successPpm", "k", "breakdownStartPpm", "breakdownLengthRounds"], where));
    if (!isWhole(row.successPpm, 0, LIMITS.ppm)) out.push(`${where}.successPpm must be 0 to ${LIMITS.ppm}`);
    if (!isWhole(row.k, 1, LIMITS.stationK)) out.push(`${where}.k must be 1 to ${LIMITS.stationK}`);
    if (!isWhole(row.breakdownStartPpm, 0, LIMITS.ppm)) out.push(`${where}.breakdownStartPpm must be 0 to ${LIMITS.ppm}`);
    if (!isWhole(row.breakdownLengthRounds, 0, LIMITS.horizon)) out.push(`${where}.breakdownLengthRounds must be 0 to ${LIMITS.horizon}`);
  });
  return out;
}

function windowProblems(raw: Bag, line: number): string[] {
  const windows = raw.breakdownWindows;
  if (!Array.isArray(windows)) return ["breakdownWindows must be a list"];
  if (windows.length > LIMITS.breakdownWindows) return [`breakdownWindows allows at most ${LIMITS.breakdownWindows}`];
  const out: string[] = [];
  windows.forEach((row: unknown, i) => {
    const where = `breakdownWindows[${i}]`;
    if (!isBag(row)) {
      out.push(`${where} must be an object`);
      return;
    }
    out.push(...unknownKeys(row, ["station", "fromRound", "rounds"], where));
    if (!isWhole(row.station, 1, line)) out.push(`${where}.station must be 1 to ${line}`);
    if (!isWhole(row.fromRound, 1, LIMITS.horizon)) out.push(`${where}.fromRound must be 1 to ${LIMITS.horizon}`);
    if (!isWhole(row.rounds, 0, LIMITS.horizon)) out.push(`${where}.rounds must be 0 to ${LIMITS.horizon}`);
  });
  return out;
}

/**
 * Hidden capacity, kept apart since its form is changing. The k rule belongs to the success chance
 * form in src/core/plant.ts, where the hidden figure sets successPpm. Remove it when the plan form
 * lands there, since the plant then stays fixed and only the planner's figure moves.
 */
function capacityErrorProblems(raw: Bag): string[] {
  const error = raw.capacityError;
  if (error === null) return [];
  if (!isBag(error)) return ["capacityError must be null or an object"];
  const out = unknownKeys(error, ["lowPpm", "highPpm"], "capacityError");
  if (!isWhole(error.lowPpm, 0, LIMITS.ppm)) out.push(`capacityError.lowPpm must be 0 to ${LIMITS.ppm}`);
  if (!isWhole(error.highPpm, 0, LIMITS.ppm)) out.push(`capacityError.highPpm must be 0 to ${LIMITS.ppm}`);
  if (out.length > 0) return out;
  const low = error.lowPpm as number;
  const high = error.highPpm as number;
  if (low > high) out.push("capacityError.lowPpm must not be above highPpm");
  if (Array.isArray(raw.stations)) {
    for (const row of raw.stations as unknown[]) {
      if (isBag(row) && typeof row.k === "number" && high * row.k > LIMITS.ppm) {
        out.push(`capacityError.highPpm x k must not pass ${LIMITS.ppm}`);
        break;
      }
    }
  }
  return out;
}

/** The decision event, kept apart since its parts are gate outputs. Only the objective has a settled shape. */
function decisionProblems(raw: Bag): string[] {
  const decision = raw.decision;
  if (decision === null) return [];
  if (!isBag(decision)) return ["decision must be null or an object"];
  const out = unknownKeys(decision, ["menu", "objective", "predicted", "baselines", "timeBudget"], "decision");
  if (JSON.stringify(decision).length > LIMITS.decisionJsonLength) out.push(`decision must fit in ${LIMITS.decisionJsonLength} characters`);
  const objective = decision.objective;
  if (!isBag(objective)) return [...out, "decision.objective must be an object"];
  out.push(...unknownKeys(objective, ["floorWipLimit", "outputShareMinPpm"], "decision.objective"));
  if (!isWhole(objective.floorWipLimit, 0, LIMITS.horizon)) out.push(`decision.objective.floorWipLimit must be 0 to ${LIMITS.horizon}`);
  if (!isWhole(objective.outputShareMinPpm, 0, LIMITS.ppm)) out.push(`decision.objective.outputShareMinPpm must be 0 to ${LIMITS.ppm}`);
  return out;
}

function orderProblems(raw: Bag): string[] {
  const orders = raw.orders;
  if (!isBag(orders)) return ["orders must be an object"];
  const out = unknownKeys(orders, ["pattern", "ratePpm"], "orders");
  if (orders.pattern !== "none" && orders.pattern !== "steady" && orders.pattern !== "random") out.push("orders.pattern must be none, steady or random");
  const top = orders.pattern === "random" ? LIMITS.ppm : LIMITS.ratePpm;
  if (!isWhole(orders.ratePpm, 0, top)) out.push(`orders.ratePpm must be 0 to ${top}`);
  return out;
}

/** General limits, which need no method list. A key ending in Ppm is a rate, and any other is a count or a flag. */
function generalParamProblems(raw: Bag): string[] {
  const params = raw.params;
  if (!isBag(params)) return ["params must be an object"];
  const out: string[] = [];
  for (const [key, value] of Object.entries(params)) {
    if (!/^[A-Za-z][A-Za-z0-9]*$/.test(key)) {
      out.push(`params has a bad name ${key}`);
      continue;
    }
    const top = key.endsWith("Ppm") ? LIMITS.ratePpm : LIMITS.cards;
    const list: unknown[] = Array.isArray(value) ? value : [value];
    if (list.length > LIMITS.paramListLength) out.push(`params.${key} allows at most ${LIMITS.paramListLength} values`);
    if (!list.every((item) => isWhole(item, 0, top))) out.push(`params.${key} must be whole numbers from 0 to ${top}`);
  }
  // Refused here so the server refuses it too. The engine would otherwise throw on the first release.
  if (params.onArrival === 1 && isBag(raw.orders) && raw.orders.pattern === "none") {
    out.push("release on arrival needs an order stream");
  }
  return out;
}

/** Hand play always has three stations, literal hand off, k = 1 and the slide's card counts. */
function handPlayProblems(raw: Bag): string[] {
  if (raw.mode !== "slide") return [];
  const out: string[] = [];
  if (raw.lineLength !== 3) out.push("hand play has exactly 3 stations");
  if (raw.handOff !== "literal") out.push("hand play is always literal");
  if (Array.isArray(raw.stations) && raw.stations.some((row: unknown) => isBag(row) && row.k !== 1)) out.push("hand play uses k = 1");
  return out;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function methodProblems(raw: Bag, methods: readonly MethodEntry[]): string[] {
  const entry = methods.find((method) => method.id === raw.method);
  if (!entry) return [`method ${String(raw.method)} is not in the method list`];
  if (!isBag(raw.params)) return [];
  const out: string[] = [];
  const params = raw.params;
  if (raw.mode === "batch" && !entry.supports.batch) out.push(`${entry.id} has no batch runs`);
  if (raw.mode === "slide" && !entry.supports.handPlay) out.push(`${entry.id} has no hand play`);
  out.push(...unknownKeys(params, entry.params.map((spec) => spec.id), "params"));
  for (const spec of entry.params) {
    const value = params[spec.id];
    if (value === undefined) {
      if (spec.decision && params.onArrival !== 1) out.push(`params.${spec.id} is required`);
      continue;
    }
    const list: unknown[] = Array.isArray(value) ? value : [value];
    if (Array.isArray(value) !== (spec.shape === "byLoop")) out.push(`params.${spec.id} has the wrong shape`);
    if (!list.every((item) => isWhole(item, spec.min, spec.max))) out.push(`params.${spec.id} must be ${spec.min} to ${spec.max}`);
    if (raw.mode === "slide" && !sameValue(value, spec.slide)) out.push(`hand play uses the slide's value for params.${spec.id}`);
  }
  return out;
}

/** Shape and limits. Refuses impossible values, and never runs the engine. */
export function validateScenario(raw: unknown, options: ValidateOptions = {}): ValidationResult {
  if (!isBag(raw)) return { ok: false, errors: ["a scenario must be an object"] };
  const errors = [...unknownKeys(raw, SCENARIO_FIELDS, "scenario"), ...versionProblems(raw, options.versions ?? CURRENT_VERSIONS)];

  if (typeof raw.label !== "string" || raw.label.length > LIMITS.labelLength) errors.push(`label must be text up to ${LIMITS.labelLength}`);
  if (typeof raw.method !== "string" || !/^[A-Za-z][A-Za-z0-9_]*$/.test(raw.method) || raw.method.length > LIMITS.methodIdLength) {
    errors.push("method must be a method id");
  }
  const lineOk = isWhole(raw.lineLength, 1, LIMITS.lineLength);
  if (!lineOk) errors.push(`lineLength must be 1 to ${LIMITS.lineLength}`);
  if (raw.mode !== "slide" && raw.mode !== "batch") errors.push("mode must be slide or batch");
  if (raw.handOff !== "literal" && raw.handOff !== "none") errors.push("handOff must be literal or none");
  if (!isWhole(raw.handPlaySeed, 0, LIMITS.seed)) errors.push(`handPlaySeed must be 0 to ${LIMITS.seed}`);
  if (!isWhole(raw.decisionSeed, 0, LIMITS.seed)) errors.push(`decisionSeed must be 0 to ${LIMITS.seed}`);
  if (lineOk) errors.push(...stationProblems(raw, raw.lineLength as number), ...windowProblems(raw, raw.lineLength as number));
  errors.push(...capacityErrorProblems(raw), ...orderProblems(raw), ...generalParamProblems(raw), ...handPlayProblems(raw), ...decisionProblems(raw));
  if (!isWhole(raw.planCapacityPpm, 0, LIMITS.ppm)) errors.push(`planCapacityPpm must be 0 to ${LIMITS.ppm}`);
  if (raw.releasePacing !== "even" && raw.releasePacing !== "random") errors.push("releasePacing must be even or random");

  if (!isWhole(raw.horizon, 1, LIMITS.horizon)) errors.push(`horizon must be 1 to ${LIMITS.horizon}`);
  if (!isWhole(raw.warmUp, 0, LIMITS.horizon)) errors.push("warmUp must be a whole number of rounds");
  else if (typeof raw.horizon === "number" && raw.warmUp >= raw.horizon) errors.push("warmUp must be below horizon");
  if (!isWhole(raw.replications, 1, LIMITS.replications)) errors.push(`replications must be 1 to ${LIMITS.replications}`);
  if (!isWhole(raw.guidedRounds, 0, LIMITS.guidedRounds)) errors.push(`guidedRounds must be 0 to ${LIMITS.guidedRounds}`);

  if (options.methods) errors.push(...methodProblems(raw, options.methods));
  return errors.length > 0 ? { ok: false, errors } : { ok: true, warnings: [] };
}

/** The same check as a type guard, for the server's route. */
export function scenarioIsValid(raw: unknown): raw is Scenario {
  return validateScenario(raw).ok;
}

// Browser only from here on.

export type ScenarioWarning = {
  code: "utilization_at_or_above_100" | "tight_cap_output" | "tight_cap_backlog";
  text: string;
  /** The figure behind the warning: load, share of the ceiling, or growth per round. */
  value: number;
};

/** Order rate over the lowest station capacity with downtime, or for push with no orders the release rate. */
export function plannedLoad(scenario: Scenario): number | null {
  const capacity = Math.min(...scenario.stations.map(stationCapacity));
  let rate: number | null = null;
  if (scenario.orders.pattern !== "none") rate = scenario.orders.ratePpm / PPM;
  else if (typeof scenario.params.releaseRatePpm === "number" && scenario.params.onArrival !== 1) rate = scenario.params.releaseRatePpm / PPM;
  if (rate === null) return null;
  if (capacity > 0) return rate / capacity;
  return rate > 0 ? Infinity : 0;
}

const DRY_RUN = { replications: 5, horizon: 2_000, warmUpShare: 5, outputShare: 0.9 };

/**
 * A short seeded run at the stated plant. It never reads hidden capacity, so a warning cannot leak
 * a hidden figure. The 90% is RT1's output figure, and the run's size is a judgment.
 */
function tightCapWarnings(scenario: Scenario, module: Module, load: number | null): ScenarioWarning[] {
  if (scenario.mode !== "batch" || !module.params.some((spec) => spec.unit === "cards")) return [];
  const capacity = Math.min(...scenario.stations.map(stationCapacity));
  if (capacity <= 0) return [];
  const horizon = Math.min(scenario.horizon, DRY_RUN.horizon);
  const warmUp = Math.min(scenario.warmUp, Math.floor(horizon / DRY_RUN.warmUpShare));
  const plain: Scenario = { ...scenario, capacityError: null };
  const output: number[] = [];
  const growth: number[] = [];
  for (let replication = 0; replication < DRY_RUN.replications; replication++) {
    const settings = runSettings(plain, { seed: scenario.decisionSeed, attempt: 0, replication });
    const { metrics } = runGame(module, settings, { horizon, warmUp });
    output.push(metrics.throughput);
    growth.push(metrics.backlogGrowth);
  }
  const out: ScenarioWarning[] = [];
  const hasOrders = scenario.orders.pattern !== "none";
  const ceiling = hasOrders ? Math.min(scenario.orders.ratePpm / PPM, capacity) : capacity;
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
    out.push({
      code: "utilization_at_or_above_100",
      text: `Utilization is ${Number.isFinite(load) ? `${(load * 100).toFixed(1)}%` : "without limit, since capacity is 0"}, with downtime included in capacity. A queue will keep growing.`,
      value: load,
    });
  }
  return [...out, ...tightCapWarnings(scenario, module, load)];
}
