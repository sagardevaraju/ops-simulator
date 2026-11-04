/** The decision game's rules, checked by hand against the design's "Decision game" values. */
import { describe, expect, it } from "vitest";
import { runBatch } from "../../src/experiments/runner";
import { drawPlan, GAME, guardRailLevers, leverCell, outcomeOf, planErrorPct, planHeadline, plannerSizedCards, roundsOnFloor, scoreOf, shippedPerRound, type Outcome } from "../../src/ui/gameModel";

describe("the plan form", () => {
  it("draws an error within plus or minus 20%, and the plan figure is 0.80 / (1 + e)", () => {
    for (let attempt = 0; attempt < 50; attempt++) {
      const plan = drawPlan(12345, attempt);
      expect(Math.abs(plan.errorPpm)).toBeLessThanOrEqual(200_000);
      expect(Math.abs(plan.planPpm - 800_000 / (1 + plan.errorPpm / 1e6))).toBeLessThanOrEqual(1);
      // Orders at 1.1 times plan, floored to whole ppm.
      expect(plan.ordersPpm).toBe(Math.floor((1_100_000 * plan.planPpm) / 1_000_000));
      // The design system's planner's error is minus e.
      expect(planErrorPct(plan)).toBeCloseTo((-plan.errorPpm / 1e6) * 100, 3);
    }
  });
  it("words the headline by sign: a plan above capacity is too high", () => {
    const high = { seed: 1, attempt: 0, errorPpm: -100_000, planPpm: 888_888, ordersPpm: 977_776 };
    expect(planHeadline(high).big).toBe("The plan was 10% too high.");
    const low = { ...high, errorPpm: 100_000, planPpm: 727_272, ordersPpm: 799_999 };
    expect(planHeadline(low).big).toBe("The plan was 10% too low.");
  });
  it("sizes the cap from the plan figure, 10 when e is 0 or above and 11 below, and steps it 20% each way", () => {
    expect(plannerSizedCards({ seed: 1, attempt: 0, errorPpm: 0, planPpm: 800_000, ordersPpm: 880_000 })).toBe(10);
    const plan = { seed: 1, attempt: 0, errorPpm: -50_000, planPpm: 842_105, ordersPpm: 926_315 };
    expect(plannerSizedCards(plan)).toBe(11);
    expect(guardRailLevers(plan).cards.map((l) => (l.kind === "cards" ? l.cards : 0))).toEqual([9, 11, 13]);
  });
  it("turns a pace in percent of plan into a release rate", () => {
    const plan = drawPlan(7, 0);
    const cell = leverCell(plan, { kind: "pace", pct: 90 });
    expect(cell.params.releaseRatePpm).toBe(Math.floor((900_000 * plan.planPpm) / 1_000_000));
    expect(cell.orders).toEqual({ pattern: "steady", ratePpm: plan.ordersPpm });
    expect(cell.horizon).toBe(GAME.horizon);
  });
});

describe("what a run says", () => {
  const plan = drawPlan(99, 0);
  const run = (lever: Parameters<typeof leverCell>[1]) => outcomeOf(plan, lever, runBatch({ cells: [leverCell(plan, lever)], seed: plan.seed, attempt: 0, replications: 10 })[0]!);
  it("a cap under a standing backlog holds exactly its cards", () => {
    const o = run({ kind: "cards", cards: 8 });
    expect(o.floor.kind).toBe("settled");
    expect(o.floor.kind === "settled" && o.floor.jobs.mean).toBe(8);
    expect(o.floor.kind === "settled" && o.floor.pinned).toBe(true);
  });
  it("reads the rounds a job spends on the floor by Little's Law, matching the time the engine measured", () => {
    const cell = leverCell(plan, { kind: "cards", cards: 8 });
    const result = runBatch({ cells: [cell], seed: plan.seed, attempt: 0, replications: 10 })[0]!;
    const o = outcomeOf(plan, { kind: "cards", cards: 8 }, result);
    // The rate is the run's own throughput, recovered from its share of the plan.
    expect(shippedPerRound(plan, o)).toBeCloseTo(result.metrics.throughput!.mean!, 9);
    const rounds = roundsOnFloor(plan, o)!;
    expect(rounds).toBeCloseTo(8 / result.metrics.throughput!.mean!, 9);
    // Little's Law against the engine's own start to finish time: the same within 2%.
    const measured = result.rawMetrics.floorCycleTime.mean;
    expect(measured).toBeTruthy();
    expect(Math.abs(rounds - measured!) / measured!).toBeLessThan(0.02);
  });
  it("gives no time on the floor for a floor still climbing", () => {
    const o = run({ kind: "arrival" });
    if (o.floor.kind === "climbing") expect(roundsOnFloor(plan, o)).toBeNull();
  });
  it("letting every order straight in at 1.1 times plan floods the floor whenever orders exceed capacity", () => {
    const o = run({ kind: "arrival" });
    if (plan.ordersPpm > 800_000) {
      expect(o.floor.kind).toBe("climbing");
      expect(o.goal.verdict).toBe("missed");
    }
  });
});

describe("the score", () => {
  const settled: Outcome = { shippedPct: { mean: 80, lo: 79, hi: 81 }, ceilingShare: { mean: 0.95, lo: 0.94, hi: 0.96 }, floor: { kind: "settled", jobs: { mean: 10, lo: 10, hi: 10 }, pinned: true }, wait: { kind: "climbing" }, goal: { verdict: "met", reasons: [] } };
  it("is 100 minus the mean absolute percent error, with the settle question 100 or 0", () => {
    // Output 10% off scores 90, settles right scores 100, floor 20% off scores 80: mean 90.
    expect(scoreOf({ shippedPct: 88, settles: true, floorJobs: 12 }, settled)).toEqual({ score: 90, parts: 3 });
    // Saying it keeps climbing when it settled: 90 and 0, and the floor count is not scored.
    expect(scoreOf({ shippedPct: 88, settles: false, floorJobs: null }, settled)).toEqual({ score: 45, parts: 2 });
  });
  it("never scores a floor count when the floor kept climbing, and skips the settle question when the run could not tell", () => {
    const climbing: Outcome = { ...settled, floor: { kind: "climbing", per100: { mean: 20, lo: 18, hi: 22 } } };
    expect(scoreOf({ shippedPct: 80, settles: true, floorJobs: 12 }, climbing)).toEqual({ score: 50, parts: 2 });
    const unclear: Outcome = { ...settled, floor: { kind: "unclear" } };
    expect(scoreOf({ shippedPct: 80, settles: true, floorJobs: 12 }, unclear)).toEqual({ score: 100, parts: 1 });
  });
});
