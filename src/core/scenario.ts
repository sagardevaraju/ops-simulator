/**
 * The versioned scenario format, "Scenario fields" in docs/data_model.md, with its stated limits.
 * Share links, saved scenarios and a session's copy all use this one object.
 */
import { ENGINE_VERSION } from "./engine";
import { MAX_SEED, PLANT_VERSION, PPM } from "./plant";
import type { Scenario, StationSettings, Versions } from "./types";

export const SCENARIO_SCHEMA = 1;
export const APP_VERSION = 1;
export const METHODS_VERSION = 1;

export const CURRENT_VERSIONS: Versions = {
  app: APP_VERSION,
  engine: ENGINE_VERSION,
  plant: PLANT_VERSION,
  methods: METHODS_VERSION,
};

export const LIMITS = {
  labelLength: 60,
  methodIdLength: 40,
  lineLength: 10,
  stationK: 20,
  horizon: 100_000,
  replications: 10_000,
  guidedRounds: 20,
  cards: 100,
  seed: MAX_SEED,
  ppm: PPM,
  /** The top of push's release rate. Steady orders may pass 1 a round: 1.1 x a plan of 1.0 is 1.1. Inferred. */
  ratePpm: 2_000_000,
  /**
   * Steady orders: the engine runs any whole rate whose round by rate product stays exact, at the
   * plant's top round of 1,000,000, so the validator accepts the same.
   */
  steadyRatePpm: 9_007_199_254,
  /** The plan form's planner's error, signed. The top is inferred: a plan figure half of capacity. */
  planErrorLowPpm: -999_999,
  planErrorHighPpm: 1_000_000,
  /** Room play is hand play, so a room has three stations. */
  roomStations: 3,
  /** Orders over one run, rate x horizon: about 16 MB of waiting orders at most. Inferred, and the engine should refuse the same. */
  ordersPerRun: 2_000_000,
  /** Nesting depth of the whole scenario. The deepest real field, decision, sits at 3. Inferred. */
  depth: 8,
  /** Inferred, so a pasted link cannot carry an endless list. */
  breakdownWindows: 100,
  paramListLength: 12,
  decisionJsonLength: 4_096,
} as const;

export const SCENARIO_FIELDS = [
  "schema",
  "label",
  "versions",
  "method",
  "params",
  "lineLength",
  "mode",
  "handOff",
  "handPlaySeed",
  "decisionSeed",
  "stations",
  "breakdownWindows",
  "capacityForm",
  "capacityError",
  "planCapacityPpm",
  "orders",
  "releasePacing",
  "horizon",
  "warmUp",
  "replications",
  "guidedRounds",
  "decision",
] as const satisfies readonly (keyof Scenario)[];

export function plainStation(successPpm: number, k = 1): StationSettings {
  return { successPpm, k, breakdownStartPpm: 0, breakdownLengthRounds: 0 };
}

/** A complete scenario at the current versions: a base plant with no order stream, for a caller to adjust. */
export function baseScenario(over: Partial<Scenario> & Pick<Scenario, "method" | "params">): Scenario {
  const lineLength = over.lineLength ?? 3;
  return {
    schema: SCENARIO_SCHEMA,
    label: "",
    versions: CURRENT_VERSIONS,
    lineLength,
    mode: "batch",
    handOff: "literal",
    handPlaySeed: 0,
    decisionSeed: 0,
    stations: Array.from({ length: lineLength }, () => plainStation(800_000)),
    breakdownWindows: [],
    capacityError: null,
    planCapacityPpm: 800_000,
    orders: { pattern: "none", ratePpm: 0 },
    releasePacing: "even",
    horizon: 5_000,
    warmUp: 1_000,
    replications: 200,
    guidedRounds: 2,
    decision: null,
    ...over,
  };
}
