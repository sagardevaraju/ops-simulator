/** Every visible check, in the order the tab lists them. */
import { bestCase, littlesLaw } from "./bounds";
import { conservation } from "./conservation";
import { courseEquations, courseSimulation } from "./course";
import { crossCheck } from "./crossCheck";
import { hashChecks } from "./hashes";
import { seedChecks } from "./seeds";
import { modeTraces } from "./modeTraces";
import { handTraces, liveGate, longTraces } from "./traces";
import { runCheck, type Check, type CheckResult } from "./types";

export const CHECKS: readonly Check[] = [
  conservation,
  bestCase,
  littlesLaw,
  handTraces,
  longTraces,
  modeTraces,
  courseEquations,
  courseSimulation,
  seedChecks,
  hashChecks,
  liveGate,
  crossCheck,
];

export type CheckReport = { results: CheckResult[]; pass: boolean; passed: number; failed: number };

export function report(results: CheckResult[]): CheckReport {
  const failed = results.filter((r) => !r.pass).length;
  return { results, pass: failed === 0, passed: results.length - failed, failed };
}

/** Runs the fast checks, or all of them. */
export function runChecks(tier: "fast" | "all" = "fast"): CheckReport {
  return report(CHECKS.filter((check) => tier === "all" || check.tier === "fast").map((check) => runCheck(check)));
}

export { goldenHashes } from "./hashes";
export type { CaseResult, Check, CheckResult, Evidence } from "./types";
