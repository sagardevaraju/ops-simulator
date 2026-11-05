/**
 * The live round's rules, item 26: the menu matches Plan's, a choice travels to the server and back
 * unchanged, the group's latest proposal and its commit are read from the log, and the reveal runs
 * the same cells with the same numbers in every browser.
 */
import { describe, expect, it } from "vitest";
import type { Action } from "../../src/core/types";
import { runBatch } from "../../src/experiments/runner";
import { isRoundChoice, isRoundPrediction, PACE_PPM_PER_PCT, ROUND_MENU } from "../../src/transport/transport";
import { BASELINES, drawPlan, GAME, leverCell, leverId, type Lever } from "../../src/ui/gameModel";
import { ageWords, decisionOf, leverOf, predictionOf, revealLevers, roundOf } from "../../src/ui/roundModel";

describe("the menu", () => {
  it("is Plan's: a pace from 60% to 120% in steps of 5, or 1 to 20 cards", () => {
    expect(ROUND_MENU).toEqual({ paceMinPct: GAME.paceMin, paceMaxPct: GAME.paceMax, paceStepPct: GAME.paceStep, cardsMin: GAME.cardsMin, cardsMax: GAME.cardsMax });
  });

  it("accepts every choice Plan's sliders can make, and nothing else", () => {
    for (let pct = GAME.paceMin; pct <= GAME.paceMax; pct += GAME.paceStep) expect(isRoundChoice("push", pct * PACE_PPM_PER_PCT)).toBe(true);
    for (let cards = GAME.cardsMin; cards <= GAME.cardsMax; cards++) expect(isRoundChoice("conwip", cards)).toBe(true);
    for (const [method, value] of [["push", 550_000], ["push", 1_250_000], ["push", 1_020_000], ["conwip", 0], ["conwip", 21], ["conwip", 2.5], ["mrp", 10]] as const) {
      expect(isRoundChoice(method, value), `${method} ${String(value)}`).toBe(false);
    }
  });

  it("checks a guess the way Plan's form does", () => {
    expect(isRoundPrediction("conwip", 10, [95, 1, 10])).toBe(true);
    expect(isRoundPrediction("conwip", 10, [95, 1, 10.5])).toBe(false);
    expect(isRoundPrediction("push", 1_000_000, [95, 1, 40])).toBe(true);
    expect(isRoundPrediction("push", 1_000_000, [95, 0, -1])).toBe(true);
    expect(isRoundPrediction("push", 1_000_000, [95, 0, 3])).toBe(false);
    expect(isRoundPrediction("push", 1_000_000, [201, 0, -1])).toBe(false);
    expect(isRoundPrediction("push", 1_000_000, [95, 2, -1])).toBe(false);
    expect(isRoundPrediction("push", 1_000_000, [95, 0])).toBe(false);
  });
});

describe("a choice on the wire", () => {
  it("goes out and comes back unchanged, and every encoded choice passes the server's checks", () => {
    const levers: Lever[] = [{ kind: "pace", pct: 60 }, { kind: "pace", pct: 115 }, { kind: "cards", cards: 1 }, { kind: "cards", cards: 20 }];
    for (const lever of levers) {
      for (const prediction of [{ shippedPct: 95, settles: true, floorJobs: 1 }, { shippedPct: 0, settles: false, floorJobs: null }]) {
        const d = decisionOf(lever, prediction);
        expect(isRoundChoice(d.method, d.value)).toBe(true);
        expect(isRoundPrediction(d.method, d.value, d.prediction)).toBe(true);
        expect(leverOf(d.method, d.value)).toEqual(lever);
        expect(predictionOf(d.prediction)).toEqual(prediction);
      }
    }
  });

  it("stores a pace as a share of the plan in parts per million, as the data model says", () => {
    expect(decisionOf({ kind: "pace", pct: 90 }, { shippedPct: 90, settles: false, floorJobs: null })).toEqual({ method: "push", value: 900_000, prediction: [90, 0, -1] });
  });

  it("never sends letting every order in, which is a baseline and not on the menu", () => {
    expect(() => decisionOf({ kind: "arrival" }, { shippedPct: 1, settles: false, floorJobs: null })).toThrow();
  });
});

let id = 0;
const propose = (seq: number, seat: number, value: number): Action => ({ kind: "propose", method: "conwip", value, prediction: [90, 1, 1], seq, actionId: `a${String(id++)}`, seat, round: 0, hash: 0, summary: { round: 0, wip: 0, shipped: 0 }, flagged: false });
const marker = (seq: number, seat: number, attempt: number): Action => ({ kind: "committed", attempt, seq, actionId: `committed ${String(attempt)}`, seat, round: 0, hash: null, summary: null, flagged: false });

describe("reading the group's log", () => {
  it("has nothing on the table at first", () => {
    expect(roundOf([], 1)).toEqual({ proposals: [], latest: null, commit: null });
  });

  it("takes the newest proposal, in sequence order however the log arrives", () => {
    const round = roundOf([propose(2, 2, 12), propose(1, 1, 10)], 1);
    expect(round.latest).toMatchObject({ seq: 2, seat: 2, lever: { kind: "cards", cards: 12 } });
    expect(round.proposals.map((p) => p.seq)).toEqual([1, 2]);
    expect(round.commit).toBeNull();
  });

  it("after a commit, the latest is the proposal it committed, and who committed is known", () => {
    const round = roundOf([propose(1, 1, 10), propose(2, 2, 12), marker(3, 1, 1)], 1);
    expect(round.commit).toEqual({ seq: 3, seat: 1, attempt: 1 });
    expect(round.latest?.seq).toBe(2);
  });

  it("a new attempt starts from a clean table", () => {
    const round = roundOf([propose(1, 1, 10), marker(2, 1, 1), propose(3, 2, 7)], 2);
    expect(round.commit).toBeNull();
    expect(round.proposals.map((p) => p.seq)).toEqual([3]);
  });

  it("skips an action it cannot read as a choice", () => {
    const odd = { ...propose(1, 1, 10), method: "mrp" } as Action;
    expect(roundOf([odd], 1).latest).toBeNull();
  });
});

describe("what the reveal runs", () => {
  it("each call once, plus Plan's four baselines, in the same order whatever order the calls come in", () => {
    const a = { groupNumber: 1, method: "conwip", value: 12, prediction: [] };
    const b = { groupNumber: 2, method: "push", value: 900_000, prediction: [] };
    const c = { groupNumber: 3, method: "conwip", value: 12, prediction: [] };
    const one = revealLevers([a, b, c]).map(leverId);
    expect(one).toEqual(revealLevers([c, b, a]).map(leverId));
    // Cap 12 is a group's call and a baseline, so it runs once.
    expect(one).toEqual(["arrival", "cards_12", "cards_7", "pace_100", "pace_90"]);
    for (const base of BASELINES) expect(one).toContain(leverId(base));
  });

  it("a cell's numbers do not depend on what runs beside it, so every screen in the room agrees", () => {
    // Fewer replications than the game's 200, to keep the test quick. The point is the equality.
    const plan = drawPlan(424_242, 1);
    const cap = leverCell(plan, { kind: "cards", cards: 10 });
    const pace = leverCell(plan, { kind: "pace", pct: 100 });
    const alone = runBatch({ cells: [cap], seed: plan.seed, attempt: plan.attempt, replications: 10, longRun: false });
    const together = runBatch({ cells: [pace, cap], seed: plan.seed, attempt: plan.attempt, replications: 10, longRun: false });
    expect(together.find((r) => r.cellId === cap.id)?.metrics).toEqual(alone[0]?.metrics);
  });
});

describe("the admin's ages", () => {
  it("reads in plain words", () => {
    expect([0, 4_999, 12_000, 59_999, 60_000, 3_599_999, 3_600_000].map(ageWords)).toEqual(["just now", "just now", "12 s ago", "59 s ago", "1 min ago", "59 min ago", "over an hour ago"]);
  });
});
