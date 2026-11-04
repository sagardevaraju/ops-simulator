/**
 * The state hash, and hand play as a log of actions. "Free moves" in docs/module_contract.md sets
 * the physical limits. A wrong board is allowed, as it was in class, as long as jobs and cards are
 * conserved. Turns run 3, 2, 1 and are worked out from the log, so they are not part of the state.
 */
import {
  beginRound,
  createInitialState,
  drainShipped,
  finishStation,
  HOLD_RELEASE,
  holdPress,
  holdStation,
  noEmit,
  stampNewJobs,
  startStation,
} from "./engine";
import { EngineError } from "./errors";
import { fnv1aWords } from "./rng";
import { plantDraws } from "./plant";
import type { Action, ActionBody, CardRef, CardType, Emit, Job, Module, MoveAction, RunSettings, State } from "./types";

const CARD_CODE: Record<CardType, number> = { K: 1, P: 2, M: 3, C: 4 };
const NULL_BACKLOG = 4_294_967_295;

/** Code unit order, so the result cannot depend on a browser's language settings. */
function sortedKeys(record: Record<string, unknown>): string[] {
  return Object.keys(record).sort();
}

/**
 * The hash list from docs/module_contract.md, in order. It leaves out player move order and
 * metrics. Anything that is not a whole number from 0 to 2^32 - 1 throws, so floating point
 * cannot reach the hash.
 */
export function canonicalList(state: State): number[] {
  const list: number[] = [state.round];
  for (const id of sortedKeys(state.params)) {
    const value = state.params[id]!;
    if (typeof value === "number") list.push(value);
    else list.push(value.length, ...value);
  }
  list.push(state.nextJobId, state.shipped, ...state.progress, ...state.downLeft, ...state.pendingDown);
  for (const id of sortedKeys(state.zones)) {
    const ids = state.zones[id]!;
    list.push(ids.length, ...ids);
  }
  for (const id of sortedKeys(state.boxes)) list.push(state.boxes[id]!);
  const jobIds = Object.keys(state.jobs)
    .map(Number)
    .sort((a, b) => a - b);
  for (const id of jobIds) {
    const job = state.jobs[id]!;
    list.push(job.id, job.card ? CARD_CODE[job.card.type] : 0, job.card ? job.card.owner : 0, job.arrival, job.released);
  }
  if (state.backlog === null) list.push(NULL_BACKLOG);
  else list.push(state.backlog.length, ...state.backlog);
  // Only a wrong board has stray cards, so every other hash is unchanged by this part.
  const boxIds = sortedKeys(state.boxes);
  for (const id of sortedKeys(state.strayCards)) {
    const strays = state.strayCards[id]!;
    list.push(boxIds.indexOf(id), strays.length);
    for (const card of strays) list.push(CARD_CODE[card.type], card.owner);
  }
  // Only a game with a hold has a nonzero entry here, so every other hash is unchanged by this part.
  // It opens with 4,294,967,295, which no stray box index can be, and HOLD_RELEASE hashes as 4,294,967,295.
  if (state.heldBy.some((by) => by !== 0) || state.pendingHold.some((hold) => hold !== 0)) {
    list.push(NULL_BACKLOG, ...state.heldBy, ...state.pendingHold.map((hold) => (hold === HOLD_RELEASE ? NULL_BACKLOG : hold)));
  }
  for (const value of list) {
    if (!Number.isInteger(value) || value < 0 || value > NULL_BACKLOG) {
      throw new EngineError("invariant_broken", `hashed value ${value} is not a whole 32 bit number`);
    }
  }
  return list;
}

export function hashState(state: State): number {
  return fnv1aWords(canonicalList(state));
}

export type HandGame = {
  state: State;
  /** The station whose turn it is. */
  active: number;
  /**
   * Stations that can no longer finish this round: they used their one try, or a job entered their
   * machine this round, since a job started this round first tries next round (docs/plant_spec.md).
   */
  tried: readonly number[];
  /** The state at the start of each round so far, index round - 1, for rewind. */
  roundStarts: readonly State[];
};

/** Hand play is always literal and three stations. */
export function startHandGame(module: Module, settings: RunSettings): HandGame {
  if (!module.supports.handPlay) throw new EngineError("invalid_settings", `${module.id} has no hand play`);
  if (settings.handOff !== "literal" || settings.lineLength !== 3 || settings.mode !== "slide") {
    throw new EngineError("invalid_settings", "hand play is literal, three stations, from the slide start");
  }
  if (settings.stations.some((station) => station.k !== 1)) throw new EngineError("invalid_settings", "hand play uses k = 1");
  const state = beginRound(createInitialState(module, settings), plantDraws(settings, 1), settings);
  module.invariant(state);
  return { state, active: settings.lineLength, tried: [], roundStarts: [state] };
}

function insertAscending(ids: readonly number[], id: number): number[] {
  const next = ids.slice();
  let at = next.length;
  while (at > 0 && next[at - 1]! > id) at--;
  next.splice(at, 0, id);
  return next;
}

function cardOfBox(box: string): CardRef {
  const match = /^box\.([KPMC])\.([0-9]+)$/.exec(box);
  if (!match) throw new EngineError("bad_target", `${box} is not a box`);
  return { type: match[1] as CardType, owner: Number(match[2]) };
}

type CardFilter = { cardType?: CardType; owner?: number };

function sameCard(a: CardRef, b: CardRef): boolean {
  return a.type === b.type && a.owner === b.owner;
}

/** Takes the box's own card first, then a stray, so each card keeps its own type and owner. */
function takeFromBox(state: State, box: string, filter: CardFilter): { state: State; card: CardRef } | null {
  const own = cardOfBox(box);
  const strays = state.strayCards[box] ?? [];
  const count = state.boxes[box] ?? 0;
  const boxes = { ...state.boxes, [box]: count - 1 };
  if (count - strays.length > 0 && cardMatches(own, filter)) return { state: { ...state, boxes }, card: own };
  const at = strays.findIndex((card) => cardMatches(card, filter));
  if (at < 0) return null;
  const strayCards = { ...state.strayCards, [box]: strays.filter((_, i) => i !== at) };
  if (strayCards[box]!.length === 0) delete strayCards[box];
  return { state: { ...state, boxes, strayCards }, card: strays[at]! };
}

function putInBox(state: State, box: string, card: CardRef): State {
  const boxes = { ...state.boxes, [box]: state.boxes[box]! + 1 };
  if (sameCard(card, cardOfBox(box))) return { ...state, boxes };
  const strays = [...(state.strayCards[box] ?? []), card].sort((a, b) => CARD_CODE[a.type] - CARD_CODE[b.type] || a.owner - b.owner);
  return { ...state, boxes, strayCards: { ...state.strayCards, [box]: strays } };
}

function cardMatches(card: CardRef, action: CardFilter): boolean {
  return (action.cardType === undefined || action.cardType === card.type) && (action.owner === undefined || action.owner === card.owner);
}

function removeFromZone(state: State, zone: string, id: number): Record<string, number[]> {
  return { ...state.zones, [zone]: state.zones[zone]!.filter((other) => other !== id) };
}

function moveJobToken(state: State, action: MoveAction): State {
  const { fromZone, toZone } = action;
  const ids = state.zones[fromZone];
  if (!ids) throw new EngineError("bad_target", `a job cannot come from ${fromZone}`);
  const id = ids[0];
  if (id === undefined) throw new EngineError("zone_empty", fromZone);
  if (fromZone.startsWith("machine.")) throw new EngineError("job_stuck_in_machine", fromZone);
  const job = state.jobs[id] as Job;
  if (toZone === "shipped") {
    if (job.card) throw new EngineError("card_would_be_lost", `job ${id}`);
    const jobs = { ...state.jobs };
    delete jobs[id];
    return drainShipped({ ...state, jobs, zones: removeFromZone(state, fromZone, id), shippedNow: [...state.shippedNow, job] });
  }
  if (!state.zones[toZone]) throw new EngineError("bad_target", `a job cannot go to ${toZone}`);
  if (toZone.startsWith("machine.") && state.zones[toZone]!.length > 0) throw new EngineError("machine_full", toZone);
  const zones = removeFromZone(state, fromZone, id);
  zones[toZone] = insertAscending(zones[toZone]!, id);
  return { ...state, zones };
}

function moveCardToken(state: State, action: MoveAction): State {
  const { fromZone, toZone } = action;
  let card: CardRef;
  let next = state;
  if (state.boxes[fromZone] !== undefined) {
    const taken = takeFromBox(state, fromZone, action);
    if (!taken) throw new EngineError("zone_empty", fromZone);
    card = taken.card;
    next = taken.state;
  } else {
    const ids = state.zones[fromZone];
    if (!ids) throw new EngineError("bad_target", `a card cannot come from ${fromZone}`);
    const holder = ids.find((id) => {
      const held = state.jobs[id]!.card;
      return held !== null && cardMatches(held, action);
    });
    if (holder === undefined) throw new EngineError("zone_empty", fromZone);
    card = state.jobs[holder]!.card as CardRef;
    next = { ...next, jobs: { ...next.jobs, [holder]: { ...state.jobs[holder]!, card: null } } };
  }
  if (next.boxes[toZone] !== undefined) return putInBox(next, toZone, card);
  const ids = next.zones[toZone];
  if (!ids) throw new EngineError("bad_target", `a card cannot go to ${toZone}`);
  const target = ids.find((id) => next.jobs[id]!.card === null);
  if (target === undefined) throw new EngineError("bad_target", `every job in ${toZone} holds a card`);
  return { ...next, jobs: { ...next.jobs, [target]: { ...next.jobs[target]!, card } } };
}

/** count new jobs enter inbound.1, each taking a card from the release box while any remain. */
function releaseByHand(state: State, count: number, module: Module): State {
  if (!Number.isInteger(count) || count < 0) throw new EngineError("bad_target", `release of ${count}`);
  let next = state;
  const zone = "inbound.1";
  for (let i = 0; i < count; i++) {
    const box = module.releaseBox;
    let card: CardRef | null = null;
    const taken = box !== null ? takeFromBox(next, box, {}) : null;
    if (taken) {
      card = taken.card;
      next = taken.state;
    }
    const id = next.nextJobId;
    next = {
      ...next,
      nextJobId: id + 1,
      jobs: { ...next.jobs, [id]: { id, card, arrival: 0, released: 0 } },
      zones: { ...next.zones, [zone]: insertAscending(next.zones[zone] ?? [], id) },
    };
  }
  return stampNewJobs(state, next);
}

function mustBeActive(game: HandGame, station: number): void {
  if (station !== game.active) throw new EngineError("not_your_turn", `station ${station}, active ${game.active}`);
}

/** Applies one action and checks conservation. Throws the physical limit it breaks. */
export function applyAction(game: HandGame, action: ActionBody, module: Module, settings: RunSettings, emit: Emit = noEmit): HandGame {
  const { state } = game;
  switch (action.kind) {
    case "finish": {
      mustBeActive(game, action.station);
      if (game.tried.includes(action.station)) throw new EngineError("already_tried", `station ${action.station}`);
      const draws = plantDraws(settings, state.round);
      const next = finishStation(state, module, draws, settings, action.station, emit);
      module.invariant(next);
      return { ...game, state: next, tried: [...game.tried, action.station] };
    }
    case "start": {
      mustBeActive(game, action.station);
      const next = startStation(state, module, action.station, emit);
      module.invariant(next);
      const zone = `machine.${action.station}`;
      const loaded = (state.zones[zone]?.length ?? 0) === 0 && (next.zones[zone]?.length ?? 0) > 0;
      return { ...game, state: next, tried: loaded && !game.tried.includes(action.station) ? [...game.tried, action.station] : game.tried };
    }
    case "move": {
      mustBeActive(game, action.station);
      const next = action.token === "job" ? moveJobToken(state, action) : moveCardToken(state, action);
      module.invariant(next);
      if (action.token === "job" && action.toZone.startsWith("machine.")) {
        const station = Number(action.toZone.slice("machine.".length));
        if (!game.tried.includes(station)) return { ...game, state: next, tried: [...game.tried, station] };
      }
      return { ...game, state: next };
    }
    case "release": {
      mustBeActive(game, 1);
      const next = releaseByHand(state, action.count, module);
      module.invariant(next);
      return { ...game, state: next };
    }
    case "breakdown": {
      if (!Number.isInteger(action.station) || action.station < 1 || action.station > state.lineLength) {
        throw new EngineError("bad_target", `station ${action.station}`);
      }
      if (!Number.isInteger(action.rounds) || action.rounds < 1) throw new EngineError("bad_target", `${action.rounds} rounds`);
      return { ...game, state: holdPress(state, action.station, action.rounds) };
    }
    case "hold":
      // Any member may hold, on any turn, and it waits for the next round's start like a press.
      return { ...game, state: holdStation(state, action.station, action.down, action.by) };
    case "endTurn": {
      mustBeActive(game, action.station);
      if (action.station > 1) return { ...game, active: action.station - 1 };
      const round = state.round + 1;
      const next = beginRound({ ...state, round }, plantDraws(settings, round), settings);
      module.invariant(next);
      return { state: next, active: settings.lineLength, tried: [], roundStarts: [...game.roundStarts, next] };
    }
    case "rewind": {
      const start = game.roundStarts[action.toRound - 1];
      if (!Number.isInteger(action.toRound) || action.toRound > state.round || !start) {
        throw new EngineError("rewind_out_of_range", `round ${action.toRound}, at ${state.round}`);
      }
      return { state: start, active: settings.lineLength, tried: [], roundStarts: game.roundStarts.slice(0, action.toRound) };
    }
    case "propose":
    case "committed":
    case "checkRound":
      return game;
  }
}

/**
 * Plays a log from the start. A hash that differs, or an entry that fails, throws replay_failed,
 * which stops that client's game and offers a debug bundle. A null hash is a server written
 * marker, and the check is skipped there.
 */
export function replay(settings: RunSettings, log: readonly Action[], module: Module, emit: Emit = noEmit): { state: State; hash: number; game: HandGame } {
  let game = startHandGame(module, settings);
  for (const action of log) {
    try {
      game = applyAction(game, action, module, settings, emit);
    } catch (cause) {
      throw new EngineError("replay_failed", `sequence ${action.seq}`, { cause });
    }
    if (action.hash !== null && hashState(game.state) !== action.hash) {
      throw new EngineError("replay_failed", `sequence ${action.seq}, hash differs`);
    }
  }
  return { state: game.state, hash: hashState(game.state), game };
}
