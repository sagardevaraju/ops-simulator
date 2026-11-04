/**
 * 2 card kanban, Class 02 slides 26 to 28. Rows are in "The four methods" in
 * docs/module_contract.md. probe/slide_rules.py two_card and probe/round_contract.py TwoCard are
 * the references.
 *
 * Each station has production cards (P), which authorize its machine to make a job, and move
 * cards (M), which authorize it to collect a finished job from the station before it. Station 1's
 * move cards collect from raw stock, so they bring new jobs into the line.
 */
import type { CardRef, Emit, Mode, Module, Params, ReleaseDraw, State, Zone } from "../core/types";
import {
  addJob,
  assertConserved,
  cardHome,
  changeBox,
  emptyState,
  inbound,
  jobsCopy,
  jobsIn,
  machine,
  moduleError,
  moveJob,
  outbound,
  outboundZoneIds,
  ownCards,
  returnCard,
  setCard,
  shipJob,
  wholeList,
} from "./shared";

const pBox = (station: number): string => `box.P.${station}`;
const mBox = (station: number): string => `box.M.${station}`;
const P = (station: number): CardRef => ({ type: "P", owner: station });
const M = (station: number): CardRef => ({ type: "M", owner: station });

function counts(params: Params, lineLength: number): { production: number[]; move: number[] } {
  const { production, move } = params;
  if (!wholeList(production, lineLength, 1) || !wholeList(move, lineLength, 1)) {
    throw moduleError("invalid_settings", `2 card kanban needs ${lineLength} production and ${lineLength} move card counts, each a whole number of at least 1`);
  }
  return { production, move };
}

function totalCards(params: Params): number {
  const { production, move } = params;
  if (!Array.isArray(production) || !Array.isArray(move)) return -1;
  return [...production, ...move].reduce((sum, n) => sum + n, 0);
}

function boxes(lineLength: number, freeP: (k: number) => number, freeM: (k: number) => number): Record<string, number> {
  const out: Record<string, number> = {};
  for (let k = 1; k <= lineLength; k++) {
    out[pBox(k)] = freeP(k);
    out[mBox(k)] = freeM(k);
  }
  return out;
}

/** Slide 26, job ids in line order, furthest along first. Extra cards wait free in their owner's box. */
function slideStart(params: Params): State {
  const { production, move } = counts(params, 3);
  const places: [string, CardRef][] = [
    [outbound(3), P(3)],
    [machine(3), P(3)],
    [inbound(3), M(3)],
    [inbound(3), M(3)],
    [outbound(2), P(2)],
    [machine(2), P(2)],
    [inbound(2), M(2)],
    [machine(1), P(1)],
  ];
  // With fewer than 4 Station 1 move cards, its pile holds one job per card, as in
  // probe/round_contract.py two_card_extra_production.
  const raw = Math.min(move[0]!, 4);
  for (let i = 0; i < raw; i++) places.push([inbound(1), M(1)]);
  const usedP = [1, 2, 2];
  const usedM = [raw, 1, 2];
  if (production.some((n, i) => n < usedP[i]!) || move.some((n, i) => n < usedM[i]!)) {
    throw moduleError("invalid_settings", "the slide start needs at least 1, 2, 2 production cards and 1, 2 move cards at Stations 2 and 3");
  }
  let state = emptyState(params, 3, outboundZoneIds(3), boxes(3, (k) => production[k - 1]! - usedP[k - 1]!, (k) => move[k - 1]! - usedM[k - 1]!));
  for (const [zone, held] of places) state = addJob(state, zone, held);
  return state;
}

function zones(): Zone[] {
  const list: Zone[] = [];
  for (const k of [1, 2, 3]) {
    list.push({ id: inbound(k), kind: "inbound", station: k, limit: null, label: `Station ${k} inbound`, art: "generic.pile" });
    list.push({ id: machine(k), kind: "machine", station: k, limit: 1, label: `Station ${k} machine`, art: "generic.machine" });
    list.push({ id: outbound(k), kind: "outbound", station: k, limit: null, label: `Station ${k} outbound`, art: "generic.pile" });
    list.push({ id: pBox(k), kind: "box", station: k, limit: null, label: `Station ${k}'s free production cards`, art: "generic.box" });
    list.push({ id: mBox(k), kind: "box", station: k, limit: null, label: `Station ${k}'s free move cards`, art: "generic.box" });
  }
  return list;
}

export const kanban2: Module = {
  id: "kanban2",
  version: 1,
  supports: { batch: true, handPlay: true, guided: true },
  params: [
    { id: "production", label: "Production cards by station", unit: "cards", shape: "byLoop", min: 1, max: 50, slide: [1, 2, 2], decision: true },
    { id: "move", label: "Move cards by station", unit: "cards", shape: "byLoop", min: 1, max: 50, slide: [4, 1, 2], decision: false },
  ],
  zones: zones(),
  tokens: [
    { kind: "job", label: "Job", art: "generic.job" },
    { kind: "card", cardType: "P", label: "Production card", art: "generic.card" },
    { kind: "card", cardType: "M", label: "Move card", art: "generic.card" },
  ],
  releaseBox: mBox(1),

  initialState(params: Params, lineLength: number, mode: Mode): State {
    if (mode === "batch") {
      const { production, move } = counts(params, lineLength);
      return emptyState(params, lineLength, outboundZoneIds(lineLength), boxes(lineLength, (k) => production[k - 1]!, (k) => move[k - 1]!));
    }
    if (lineLength !== 3) throw moduleError("invalid_settings", "the slide start has three stations");
    return slideStart(params);
  },

  /** Slide 28, step 1: a finished job goes to the station's own outbound pile and keeps its production card. */
  finish(state, station, draw, emit) {
    if (!draw.done) return state;
    const from = machine(station);
    const id = jobsIn(state, from)[0];
    if (id === undefined) return state;
    emit({ phase: "finish", station, rule: "K2.finish", zones: [from, outbound(station)] });
    return moveJob(state, id, from, outbound(station));
  },

  /**
   * Slide 28, step 2: with a free production card and a job waiting, start the job. Its move card
   * goes back to the station's move card box, and the production card goes on the job.
   */
  start(state: State, station: number, emit: Emit) {
    const from = inbound(station);
    const to = machine(station);
    const id = jobsIn(state, from)[0];
    if (id === undefined || jobsIn(state, to).length > 0 || ownCards(state, pBox(station)) <= 0) return state;
    const old = state.jobs[id]?.card;
    let next = returnCard(state, id);
    next = setCard(changeBox(next, pBox(station), -1), id, P(station));
    emit({ phase: "start", station, rule: "K2.start", zones: old ? [from, to, pBox(station), cardHome(old)] : [from, to, pBox(station)] });
    return moveJob(next, id, from, to);
  },

  /**
   * Slide 28, step 3: for each free move card, collect a finished job from the station before. Its
   * production card stays behind in that station's box, and the move card goes on the job.
   * Then, step 4 at Station L: ship every finished job and free its production card.
   */
  transfer(state: State, station: number, emit: Emit) {
    let next = state;
    if (station > 1) {
      const from = outbound(station - 1);
      const to = inbound(station);
      let moved = false;
      const homes = new Set<string>();
      while (ownCards(next, mBox(station)) > 0) {
        const id = jobsIn(next, from)[0];
        if (id === undefined) break;
        const held = next.jobs[id]?.card;
        if (held) homes.add(cardHome(held));
        next = returnCard(next, id);
        next = setCard(changeBox(next, mBox(station), -1), id, M(station));
        next = moveJob(next, id, from, to);
        moved = true;
      }
      if (moved) emit({ phase: "transfer", station, rule: "K2.move", zones: [from, to, mBox(station), ...homes] });
    }
    if (station === next.lineLength) {
      const from = outbound(station);
      const ids = jobsCopy(next, from);
      if (ids.length > 0) {
        const homes = new Set<string>();
        for (const id of ids) {
          const held = next.jobs[id]?.card;
          if (held) homes.add(cardHome(held));
          next = shipJob(returnCard(next, id), id, from);
        }
        emit({ phase: "transfer", station, rule: "K2.ship", zones: [from, ...homes] });
      }
    }
    return next;
  },

  /** Slide 28, step 4 at Station 1: each free Station 1 move card brings in a job from raw stock. */
  release(state: State, ordersWaiting: number | null, _draw: ReleaseDraw, emit: Emit) {
    const free = ownCards(state, mBox(1));
    const count = ordersWaiting === null ? free : Math.min(free, ordersWaiting);
    if (count <= 0) return state;
    let next = state;
    for (let i = 0; i < count; i++) next = addJob(changeBox(next, mBox(1), -1), inbound(1), M(1));
    emit({ phase: "release", station: 1, rule: "K2.release", zones: [mBox(1), inbound(1)] });
    return next;
  },

  invariant(state) {
    assertConserved(state, totalCards(state.params));
  },

  rules: [
    { id: "K2.finish", text: "Finish the job in process and put it on this station's outbound pile. It keeps its production card.", source: "Class 02, slide 28, step 1" },
    {
      id: "K2.start",
      text: "If the machine is empty, a job is waiting and a production card is free, start the job: its move card goes back to the move card box, and the production card goes on the job.",
      source: "Class 02, slide 28, step 2",
    },
    {
      id: "K2.move",
      text: "For each free move card, collect a finished job from the station before. Leave its production card in that station's box, and put the move card on the job.",
      source: "Class 02, slide 28, step 3",
    },
    { id: "K2.ship", text: "Station 3 ships each finished job from its outbound pile, and the production card goes back to Station 3's box.", source: "Class 02, slide 28, step 4" },
    {
      id: "K2.release",
      text: "Station 1 brings in a new job from raw stock for each free Station 1 move card. With an order stream, it also needs a waiting order (inferred).",
      source: "Class 02, slide 28, step 4. Order rule inferred",
    },
  ],
};
