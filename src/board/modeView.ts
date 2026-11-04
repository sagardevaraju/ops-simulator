/**
 * What both hand play screens ask about a mode: which steps a station has, what Station 1's
 * release step looks like on this board, and how the floor is set up. Every answer comes from the
 * session, which asks the engine. Nothing here decides a rule.
 */
import { cardLookOf, type CardLook } from "./three/models";
import { CONWIP_BOARD, type BoardSetup } from "./three/stage";
import type { HandSession, ModeId } from "./session";

/** The floor for a mode: CONWIP's card post and lane, a post of raw or move cards under kanban, or no post. */
export function boardSetup(session: HandSession): BoardSetup {
  switch (session.mode) {
    case "conwip":
      return { ...CONWIP_BOARD, releaseSlots: session.releaseCards };
    case "kanban1":
      return { releaseSlots: session.releaseCards, releaseLook: "K0", cardLane: false, outboundPiles: false };
    case "kanban2":
      return { releaseSlots: session.releaseCards, releaseLook: "M", cardLane: false, outboundPiles: true };
    default:
      return { releaseSlots: 0, releaseLook: "C", cardLane: false, outboundPiles: false };
  }
}

/** The hand off step's name for a station, or null when the station has none. */
export function transferLabel(mode: ModeId, station: number): string | null {
  if (mode === "kanban2") return station === 3 ? "Fetch and ship" : station === 2 ? "Fetch" : null;
  return station === 3 ? "Ship" : null;
}

export type ReleaseStep = {
  /** The rules still bring in at least one more job this turn. */
  needed: boolean;
  /** The rules bring in no more, and the player has brought in what they allow. */
  done: boolean;
  /** Nothing to bring in: no free card, or a plan of none. */
  blocked: boolean;
  /** More came in than the rules allow. */
  wrong: boolean;
  label: string;
};

/** Station 1's release step as it stands: needed, done, blocked or over what the rules allow. */
export function releaseStep(session: HandSession): ReleaseStep {
  const more = session.ruleReleaseCount();
  const pressed = session.pressed.has("release");
  if (session.hasCards) {
    // CONWIP counts the whole floor against its cards. Under kanban a job with no card is the sign.
    const wrong = session.mode === "conwip" ? session.floorJobs() > session.totalCards : session.bareJobs() > 0;
    const blocked = session.freeCards === 0 && !pressed;
    return { needed: more > 0, done: !wrong && pressed && more === 0, blocked: blocked || wrong, wrong, label: wrong ? (session.mode === "conwip" ? "Over the cap" : "Job with no card") : blocked ? "No card" : "Bring in" };
  }
  const planned = session.ruleReleaseTotal();
  const wrong = session.releasedSoFar > planned;
  const blocked = planned === 0 && !pressed;
  return { needed: more > 0, done: !wrong && pressed && more === 0, blocked: blocked || wrong, wrong, label: wrong ? "Over the plan" : blocked ? "None planned" : "Bring in" };
}

/** The look of each job's card on the board. */
export function jobLook(session: HandSession, id: number): CardLook | null {
  return cardLookOf(session.state.jobs[id]?.card ?? null);
}

/**
 * The step the coach points at next, or null for End turn: the first step in the literal order
 * that the rules still call for. Both screens mark their steps from the same session questions.
 */
export function nextRuleStep(session: HandSession): "finish" | "start" | "transfer" | "release" | null {
  if (session.finishDue()) return "finish";
  if (session.startWouldMove() && session.stepOpen("start")) return "start";
  if (transferLabel(session.mode, session.active) !== null && session.hasTransfer() && session.stepOpen("transfer")) return "transfer";
  if (session.active === 1 && releaseStep(session).needed) return "release";
  return null;
}
