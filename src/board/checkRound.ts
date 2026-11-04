/**
 * Check round, from "Check round" in docs/module_contract.md. It plays the same game correctly
 * beside the player's, on the same plant values and the same breakdown presses, and finds the
 * first turn where the two boards disagree. The clean copy runs on the engine's own literal turn
 * and release, so the rules come from the engine and the method, never from this file.
 *
 * What counts as the same: every zone holds the same number of jobs with the same mix of cards,
 * every box holds the same number of cards, and shipped is equal. Job ids and move order do not
 * count.
 */
import { beginRound, createInitialState, holdPress, holdStation, literalTurn, releaseStep } from "../core/engine";
import { plantDraws } from "../core/plant";
import type { Module, RuleEvent, RunSettings, State } from "../core/types";
import { turnIndex, turnOf, type Press } from "./session";

export type Difference = {
  zone: string;
  /** Jobs in a job zone, cards in a box, or jobs shipped. */
  expected: number;
  actual: number;
  /** Jobs holding a card, for a zone whose count matches but whose cards do not. */
  expectedCarded?: number;
  actualCarded?: number;
};

export type CheckResult =
  | { kind: "allRight"; round: number; station: number }
  | {
      kind: "mistake" | "stillToDo";
      round: number;
      station: number;
      first: Difference;
      all: Difference[];
      /** The rule id from the correct turn that touches the first differing zone, or S.extra_move. */
      rule: string;
      /** The rule ids of the correct turn, in the order they fired. */
      turnRules: string[];
    };

/** Stations 3, 2, 1, and in each the machine, then outbound, then inbound. Then boxes, then shipped. */
function zoneOrder(state: State): string[] {
  const order: string[] = [];
  for (let k = state.lineLength; k >= 1; k--) order.push(`machine.${k}`, `outbound.${k}`, `inbound.${k}`);
  for (const zone of Object.keys(state.zones).sort()) if (!order.includes(zone)) order.push(zone);
  for (const box of Object.keys(state.boxes).sort()) order.push(box);
  order.push("shipped");
  return order;
}

function carded(state: State, zone: string): number {
  return (state.zones[zone] ?? []).filter((id) => state.jobs[id]?.card).length;
}

/** Every difference between two boards, in report order. */
export function differences(expected: State, actual: State): Difference[] {
  const out: Difference[] = [];
  for (const zone of zoneOrder(expected)) {
    if (zone === "shipped") {
      if (expected.shipped !== actual.shipped) out.push({ zone, expected: expected.shipped, actual: actual.shipped });
      continue;
    }
    if (zone.startsWith("box.")) {
      const e = expected.boxes[zone] ?? 0;
      const a = actual.boxes[zone] ?? 0;
      if (e !== a) out.push({ zone, expected: e, actual: a });
      continue;
    }
    const e = expected.zones[zone]?.length ?? 0;
    const a = actual.zones[zone]?.length ?? 0;
    const ec = carded(expected, zone);
    const ac = carded(actual, zone);
    if (e !== a) out.push({ zone, expected: e, actual: a });
    else if (ec !== ac) out.push({ zone, expected: e, actual: a, expectedCarded: ec, actualCarded: ac });
  }
  return out;
}

function ruleFor(diff: Difference, events: RuleEvent[], releasedDiffers: boolean, module: Module): string {
  const zone = diff.zone;
  // Inferred: a machine holding a job the rules did not start, such as a job started with a card
  // that only came free later in the turn, cites the start rule, not the finish that emptied it.
  if (zone.startsWith("machine.") && diff.actual > diff.expected) {
    const start = module.rules.find((r) => r.id.endsWith(".start"));
    if (start) return start.id;
  }
  // Inferred: when the turn brought in a different number of jobs than the rules allow, the release
  // rule is the one to cite for Station 1's pile and the card box, even though start also touches the
  // pile. When the rules brought in nothing, no release event fired, so the method's own release rule
  // is cited.
  if (releasedDiffers && (zone === "inbound.1" || zone.startsWith("box."))) {
    const release = events.find((e) => e.phase === "release");
    if (release) return release.rule;
    const own = module.rules.find((r) => r.id.endsWith(".release"));
    if (own) return own.id;
  }
  for (let i = events.length - 1; i >= 0; i--) {
    const event = events[i]!;
    if (event.zones.includes(zone)) return event.rule;
    if (zone === "shipped" && event.phase === "transfer") return event.rule;
  }
  return "S.extra_move";
}

/**
 * Walks every finished turn from round 1, Station 3, and then the active turn. turnEnds holds the
 * player's board at the end of each finished turn, and active is the board as it stands.
 */
export function checkRound(module: Module, settings: RunSettings, turnEnds: readonly State[], presses: readonly Press[], active: State, activeStation: number): CheckResult {
  const activeTurn = turnIndex(active.round, activeStation);
  let clean = beginRound(createInitialState(module, settings), plantDraws(settings, 1), settings);
  for (let turn = 0; turn <= activeTurn; turn++) {
    const { round, station } = turnOf(turn);
    const draws = plantDraws(settings, round);
    const events: RuleEvent[] = [];
    const emit = (event: RuleEvent) => events.push(event);
    clean = literalTurn(clean, module, draws, settings, station, emit);
    if (station === 1) clean = releaseStep(clean, module, draws, settings, emit);
    for (const press of presses) {
      if (press.turn !== turn) continue;
      clean = "rounds" in press ? holdPress(clean, press.station, press.rounds) : holdStation(clean, press.station, press.down, press.by);
    }

    const player = turn === activeTurn ? active : turnEnds[turn];
    if (!player) break;
    const found = differences(clean, player);
    if (found.length > 0) {
      const first = found[0]!;
      // Every earlier turn matched, so both boards had released the same number of jobs before this one.
      const releasedDiffers = station === 1 && player.nextJobId !== clean.nextJobId;
      // Inferred: a job brought in beyond what the rules allow cannot be put right by the steps still to
      // come, so it is a mistake at once, even on the active turn.
      const overReleased = station === 1 && player.nextJobId > clean.nextJobId;
      return {
        kind: turn === activeTurn && !overReleased ? "stillToDo" : "mistake",
        round,
        station,
        first,
        all: found,
        rule: ruleFor(first, events, releasedDiffers, module),
        turnRules: events.map((e) => e.rule),
      };
    }
    if (station === 1 && turn < activeTurn) clean = beginRound({ ...clean, round: round + 1 }, plantDraws(settings, round + 1), settings);
  }
  // The active turn already matches its correct end, so the player is right through it.
  return { kind: "allRight", ...turnOf(activeTurn) };
}
