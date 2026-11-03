/**
 * One versioned validator, in two parts, item 11 of the design. This file is the shared part: shape
 * and limits, importable by the server, with no engine run and no method code. The browser only
 * warnings are in src/core/scenarioWarnings.ts.
 *
 * The server may not reach src/methods, so the method list is an argument. With no list, a method id
 * is checked as text and params against general limits. The browser passes the list and gets each
 * module's ParamSpec checked too.
 */
import { planCapacityPpm, PPM } from "./plant";
import { CURRENT_VERSIONS, LIMITS, SCENARIO_FIELDS, SCENARIO_SCHEMA } from "./scenario";
import type { Module, Scenario, StationSettings, ValidationResult, Versions } from "./types";

type Bag = Record<string, unknown>;

/** What the validator reads from a module, as plain data. */
export type MethodEntry = Pick<Module, "id" | "params" | "supports">;

export type ValidateOptions = {
  methods?: readonly MethodEntry[];
  versions?: Versions;
  /** A room's scenario, which is hand play for a group, so exactly 3 stations. */
  room?: boolean;
};

function isBag(value: unknown): value is Bag {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isWhole(value: unknown, low: number, high: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= low && value <= high;
}

function isBetween(value: unknown, low: number, high: number): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= low && value <= high;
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

/** Rows that passed their own checks, for the checks that need whole stations. */
function goodStations(raw: Bag): StationSettings[] | null {
  if (!Array.isArray(raw.stations) || raw.stations.length !== raw.lineLength) return null;
  const rows = raw.stations as unknown[];
  return rows.every((row) => isBag(row) && isWhole(row.successPpm, 0, LIMITS.ppm) && isWhole(row.k, 1, LIMITS.stationK))
    ? (rows as StationSettings[])
    : null;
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

function orderProblems(raw: Bag): string[] {
  const orders = raw.orders;
  if (!isBag(orders)) return ["orders must be an object"];
  const out = unknownKeys(orders, ["pattern", "ratePpm", "loadAtPlanPpm"], "orders");
  if (orders.pattern !== "none" && orders.pattern !== "steady" && orders.pattern !== "random") out.push("orders.pattern must be none, steady or random");
  const top = orders.pattern === "random" ? LIMITS.ppm : LIMITS.ratePpm;
  if (!isWhole(orders.ratePpm, 0, top)) out.push(`orders.ratePpm must be 0 to ${top}`);
  if (orders.loadAtPlanPpm !== undefined && !isWhole(orders.loadAtPlanPpm, 0, LIMITS.ratePpm)) out.push(`orders.loadAtPlanPpm must be 0 to ${LIMITS.ratePpm}`);
  return out;
}

/** The plan figure an attempt can get, at each end of the error range. */
export type PlanRange = { lowPlanPpm: number; highPlanPpm: number };

/**
 * Hidden capacity, docs/plant_spec.md, kept in this one function. Plan form: a signed planner's
 * error, at least minus 999,999, and the plan figure is largest at the low end. Success form: the
 * hidden line capacity itself, which sets every station, so it times k may not pass 1,000,000.
 * Either way, over the whole range, the attempt's order rate must be exact in whole numbers, and a
 * random order chance may not pass 1,000,000. Those are the engine's refusals, found here before any
 * attempt instead of when one starts.
 */
function capacityErrorProblems(raw: Bag): string[] {
  const out: string[] = [];
  const form = raw.capacityForm ?? "plan";
  if (form !== "plan" && form !== "success") return ["capacityForm must be plan or success"];
  const error = raw.capacityError;
  if (error === null) return out;
  if (!isBag(error)) return ["capacityError must be null or an object"];
  out.push(...unknownKeys(error, ["lowPpm", "highPpm"], "capacityError"));
  const [low, high] = form === "plan" ? [LIMITS.planErrorLowPpm, LIMITS.planErrorHighPpm] : [0, LIMITS.ppm];
  if (!isWhole(error.lowPpm, low, high)) out.push(`capacityError.lowPpm must be ${low} to ${high}`);
  if (!isWhole(error.highPpm, low, high)) out.push(`capacityError.highPpm must be ${low} to ${high}`);
  if (out.length > 0) return out;
  const lowPpm = error.lowPpm as number;
  const highPpm = error.highPpm as number;
  if (lowPpm > highPpm) return ["capacityError.lowPpm must not be above highPpm"];

  const stations = goodStations(raw);
  if (form === "success" && stations && stations.some((row) => highPpm * row.k > LIMITS.ppm)) {
    out.push(`capacityError.highPpm x k must not pass ${LIMITS.ppm}`);
  }
  const orders = isBag(raw.orders) ? raw.orders : null;
  if (!orders || orders.pattern === "none" || (orders.pattern !== "steady" && orders.pattern !== "random")) return out;
  const load = orders.loadAtPlanPpm;
  if (load === undefined) return [...out, "orders.loadAtPlanPpm is required with a capacity error and an order stream"];
  if (!isWhole(load, 0, LIMITS.ratePpm)) return out;

  let planTop: number | null = null;
  if (form === "success") planTop = isWhole(raw.planCapacityPpm, 0, LIMITS.ppm) ? raw.planCapacityPpm : null;
  else if (stations) planTop = planCapacityPpm(stations, lowPpm);
  if (planTop === null) return out;
  const product = load * planTop;
  if (!Number.isSafeInteger(product)) return [...out, "capacityError's low end makes the order rate pass exact whole numbers"];
  const rate = (product - (product % PPM)) / PPM;
  const top = orders.pattern === "random" ? LIMITS.ppm : LIMITS.ratePpm;
  if (rate > top) out.push(`at capacityError's low end the order rate is ${rate}, above ${top}`);
  return out;
}

/** The decision event. Only the objective and the settle bound have a settled shape. */
function decisionProblems(raw: Bag): string[] {
  const decision = raw.decision;
  if (decision === null) return [];
  if (!isBag(decision)) return ["decision must be null or an object"];
  const out = unknownKeys(decision, ["menu", "objective", "settleGrowthMax", "predicted", "baselines", "timeBudget"], "decision");
  if (JSON.stringify(decision).length > LIMITS.decisionJsonLength) out.push(`decision must fit in ${LIMITS.decisionJsonLength} characters`);
  if (!isBetween(decision.settleGrowthMax, 0, 1)) out.push("decision.settleGrowthMax must be 0 to 1 jobs a round");
  const objective = decision.objective;
  if (!isBag(objective)) return [...out, "decision.objective must be an object"];
  out.push(...unknownKeys(objective, ["floorWipLimit", "outputShareMin", "backlogGrowthMax"], "decision.objective"));
  if (!isWhole(objective.floorWipLimit, 0, LIMITS.horizon)) out.push(`decision.objective.floorWipLimit must be 0 to ${LIMITS.horizon}`);
  if (!isBetween(objective.outputShareMin, 0, 1)) out.push("decision.objective.outputShareMin must be 0 to 1");
  if (!isBetween(objective.backlogGrowthMax, 0, 1)) out.push("decision.objective.backlogGrowthMax must be 0 to 1 jobs a round");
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
function handPlayProblems(raw: Bag, room: boolean): string[] {
  const out: string[] = [];
  if (room && raw.lineLength !== LIMITS.roomStations) out.push(`a room has exactly ${LIMITS.roomStations} stations`);
  if (raw.mode !== "slide") return out;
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
  errors.push(...orderProblems(raw), ...capacityErrorProblems(raw), ...generalParamProblems(raw), ...handPlayProblems(raw, options.room ?? false), ...decisionProblems(raw));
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

/** The same check as a type guard, for the server, which replaces its scenarioIsValid stand in with it. */
export function scenarioIsValid(raw: unknown, options: ValidateOptions = {}): raw is Scenario {
  return validateScenario(raw, options).ok;
}

/** A room's scenario, for the server's session route. */
export function roomScenarioIsValid(raw: unknown): raw is Scenario {
  return validateScenario(raw, { room: true }).ok;
}
