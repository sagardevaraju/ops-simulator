/**
 * One versioned validator, in two parts, item 11 of the design. This file is the shared part: shape
 * and limits, importable by the server, with no engine run and no method code. The browser only
 * warnings are in src/core/scenarioWarnings.ts.
 *
 * Each method's params are checked against src/core/methodCatalog.ts, a plain data copy of every
 * module's ParamSpec, since the server may not reach src/methods. So the server refuses whatever the
 * browser refuses, and both refuse what the engine would refuse at the start of a run.
 */
import { METHOD_CATALOG, PUSH_RATE_MAX_PPM, type CatalogEntry } from "./methodCatalog";
import { planCapacityPpm, PPM } from "./plant";
import { CURRENT_VERSIONS, LIMITS, SCENARIO_FIELDS, SCENARIO_SCHEMA } from "./scenario";
import type { Scenario, StationSettings, ValidationResult, Versions } from "./types";

type Bag = Record<string, unknown>;

export type ValidateOptions = {
  /** The method catalog, METHOD_CATALOG unless a test passes another. */
  methods?: readonly CatalogEntry[];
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
  const top = orders.pattern === "random" ? LIMITS.ppm : LIMITS.steadyRatePpm;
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
  const form = raw.capacityForm === undefined ? "plan" : raw.capacityForm;
  if (form !== "plan" && form !== "success") return ["capacityForm must be plan or success, or left out"];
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
  const top = orders.pattern === "random" ? LIMITS.ppm : LIMITS.steadyRatePpm;
  if (rate > top) out.push(`at capacityError's low end the order rate is ${rate}, above ${top}`);
  return out;
}

/**
 * The largest plan figure an attempt can get: under the plan form, at the low end of the error range,
 * and otherwise the scenario's own. Null when the stations or range are not valid.
 */
function largestPlanPpm(raw: Bag): number | null {
  const form = raw.capacityForm === undefined ? "plan" : raw.capacityForm;
  const error = raw.capacityError;
  if (form === "plan" && isBag(error) && isWhole(error.lowPpm, LIMITS.planErrorLowPpm, LIMITS.planErrorHighPpm)) {
    const stations = goodStations(raw);
    return stations ? planCapacityPpm(stations, error.lowPpm) : null;
  }
  return isWhole(raw.planCapacityPpm, 0, LIMITS.ppm) ? raw.planCapacityPpm : null;
}

/**
 * A rate decision given as a share of plan, as runSettings takes it: the release rate is
 * floor(share x plan / 1,000,000), which must stay exact and within push's limit over the whole
 * error range.
 */
export function shareOfPlanProblems(raw: unknown, shareOfPlanPpm: number): string[] {
  if (!isBag(raw)) return ["a scenario must be an object"];
  if (!isWhole(shareOfPlanPpm, 0, LIMITS.ratePpm)) return [`a share of plan must be 0 to ${LIMITS.ratePpm}`];
  const plan = largestPlanPpm(raw);
  if (plan === null) return [];
  const product = shareOfPlanPpm * plan;
  if (!Number.isSafeInteger(product)) return ["this share of plan passes exact whole numbers at the low end of the error range"];
  const rate = (product - (product % PPM)) / PPM;
  return rate > PUSH_RATE_MAX_PPM ? [`a share of ${shareOfPlanPpm} gives a release rate of ${rate}, above push's ${PUSH_RATE_MAX_PPM}`] : [];
}

/** The top of the decision game's rate slider, 1.20 of plan, a proposal in the design's "Decision game". */
export const RATE_SHARE_MAX_PPM = 1_200_000;

/** The decision event. Only the objective and the settle bound have a settled shape. */
function decisionProblems(raw: Bag): string[] {
  const decision = raw.decision;
  if (decision === null) return [];
  if (!isBag(decision)) return ["decision must be null or an object"];
  const out = unknownKeys(decision, ["menu", "objective", "settleGrowthMax", "predicted", "baselines", "timeBudget"], "decision");
  if (JSON.stringify(decision).length > LIMITS.decisionJsonLength) out.push(`decision must fit in ${LIMITS.decisionJsonLength} characters`);
  if (raw.capacityError !== null) out.push(...shareOfPlanProblems(raw, RATE_SHARE_MAX_PPM).map((text) => `decision: ${text}`));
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

/**
 * Hand play always has three stations, literal hand off, k = 1 and the slide's card counts. A room is
 * hand play for a group, so it must be hand play.
 */
function handPlayProblems(raw: Bag, room: boolean): string[] {
  const out: string[] = [];
  if (room && raw.lineLength !== LIMITS.roomStations) out.push(`a room has exactly ${LIMITS.roomStations} stations`);
  if (room && raw.mode !== "slide") out.push("a room plays by hand, so mode must be slide");
  if (raw.mode !== "slide") return out;
  if (raw.lineLength !== 3) out.push("hand play has exactly 3 stations");
  if (raw.handOff !== "literal") out.push("hand play is always literal");
  if (Array.isArray(raw.stations) && raw.stations.some((row: unknown) => isBag(row) && row.k !== 1)) out.push("hand play uses k = 1");
  return out;
}

function sameValue(a: unknown, b: unknown): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function methodProblems(raw: Bag, methods: readonly CatalogEntry[]): string[] {
  const entry = methods.find((method) => method.id === raw.method);
  if (!entry) return [`method ${String(raw.method)} is not in the method list`];
  if (!isBag(raw.params)) return [];
  const out: string[] = [];
  const params = raw.params;
  if (raw.mode === "batch" && !entry.supports.batch) out.push(`${entry.id} has no batch runs`);
  if (raw.mode === "slide" && !entry.supports.handPlay) out.push(`${entry.id} has no hand play`);
  if (raw.mode === "slide" && entry.slideLineLength !== null && raw.lineLength !== entry.slideLineLength) {
    out.push(`${entry.id}'s slide start has ${entry.slideLineLength} stations`);
  }
  out.push(...unknownKeys(params, entry.params.map((spec) => spec.id), "params"));
  for (const spec of entry.params) {
    const value = params[spec.id];
    if (value === undefined) {
      const required = spec.required === true || (typeof spec.required === "object" && params[spec.required.unless.param] !== spec.required.unless.value);
      if (required) out.push(`params.${spec.id} is required`);
      continue;
    }
    const list: unknown[] = Array.isArray(value) ? value : [value];
    if (Array.isArray(value) !== (spec.shape !== "one")) out.push(`params.${spec.id} has the wrong shape`);
    else if (Array.isArray(value) && spec.length) {
      const want = "stationsPlus" in spec.length ? (isWhole(raw.lineLength, 1, LIMITS.lineLength) ? raw.lineLength + spec.length.stationsPlus : null) : null;
      if (want !== null && value.length !== want) out.push(`params.${spec.id} needs ${want} values`);
      if ("most" in spec.length && (value.length < 1 || value.length > spec.length.most)) out.push(`params.${spec.id} needs 1 to ${spec.length.most} values`);
    }
    if (!list.every((item) => isWhole(item, spec.min, spec.max))) out.push(`params.${spec.id} must be ${spec.min} to ${spec.max}`);
    if (raw.mode === "slide" && !sameValue(value, spec.slide)) out.push(`hand play uses the slide's value for params.${spec.id}`);
  }
  return out;
}

/** True when no object or list nests deeper than the limit. Iterative, so a deep value cannot overflow the stack. */
function depthWithin(value: unknown, limit: number): boolean {
  const stack: [unknown, number][] = [[value, 1]];
  while (stack.length > 0) {
    const [item, depth] = stack.pop()!;
    if (typeof item !== "object" || item === null) continue;
    if (depth > limit) return false;
    for (const child of Object.values(item)) stack.push([child, depth + 1]);
  }
  return true;
}

/** Orders over a whole run, at the attempt's largest rate, may not pass LIMITS.ordersPerRun. */
function ordersPerRunProblems(raw: Bag): string[] {
  const orders = raw.orders;
  if (!isBag(orders) || orders.pattern !== "steady" || !isWhole(raw.horizon, 1, LIMITS.horizon)) return [];
  let rate = isWhole(orders.ratePpm, 0, LIMITS.steadyRatePpm) ? orders.ratePpm : 0;
  if (raw.capacityError !== null && isWhole(orders.loadAtPlanPpm, 0, LIMITS.ratePpm)) {
    const plan = largestPlanPpm(raw);
    if (plan !== null && Number.isSafeInteger(orders.loadAtPlanPpm * plan)) rate = Math.max(rate, Math.floor((orders.loadAtPlanPpm * plan) / PPM));
  }
  const total = rate * raw.horizon;
  return total > LIMITS.ordersPerRun * PPM ? [`orders over the run could reach ${Math.round(total / 100_000) / 10}, above ${LIMITS.ordersPerRun}`] : [];
}

/** Shape and limits. Refuses impossible values, and never runs the engine. */
export function validateScenario(raw: unknown, options: ValidateOptions = {}): ValidationResult {
  if (!isBag(raw)) return { ok: false, errors: ["a scenario must be an object"] };
  if (!depthWithin(raw, LIMITS.depth)) return { ok: false, errors: [`a scenario may nest at most ${LIMITS.depth} levels deep`] };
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

  errors.push(...ordersPerRunProblems(raw));
  errors.push(...methodProblems(raw, options.methods ?? METHOD_CATALOG));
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
