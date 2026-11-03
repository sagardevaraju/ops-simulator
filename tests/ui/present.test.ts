/**
 * The screen's rules for what a result may say. These are the rules an expert would catch first: an
 * unsettled level never becomes a number, a growing queue shows a rate, and every figure carries its
 * evidence. Cells are real named settings, and results come from the runner on a short run.
 */
import { describe, expect, it } from "vitest";
import { runBatch, type CellResult, type Interval } from "../../src/experiments/runner";
import { findCell, NAMED_SETTINGS, namedSetting } from "../../src/experiments/settings";
import { floorFigure, layoutOf, leverStyle, outputFigure, plain, plannerErrorPct, planWords, plotted, signed, sliceCells, waitFigure } from "../../src/ui/present";

const iv = (mean: number, half = 0.01): Interval => ({ mean, se: half / 2, n: 10, lo: mean - half, hi: mean + half });

/** A result with only the parts the presenter reads, set by hand. */
function fake(cellId: string, over: Partial<CellResult>): CellResult {
  const base = runBatch({ cells: [findCell(cellId)!.cell], seed: 1, replications: 2, longRun: false })[0]!;
  return { ...base, ...over };
}

describe("numbers are written with a true minus sign", () => {
  it("signs growth and never writes minus zero", () => {
    expect(signed(0.2071, 4)).toBe("+0.2071");
    expect(signed(-0.0012, 4)).toBe("−0.0012");
    expect(signed(-0.00001, 4)).toBe("0.0000");
    expect(plain(-0.5, 1)).toBe("−0.5");
  });
});

describe("an interval narrower than the digits shown says so", () => {
  it("never prints the same number twice as a range", () => {
    const id = "e1_slack|push_plan|load_at_plan=0.5|error=0|stations=3|hand_off=literal";
    const base = fake(id, {});
    const result = { ...base, metrics: { ...base.metrics, throughput: { mean: 0.4, se: 0.0001, n: 10, lo: 0.39985, hi: 0.40015 } } };
    const out = outputFigure(findCell(id)!.cell, result);
    expect(out.kind === "value" && out.interval).toBe("interval under \u00b10.0005");
  });
});

describe("the planner's error is on the design system's base", () => {
  it("is minus the record's e, so the record's plus 15% reads as a plan 15% low", () => {
    const { cell } = findCell("e2b_steady_scv|push_plan|error_mode=plan|load_at_plan=1.1|error=0.15|stations=3|hand_off=literal")!;
    expect(plannerErrorPct(cell)).toBeCloseTo(-15, 9);
    expect(planWords(plannerErrorPct(cell))).toBe("plan 15% low");
    // Check by hand: plan = 0.80 / 1.15 = 0.6957, so (plan - 0.80) / plan = 1 - 1.15 = -0.15.
    const plan = cell.planCapacityPpm / 1e6;
    expect(((plan - 0.8) / plan) * 100).toBeCloseTo(-15, 3);
  });
});

describe("a level that is not settled never shows as a number", () => {
  const id = "e1_slack|push_plan|load_at_plan=0.9|error=0|stations=3|hand_off=literal";
  it("shows the words and no figure, and a chart gets null", () => {
    const result = fake(id, { levels: { floor: "notSettled", backlog: "settled", orders: "notSettled" }, metrics: { ...fake(id, {}).metrics, floorWip: null, customerWait: null } });
    const cell = findCell(id)!.cell;
    const floor = floorFigure(cell, result);
    expect(floor.kind).toBe("notSettled");
    expect(floor.text).toBe("not yet settled");
    expect(floor.text).not.toMatch(/\d/);
    expect(plotted(floor)).toBeNull();
    expect(waitFigure(cell, result).kind).toBe("notSettled");
  });
  it("refuses a figure even if a raw value were left in the shown metrics by mistake", () => {
    const base = fake(id, {});
    const result = { ...base, levels: { ...base.levels, floor: "notSettled" as const }, metrics: { ...base.metrics, floorWip: iv(7.9) } };
    expect(floorFigure(findCell(id)!.cell, result).kind).toBe("notSettled");
  });
});

describe("a growing floor shows its growth rate", () => {
  it("push released above capacity grows by subtraction, so the rate is labelled arithmetic", () => {
    const id = "e1_slack|push_plan|load_at_plan=1|error=0|stations=3|hand_off=literal";
    const cell = findCell(id)!.cell;
    const base = fake(id, {});
    const result = { ...base, levels: { floor: "growing" as const, backlog: "settled" as const, orders: "growing" as const }, growth: { floor: iv(0.0068, 0.003), backlog: iv(0, 0) }, queueLoads: { backlogPpm: 1_000_000, floorPpm: 1_000_000, backlogServerPpm: 800_000 } };
    const floor = floorFigure(cell, result);
    expect(floor.kind).toBe("growing");
    expect(floor.text).toBe("grows +0.0068 per round");
    expect(floor.kind === "growing" && floor.evidence).toBe("arithmetic");
    expect(plotted(floor)).toBeNull();
    expect(waitFigure(cell, result).text).toBe("grows");
  });
});

describe("arithmetic figures are labelled as arithmetic", () => {
  it("a cap's floor pinned at the cap under a backlog", () => {
    const id = "e1_slack|conwip_7|load_at_plan=1|error=0|stations=3|hand_off=literal";
    const cell = findCell(id)!.cell;
    const base = fake(id, {});
    const result = { ...base, levels: { ...base.levels, floor: "settled" as const }, metrics: { ...base.metrics, floorWip: { mean: 7, se: 0, n: 10, lo: 7, hi: 7 } } };
    const floor = floorFigure(cell, result);
    expect(floor.kind === "value" && floor.evidence).toBe("arithmetic");
    expect(floor.kind === "value" && floor.interval).toBeNull();
  });
  it("a rate below capacity with orders above it ships its rate, A9", () => {
    const id = "e2b_steady_scv|push_margin|error_mode=plan|load_at_plan=1.1|error=0|stations=3|hand_off=literal";
    const [result] = runBatch({ cells: [findCell(id)!.cell], seed: 1, replications: 2, longRun: false });
    const out = outputFigure(findCell(id)!.cell, result!);
    expect(out.kind === "value" && out.evidence).toBe("arithmetic");
    // 0.9 x 0.80 = 0.72 a round, which the run ships to within noise.
    expect(out.kind === "value" && Math.abs(out.value - 0.72)).toBeLessThan(0.01);
  });
  it("a cap's output is measured", () => {
    const id = "e1_slack|conwip_12|load_at_plan=1|error=0|stations=3|hand_off=literal";
    const [result] = runBatch({ cells: [findCell(id)!.cell], seed: 1, replications: 2, longRun: false });
    expect(outputFigure(findCell(id)!.cell, result!).kind === "value" && (outputFigure(findCell(id)!.cell, result!) as { evidence: string }).evidence).toBe("measured");
  });
});

describe("every named setting has a layout the screen can run", () => {
  it("each slice picks a whole set of cells, and the slices cover the setting", () => {
    for (const setting of NAMED_SETTINGS) {
      const layout = layoutOf(setting);
      expect(layout.replications.at(-1)).toBe(setting.replications);
      expect(layout.replications[0]).toBeGreaterThanOrEqual(10);
      let covered = 0;
      const combos = layout.slices.reduce<Record<string, string | number>[]>((acc, s) => acc.flatMap((c) => s.options.map((o) => ({ ...c, [s.key]: o.value }))), [{}]);
      for (const combo of combos) {
        const cells = sliceCells(setting, combo);
        expect(cells.length, `${setting.id} ${JSON.stringify(combo)}`).toBeGreaterThan(0);
        covered += cells.length;
      }
      expect(covered, setting.id).toBe(setting.cells.length);
    }
  });
  it("names every lever and gives each method its own line and marker", () => {
    for (const setting of NAMED_SETTINGS) {
      for (const cell of setting.cells) {
        const style = leverStyle(cell);
        expect(style.short).not.toMatch(/_/);
        expect(style.method).toBe(cell.method);
        expect(style.method === "push" ? ["triangle", "triangle-down"] : ["square"]).toContain(style.marker);
      }
    }
  });
  it("the guard rail reading says replicated, and never the failed half of the lesson", () => {
    const text = layoutOf(namedSetting("GuardRail")!).reading.text;
    expect(text).toMatch(/replicated on a new seed around output 0\.75, when orders exceed capacity/);
    expect(text.toLowerCase()).not.toMatch(/wip saving/);
  });
});
