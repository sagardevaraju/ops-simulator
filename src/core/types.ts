/**
 * Shared types. Item 8 of the design, with fields from docs/module_contract.md,
 * docs/plant_spec.md and docs/data_model.md. All rates and chances are whole numbers
 * in parts per million, and all times are in rounds.
 */

export type CardType = "K" | "P" | "M" | "C";
/** A value, since cards have no identity. */
export type CardRef = { type: CardType; owner: number };
export type Card = CardRef;
export type Job = { id: number; card: CardRef | null; arrival: number; released: number };

export type Params = Readonly<Record<string, number | number[]>>;

export type State = {
  // Engine owned.
  /** The game round, from 1. The plant key uses round - 1. */
  round: number;
  /** Read only, the method's settings. */
  params: Params;
  lineLength: number;
  nextJobId: number;
  shipped: number;
  /** Arrival round of each waiting order, null when work is always available. */
  backlog: number[] | null;
  /** By station. Index 0 is unused so station numbers match the slides. */
  progress: number[];
  downLeft: number[];
  pendingDown: number[];
  /** Who holds each station down with an untimed hold: 0 when not held, else the holder's number. */
  heldBy: number[];
  /**
   * A hold or a release waiting for the next round's start: 0 for nothing waiting, the holder's
   * number for "take down", HOLD_RELEASE (-1) for "bring up".
   */
  pendingHold: number[];
  /**
   * Orders in so far, counting slide setup jobs as orders already in. Used only for conservation
   * with an order stream, and never hashed.
   */
  ordersIn: number;
  /**
   * Set only inside runGame, which owns its state outright. Then jobs, zone arrays and backlog are
   * changed in place, so a batch round costs the same at any WIP. Results are identical, and
   * tests/methods/contract.test.ts checks that for every module. Never hashed.
   */
  transient?: true;
  // Changed by modules through src/methods/shared.ts.
  /** Jobs on the floor. */
  jobs: Record<number, Job>;
  /** Job ids, always ascending. */
  zones: Record<string, number[]>;
  /** Free cards by box. */
  boxes: Record<string, number>;
  /**
   * Cards in a box that is not their owner's, a wrong state only hand play can reach. Each also
   * counts in boxes. Kept so a card keeps its own type and owner when pulled out again.
   * A box with none has no key.
   */
  strayCards: Record<string, CardRef[]>;
  /** Emptied into metrics by the engine after each hook, never hashed. */
  shippedNow: Job[];
};

export type Zone = {
  /** For example inbound.2, machine.2, outbound.3, box.C.0. */
  id: string;
  kind: "inbound" | "machine" | "outbound" | "box";
  /** 0 for the whole line. */
  station: number;
  /** 1 for a machine. */
  limit: number | null;
  label: string;
  art: string;
};

export type Token = { kind: "job" | "card"; cardType?: CardType; label: string; art: string };

export type ParamSpec = {
  id: string;
  label: string;
  unit: "cards" | "jobs" | "ppm";
  /**
   * byLoop has one value per loop at any line length. byRound is a list with one value per round,
   * such as MRP's release schedule, and its length does not depend on the line.
   */
  shape: "one" | "byLoop" | "byRound";
  min: number;
  max: number;
  slide: number | number[];
  /** True for the value a player commits to. */
  decision: boolean;
};

/** wip counts every job on the floor. */
export type Summary = { round: number; wip: number; shipped: number };

export type RuleEvent = {
  phase: "finish" | "start" | "transfer" | "release";
  station: number;
  rule: string;
  zones: string[];
};
export type Emit = (event: RuleEvent) => void;

export type Rule = { id: string; text: string; source: string };

export type FinishDraw = { done: boolean };
export type ReleaseDraw = { value: number | null };

export type Mode = "slide" | "batch";
export type HandOff = "literal" | "none";

export type Module = {
  id: string;
  version: number;
  supports: { batch: boolean; handPlay: boolean; guided: boolean };
  params: ParamSpec[];
  /** Layout and art keys for the three station board. A batch run at another line length still gets its zones from initialState. */
  zones: Zone[];
  tokens: Token[];
  /** Where a hand play release takes its card from, null for a method with no cards. */
  releaseBox: string | null;
  initialState(params: Params, lineLength: number, mode: Mode): State;
  release(state: State, ordersWaiting: number | null, draw: ReleaseDraw, emit: Emit): State;
  finish(state: State, station: number, draw: FinishDraw, emit: Emit): State;
  start(state: State, station: number, emit: Emit): State;
  transfer(state: State, station: number, emit: Emit): State;
  /** Checks conservation only, never whether a rule was followed. Throws invariant_broken. */
  invariant(state: State): void;
  rules: Rule[];
};

// Plant and settings.

/** One station's settings, per "Scenario fields" in docs/data_model.md. */
export type StationSettings = {
  successPpm: number;
  k: number;
  breakdownStartPpm: number;
  breakdownLengthRounds: number;
};
export type Station = StationSettings;

/** fromRound is a game round. */
export type BreakdownWindow = { station: number; fromRound: number; rounds: number };

export type OrderPattern = "none" | "steady" | "random";
/**
 * With a capacity error, ratePpm is set for each attempt as loadAtPlanPpm x the plan figure,
 * so loadAtPlanPpm is needed then. Otherwise ratePpm is used as given.
 */
export type Orders = { pattern: OrderPattern; ratePpm: number; loadAtPlanPpm?: number };
export type CapacityForm = "plan" | "success";
export type ReleasePacing = "even" | "random";

export type PlantSettings = {
  plantVersion: number;
  seed: number;
  attempt: number;
  replication: number;
  stations: StationSettings[];
  breakdownWindows: BreakdownWindow[];
  orders: Orders;
  releasePacing: ReleasePacing;
};

/** What the engine needs for one game, with any hidden capacity already applied. */
export type RunSettings = PlantSettings & {
  lineLength: number;
  handOff: HandOff;
  mode: Mode;
  params: Params;
  /** The planner's figure for this attempt, jobs a round in parts per million. Never hashed. */
  planCapacityPpm: number;
  /** The signed planner's error drawn for this attempt, null with no capacity error or under the success form. */
  planErrorPpm: number | null;
};

export type Versions = { app: number; engine: number; plant: number; methods: number };

/** Type only here. Item 11 builds the validator. */
export type Scenario = {
  schema: number;
  label: string;
  versions: Versions;
  method: string;
  params: Params;
  lineLength: number;
  mode: Mode;
  handOff: HandOff;
  handPlaySeed: number;
  decisionSeed: number;
  stations: StationSettings[];
  breakdownWindows: BreakdownWindow[];
  /** plan by default. success scales every station instead, for E2b and the deck's robustness row. */
  capacityForm?: CapacityForm;
  /**
   * Under the plan form, the signed planner's error range, at least minus 999,999. Under the success
   * form, the range of the hidden line capacity itself, as before.
   */
  capacityError: { lowPpm: number; highPpm: number } | null;
  /** Ignored under the plan form when capacityError is set, since each attempt derives its own. */
  planCapacityPpm: number;
  orders: Orders;
  releasePacing: ReleasePacing;
  horizon: number;
  warmUp: number;
  replications: number;
  guidedRounds: number;
  /** Gate output, so its parts stay open until the gate settles them. */
  decision: {
    menu: unknown;
    /**
     * Floor WIP at most the limit, output at least this share of the ceiling, and, where orders are
     * below true capacity, an outside backlog growing by at most this many jobs a round.
     */
    objective: { floorWipLimit: number; outputShareMin: number; backlogGrowthMax: number };
    /** The floor settles when the upper end of its growth interval is at most this, jobs a round. */
    settleGrowthMax: number;
    predicted: unknown;
    baselines: unknown;
    timeBudget: unknown;
  } | null;
};

/** Type only here. Item 11 builds the validator. */
export type ValidationResult = { ok: true; warnings: string[] } | { ok: false; errors: string[] };

// Actions.

export type BreakdownAction = { kind: "breakdown"; station: number; rounds: number };
/**
 * An untimed hold: down true takes the station down, down false brings it back up. by is who made
 * it, 1 in a solo game and the seat number in a group game. Only the holder can bring it up.
 */
export type HoldAction = { kind: "hold"; station: number; down: boolean; by: number };
/** What runRound accepts: actions that wait for the next round's start. */
export type RoundAction = BreakdownAction | HoldAction;
export type MoveAction = {
  kind: "move";
  station: number;
  fromZone: string;
  toZone: string;
  token: "job" | "card";
  cardType?: CardType;
  owner?: number;
};
export type ActionBody =
  | { kind: "finish" | "start"; station: number }
  | MoveAction
  | { kind: "release"; count: number }
  | BreakdownAction
  | HoldAction
  | { kind: "endTurn"; station: number }
  | { kind: "rewind"; toRound: number }
  | { kind: "propose"; method: string; value: number; prediction: number[] }
  | { kind: "committed"; attempt: number }
  | { kind: "checkRound" };

/** hash and summary are null on a server written marker, and clients skip the check there. */
export type Action = {
  seq: number;
  actionId: string;
  seat: number;
  round: number;
  hash: number | null;
  summary: Summary | null;
  flagged: boolean;
} & ActionBody;

// Metrics, never hashed, so ordinary numbers are fine.

export type Metrics = {
  rounds: number;
  /** Jobs shipped per round in the measured window. */
  throughput: number;
  /** Mean over the measured window, sampled at the end of each round. */
  floorWip: number;
  backlog: number;
  openOrders: number;
  /** Mean of ship minus release for jobs that ship in the window. Null when none ship. */
  floorCycleTime: number | null;
  /** Mean of ship minus arrival for jobs that ship in the window. Null with no order stream. */
  customerWait: number | null;
  jobsMeasured: number;
  /** Orders outside plus jobs on the floor at the end. With no order stream, jobs on the floor. */
  unfinishedOrders: number;
  /** Ages at the last round. Null with no order stream. */
  unfinishedAgeMean: number | null;
  unfinishedAgeMax: number | null;
  /** Change per round from the first measured round to the last. */
  backlogGrowth: number;
  floorGrowth: number;
  /** Share of measured rounds with an order still outside after release. Null with no order stream. */
  heldFraction: number | null;
  /** Lowest station capacity, jobs per round, including random downtime. */
  minCapacity: number;
  utilization: number | null;
  /**
   * Order rate over minCapacity, or for push with no orders the release rate over minCapacity.
   * Infinity when a positive rate meets capacity 0, and null when no rate applies.
   */
  load: number | null;
  /** throughput x floorCycleTime, a check against floorWip and never used to calculate it. */
  littleWip: number | null;
  littleTotal: number | null;
  flags: {
    utilizationAtOrAbove100: boolean;
    loadAtOrAbove100: boolean;
    backlogGrowing: boolean;
    floorGrowing: boolean;
  };
};

export type EngineErrorCode =
  | "plant_index_out_of_range"
  | "invariant_broken"
  | "release_exceeds_orders"
  | "rewind_out_of_range"
  | "replay_failed"
  | "invalid_settings"
  | "not_your_turn"
  | "zone_empty"
  | "machine_full"
  | "job_stuck_in_machine"
  | "already_tried"
  | "bad_target"
  | "card_would_be_lost";
