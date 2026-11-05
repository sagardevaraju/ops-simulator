/**
 * 1 card kanban, Class 02 slides 22, 30 and 31. Rows are in "The four methods" in
 * docs/module_contract.md, and card ownership is in docs/rule_table.md. probe/slide_rules.py
 * one_card and probe/round_contract.py OneCard are the references.
 *
 * Loops: loop 0 is the raw material loop, whose cards wait in box.K.0 and come in on new jobs at
 * Station 1. Loop k is Station k's own loop. A station owns the card on the job in its machine and
 * on finished jobs waiting in the next station's pile. The card goes home when the next station
 * takes that job, which happens in start, as slide 31 step 2 says.
 */
import type { CardRef, Emit, Mode, Module, Params, ReleaseDraw, State, Zone } from "../core/types";
import {
  addJob,
  assertConserved,
  cardHome,
  changeBox,
  emptyState,
  finishToNext,
  inbound,
  jobsCopy,
  jobsIn,
  machine,
  moduleError,
  moveJob,
  outbound,
  ownCards,
  pileZoneIds,
  pileZones,
  returnCard,
  setCard,
  shipJob,
  wholeList,
} from "./shared";

const box = (loop: number): string => `box.K.${loop}`;
const card = (loop: number): CardRef => ({ type: "K", owner: loop });

/** One value per loop: the raw loop first, then Stations 1 to L. */
function loops(params: Params, lineLength: number): number[] {
  const cards = params.cards;
  if (!wholeList(cards, lineLength + 1, 1)) {
    throw moduleError("invalid_settings", `1 card kanban needs ${lineLength + 1} whole card counts of at least 1, the raw loop first`);
  }
  return cards;
}

function totalCards(params: Params): number {
  const cards = params.cards;
  return Array.isArray(cards) ? cards.reduce((sum, n) => sum + n, 0) : -1;
}

function boxes(lineLength: number, free: (loop: number) => number): Record<string, number> {
  const out: Record<string, number> = {};
  for (let loop = 0; loop <= lineLength; loop++) out[box(loop)] = free(loop);
  return out;
}

/**
 * Slide 30, job ids in line order, furthest along first. Each card on the board belongs to the loop
 * docs/rule_table.md gives it, and any extra cards wait free in their owner's box.
 */
function slideStart(params: Params): State {
  const cards = loops(params, 3);
  // With fewer than 3 raw cards, Station 1's pile holds one job per raw card, as in probe/slide_rules.py.
  const raw = Math.min(cards[0]!, 3);
  const places: [string, number][] = [[machine(3), 3], [inbound(3), 2], [machine(2), 2], [machine(1), 1]];
  for (let i = 0; i < raw; i++) places.push([inbound(1), 0]);
  const used = [raw, 1, 2, 1];
  if (cards.some((n, loop) => n < used[loop]!)) throw moduleError("invalid_settings", "the slide start needs at least 1, 2 and 1 cards at Stations 1, 2 and 3");
  let state = emptyState(params, 3, pileZoneIds(3), boxes(3, (loop) => cards[loop]! - used[loop]!));
  for (const [zone, loop] of places) state = addJob(state, zone, card(loop));
  return state;
}

function zones(): Zone[] {
  const list = pileZones();
  list.push({ id: box(0), kind: "box", station: 0, limit: null, label: "Free raw material cards", art: "generic.box" });
  for (const k of [1, 2, 3]) list.push({ id: box(k), kind: "box", station: k, limit: null, label: `Station ${k}'s free cards`, art: "generic.box" });
  return list;
}

export const kanban1: Module = {
  id: "kanban1",
  version: 1,
  supports: { batch: true, handPlay: true, guided: true },
  params: [{ id: "cards", label: "Cards per loop, raw loop first", unit: "cards", shape: "byLoop", min: 1, max: 50, slide: [3, 1, 2, 1], decision: true }],
  zones: zones(),
  tokens: [
    { kind: "job", label: "Job", art: "generic.job" },
    { kind: "card", cardType: "K", label: "Kanban card", art: "generic.card" },
  ],
  releaseBox: box(0),

  initialState(params: Params, lineLength: number, mode: Mode): State {
    if (mode === "batch") {
      const cards = loops(params, lineLength);
      return emptyState(params, lineLength, pileZoneIds(lineLength), boxes(lineLength, (loop) => cards[loop]!));
    }
    if (lineLength !== 3) throw moduleError("invalid_settings", "the slide start has three stations");
    return slideStart(params);
  },

  finish(state, station, draw, emit) {
    return finishToNext(state, station, draw.done, emit, "K1.finish");
  },

  /** Slide 31, step 2: with a free card of its own and a job waiting, a station starts it with its card and sends the old card home. */
  start(state: State, station: number, emit: Emit) {
    const from = inbound(station);
    const to = machine(station);
    const id = jobsIn(state, from)[0];
    if (id === undefined || jobsIn(state, to).length > 0 || ownCards(state, box(station)) <= 0) return state;
    const old = state.jobs[id]?.card;
    let next = returnCard(state, id);
    next = setCard(changeBox(next, box(station), -1), id, card(station));
    emit({ phase: "start", station, rule: "K1.start", zones: old ? [from, to, box(station), cardHome(old)] : [from, to, box(station)] });
    return moveJob(next, id, from, to);
  },

  /** Slide 31, step 3: Station L ships every finished job, and each card goes home. */
  transfer(state: State, station: number, emit: Emit) {
    if (station !== state.lineLength) return state;
    const from = outbound(station);
    const ids = jobsCopy(state, from);
    if (ids.length === 0) return state;
    let next = state;
    const homes = new Set<string>();
    for (const id of ids) {
      const held = next.jobs[id]?.card;
      if (held) homes.add(cardHome(held));
      next = shipJob(returnCard(next, id), id, from);
    }
    emit({ phase: "transfer", station, rule: "K1.ship", zones: [from, ...homes] });
    return next;
  },

  /** Slide 31, step 3: Station 1 brings in a job for each free raw material card. */
  release(state: State, ordersWaiting: number | null, _draw: ReleaseDraw, emit: Emit) {
    const free = ownCards(state, box(0));
    const count = ordersWaiting === null ? free : Math.min(free, ordersWaiting);
    if (count <= 0) return state;
    let next = state;
    for (let i = 0; i < count; i++) next = addJob(changeBox(next, box(0), -1), inbound(1), card(0));
    emit({ phase: "release", station: 1, rule: "K1.release", zones: [box(0), inbound(1)] });
    return next;
  },

  invariant(state) {
    assertConserved(state, totalCards(state.params));
  },

  rules: [
    { id: "K1.finish", text: "Finish the job in process and move it, with its card, to the next station's inbound pile.", source: "Class 02, slide 31, step 1" },
    {
      id: "K1.start",
      text: "If the machine is empty, a job is waiting and one of this station's own cards is free, start the job: the job's old card goes back to the station that owns it, and this station's card goes on the job.",
      source: "Class 02, slide 31, step 2, and slide 22",
    },
    { id: "K1.ship", text: "Station 3 ships each finished job, and its card goes back to Station 3's box.", source: "Class 02, slide 31, step 3" },
    {
      id: "K1.release",
      text: "Station 1 brings in a new job for each free raw material card. With an order stream, it also needs a waiting order (inferred).",
      source: "Class 02, slide 31, step 3. Raw loop inferred in docs/rule_table.md, order rule inferred",
    },
  ],
};
