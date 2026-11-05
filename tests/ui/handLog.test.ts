/**
 * Item 47. A group plays one game from a shared log, so a teammate's screen rebuilds the board from
 * the actions the player's moves recorded. The independent checks are the course numbers in
 * docs/module_contract.md (CONWIP at 7 cards under literal ships 1, 2, 3, 3, 4, 5, 6, 7 after
 * rounds 1 to 8), the engine's own replay of the same log, and the contract's Check round example
 * read on the teammate's copy.
 */
import { describe, expect, it } from "vitest";
import { checkRound } from "../../src/board/checkRound";
import { HandSession, MODE_IDS, type ModeId } from "../../src/board/session";
import { hashState, replay } from "../../src/core/replay";
import type { Action, ActionBody } from "../../src/core/types";

/** Runs one move on the player's session and returns what it recorded. */
function record(session: HandSession, move: (s: HandSession) => unknown): ActionBody[] {
  session.recorder = [];
  move(session);
  const sent = session.recorder;
  session.recorder = null;
  return sent;
}

function teammate(mode: ModeId, log: readonly ActionBody[]): HandSession {
  const copy = new HandSession(mode);
  for (const action of log) copy.applyLogged(action);
  return copy;
}

const check = (s: HandSession) => checkRound(s.module, s.settings, s.turnEnds, s.presses, s.state, s.active);

function expectSameGame(a: HandSession, b: HandSession): void {
  expect(hashState(b.state)).toBe(hashState(a.state));
  expect([b.round, b.active]).toEqual([a.round, a.active]);
  expect(b.turnEnds.map(hashState)).toEqual(a.turnEnds.map(hashState));
  expect(b.presses).toEqual(a.presses);
  expect([...b.pressed]).toEqual([...a.pressed]);
  expect(check(b)).toEqual(check(a));
}

/** The log as the server stores it, for the engine's own replay. */
function asActions(session: HandSession, log: readonly ActionBody[]): Action[] {
  const copy = new HandSession(session.mode);
  return log.map((body, i) => {
    copy.applyLogged(body);
    return { ...body, seq: i + 1, actionId: String(i), seat: 1, round: copy.round, hash: hashState(copy.state), summary: null, flagged: false } as Action;
  });
}

describe("a game played from the group's log", () => {
  it("ships 1, 2, 3, 3, 4, 5, 6, 7 on the teammate's copy too, as the contract's course table says", () => {
    const player = new HandSession();
    const log: ActionBody[] = [];
    while (player.round <= 8) log.push(...record(player, (s) => s.autoStep()));
    const copy = teammate("conwip", log);
    expect(copy.rounds.map((r) => r.shipped)).toEqual([1, 2, 3, 3, 4, 5, 6, 7]);
    expectSameGame(player, copy);
    // The engine's own replay of the same log reaches the same board, hash by hash.
    expect(replay(player.settings, asActions(player, log), player.module).hash).toBe(hashState(player.state));
  });

  it("matches move by move in every mode, partway through a turn included", () => {
    for (const mode of MODE_IDS) {
      const player = new HandSession(mode);
      const log: ActionBody[] = [];
      for (let step = 0; step < 60; step++) {
        log.push(...record(player, (s) => s.autoStep()));
        expectSameGame(player, teammate(mode, log));
      }
    }
  });

  it("a teammate sees the contract's Check round example: Station 3 ships and is done without starting", () => {
    const player = new HandSession();
    const log = [...record(player, (s) => s.finish()), ...record(player, (s) => s.transfer()), ...record(player, (s) => s.endTurn())];
    const result = check(teammate("conwip", log));
    expect(result.kind).toBe("mistake");
    if (result.kind !== "mistake") return;
    expect([result.round, result.station, result.rule]).toEqual([1, 3, "CW.start"]);
  });

  it("carries a hold signed by its seat, and a rewind to any round, as one entry each", () => {
    const player = new HandSession();
    player.holder = 2;
    const log: ActionBody[] = [];
    while (player.round < 3) log.push(...record(player, (s) => s.autoStep()));
    const held = record(player, (s) => s.hold(2));
    expect(held).toEqual([{ kind: "hold", station: 2, down: true, by: 2 }]);
    log.push(...held);
    while (player.round < 6) log.push(...record(player, (s) => s.autoStep()));
    const back = record(player, (s) => s.rewindTo(4));
    expect(back).toEqual([{ kind: "rewind", toRound: 4 }]);
    log.push(...back);
    expectSameGame(player, teammate("conwip", log));
    // Only the holder can bring the station back up, on every copy.
    const copy = teammate("conwip", log);
    expect(() => copy.applyLogged({ kind: "hold", station: 2, down: false, by: 1 })).toThrow();
    copy.applyLogged({ kind: "hold", station: 2, down: false, by: 2 });
    expect(copy.holdStatus(2)).toBe("comingUp");
  });

  it("a rewind to round 4 matches the solo rewinds one round at a time", () => {
    const solo = new HandSession();
    const group = new HandSession();
    for (const s of [solo, group]) while (s.round < 7) s.autoStep();
    while (solo.round > 4) solo.rewind();
    if (!solo.roundUntouched()) solo.rewind();
    group.rewindTo(4);
    expectSameGame(solo, group);
  });

  it("a copy rebuilt partway through a turn plays the rest of it by the rules, as the board that started it would", () => {
    // 1 card and 2 card are where a card freed by shipping could wrongly start a job on the same turn.
    for (const mode of MODE_IDS) {
      const player = new HandSession(mode);
      const log: ActionBody[] = [];
      while (player.round <= 10) {
        const copy = teammate(mode, log);
        const next = record(player, (s) => s.autoStep());
        expect(record(copy, (s) => s.autoStep()), `${mode} round ${player.round}`).toEqual(next);
        log.push(...next);
      }
    }
  });

  it("refuses an entry for a station whose turn it is not, and a rewind past the board", () => {
    const copy = new HandSession();
    expect(() => copy.applyLogged({ kind: "finish", station: 2 })).toThrow();
    expect(() => copy.applyLogged({ kind: "endTurn", station: 1 })).toThrow();
    expect(() => copy.applyLogged({ kind: "rewind", toRound: 3 })).toThrow();
    expect(() => copy.applyLogged({ kind: "release", count: 1 })).toThrow();
    copy.applyLogged({ kind: "checkRound" });
    expect(hashState(copy.state)).toBe(hashState(new HandSession().state));
  });
});
