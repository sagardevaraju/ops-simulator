/**
 * Sweep charts in uPlot, item 15, built to the rules in docs/design_system.md ("Charts, in uPlot"):
 * colors from the tokens at build time and a rebuild when the theme changes, a marker on every point
 * so color is never the only cue, an interval band for every measured series, a reserved readout strip
 * with a debounced live region, and a "Show as table" twin with the same numbers.
 *
 * A chart only plots what the caller gives it. The experiment screen gives a level chart null where a
 * level is growing or not yet settled, so a gap is drawn there and never a number.
 */
import uPlot from "uplot";
import { h, svg } from "./dom";
import type { Marker } from "./present";

export type ChartSeries = {
  name: string;
  short: string;
  method: "push" | "conwip";
  dash: number[];
  marker: Marker;
  hollow: boolean;
  width: number;
  values: (number | null)[];
  lo: (number | null)[];
  hi: (number | null)[];
  /** Words for a point with no value, such as "grows" or "not settled". Falls back to the chart's gap word. */
  gaps?: (string | null)[];
};

export type ChartSpec = {
  id: string;
  title: string;
  unit: string;
  description: string;
  xs: number[];
  xLabel: string;
  xTick: (x: number) => string;
  xWord: (x: number) => string;
  yFormat: (y: number) => string;
  /** Always include zero in the y range, for growth and for levels. */
  fromZero: boolean;
  series: ChartSeries[];
  /** Words for a point with no value, such as "grows or not yet settled". */
  gapWord: string;
  /** A sentence under the chart, such as what a gap means. */
  footnote?: string;
};

type Tokens = Record<"ink" | "muted" | "border" | "push" | "conwip" | "surface", string>;

function tokens(): Tokens {
  const s = getComputedStyle(document.documentElement);
  const v = (name: string) => s.getPropertyValue(name).trim();
  return { ink: v("--ink"), muted: v("--muted"), border: v("--border"), push: v("--push"), conwip: v("--conwip"), surface: v("--surface") };
}

/** A marker path around (x, y) with half size r. */
function markerPath(ctx: CanvasRenderingContext2D | Path2D, shape: Marker, x: number, y: number, r: number): void {
  if (shape === "triangle") {
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.lineTo(x - r, y + r);
    ctx.closePath();
  } else if (shape === "triangle-down") {
    ctx.moveTo(x - r, y - r);
    ctx.lineTo(x + r, y - r);
    ctx.lineTo(x, y + r);
    ctx.closePath();
  } else if (shape === "circle") {
    ctx.moveTo(x + r, y);
    ctx.arc(x, y, r, 0, Math.PI * 2);
  } else {
    ctx.rect(x - r, y - r, 2 * r, 2 * r);
  }
}

/** The same marker as a small inline SVG for the legend, so the legend and the chart agree. */
export function markerIcon(shape: Marker, hollow: boolean): SVGElement {
  const d =
    shape === "triangle" ? "M6 1 11 11H1Z" : shape === "triangle-down" ? "M1 1H11L6 11Z" : shape === "circle" ? "M11 6A5 5 0 1 1 1 6A5 5 0 1 1 11 6Z" : "M1.5 1.5H10.5V10.5H1.5Z";
  return svg(
    "svg",
    { class: "legend-marker", viewBox: "0 0 12 12", width: 12, height: 12, "aria-hidden": "true" },
    svg("path", { d, fill: hollow ? "var(--surface)" : "currentColor", stroke: "currentColor", "stroke-width": hollow ? 2 : 1, "stroke-linejoin": "round" }),
  );
}

/** The line swatch for the legend, drawn with the series' own dash. */
export function lineSwatch(dash: number[]): HTMLElement {
  if (dash.length === 0) return h("i", { class: "swatch", "aria-hidden": "true" });
  const [on, off] = dash as [number, number];
  return h("i", { class: "swatch swatch-pattern", style: `--on: ${on}px; --off: ${off}px`, "aria-hidden": "true" });
}

function yRange(spec: ChartSpec, visible: boolean[]): [number, number] {
  let lo = Number.POSITIVE_INFINITY;
  let hi = Number.NEGATIVE_INFINITY;
  spec.series.forEach((s, i) => {
    if (!visible[i]) return;
    for (const list of [s.values, s.lo, s.hi]) {
      for (const v of list) {
        if (v === null || !Number.isFinite(v)) continue;
        lo = Math.min(lo, v);
        hi = Math.max(hi, v);
      }
    }
  });
  if (!Number.isFinite(lo)) return [0, 1];
  if (spec.fromZero) {
    lo = Math.min(lo, 0);
    hi = Math.max(hi, 0);
  }
  const pad = (hi - lo || Math.abs(hi) || 1) * 0.08;
  return [spec.fromZero && lo >= 0 ? 0 : lo - pad, hi + pad];
}

export type ChartHandle = { root: HTMLElement; destroy(): void };

/** Builds a chart plate: title, readout, the plot, its legend with show and hide, and its table twin. */
export function sweepChart(spec: ChartSpec): ChartHandle {
  const readout = h("div", { class: "chart-readout", id: `${spec.id}-readout` }, "Hover over the chart to read a value.");
  const live = h("span", { class: "visually-hidden", "aria-live": "polite" });
  const box = h("div", { class: "chart-box", id: spec.id, role: "img", "aria-label": spec.description });
  const visible = spec.series.map(() => true);
  let plot: uPlot | null = null;
  let liveTimer: number | undefined;

  const legend = h(
    "div",
    { class: "legend legend-toggles", role: "group", "aria-label": `Series shown on ${spec.title}` },
    spec.series.map((s, i) => {
      const input = h("input", { type: "checkbox", checked: true, "aria-label": `Show ${s.name}` });
      input.addEventListener("change", () => {
        visible[i] = input.checked;
        rebuild();
      });
      return h("label", { class: "legend-toggle", style: `--series: var(--${s.method})` }, input, lineSwatch(s.dash), markerIcon(s.marker, s.hollow), h("span", {}, s.short));
    }),
  );

  const announce = (text: string) => {
    window.clearTimeout(liveTimer);
    liveTimer = window.setTimeout(() => (live.textContent = text), 600);
  };
  const cell = (s: ChartSeries, j: number) => {
    const v = s.values[j];
    return v === null || v === undefined ? (s.gaps?.[j] ?? spec.gapWord) : spec.yFormat(v);
  };

  const build = () => {
    plot?.destroy();
    plot = null;
    const t = tokens();
    const n = spec.series.length;
    const color = (s: ChartSeries) => (s.method === "push" ? t.push : t.conwip);
    const data: (number | null)[][] = [spec.xs, ...spec.series.map((s) => s.values), ...spec.series.flatMap((s) => [s.hi, s.lo])];
    const axis = (label: string, values: uPlot.Axis.Values): uPlot.Axis => ({
      stroke: t.muted,
      font: "12px Archivo",
      labelFont: "600 12px Archivo",
      labelSize: 22,
      label,
      size: 52,
      gap: 6,
      grid: { stroke: t.border, width: 1 },
      ticks: { stroke: t.border, width: 1, size: 6 },
      values,
    });
    const xPad = spec.xs.length > 1 ? (spec.xs[spec.xs.length - 1]! - spec.xs[0]!) * 0.04 : 1;
    const opts: uPlot.Options = {
      width: Math.max(280, box.clientWidth),
      height: 260,
      legend: { show: false },
      cursor: { y: false, points: { show: false } },
      scales: {
        x: { time: false, range: [spec.xs[0]! - xPad, spec.xs[spec.xs.length - 1]! + xPad] },
        y: { range: () => yRange(spec, visible) },
      },
      axes: [
        { ...axis(spec.xLabel, (_u, splits) => splits.map(spec.xTick)), size: 44 },
        axis("", (_u, splits) => splits.map(spec.yFormat)),
      ],
      bands: spec.series.flatMap((s, i) => (visible[i] ? [{ series: [1 + n + 2 * i, 2 + n + 2 * i] as [number, number], fill: color(s) + "2e" }] : [])),
      series: [
        {},
        ...spec.series.map((s, i) => ({ label: s.name, stroke: color(s), width: s.width, dash: s.dash, show: visible[i], points: { show: false }, spanGaps: false })),
        ...spec.series.flatMap((s, i) => [
          { label: `${s.name} high`, stroke: "transparent", width: 0, show: visible[i], points: { show: false } },
          { label: `${s.name} low`, stroke: "transparent", width: 0, show: visible[i], points: { show: false } },
        ]),
      ],
      hooks: {
        draw: [
          (u) => {
            const ctx = u.ctx;
            const dpr = devicePixelRatio;
            ctx.save();
            // A zero line, so growth reads against no growth.
            if (spec.fromZero) {
              const y0 = u.valToPos(0, "y", true);
              ctx.strokeStyle = t.muted;
              ctx.lineWidth = 1 * dpr;
              ctx.beginPath();
              ctx.moveTo(u.bbox.left, y0);
              ctx.lineTo(u.bbox.left + u.bbox.width, y0);
              ctx.stroke();
            }
            spec.series.forEach((s, i) => {
              if (!visible[i]) return;
              const c = color(s);
              const r = 4.5 * dpr;
              s.values.forEach((y, j) => {
                const x = spec.xs[j];
                if (y === null || x === undefined) return;
                ctx.beginPath();
                markerPath(ctx, s.marker, u.valToPos(x, "x", true), u.valToPos(y, "y", true), r);
                ctx.fillStyle = s.hollow ? t.surface : c;
                ctx.strokeStyle = s.hollow ? c : t.surface;
                ctx.lineWidth = (s.hollow ? 2 : 1.5) * dpr;
                ctx.fill();
                ctx.stroke();
              });
            });
            ctx.restore();
          },
        ],
        setCursor: [
          (u) => {
            const idx = u.cursor.idx;
            const x = idx === null || idx === undefined ? null : spec.xs[idx];
            if (idx === null || idx === undefined || x === null || x === undefined) {
              readout.textContent = "Hover over the chart to read a value.";
              return;
            }
            const parts = spec.series.filter((_s, i) => visible[i]).map((s) => `${s.short}: ${cell(s, idx)}`);
            const rest = `. ${parts.join(". ")}.`;
            readout.replaceChildren(h("strong", {}, spec.xWord(x)), rest);
            announce(spec.xWord(x) + rest);
          },
        ],
      },
    };
    plot = new uPlot(opts, data as uPlot.AlignedData, box);
  };

  const rebuild = () => {
    if (box.isConnected) build();
  };

  const table = h(
    "details",
    { class: "chart-table" },
    h("summary", {}, "Show as table"),
    h(
      "div",
      { class: "table-scroll" },
      h(
        "table",
        { class: "results" },
        h("caption", { class: "visually-hidden" }, `${spec.title}, ${spec.unit}, by ${spec.xLabel}: ${spec.series.map((s) => s.name).join(", ")}`),
        h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Point"), spec.series.map((s) => h("th", { scope: "col", class: "num" }, s.short)))),
        h(
          "tbody",
          {},
          spec.xs.map((x, j) => h("tr", {}, h("td", {}, spec.xWord(x)), spec.series.map((s) => h("td", { class: "num" }, cell(s, j))))),
        ),
      ),
    ),
  );

  const root = h(
    "div",
    { class: "chart plate" },
    h("div", { class: "chart-title" }, h("span", {}, spec.title), h("span", { class: "unit" }, spec.unit)),
    readout,
    live,
    box,
    legend,
    spec.footnote ? h("p", { class: "small muted" }, spec.footnote) : null,
    table,
  );

  // Draw once the box has a width, redraw on resize and on a theme change.
  let lastWidth = 0;
  const observer = new ResizeObserver(() => {
    const width = box.clientWidth;
    if (width === 0) return;
    if (!plot) build();
    else if (Math.abs(width - lastWidth) > 1) plot.setSize({ width: Math.max(280, width), height: 260 });
    lastWidth = width;
  });
  observer.observe(box);
  const onTheme = () => rebuild();
  window.addEventListener("themechange", onTheme);
  document.fonts?.ready.then(() => rebuild());

  return {
    root,
    destroy() {
      observer.disconnect();
      window.removeEventListener("themechange", onTheme);
      window.clearTimeout(liveTimer);
      plot?.destroy();
      plot = null;
    },
  };
}

// ---------- Live charts, for the simulation mode ----------

/** One line on a live chart. hue names a method token, such as "push" for --push. */
export type LiveSeries = { name: string; short: string; hue: string; dash: number[]; marker: Marker; hollow: boolean };

export type LiveSpec = {
  id: string;
  title: string;
  unit: string;
  description: string;
  yFormat: (y: number) => string;
  /** The y axis labels, when they differ from yFormat: a count labels whole numbers only, so a small range never shows 0, 1, 1. */
  yTick?: (y: number) => string;
  /** A value in the readout, with its unit. The readout can cover the chart's heading, so it has to read alone. */
  readFormat?: (y: number) => string;
  /** Words in the readout that say which reading the line is, such as "on the floor", when the heading names more than one. */
  readNote?: string;
  series: LiveSeries[];
  height?: number;
  /** Two y labels only, the baseline and a round number near the top, for a small sparkline. */
  yEnds?: boolean;
};

/**
 * A round number a little under the top of the scale: one leading digit, or a half step when that
 * digit is 1, so the label sits well clear of the baseline's.
 */
function roundBelow(top: number): number {
  const under = top * 0.92;
  if (!(under > 0)) return 0;
  const mag = 10 ** Math.floor(Math.log10(under));
  const step = under / mag < 2 ? mag / 2 : mag;
  return Number((step * Math.floor(under / step)).toPrecision(6));
}

export type LiveHandle = {
  root: HTMLElement;
  /** Replaces the data: rounds along x, one list of values per series. A null is drawn as a gap. */
  set(xs: number[], values: (number | null)[][]): void;
  destroy(): void;
};

/**
 * A small running chart that redraws as rounds come in. It follows the sweep chart's rules where they
 * fit a live line: colors from the tokens, a dash and a marker per series so color is never the only
 * cue, a reserved readout strip with a debounced live region, and a "Show as table" twin, here with
 * the last 20 rounds. Markers sit every few points rather than on each round, so a long run stays
 * readable. Series never animate, and a new round draws at once.
 */
export function liveChart(spec: LiveSpec): LiveHandle {
  const height = spec.height ?? 120;
  // The strip keeps its space, so nothing jumps, but stays blank until the pointer is on the chart.
  const readout = h("div", { class: "chart-readout" });
  const live = h("span", { class: "visually-hidden", "aria-live": "polite" });
  // The box holds the plot's height before the plot is drawn. The plot is drawn inside the box's own
  // ResizeObserver callback, and a box that grew from 0 to the plot's height there made WebKit report
  // "ResizeObserver loop completed with undelivered notifications". The drawn plot is exactly this tall,
  // so the final layout is the same.
  const box = h("div", { class: "chart-box", id: spec.id, role: "img", "aria-label": spec.description, style: `min-height: ${height}px` });
  const tbody = h("tbody");
  const table = h(
    "details",
    { class: "chart-table" },
    h("summary", {}, "Show as table"),
    h(
      "div",
      { class: "table-scroll" },
      h(
        "table",
        { class: "results" },
        h("caption", { class: "visually-hidden" }, `${spec.title}, by round, newest first, for the last 20 rounds`),
        h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Round"), spec.series.map((s) => h("th", { scope: "col", class: "num" }, s.short)))),
        tbody,
      ),
    ),
  );
  let xs: number[] = [];
  let values: (number | null)[][] = spec.series.map(() => []);
  let plot: uPlot | null = null;
  let liveTimer: number | undefined;
  const word = (v: number | null | undefined) => (v === null || v === undefined ? "none yet" : spec.yFormat(v));
  const read = (v: number | null | undefined) => (v === null || v === undefined ? "none yet" : (spec.readFormat ?? spec.yFormat)(v));

  const fillTable = () => {
    if (!table.open) return;
    const from = Math.max(0, xs.length - 20);
    const rows: HTMLElement[] = [];
    for (let j = xs.length - 1; j >= from; j--) rows.push(h("tr", {}, h("td", {}, String(xs[j])), spec.series.map((_s, i) => h("td", { class: "num" }, word(values[i]![j])))));
    tbody.replaceChildren(...rows);
  };
  table.addEventListener("toggle", fillTable);

  const color = (s: LiveSeries) => getComputedStyle(document.documentElement).getPropertyValue(`--${s.hue}`).trim() || getComputedStyle(document.documentElement).getPropertyValue("--ink").trim();

  const build = () => {
    plot?.destroy();
    const t = tokens();
    const axis = (values: uPlot.Axis.Values, size: number, splits?: uPlot.Axis.Splits): uPlot.Axis => ({
      stroke: t.muted,
      font: "13px Archivo",
      size,
      gap: 4,
      grid: { stroke: t.border, width: 1 },
      ticks: { stroke: t.border, width: 1, size: 4 },
      values,
      ...(splits ? { splits } : {}),
    });
    const opts: uPlot.Options = {
      width: Math.max(200, box.clientWidth),
      height,
      legend: { show: false },
      cursor: { y: false, points: { show: false } },
      scales: {
        x: { time: false, range: (_u, lo, hi) => [Math.max(0, lo ?? 0), Math.max(10, hi ?? 10)] },
        y: {
          range: (_u, _lo, hi) => {
            const top = Math.max(hi ?? 0, 0);
            // An empty sparkline still reads 0 to 1, with room over the 1 for its label.
            return [0, top > 0 ? top * 1.15 : spec.yEnds ? 1.15 : 1];
          },
        },
      },
      axes: [axis((_u, splits) => splits.map((x) => (Number.isInteger(x) ? String(x) : "")), 26), axis(
          (_u, splits) => splits.map((y) => (spec.yTick ?? spec.yFormat)(y)),
          48,
          spec.yEnds
            ? (_u, _i, min, max) => {
                const top = roundBelow(max);
                // A chart too short for two labels keeps the top one, since the scale always starts at 0.
                if (!(top > min)) return [min];
                return height >= 64 ? [min, top] : [top];
              }
            : undefined,
        ),
      ],
      series: [{}, ...spec.series.map((s) => ({ label: s.name, stroke: color(s), width: 2.5, dash: s.dash, points: { show: false }, spanGaps: false }))],
      hooks: {
        draw: [
          (u) => {
            const ctx = u.ctx;
            const dpr = devicePixelRatio;
            const n = xs.length;
            if (n === 0) return;
            // A marker about every 40 pixels, so the shape is always there to tell lines apart.
            const every = Math.max(1, Math.ceil(n / Math.max(1, u.bbox.width / dpr / 40)));
            ctx.save();
            spec.series.forEach((s, i) => {
              const c = color(s);
              const list = values[i]!;
              for (let j = n - 1; j >= 0; j -= every) {
                const y = list[j];
                if (y === null || y === undefined) continue;
                ctx.beginPath();
                markerPath(ctx, s.marker, u.valToPos(xs[j]!, "x", true), u.valToPos(y, "y", true), 4 * dpr);
                ctx.fillStyle = s.hollow ? t.surface : c;
                ctx.strokeStyle = s.hollow ? c : t.surface;
                ctx.lineWidth = (s.hollow ? 2 : 1.5) * dpr;
                ctx.fill();
                ctx.stroke();
              }
            });
            ctx.restore();
          },
        ],
        setCursor: [
          (u) => {
            const idx = u.cursor.idx;
            if (idx === null || idx === undefined || xs[idx] === undefined) {
              readout.textContent = "";
              return;
            }
            // One line needs no name, so its readout stays on one row: "Round 12. 6.0 rounds on the floor."
            const only = spec.series.length === 1 ? values[0]![idx] : undefined;
            const hasOnly = spec.series.length === 1 && only !== null && only !== undefined;
            const note = spec.readNote ?? "";
            const lead = spec.series.length > 1 && note ? `, ${note}` : "";
            const rest = spec.series.length > 1 ? spec.series.map((s, i) => `${s.short}: ${read(values[i]![idx])}`).join(". ") : hasOnly ? `${read(only)}${note ? ` ${note}` : ""}` : "None yet";
            readout.replaceChildren(h("strong", {}, `Round ${xs[idx]}`), `${lead}. ${rest}.`);
            window.clearTimeout(liveTimer);
            liveTimer = window.setTimeout(() => (live.textContent = `Round ${xs[idx]}${lead}. ${rest}.`), 600);
          },
        ],
      },
    };
    plot = new uPlot(opts, [xs, ...values] as uPlot.AlignedData, box);
  };

  const root = h(
    "div",
    { class: "chart live-chart" },
    h("div", { class: "chart-title" }, h("span", {}, spec.title), h("span", { class: "unit" }, spec.unit)),
    readout,
    live,
    box,
    table,
  );

  let lastWidth = 0;
  const observer = new ResizeObserver(() => {
    const width = box.clientWidth;
    if (width === 0) return;
    if (!plot) build();
    else if (Math.abs(width - lastWidth) > 1) plot.setSize({ width: Math.max(200, width), height });
    lastWidth = width;
  });
  observer.observe(box);
  document.fonts?.ready.then(() => {
    if (box.isConnected && box.clientWidth > 0) build();
  });

  return {
    root,
    set(nextXs, nextValues) {
      xs = nextXs;
      values = nextValues;
      plot?.setData([xs, ...values] as uPlot.AlignedData);
      fillTable();
    },
    destroy() {
      observer.disconnect();
      window.clearTimeout(liveTimer);
      plot?.destroy();
      plot = null;
    },
  };
}
