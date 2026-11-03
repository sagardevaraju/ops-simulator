/**
 * The course's CONWIP and push figures. The Robustness tab in the professor's queueing workbook,
 * five stations, process time 1, SCV 1, holding cost 1, with profit = 100 x throughput - WIP, an
 * inference that reproduces both optimal values the tab lists. The table is from
 * "The course's robustness test, worked by hand" in the design.
 */
import { runBatch, type CellResult, type Interval } from "../experiments/runner";
import { COURSE, namedSetting } from "../experiments/settings";
import { SE_LIMIT } from "./common";
import chainFile from "./fixtures/course_chains.json";
import firstRun from "./fixtures/course_first_run.json";
import choice from "./fixtures/cross_check_choice.json";
import { fmt, type CaseResult, type Check } from "./types";

const ERRORS = [-0.2, -0.1, 0, 0.1, 0.2];
/** Profit to one decimal, from the design's table: CONWIP, then push. */
const TABLE = { conwip: [63.4, 63.9, 64.0, 63.9, 63.6], push: [53.9, 58.3, 60.3, 56.2, 25.4] };

/** TH = W / (W + 4), held as a fraction so CT = WIP / TH = W + 4 is checked exactly. */
export const conwipThroughput = (w: number) => w / (w + 4);
/** The open line: WIP = 5r / (1 - r) and CT = 5 / (1 - r). */
export const pushWip = (r: number) => (5 * r) / (1 - r);
export const conwipProfit = (w: number) => 100 * conwipThroughput(w) - w;
export const pushProfit = (r: number) => 100 * r - pushWip(r);

const oneDecimal = (x: number) => Math.round(x * 10) / 10;

export const courseEquations: Check = {
  id: "course-equations",
  group: "Course figures",
  title: "The course's equations reproduce the Robustness tab",
  evidence: "course equation, arithmetic only",
  tier: "fast",
  checkedBySagar: null,
  note: "This shows only that the arithmetic is right. It is not evidence for the lesson, since the course's model has no capacity error and no customer queue. Rates are unrounded, so 0.776 x 1.2 is 0.9312.",
  run(): CaseResult[] {
    const out: CaseResult[] = [];
    ERRORS.forEach((x, i) => {
      const w = COURSE.bestCap * (1 + x);
      const r = COURSE.bestRate * (1 + x);
      out.push({ name: `CONWIP cap ${fmt(w, 1)}`, expected: fmt(TABLE.conwip[i]!, 1), actual: fmt(oneDecimal(conwipProfit(w)), 1), pass: oneDecimal(conwipProfit(w)) === TABLE.conwip[i] });
      out.push({ name: `push rate ${fmt(r, 4)}`, expected: fmt(TABLE.push[i]!, 1), actual: fmt(oneDecimal(pushProfit(r)), 1), pass: oneDecimal(pushProfit(r)) === TABLE.push[i] });
    });
    let exact = true;
    for (let w = 1; w <= 100; w++) exact &&= (w * (w + 4)) / w === w + 4;
    out.push({ name: "CT = WIP + 4 for W from 1 to 100, as W x (W + 4) / W in whole numbers", expected: "exact", actual: exact ? "exact" : "differs", pass: exact });
    let bestW = 1;
    for (let w = 1; w <= 60; w++) if (conwipProfit(w) > conwipProfit(bestW)) bestW = w;
    out.push({ name: "best whole cap", expected: "16", actual: String(bestW), pass: bestW === 16 });
    let bestR = 0;
    for (let i = 1; i < 1000; i++) if (pushProfit(i / 1000) > pushProfit(bestR)) bestR = i / 1000;
    out.push({ name: "best rate to 3 decimals", expected: "0.776", actual: fmt(bestR, 3), pass: bestR === 0.776 });
    const ct = 5 / (1 - COURSE.bestRate);
    out.push({ name: "push cycle time at 0.776", expected: "22.32", actual: fmt(ct, 2), pass: fmt(ct, 2) === "22.32" });
    return out;
  },
};

/** The first run's tolerances, kept for the record shown beside the chains. */
const FIRST_RUN = choice.courseSimulationTolerance;
const chains = chainFile as { cells: { cards: number; throughputPerCourseUnit: number }[] };
/** Replications for the comparison with the chains, as in the first run. */
const REPLICATIONS = FIRST_RUN.replications;

function courseCells() {
  const setting = namedSetting("E2a.course")!;
  return setting.cells.filter((cell) => cell.handOff === "none" && (cell.label === "conwip" || cell.label === "push_random"));
}

/**
 * Open line, one station, the engine's None order: a busy station finishes with chance s, then an
 * arrival with chance a joins and starts. Its end of round count is a birth and death chain with
 * mean L = rho (1 - a) / (1 - rho), rho = a / s, and departures are Bernoulli at a again, so five
 * stations hold 5L. The course's 5r / (1 - r) is the continuous form with SCV 1.
 */
export function pushChainWip(share: number, s: number, stations: number): number {
  const a = share * s;
  return (stations * share * (1 - a)) / (1 - share);
}

/** Within SE_LIMIT standard errors of an exact figure. */
function nearExact(name: string, want: number, got: Interval): CaseResult {
  const pass = got.mean !== null && got.se !== null && Math.abs(got.mean - want) <= SE_LIMIT * got.se;
  const z = got.mean !== null && got.se ? (got.mean - want) / got.se : Number.NaN;
  // The smallest error in the engine this figure would catch: SE_LIMIT standard errors, as a share of the exact value.
  const catches = got.se === null ? Number.NaN : ((SE_LIMIT * got.se) / Math.abs(want)) * 100;
  return { name, expected: `${fmt(want, 4)} within ${SE_LIMIT} standard errors, so it catches an error of ${fmt(catches, 1)}% or more`, actual: `${fmt(got.mean, 4)}, ${fmt(z, 2)} standard errors`, pass };
}

function approximation(name: string, want: number, got: number | null): CaseResult {
  return { name: `approximation, ${name}`, expected: fmt(want, 3), actual: `${fmt(got, 3)}, ${got === null ? "" : fmt(((got - want) / want) * 100, 1)}%`, pass: true, counted: false };
}

const scale = (x: Interval, by: number): Interval => ({
  mean: x.mean === null ? null : x.mean * by,
  se: x.se === null ? null : x.se * by,
  n: x.n,
  lo: x.lo === null ? null : x.lo * by,
  hi: x.hi === null ? null : x.hi * by,
});

/**
 * Course units: one unit is 20 rounds, so throughput x 20 and cycle time / 20. WIP is in jobs. Each
 * figure is compared with its exact chain in standard errors, and the course's equations are shown
 * beside it, labelled as approximations and not counted.
 */
export function courseSimulationCases(results: readonly CellResult[]): CaseResult[] {
  const cells = courseCells();
  const s = COURSE.successPpm / 1e6;
  const out: CaseResult[] = [];
  for (const result of results) {
    const cell = cells.find((c) => c.id === result.cellId)!;
    const th = scale(result.rawMetrics.throughput, COURSE.roundsPerUnit);
    const wip = result.rawMetrics.floorWip;
    const ct = scale(result.rawMetrics.floorCycleTime, 1 / COURSE.roundsPerUnit);
    if (cell.label === "conwip") {
      const w = cell.params.cards as number;
      const exact = chains.cells.find((c) => c.cards === w)!.throughputPerCourseUnit;
      out.push(nearExact(`CONWIP ${w}: throughput, exact closed chain`, exact, th));
      out.push({ name: `CONWIP ${w}: WIP equals the cap`, expected: String(w), actual: fmt(wip.mean, 6), pass: wip.mean === w });
      out.push(nearExact(`CONWIP ${w}: cycle time, W over the exact throughput`, w / exact, ct));
      out.push(approximation(`CONWIP ${w}: throughput, W / (W + 4)`, conwipThroughput(w), th.mean));
      out.push(approximation(`CONWIP ${w}: cycle time, W + 4`, w + 4, ct.mean));
    } else {
      const r = ((cell.params.releaseRatePpm as number) / 1e6) * COURSE.roundsPerUnit;
      const exactWip = pushChainWip(r, s, COURSE.stations);
      out.push(nearExact(`push ${fmt(r, 4)}: throughput, the release rate`, r, th));
      out.push(nearExact(`push ${fmt(r, 4)}: WIP, exact chain`, exactWip, wip));
      out.push(nearExact(`push ${fmt(r, 4)}: cycle time, exact chain by Little's Law`, exactWip / r, ct));
      out.push(approximation(`push ${fmt(r, 4)}: WIP, 5r / (1 - r)`, pushWip(r), wip.mean));
      out.push(approximation(`push ${fmt(r, 4)}: cycle time, 5 / (1 - r)${Math.abs(r - 0.776) < 1e-9 ? ", the course's 22.32" : ""}`, 5 / (1 - r), ct.mean));
    }
  }
  return out;
}

/**
 * Runs through runBatch, which calls the engine directly. These cells have 200,000 rounds, above the
 * validator's limit for scenarios people type, so they never go through a scenario or a share link.
 * The longer run is off, since the comparison is with stationary chains at this run length.
 */
export function runCourseSimulation(): CellResult[] {
  const setting = namedSetting("E2a.course")!;
  return runBatch({ cells: courseCells(), seed: setting.seed, replications: REPLICATIONS, longRun: false });
}

/** The first run's result, as it ran, shown beside the current check. */
export const COURSE_FIRST_RUN = firstRun as { note: string; commit: string; passed: number; cases: CaseResult[] };

export const courseSimulation: Check = {
  id: "course-simulation",
  group: "Course figures",
  title: "The engine agrees with exact chains on the course's five station line",
  evidence: "simulation against exact chains derived by hand, independent of both models",
  tier: "slow",
  checkedBySagar: null,
  note:
    `${FIRST_RUN.setting}, ${REPLICATIONS} replications. Each figure is compared with an exact chain for the engine's own round order, within ${SE_LIMIT} standard errors: ` +
    "push WIP from L = rho (1 - a) / (1 - rho) per station over five, and CONWIP throughput from the closed chain in fixtures/course_chains.json, which sits 0.72% to 0.90% above W / (W + 4). " +
    "The course's equations are shown beside them as approximations and are not counted. " +
    "What each figure can catch, at 3.5 standard errors on the first run: CONWIP throughput an error of about 0.7%, push throughput about 1%, " +
    "push WIP about 3.7% at 0.62, 4.2% at 0.70, 5.7% at 0.78, 7.8% at 0.85 and 15% at 0.93, and cycle times about the same as WIP. Each case states its own figure. " +
    `First run, kept as it ran: against the course's equations with 1% and 5% tolerances, ${COURSE_FIRST_RUN.passed} of ${COURSE_FIRST_RUN.cases.length} cases passed, and push WIP at 0.8536 failed, 27.67 against 29.15. ` +
    "On that run the engine's push WIP was within 0.4 standard errors of the exact chain at every rate.",
  run: () => courseSimulationCases(runCourseSimulation()),
};
