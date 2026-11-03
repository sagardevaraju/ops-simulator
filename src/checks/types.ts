/**
 * Visible correctness checks, item 14. Every check returns plain data, so Vitest and the test tab
 * read the same results and cannot drift. The screen comes later, from the design system.
 */

/** How much a check proves. Arithmetic shows only that a sum is right, and the tab says so. */
export type Evidence =
  | "limiting case, worked by hand"
  | "course law"
  | "course equation, arithmetic only"
  | "simulation against exact chains derived by hand, independent of both models"
  | "trace from the Python references, not yet checked by Sagar"
  | "Python gate model, which the TypeScript was built to match, so shared errors cannot show"
  | "plant spec check values"
  | "hash lists written by hand, not yet checked by Sagar"
  | "conservation";

/** counted false marks a case shown for comparison only, such as a labelled approximation. */
export type CaseResult = { name: string; expected: string; actual: string; pass: boolean; counted?: false };

export const counted = (cases: readonly CaseResult[]): CaseResult[] => cases.filter((c) => c.counted !== false);

export type CheckResult = {
  id: string;
  group: string;
  title: string;
  evidence: Evidence;
  /** Every case passed. */
  pass: boolean;
  cases: CaseResult[];
  /** Traces and hand lists stay false until Sagar checks them himself. */
  checkedBySagar: false | null;
  note: string;
  durationMs: number;
};

/** fast runs when the tab opens. slow runs on request, as it takes from seconds to a minute. */
export type Check = {
  id: string;
  group: string;
  title: string;
  evidence: Evidence;
  tier: "fast" | "slow";
  note: string;
  checkedBySagar: false | null;
  run(): CaseResult[];
};

export const fmt = (x: number | null | undefined, digits = 4): string =>
  x === null || x === undefined ? "none" : Number.isFinite(x) ? x.toFixed(digits) : String(x);

export function runCheck(check: Check, now: () => number = () => performance.now()): CheckResult {
  const start = now();
  let cases: CaseResult[];
  try {
    cases = check.run();
  } catch (error) {
    cases = [{ name: "the check ran", expected: "no error", actual: error instanceof Error ? error.message : String(error), pass: false }];
  }
  return {
    id: check.id,
    group: check.group,
    title: check.title,
    evidence: check.evidence,
    pass: counted(cases).length > 0 && counted(cases).every((c) => c.pass),
    cases,
    checkedBySagar: check.checkedBySagar,
    note: check.note,
    durationMs: now() - start,
  };
}
