/**
 * The course's CONWIP and push figures. The Robustness tab in the professor's queueing workbook,
 * five stations, process time 1, SCV 1, holding cost 1, with profit = 100 x throughput - WIP, an
 * inference that reproduces both optimal values the tab lists. The table is from
 * "The course's robustness test, worked by hand" in the design.
 */
import { runBatch, type CellResult } from "../experiments/runner";
import { COURSE, namedSetting } from "../experiments/settings";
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

const TOL = choice.courseSimulationTolerance;

function courseCells() {
  const setting = namedSetting("E2a.course")!;
  return setting.cells.filter((cell) => cell.handOff === "none" && (cell.label === "conwip" || cell.label === "push_random"));
}

function within(name: string, want: number, got: number | null, relative: number): CaseResult {
  const pass = got !== null && Math.abs(got - want) <= relative * Math.abs(want);
  return { name, expected: `${fmt(want, 3)} within ${relative * 100}%`, actual: fmt(got, 3), pass };
}

/** Course units: one unit is 20 rounds, so throughput x 20 and cycle time / 20. WIP is in jobs. */
export function courseSimulationCases(results: readonly CellResult[]): CaseResult[] {
  const cells = courseCells();
  const out: CaseResult[] = [];
  for (const result of results) {
    const cell = cells.find((c) => c.id === result.cellId)!;
    const th = (result.metrics.throughput.mean ?? Number.NaN) * COURSE.roundsPerUnit;
    const wip = result.metrics.floorWip.mean;
    const ct = result.metrics.floorCycleTime.mean === null ? null : result.metrics.floorCycleTime.mean / COURSE.roundsPerUnit;
    if (cell.label === "conwip") {
      const w = cell.params.cards as number;
      out.push(within(`CONWIP ${w}: throughput`, conwipThroughput(w), th, TOL.throughputRelative));
      out.push(within(`CONWIP ${w}: WIP`, w, wip, TOL.wipRelative));
      out.push(within(`CONWIP ${w}: cycle time, W + 4`, w + 4, ct, TOL.cycleTimeRelative));
    } else {
      const r = ((cell.params.releaseRatePpm as number) / 1e6) * COURSE.roundsPerUnit;
      out.push(within(`push ${fmt(r, 4)}: throughput`, r, th, TOL.throughputRelative));
      out.push(within(`push ${fmt(r, 4)}: WIP, 5r / (1 - r)`, pushWip(r), wip, TOL.wipRelative));
      out.push(within(`push ${fmt(r, 4)}: cycle time, 5 / (1 - r)${Math.abs(r - 0.776) < 1e-9 ? ", the course's 22.32" : ""}`, 5 / (1 - r), ct, TOL.cycleTimeRelative));
    }
  }
  return out;
}

export function runCourseSimulation(): CellResult[] {
  const setting = namedSetting("E2a.course")!;
  return runBatch({ cells: courseCells(), seed: setting.seed, replications: TOL.replications });
}

export const courseSimulation: Check = {
  id: "course-simulation",
  group: "Course figures",
  title: "The engine agrees with the course's equations on the five station line",
  evidence: "simulation against the course equations",
  tier: "slow",
  checkedBySagar: null,
  note:
    `${TOL.setting}, ${TOL.replications} replications. Tolerances were set before any run: throughput ${TOL.throughputRelative * 100}%, WIP and cycle time ${TOL.wipRelative * 100}%. ${TOL.note} ` +
    "Recorded outcome of the first run: 29 of 30 cases pass, and push WIP at 0.8536 fails, 27.67 against 29.15, 5.1% low. " +
    "The engine side checks out: an exact chain for one station under the engine's own round order, derived separately, gives 27.91 there, and the engine is within 1% of that chain at all five rates. " +
    "The course's continuous equation sits 3% to 4.7% above that chain by construction, so a 5% tolerance left almost no room for noise. The tolerance stays as recorded, so this case shows as failed.",
  run: () => courseSimulationCases(runCourseSimulation()),
};
