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

/** The same marker as an SVG path around (x, y) with half size r, the shapes markerPath draws. */
function markerD(shape: Marker, x: number, y: number, r: number): string {
  if (shape === "triangle") return `M${x} ${y - r}L${x + r} ${y + r}L${x - r} ${y + r}Z`;
  if (shape === "triangle-down") return `M${x - r} ${y - r}L${x + r} ${y - r}L${x} ${y + r}Z`;
  if (shape === "circle") return `M${x + r} ${y}A${r} ${r} 0 1 1 ${x - r} ${y}A${r} ${r} 0 1 1 ${x + r} ${y}Z`;
  return `M${x - r} ${y - r}H${x + r}V${y + r}H${x - r}Z`;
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

/**
 * One line on a live chart. hue names a method token, such as "push" for --push. secondDash is the dash
 * of the line's second reading, when it needs one to be told from another line's of the same colour.
 */
export type LiveSeries = { name: string; short: string; hue: string; dash: number[]; marker: Marker; hollow: boolean; secondDash?: number[] };

/** One of the two readings a line can carry: the words after its value in the readout, and its column head in the table. */
export type LiveReading = { note: string; head: string };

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
  /**
   * Two readings of each line, such as the time on the floor and the time from order. The first is
   * drawn as the line itself and the second as a hairline in the same colour with no marks, with the
   * gap between them faintly shaded. set then takes every line's first reading, then every line's second.
   */
  pair?: [LiveReading, LiveReading];
  series: LiveSeries[];
  height?: number;
  /** Two y labels only, the baseline and a round number near the top, for a small sparkline. */
  yEnds?: boolean;
};

/**
 * How a second reading draws: a hairline in the method colour with no marks, over a faint shade of the
 * same colour down to the line's own reading. Weight alone tells it from the 2.5 pixel line under it, so
 * it is solid, unless a second line of the same colour needs its own (see secondDash).
 */
const SECOND = { width: 1.25, shade: 0.16 } as const;

/**
 * How far over a line's own readings a second reading may push the scale. At 3.4 times the highest own
 * reading, with the scale's headroom on top, the own line keeps at least a quarter of the plot, so a
 * second reading that runs away, as the wait outside does when orders pile up, never flattens it. A
 * second reading past that leaves through the top, and a row of marks over the plot says so.
 */
const SECOND_REACH = 3.4;

/** Room on a live chart's right for half the last round's number, which can sit on the plot's edge. */
const PAD_RIGHT = 14;

/** The highest value in some lists, or 0 when they hold none. */
function highest(lists: (number | null)[][]): number {
  let top = 0;
  for (const list of lists) for (const v of list) if (v !== null && v > top) top = v;
  return top;
}

/** A method colour token, a six digit hex, at an alpha. Any other form gives no shade rather than a solid one. */
function tint(color: string, alpha: number): string {
  const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color)?.[1];
  if (!hex) return "transparent";
  const full = hex.length === 3 ? [...hex].map((c) => c + c).join("") : hex;
  return `#${full}${Math.round(alpha * 255).toString(16).padStart(2, "0")}`;
}

/**
 * A short sample of a live line for a caption, drawn the way the chart draws it: the line's own dash and
 * mark, or for a second reading its hairline over the faint shade. It stands beside the words it names,
 * so the captions over the figures are the chart's key.
 */
export function liveKey(s: LiveSeries, second = false): SVGElement {
  const dash = (list: number[] | undefined): Record<string, string> => (list && list.length > 0 ? { "stroke-dasharray": list.join(" ") } : {});
  const parts = second
    ? [
        svg("rect", { x: 0, y: 4, width: 24, height: 7, fill: "currentColor", opacity: SECOND.shade }),
        svg("path", { d: "M0 4H24", fill: "none", stroke: "currentColor", "stroke-width": SECOND.width, ...dash(s.secondDash) }),
      ]
    : [
        svg("path", { d: "M0 6H24", fill: "none", stroke: "currentColor", "stroke-width": 2.5, ...dash(s.dash) }),
        svg("path", { d: markerD(s.marker, 12, 6, 3.6), fill: s.hollow ? "var(--surface)" : "currentColor", stroke: s.hollow ? "currentColor" : "var(--surface)", "stroke-width": s.hollow ? 1.6 : 1, "stroke-linejoin": "round" }),
      ];
  return svg("svg", { class: "live-key", viewBox: "0 0 24 12", width: 24, height: 12, "aria-hidden": "true", style: `color: var(--${s.hue})` }, ...parts);
}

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
  /** Replaces the data: rounds along x, one list of values per series, and with a pair every second reading after. A null is drawn as a gap. */
  set(xs: number[], values: (number | null)[][]): void;
  /** The chart's height in pixels, axes included. */
  readonly height: number;
  /** Gives the chart a new height without building it again, so the rail can share out its spare room. */
  setHeight(height: number): void;
  /** Where the readout may stand, so it never ends partway through a word (see ReadoutSpots). Null lets it size itself. */
  setReadoutSpots(spots: ReadoutSpots | null): void;
  destroy(): void;
};

/**
 * Where a readout over a chart's heading may end, in pixels from the top of the box it is placed in.
 * gaps are the clear spaces between rows of words, top to bottom, the first 0 for the box's top and the
 * last the space just over the chart. Anchored at the top the readout grows down to the first gap it
 * fits in. Anchored at the bottom it stands just over the chart and grows up to a gap, which a phone
 * uses, so the readout shows next to the finger on the chart.
 */
export type ReadoutSpots = { gaps: number[]; anchor: "top" | "bottom" };

/**
 * A small running chart that redraws as rounds come in. It follows the sweep chart's rules where they
 * fit a live line: colors from the tokens, a dash and a marker per series so color is never the only
 * cue, a reserved readout strip with a debounced live region, and a "Show as table" twin, here with
 * the last 20 rounds. Markers sit every few points rather than on each round, so a long run stays
 * readable. Series never animate, and a new round draws at once.
 */
export function liveChart(spec: LiveSpec): LiveHandle {
  let height = spec.height ?? 120;
  const n = spec.series.length;
  const pair = spec.pair ?? null;
  // The strip keeps its space, so nothing jumps, but stays blank until the pointer is on the chart.
  const readout = h("div", { class: "chart-readout" });
  const live = h("span", { class: "visually-hidden", "aria-live": "polite" });
  // The box holds the plot's height before the plot is drawn. The plot is drawn inside the box's own
  // ResizeObserver callback, and a box that grew from 0 to the plot's height there made WebKit report
  // "ResizeObserver loop completed with undelivered notifications". The drawn plot is exactly this tall,
  // so the final layout is the same.
  // The x axis says what it counts in the empty corner under the y axis, level with its numbers, so no tile grows. The
  // chart's own label already says it runs by round, so the word is hidden from screen readers.
  const box = h(
    "div",
    { class: "chart-box", id: spec.id, role: "img", "aria-label": spec.description, style: `min-height: ${height}px` },
    h("span", { class: "chart-x-label", "aria-hidden": "true" }, "Round"),
  );
  const tbody = h("tbody");
  // With two readings and two lines, each line's name spans its two columns and a second row names the readings.
  const groups = pair && n > 1;
  const head = groups
    ? [
        h("tr", {}, h("th", { scope: "col", rowspan: 2 }, "Round"), spec.series.map((s) => h("th", { scope: "colgroup", colspan: 2, class: "num" }, s.short))),
        h("tr", {}, spec.series.flatMap(() => pair.map((r) => h("th", { scope: "col", class: "num" }, r.head)))),
      ]
    : [h("tr", {}, h("th", { scope: "col" }, "Round"), pair ? pair.map((r) => h("th", { scope: "col", class: "num" }, r.head)) : spec.series.map((s) => h("th", { scope: "col", class: "num" }, s.short)))];
  const table = h(
    "details",
    { class: "chart-table" },
    h("summary", {}, "Show as table"),
    h(
      "div",
      { class: "table-scroll" },
      h(
        "table",
        { class: groups ? "results is-grouped" : "results" },
        h("caption", { class: "visually-hidden" }, `${spec.title}, by round, newest first, for the last 20 rounds`),
        groups ? [h("colgroup", { span: 1 }), ...spec.series.map(() => h("colgroup", { span: 2 }))] : null,
        h("thead", {}, head),
        tbody,
      ),
    ),
  );
  let xs: number[] = [];
  // A pair keeps two lists a line, its own reading's and its second's.
  let values: (number | null)[][] = Array.from({ length: pair ? 2 * n : n }, () => []);
  let plot: uPlot | null = null;
  let liveTimer: number | undefined;
  let spots: ReadoutSpots | null = null;
  let builtRatio = 0;
  const word = (v: number | null | undefined) => (v === null || v === undefined ? "none yet" : spec.yFormat(v));
  const read = (v: number | null | undefined) => (v === null || v === undefined ? "none yet" : (spec.readFormat ?? spec.yFormat)(v));
  /** The columns a line fills in the table: its own reading, and its second when there is one. */
  const columns = (i: number) => (pair ? [i, n + i] : [i]);
  /** Data in drawing order. uPlot draws series in order, so second readings go first and each line's own draws over the hairline where the two meet. */
  const aligned = () => (pair ? [xs, ...values.slice(n, 2 * n), ...values.slice(0, n)] : [xs, ...values]) as uPlot.AlignedData;

  /** One line's values at a round in words, such as "15.5 rounds on the floor, 17.0 from order". */
  const lineWords = (i: number, idx: number): string => {
    const first = values[i]?.[idx];
    if (first === null || first === undefined) return "none yet";
    if (!pair) return read(first);
    return `${read(first)} ${pair[0].note}, ${word(values[n + i]?.[idx])} ${pair[1].note}`;
  };

  /** Stands the readout between two gaps that hold its words, so its edge never cuts through a word under it. */
  const placeReadout = () => {
    const style = readout.style;
    if (!spots || spots.gaps.length < 2 || readout.textContent === "") {
      style.removeProperty("top");
      style.removeProperty("height");
      return;
    }
    style.height = "auto";
    const need = readout.offsetHeight;
    const gaps = spots.gaps;
    const last = gaps[gaps.length - 1]!;
    if (spots.anchor === "top") {
      const end = gaps.find((g) => g >= need) ?? Math.max(need, last);
      style.top = "0px";
      style.height = `${end}px`;
    } else {
      const fits = gaps.filter((g) => last - g >= need);
      const start = fits.length > 0 ? fits[fits.length - 1]! : Math.min(0, last - need);
      style.top = `${start}px`;
      style.height = `${last - start}px`;
    }
  };

  const fillTable = () => {
    if (!table.open) return;
    const from = Math.max(0, xs.length - 20);
    const rows: HTMLElement[] = [];
    for (let j = xs.length - 1; j >= from; j--) rows.push(h("tr", {}, h("td", {}, String(xs[j])), spec.series.flatMap((_s, i) => columns(i).map((k) => h("td", { class: "num" }, word(values[k]?.[j]))))));
    tbody.replaceChildren(...rows);
  };
  table.addEventListener("toggle", fillTable);

  const color = (s: LiveSeries) => getComputedStyle(document.documentElement).getPropertyValue(`--${s.hue}`).trim() || getComputedStyle(document.documentElement).getPropertyValue("--ink").trim();

  /** The screen's pixel ratio now. A zoom or a move to another screen changes it, so it is read where it is used. */
  const ratio = () => devicePixelRatio || 1;

  /** Second readings past the scale's top, as runs of x positions in canvas pixels, one list a line. */
  const overTop = (u: uPlot): number[][][] => {
    const top = u.scales.y?.max;
    if (!pair || top === undefined) return [];
    return spec.series.map((_s, i) => {
      const list = values[n + i] ?? [];
      const runs: number[][] = [];
      let run: number[] | null = null;
      for (let j = 0; j < xs.length; j++) {
        const v = list[j];
        if (v !== null && v !== undefined && v > top) {
          const x = u.valToPos(xs[j]!, "x", true);
          if (run) run[1] = x;
          else runs.push((run = [x, x]));
        } else run = null;
      }
      return runs;
    });
  };

  const build = () => {
    plot?.destroy();
    const t = tokens();
    // uPlot sizes a line's width by the pixel ratio but hands its dash to the canvas as it is, in device
    // pixels. Scaling the dash here keeps a dash the same length on a phone or a retina screen as on a
    // plain one, so the patterns that tell lines apart hold everywhere. A new ratio builds the chart again.
    const dpr = ratio();
    builtRatio = dpr;
    // Axis text at the design system's 12 pixels. The x axis row is just tall enough for its numbers, so the plot keeps the height.
    const axis = (values: uPlot.Axis.Values, size: number, splits?: uPlot.Axis.Splits): uPlot.Axis => ({
      stroke: t.muted,
      font: "12px Archivo",
      size,
      gap: 4,
      grid: { stroke: t.border, width: 1 },
      ticks: { stroke: t.border, width: 1, size: 4 },
      values,
      ...(splits ? { splits } : {}),
    });
    const own = spec.series.map((s) => ({ label: s.name, stroke: color(s), width: 2.5, dash: s.dash.map((d) => d * dpr), points: { show: false }, spanGaps: false }));
    const second = pair
      ? spec.series.map((s) => ({ label: `${s.name}, ${pair[1].note}`, stroke: color(s), width: SECOND.width, dash: (s.secondDash ?? []).map((d) => d * dpr), points: { show: false }, spanGaps: false }))
      : [];
    const opts: uPlot.Options = {
      width: Math.max(200, box.clientWidth),
      height,
      // uPlot's own padding leaves 17 pixels over the plot and 25 on its right, a third of a chart this small.
      // Six over it is room for the top label's half height, and fourteen on the right for half the last number.
      padding: [6, PAD_RIGHT, 0, 0],
      legend: { show: false },
      cursor: {
        y: false,
        points: { show: false },
        // Chromium sends a mouseleave as a finger lifts from the chart, which would clear the readout the moment it shows.
        // So a leave just after a touch is let go, and a tap anywhere else clears the readout instead.
        bind: { mouseleave: (_u, _target, handler) => (e) => (performance.now() < touchUntil ? null : handler(e)) },
      },
      scales: {
        x: { time: false, range: (_u, lo, hi) => [Math.max(0, lo ?? 0), Math.max(10, hi ?? 10)] },
        y: {
          range: (_u, _lo, hi) => {
            let top = Math.max(hi ?? 0, 0);
            // A pair's scale follows its own readings, and a second reading may raise it to SECOND_REACH times them at most.
            if (pair) {
              const own = highest(values.slice(0, n));
              if (own > 0) top = Math.min(Math.max(own, highest(values.slice(n))), own * SECOND_REACH);
            }
            // An empty sparkline still reads 0 to 1, with room over the 1 for its label.
            return [0, top > 0 ? top * 1.15 : spec.yEnds ? 1.15 : 1];
          },
        },
      },
      axes: [
        axis(
          (u, splits) =>
            splits.map((x) => {
              if (!Number.isInteger(x)) return "";
              // A label near the left edge would read on from the word "Round" in the corner, as "Round 9800", so it keeps
              // 20 pixels clear of the word or is left off. One at the right edge would be cut by the canvas, so it is left off too.
              const { min, max } = u.scales.x ?? {};
              const width = u.bbox.width / ratio();
              if (min !== undefined && max !== undefined && max > min && width > 0) {
                const at = ((x - min) / (max - min)) * width;
                const half = String(x).length * 3.4;
                if (at - half < 14 || at + half > width + PAD_RIGHT) return "";
              }
              return String(x);
            }),
          22,
        ),
        axis(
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
      series: [{}, ...second, ...own],
      // The faint shade between a line's two readings: with no orders waiting the readings meet and it has no width.
      bands: pair ? spec.series.map((s, i) => ({ series: [1 + i, 1 + n + i] as [number, number], fill: tint(color(s), SECOND.shade) })) : [],
      hooks: {
        draw: [
          (u) => {
            // Not every browser says when the ratio changes, so each draw checks, and a new ratio builds the chart again.
            if (ratio() !== builtRatio) queueMicrotask(onRatio);
            const ctx = u.ctx;
            const count = xs.length;
            if (count === 0) return;
            const dpr = ratio();
            // A marker about every 40 pixels, so the shape is always there to tell lines apart. Only a line's own reading wears one.
            const every = Math.max(1, Math.ceil(count / Math.max(1, u.bbox.width / dpr / 40)));
            ctx.save();
            // A second reading past the scale's top leaves the plot there, and a row of small marks pointing up over the
            // plot, in its line's colour, says it runs on above. A second line's marks sit between the first's.
            overTop(u).forEach((runs, i) => {
              const c = color(spec.series[i]!);
              const y = u.bbox.top - 1.5 * dpr;
              const step = 10 * dpr;
              ctx.strokeStyle = c;
              ctx.lineWidth = 1.5 * dpr;
              ctx.lineJoin = "round";
              ctx.lineCap = "round";
              for (const [from, to] of runs) {
                for (let x = from! + (i * step) / 2; x <= to! + 0.5; x += step) {
                  ctx.beginPath();
                  ctx.moveTo(x - 3 * dpr, y);
                  ctx.lineTo(x, y - 3 * dpr);
                  ctx.lineTo(x + 3 * dpr, y);
                  ctx.stroke();
                }
              }
            });
            spec.series.forEach((s, i) => {
              const c = color(s);
              const list = values[i]!;
              for (let j = count - 1; j >= 0; j -= every) {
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
              placeReadout();
              return;
            }
            // One line needs no name, so its readout stays on one row: "Round 12. 15.5 rounds on the floor, 17.0 from order."
            const one = n === 1 ? lineWords(0, idx) : "";
            const rest = n > 1 ? spec.series.map((s, i) => `${s.short}: ${lineWords(i, idx)}`).join(". ") : one === "none yet" ? "None yet" : one;
            readout.replaceChildren(h("strong", {}, `Round ${xs[idx]}`), `. ${rest}.`);
            placeReadout();
            window.clearTimeout(liveTimer);
            liveTimer = window.setTimeout(() => (live.textContent = `Round ${xs[idx]}. ${rest}.`), 600);
          },
        ],
      },
    };
    plot = new uPlot(opts, aligned(), box);
    // The drawn chart hangs on its box, so a browser test can check what is drawn against the figures.
    (box as HTMLElement & { uplot?: uPlot }).uplot = plot;
  };

  // A touch keeps the readout up after the finger lifts, until the next tap lands somewhere else.
  let touchUntil = 0;
  box.addEventListener("pointerup", (e) => {
    if (e.pointerType === "touch") touchUntil = performance.now() + 800;
  });
  const onPress = (e: PointerEvent) => {
    if (plot && readout.textContent !== "" && !box.contains(e.target as Node)) plot.setCursor({ left: -10, top: -10 });
  };
  document.addEventListener("pointerdown", onPress);

  // A zoom or a move to another screen changes the pixel ratio, so the chart is built again for it.
  let ratioQuery: MediaQueryList | null = null;
  const onRatio = () => {
    if (ratio() === builtRatio) return;
    watchRatio();
    if (plot && box.isConnected) build();
  };
  const watchRatio = () => {
    ratioQuery?.removeEventListener("change", onRatio);
    ratioQuery = matchMedia(`(resolution: ${ratio()}dppx)`);
    ratioQuery.addEventListener("change", onRatio);
  };
  watchRatio();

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
      plot?.setData(aligned());
      fillTable();
    },
    get height() {
      return height;
    },
    setHeight(next) {
      if (next === height) return;
      height = next;
      box.style.minHeight = `${height}px`;
      if (plot) plot.setSize({ width: Math.max(200, box.clientWidth), height });
    },
    setReadoutSpots(next) {
      spots = next;
      placeReadout();
    },
    destroy() {
      observer.disconnect();
      ratioQuery?.removeEventListener("change", onRatio);
      document.removeEventListener("pointerdown", onPress);
      window.clearTimeout(liveTimer);
      plot?.destroy();
      plot = null;
    },
  };
}
