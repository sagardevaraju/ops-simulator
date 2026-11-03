/** The visible checks of item 14, run as tests, so the tab and Vitest read the same logic. */
import { describe, expect, it, vi } from "vitest";
import { CHECKS, runChecks } from "../../src/checks";
import { COURSE_FIRST_RUN, courseSimulationCases, runCourseSimulation } from "../../src/checks/course";
import { compare, crossCheckCases, runCrossCheckBatches } from "../../src/checks/crossCheck";
import { counted, runCheck } from "../../src/checks/types";
import choice from "../../src/checks/fixtures/cross_check_choice.json";
import { toTestTabData } from "../../src/ui/testTab";

vi.setConfig({ testTimeout: 300_000 });

const failing = <T extends { pass: boolean }>(cases: T[]): T[] => cases.filter((c) => !c.pass);

describe("fast checks", () => {
  it.each(CHECKS.filter((c) => c.tier === "fast").map((c) => [c.id, c] as const))("%s passes", (_id, check) => {
    const result = runCheck(check);
    expect(failing(result.cases)).toEqual([]);
    expect(result.pass).toBe(true);
  });
  it("traces and hand lists say Sagar has not checked them", () => {
    for (const id of ["hand-traces", "long-traces", "hashes", "live-gate", "cross-check"]) expect(CHECKS.find((c) => c.id === id)!.checkedBySagar, id).toBe(false);
  });
  it("the tab adapter groups plain results and carries the golden hashes", () => {
    const data = toTestTabData(runChecks("fast"));
    expect(data.summary.pass).toBe(true);
    expect(data.groups.map((g) => g.group)).toEqual(["Conservation", "Course laws", "Hand traces", "Course figures", "Seeds and plant", "Replay hashes", "Python gate model"]);
    expect(data.summary.results.map((r) => r.id)).not.toContain("best-case");
    expect(data.groups.flatMap((g) => g.rows).every((row) => row.failing.length === 0)).toBe(true);
    expect(data.groups.find((g) => g.group === "Hand traces")!.rows.every((row) => row.awaitingSagar)).toBe(true);
    expect(data.golden.slideStart).toBe(4023021688);
    expect(data.golden.afterLiteralRoundOne).toBe(1860717627);
    expect(data.golden.replayedRoundOne).toBe(1860717627);
  });
  it("a check that throws reports a failure instead of breaking the tab", () => {
    const result = runCheck({ ...CHECKS[0]!, run: () => { throw new Error("boom"); } });
    expect(result.pass).toBe(false);
    expect(result.cases[0]!.actual).toBe("boom");
  });
});

describe("best case as a bound, a slow check", () => {
  it("passes", () => {
    expect(failing(runCheck(CHECKS.find((c) => c.id === "best-case")!).cases)).toEqual([]);
  });
});

describe("the course simulation check, five stations, 200,000 rounds", () => {
  const cases = courseSimulationCases(runCourseSimulation());
  it("agrees with the exact chains within 3.5 standard errors, every counted case", () => {
    expect(counted(cases)).toHaveLength(30);
    expect(failing(counted(cases))).toEqual([]);
  });
  it("each counted case states the size of error it can catch", () => {
    for (const c of counted(cases).filter((c) => c.expected.includes("standard errors"))) expect(c.expected, c.name).toMatch(/catches an error of [0-9.]+% or more/);
  });
  it("shows the course equations beside them, labelled and not counted", () => {
    const shown = cases.filter((c) => c.counted === false);
    expect(shown).toHaveLength(20);
    expect(shown.every((c) => c.name.startsWith("approximation, "))).toBe(true);
  });
  it("would catch an engine 1% off on CONWIP throughput, which the first run's 1% tolerance against W / (W + 4) could not", () => {
    const results = runCourseSimulation().map((r) => ({ ...r, rawMetrics: { ...r.rawMetrics, throughput: { ...r.rawMetrics.throughput, mean: r.rawMetrics.throughput.mean! * 0.99 } } }));
    const caught = failing(counted(courseSimulationCases(results))).map((c) => c.name);
    expect(caught.filter((n) => n.startsWith("CONWIP")).length).toBe(5);
  });
  it("keeps the first run as it ran: 29 of 30 against the course equations, push WIP at 0.8536 failed", () => {
    expect(COURSE_FIRST_RUN.passed).toBe(29);
    expect(COURSE_FIRST_RUN.cases.filter((c) => !c.pass).map((c) => [c.name, c.actual])).toEqual([["push 0.8536: WIP, 5r / (1 - r)", "27.665"]]);
  });
});

describe("item 42's cross check, cells chosen in advance", () => {
  const { fresh, same } = runCrossCheckBatches();
  it("the recorded choice is the one committed before the first run", () => {
    expect(choice.cells).toHaveLength(5);
    expect([choice.freshSeed, choice.recordSeed, choice.replications, choice.zCritical]).toEqual([20261031, 20261110, 200, 2.5758293035489004]);
  });
  it("every 99% interval includes zero, every same seed mean is exact, and every growth flag agrees", () => {
    expect(failing(crossCheckCases(compare(fresh, same)))).toEqual([]);
  });
  it("a planted bias of 0.005 in one cell's output is caught, so the comparison can fail", () => {
    const biased = fresh.map((r, i) => (i === 0 ? { ...r, rawMetrics: { ...r.rawMetrics, throughput: { ...r.rawMetrics.throughput, mean: r.rawMetrics.throughput.mean! + 0.005 } } } : r));
    const caught = failing(crossCheckCases(compare(biased, same)));
    expect(caught.map((c) => c.name)).toEqual([`e3_tight_caps conwip_10, throughput, fresh seed ${choice.freshSeed}`]);
  });
});
