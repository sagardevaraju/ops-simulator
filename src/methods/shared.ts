/**
 * Shared moves for modules. src/methods cannot import running code from src/core, so every
 * change a module makes to jobs, zones, boxes and shippedNow goes through here.
 * Each function returns a new state and leaves its input untouched.
 */
import type { CardRef, Emit, EngineErrorCode, Job, Params, State, Zone } from "../core/types";

export const PPM = 1_000_000;

export const inbound = (station: number): string => `inbound.${station}`;
export const machine = (station: number): string => `machine.${station}`;
export const outbound = (station: number): string => `outbound.${station}`;

/** Exact whole number division by 1,000,000, with no rounding of a floating point quotient. */
export function floorPpm(value: number): number {
  return (value - value % PPM) / PPM;
}

/** Thrown by a module. The engine's own errors carry the same code field. */
export function moduleError(code: EngineErrorCode, detail: string): Error {
  const error = new Error(`${code}: ${detail}`) as Error & { code: EngineErrorCode };
  error.name = "EngineError";
  error.code = code;
  return error;
}

/** The zones of a line with one pile per station and finished jobs in the last station's outbound zone. */
export function pileZoneIds(lineLength: number): string[] {
  const ids: string[] = [];
  for (let k = 1; k <= lineLength; k++) ids.push(inbound(k), machine(k));
  ids.push(outbound(lineLength));
  return ids;
}

/** The board layout for pile zones on the three station board. */
export function pileZones(): Zone[] {
  const zones: Zone[] = [];
  for (let k = 1; k <= 3; k++) {
    zones.push({ id: inbound(k), kind: "inbound", station: k, limit: null, label: `Station ${k} inbound`, art: "generic.pile" });
    zones.push({ id: machine(k), kind: "machine", station: k, limit: 1, label: `Station ${k} machine`, art: "generic.machine" });
  }
  zones.push({ id: outbound(3), kind: "outbound", station: 3, limit: null, label: "Station 3 outbound", art: "generic.pile" });
  return zones;
}

/** An empty line. The engine replaces backlog when the scenario has an order stream. */
export function emptyState(params: Params, lineLength: number, zoneIds: string[], boxes: Record<string, number>): State {
  const zones: Record<string, number[]> = {};
  for (const id of zoneIds) zones[id] = [];
  const perStation = (): number[] => new Array<number>(lineLength + 1).fill(0);
  return {
    round: 1,
    params,
    lineLength,
    nextJobId: 1,
    shipped: 0,
    backlog: null,
    progress: perStation(),
    downLeft: perStation(),
    pendingDown: perStation(),
    heldBy: perStation(),
    pendingHold: perStation(),
    ordersIn: 0,
    jobs: {},
    zones,
    boxes,
    strayCards: {},
    shippedNow: [],
  };
}

export function jobsIn(state: State, zone: string): readonly number[] {
  return state.zones[zone] ?? [];
}

export function boxCount(state: State, box: string): number {
  return state.boxes[box] ?? 0;
}

function insertAscending(ids: number[], id: number): void {
  let at = ids.length;
  while (at > 0 && ids[at - 1]! > id) at--;
  if (at === ids.length) ids.push(id);
  else ids.splice(at, 0, id);
}

function withInserted(ids: readonly number[], id: number): number[] {
  const next = ids.slice();
  insertAscending(next, id);
  return next;
}

function removeInPlace(ids: number[], id: number): void {
  if (ids[0] === id) ids.shift();
  else {
    const at = ids.indexOf(id);
    if (at >= 0) ids.splice(at, 1);
  }
}

/** The array to change in place inside runGame, adding the zone if a wrong board lacks it. */
function ownedZone(state: State, zone: string): number[] {
  const ids = state.zones[zone];
  if (ids) return ids;
  const created: number[] = [];
  state.zones[zone] = created;
  return created;
}

/** A new job enters a zone. Its timestamps are 0 until the engine fills them in. */
export function addJob(state: State, zone: string, card: CardRef | null): State {
  const id = state.nextJobId;
  const job: Job = { id, card, arrival: 0, released: 0 };
  if (state.transient) {
    state.jobs[id] = job;
    insertAscending(ownedZone(state, zone), id);
    return { ...state, nextJobId: id + 1 };
  }
  return {
    ...state,
    nextJobId: id + 1,
    jobs: { ...state.jobs, [id]: job },
    zones: { ...state.zones, [zone]: withInserted(jobsIn(state, zone), id) },
  };
}

/** Keeps ids ascending, so a job moved out and back lands in the same place. */
export function moveJob(state: State, id: number, from: string, to: string): State {
  if (state.transient) {
    removeInPlace(ownedZone(state, from), id);
    insertAscending(ownedZone(state, to), id);
    // A new outer object, so a change never looks like a hook that did nothing.
    return { ...state };
  }
  return {
    ...state,
    zones: {
      ...state.zones,
      [from]: jobsIn(state, from).filter((other) => other !== id),
      [to]: withInserted(jobsIn(state, to), id),
    },
  };
}

export function shipJob(state: State, id: number, from: string): State {
  const job = state.jobs[id];
  if (!job) return state;
  if (state.transient) {
    delete state.jobs[id];
    removeInPlace(ownedZone(state, from), id);
    return { ...state, shippedNow: [...state.shippedNow, job] };
  }
  const jobs = { ...state.jobs };
  delete jobs[id];
  return {
    ...state,
    jobs,
    zones: { ...state.zones, [from]: jobsIn(state, from).filter((other) => other !== id) },
    shippedNow: [...state.shippedNow, job],
  };
}

export function setCard(state: State, id: number, card: CardRef | null): State {
  const job = state.jobs[id];
  if (!job) return state;
  if (state.transient) {
    state.jobs[id] = { ...job, card };
    return { ...state };
  }
  return { ...state, jobs: { ...state.jobs, [id]: { ...job, card } } };
}

export function changeBox(state: State, box: string, change: number): State {
  return { ...state, boxes: { ...state.boxes, [box]: boxCount(state, box) + change } };
}

/** Finish, as in the 1 card, CONWIP and MRP rows: the job moves on with whatever card it holds. */
export function finishToNext(state: State, station: number, done: boolean, emit: Emit, rule: string): State {
  if (!done) return state;
  const from = machine(station);
  const id = jobsIn(state, from)[0];
  if (id === undefined) return state;
  const to = station === state.lineLength ? outbound(station) : inbound(station + 1);
  emit({ phase: "finish", station, rule, zones: [from, to] });
  return moveJob(state, id, from, to);
}

/** Start, as in the CONWIP and MRP rows: an empty machine takes the lowest id job from inbound. */
export function startNext(state: State, station: number, emit: Emit, rule: string): State {
  const from = inbound(station);
  const to = machine(station);
  const id = jobsIn(state, from)[0];
  if (id === undefined || jobsIn(state, to).length > 0) return state;
  emit({ phase: "start", station, rule, zones: [from, to] });
  return moveJob(state, id, from, to);
}

/** Read a zone before moving jobs out of it with a copy, since runGame changes zones in place. */
export function jobsCopy(state: State, zone: string): number[] {
  return jobsIn(state, zone).slice();
}

/**
 * Conservation only, never whether a rule was followed. Wrong boards in hand play pass this,
 * since jobs and cards are still all there. Counts below zero and lost jobs or cards throw.
 */
export function assertConserved(state: State, totalCards: number): void {
  const broken = (detail: string): Error => moduleError("invariant_broken", detail);
  const seen = new Set<number>();
  let cards = 0;
  for (const [zone, ids] of Object.entries(state.zones)) {
    if (zone.startsWith("machine.") && ids.length > 1) throw broken(`${zone} holds ${ids.length} jobs`);
    let last = 0;
    for (const id of ids) {
      if (id <= last) throw broken(`${zone} is not ascending`);
      last = id;
      const job = state.jobs[id];
      if (!job) throw broken(`job ${id} in ${zone} is not on the floor`);
      if (seen.has(id)) throw broken(`job ${id} is in two zones`);
      seen.add(id);
      if (job.card) cards++;
    }
  }
  const floor = Object.keys(state.jobs).length;
  if (floor !== seen.size) throw broken(`${floor} jobs on the floor, ${seen.size} in zones`);
  const made = state.nextJobId - 1;
  const gone = state.shipped + state.shippedNow.length;
  if (state.shipped < 0 || made !== gone + floor) throw broken(`${made} jobs made, ${gone} shipped, ${floor} on the floor`);
  if (state.backlog && state.ordersIn !== state.backlog.length + floor + gone) {
    throw broken(`${state.ordersIn} orders in, ${state.backlog.length} waiting, ${floor} on the floor, ${gone} shipped`);
  }
  for (const [box, count] of Object.entries(state.boxes)) {
    if (!Number.isInteger(count) || count < 0) throw broken(`${box} holds ${count} cards`);
    cards += count;
    const strays = state.strayCards[box];
    if (strays && strays.length > count) throw broken(`${box} holds ${count} cards, ${strays.length} of them strays`);
  }
  if (cards !== totalCards) throw broken(`${cards} cards found, ${totalCards} expected`);
}

/**
 * Cards in a box that belong to it. A stray card from another loop sits in the box too, a wrong
 * state only hand play can reach, and a station cannot use it to start or move work.
 */
export function ownCards(state: State, box: string): number {
  return boxCount(state, box) - (state.strayCards[box]?.length ?? 0);
}

/** A card taken off a job goes home to its owner's box, so no card is ever lost. */
export function cardHome(card: CardRef): string {
  return `box.${card.type}.${card.owner}`;
}

/** The job loses its card, which goes back to its owner's box. Nothing happens to a job with no card. */
export function returnCard(state: State, id: number): State {
  const card = state.jobs[id]?.card;
  if (!card) return state;
  return changeBox(setCard(state, id, null), cardHome(card), 1);
}

/** A list of whole numbers, each at least min, of the given length. */
export function wholeList(value: unknown, length: number, min: number): value is number[] {
  return Array.isArray(value) && value.length === length && value.every((n) => Number.isInteger(n) && n >= min);
}

/** The zones of a line where every station has its own outbound pile, as 2 card kanban needs. */
export function outboundZoneIds(lineLength: number): string[] {
  const ids: string[] = [];
  for (let k = 1; k <= lineLength; k++) ids.push(inbound(k), machine(k), outbound(k));
  return ids;
}
