/**
 * The untimed hold: any player or instructor takes a station down until the same person brings it
 * back up. The independent checks are worked by hand on a one station CONWIP line at capacity 1
 * with one card and hand off none, where an untouched line ships t - 1 jobs after round t, and the
 * recorded hashes in src/checks/fixtures/hashes.json, which a game with no hold must still match.
 */
import { describe, expect, it } from "vitest";
import { beginRound, createInitialState, HOLD_RELEASE, holdStation, isDown, noEmit, runRound, summarize } from "../../src/core/engine";
import { plantDraws } from "../../src/core/plant";
import { applyAction, canonicalList, hashState, replay, startHandGame } from "../../src/core/replay";
import type { Action, ActionBody, RoundAction, RunSettings, State } from "../../src/core/types";
import { conwip } from "../../src/methods";
import { checkRound } from "../../src/board/checkRound";
import { HandSession } from "../../src/board/session";
import { errorCode, fixture, settings, station } from "../helpers/settings";

const oneStation = (over: Partial<RunSettings> = {}) => settings({ lineLength: 1, stations: [station()], handOff: "none", params: { cards: 1 }, ...over });
const hold = (station: number, by = 1): RoundAction => ({ kind: "hold", station, down: true, by });
const bringUp = (station: number, by = 1): RoundAction => ({ kind: "hold", station, down: false, by });

/** Plays rounds from..to, with the actions given for any round, and returns the state after each. */
function play(state: State, run: RunSettings, from: number, to: number, actions: Record<number, RoundAction[]> = {}): { state: State; shipped: number[] } {
  const shipped: number[] = [];
  let next = state;
  for (let t = from; t <= to; t++) {
    next = runRound(next, conwip, plantDraws(run, t), run, actions[t] ?? [], noEmit);
    shipped.push(next.shipped);
  }
  return { state: next, shipped };
}

describe("an untimed hold in the engine", () => {
  it("takes effect at the next round's start, never in the round it was made", () => {
    const run = oneStation();
    let state = runRound(createInitialState(conwip, run), conwip, plantDraws(run, 1), run, [hold(1)], noEmit);
    expect(state.pendingHold[1]).toBe(1);
    expect(state.heldBy[1]).toBe(0);
    expect(state.shipped).toBe(0);
    state = runRound(state, conwip, plantDraws(run, 2), run, [], noEmit);
    expect(state.pendingHold[1]).toBe(0);
    expect(state.heldBy[1]).toBe(1);
    // Untouched, round 2 ships job 1. Held, it ships nothing.
    expect(state.shipped).toBe(0);
  });

  it("a held station finishes nothing for many rounds, until released, and the release waits a round", () => {
    const run = oneStation();
    const start = createInitialState(conwip, run);
    const untouched = play(start, run, 1, 5).shipped;
    expect(untouched).toEqual([0, 1, 2, 3, 4]);
    const held = play(start, run, 1, 54, { 1: [hold(1)], 51: [bringUp(1)] });
    // Held from round 2 through round 51, so nothing ships in rounds 1 to 51.
    expect(held.shipped.slice(0, 51)).toEqual(new Array<number>(51).fill(0));
    expect(held.state.heldBy[1]).toBe(0);
    // Up again from round 52: job 1 has sat in the machine since round 1 and ships at once.
    expect(held.shipped.slice(51)).toEqual([1, 2, 3]);
  });

  it("the release is still pending, and the station still down, in the round it was made", () => {
    const run = oneStation();
    let state = play(createInitialState(conwip, run), run, 1, 3, { 1: [hold(1)], 3: [bringUp(1)] }).state;
    expect(state.heldBy[1]).toBe(1);
    expect(state.pendingHold[1]).toBe(HOLD_RELEASE);
    expect(isDown(state, run, 1)).toBe(true);
    state = beginRound(state, plantDraws(run, 4), run);
    expect(state.heldBy[1]).toBe(0);
    expect(state.pendingHold[1]).toBe(0);
    expect(isDown(state, run, 1)).toBe(false);
  });

  it("is down while held, by isDown", () => {
    const run = oneStation();
    const begun = beginRound(holdStation(createInitialState(conwip, run), 1, true, 1), plantDraws(run, 1), run);
    expect(isDown(begun, run, 1)).toBe(true);
  });

  it("only the holder can bring it back up", () => {
    const run = oneStation();
    const held = beginRound(holdStation(createInitialState(conwip, run), 1, true, 2), plantDraws(run, 1), run);
    expect(held.heldBy[1]).toBe(2);
    expect(() => holdStation(held, 1, false, 3)).toThrow(errorCode("not_your_turn"));
    expect(() => holdStation(held, 1, false, 1)).toThrow(errorCode("not_your_turn"));
    expect(holdStation(held, 1, false, 2).pendingHold[1]).toBe(HOLD_RELEASE);
    // The same refusal reaches runRound, so batch runs and the instructor simulation get it too.
    expect(() => runRound(held, conwip, plantDraws(run, 1), run, [bringUp(1, 3)], noEmit)).toThrow(errorCode("not_your_turn"));
  });

  it("only the holder of a pending hold can cancel it", () => {
    const run = oneStation();
    const pending = holdStation(createInitialState(conwip, run), 1, true, 2);
    expect(() => holdStation(pending, 1, false, 3)).toThrow(errorCode("not_your_turn"));
  });

  it("refuses a second hold on a station held or about to be, by anyone", () => {
    const run = oneStation();
    const pending = holdStation(createInitialState(conwip, run), 1, true, 2);
    expect(() => holdStation(pending, 1, true, 2)).toThrow(errorCode("bad_target"));
    expect(() => holdStation(pending, 1, true, 5)).toThrow(errorCode("bad_target"));
    const held = beginRound(pending, plantDraws(run, 1), run);
    expect(() => holdStation(held, 1, true, 2)).toThrow(errorCode("bad_target"));
    expect(() => holdStation(held, 1, true, 5)).toThrow(errorCode("bad_target"));
    // Still held while its release waits, so a new hold is refused then too.
    expect(() => holdStation(holdStation(held, 1, false, 2), 1, true, 5)).toThrow(errorCode("bad_target"));
  });

  it("refuses to bring up a station that is not held, or one already coming up", () => {
    const run = oneStation();
    const start = createInitialState(conwip, run);
    expect(() => holdStation(start, 1, false, 1)).toThrow(errorCode("bad_target"));
    const held = beginRound(holdStation(start, 1, true, 1), plantDraws(run, 1), run);
    expect(() => holdStation(holdStation(held, 1, false, 1), 1, false, 1)).toThrow(errorCode("bad_target"));
  });

  it("refuses a station off the line or a holder that is not a whole number from 1", () => {
    const start = createInitialState(conwip, oneStation());
    expect(() => holdStation(start, 0, true, 1)).toThrow(errorCode("bad_target"));
    expect(() => holdStation(start, 2, true, 1)).toThrow(errorCode("bad_target"));
    expect(() => holdStation(start, 1, true, 0)).toThrow(errorCode("bad_target"));
    expect(() => holdStation(start, 1, true, 1.5)).toThrow(errorCode("bad_target"));
    expect(() => holdStation(start, 1, true, -1)).toThrow(errorCode("bad_target"));
  });

  it("bringing up a pending hold cancels it, and the round runs as if it was never made", () => {
    const run = oneStation();
    const start = createInitialState(conwip, run);
    const untouched = play(start, run, 1, 4);
    const cancelled = play(start, run, 1, 4, { 1: [hold(1), bringUp(1)] });
    expect(cancelled.shipped).toEqual(untouched.shipped);
    expect(cancelled.state.heldBy[1]).toBe(0);
    expect(hashState(cancelled.state)).toBe(hashState(untouched.state));
  });

  it("a held station draws no random outage, a pending hold applies before the draw, and downLeft still counts down", () => {
    const sure = station(1_000_000, 1, { breakdownStartPpm: 1_000_000, breakdownLengthRounds: 5 });
    const run = oneStation({ stations: [sure] });
    const start = createInitialState(conwip, run);
    // Untouched, the sure outage starts in round 1.
    expect(beginRound(start, plantDraws(run, 1), run).downLeft[1]).toBe(5);
    // Held from round 1, the draw is skipped every round.
    let state = beginRound(holdStation(start, 1, true, 1), plantDraws(run, 1), run);
    for (let t = 2; t <= 30; t++) {
      expect(state.downLeft[1], `round ${t - 1}`).toBe(0);
      state = beginRound({ ...state, round: t }, plantDraws(run, t), run);
    }
    // The release applies first, and the station is up for that same round's draw.
    state = beginRound({ ...holdStation(state, 1, false, 1), round: 31 }, plantDraws(run, 31), run);
    expect(state.heldBy[1]).toBe(0);
    expect(state.downLeft[1]).toBe(5);
    // An outage already under way keeps counting down under a hold: 4, then 3, 2, 1, 0.
    let under = beginRound({ ...holdStation(start, 1, true, 1), downLeft: [0, 5] }, plantDraws(run, 1), run);
    const left = [under.downLeft[1]];
    for (let t = 2; t <= 6; t++) {
      under = beginRound({ ...under, round: t }, plantDraws(run, t), run);
      left.push(under.downLeft[1]);
    }
    expect(left).toEqual([4, 3, 2, 1, 0, 0]);
  });

  it("conserves jobs and cards on a random three station line with holds made and released", () => {
    const random = (ppm: number) => station(ppm, 1, { breakdownStartPpm: 50_000, breakdownLengthRounds: 3 });
    const run = settings({ seed: 7, params: { cards: 6 }, stations: [random(700_000), random(600_000), random(800_000)], handOff: "none" });
    let state = createInitialState(conwip, run);
    const holders = [0, 0, 0, 0];
    let heldRounds = 0;
    for (let t = 1; t <= 600; t++) {
      const actions: RoundAction[] = [];
      const k = 1 + (t % 3);
      if (t % 7 === 0 && holders[k] === 0 && state.pendingHold[k] === 0) {
        holders[k] = 1 + (t % 4);
        actions.push(hold(k, holders[k]));
      } else if (t % 11 === 0 && holders[k]! > 0) {
        actions.push(bringUp(k, holders[k]));
        holders[k] = 0;
      }
      // runRound checks conservation itself, as the state here is not transient.
      state = runRound(state, conwip, plantDraws(run, t), run, actions, noEmit);
      conwip.invariant(state);
      const summary = summarize(state);
      expect(summary.wip).toBeGreaterThanOrEqual(0);
      expect(summary.wip).toBeLessThanOrEqual(6);
      if (state.heldBy.some((by) => by > 0)) heldRounds++;
    }
    expect(heldRounds).toBeGreaterThan(100);
    expect(state.shipped).toBeGreaterThan(50);
  });
});

describe("the hash with holds", () => {
  const hashes = fixture<{ conwipSlideStart: { list: number[]; hash: number }; conwipAfterLiteralRoundOne: { list: number[]; hash: number } }>("hashes.json");
  const hand = () => settings({ mode: "slide", handOff: "literal", params: { cards: 7 } });

  it("is unchanged for the recorded hashes, now that every state carries heldBy and pendingHold at 0", () => {
    const run = hand();
    const start = createInitialState(conwip, run);
    expect(start.heldBy).toEqual([0, 0, 0, 0]);
    expect(start.pendingHold).toEqual([0, 0, 0, 0]);
    expect(canonicalList(start)).toEqual(hashes.conwipSlideStart.list);
    expect(hashState(start)).toBe(hashes.conwipSlideStart.hash);
    const after = runRound(start, conwip, plantDraws(run, 1), run, [], noEmit);
    expect(canonicalList(after)).toEqual(hashes.conwipAfterLiteralRoundOne.list);
    expect(hashState(after)).toBe(hashes.conwipAfterLiteralRoundOne.hash);
  });

  it("appends a marker, heldBy and pendingHold only when an entry is not 0, with a release as 4294967295", () => {
    const start = createInitialState(conwip, hand());
    const base = canonicalList(start);
    const pending = holdStation(start, 2, true, 3);
    expect(canonicalList(pending)).toEqual([...base, 4294967295, 0, 0, 0, 0, 0, 0, 3, 0]);
    const held = { ...start, heldBy: [0, 0, 3, 0] };
    expect(canonicalList(holdStation(held, 2, false, 3))).toEqual([...base, 4294967295, 0, 0, 3, 0, 0, 0, 4294967295, 0]);
    expect(hashState(pending)).not.toBe(hashState(start));
    expect(hashState(held)).not.toBe(hashState(pending));
  });
});

describe("a hold in hand play", () => {
  const hand = () => settings({ mode: "slide", handOff: "literal", params: { cards: 7 } });
  const endRound: ActionBody[] = [
    { kind: "endTurn", station: 3 },
    { kind: "endTurn", station: 2 },
    { kind: "endTurn", station: 1 },
  ];

  it("goes through applyAction on any turn, takes effect when the round ends, and replays from a log", () => {
    const run = hand();
    const bodies: ActionBody[] = [{ kind: "endTurn", station: 3 }, { kind: "hold", station: 3, down: true, by: 2 }, { kind: "endTurn", station: 2 }, { kind: "endTurn", station: 1 }];
    let game = startHandGame(conwip, run);
    const log: Action[] = bodies.map((body, i) => {
      game = applyAction(game, body, conwip, run);
      return { seq: i + 1, actionId: `a${i + 1}`, seat: 2, round: game.state.round, hash: hashState(game.state), summary: null, flagged: false, ...body };
    });
    expect(game.state.round).toBe(2);
    expect(game.state.heldBy[3]).toBe(2);
    expect(isDown(game.state, run, 3)).toBe(true);
    expect(replay(run, log, conwip).hash).toBe(hashState(game.state));
    expect(() => applyAction(game, { kind: "hold", station: 3, down: false, by: 1 }, conwip, run)).toThrow(errorCode("not_your_turn"));
    for (const body of [{ kind: "hold", station: 3, down: false, by: 2 } as ActionBody, ...endRound]) game = applyAction(game, body, conwip, run);
    expect(game.state.heldBy[3]).toBe(0);
  });

  it("a rewind to the round's start drops a hold made in it", () => {
    const run = hand();
    let game = startHandGame(conwip, run);
    game = applyAction(game, { kind: "hold", station: 1, down: true, by: 1 }, conwip, run);
    game = applyAction(game, { kind: "rewind", toRound: 1 }, conwip, run);
    expect(game.state.pendingHold[1]).toBe(0);
    expect(hashState(game.state)).toBe(hashState(startHandGame(conwip, run).state));
  });
});

describe("a hold in the hand play session", () => {
  function playRound(session: HandSession): void {
    const round = session.round;
    let guard = 0;
    while (session.round === round && guard++ < 50) session.autoStep();
  }
  const check = (session: HandSession) => checkRound(session.module, session.settings, session.turnEnds, session.presses, session.state, session.active);

  it("holds and releases a station a round later each, and Check round agrees all along", () => {
    const session = new HandSession();
    expect(session.holdStatus(2)).toBe("up");
    expect(session.hold(2)).toEqual({ kind: "holdSet", station: 2 });
    expect(session.holdStatus(2)).toBe("goingDown");
    expect(session.pendingHold(2)).toBe(1);
    expect(session.isDown(2)).toBe(false);
    playRound(session);
    expect(session.holdStatus(2)).toBe("held");
    expect(session.heldBy(2)).toBe(1);
    expect(session.isDown(2)).toBe(true);
    for (let t = 0; t < 5; t++) {
      expect(check(session).kind).not.toBe("mistake");
      playRound(session);
    }
    expect(session.release(2)).toEqual({ kind: "holdReleased", station: 2, cancelled: false });
    expect(session.holdStatus(2)).toBe("comingUp");
    expect(session.isDown(2)).toBe(true);
    playRound(session);
    expect(session.holdStatus(2)).toBe("up");
    expect(session.isDown(2)).toBe(false);
    expect(check(session).kind).not.toBe("mistake");
  });

  it("a held Station 2 passes nothing on, so Station 3 runs dry and shipping stops", () => {
    const session = new HandSession();
    session.hold(2);
    for (let t = 0; t < 12; t++) playRound(session);
    // By hand from the slide start: round 1 is up, so Station 3 ships its machine job and Station 2
    // passes one on. Station 2 is held from round 2, so Station 3 ships the 2 jobs it holds and runs
    // dry. All 7 cards stay on jobs, so wip stays 7.
    expect(session.rounds.map((r) => r.shipped)).toEqual([1, 2, 3, 3, 3, 3, 3, 3, 3, 3, 3, 3]);
    expect(session.rounds.map((r) => r.wip)).toEqual(new Array<number>(12).fill(7));
  });

  it("refuses a second hold, records nothing for it, and a rewind clears holds made after the rewind point", () => {
    const session = new HandSession();
    session.hold(1);
    playRound(session);
    expect(session.holdStatus(1)).toBe("held");
    expect(() => session.hold(1)).toThrow(errorCode("bad_target"));
    expect(session.presses).toHaveLength(1);
    session.release(1);
    expect(session.holdStatus(1)).toBe("comingUp");
    expect(session.presses).toHaveLength(2);
    // The release was made in round 2 and is dropped. The hold was made in round 1 and survives.
    session.rewind();
    expect(session.round).toBe(2);
    expect(session.holdStatus(1)).toBe("held");
    expect(session.presses).toHaveLength(1);
    // Round 2 is untouched now, so the next rewind goes to the start of round 1 and drops the hold.
    session.rewind();
    expect(session.round).toBe(1);
    expect(session.holdStatus(1)).toBe("up");
    expect(session.presses).toHaveLength(0);
  });

  it("releasing a hold still waiting cancels it", () => {
    const session = new HandSession();
    session.hold(3);
    expect(session.release(3)).toEqual({ kind: "holdReleased", station: 3, cancelled: true });
    expect(session.holdStatus(3)).toBe("up");
    playRound(session);
    expect(session.holdStatus(3)).toBe("up");
    expect(session.isDown(3)).toBe(false);
    expect(check(session).kind).not.toBe("mistake");
  });
});
