/** Replay hashes: the canonical list and its FNV 1a hash against lists written by hand, and replay round trips. */
import { createInitialState, noEmit, runRound } from "../core/engine";
import { plantDraws } from "../core/plant";
import { applyAction, canonicalList, hashState, replay, startHandGame } from "../core/replay";
import type { Action, ActionBody } from "../core/types";
import { conwip } from "../methods";
import hashFile from "./fixtures/hashes.json";
import { runOf } from "./common";
import type { CaseResult, Check } from "./types";

const fixture = hashFile as { checkedBySagar: boolean; conwipSlideStart: { list: number[]; hash: number }; conwipAfterLiteralRoundOne: { list: number[]; hash: number } };

/** Round 1 of CONWIP at 7 cards, played as a player would: Station 3 finishes and starts, then ships by moves. */
const ROUND_ONE: ActionBody[] = [
  { kind: "finish", station: 3 },
  { kind: "start", station: 3 },
  { kind: "move", station: 3, fromZone: "outbound.3", toZone: "box.C.0", token: "card" },
  { kind: "move", station: 3, fromZone: "outbound.3", toZone: "shipped", token: "job" },
  { kind: "endTurn", station: 3 },
  { kind: "finish", station: 2 },
  { kind: "start", station: 2 },
  { kind: "endTurn", station: 2 },
  { kind: "finish", station: 1 },
  { kind: "start", station: 1 },
  { kind: "release", count: 1 },
  { kind: "endTurn", station: 1 },
];

/** The golden hashes that tests/e2e/hash.spec.ts will read from the tab. */
export function goldenHashes(): { slideStart: number; afterLiteralRoundOne: number; replayedRoundOne: number } {
  const run = runOf({ mode: "slide", params: { cards: 7 } });
  const start = createInitialState(conwip, run);
  const after = runRound(start, conwip, plantDraws(run, 1), run, [], noEmit);
  return { slideStart: hashState(start), afterLiteralRoundOne: hashState(after), replayedRoundOne: replayedLog().hash };
}

function logOf(): Action[] {
  const run = runOf({ mode: "slide", params: { cards: 7 } });
  let game = startHandGame(conwip, run);
  return ROUND_ONE.map((body, i) => {
    game = applyAction(game, body, conwip, run);
    return { seq: i + 1, actionId: `a${i + 1}`, seat: 1, round: game.state.round, hash: hashState(game.state), summary: null, flagged: false, ...body };
  });
}

function replayedLog() {
  return replay(runOf({ mode: "slide", params: { cards: 7 } }), logOf(), conwip);
}

export const hashChecks: Check = {
  id: "hashes",
  group: "Replay hashes",
  title: "State hashes match lists written by hand, and a replayed log reproduces its hashes",
  evidence: "hash lists written by hand, not yet checked by Sagar",
  tier: "fast",
  checkedBySagar: false,
  note: "The lists follow the hash order in docs/module_contract.md and were hashed by a separate Python FNV 1a. These hashes are what another browser must reproduce.",
  run(): CaseResult[] {
    const run = runOf({ mode: "slide", params: { cards: 7 } });
    const start = createInitialState(conwip, run);
    const after = runRound(start, conwip, plantDraws(run, 1), run, [], noEmit);
    const same = (a: number[], b: number[]) => a.join(",") === b.join(",");
    const out: CaseResult[] = [
      { name: "slide start list", expected: `${fixture.conwipSlideStart.list.length} values as written`, actual: same(canonicalList(start), fixture.conwipSlideStart.list) ? "equal" : "differ", pass: same(canonicalList(start), fixture.conwipSlideStart.list) },
      { name: "slide start hash", expected: String(fixture.conwipSlideStart.hash), actual: String(hashState(start)), pass: hashState(start) === fixture.conwipSlideStart.hash },
      { name: "after literal round 1, list", expected: "as written", actual: same(canonicalList(after), fixture.conwipAfterLiteralRoundOne.list) ? "equal" : "differ", pass: same(canonicalList(after), fixture.conwipAfterLiteralRoundOne.list) },
      { name: "after literal round 1, hash", expected: String(fixture.conwipAfterLiteralRoundOne.hash), actual: String(hashState(after)), pass: hashState(after) === fixture.conwipAfterLiteralRoundOne.hash },
    ];
    const replayed = replayedLog();
    out.push({ name: "round 1 played by hand reaches the engine's round 1 board", expected: String(hashState(after)), actual: String(replayed.hash), pass: replayed.hash === hashState(after) });
    const log = logOf();
    const tampered = log.map((action, i) => (i === 4 ? { ...action, hash: (action.hash! + 1) >>> 0 } : action));
    let refused = false;
    try {
      replay(run, tampered, conwip);
    } catch (error) {
      refused = (error as { code?: string }).code === "replay_failed";
    }
    out.push({ name: "a log with a wrong hash is refused", expected: "replay_failed", actual: refused ? "replay_failed" : "accepted", pass: refused });
    out.push({ name: "the lists are not marked as hand checked", expected: "checkedBySagar false", actual: String(fixture.checkedBySagar), pass: fixture.checkedBySagar === false });
    return out;
  },
};
