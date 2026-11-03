// Behaviour for the design showcase: theme switch, live slider values, the lever that is in
// play, two uPlot charts drawn with the design tokens, and the floor's phone framing.
// Every number here is a sample from the design's table.
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";

const root = document.documentElement;
const charts: uPlot[] = [];

// ---------- Theme ----------

function applyTheme(value: string): void {
  if (value === "light" || value === "dark") root.dataset.theme = value;
  else delete root.dataset.theme;
  redrawCharts();
}

for (const input of document.querySelectorAll<HTMLInputElement>('input[name="theme"]')) {
  input.addEventListener("change", () => applyTheme(input.value));
}

// ---------- Sliders and the lever in play ----------

function paintRange(input: HTMLInputElement): void {
  const min = Number(input.min), max = Number(input.max), value = Number(input.value);
  const pct = ((value - min) / (max - min)) * 100;
  input.style.setProperty("--fill", `${pct}%`);
  const out = document.querySelector<HTMLOutputElement>(`output[for="${input.id}"]`);
  if (!out) return;
  if (input.dataset.plan) {
    const plan = Number(input.dataset.plan);
    out.innerHTML = `${(value * plan).toFixed(2)}<span class="unit">per round, ${value.toFixed(2)} of plan</span>`;
  } else {
    out.innerHTML = `${value}<span class="unit">${value === 1 ? "card" : "cards"}</span>`;
  }
}

for (const input of document.querySelectorAll<HTMLInputElement>('input[type="range"]')) {
  paintRange(input);
  input.addEventListener("input", () => paintRange(input));
}

// The untaken lever's slider dims and cannot be moved, so the form shows one decision.
function setLever(value: string): void {
  for (const lever of document.querySelectorAll<HTMLElement>(".lever[data-lever]")) {
    const off = lever.dataset.lever !== value;
    lever.classList.toggle("is-off", off);
    const input = lever.querySelector<HTMLInputElement>('input[type="range"]');
    if (input) input.disabled = off;
  }
}

for (const input of document.querySelectorAll<HTMLInputElement>('input[name="lever"]')) {
  input.addEventListener("change", () => setLever(input.value));
  if (input.checked) setLever(input.value);
}

// ---------- Charts ----------

type Tokens = Record<"ink" | "muted" | "border" | "push" | "conwip" | "surface" | "amberFill" | "amber", string>;

function tokens(): Tokens {
  const s = getComputedStyle(root);
  const v = (name: string) => s.getPropertyValue(name).trim();
  return { ink: v("--ink"), muted: v("--muted"), border: v("--border"), push: v("--push"), conwip: v("--conwip"), surface: v("--surface"), amberFill: v("--amber-fill"), amber: v("--amber") };
}

// The planner's error, as a percent of plan. Plus means the plan was high, so the plant can do
// less than the plan said. Sample values from the design's exploratory table.
const error = [-20, -15, -10, -5, 0, 5, 10, 15, 20];
const pushOutput = [0.91, 0.91, 0.91, 0.95, 0.99, 0.99, 0.99, 0.99, 0.99];
const capOutput = [1.0, 0.99, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95];
const capLow = capOutput.map((v) => v - 0.02);
const capHigh = capOutput.map((v) => Math.min(1, v + 0.015));
const pushWip = [5.9, 6.8, 8.4, 12.8, null, null, null, null, null];
const capWip = [8.7, 11.8, 12, 12, 12, 12, 12, 12, 12];
const capWipLow = capWip.map((v) => v - 0.3);
const capWipHigh = capWip.map((v) => v + 0.3);
const revealed = 5;
const seriesNames = ["release rate, push at plan", "card cap, 12"];

const signed = (e: number) => (e > 0 ? `+${e}%` : e < 0 ? `−${-e}%` : "0");
const planWord = (e: number) => (e > 0 ? `plan ${e}% high` : e < 0 ? `plan ${-e}% low` : "plan exact");

type Shape = "triangle" | "square";

function drawMarker(ctx: CanvasRenderingContext2D, x: number, y: number, shape: Shape, color: string, surface: string): void {
  const r = 5 * devicePixelRatio;
  ctx.beginPath();
  if (shape === "triangle") {
    ctx.moveTo(x, y - r);
    ctx.lineTo(x + r, y + r);
    ctx.lineTo(x - r, y + r);
    ctx.closePath();
  } else {
    ctx.rect(x - r, y - r, 2 * r, 2 * r);
  }
  ctx.fillStyle = color;
  ctx.strokeStyle = surface;
  ctx.lineWidth = 1.5 * devicePixelRatio;
  ctx.fill();
  ctx.stroke();
}

interface ChartSpec {
  el: HTMLElement;
  rows: (number | null)[][];
  range: [number, number];
  growsFrom?: number;
  fmt: (v: number) => string;
}

function build(spec: ChartSpec, t: Tokens): uPlot {
  // uPlot scales fonts by the pixel ratio itself, so these are CSS pixels.
  const axis = (label: string, values?: uPlot.Axis.Values, incrs?: number[]): uPlot.Axis => ({
    stroke: t.muted,
    font: "12px Archivo",
    labelFont: "600 12px Archivo",
    labelSize: 22,
    label,
    size: 40,
    gap: 6,
    grid: { stroke: t.border, width: 1 },
    ticks: { stroke: t.border, width: 1, size: 6 },
    ...(values ? { values } : {}),
    ...(incrs ? { incrs, space: 44 } : {}),
  });

  const tip = document.createElement("div");
  tip.className = "chart-tip";
  tip.hidden = true;

  const shadeBox = (u: uPlot): [number, number] | null => {
    if (spec.growsFrom === undefined) return null;
    return [u.valToPos(spec.growsFrom - 2.5, "x", true), u.valToPos(22, "x", true)];
  };

  const opts: uPlot.Options = {
    width: Math.max(260, spec.el.clientWidth),
    height: 230,
    legend: { show: false },
    cursor: { y: false, points: { show: false } },
    scales: { x: { time: false, range: [-22, 22] }, y: { range: spec.range } },
    axes: [
      axis("planner's error, percent of plan. Plus means high", (_u, splits) => splits.map(signed), [5, 10, 20]),
      axis("", (_u, splits) => splits.map(spec.fmt)),
    ],
    bands: [{ series: [3, 4], fill: t.conwip + "33" }],
    series: [
      {},
      { label: seriesNames[0], stroke: t.push, width: 2.5, points: { show: false } },
      { label: seriesNames[1], stroke: t.conwip, width: 2.5, dash: [8, 6], points: { show: false } },
      { label: "cap high", stroke: "transparent", width: 0, points: { show: false } },
      { label: "cap low", stroke: "transparent", width: 0, points: { show: false } },
    ],
    hooks: {
      ready: [(u) => u.over.appendChild(tip)],
      // Where the floor keeps growing there is no level to plot. Shade it under the series.
      drawClear: [
        (u) => {
          const box = shadeBox(u);
          if (!box) return;
          u.ctx.save();
          u.ctx.fillStyle = t.amberFill;
          u.ctx.fillRect(box[0], u.bbox.top, box[1] - box[0], u.bbox.height);
          u.ctx.restore();
        },
      ],
      draw: [
        (u) => {
          const ctx = u.ctx;
          const dpr = devicePixelRatio;
          const top = u.bbox.top, height = u.bbox.height;
          ctx.save();
          // This plan.
          const rx = u.valToPos(revealed, "x", true);
          ctx.setLineDash([4 * dpr, 4 * dpr]);
          ctx.strokeStyle = t.ink;
          ctx.lineWidth = 1.5 * dpr;
          ctx.beginPath();
          ctx.moveTo(rx, top);
          ctx.lineTo(rx, top + height);
          ctx.stroke();
          ctx.setLineDash([]);
          // Markers, so the series read without colour.
          const shapes: Shape[] = ["triangle", "square"];
          for (const [i, shape] of shapes.entries()) {
            const sIdx = i + 1;
            const color = sIdx === 1 ? t.push : t.conwip;
            const data = u.data[sIdx] ?? [];
            const xs = u.data[0];
            for (let j = 0; j < data.length; j++) {
              const y = data[j], x = xs[j];
              if (y == null || x == null) continue;
              drawMarker(ctx, u.valToPos(x, "x", true), u.valToPos(y, "y", true), shape, color, t.surface);
            }
          }
          // The shade's label sits on its own patches, clipped to the shade, so nothing runs through the words.
          const box = shadeBox(u);
          if (box) {
            ctx.beginPath();
            ctx.rect(box[0], top, box[1] - box[0], height);
            ctx.clip();
            ctx.font = `600 ${12 * dpr}px Archivo`;
            ctx.textAlign = "left";
            const lines = ["push at plan:", "floor grows,", "level depends", "on run length"];
            lines.forEach((line, i) => {
              const y = top + height - (60 - 16 * i) * dpr;
              const w = ctx.measureText(line).width;
              ctx.fillStyle = t.amberFill;
              ctx.fillRect(box[0] + 6 * dpr, y - 11 * dpr, w + 4 * dpr, 15 * dpr);
              ctx.fillStyle = t.amber;
              ctx.fillText(line, box[0] + 8 * dpr, y);
            });
          }
          ctx.restore();
        },
      ],
      // Hover or touch readout: the x value and both series, named.
      setCursor: [
        (u) => {
          const idx = u.cursor.idx;
          if (idx == null) {
            tip.hidden = true;
            return;
          }
          const x = u.data[0][idx];
          if (x == null) {
            tip.hidden = true;
            return;
          }
          const cell = (v: number | null | undefined) => (v == null ? "grows" : spec.fmt(v));
          tip.replaceChildren(
            Object.assign(document.createElement("strong"), { textContent: planWord(x) }),
            document.createElement("br"),
            document.createTextNode(`${seriesNames[0]}: ${cell(u.data[1]?.[idx])}`),
            document.createElement("br"),
            document.createTextNode(`${seriesNames[1]}: ${cell(u.data[2]?.[idx])}`),
          );
          tip.hidden = false;
          const left = u.valToPos(x, "x");
          const flip = left > u.over.clientWidth * 0.55;
          tip.style.top = "6px";
          tip.style.left = flip ? "" : `${left + 10}px`;
          tip.style.right = flip ? `${u.over.clientWidth - left + 10}px` : "";
        },
      ],
    },
  };
  return new uPlot(opts, spec.rows as uPlot.AlignedData, spec.el);
}

function specs(): ChartSpec[] {
  const out = document.querySelector<HTMLElement>("#chart-output");
  const wip = document.querySelector<HTMLElement>("#chart-wip");
  if (!out || !wip) return [];
  return [
    { el: out, rows: [error, pushOutput, capOutput, capHigh, capLow], range: [0.8, 1.02], fmt: (v) => v.toFixed(2) },
    { el: wip, rows: [error, pushWip, capWip, capWipHigh, capWipLow], range: [0, 16], growsFrom: 0, fmt: (v) => String(v) },
  ];
}

// The same numbers as a table, behind a disclosure, for screen readers and for checking.
function fillTables(): void {
  for (const spec of specs()) {
    const host = document.querySelector<HTMLElement>(`[data-table-for="${spec.el.id}"]`);
    if (!host || host.childElementCount) continue;
    const rows = spec.rows[0]!.map((e, i) => {
      const cell = (v: number | null | undefined) => (v == null ? "grows" : spec.fmt(v));
      return `<tr><td>${planWord(e!)}</td><td class="num">${cell(spec.rows[1]![i])}</td><td class="num">${cell(spec.rows[2]![i])}</td></tr>`;
    });
    host.innerHTML = `<table class="results"><thead><tr><th>Plan</th><th class="num">${seriesNames[0]}</th><th class="num">${seriesNames[1]}</th></tr></thead><tbody>${rows.join("")}</tbody></table>`;
  }
}

function redrawCharts(): void {
  for (const c of charts) c.destroy();
  charts.length = 0;
  const t = tokens();
  for (const spec of specs()) charts.push(build(spec, t));
}

// ---------- The floor on a phone ----------

// A phone frames the three stations and the dock. Raw stock sits out of frame.
const floor = document.querySelector<SVGSVGElement>("svg.floor");
const narrow = matchMedia("(max-width: 720px)");
function frameFloor(): void {
  floor?.setAttribute("viewBox", narrow.matches ? "140 84 820 312" : "0 84 960 312");
}
narrow.addEventListener("change", frameFloor);
frameFloor();

// ---------- Start ----------

// A ?theme=light or ?theme=dark query picks the theme, which the screenshot script uses.
const urlTheme = new URLSearchParams(location.search).get("theme");
if (urlTheme) {
  const radio = document.querySelector<HTMLInputElement>(`input[name="theme"][value="${urlTheme}"]`);
  if (radio) radio.checked = true;
  applyTheme(urlTheme);
}

fillTables();
document.fonts.ready.then(redrawCharts);

const ro = new ResizeObserver(() => {
  for (const [i, spec] of specs().entries()) charts[i]?.setSize({ width: Math.max(260, spec.el.clientWidth), height: 230 });
});
for (const spec of specs()) ro.observe(spec.el);
