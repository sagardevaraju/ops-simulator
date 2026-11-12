/**
 * A simulated line in the shape the 3D stage draws, shared by the simulation screen and the home
 * page's two live boards. It only reads the engine's state through SimLine and never decides a rule.
 */
import { cardHomeOf, cardLookOf } from "../board/three/models";
import { CONWIP_BOARD, type BoardSetup, type BoardView } from "../board/three/stage";
import type { SimLine } from "./simModel";

const STATIONS = [1, 2, 3];

/** The floor for a line's method, as hand play sets it up: CONWIP's post and lane, a kanban post of the release loop's cards, or none. The post has a slot for every card in its loop. */
export function setupOf(line: SimLine): BoardSetup {
  const slots = line.releaseCards ?? 0;
  switch (line.choice.method) {
    case "conwip":
      return { ...CONWIP_BOARD, releaseSlots: slots };
    case "kanban1":
      return { releaseSlots: slots, releaseLook: "K0", cardLane: false, outboundPiles: false };
    case "kanban2":
      return { releaseSlots: slots, releaseLook: "M", cardLane: false, outboundPiles: true };
    default:
      return { releaseSlots: 0, releaseLook: "C", cardLane: false, outboundPiles: false };
  }
}

/** The engine's board in the shape the 3D stage draws, every free card in the post included. */
export function viewOf(line: SimLine): BoardView {
  const s = line.state;
  const zones: BoardView["zones"] = {};
  for (const [zone, ids] of Object.entries(s.zones)) zones[zone] = ids.map((id) => ({ id, card: cardLookOf(s.jobs[id]?.card ?? null), home: cardHomeOf(s.jobs[id]?.card ?? null) }));
  const status: BoardView["status"] = {};
  for (const k of STATIONS) status[k] = line.wasDown(k) ? "down" : (s.zones[`machine.${k}`]?.length ?? 0) > 0 ? "working" : "idle";
  const held: NonNullable<BoardView["held"]> = {};
  for (const k of STATIONS) held[k] = line.holdStatus(k) === "held";
  return { zones, freeCards: line.freeCards ?? 0, totalCards: line.releaseCards ?? 0, shipped: s.shipped, active: null, status, held, boxes: { ...s.boxes } };
}
