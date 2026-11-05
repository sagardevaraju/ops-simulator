/**
 * The reveal's comparison, item 26, run in this browser from the attempt's seed once the server
 * publishes it. Every group's call and Plan's four baselines run on the same line and the same luck,
 * through the same batch runner and gameModel as Plan, so every screen in the room shows the same
 * numbers. Groups are listed in number order with no ranking. The private verdict on the goal is
 * shown only on a group's own screen, by the caller.
 */
import { runExperiment, type CellResult } from "../experiments/runner";
import type { Revealed } from "../transport/transport";
import { baselineName, compareTable } from "./decisionParts";
import { h } from "./dom";
import { BASELINES, drawPlan, GAME, leverCell, leverId, leverShort, outcomeOf, type Lever, type Plan } from "./gameModel";
import { leverOf, revealLevers } from "./roundModel";

export type RevealRun = { plan: Plan; results: Map<string, CellResult> };

export async function runReveal(revealed: Revealed, options: { signal: AbortSignal; onProgress(done: number, total: number): void }): Promise<RevealRun> {
  const plan = drawPlan(revealed.attemptSeed, revealed.attempt);
  const levers = revealLevers(revealed.decisions);
  const outcome = await runExperiment(
    { cells: levers.map((l) => leverCell(plan, l)), seed: plan.seed, attempt: plan.attempt, replications: GAME.replications },
    { signal: options.signal, readyMs: 10_000, onProgress: (p) => options.onProgress(p.cellsDone, levers.length) },
  );
  const results = new Map<string, CellResult>();
  for (const lever of levers) {
    const r = outcome.results.find((x) => x.cellId === leverCell(plan, lever).id);
    if (r) results.set(leverId(lever), r);
  }
  return { plan, results };
}

/** Each group's call in number order, then the baselines, all on the same luck. */
export function revealTable(run: RevealRun, revealed: Revealed, ownGroup: number | null): HTMLElement {
  const row = (lever: Lever) => {
    const result = run.results.get(leverId(lever));
    return result ? outcomeOf(run.plan, lever, result) : null;
  };
  const rows: { name: string; you?: boolean; outcome: ReturnType<typeof outcomeOf> }[] = [];
  for (const d of revealed.decisions) {
    const lever = leverOf(d.method, d.value);
    const outcome = lever ? row(lever) : null;
    if (lever && outcome) rows.push({ name: `Group ${d.groupNumber}: ${leverShort(lever)}`, you: d.groupNumber === ownGroup, outcome });
  }
  for (const lever of BASELINES) {
    const outcome = row(lever);
    if (outcome) rows.push({ name: baselineName(lever), outcome });
  }
  return h(
    "section",
    { class: "stack-tight", "aria-labelledby": "room-compare-h" },
    h("h2", { id: "room-compare-h" }, "Every group's call on the same line"),
    revealed.decisions.length === 0 ? h("p", { class: "muted" }, "No group committed a call this time, so only the four other ways are shown.") : null,
    h("div", { class: "table-scroll" }, compareTable("Each group's call and four other ways to feed the same line, on the same luck", run.plan, rows)),
    h("p", { class: "small muted honest" }, "Every group ran on the same line with the same luck, 200 times over, so these numbers are the same on every screen in the room. Groups are in number order, not ranked."),
  );
}
