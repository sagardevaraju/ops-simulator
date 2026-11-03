/**
 * What the experiment screen may say about a result, as plain data. No DOM here, so tests can check
 * the rules that matter most: a level that is not settled never becomes a number, a growing queue
 * shows its growth rate, and every figure carries the evidence behind it.
 */
import type { CellResult, Interval } from "../experiments/runner";
import type { ExperimentCell, NamedSetting } from "../experiments/settings";
import { PPM } from "../experiments/settle";

/** The evidence words, as tags. "replicated" is the lesson's own state from its recorded test. */
export type Evidence = "measured" | "arithmetic" | "exploratory" | "failed" | "replicated";

export const EVIDENCE_WORDS: Record<Evidence, string> = {
  measured: "measured",
  arithmetic: "arithmetic",
  exploratory: "exploratory",
  failed: "failed its test",
  replicated: "replicated on a new seed",
};

/** A figure for one table cell or chart point. */
export type Figure =
  | { kind: "value"; value: number; text: string; interval: string | null; evidence: Evidence; note: string | null }
  | { kind: "growing"; rate: number; text: string; interval: string | null; evidence: Evidence; note: string }
  | { kind: "notSettled"; text: string; note: string }
  | { kind: "none"; text: string; note: string };

const MINUS = "−";

/** A signed number with a true minus sign. */
export function signed(value: number, digits: number): string {
  const text = Math.abs(value).toFixed(digits);
  if (Number(text) === 0) return (0).toFixed(digits);
  return value < 0 ? `${MINUS}${text}` : `+${text}`;
}

/** A plain number with a true minus sign. */
export function plain(value: number, digits: number): string {
  const text = Math.abs(value).toFixed(digits);
  return value < 0 && Number(text) !== 0 ? `${MINUS}${text}` : text;
}

/** Digits for a rate: four for the course line's small rates, three otherwise. */
export const rateDigits = (value: number) => (Math.abs(value) < 0.1 ? 4 : 3);

/** Thousands with commas, the way the design writes them. */
export const thousands = (value: number) => Math.round(value).toLocaleString("en-US");

function intervalText(interval: Interval, digits: number, sign = false): string | null {
  if (interval.lo === null || interval.hi === null) return null;
  const f = sign ? signed : plain;
  if (interval.lo === interval.hi) return null;
  const lo = f(interval.lo, digits);
  const hi = f(interval.hi, digits);
  // An interval narrower than the last digit shown would read "0.400 to 0.400", so say how narrow it is.
  if (lo === hi) return `interval under \u00b1${(0.5 * 10 ** -digits).toFixed(digits + 1)}`;
  return `${lo} to ${hi}`;
}

/** A push setting whose release rate sits below the floor's capacity and below its orders ships its rate, A9. */
function shipsItsRate(cell: ExperimentCell, result: CellResult): boolean {
  if (cell.method !== "push" || cell.params.onArrival === 1) return false;
  const loads = result.queueLoads;
  if (!loads || loads.backlogPpm === null) return false;
  return loads.floorPpm < PPM && loads.backlogPpm >= PPM;
}

/** Output, jobs per round. A rate is always reported, so this is never "not settled". */
export function outputFigure(cell: ExperimentCell, result: CellResult): Figure {
  const shown = result.metrics.throughput;
  if (!shown || shown.mean === null) return { kind: "none", text: "none shipped", note: "No job shipped in the measured window." };
  const digits = rateDigits(shown.mean);
  if (shipsItsRate(cell, result)) {
    return { kind: "value", value: shown.mean, text: plain(shown.mean, digits), interval: intervalText(shown, digits), evidence: "arithmetic", note: "a rate below capacity ships its rate" };
  }
  return { kind: "value", value: shown.mean, text: plain(shown.mean, digits), interval: intervalText(shown, digits), evidence: "measured", note: null };
}

/** Under a standing backlog a cap's floor holds exactly the cap, every round, so the level is arithmetic. */
function pinnedAtCap(cell: ExperimentCell, level: Interval): boolean {
  return cell.method === "conwip" && level.mean === cell.params.cards && (level.se === 0 || level.se === null);
}

function growthFigure(growth: Interval, evidence: Evidence, note: string): Figure {
  const rate = growth.mean ?? 0;
  return { kind: "growing", rate, text: `grows ${signed(rate, 4)} per round`, interval: intervalText(growth, 4, true), evidence, note };
}

const NOT_SETTLED_NOTE = "Its level depends on the run length, so no figure is shown.";

/** Floor WIP in jobs: a settled level, a growth rate, or "not yet settled". Never an unsettled level. */
export function floorFigure(cell: ExperimentCell, result: CellResult): Figure {
  const state = result.levels.floor;
  if (state === "growing") {
    // Push released above the floor's capacity grows by subtraction, A2. Anything else is measured.
    const byRule = cell.method === "push" && result.queueLoads !== null && result.queueLoads.floorPpm >= PPM;
    return growthFigure(result.growth.floor, byRule ? "arithmetic" : "measured", byRule ? "release minus capacity" : "the floor keeps growing");
  }
  const shown = result.metrics.floorWip;
  if (state !== "settled" || !shown || shown.mean === null) return { kind: "notSettled", text: "not yet settled", note: NOT_SETTLED_NOTE };
  if (pinnedAtCap(cell, shown)) return { kind: "value", value: shown.mean, text: plain(shown.mean, 1), interval: null, evidence: "arithmetic", note: "equals the cap under a backlog" };
  return { kind: "value", value: shown.mean, text: plain(shown.mean, 1), interval: intervalText(shown, 1), evidence: "measured", note: null };
}

/** Customer wait, order to shipment, in rounds. It grows whenever either queue grows. */
export function waitFigure(cell: ExperimentCell, result: CellResult): Figure {
  if (cell.orders.pattern === "none") return { kind: "none", text: "no orders", note: "Work is always available, so there is no customer wait." };
  const state = result.levels.orders;
  if (state === "growing") {
    const queue = result.levels.backlog === "growing" ? "backlog" : "floor";
    const growth = result.growth[queue];
    const where = queue === "backlog" ? "the outside backlog" : "the floor";
    return { kind: "growing", rate: growth.mean ?? 0, text: "grows", interval: `with ${where}, ${signed(growth.mean ?? 0, 4)} jobs per round`, evidence: "measured", note: `grows with ${where}` };
  }
  const shown = result.metrics.customerWait;
  if (state !== "settled" || !shown || shown.mean === null) return { kind: "notSettled", text: "not yet settled", note: NOT_SETTLED_NOTE };
  return { kind: "value", value: shown.mean, text: plain(shown.mean, 1), interval: intervalText(shown, 1), evidence: "measured", note: null };
}

/** The value a chart may plot for a figure: only a value, never a growing or unsettled level. */
export const plotted = (figure: Figure): number | null => (figure.kind === "value" ? figure.value : null);

// ---------- Levers ----------

export type Marker = "triangle" | "triangle-down" | "square" | "circle";

export type LeverStyle = {
  name: string;
  short: string;
  method: "push" | "conwip";
  dash: number[];
  marker: Marker;
  hollow: boolean;
  width: number;
};

/** Names and line styles. Push is solid with triangles, a cap is dashed with squares, and each variant also differs in marker fill or dash. */
export function leverStyle(cell: Pick<ExperimentCell, "label" | "method" | "params">): LeverStyle {
  const label = cell.label;
  const cards = cell.params.cards;
  const base = cell.method === "push" ? { method: "push" as const, dash: [], marker: "triangle" as Marker, hollow: false, width: 2.5 } : { method: "conwip" as const, dash: [8, 6], marker: "square" as Marker, hollow: false, width: 2.5 };
  switch (true) {
    case label === "push_plan":
      return { ...base, name: "Push, release at the plan rate", short: "Push at plan" };
    case label === "push_margin":
      return { ...base, name: "Push, release at 0.9 of the plan rate", short: "Push at 0.9 of plan", hollow: true, width: 2 };
    case label === "arrival":
      return { ...base, name: "Push, release on arrival", short: "Release on arrival", marker: "triangle-down", dash: [2, 3], width: 2 };
    case label === "push_rate": {
      const rate = (cell.params.releaseRatePpm as number) / PPM;
      return { ...base, name: `Push, release rate ${plain(rate, 4)}`, short: `Rate ${plain(rate, 4)}` };
    }
    case label === "push_random":
      return { ...base, name: "Push, random release", short: "Push, random", hollow: true };
    case label === "push_even":
      return { ...base, name: "Push, even release", short: "Push, even" };
    case label === "conwip":
      return { ...base, name: "CONWIP, the cap at that error", short: "CONWIP" };
    case /^conwip_\d+_reset$/.test(label): {
      const n = Number(label.split("_")[1]);
      return { ...base, name: `CONWIP, cap ${n} rescaled by the true error`, short: `Cap ${n} rescaled`, dash: [3, 4], hollow: n === 12, width: 2 };
    }
    case /^conwip_\d+$/.test(label): {
      const n = Number(label.split("_")[1]);
      return { ...base, name: `CONWIP, card cap ${n}`, short: `Cap ${n}`, hollow: n === 12 };
    }
    default:
      return { ...base, name: label, short: label + (cards ? ` ${cards}` : "") };
  }
}

// ---------- How each named setting is laid out ----------

export type Slice = { key: "handOff" | "load"; label: string; options: { value: string | number; label: string }[] };

export type Layout = {
  /** The factor along the chart's x axis, or null when the setting has no sweep axis. */
  axis: { key: string; label: string; tick: (x: number) => string; word: (x: number) => string; toX: (cell: ExperimentCell) => number } | null;
  slices: Slice[];
  /** Replication choices, smallest first. The last is the record's own count. */
  replications: number[];
  /** The reading from "Experiments the app ships", with its evidence, and any note on reading the axis. */
  reading: { text: string; evidence: Evidence[] };
  axisNote: string | null;
};

const handOffSlice: Slice = {
  key: "handOff",
  label: "Hand off",
  options: [
    { value: "literal", label: "Literal" },
    { value: "none", label: "None" },
  ],
};

const loadSlice = (values: number[]): Slice => ({ key: "load", label: "Orders over plan", options: values.map((v) => ({ value: v, label: plain(v, 1) })) });

/**
 * The planner's error on the design system's base: (plan minus capacity) over plan, plus when the plan
 * was high. The record's e is capacity over plan minus 1, so this is minus e exactly.
 */
export const plannerErrorPct = (cell: ExperimentCell) => -Number(cell.factors.error) * 100;

export function planWords(pct: number): string {
  const n = Math.round(Math.abs(pct));
  if (n === 0) return "plan exact";
  return pct > 0 ? `plan ${n}% high` : `plan ${n}% low`;
}

const signedPct = (x: number) => (Math.round(x) === 0 ? "0%" : `${x > 0 ? "+" : MINUS}${Math.abs(Math.round(x))}%`);

const plannerAxis = {
  key: "error",
  label: "planner's error, percent of plan",
  tick: signedPct,
  word: planWords,
  toX: plannerErrorPct,
};

const E2B_NOTE = "Plus means the plan was high. The record names each cell by e, capacity over plan minus 1, so its e of plus 15% is a plan 15% low here.";

export function layoutOf(setting: NamedSetting): Layout {
  const record = setting.replications;
  const reps = [10, 50, record].filter((n, i, all) => n <= record && all.indexOf(n) === i);
  switch (setting.id) {
    case "E1":
      return {
        axis: { key: "load", label: "load, orders over capacity", tick: (x) => plain(x, 1), word: (x) => `load ${plain(x, 2)}`, toX: (c) => Number(c.factors.load) },
        slices: [handOffSlice],
        replications: reps,
        reading: {
          text: "At a load of 0.857 or below on three stations, the methods tie when no push setting throttles below orders. A cap that never holds an order back is release on arrival, so much of this is arithmetic (A10).",
          evidence: ["measured", "arithmetic"],
        },
        axisNote: null,
      };
    case "E2a.course":
      return {
        axis: { key: "error", label: "error in the control, percent of its best value", tick: signedPct, word: (x) => `control ${signedPct(x)}`, toX: (c) => Number(c.factors.error) * 100 },
        slices: [handOffSlice],
        replications: [10, record].filter((n, i, all) => all.indexOf(n) === i),
        reading: {
          text: "A wrong cap costs little, and a rate set too high costs far more. On the course's own equations, push loses more than half its profit when the rate is 20% too high, while CONWIP moves from 64.0 to 63.6. That is arithmetic in the course's model, which has no capacity error and no customer queue.",
          evidence: ["arithmetic"],
        },
        axisNote: "The course's line runs 200,000 rounds a replication, so even 10 replications take a while.",
      };
    case "E2a.rt5":
      return {
        axis: null,
        slices: [handOffSlice],
        replications: reps,
        reading: { text: "RT5 on this plant, reported only: the rate step adds 2.46 times the floor WIP of the cap step.", evidence: ["measured"] },
        axisNote: "RT5 compares three rates with two caps and has no sweep axis, so it shows as a table.",
      };
    case "E2b":
    case "E2b.successForm":
      return {
        axis: plannerAxis,
        slices: [loadSlice([0.9, 1, 1.1]), handOffSlice],
        replications: reps,
        reading: {
          text: "No method wins everywhere: of 95 map cells 5 are CONWIP clear, 0 are push clear and 90 have no clear winner. A cap does not find free capacity. It buys output with floor WIP on the same curve. At a load of 1.00 or above, floor growth is arithmetic and only the output price is measured.",
          evidence: ["measured", "exploratory"],
        },
        axisNote: E2B_NOTE,
      };
    case "E3":
      return {
        axis: { key: "cards", label: "card cap, cards", tick: (x) => String(x), word: (x) => `cap ${x}`, toX: (c) => Number(c.params.cards) },
        slices: [loadSlice([0.8, 0.9, 1]), handOffSlice],
        replications: reps,
        reading: { text: "Near capacity each extra 1% of output costs about 12% to 13% more floor WIP, under either method.", evidence: ["measured"] },
        axisNote: null,
      };
    case "GuardRail":
      return {
        axis: plannerAxis,
        slices: [handOffSlice],
        replications: reps,
        reading: {
          text: "A cap's main value is its guard rail: replicated on a new seed around output 0.75, when orders exceed capacity. These curves are the decision game's comparison and stay exploratory in every state, since the recorded test checks errors around a stated reference, not this panel.",
          evidence: ["replicated", "exploratory"],
        },
        axisNote: E2B_NOTE,
      };
    default:
      return { axis: null, slices: [handOffSlice], replications: reps, reading: { text: setting.question, evidence: ["exploratory"] }, axisNote: null };
  }
}

/** The cells a slice selects, in a stable order: by the axis value, then by lever as the setting lists them. */
export function sliceCells(setting: NamedSetting, choice: Record<string, string | number>): ExperimentCell[] {
  return setting.cells.filter((cell) =>
    Object.entries(choice).every(([key, value]) => (key === "handOff" ? cell.handOff === value : Number(cell.factors[key]) === Number(value))),
  );
}

/** Lever labels in the order the setting first lists them. */
export function leverOrder(cells: readonly ExperimentCell[]): string[] {
  const out: string[] = [];
  for (const cell of cells) if (!out.includes(cell.label)) out.push(cell.label);
  return out;
}

/** Load as a plain figure and whether it sits at or above capacity, which the screen flags. */
export function loadFigure(result: CellResult): { text: string; atOrAbove: boolean } | null {
  if (result.load === null) return null;
  if (!Number.isFinite(result.load)) return { text: "no capacity", atOrAbove: true };
  return { text: plain(result.load, 3), atOrAbove: result.load >= 1 };
}

/** Elapsed time in words, for the run's record line. */
export function elapsedWords(ms: number): string {
  if (ms < 100) return "under 0.1 s";
  if (ms < 10_000) return `${(ms / 1000).toFixed(1)} s`;
  const seconds = Math.round(ms / 1000);
  if (seconds < 60) return `${seconds} s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m} min ${String(s).padStart(2, "0")} s`;
}
