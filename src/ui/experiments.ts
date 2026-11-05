/**
 * The experiment screen, item 15. Each named setting from "Experiments the app ships" runs in a web
 * worker through src/experiments/runner.ts, in slices the user picks, with 95% intervals, progress
 * and cancel. A level shows as a figure only once the runner calls it settled. A growing queue shows
 * its growth rate, and a level that is not yet settled shows those words and no number.
 */
import { BatchCancelled, runExperiment, type BatchProgress, type CellResult } from "../experiments/runner";
import { NAMED_SETTINGS, namedSetting, RECORD_SEED, type ExperimentCell, type NamedSetting } from "../experiments/settings";
import { sweepChart, type ChartHandle, type ChartSeries } from "./charts";
import { evidenceTag, failurePlate, h, loadingNote } from "./dom";
import {
  elapsedWords,
  floorFigure,
  layoutOf,
  leverOrder,
  leverStyle,
  loadFigure,
  outputFigure,
  plain,
  plotted,
  sliceCells,
  thousands,
  waitFigure,
  type Figure,
  type Layout,
} from "./present";
import type { Screen } from "./screen";

type RunKey = string;
type Done = { results: CellResult[]; cells: ExperimentCell[]; ranIn: "worker" | "chunks"; ms: number; replications: number; longRun: boolean; sliceWords: string };
type View = { kind: "idle" } | { kind: "running"; progress: BatchProgress; started: number } | { kind: "done"; done: Done } | { kind: "cancelled" } | { kind: "failed"; detail: string };

/** Results stay in memory for this visit only. Batch outcomes are never stored or sent. */
const finished = new Map<RunKey, Done>();
/** The form's last choices per setting, for this visit only. */
const choices = new Map<string, { slice: Record<string, string | number>; replications: number; longRun: boolean }>();


function defaultChoice(setting: NamedSetting, layout: Layout) {
  const saved = choices.get(setting.id);
  if (saved) return saved;
  const slice: Record<string, string | number> = {};
  for (const s of layout.slices) slice[s.key] = s.key === "load" ? (setting.id === "E3" ? 0.9 : 1.1) : "literal";
  // The course line runs 200,000 rounds a replication, where a run ten times as long is impractical here.
  return { slice, replications: layout.replications[0]!, longRun: setting.id !== "E2a.course" };
}

function sliceWords(layout: Layout, slice: Record<string, string | number>): string {
  return layout.slices.map((s) => `${s.label.toLowerCase()} ${s.options.find((o) => o.value === slice[s.key])?.label.toLowerCase() ?? slice[s.key]}`).join(", ");
}

const keyOf = (id: string, c: { slice: Record<string, string | number>; replications: number; longRun: boolean }) => JSON.stringify([id, c.slice, c.replications, c.longRun]);

// ---------- The setting list ----------

function settingList(current: string): HTMLElement {
  return h(
    "nav",
    { class: "setting-list", "aria-label": "Named settings" },
    h("p", { class: "setting-list-head" }, "Named settings"),
    h(
      "ul",
      {},
      NAMED_SETTINGS.map((s) =>
        h(
          "li",
          {},
          h(
            "a",
            { href: `#/_experiments/${s.id}`, "aria-current": s.id === current ? "page" : null },
            h("span", { class: "setting-id" }, s.id),
            h("span", { class: "setting-title" }, s.title),
          ),
        ),
      ),
    ),
  );
}

// ---------- Figures in the table ----------

function figureCell(figure: Figure): HTMLTableCellElement {
  if (figure.kind === "value") {
    return h(
      "td",
      { class: "num" },
      h("span", { class: "figure" }, h("span", {}, figure.text), evidenceTag(figure.evidence)),
      figure.interval || figure.note ? h("span", { class: "interval" }, [figure.interval, figure.note].filter(Boolean).join(", ")) : null,
    );
  }
  if (figure.kind === "growing") {
    return h(
      "td",
      { class: "num" },
      h("span", { class: "figure" }, h("span", { class: "state state-growing" }, figure.text), evidenceTag(figure.evidence)),
      h("span", { class: "interval" }, figure.interval ?? figure.note),
    );
  }
  if (figure.kind === "notSettled") {
    return h("td", { class: "num" }, h("span", { class: "figure" }, h("span", { class: "state state-unsettled" }, figure.text)), h("span", { class: "interval" }, "depends on run length"));
  }
  return h("td", { class: "num" }, h("span", { class: "state" }, figure.text));
}

function resultsTable(setting: NamedSetting, layout: Layout, done: Done): HTMLElement {
  const byId = new Map(done.results.map((r) => [r.cellId, r]));
  const head = (label: string, unit?: string) => h("th", { scope: "col", class: unit ? "num" : null }, label, unit ? h("span", { class: "unit" }, unit) : null);
  const COLUMNS = 5;
  const rowsFor = (cell: ExperimentCell): HTMLElement[] => {
    const result = byId.get(cell.id)!;
    const style = leverStyle(cell);
    const load = loadFigure(result);
    const flagged = load?.atOrAbove || result.flags.utilizationAtOrAbove100;
    const main = h(
      "tr",
      { class: result.reasons.length ? "has-note" : null },
      h("th", { scope: "row" }, h("span", { class: `chip chip-${style.method}` }, h("i", { class: `marker marker-${style.method}` }), style.short)),
      h(
        "td",
        { class: "num" },
        load ? load.text : "none",
        flagged ? h("span", { class: "interval" }, h("span", { class: "andon andon-amber flag" }, "at or above capacity")) : null,
      ),
      figureCell(outputFigure(cell, result)),
      figureCell(floorFigure(cell, result)),
      figureCell(waitFigure(cell, result)),
    );
    if (!result.reasons.length) return [main];
    return [main, h("tr", { class: "row-note" }, h("td", { colspan: COLUMNS }, h("span", { class: "visually-hidden" }, `Why for ${style.short}: `), result.reasons.join(" ")))];
  };
  // One group of rows per point on the axis, so each point reads as a block.
  const groups: HTMLElement[] = [];
  if (layout.axis) {
    const axis = layout.axis;
    const xs = [...new Set(done.cells.map((c) => axis.toX(c)))].sort((a, b) => a - b);
    for (const x of xs) {
      groups.push(
        h(
          "tbody",
          {},
          h("tr", { class: "group-head" }, h("th", { scope: "rowgroup", colspan: COLUMNS }, axis.word(x))),
          done.cells.filter((c) => axis.toX(c) === x).flatMap(rowsFor),
        ),
      );
    }
  } else groups.push(h("tbody", {}, done.cells.flatMap(rowsFor)));
  // A long table opens on request, so the charts stay in view. Short ones are open from the start.
  return h(
    "details",
    { class: "chart-table results-details", open: done.cells.length <= 24 },
    h("summary", {}, `All ${done.cells.length} results, with intervals and the evidence for each figure`),
    h(
    "div",
    { class: "table-scroll" },
    h(
      "table",
      { class: "results results-wide" },
      h("caption", { class: "visually-hidden" }, `${setting.id} results for ${done.sliceWords}: output, floor WIP and customer wait for each setting, with 95% intervals and the evidence for each figure`),
      h(
        "thead",
        {},
        h(
          "tr",
          {},
          head("Setting"),
          head("Load", "orders over capacity"),
          head("Output", "jobs per round"),
          head("Floor WIP", "jobs, or growth per round"),
          head("Customer wait", "order to shipment, rounds"),
        ),
      ),
      groups,
    ),
    ),
  );
}

// ---------- Charts ----------

function chartsFor(layout: Layout, done: Done, handles: ChartHandle[], key: HTMLElement): HTMLElement {
  const axis = layout.axis;
  if (!axis) return h("div", { class: "chart-grid" }, key);
  const byId = new Map(done.results.map((r) => [r.cellId, r]));
  const xs = [...new Set(done.cells.map((c) => axis.toX(c)))].sort((a, b) => a - b);
  // When the axis is the card count itself, as in E3, every cell is one point on a single cap curve.
  const oneCurve = axis.key === "cards";
  const seriesKey = (c: ExperimentCell) => (oneCurve ? c.method : c.label);
  const levers = oneCurve ? [...new Set(done.cells.map(seriesKey))] : leverOrder(done.cells);
  const cellAt = (key: string, x: number) => done.cells.find((c) => seriesKey(c) === key && axis.toX(c) === x);

  type Pick = (cell: ExperimentCell, result: CellResult) => { y: number | null; lo: number | null; hi: number | null; gap?: string };
  const seriesOf = (pick: Pick): ChartSeries[] =>
    levers.map((label) => {
      const sample = done.cells.find((c) => seriesKey(c) === label)!;
      const style = oneCurve ? { ...leverStyle(sample), name: "CONWIP, at the card cap on the axis", short: "CONWIP" } : leverStyle(sample);
      const points = xs.map((x) => {
        const cell = cellAt(label, x);
        return cell ? pick(cell, byId.get(cell.id)!) : { y: null, lo: null, hi: null, gap: "not run" };
      });
      return { ...style, name: style.name, short: style.short, values: points.map((p) => p.y), lo: points.map((p) => p.lo), hi: points.map((p) => p.hi), gaps: points.map((p) => p.gap ?? null) };
    });

  const output = seriesOf((cell, r) => {
    const f = outputFigure(cell, r);
    const i = r.metrics.throughput;
    return { y: plotted(f), lo: f.kind === "value" && f.evidence === "measured" ? (i?.lo ?? null) : null, hi: f.kind === "value" && f.evidence === "measured" ? (i?.hi ?? null) : null };
  });
  const floor = seriesOf((cell, r) => {
    const f = floorFigure(cell, r);
    const i = r.metrics.floorWip;
    const banded = f.kind === "value" && f.evidence === "measured";
    const gap = f.kind === "growing" ? "grows" : f.kind === "notSettled" ? "not settled" : "none";
    return { y: plotted(f), lo: banded ? (i?.lo ?? null) : null, hi: banded ? (i?.hi ?? null) : null, gap };
  });
  const growth = seriesOf((_cell, r) => ({ y: r.growth.floor.mean, lo: r.growth.floor.lo, hi: r.growth.floor.hi }));

  const growthTop = Math.max(0, ...done.results.map((r) => Math.abs(r.growth.floor.hi ?? 0)));
  const growthDigits = growthTop >= 0.05 ? 3 : 4;
  const digits = Math.max(...done.results.map((r) => r.metrics.throughput?.mean ?? 1).map((m) => (Math.abs(m) < 0.1 ? 4 : 3)));
  const base = { xs, xLabel: axis.label, xTick: axis.tick, xWord: axis.word };
  const specs = [
    sweepChart({
      ...base,
      id: "chart-output",
      title: "Output",
      unit: "jobs per round",
      description: `Output in jobs per round against ${axis.label}, one line per setting, with 95% interval bands`,
      yFormat: (y) => plain(y, digits),
      fromZero: false,
      series: output,
      gapWord: "none",
    }),
    sweepChart({
      ...base,
      id: "chart-floor",
      title: "Floor WIP",
      unit: "jobs, settled levels only",
      description: `Floor WIP in jobs against ${axis.label}, drawn only where the level settled. Gaps mark levels that grow or have not yet settled`,
      yFormat: (y) => plain(y, 1),
      fromZero: true,
      series: floor,
      gapWord: "grows or not yet settled",
      footnote: "A gap is a floor that keeps growing or has not yet settled, so it has no level to draw. Its growth is in the next chart.",
    }),
    sweepChart({
      ...base,
      id: "chart-growth",
      title: "Floor growth",
      unit: "jobs per round, its own axis",
      description: `Floor growth in jobs per round against ${axis.label}, on its own axis so a growing floor does not flatten the levels`,
      yFormat: (y) => plain(y, growthDigits),
      fromZero: true,
      series: growth,
      gapWord: "none",
      footnote: "The least squares slope of the floor over the measured rounds of each replication, with its 95% interval. A rate is always reported, settled or not.",
    }),
  ];
  handles.push(...specs);
  return h("div", { class: "chart-grid" }, specs.map((s) => s.root), key);
}

/** How to read the three level states, with this run's own counts. */
function statesKey(done: Done): HTMLElement {
  const count = (state: string) => done.results.filter((r) => r.levels.floor === state).length;
  const item = (n: number, word: HTMLElement, text: string) => h("div", { class: "state-key-row" }, h("span", { class: "count" }, n), h("div", { class: "stack-tight" }, word, h("p", { class: "small muted" }, text)));
  return h(
    "div",
    { class: "plate stack state-key" },
    h("header", {}, h("h3", {}, "Reading a floor level"), h("span", { class: "muted small" }, `${done.cells.length} cells in this run`)),
    item(count("settled"), h("strong", {}, "Settled"), "Its growth is bounded near zero and drift over the run cannot move it by 5%. Shown as a figure with its 95% interval."),
    item(count("growing"), h("strong", { class: "state-growing" }, "Grows"), "It keeps rising, so any level would only measure how long the run was. Shown as a growth rate in jobs per round."),
    item(count("notSettled"), h("strong", { class: "state-unsettled" }, "Not yet settled"), "Neither proved. Shown with no figure, and the row's note says why. More replications or the longer run near capacity can settle it."),
  );
}

// ---------- The screen ----------

export function experimentsScreen(id: string | undefined): Screen {
  const setting = namedSetting(id ?? NAMED_SETTINGS[0]!.id);
  if (!setting) return unknownSetting(id ?? "");
  const layout = layoutOf(setting);
  let choice = defaultChoice(setting, layout);
  let view: View = finished.has(keyOf(setting.id, choice)) ? { kind: "done", done: finished.get(keyOf(setting.id, choice))! } : { kind: "idle" };
  let controller: AbortController | null = null;
  let charts: ChartHandle[] = [];
  let ticker: number | undefined;

  const region = h("div", { class: "stack", "aria-live": "polite", "aria-busy": "false" });
  const summary = h("p", { class: "run-summary small" });
  const runButton = h("button", { class: "btn btn-primary btn-lg", type: "submit" }, "Run");
  const form = h("form", { class: "plate stack run-form", "aria-labelledby": "run-h" });
  const inputs: HTMLInputElement[] = [];

  const radioGroup = (name: string, legend: string, options: { value: string | number; label: string }[], current: string | number, onPick: (v: string | number) => void) => {
    return h(
      "fieldset",
      { class: "field" },
      h("legend", { class: "field-label" }, legend),
      h(
        "div",
        { class: "seg", role: "radiogroup" },
        options.map((o) => {
          const input = h("input", { type: "radio", name, value: String(o.value), checked: o.value === current });
          input.addEventListener("change", () => input.checked && onPick(o.value));
          inputs.push(input);
          return h("label", {}, input, o.label);
        }),
      ),
    );
  };

  const cellsNow = () => sliceCells(setting, choice.slice);

  const updateSummary = () => {
    const cells = cellsNow();
    // With no sweep axis every cell is its own setting, as RT5's three rates share one label.
    const levers = layout.axis ? leverOrder(cells).length : cells.length;
    // Points come from the axis itself, so a setting with no sweep axis never reads as 1.67 points.
    const axis = layout.axis;
    const points = axis ? new Set(cells.map((c) => axis.toX(c))).size : 1;
    const where = axis ? `at ${points} ${points === 1 ? "point" : "points"}` : "at one point";
    summary.replaceChildren(
      h("strong", {}, `${cells.length} cells`),
      `, ${levers} ${levers === 1 ? "setting" : "settings"} ${where}, ${choice.replications} replications each of ${thousands(cells[0]!.horizon)} rounds, seed ${RECORD_SEED}.`,
      choice.replications < setting.replications ? ` The record ran ${setting.replications}, so intervals here are wider.` : " The record's own count.",
    );
  };

  const onChoice = () => {
    choices.set(setting.id, choice);
    updateSummary();
    const saved = finished.get(keyOf(setting.id, choice));
    setView(saved ? { kind: "done", done: saved } : { kind: "idle" });
  };

  const repLabel = (n: number) => (n === setting.replications ? `${n}, as recorded` : n === 10 ? "10, quick" : String(n));
  const longInput = h("input", { type: "checkbox", checked: choice.longRun });
  longInput.addEventListener("change", () => {
    choice = { ...choice, longRun: longInput.checked };
    onChoice();
  });
  inputs.push(longInput);

  form.append(
    h("header", {}, h("h2", { id: "run-h" }, "Run it"), h("span", { class: "muted small" }, "Runs in this browser. Nothing is stored or sent.")),
    h(
      "div",
      { class: "run-controls" },
      layout.slices.map((s) =>
        radioGroup(`slice-${s.key}`, s.label, s.options, choice.slice[s.key]!, (v) => {
          choice = { ...choice, slice: { ...choice.slice, [s.key]: v } };
          onChoice();
        }),
      ),
      radioGroup(
        "replications",
        "Replications",
        layout.replications.map((n) => ({ value: n, label: repLabel(n) })),
        choice.replications,
        (v) => {
          choice = { ...choice, replications: Number(v) };
          onChoice();
        },
      ),
    ),
    h(
      "label",
      { class: "choice" },
      longInput,
      h(
        "span",
        {},
        "Check levels near capacity with a run ten times as long",
        h("span", { class: "hint" }, setting.id === "E2a.course" ? "Off by default here: the course line's longer run is up to 1,000,000 rounds a replication. Off, a level near capacity stays not yet settled." : "Off, a level near capacity is never called settled."),
      ),
    ),
    h("div", { class: "row row-between run-foot" }, summary, runButton),
  );

  form.addEventListener("submit", (event) => {
    event.preventDefault();
    if (view.kind !== "running") void start();
  });

  const setDisabled = (disabled: boolean) => {
    for (const input of inputs) input.disabled = disabled;
    runButton.classList.toggle("is-loading", disabled);
    if (disabled) {
      runButton.setAttribute("aria-disabled", "true");
      runButton.setAttribute("aria-busy", "true");
      runButton.tabIndex = -1;
    } else {
      runButton.removeAttribute("aria-disabled");
      runButton.removeAttribute("aria-busy");
      runButton.removeAttribute("tabindex");
    }
  };

  const clearCharts = () => {
    for (const c of charts) c.destroy();
    charts = [];
  };

  const start = async () => {
    const cells = cellsNow();
    const run = { ...choice };
    controller = new AbortController();
    const started = performance.now();
    moveFocus = true;
    setView({ kind: "running", progress: { doneRuns: 0, totalRuns: cells.length * run.replications, cellsDone: 0 }, started });
    try {
      const outcome = await runExperiment(
        { cells, seed: setting.seed, replications: run.replications, longRun: run.longRun },
        {
          signal: controller.signal,
          readyMs: 10_000,
          onProgress: (progress) => {
            if (view.kind === "running") {
              view = { ...view, progress };
              paintProgress();
            }
          },
        },
      );
      const done: Done = { results: outcome.results, cells, ranIn: outcome.ranIn, ms: performance.now() - started, replications: run.replications, longRun: run.longRun, sliceWords: sliceWords(layout, run.slice) };
      finished.set(keyOf(setting.id, run), done);
      if (keyOf(setting.id, run) === keyOf(setting.id, choice)) {
        moveFocus = true;
        setView({ kind: "done", done });
      }
    } catch (error) {
      moveFocus = true;
      if (error instanceof BatchCancelled) setView({ kind: "cancelled" });
      else setView({ kind: "failed", detail: error instanceof Error ? `${error.name}: ${error.message}` : String(error) });
    } finally {
      controller = null;
    }
  };

  const cancel = () => controller?.abort();

  let progressParts: { text: HTMLSpanElement; bar: HTMLProgressElement; elapsed: HTMLSpanElement } | null = null;

  const paintProgress = () => {
    if (view.kind !== "running" || !progressParts) return;
    const total = cellsNow().length;
    const { cellsDone, doneRuns } = view.progress;
    progressParts.text.textContent = `Running ${setting.id}, ${sliceWords(layout, choice.slice)}: ${cellsDone} of ${total} cells done, ${thousands(doneRuns)} replications run`;
    progressParts.bar.max = total;
    progressParts.bar.value = cellsDone;
    progressParts.bar.setAttribute("aria-label", `${cellsDone} of ${total} cells done`);
    progressParts.elapsed.textContent = `${elapsedWords(performance.now() - view.started)} so far`;
  };

  const setView = (next: View) => {
    view = next;
    window.clearInterval(ticker);
    clearCharts();
    progressParts = null;
    setDisabled(view.kind === "running");
    region.setAttribute("aria-busy", view.kind === "running" ? "true" : "false");
    region.replaceChildren(...renderView());
    if (view.kind === "running") ticker = window.setInterval(paintProgress, 500);
    if (moveFocus) placeFocus();
  };

  /** After a change the user caused, focus lands on what replaced the button they pressed. */
  let moveFocus = false;
  const placeFocus = () => {
    moveFocus = false;
    const smooth = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
    if (view.kind === "running") region.querySelector<HTMLElement>("button")?.focus();
    else if (view.kind === "done") {
      const heading = region.querySelector<HTMLElement>("#results-h");
      heading?.scrollIntoView({ behavior: smooth, block: "start" });
      heading?.focus({ preventScroll: true });
    } else if (view.kind === "failed") region.querySelector<HTMLElement>(".failure h3")?.focus();
    else runButton.focus();
  };

  const renderView = (): Node[] => {
    if (view.kind === "idle") {
      return [
        h(
          "div",
          { class: "empty" },
          h("h3", {}, "No results for this choice yet"),
          h("p", {}, "Run it to see output, floor WIP and customer wait for each setting, with 95% intervals. A level appears only once it has settled."),
          h("button", { class: "btn", type: "button", onclick: () => runButton.click() }, "Run this choice"),
        ),
      ];
    }
    if (view.kind === "running") {
      const note = loadingNote(`Starting ${setting.id}`);
      const elapsed = h("span", { class: "muted small" });
      progressParts = { text: note.text, bar: note.bar, elapsed };
      paintProgress();
      return [
        h(
          "div",
          { class: "plate stack" },
          note.root,
          h("div", { class: "row row-between" }, h("span", { class: "row" }, elapsed, h("span", { class: "muted small" }, "Leaving this screen stops the run.")), h("button", { class: "btn", type: "button", onclick: cancel }, "Cancel run")),
          h(
            "div",
            { class: "chart-grid skeleton-grid", "aria-hidden": "true" },
            [0, 1].map(() => h("div", { class: "stack-tight" }, h("span", { class: "skeleton", style: "height: 1rem; width: 40%" }), h("span", { class: "skeleton", style: "height: 2.4rem" }), h("span", { class: "skeleton", style: "height: 9rem" }))),
          ),
        ),
      ];
    }
    if (view.kind === "cancelled") {
      return [
        h(
          "div",
          { class: "empty" },
          h("h3", {}, "Run cancelled"),
          h("p", {}, "Nothing from the cancelled run is shown, since a part run would cover only some cells. Earlier results for other choices are kept."),
          h("button", { class: "btn", type: "button", onclick: () => runButton.click() }, "Run it again"),
        ),
      ];
    }
    if (view.kind === "failed") {
      return [
        failurePlate({
          heading: "The run stopped before it finished",
          body: "No result from it is shown. Results you already ran are kept. Try again, or pick fewer replications.",
          retry: { label: "Try again", run: () => runButton.click() },
          other: { label: "Back to the start", href: "#/" },
          detail: view.detail,
        }),
      ];
    }
    return renderDone(view.done);
  };

  const renderDone = (done: Done): Node[] => {
    const growing = done.results.filter((r) => r.levels.floor === "growing").length;
    const unsettled = done.results.filter((r) => r.levels.floor === "notSettled").length;
    const waitUnsettled = done.results.filter((r) => r.levels.orders === "notSettled").length;
    const where = done.ranIn === "worker" ? "in a background worker" : "on the page, since this browser did not start the worker";
    const record = h(
      "p",
      { class: "small muted run-record" },
      `Ran ${done.cells.length} cells for ${done.sliceWords}, ${done.replications} replications each, seed ${setting.seed}, in ${elapsedWords(done.ms)} ${where}. `,
      `Intervals are 95%, from Student's t over the replications. `,
      done.longRun ? "Levels near capacity were checked with a run ten times as long." : "Levels near capacity were not checked with a longer run, so they stay not yet settled.",
    );
    const states: Node[] = [];
    if (growing || unsettled || waitUnsettled) {
      states.push(
        h(
          "div",
          { class: "notice notice-exploratory" },
          h("span", { class: "andon andon-amber", "aria-hidden": "true" }),
          h(
            "span",
            {},
            [
              growing ? `${growing} of ${done.cells.length} floors keep growing, so they show a growth rate and no level.` : null,
              unsettled ? `${unsettled} floor levels are not yet settled, so they show no figure.` : null,
              waitUnsettled ? `${waitUnsettled} customer waits are not yet settled.` : null,
              "The note under each row says why.",
            ]
              .filter(Boolean)
              .join(" "),
          ),
        ),
      );
    }
    const chartBlock = chartsFor(layout, done, charts, statesKey(done));
    return [
      h(
        "section",
        { class: "section", "aria-labelledby": "results-h" },
        h("header", {}, h("h2", { id: "results-h", tabindex: "-1" }, "Results"), h("span", { class: "row" }, h("span", { class: "muted small" }, "This run, the app's engine"), evidenceTag("measured"))),
        record,
        ...states,
        chartBlock,
        resultsTable(setting, layout, done),
      ),
    ];
  };

  const reading = h(
    "section",
    { class: "plate stack-tight reading", "aria-labelledby": "reading-h" },
    h("header", {}, h("h2", { id: "reading-h" }, "What the record shows"), h("span", { class: "row" }, layout.reading.evidence.map(evidenceTag))),
    h("p", {}, layout.reading.text),
    h(
      "p",
      { class: "small muted" },
      `From the recorded sweep on the Python gate model, seed ${RECORD_SEED}. A run here uses the app's TypeScript engine on the same seed and settings, so a cell near a bound can read differently. Evidence for the setting: ${setting.evidence}.`,
    ),
    layout.axisNote ? h("p", { class: "small muted" }, layout.axisNote) : null,
  );

  updateSummary();
  const root = h(
    "div",
    { class: "exp-layout" },
    settingList(setting.id),
    h(
      "div",
      { class: "exp-main stack-loose" },
      h("header", { class: "stack-tight page-head" }, h("span", { class: "nameplate" }, `Named setting ${setting.id}`), h("h1", { tabindex: "-1" }, setting.title), h("p", { class: "lede" }, setting.question)),
      reading,
      form,
      region,
    ),
  );
  setView(view);

  return {
    title: `${setting.id}: ${setting.title}`,
    nav: "experiments",
    root,
    destroy() {
      controller?.abort();
      window.clearInterval(ticker);
      clearCharts();
    },
  };
}

function unknownSetting(id: string): Screen {
  const root = h(
    "div",
    { class: "stack-loose" },
    h("header", { class: "stack-tight page-head" }, h("h1", { tabindex: "-1" }, "No named setting by that name")),
    h(
      "div",
      { class: "failure", role: "alert" },
      h("h3", {}, h("span", { class: "andon andon-down", "aria-hidden": "true" }), `There is no setting called ${id}`),
      h("p", {}, "The link may be from an older build. Every named setting the app ships is listed on the experiments screen."),
      h("div", { class: "btn-group" }, h("a", { class: "btn btn-primary", href: "#/_experiments" }, "Open the experiments"), h("a", { class: "btn", href: "#/" }, "Go to the start")),
    ),
  );
  return { title: "No such setting", nav: "experiments", root };
}

