// Behaviour for the design showcase: theme switch, live slider values and two uPlot charts
// drawn with the design tokens. Every number here is a sample from the design's table.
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

// ---------- Sliders ----------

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

// ---------- Charts ----------

type Tokens = Record<"ink" | "muted" | "border" | "push" | "conwip" | "surface" | "amberFill" | "amber", string>;

function tokens(): Tokens {
  const s = getComputedStyle(root);
  const v = (name: string) => s.getPropertyValue(name).trim();
  return { ink: v("--ink"), muted: v("--muted"), border: v("--border"), push: v("--push"), conwip: v("--conwip"), surface: v("--surface"), amberFill: v("--amber-fill"), amber: v("--amber") };
}

// Planner's error in percent, then sample values from the design's exploratory table.
const error = [-20, -15, -10, -5, 0, 5, 10, 15, 20];
const pushOutput = [0.99, 0.99, 0.99, 0.99, 0.99, 0.95, 0.91, 0.91, 0.91];
const capOutput = [0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.99, 1.0];
const capLow = capOutput.map((v) => v - 0.02);
const capHigh = capOutput.map((v) => Math.min(1, v + 0.015));
const pushWip = [null, null, null, null, null, 12.8, 8.4, 6.8, 5.9];
const capWip = [12, 12, 12, 12, 12, 12, 12, 11.8, 8.7];
const capWipLow = capWip.map((v) => v - 0.3);
const capWipHigh = capWip.map((v) => v + 0.3);
const revealed = -5;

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
  growsUpTo?: number;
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

  const opts: uPlot.Options = {
    width: Math.max(260, spec.el.clientWidth),
    height: 230,
    legend: { show: false },
    cursor: { y: false, points: { show: false } },
    scales: { x: { time: false, range: [-22, 22] }, y: { range: spec.range } },
    axes: [
      axis("planner's error, percent of plan", (_u, splits) => splits.map((s) => (s > 0 ? `+${s}%` : s < 0 ? `−${-s}%` : "0")), [5, 10, 20]),
      axis("", (_u, splits) => splits.map(spec.fmt)),
    ],
    bands: [{ series: [3, 4], fill: t.conwip + "33" }],
    series: [
      {},
      { label: "push at plan", stroke: t.push, width: 2.5, points: { show: false } },
      { label: "cap 12", stroke: t.conwip, width: 2.5, dash: [8, 6], points: { show: false } },
      { label: "cap high", stroke: "transparent", width: 0, points: { show: false } },
      { label: "cap low", stroke: "transparent", width: 0, points: { show: false } },
    ],
    hooks: {
      draw: [
        (u) => {
          const ctx = u.ctx;
          const dpr = devicePixelRatio;
          const top = u.bbox.top, height = u.bbox.height;
          ctx.save();
          // Where the floor keeps growing there is no level to plot. Shade it and say so.
          const grows = spec.growsUpTo !== undefined;
          const x0 = u.valToPos(-22, "x", true), x1 = u.valToPos((spec.growsUpTo ?? 0) + 2.5, "x", true);
          if (grows) {
            ctx.fillStyle = t.amberFill;
            ctx.fillRect(x0, top, x1 - x0, height);
          }
          // The revealed plant.
          const rx = u.valToPos(revealed, "x", true);
          ctx.setLineDash([4 * dpr, 4 * dpr]);
          ctx.strokeStyle = t.ink;
          ctx.lineWidth = 1.5 * dpr;
          ctx.beginPath();
          ctx.moveTo(rx, top);
          ctx.lineTo(rx, top + height);
          ctx.stroke();
          ctx.setLineDash([]);
          // The label sits on its own patch, so the revealed line never runs through the words.
          if (grows) {
            ctx.font = `600 ${12 * dpr}px Archivo`;
            ctx.textAlign = "left";
            const lines = ["push at plan:", "floor grows, level", "depends on run length"];
            lines.forEach((line, i) => {
              const y = top + height - (44 - 16 * i) * dpr;
              const w = ctx.measureText(line).width;
              ctx.fillStyle = t.amberFill;
              ctx.fillRect(x0 + 6 * dpr, y - 11 * dpr, w + 4 * dpr, 15 * dpr);
              ctx.fillStyle = t.amber;
              ctx.fillText(line, x0 + 8 * dpr, y);
            });
          }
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
          ctx.restore();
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
    { el: wip, rows: [error, pushWip, capWip, capWipHigh, capWipLow], range: [0, 16], growsUpTo: 0, fmt: (v) => String(v) },
  ];
}

function redrawCharts(): void {
  for (const c of charts) c.destroy();
  charts.length = 0;
  const t = tokens();
  for (const spec of specs()) charts.push(build(spec, t));
}

// A ?theme=light or ?theme=dark query picks the theme, which the screenshot script uses.
const urlTheme = new URLSearchParams(location.search).get("theme");
if (urlTheme) {
  const radio = document.querySelector<HTMLInputElement>(`input[name="theme"][value="${urlTheme}"]`);
  if (radio) radio.checked = true;
  applyTheme(urlTheme);
}

document.fonts.ready.then(redrawCharts);

const ro = new ResizeObserver(() => {
  for (const [i, spec] of specs().entries()) charts[i]?.setSize({ width: Math.max(260, spec.el.clientWidth), height: 230 });
});
for (const spec of specs()) ro.observe(spec.el);
