/**
 * CONWIP, Class 02 slides 33 and 34. Rows are in "The four methods" in docs/module_contract.md.
 * The card stays with the job through the whole line, and is freed when the job ships.
 */
import type { CardRef, Emit, Mode, Module, Params, ReleaseDraw, State } from "../core/types";
import {
  addJob,
  assertConserved,
  boxCount,
  changeBox,
  emptyState,
  finishToNext,
  inbound,
  jobsCopy,
  machine,
  moduleError,
  outbound,
  pileZoneIds,
  pileZones,
  setCard,
  shipJob,
  startNext,
} from "./shared";

const BOX = "box.C.0";
const CARD: CardRef = { type: "C", owner: 0 };

function totalCards(params: Params): number {
  const cards = params.cards;
  return typeof cards === "number" ? cards : -1;
}

/**
 * Slide 33 at 7 or more cards, with any extras free. Below 7 cards the slide gives no start, so
 * this follows probe/round_contract.py and probe/slide_rules.py: every card holds a job in
 * Station 1's pile. Job ids run in line order, furthest along first.
 */
function slideStart(params: Params): State {
  const cards = totalCards(params);
  let state = emptyState(params, 3, pileZoneIds(3), { [BOX]: Math.max(cards - 7, 0) });
  const places =
    cards >= 7
      ? [machine(3), inbound(3), machine(2), machine(1), inbound(1), inbound(1), inbound(1)]
      : new Array<string>(cards).fill(inbound(1));
  for (const zone of places) state = addJob(state, zone, CARD);
  return state;
}

export const conwip: Module = {
  id: "conwip",
  version: 1,
  supports: { batch: true, handPlay: true, guided: true },
  params: [{ id: "cards", label: "Cards", unit: "cards", shape: "one", min: 1, max: 100, slide: 7, decision: true }],
  zones: [
    ...pileZones(),
    { id: BOX, kind: "box", station: 0, limit: null, label: "Free cards", art: "generic.box" },
  ],
  tokens: [
    { kind: "job", label: "Job", art: "generic.job" },
    { kind: "card", cardType: "C", label: "Card", art: "generic.card" },
  ],
  releaseBox: BOX,

  initialState(params: Params, lineLength: number, mode: Mode): State {
    const cards = totalCards(params);
    if (!Number.isInteger(cards) || cards < 1) throw moduleError("invalid_settings", "conwip needs a whole number of cards");
    if (mode === "batch") return emptyState(params, lineLength, pileZoneIds(lineLength), { [BOX]: cards });
    if (lineLength !== 3) throw moduleError("invalid_settings", "the slide start has three stations");
    return slideStart(params);
  },

  finish(state, station, draw, emit) {
    return finishToNext(state, station, draw.done, emit, "CW.finish");
  },

  start(state, station, emit) {
    return startNext(state, station, emit, "CW.start");
  },

  transfer(state: State, station: number, emit: Emit) {
    if (station !== state.lineLength) return state;
    const from = outbound(station);
    const ids = jobsCopy(state, from);
    if (ids.length === 0) return state;
    let next = state;
    for (const id of ids) {
      if (next.jobs[id]?.card) {
        next = setCard(next, id, null);
        next = changeBox(next, BOX, 1);
      }
      next = shipJob(next, id, from);
    }
    emit({ phase: "transfer", station, rule: "CW.ship", zones: [from, BOX] });
    return next;
  },

  release(state: State, ordersWaiting: number | null, _draw: ReleaseDraw, emit: Emit) {
    const free = boxCount(state, BOX);
    const count = ordersWaiting === null ? free : Math.min(free, ordersWaiting);
    if (count <= 0) return state;
    let next = state;
    for (let i = 0; i < count; i++) next = addJob(changeBox(next, BOX, -1), inbound(1), CARD);
    emit({ phase: "release", station: 1, rule: "CW.release", zones: [BOX, inbound(1)] });
    return next;
  },

  invariant(state) {
    assertConserved(state, totalCards(state.params));
  },

  rules: [
    { id: "CW.finish", text: "Finish the job in process and move it with its card to the next station's inbound pile.", source: "Class 02, slide 34, step 1" },
    { id: "CW.start", text: "If the machine is empty and the inbound pile has a job, start the job. No other card is needed, as the job already holds one.", source: "Class 02, slide 34, step 2" },
    { id: "CW.ship", text: "Station 3 ships each finished job and sends its card back to the front of the line.", source: "Class 02, slide 34, step 3" },
    { id: "CW.release", text: "Station 1 brings in a new job for each free card. With an order stream, it also needs a waiting order (inferred).", source: "Class 02, slide 34, step 4. Order rule inferred" },
  ],
};
