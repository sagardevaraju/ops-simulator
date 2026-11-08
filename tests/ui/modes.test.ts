/**
 * Hand play in every mode. The independent checks are the engine's own rounds (runRound on a clean
 * copy, which the module traces in tests/methods/modes.test.ts tie to the Python references) and the
 * course numbers in docs/module_contract.md. The session records 2 card's fetch as free moves, so it
 * must reach the engine's board exactly, hash for hash.
 */
import { describe, expect, it } from "vitest";
import { createInitialState, noEmit, runRound } from "../../src/core/engine";
import { plantDraws } from "../../src/core/plant";
import { hashState } from "../../src/core/replay";
import { checkRound } from "../../src/board/checkRound";
import { nextRuleStep, releaseStep } from "../../src/board/modeView";
import { HandSession, handSettings, MODE_IDS, modeModule, type ModeId } from "../../src/board/session";
import { modeLesson, stationsTakenDown } from "../../src/board/summary";

function playRound(session: HandSession): void {
  const round = session.round;
  let guard = 0;
  while (session.round === round && guard++ < 80) session.autoStep();
  expect(session.round, "the round ended").toBe(round + 1);
}

/** The active station's steps by the rules, without ending its turn. */
function playSteps(session: HandSession): void {
  if (session.canFinish()) session.finish();
  if (session.startWouldMove()) session.start();
  if (session.hasTransfer()) session.transfer();
  if (session.active === 1) while (session.ruleReleaseCount() > 0) session.releaseOne();
}

function check(session: HandSession) {
  return checkRound(session.module, session.settings, session.turnEnds, session.presses, session.state, session.active);
}

const SHIPPED: Record<ModeId, number[]> = {
  // docs/module_contract.md "Results", literal, rounds 1 to 8. Push at one job a round is checked against its own engine run.
  conwip: [1, 2, 3, 3, 4, 5, 6, 7],
  kanban1: [1, 1, 2, 2, 3, 3, 4, 4],
  kanban2: [2, 2, 3, 4, 5, 6, 7, 8],
  mrp: [1, 2, 3, 3, 4, 5, 6, 7],
  push: [1, 2, 3, 3, 4, 5, 6, 7],
};

describe.each(MODE_IDS.map((mode) => [mode] as const))("hand play, %s", (mode) => {
  it("plays from the slide start at the slide's settings", () => {
    const session = new HandSession(mode);
    expect(session.module).toBe(modeModule(mode));
    expect(session.settings.mode).toBe("slide");
    expect(session.floorJobs()).toBe(mode === "kanban2" ? 12 : 7);
  });

  it("played by the rules, reaches the engine's own board at the end of every round", () => {
    const session = new HandSession(mode);
    const run = handSettings(1, mode);
    const module = modeModule(mode);
    let auto = createInitialState(module, run);
    for (let t = 1; t <= 16; t++) {
      playRound(session);
      auto = runRound(auto, module, plantDraws(run, t), run, [], noEmit);
      expect(hashState(session.turnEnds[(t - 1) * 3 + 2]!), `round ${t}`).toBe(hashState({ ...auto, round: t }));
    }
  });

  it("ships what the course table says after rounds 1 to 8", () => {
    const session = new HandSession(mode);
    for (let t = 1; t <= 8; t++) playRound(session);
    expect(session.rounds.map((r) => r.shipped)).toEqual(SHIPPED[mode]);
  });

  it("Check round finds nothing wrong after play by the rules, and still to do partway through a turn", () => {
    const session = new HandSession(mode);
    for (let t = 1; t <= 5; t++) playRound(session);
    expect(check(session).kind).toBe("stillToDo");
    playSteps(session);
    expect(check(session)).toEqual({ kind: "allRight", round: 6, station: 3 });
  });

  it("a machine taken down stays down until brought up, and Check round never blames the hold", () => {
    const session = new HandSession(mode);
    playRound(session);
    session.hold(2);
    expect(session.holdStatus(2)).toBe("goingDown");
    playRound(session);
    expect(session.holdStatus(2)).toBe("held");
    expect(session.isDown(2)).toBe(true);
    const machine = session.state.zones["machine.2"]!.slice();
    playRound(session);
    playRound(session);
    // Down for good: the job in its machine never moves, round after round.
    expect(session.state.zones["machine.2"]).toEqual(machine);
    session.release(2);
    expect(session.holdStatus(2)).toBe("comingUp");
    expect(session.isDown(2)).toBe(true);
    playRound(session);
    expect(session.holdStatus(2)).toBe("up");
    playRound(session);
    expect(check(session).kind).toBe("stillToDo");
    while (session.active > 1) session.autoStep();
    playSteps(session);
    expect(check(session)).toEqual({ kind: "allRight", round: 7, station: 1 });
  });

  it("rewind past a hold drops it, and the board is the round's start again", () => {
    const session = new HandSession(mode);
    playRound(session);
    const start = hashState(session.state);
    session.autoStep();
    session.hold(3);
    session.rewind();
    expect(session.holdStatus(3)).toBe("up");
    expect(hashState(session.state)).toBe(start);
    expect(session.presses).toEqual([]);
  });

  it("Station 1's release step agrees with the rule, and an extra job is flagged as a mistake", () => {
    const session = new HandSession(mode);
    while (session.active !== 1) session.autoStep();
    while (session.ruleReleaseCount() > 0 || session.canFinish() || session.startWouldMove()) session.autoStep();
    expect(releaseStep(session).needed).toBe(false);
    session.releaseOne();
    expect(releaseStep(session).wrong).toBe(true);
    session.endTurn();
    const result = check(session);
    expect(result.kind).toBe("mistake");
    if (result.kind === "mistake") expect([result.round, result.station]).toEqual([1, 1]);
  });
});

describe("the push and MRP release count", () => {
  it("push brings in exactly one job a round when played for you, never more", () => {
    const session = new HandSession("push");
    for (let t = 1; t <= 6; t++) {
      const before = session.state.nextJobId;
      playRound(session);
      expect(session.state.nextJobId - before, `round ${t}`).toBe(1);
    }
  });
  it("MRP brings in the slide 37 plan, 4, 2, 2, 1, 4, 4, 4, 4, then nothing", () => {
    const session = new HandSession("mrp");
    const released: number[] = [];
    for (let t = 1; t <= 10; t++) {
      const before = session.state.nextJobId;
      playRound(session);
      released.push(session.state.nextJobId - before);
    }
    expect(released).toEqual([4, 2, 2, 1, 4, 4, 4, 4, 0, 0]);
    // docs/rule_table.md: Station 1 holds 21 jobs at the end of round 8, in its pile and machine.
    const eight = session.turnEnds[23]!;
    expect(eight.zones["inbound.1"]!.length + eight.zones["machine.1"]!.length).toBe(21);
  });
});

describe("2 card's fetch, recorded as free moves", () => {
  it("leaves the production card behind and puts the move card on, as the engine does", () => {
    const session = new HandSession("kanban2");
    // Round 1, Station 3: finish, start, then the hand off fetches from Station 2 and ships.
    session.finish();
    session.start();
    const before = session.state;
    const outcome = session.transfer();
    expect(outcome.kind).toBe("shipped");
    expect(hashState(session.state)).toBe(hashState(session.previewTransfer()));
    const fetched = session.state.zones["inbound.3"]!.filter((id) => !before.zones["inbound.3"]!.includes(id));
    for (const id of fetched) expect(session.state.jobs[id]!.card).toEqual({ type: "M", owner: 3 });
    expect(check(session).kind).toBe("allRight");
  });
});

describe("the level end lessons, read off the player's own board", () => {
  const play = (mode: ModeId, rounds: number, hold?: number) => {
    const session = new HandSession(mode);
    for (let t = 1; t <= rounds; t++) {
      if (hold && t === 2) session.hold(hold);
      playRound(session);
    }
    return modeLesson(session, session.rounds.slice(0, rounds)).join(" ");
  };
  it("1 card explains the half pace only when the rounds show it", () => {
    expect(play("kanban1", 8)).toContain("one job every other round");
  });
  it("2 card names when it slowed down", () => {
    expect(play("kanban2", 12)).toContain("From round 10 it shipped one job every other round");
  });
  it("MRP counts the pile in front of Station 1", () => {
    expect(play("mrp", 8)).toContain("The plan brought in 25 jobs");
    // docs/rule_table.md: Station 1 holds 21 jobs at the end of round 8.
    expect(play("mrp", 8)).toContain("21 jobs were there at the end, 20 waiting and 1 in its machine");
  });
  it("push says what a machine taken down did, and suggests one when none was", () => {
    expect(play("push", 8, 2)).toContain("While Station 2 was down, new jobs kept coming anyway");
    expect(play("push", 8)).toContain("take a machine down");
  });
});

describe("which machines were down, for the level end", () => {
  it("counts a machine that was down for a round the line played", () => {
    const session = new HandSession("conwip");
    session.hold(2);
    playRound(session);
    playRound(session);
    expect(stationsTakenDown(session)).toEqual([2]);
  });
  it("leaves out a machine taken down and brought back before it ever went down", () => {
    const session = new HandSession("conwip");
    session.hold(2);
    expect(session.holdStatus(2)).toBe("goingDown");
    session.release(2);
    expect(session.holdStatus(2)).toBe("up");
    for (let t = 0; t < 8; t++) playRound(session);
    expect(session.presses.some((p) => "down" in p && p.down)).toBe(true);
    expect(stationsTakenDown(session)).toEqual([]);
    expect(modeLesson(session, session.rounds.slice(0, 8)).join(" ")).not.toContain("was down");
  });
  it("leaves out a press made after the last round, which never reached a round", () => {
    const session = new HandSession("push");
    for (let t = 0; t < 8; t++) playRound(session);
    session.hold(3);
    expect(stationsTakenDown(session)).toEqual([]);
    expect(modeLesson(session, session.rounds.slice(0, 8)).join(" ")).toContain("take a machine down");
  });
});

describe("a player who does exactly what the coach says", () => {
  /** Takes the coach's next step until it says End turn, then ends the turn. */
  function followCoach(session: HandSession): void {
    for (let guard = 0; guard < 20; guard++) {
      const step = nextRuleStep(session);
      if (step === null) break;
      if (step === "finish") session.finish();
      else if (step === "start") session.start();
      else if (step === "transfer") session.transfer();
      else session.releaseOne();
    }
    session.endTurn();
  }

  it.each(MODE_IDS.map((mode) => [mode] as const))("%s: plays a clean game and ships the course table", (mode) => {
    const session = new HandSession(mode);
    for (let turn = 0; turn < 8 * 3; turn++) followCoach(session);
    expect(session.rounds.map((r) => r.shipped)).toEqual(SHIPPED[mode]);
    expect(check(session).kind).not.toBe("mistake");
  });

  it("is never pointed back at start after shipping freed the card (1 card, round 1, Station 3)", () => {
    const session = new HandSession("kanban1");
    session.finish();
    expect(nextRuleStep(session)).toBe("transfer");
    session.transfer();
    // The card is free now, but start has passed for this turn.
    expect(session.startWouldMove()).toBe(true);
    expect(nextRuleStep(session)).toBeNull();
  });

  it("is never asked to finish a machine that is down, and the clean game agrees", () => {
    const session = new HandSession("conwip");
    session.hold(3);
    for (let turn = 0; turn < 3; turn++) followCoach(session);
    expect(session.isDown(3)).toBe(true);
    expect(session.canFinish()).toBe(true);
    expect(nextRuleStep(session)).not.toBe("finish");
    for (let turn = 0; turn < 3; turn++) followCoach(session);
    expect(check(session).kind).not.toBe("mistake");
  });
});

describe("Check round's citation for a job started out of order", () => {
  it("cites the start rule when a machine holds a job the rules did not start", () => {
    const session = new HandSession("kanban1");
    session.finish();
    session.transfer();
    session.start();
    session.endTurn();
    const result = check(session);
    expect(result.kind).toBe("mistake");
    if (result.kind === "mistake") {
      expect(result.first).toMatchObject({ zone: "machine.3", expected: 0, actual: 1 });
      expect(result.rule).toBe("K1.start");
    }
  });
});

describe("a step skipped while the rules called for it stays due", () => {
  it("CONWIP: ship before start leaves start due, as the contract's own Check round example needs", () => {
    const session = new HandSession("conwip");
    session.finish();
    expect(nextRuleStep(session)).toBe("start");
    session.transfer();
    expect(session.stepOpen("start")).toBe(true);
    expect(nextRuleStep(session)).toBe("start");
  });
  it("1 card: a start that was not possible when the player shipped has passed", () => {
    const session = new HandSession("kanban1");
    session.finish();
    session.transfer();
    expect(session.stepOpen("start")).toBe(false);
  });
});
