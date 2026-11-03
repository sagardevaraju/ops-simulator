// Behaviour for the design showcase: theme switch, live slider values, the lever that is in
// play, the reveal's sample numbers from one small consistent model, two uPlot charts drawn with
// the design tokens, and the floor's phone framing. Every number here is a sample.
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

// ---------- The sample model ----------
//
// One plant, one plan, one order stream. Every number on the reveal is derived from these, so
// the rows agree with each other. The engine's definitions apply: customer wait is ship round
// minus order arrival, averaged over jobs that ship. Where a queue grows there is no level, only
// a growth rate. Outputs below are the sample inputs. Everything else is arithmetic on them.

const sample = {
  plan: 0.8, // jobs per round, the planner's figure
  capacity: 0.76, // jobs per round, what the plant can really do
  ordersOfPlan: 1.1, // orders follow the plan
  horizon: 5000,
  warmUp: 1000,
  replications: 200,
  objective: { maxWip: 15, minShare: 0.9 },
  prediction: { output: 0.84, wip: 12 }, // under a cap of 12, floor WIP can never exceed 12
  // 95% interval half widths over 200 replications, shared by the table and the guard rail charts:
  // output, and floor WIP near capacity (a plan 5% low) narrowing far below it (a plan 20% low).
  spread: { output: 0.012, wipNear: 2.4, wipFar: 0.5 },
  choices: [
    { chip: "conwip", label: "You, cap 12", you: true, output: 0.722, wip: 12, wipNote: "arithmetic under a backlog" },
    { chip: "push", label: "Push at plan", output: 0.752, release: 0.8 },
    { chip: "push", label: "Push at 0.9 of plan", output: 0.72, outputNote: "arithmetic below capacity", wip: 11.9, wipMeasured: true },
    { chip: "push", label: "Release on arrival", output: 0.752, release: 0.88 },
    { chip: "conwip", label: "Cap 7", output: 0.676, wip: 7, wipNote: "arithmetic under a backlog" },
  ] as Choice[],
};

interface Choice {
  chip: "conwip" | "push";
  label: string;
  you?: boolean;
  output: number;
  outputNote?: string; // set when the output is arithmetic, so it has no interval
  wip?: number;
  wipMeasured?: boolean; // a measured level near capacity, with the shared interval
  wipNote?: string;
  release?: number; // jobs per round released, for push settings whose floor grows
}

// Floor WIP interval half width for a push setting, by the planner's error in percent of plan.
// Near capacity (a plan 5% low) it is wide, far below (20% low) it is narrow.
function wipSpread(errorPct: number): number {
  const t = Math.min(1, Math.max(0, (errorPct + 20) / 15));
  return sample.spread.wipFar + (sample.spread.wipNear - sample.spread.wipFar) * t;
}

const f2 = (v: number) => v.toFixed(2);
const f3 = (v: number) => v.toFixed(3);
const f1 = (v: number) => v.toFixed(1);
const thousands = (v: number) => v.toLocaleString("en-US");
const growth = (perRound: number) => `+${f2(perRound)} per round`;

// The one base for the planner's error: percent of plan, as the chart's axis says.
// Plus means the plan was high, so the plant can do less than the plan said.
const plannerError = (plan: number, capacity: number) => ((plan - capacity) / plan) * 100;
const planWord = (e: number) => (e > 0 ? `plan ${e}% high` : e < 0 ? `plan ${-e}% low` : "plan exact");

function renderReveal(): void {
  const s = sample;
  const orders = s.plan * s.ordersOfPlan;
  const ceiling = Math.min(orders, s.capacity);
  const errorPct = plannerError(s.plan, s.capacity);
  const high = errorPct > 0;
  const errorWord = planWord(Math.round(errorPct));

  const set = (id: string, html: string) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = html;
  };

  set("fact-plan", `${f2(s.plan)} jobs per round, may be up to 20% off`);
  set("fact-orders", `${f2(orders)} jobs per round, ${s.ordersOfPlan} times plan`);
  set("fact-horizon", `${thousands(s.horizon)} rounds after a ${thousands(s.warmUp)} round warm up`);
  const horizonField = document.querySelector<HTMLInputElement>("#horizon");
  if (horizonField) horizonField.value = thousands(s.horizon);
  const pOut = document.querySelector<HTMLInputElement>("#p-out");
  const pWip = document.querySelector<HTMLInputElement>("#p-wip");
  if (pOut) pOut.value = f2(s.prediction.output);
  if (pWip) pWip.value = f1(s.prediction.wip);
  // The baselines list is the choices that are not yours, so it cannot drift from the table.
  set("baselines-hint", s.choices.filter((c) => !c.you).map((c) => c.label.toLowerCase()).join(", "));

  set("reveal-error", `${Math.round(Math.abs(errorPct))}%<span class="unit"> ${high ? "high" : "low"}</span>`);
  set("reveal-heading", `The plant could do ${f2(s.capacity)}, the plan said ${f2(s.plan)}`);
  set(
    "reveal-note",
    `Jobs per round. ${thousands(s.horizon)} rounds after a ${thousands(s.warmUp)} round warm up. Intervals are 2.5th to 97.5th percentile over ${s.replications} replications. Customer wait runs from order to shipment. Push at plan ships a little under ${f2(s.capacity)}: with balanced stations, the second and third sit at exactly 100% load and still idle by chance, and the shortfall shrinks with run length, about as one over the square root of the rounds.`,
  );
  set("ceiling-unit", `ceiling ${f2(ceiling)}: orders or capacity, whichever is less`);
  set("plan-legend", `this plan, ${Math.round(Math.abs(errorPct))}% ${high ? "high" : "low"}`);

  const rows = s.choices.map((c) => {
    const share = c.output / ceiling;
    const floorGrows = c.release !== undefined;
    const floorGrowth = c.release !== undefined ? Math.min(c.release, orders) - c.output : 0;
    const waitGrowth = (orders - c.output) / c.output; // rounds of wait added per round, from the backlog and the floor
    const waitSource = !floorGrows ? "from the backlog" : c.release !== undefined && c.release >= orders ? "equals its floor time" : "backlog and floor";
    const met = !floorGrows && (c.wip ?? Infinity) <= s.objective.maxWip && share >= s.objective.minShare;

    const d = s.spread.output;
    const outputCell = c.outputNote
      ? `${f3(c.output)}<span class="interval">${c.outputNote}</span>`
      : `${f3(c.output)}<span class="interval">${f3(c.output - d)} to ${f3(c.output + d)}</span>`;
    const shareCell = c.outputNote
      ? `${f2(share)}<span class="interval">arithmetic</span>`
      : `${f2(share)}<span class="interval">${f2((c.output - d) / ceiling)} to ${f2(Math.min(1, (c.output + d) / ceiling))}</span>`;
    const wipCell = floorGrows
      ? `grows<span class="interval">${growth(floorGrowth)}, no fixed level</span>`
      : c.wipMeasured
        ? `${f1(c.wip ?? 0)}<span class="interval">${f1((c.wip ?? 0) - s.spread.wipNear)} to ${f1((c.wip ?? 0) + s.spread.wipNear)}</span>`
        : `${f1(c.wip ?? 0)}<span class="interval">${c.wipNote ?? ""}</span>`;
    const waitCell = `${growth(waitGrowth)}<span class="interval">grows, ${waitSource}</span>`;
    const predicted = c.you ? `<span class="interval">you predicted ${f2(s.prediction.output)} and&nbsp;${f1(s.prediction.wip)}</span>` : "";

    return `<tr${c.you ? ' class="is-you"' : ""}>
      <td><span class="chip chip-${c.chip}"><i class="marker marker-${c.chip}"></i>${c.label}</span>${predicted}</td>
      <td class="num" data-label="Output, jobs per round">${outputCell}</td>
      <td class="num" data-label="Share of ceiling ${f2(ceiling)}">${shareCell}</td>
      <td class="num" data-label="Floor WIP, jobs">${wipCell}</td>
      <td class="num" data-label="Customer wait, order to shipment, rounds">${waitCell}</td>
      <td class="verdict-cell ${met ? "meets" : "misses"}" data-label="Objective">${met ? "met" : "missed"}</td>
    </tr>`;
  });
  set("reveal-rows", rows.join(""));

  // Score: 100 minus the mean absolute percent error across the two predictions, floored at 0.
  const you = s.choices.find((c) => c.you);
  if (you && you.wip !== undefined) {
    const errOut = Math.abs(s.prediction.output - you.output) / you.output;
    const errWip = Math.abs(s.prediction.wip - you.wip) / you.wip;
    const score = Math.max(0, Math.round(100 - ((errOut + errWip) / 2) * 100));
    set("reveal-score", `${score}<small> of 100</small>`);
    // The type specimen's numbers are the same sample, so they never disagree with the reveal.
    set("spec-capacity", f2(s.capacity));
    set("spec-wip", f1(you.wip));
    set("spec-score", String(score));
    const youShare = you.output / ceiling;
    const youMet = you.wip <= s.objective.maxWip && youShare >= s.objective.minShare;
    set(
      "reveal-verdict",
      `${youMet ? "Met" : "Missed"} the objective: floor WIP at most ${s.objective.maxWip} and output at least ${Math.round(s.objective.minShare * 100)}% of the ceiling. The objective covers floor work and output only, by design: orders exceed capacity on this plan, so every wait grows.`,
    );
    set("attempt-1", `1: ${you.label.replace("You, ", "")}, ${errorWord}, ${youMet ? "met" : "missed"}`);
  }
}

renderReveal();

// ---------- Sliders and the lever in play ----------

function paintRange(input: HTMLInputElement): void {
  const min = Number(input.min), max = Number(input.max), value = Number(input.value);
  const pct = ((value - min) / (max - min)) * 100;
  input.style.setProperty("--fill", `${pct}%`);
  const out = document.querySelector<HTMLOutputElement>(`output[for="${input.id}"]`);
  if (!out) return;
  if (input.dataset.plan) {
    const plan = Number(input.dataset.plan);
    out.innerHTML = `${f2(value * plan)}<span class="unit"> per round, ${f2(value)} of plan</span>`;
  } else {
    out.innerHTML = `${value}<span class="unit"> ${value === 1 ? "card" : "cards"}</span>`;
  }
}

for (const input of document.querySelectorAll<HTMLInputElement>('input[type="range"]')) {
  paintRange(input);
  input.addEventListener("input", () => paintRange(input));
}

// Under a cap, floor WIP can never exceed the cap, so the prediction field says so and stops there.
function clampWipToCap(lever: string): void {
  const wipInput = document.querySelector<HTMLInputElement>("#p-wip");
  const capInput = document.querySelector<HTMLInputElement>("#cap");
  const hint = document.getElementById("p-wip-hint");
  if (!wipInput || !capInput || !hint) return;
  if (lever === "cap") {
    const cap = Number(capInput.value);
    wipInput.max = String(cap);
    if (Number(wipInput.value) > cap) wipInput.value = String(cap);
    hint.textContent = `At most ${cap}: a cap of ${cap} never lets more than ${cap} jobs on the floor.`;
  } else {
    wipInput.max = "100";
    hint.textContent = "";
  }
}

// The untaken lever collapses to one line and cannot be moved, so the form shows one decision.
function setLever(value: string): void {
  for (const lever of document.querySelectorAll<HTMLElement>(".lever[data-lever]")) {
    const off = lever.dataset.lever !== value;
    lever.classList.toggle("is-off", off);
    const input = lever.querySelector<HTMLInputElement>('input[type="range"]');
    if (input) input.disabled = off;
  }
  clampWipToCap(value);
}

for (const input of document.querySelectorAll<HTMLInputElement>('input[name="lever"]')) {
  input.addEventListener("change", () => setLever(input.value));
  if (input.checked) setLever(input.value);
}

document.querySelector<HTMLInputElement>("#cap")?.addEventListener("input", () => {
  const lever = document.querySelector<HTMLInputElement>('input[name="lever"]:checked');
  if (lever) clampWipToCap(lever.value);
});

// ---------- Charts ----------

type Tokens = Record<"ink" | "muted" | "border" | "push" | "conwip" | "surface" | "amberFill" | "amber", string>;

function tokens(): Tokens {
  const s = getComputedStyle(root);
  const v = (name: string) => s.getPropertyValue(name).trim();
  return { ink: v("--ink"), muted: v("--muted"), border: v("--border"), push: v("--push"), conwip: v("--conwip"), surface: v("--surface"), amberFill: v("--amber-fill"), amber: v("--amber") };
}

// The guard rail's x values are the planner's error on the same base as the reveal, percent of
// plan, generated from the plans on a 5% grid around this plant's capacity. Plus means the plan
// was high. The y values are sample values from the design's exploratory table. Output is a
// share of what could ship at that plan: orders or capacity, whichever is less.
const error = [-20, -15, -10, -5, 0, 5, 10, 15, 20].map((e) => Math.round(plannerError(sample.capacity / (1 - e / 100), sample.capacity)));
const pushOutput = [0.91, 0.91, 0.91, 0.95, 0.99, 0.99, 0.99, 0.99, 0.99];
const capOutput = [1.0, 0.99, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95, 0.95];
const pushWip = [5.9, 6.8, 8.4, 12.8, null, null, null, null, null];
const cap = 12;
const capWip = [8.7, 11.8, cap, cap, cap, cap, cap, cap, cap];

// Bands follow the table's spread model. A point that is arithmetic has no band: a rate below
// capacity ships its rate (plan 5% low and lower), and a cap pinned at its cap holds the cap.
// Cap bands are clipped at the cap, and output bands at 1.
const band = (xs: (number | null)[], half: (i: number) => number | null, top?: number) => [
  xs.map((v, i) => (v == null || half(i) == null ? null : top == null ? v + half(i)! : Math.min(top, v + half(i)!))),
  xs.map((v, i) => (v == null || half(i) == null ? null : v - half(i)!)),
];
const outputHalf = sample.spread.output;
const [capOutHigh, capOutLow] = band(capOutput, () => outputHalf, 1);
const [pushOutHigh, pushOutLow] = band(pushOutput, (i) => (error[i]! >= 0 ? outputHalf : null), 1);
const [capWipHigh, capWipLow] = band(capWip, (i) => (capWip[i]! < cap ? wipSpread(error[i]!) : null), cap);
const [pushWipHigh, pushWipLow] = band(pushWip, (i) => wipSpread(error[i]!));
const revealed = plannerError(sample.plan, sample.capacity);
const seriesNames = ["release rate, push at plan", "card cap, 12"];
const shortNames = ["Rate at plan", "Cap 12"];

const signed = (e: number) => (e > 0 ? `+${e}%` : e < 0 ? `−${-e}%` : "0%");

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
  objective: { value: number; label: string; side: "below" | "above"; edge: "left" | "right" };
  fmt: (v: number) => string;
  axisFmt: (v: number) => string;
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

  // The readout is a fixed strip above the plot, so it never covers the data it reads. Screen
  // readers get the same words from a hidden live region, debounced so a sweep is one announcement.
  const readout = document.getElementById(`${spec.el.id}-readout`);
  const live = document.getElementById(`${spec.el.id}-live`);
  const idle = readout?.textContent ?? "";
  let liveTimer: number | undefined;
  const announce = (text: string) => {
    if (!live) return;
    window.clearTimeout(liveTimer);
    liveTimer = window.setTimeout(() => {
      live.textContent = text;
    }, 600);
  };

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
    axes: [axis("planner's error, percent of plan", (_u, splits) => splits.map(signed), [10, 20]), axis("", (_u, splits) => splits.map(spec.axisFmt))],
    bands: [
      { series: [3, 4], fill: t.conwip + "33" },
      { series: [5, 6], fill: t.push + "2b" },
    ],
    series: [
      {},
      { label: seriesNames[0], stroke: t.push, width: 2.5, points: { show: false } },
      { label: seriesNames[1], stroke: t.conwip, width: 2.5, dash: [8, 6], points: { show: false } },
      { label: "cap high", stroke: "transparent", width: 0, points: { show: false } },
      { label: "cap low", stroke: "transparent", width: 0, points: { show: false } },
      { label: "push high", stroke: "transparent", width: 0, points: { show: false } },
      { label: "push low", stroke: "transparent", width: 0, points: { show: false } },
    ],
    hooks: {
      // Where the floor keeps growing there is no level to plot. Shade it under the series.
      drawClear: [
        (u) => {
          const ctx = u.ctx;
          const dpr = devicePixelRatio;
          ctx.save();
          const box = shadeBox(u);
          if (box) {
            ctx.fillStyle = t.amberFill;
            ctx.fillRect(box[0], u.bbox.top, box[1] - box[0], u.bbox.height);
          }
          // A faint reference line for the objective. Its label is drawn after the series.
          const oy = u.valToPos(spec.objective.value, "y", true);
          ctx.strokeStyle = t.muted;
          ctx.lineWidth = 1 * dpr;
          ctx.setLineDash([2 * dpr, 4 * dpr]);
          ctx.beginPath();
          ctx.moveTo(u.bbox.left, oy);
          ctx.lineTo(u.bbox.left + u.bbox.width, oy);
          ctx.stroke();
          ctx.setLineDash([]);
          ctx.restore();
        },
      ],
      draw: [
        (u) => {
          const ctx = u.ctx;
          const dpr = devicePixelRatio;
          const top = u.bbox.top, height = u.bbox.height;
          ctx.save();
          // This plan: 4 on, 4 off, matched by .swatch-plan in the legend.
          const rx = u.valToPos(revealed, "x", true);
          ctx.setLineDash([4 * dpr, 4 * dpr]);
          ctx.strokeStyle = t.ink;
          ctx.lineWidth = 1.5 * dpr;
          ctx.beginPath();
          ctx.moveTo(rx, top);
          ctx.lineTo(rx, top + height);
          ctx.stroke();
          ctx.setLineDash([]);
          // The objective's label sits on a surface patch on the failing side of its line, at the
          // edge where no series, grid line or plan line runs through it.
          {
            const o = spec.objective;
            const oy = u.valToPos(o.value, "y", true);
            ctx.font = `500 ${11 * dpr}px Archivo`;
            const w = ctx.measureText(o.label).width;
            const x = o.edge === "right" ? u.bbox.left + u.bbox.width - 6 * dpr - w : u.bbox.left + 6 * dpr;
            const y = o.side === "below" ? oy + 15 * dpr : oy - 6 * dpr;
            ctx.fillStyle = t.surface;
            ctx.fillRect(x - 4 * dpr, y - 11 * dpr, w + 8 * dpr, 15 * dpr);
            ctx.fillStyle = t.muted;
            ctx.textAlign = "left";
            ctx.fillText(o.label, x, y);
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
          // The shade's label sits at the shade's right edge on its own patches, clipped to the
          // shade, so the line for this plan never crosses the words.
          const box = shadeBox(u);
          if (box) {
            ctx.beginPath();
            ctx.rect(box[0], top, box[1] - box[0], height);
            ctx.clip();
            ctx.font = `600 ${12 * dpr}px Archivo`;
            ctx.textAlign = "right";
            const lines = ["push at plan:", "floor grows,", "level depends", "on run length"];
            lines.forEach((line, i) => {
              const y = top + height - (60 - 16 * i) * dpr;
              const w = ctx.measureText(line).width;
              const right = box[1] - 8 * dpr;
              ctx.fillStyle = t.amberFill;
              ctx.fillRect(right - w - 2 * dpr, y - 11 * dpr, w + 4 * dpr, 15 * dpr);
              ctx.fillStyle = t.amber;
              ctx.fillText(line, right, y);
            });
          }
          ctx.restore();
        },
      ],
      // Hover or touch readout: the x value in words and both series, named.
      setCursor: [
        (u) => {
          if (!readout) return;
          const idx = u.cursor.idx;
          const x = idx == null ? null : u.data[0][idx];
          if (idx == null || x == null) {
            readout.textContent = idle;
            announce("");
            return;
          }
          const cell = (v: number | null | undefined) => (v == null ? "grows" : spec.fmt(v));
          const rest = `. ${seriesNames[0]}: ${cell(u.data[1]?.[idx])}. ${seriesNames[1]}: ${cell(u.data[2]?.[idx])}.`;
          readout.replaceChildren(Object.assign(document.createElement("strong"), { textContent: planWord(x) }), document.createTextNode(rest));
          announce(planWord(x) + rest);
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
  const o = sample.objective;
  return [
    {
      el: out,
      rows: [error, pushOutput, capOutput, capOutHigh!, capOutLow!, pushOutHigh!, pushOutLow!],
      range: [0.8, 1.02],
      objective: { value: o.minShare, label: `objective: at least ${o.minShare.toFixed(2)}`, side: "below", edge: "right" },
      fmt: (v) => v.toFixed(2),
      axisFmt: (v) => v.toFixed(2),
    },
    {
      el: wip,
      rows: [error, pushWip, capWip, capWipHigh!, capWipLow!, pushWipHigh!, pushWipLow!],
      range: [0, 18],
      growsFrom: 0,
      objective: { value: o.maxWip, label: `objective: at most ${o.maxWip.toFixed(1)}`, side: "above", edge: "left" },
      fmt: (v) => v.toFixed(1),
      axisFmt: (v) => String(v),
    },
  ];
}

// The same numbers as a table, behind a disclosure, for screen readers and for checking.
function fillTables(): void {
  for (const spec of specs()) {
    const host = document.querySelector<HTMLElement>(`[data-table-for="${spec.el.id}"]`);
    if (!host || host.childElementCount) continue;
    const cell = (v: number | null | undefined) => (v == null ? "grows" : spec.fmt(v));
    const rows = spec.rows[0]!.map((e, i) => `<tr><td>${planWord(e!)}</td><td class="num">${cell(spec.rows[1]![i])}</td><td class="num">${cell(spec.rows[2]![i])}</td></tr>`);
    host.innerHTML = `<div class="table-scroll"><table class="results"><caption class="visually-hidden">The chart's values by planner's error: ${seriesNames[0]}, then ${seriesNames[1]}</caption><thead><tr><th scope="col">Plan</th><th scope="col" class="num">${shortNames[0]}</th><th scope="col" class="num">${shortNames[1]}</th></tr></thead><tbody>${rows.join("")}</tbody></table></div>`;
  }
}

function redrawCharts(): void {
  for (const c of charts) c.destroy();
  charts.length = 0;
  const t = tokens();
  for (const spec of specs()) charts.push(build(spec, t));
}

// ---------- The floor on a phone ----------

// A phone fits the three stations with their lamps (drawing units 130 to 900) to the screen. Raw
// stock and the dock sit a swipe away on each side. Below 1000 px the drawing's text is hidden
// and the HTML strip under it carries the nameplates, the down tag and the counts.
const floor = document.querySelector<SVGSVGElement>("svg.floor");
const floorScroll = document.querySelector<HTMLElement>(".floor-scroll");
const narrow = matchMedia("(max-width: 720px)");
const stationsLeft = 130, stationsWidth = 770, drawingWidth = 960;

function frameFloor(): void {
  if (!floor || !floorScroll) return;
  if (narrow.matches) {
    // The words below the lane live in the HTML strip, so the drawing stops a little under the lane.
    floor.setAttribute("viewBox", "0 92 960 248");
    const width = floorScroll.clientWidth * (drawingWidth / stationsWidth);
    floor.style.width = `${width}px`;
    floorScroll.scrollLeft = (stationsLeft / drawingWidth) * width;
  } else {
    floor.setAttribute("viewBox", "0 84 960 312");
    floor.style.width = "";
    floorScroll.scrollLeft = 0;
  }
}
narrow.addEventListener("change", frameFloor);
if (floorScroll) new ResizeObserver(frameFloor).observe(floorScroll);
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
