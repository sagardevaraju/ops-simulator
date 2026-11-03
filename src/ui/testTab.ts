/**
 * A thin data adapter for the test tab, item 14. The screen itself comes later from the design system.
 * This only runs the checks one at a time, giving the page a turn between them, and groups the plain
 * results for display.
 */
import { CHECKS, goldenHashes, report, type CheckReport, type CheckResult } from "../checks";
import { runCheck } from "../checks/types";

export type TestTabRow = {
  id: string;
  title: string;
  pass: boolean;
  evidence: string;
  /** Shown beside traces and hand lists: Sagar has not checked these himself. */
  awaitingSagar: boolean;
  cases: number;
  failing: CheckResult["cases"];
  note: string;
  seconds: number;
};

export type TestTabData = { groups: { group: string; rows: TestTabRow[] }[]; summary: CheckReport; golden: ReturnType<typeof goldenHashes> };

export function toTestTabData(summary: CheckReport): TestTabData {
  const groups: TestTabData["groups"] = [];
  for (const result of summary.results) {
    let group = groups.find((g) => g.group === result.group);
    if (!group) groups.push((group = { group: result.group, rows: [] }));
    group.rows.push({
      id: result.id,
      title: result.title,
      pass: result.pass,
      evidence: result.evidence,
      awaitingSagar: result.checkedBySagar === false,
      cases: result.cases.length,
      failing: result.cases.filter((c) => !c.pass),
      note: result.note,
      seconds: result.durationMs / 1000,
    });
  }
  return { groups, summary, golden: goldenHashes() };
}

/** Runs the chosen checks, reporting each as it finishes. */
export async function runTestTab(tier: "fast" | "all", onResult?: (result: CheckResult) => void): Promise<TestTabData> {
  const results: CheckResult[] = [];
  for (const check of CHECKS) {
    if (tier === "fast" && check.tier !== "fast") continue;
    await new Promise<void>((resolve) => setTimeout(resolve, 0));
    const result = runCheck(check);
    results.push(result);
    onResult?.(result);
  }
  return toTestTabData(report(results));
}
