/**
 * Hand play on the screen's session. The independent checks are the course numbers in
 * docs/module_contract.md ("Results": CONWIP at 7 cards under literal ships 1, 2, 3, 3, 4, 5, 6, 7
 * after rounds 1 to 8) and the contract's own Check round example.
 */
import { describe, expect, it } from "vitest";
import { createInitialState, noEmit, runRound } from "../../src/core/engine";
import { plantDraws } from "../../src/core/plant";
import { hashState } from "../../src/core/replay";
import { conwip } from "../../src/methods";
import { checkRound } from "../../src/board/checkRound";
import { HandSession, handSettings } from "../../src/board/session";

function playRound(session: HandSession): void {
  const round = session.round;
  let guard = 0;
  while (session.round === round && guard++ < 50) session.autoStep();
}

function check(session: HandSession) {
  return checkRound(session.module, session.settings, session.turnEnds, session.presses, session.state, session.active);
}

describe("hand play session", () => {
  it("ships 1, 2, 3, 3, 4, 5, 6, 7 after rounds 1 to 8, as the contract's course table says", () => {
    const session = new HandSession();
    for (let t = 1; t <= 8; t++) playRound(session);
    expect(session.rounds.map((r) => r.shipped)).toEqual([1, 2, 3, 3, 4, 5, 6, 7]);
    expect(Math.max(...session.rounds.map((r) => r.wip))).toBeLessThanOrEqual(7);
  });

  it("reaches the engine's own board every round", () => {
    const session = new HandSession();
    const run = handSettings();
    let auto = createInitialState(conwip, run);
    for (let t = 1; t <= 20; t++) {
      playRound(session);
      auto = runRound(auto, conwip, plantDraws(run, t), run, [], noEmit);
      expect(hashState(session.turnEnds[(t - 1) * 3 + 2]!), `round ${t}`).toBe(hashState({ ...auto, round: t }));
    }
  });

  it("Check round finds the contract's example: Station 3 ships and is done without starting", () => {
    const session = new HandSession();
    session.finish();
    session.transfer();
    session.endTurn();
    const result = check(session);
    expect(result.kind).toBe("mistake");
    if (result.kind !== "mistake") return;
    expect([result.round, result.station]).toEqual([1, 3]);
    expect(result.first).toMatchObject({ zone: "machine.3", expected: 1, actual: 0 });
    expect(result.rule).toBe("CW.start");
  });

  it("Check round says all right after correct play, and still to do partway through a turn", () => {
    const session = new HandSession();
    playRound(session);
    playRound(session);
    expect(check(session).kind).toBe("stillToDo");
    session.finish();
    session.start();
    session.transfer();
    expect(check(session)).toEqual({ kind: "allRight", round: 3, station: 3 });
  });

  it("Check round cites the release rule for a job brought in without a card", () => {
    const session = new HandSession();
    for (let i = 0; i < 8; i++) session.autoStep();
    while (session.active === 1 && session.ruleReleaseCount() > 0) session.autoStep();
    session.releaseOne();
    session.endTurn();
    const result = check(session);
    expect(result.kind).toBe("mistake");
    if (result.kind !== "mistake") return;
    expect([result.round, result.station, result.rule]).toEqual([1, 1, "CW.release"]);
  });

  it("Check round cites the release rule for a job pushed in with no free card, even while the turn is open", () => {
    const session = new HandSession();
    for (let r = 0; r < 3; r++) playRound(session);
    // Round 4: every card is on a job, so the rules bring in nothing at Station 1.
    while (session.active !== 1) session.autoStep();
    session.finish();
    session.start();
    expect(session.freeCards).toBe(0);
    session.releaseOne();
    const open = check(session);
    expect(open.kind).toBe("mistake");
    if (open.kind === "mistake") expect([open.round, open.station, open.rule]).toEqual([4, 1, "CW.release"]);
    session.endTurn();
    const closed = check(session);
    expect(closed.kind).toBe("mistake");
    if (closed.kind === "mistake") expect([closed.round, closed.station, closed.rule]).toEqual([4, 1, "CW.release"]);
  });

  it("a breakdown press holds a job for a round, and Check round does not blame it", () => {
    const session = new HandSession();
    session.breakdown(2, 1);
    playRound(session);
    expect(session.isDown(2)).toBe(true);
    playRound(session);
    expect(check(session).kind).toBe("stillToDo");
    expect(session.rounds.map((r) => r.shipped)).toEqual([1, 2]);
  });

  it("rewind goes to this round's start, then to the round before", () => {
    const session = new HandSession();
    playRound(session);
    const roundTwo = hashState(session.state);
    playRound(session);
    session.autoStep();
    session.rewind();
    expect(session.round).toBe(3);
    session.rewind();
    expect(session.round).toBe(2);
    expect(hashState(session.state)).toBe(roundTwo);
    expect(session.turnEnds).toHaveLength(3);
    session.rewind();
    expect(session.round).toBe(1);
    expect(session.canRewind()).toBe(false);
  });
});
