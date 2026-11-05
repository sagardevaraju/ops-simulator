/**
 * The engine. It owns the round order, order stream, plant values and job timestamps.
 * "The round" in docs/module_contract.md and docs/design/push_pull_simulator_design.md:
 *
 *   literal:  for k from L down to 1: finish(k), start(k), transfer(k). Then release.
 *   none:     all finish, all transfer, release, all start, each from L down to 1.
 *
 * Modules never see the setting. probe/round_contract.py is the reference.
 */
import { EngineError } from "./errors";
import { createMetrics, type MetricsSink } from "./metrics";
import { plantDraws, PPM, type PlantDraws } from "./plant";
import type { Emit, Job, Metrics, Module, RoundAction, RunSettings, State, Summary } from "./types";

export const ENGINE_VERSION = 1;

/**
 * Orders over one run, rate x horizon, at most. The validator on build/foundation refuses the same,
 * as LIMITS.ordersPerRun. Inferred: about 16 MB of waiting orders.
 */
export const ORDERS_PER_RUN = 2_000_000;

/** pendingHold's value for a release waiting for the next round's start. A holder is always 1 or more. */
export const HOLD_RELEASE = -1;

/** The largest holder number, so a holder never meets HOLD_RELEASE in the hash, where it is 4,294,967,295. */
const MOST_HOLDER = 4_294_967_294;

/**
 * Refuses an order rate whose run could bring more than ORDERS_PER_RUN orders, by the validator's
 * rule: refused when ratePpm x horizon is above ORDERS_PER_RUN x 1,000,000. The rate is compared
 * with a whole number quotient, so no product can lose precision. A random rate is at most
 * 1,000,000, so under the validator's horizon limit it never reaches the bound.
 */
function checkOrdersPerRun(settings: RunSettings, horizon: number): void {
  if (settings.orders.pattern === "none") return;
  const limit = ORDERS_PER_RUN * PPM;
  const most = (limit - limit % horizon) / horizon;
  if (settings.orders.ratePpm > most) {
    throw new EngineError("invalid_settings", `order rate ${settings.orders.ratePpm} over ${horizon} rounds passes ${ORDERS_PER_RUN} orders`);
  }
}

export const noEmit: Emit = () => {};

/** The explicit station order, L down to 1. */
export function stationOrder(lineLength: number): number[] {
  const order: number[] = [];
  for (let k = lineLength; k >= 1; k--) order.push(k);
  return order;
}

export function summarize(state: State): Summary {
  return { round: state.round, wip: state.nextJobId - 1 - state.shipped, shipped: state.shipped };
}

function exactFloorPpm(value: number): number {
  return (value - value % PPM) / PPM;
}

function whole(value: number, low: number, high: number): boolean {
  return Number.isInteger(value) && value >= low && value <= high;
}

function checkSettings(settings: RunSettings): void {
  const bad = (detail: string) => new EngineError("invalid_settings", detail);
  if (!whole(settings.lineLength, 1, 10)) throw bad(`line length ${settings.lineLength}`);
  if (settings.stations.length !== settings.lineLength) throw bad("one settings row per station");
  for (const station of settings.stations) {
    if (!whole(station.successPpm, 0, PPM)) throw bad(`success chance ${station.successPpm}`);
    if (!whole(station.k, 1, 20)) throw bad(`k ${station.k}`);
    if (!whole(station.breakdownStartPpm, 0, PPM)) throw bad(`breakdown chance ${station.breakdownStartPpm}`);
    if (!whole(station.breakdownLengthRounds, 0, 1_000_000)) throw bad(`breakdown length ${station.breakdownLengthRounds}`);
  }
  if (settings.orders.pattern === "random" && !whole(settings.orders.ratePpm, 0, PPM)) {
    throw bad(`random order rate ${settings.orders.ratePpm}`);
  }
  if (!Number.isInteger(settings.orders.ratePpm) || settings.orders.ratePpm < 0) {
    throw bad(`order rate ${settings.orders.ratePpm}`);
  }
}

/** The module's start, with the order stream the scenario asks for. */
export function createInitialState(module: Module, settings: RunSettings): State {
  checkSettings(settings);
  const state = module.initialState(settings.params, settings.lineLength, settings.mode);
  return settings.orders.pattern === "none" ? state : { ...state, backlog: [], ordersIn: state.nextJobId - 1 };
}

function inWindow(settings: RunSettings, station: number, round: number): boolean {
  return settings.breakdownWindows.some(
    (window) => window.station === station && round >= window.fromRound && round < window.fromRound + window.rounds,
  );
}

/** A station is down this round if a random outage, a press, a hold or an admin window says so. */
export function isDown(state: State, settings: RunSettings, station: number): boolean {
  return (state.downLeft[station] ?? 0) > 0 || (state.heldBy[station] ?? 0) > 0 || inWindow(settings, station, state.round);
}

/**
 * Start of a round: holds, breakdowns, then orders. A press, a hold or a release takes effect here
 * and never partway through a round. A station in a window, a press or a hold is not up, so it
 * draws no new outage. A hold leaves downLeft alone, so an outage under it still counts down.
 */
export function beginRound(state: State, draws: PlantDraws, settings: RunSettings): State {
  if (draws.round !== state.round) throw new EngineError("invariant_broken", `plant values for round ${draws.round}, state at ${state.round}`);
  let next = state;
  const downLeft = state.downLeft.slice();
  const pendingDown = state.pendingDown.slice();
  const heldBy = state.heldBy.slice();
  const pendingHold = state.pendingHold.slice();
  let changed = false;
  for (let k = 1; k <= state.lineLength; k++) {
    const hold = pendingHold[k]!;
    if (hold !== 0) {
      heldBy[k] = hold === HOLD_RELEASE ? 0 : hold;
      pendingHold[k] = 0;
      changed = true;
    }
    let left = downLeft[k]!;
    const before = left;
    if (left > 0) left--;
    if (pendingDown[k]! > 0) {
      left = Math.max(left, pendingDown[k]!);
      pendingDown[k] = 0;
      changed = true;
    }
    const startPpm = settings.stations[k - 1]!.breakdownStartPpm;
    if (startPpm > 0 && left === 0 && heldBy[k] === 0 && !inWindow(settings, k, state.round) && draws.breakdown(k) < startPpm) {
      left = settings.stations[k - 1]!.breakdownLengthRounds;
    }
    downLeft[k] = left;
    if (left !== before) changed = true;
  }
  if (changed) next = { ...next, downLeft, pendingDown, heldBy, pendingHold };

  if (next.backlog) {
    const { pattern, ratePpm } = settings.orders;
    let arrivals = 0;
    if (pattern === "steady") arrivals = exactFloorPpm(state.round * ratePpm) - exactFloorPpm((state.round - 1) * ratePpm);
    else if (pattern === "random") arrivals = draws.orders() < ratePpm ? 1 : 0;
    if (arrivals > 0) {
      const backlog = next.transient ? next.backlog : next.backlog.slice();
      for (let i = 0; i < arrivals; i++) backlog.push(state.round);
      next = { ...next, backlog, ordersIn: next.ordersIn + arrivals };
    }
  }
  return next;
}

/** Moves shippedNow into the shipped count and the metrics, after each hook. */
export function drainShipped(state: State, sink?: MetricsSink): State {
  if (state.shippedNow.length === 0) return state;
  if (sink) for (const job of state.shippedNow) sink.shipped(job, state.round);
  return { ...state, shipped: state.shipped + state.shippedNow.length, shippedNow: [] };
}

/**
 * The station's finish phase, from "k successes per job" in docs/plant_spec.md. An empty or down
 * machine wastes its value. Otherwise a value below successPpm adds 1 to the counter, and at k the
 * counter resets and the module's finish is told the job is done.
 */
export function finishStation(
  state: State,
  module: Module,
  draws: PlantDraws,
  settings: RunSettings,
  station: number,
  emit: Emit,
  sink?: MetricsSink,
): State {
  let next = state;
  let done = false;
  const busy = (state.zones[`machine.${station}`]?.length ?? 0) > 0;
  if (busy && !isDown(state, settings, station)) {
    const row = settings.stations[station - 1]!;
    if (draws.service(station) < row.successPpm) {
      const count = state.progress[station]! + 1;
      done = count >= row.k;
      const progress = state.progress.slice();
      progress[station] = done ? 0 : count;
      next = { ...state, progress };
    }
  }
  return drainShipped(module.finish(next, station, { done }, emit), sink);
}

/** Runs the module's start or transfer hook, then empties shippedNow. */
export function startStation(state: State, module: Module, station: number, emit: Emit, sink?: MetricsSink): State {
  return drainShipped(module.start(state, station, emit), sink);
}

export function transferStation(state: State, module: Module, station: number, emit: Emit, sink?: MetricsSink): State {
  return drainShipped(module.transfer(state, station, emit), sink);
}

/**
 * Fills in timestamps for jobs just released. Job j takes the arrival of the j-th waiting order.
 * With no order stream, work is always available, so arrival is the release round.
 */
export function stampNewJobs(before: State, after: State): State {
  const count = after.nextJobId - before.nextJobId;
  if (count === 0) return after;
  const waiting = before.backlog ? before.backlog.length : null;
  if (count < 0) throw new EngineError("invariant_broken", "job ids went backwards");
  if (waiting !== null && count > waiting) throw new EngineError("release_exceeds_orders", `${count} released, ${waiting} waiting`);
  const round = before.round;
  const jobs = after.transient ? after.jobs : { ...after.jobs };
  for (let i = 0; i < count; i++) {
    const id = before.nextJobId + i;
    const job: Job | undefined = jobs[id];
    if (!job) throw new EngineError("invariant_broken", `new job ${id} is not on the floor`);
    jobs[id] = { ...job, arrival: before.backlog ? before.backlog[i]! : round, released: round };
  }
  if (after.transient && before.backlog) {
    before.backlog.splice(0, count);
    return after;
  }
  return { ...after, jobs, backlog: before.backlog ? before.backlog.slice(count) : null };
}

export function releaseStep(state: State, module: Module, draws: PlantDraws, settings: RunSettings, emit: Emit, sink?: MetricsSink): State {
  const waiting = state.backlog ? state.backlog.length : null;
  const value = settings.releasePacing === "random" ? draws.release() : null;
  return drainShipped(stampNewJobs(state, module.release(state, waiting, { value }, emit)), sink);
}

/** One station's literal turn. Check round (item 30) runs turns one at a time on a clean copy. */
export function literalTurn(state: State, module: Module, draws: PlantDraws, settings: RunSettings, station: number, emit: Emit, sink?: MetricsSink): State {
  const finished = finishStation(state, module, draws, settings, station, emit, sink);
  const started = startStation(finished, module, station, emit, sink);
  return transferStation(started, module, station, emit, sink);
}

/** Holds a press until the next round's start. */
export function holdPress(state: State, station: number, rounds: number): State {
  const pendingDown = state.pendingDown.slice();
  pendingDown[station] = Math.max(pendingDown[station] ?? 0, rounds);
  return { ...state, pendingDown };
}

/**
 * An untimed hold (inferred, not on the slides): any player or instructor takes a station down, and
 * it stays down until the same person brings it back up. Like a press it waits in pendingHold for
 * the next round's start. Bringing up a hold that has not taken effect yet simply cancels it.
 * Refused: taking down a station already held or about to be, bringing up a station that is not
 * held, and bringing up a station someone else holds.
 */
export function holdStation(state: State, station: number, down: boolean, by: number): State {
  if (!whole(station, 1, state.lineLength)) throw new EngineError("bad_target", `station ${station}`);
  if (!whole(by, 1, MOST_HOLDER)) throw new EngineError("bad_target", `holder ${by}`);
  const held = state.heldBy[station]!;
  const pending = state.pendingHold[station]!;
  const pendingHold = state.pendingHold.slice();
  if (down) {
    if (held > 0) throw new EngineError("bad_target", `station ${station} is already held down`);
    if (pending > 0) throw new EngineError("bad_target", `station ${station} already goes down next round`);
    pendingHold[station] = by;
  } else if (pending > 0) {
    if (by !== pending) throw new EngineError("not_your_turn", `station ${station} was taken down by ${pending}, so only ${pending} can bring it back up`);
    pendingHold[station] = 0;
  } else if (held > 0) {
    if (by !== held) throw new EngineError("not_your_turn", `station ${station} is held down by ${held}, so only ${held} can bring it back up`);
    if (pending === HOLD_RELEASE) throw new EngineError("bad_target", `station ${station} already comes back up next round`);
    pendingHold[station] = HOLD_RELEASE;
  } else {
    throw new EngineError("bad_target", `station ${station} is not held down`);
  }
  return { ...state, pendingHold };
}

/**
 * Conservation at the end of a round. Normally the module's full check. Inside runGame the counts
 * are checked every round, and the full check, which costs time in proportion to WIP, runs at least
 * every WIP / 16 rounds and at the end of the game. So up to 31 jobs it still runs every round.
 */
function checkRound(state: State, module: Module): void {
  if (!state.transient) {
    module.invariant(state);
    return;
  }
  const made = state.nextJobId - 1;
  const floor = made - state.shipped;
  let inZones = 0;
  for (const id in state.zones) inZones += state.zones[id]!.length;
  if (inZones !== floor) throw new EngineError("invariant_broken", `${inZones} jobs in zones, ${floor} on the floor`);
  if (state.backlog && state.ordersIn !== state.backlog.length + made) {
    throw new EngineError("invariant_broken", `${state.ordersIn} orders in, ${state.backlog.length} waiting, ${made} released`);
  }
  if (state.round % Math.max(1, floor >>> 4) === 0) module.invariant(state);
}

/** Copies what runGame will change in place, so the caller's state is left alone. */
function ownState(state: State): State {
  const zones: Record<string, number[]> = {};
  for (const id in state.zones) zones[id] = state.zones[id]!.slice();
  return { ...state, transient: true, jobs: { ...state.jobs }, zones, backlog: state.backlog ? state.backlog.slice() : null };
}

function releaseState(state: State): State {
  const released = { ...state };
  delete released.transient;
  return released;
}

/**
 * One whole round under the rules. Hand play goes through src/core/replay.ts, so the only actions
 * here are breakdown presses and holds, which any member may make and which take effect next round.
 * Conservation is checked at the end of every round.
 */
export function runRound(
  state: State,
  module: Module,
  draws: PlantDraws,
  settings: RunSettings,
  actions: readonly RoundAction[],
  emit: Emit,
  sink?: MetricsSink,
): State {
  let next = beginRound(state, draws, settings);
  const order = stationOrder(state.lineLength);
  if (settings.handOff === "literal") {
    for (const k of order) next = literalTurn(next, module, draws, settings, k, emit, sink);
    next = releaseStep(next, module, draws, settings, emit, sink);
  } else {
    for (const k of order) next = finishStation(next, module, draws, settings, k, emit, sink);
    for (const k of order) next = transferStation(next, module, k, emit, sink);
    next = releaseStep(next, module, draws, settings, emit, sink);
    for (const k of order) next = startStation(next, module, k, emit, sink);
  }
  for (const action of actions) {
    next = action.kind === "hold" ? holdStation(next, action.station, action.down, action.by) : holdPress(next, action.station, action.rounds);
  }
  checkRound(next, module);
  if (sink) sink.endRound(next);
  return { ...next, round: next.round + 1 };
}

export type GameResult = { state: State; metrics: Metrics };

/**
 * A whole batch run, horizon rounds with the first warmUp not measured. Measures game rounds
 * warmUp + 1 to horizon, which is the gate's rounds warmup to horizon - 1. A sink must not keep the
 * state it is handed past that call, since jobs and zones change in place during the run.
 */
export function runGame(
  module: Module,
  settings: RunSettings,
  run: { horizon: number; warmUp: number; emit?: Emit; sink?: MetricsSink },
): GameResult {
  if (!Number.isInteger(run.horizon) || !Number.isInteger(run.warmUp) || run.warmUp < 0 || run.warmUp >= run.horizon) {
    throw new EngineError("invalid_settings", `warm up ${run.warmUp} must be below horizon ${run.horizon}`);
  }
  checkOrdersPerRun(settings, run.horizon);
  const metrics = createMetrics(settings, run.warmUp);
  const extra = run.sink;
  const sink: MetricsSink = extra
    ? {
        shipped(job, round) {
          metrics.shipped(job, round);
          extra.shipped(job, round);
        },
        endRound(state) {
          metrics.endRound(state);
          extra.endRound(state);
        },
      }
    : metrics;
  const emit = run.emit ?? noEmit;
  let state = ownState(createInitialState(module, settings));
  for (let t = 1; t <= run.horizon; t++) {
    state = runRound(state, module, plantDraws(settings, t), settings, [], emit, sink);
  }
  const final = releaseState(state);
  module.invariant(final);
  return { state: final, metrics: metrics.finish(final) };
}
