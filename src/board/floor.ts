/**
 * The 2D factory floor for hand play, built from the showcase drawing in spike/style_showcase.html.
 * It only draws the engine's state: it never moves a job on its own. Jobs are kraft crates keyed by
 * job id, so when the state changes a crate slides from its old place to its new one. Queues lie in
 * rows of five, front row first and right aligned toward the machine, each row behind stepped back
 * and up by a full crate. Under reduced motion a crate appears in its new place with a brief ring.
 */
import type { State } from "../core/types";
import { STATION_NAMES } from "./copy";
import type { HoldStatus } from "./session";
import { cardLookOf, PRODUCTION_PINK } from "./three/models";

const NS = "http://www.w3.org/2000/svg";

function el(tag: string, attrs: Record<string, string | number> = {}, ...children: (Element | string)[]): SVGElement {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) node.setAttribute(k, String(v));
  for (const child of children) node.append(child);
  return node as SVGElement;
}

// ---------- Layout, in drawing units ----------

export const VIEW = { x: 0, y: 104, w: 1390, h: 316 };
const RAW = 16;
const Q: Record<number, number> = { 1: 140, 2: 492, 3: 844 };
const M: Record<number, number> = { 1: 340, 2: 692, 3: 1044 };
const OUT = 1196;
const DOCK = 1310;
const TRAY = { x: 16, y: 352, w: 300, h: 36 };
const LANE_Y = 404;
const QUEUE_SHOWN = 15;
const DUR = 360;
const FLIGHT = 850;
const EASE = "cubic-bezier(0.2, 0.7, 0.2, 1)";

type Point = { x: number; y: number };

const BED: Record<number, Point> = { 1: { x: 37, y: 218 }, 2: { x: 60, y: 230 }, 3: { x: 37, y: 218 } };

/** Where the i-th job of a zone sits, or null when the queue shows only its badge past that point. */
function place(zone: string, i: number): Point | null {
  const [kind, kText] = zone.split(".");
  const k = Number(kText);
  if (kind === "inbound") {
    if (i >= QUEUE_SHOWN) return null;
    const row = Math.floor(i / 5);
    const slot = 4 - (i % 5);
    return { x: Q[k]! + 2 + 12 * row + 30 * slot, y: 238 - 24 * row };
  }
  if (kind === "machine") {
    const bed = BED[k]!;
    return { x: M[k]! + bed.x - 6 * i, y: bed.y - 8 * i };
  }
  if (kind === "outbound" && k === 3) {
    if (i >= 9) return null;
    const row = Math.floor(i / 3);
    return { x: OUT + 10 * row + 27 * (2 - (i % 3)), y: 238 - 24 * row };
  }
  if (kind === "outbound") {
    // 2 card kanban's finished piles, below the floor line under the next station's pile, two wide.
    if (i >= 6) return null;
    return { x: Q[k + 1]! + 4 + 32 * (i % 2), y: 362 - 22 * Math.floor(i / 2) };
  }
  return null;
}

const RAW_SPOT: Point = { x: RAW + 36, y: 238 };
const DOCK_SPOT: Point = { x: DOCK + 16, y: 240 };

/** The box around a zone, for Check round's ring. */
function zoneBox(zone: string): { x: number; y: number; w: number; h: number } | null {
  const [kind, kText] = zone.split(".");
  const k = Number(kText);
  if (kind === "inbound") return { x: Q[k]! - 8, y: 182, w: 204, h: 126 };
  if (kind === "machine") return { x: M[k]! - 8, y: 138, w: 152, h: 170 };
  if (kind === "outbound") return k === 3 ? { x: OUT - 8, y: 182, w: 116, h: 126 } : { x: Q[k + 1]! - 4, y: 312, w: 88, h: 106 };
  if (kind === "box") {
    // The tray holds the cards that bring jobs in. A station's own box is its line of words under the machine.
    const own = Number(zone.split(".")[2]);
    if (own === 0 || zone === "box.M.1" || zone === "box.C.0") return { x: TRAY.x - 6, y: TRAY.y - 6, w: TRAY.w + 12, h: TRAY.h + 12 };
    return { x: M[own]! - 40, y: 378, w: 190, h: 22 };
  }
  if (zone === "shipped") return { x: DOCK - 8, y: 120, w: 82, h: 188 };
  return null;
}

// ---------- Static drawing ----------

function defs(): SVGElement {
  return el(
    "defs",
    {},
    el(
      "pattern",
      { id: "hp-hz", width: 12, height: 12, patternUnits: "userSpaceOnUse", patternTransform: "rotate(45)" },
      el("rect", { width: 12, height: 12, fill: "var(--signal)" }),
      el("rect", { width: 6, height: 12, fill: "var(--hazard-dark)" }),
    ),
    el(
      "symbol",
      { id: "hp-crate", viewBox: "0 0 36 32" },
      el("polygon", { points: "0,10 10,0 36,0 26,10", fill: "var(--crate-top)", stroke: "var(--crate-edge)", "stroke-width": 1, "stroke-linejoin": "round" }),
      el("polygon", { points: "26,10 36,0 36,22 26,32", fill: "var(--crate-edge)", stroke: "var(--crate-edge)", "stroke-width": 1, "stroke-linejoin": "round" }),
      el("rect", { x: 0, y: 10, width: 26, height: 22, fill: "var(--crate)", stroke: "var(--crate-edge)", "stroke-width": 1 }),
      el("line", { x1: 1, y1: 17, x2: 25, y2: 17, stroke: "var(--crate-edge)", "stroke-width": 1, opacity: 0.55 }),
      el("line", { x1: 1, y1: 25, x2: 25, y2: 25, stroke: "var(--crate-edge)", "stroke-width": 1, opacity: 0.55 }),
      el("circle", { cx: 8.5, cy: 21, r: 3.5, fill: "none", stroke: "var(--crate-mark)", "stroke-width": 1.6 }),
    ),
    // The card a job carries, clipped to the crate's front face beside the stencil ring.
    el(
      "symbol",
      { id: "hp-tag", viewBox: "0 0 10 16" },
      el("rect", { x: 0.6, y: 0.6, width: 8.8, height: 14.8, rx: 1.5, fill: "var(--card-stock)", stroke: "var(--ink)", "stroke-width": 1 }),
      el("circle", { cx: 5, cy: 3.6, r: 1.3, fill: "var(--bg)" }),
      el("rect", { x: 2, y: 7.5, width: 6, height: 2, fill: "var(--bg)", opacity: 0.9 }),
    ),
    el(
      "symbol",
      { id: "hp-card", viewBox: "0 0 18 26" },
      el("rect", { x: 0.75, y: 0.75, width: 16.5, height: 24.5, rx: 2.5, fill: "var(--card-stock)", stroke: "var(--ink)", "stroke-width": 1.2 }),
      el("circle", { cx: 9, cy: 5, r: 2, fill: "var(--bg)" }),
      el("rect", { x: 3, y: 12, width: 12, height: 3, fill: "var(--bg)", opacity: 0.9 }),
      el("rect", { x: 3, y: 18, width: 8, height: 2, fill: "var(--bg)", opacity: 0.6 }),
    ),
    el(
      "symbol",
      { id: "hp-lamps", viewBox: "0 0 22 62" },
      el("rect", { x: 0, y: 0, width: 22, height: 62, rx: 4, fill: "var(--lamp-housing)" }),
      el("circle", { cx: 11, cy: 13, r: 7, fill: "var(--lamp-off)" }),
      el("circle", { cx: 11, cy: 31, r: 7, fill: "var(--lamp-off)" }),
      el("circle", { cx: 11, cy: 49, r: 7, fill: "var(--lamp-off)" }),
    ),
  );
}

function crate(x: number, y: number): SVGElement {
  return el("use", { href: "#hp-crate", x, y, width: 36, height: 32 });
}

function text(cls: string, x: number, y: number, words: string, anchor = "middle"): SVGElement {
  return el("text", { class: cls, x, y, "text-anchor": anchor }, words);
}

function queueTable(k: number): SVGElement {
  return el(
    "g",
    { transform: `translate(${Q[k]} 0)` },
    el("polygon", { points: "0,270 27,216 187,216 160,270", fill: "var(--steel-light)" }),
    el("polygon", { points: "160,270 187,216 187,246 160,300", fill: "var(--steel-dark)" }),
    el("rect", { x: 0, y: 270, width: 160, height: 30, fill: "var(--steel)" }),
    text("label-muted", 85, 326, `waiting for Station ${k}`),
  );
}

function machineBody(k: number): SVGElement[] {
  if (k === 1) {
    return [
      el("polygon", { points: "0,250 14,236 124,236 110,250", fill: "var(--steel-light)" }),
      el("polygon", { points: "110,250 124,236 124,286 110,300", fill: "var(--steel-dark)" }),
      el("rect", { x: 0, y: 250, width: 110, height: 50, fill: "var(--steel)" }),
      el("rect", { x: 0, y: 290, width: 110, height: 8, fill: "url(#hp-hz)" }),
      el("rect", { x: 8, y: 150, width: 14, height: 100, fill: "var(--steel-dark)" }),
      el("rect", { x: 88, y: 150, width: 14, height: 100, fill: "var(--steel-dark)" }),
      el("rect", { x: 8, y: 150, width: 94, height: 18, fill: "var(--steel-dark)" }),
      el("polygon", { points: "8,150 14,144 108,144 102,150", fill: "var(--steel-light)" }),
      el("rect", { x: 44, y: 168, width: 22, height: 36, fill: "var(--steel-light)" }),
      el("rect", { x: 32, y: 204, width: 46, height: 10, rx: 2, fill: "var(--steel-dark)" }),
    ];
  }
  if (k === 2) {
    return [
      el("polygon", { points: "0,262 14,248 124,248 110,262", fill: "var(--steel-light)" }),
      el("polygon", { points: "110,262 124,248 124,286 110,300", fill: "var(--steel-dark)" }),
      el("rect", { x: 0, y: 262, width: 110, height: 38, fill: "var(--steel)" }),
      el("rect", { x: 0, y: 290, width: 110, height: 8, fill: "url(#hp-hz)" }),
      el("polygon", { points: "44,196 50,190 72,190 66,196", fill: "var(--steel-light)" }),
      el("polygon", { points: "66,196 72,190 72,256 66,262", fill: "var(--steel)" }),
      el("rect", { x: 44, y: 196, width: 22, height: 66, fill: "var(--steel-dark)" }),
      el("line", { x1: 55, y1: 200, x2: 24, y2: 166, stroke: "var(--steel-light)", "stroke-width": 12, "stroke-linecap": "round" }),
      el("line", { x1: 24, y1: 166, x2: 10, y2: 206, stroke: "var(--steel-light)", "stroke-width": 10, "stroke-linecap": "round" }),
      el("circle", { cx: 55, cy: 200, r: 8, fill: "var(--steel-dark)" }),
      el("circle", { cx: 24, cy: 166, r: 7, fill: "var(--steel-dark)" }),
      el("rect", { x: 2, y: 206, width: 16, height: 12, rx: 2, fill: "var(--steel-dark)" }),
    ];
  }
  return [
    el("polygon", { points: "0,250 14,236 124,236 110,250", fill: "var(--steel-light)" }),
    el("polygon", { points: "110,250 124,236 124,286 110,300", fill: "var(--steel-dark)" }),
    el("rect", { x: 0, y: 250, width: 110, height: 50, fill: "var(--steel)" }),
    el("rect", { x: 0, y: 290, width: 110, height: 8, fill: "url(#hp-hz)" }),
    el("path", { d: "M10 250 V200 a8 8 0 0 1 8 -8 H92 a8 8 0 0 1 8 8 V250", fill: "var(--steel-dark)" }),
    el("rect", { x: 22, y: 206, width: 66, height: 44, fill: "var(--sunken)" }),
    el("rect", { x: 30, y: 192, width: 50, height: 8, rx: 2, fill: "var(--steel-light)" }),
  ];
}

type StationParts = { group: SVGElement; status: SVGElement; lamps: SVGElement; tag: SVGElement; tagRect: SVGElement; tagText: SVGElement; turn: SVGElement; name: SVGElement };

function station(k: number, layer: SVGElement): StationParts {
  const g = el("g", { transform: `translate(${M[k]} 0)`, class: "hp-station", "data-station": k });
  for (const part of machineBody(k)) g.append(part);
  const lamps = el("g", { class: "lamps" });
  const name = text("label", 55, 326, `Station ${k}`);
  const status = text("label-muted", 55, 342, STATION_NAMES[k]!);
  const tagRect = el("rect", { x: -24, y: 352, width: 158, height: 22, rx: 4 });
  const tagText = el("text", { x: 55, y: 367, "text-anchor": "middle" });
  const tag = el("g", { class: "down-tag", display: "none" }, tagRect, tagText);
  const turn = el(
    "g",
    { class: "hp-turn-flag", display: "none" },
    el("rect", { x: 7, y: 110, width: 96, height: 26, rx: 13 }),
    el("text", { x: 55, y: 128, "text-anchor": "middle" }, "Your turn"),
  );
  g.append(lamps, name, status, tag, turn);
  layer.append(g);
  return { group: g, status, lamps, tag, tagRect, tagText, turn, name };
}

function badge(layer: SVGElement, cx: number, y: number): { set(n: number): void } {
  const rect = el("rect", { y, height: 28, rx: 14 });
  const label = el("text", { x: cx, y: y + 20 });
  layer.append(el("g", { class: "count-badge" }, rect, label));
  return {
    set(n: number) {
      const w = n >= 100 ? 54 : n >= 10 ? 44 : 34;
      rect.setAttribute("x", String(cx - w / 2));
      rect.setAttribute("width", String(w));
      label.textContent = String(n);
    },
  };
}

// ---------- The live board ----------

export type FloorView = {
  state: State;
  active: number;
  down: (station: number) => boolean;
  downLeft: (station: number) => number;
  pending: (station: number) => number;
  /** Where each station's take down stands. */
  hold?: (station: number) => HoldStatus;
  totalCards: number;
  /** The box new jobs take their cards from, and how many cards its loop has. Null for no cards. */
  releaseBox?: string | null;
  releaseCards?: number;
  /** The card return lane and a shipped card's flight home, for CONWIP only. */
  cardLane?: boolean;
  /** Each station's own free cards under kanban, as words under its machine. */
  stationBoxes?: (station: number) => { look: "K" | "P" | "M"; free: number; of: number }[];
  /** The words in place of the tray when the mode has no cards, such as MRP's plan. */
  plan?: string;
  /** Check round's ring on one zone. */
  focus: { zone: string; tone: "wrong" | "todo" } | null;
  /** The machine whose take down panel is open. */
  selected?: number | null;
  /** False after a rewind or restart, so the board jumps rather than slides. */
  animate: boolean;
};

export type Floor = { root: SVGSVGElement; render(view: FloorView): void; destroy(): void };

function reducedMotion(): boolean {
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

const translate = (p: Point) => `translate(${p.x}px, ${p.y}px)`;

/** onPick is called with a station when the player clicks or presses Enter on its machine. */
export function createFloor(onPick?: (station: number) => void): Floor {
  const root = el("svg", {
    class: "floor hp-floor",
    viewBox: `${VIEW.x} ${VIEW.y} ${VIEW.w} ${VIEW.h}`,
    role: "img",
    "aria-labelledby": "hp-floor-title hp-floor-desc",
  }) as SVGSVGElement;
  const title = el("title", { id: "hp-floor-title" }, "The line: raw stock, three stations and the shipping dock");
  const desc = el("desc", { id: "hp-floor-desc" });
  root.append(title, desc, defs());

  // Floor and lane, as in the showcase. The painted lane is the one yellow on the floor that is not a signal.
  root.append(
    el("rect", { x: VIEW.x, y: VIEW.y, width: VIEW.w, height: VIEW.h, fill: "var(--floor-paint)" }),
    el("rect", { x: 0, y: 300, width: VIEW.w, height: VIEW.y + VIEW.h - 300, fill: "var(--sunken)", opacity: 0.5 }),
    el("line", { x1: 0, y1: 300, x2: VIEW.w, y2: 300, stroke: "var(--border-strong)", "stroke-width": 1.5 }),
    el("rect", { x: 16, y: 304, width: VIEW.w - 32, height: 4, fill: "var(--signal)", opacity: 0.8 }),
  );

  // The card return path: a card rides from the dock back to the tray at the front of the line.
  const laneLabelX = 1010;
  const lane = el("g", { class: "hp-lane" });
  root.append(lane);
  lane.append(
    el("path", {
      class: "hp-return",
      d: `M${DOCK + 33} 336 V${LANE_Y} H${TRAY.x + TRAY.w + 12}`,
      fill: "none",
      stroke: "var(--card-stock)",
      "stroke-width": 2,
      "stroke-dasharray": "7 6",
    }),
    el("path", { d: `M${TRAY.x + TRAY.w + 4} ${LANE_Y} l12 -6 v12 z`, fill: "var(--card-stock)" }),
    el("rect", { x: laneLabelX - 128, y: LANE_Y - 11, width: 256, height: 22, fill: "var(--floor-paint)", rx: 4 }),
    text("label-muted hp-lane-label", laneLabelX, LANE_Y + 4, "a shipped job's card rides back to the front"),
  );

  // Raw stock.
  const raw = el("g", { transform: `translate(${RAW} 0)` });
  for (const [x, y] of [
    [20, 238],
    [50, 238],
    [6, 262],
    [36, 262],
    [66, 262],
  ] as const) {
    raw.append(crate(x, y));
  }
  raw.append(
    el("rect", { x: 2, y: 292, width: 104, height: 8, rx: 1, fill: "var(--crate-edge)" }),
    text("label", 54, 326, "Raw stock"),
    text("label-muted", 54, 342, "always available"),
  );
  root.append(raw);

  for (const k of [1, 2, 3]) root.append(queueTable(k));

  // The finished pile at the end of the line.
  root.append(
    el(
      "g",
      { transform: `translate(${OUT} 0)` },
      el("polygon", { points: "0,270 22,228 112,228 90,270", fill: "var(--steel-light)" }),
      el("polygon", { points: "90,270 112,228 112,256 90,300", fill: "var(--steel-dark)" }),
      el("rect", { x: 0, y: 270, width: 90, height: 30, fill: "var(--steel)" }),
      text("label-muted", 50, 326, "ready to ship"),
    ),
  );

  // The dock: a roller door with a hazard strip.
  const dockCrates = el("g", { class: "hp-dock-crates" }, crate(8, 246), crate(30, 262));
  root.append(
    el(
      "g",
      { transform: `translate(${DOCK} 0)` },
      el("rect", { x: 0, y: 170, width: 66, height: 130, fill: "var(--steel-dark)" }),
      el("rect", { x: 6, y: 176, width: 54, height: 118, fill: "var(--sunken)" }),
      el("line", { x1: 6, y1: 196, x2: 60, y2: 196, stroke: "var(--steel-dark)", "stroke-width": 3 }),
      el("line", { x1: 6, y1: 216, x2: 60, y2: 216, stroke: "var(--steel-dark)", "stroke-width": 3 }),
      el("line", { x1: 6, y1: 236, x2: 60, y2: 236, stroke: "var(--steel-dark)", "stroke-width": 3 }),
      el("rect", { x: 0, y: 172, width: 66, height: 6, fill: "url(#hp-hz)" }),
      dockCrates,
      el("rect", { x: 4, y: 292, width: 62, height: 8, rx: 1, fill: "var(--crate-edge)" }),
      text("label", 33, 326, "Shipped"),
    ),
  );

  // The card tray at the front of the line.
  const traySlots = el("g", {});
  const trayText = text("label hp-tray-text", TRAY.x + 186, TRAY.y + 23, "", "start");
  const trayGroup = el("g", { class: "card-tray" });
  const planText = text("label hp-plan-text", TRAY.x + 4, TRAY.y + 23, "", "start");
  root.append(planText);
  root.append(
    el(
      "g",
      { class: "card-tray-wrap" },
      trayGroup,
    ),
  );
  trayGroup.append(
    el(
      "g",
      {},
      el("rect", { x: TRAY.x, y: TRAY.y, width: TRAY.w, height: TRAY.h, rx: 4, fill: "var(--sunken)", stroke: "var(--border-strong)" }),
      traySlots,
      trayText,
    ),
  );

  const stationLayer = el("g", {});
  root.append(stationLayer);
  const outLabels: Record<number, SVGElement> = {};
  const boxWords: Record<number, SVGElement> = {};
  for (const k of [1, 2]) {
    outLabels[k] = text("label-muted hp-out-label", Q[k + 1]! + 70, 414, "", "start");
    root.append(outLabels[k]);
  }
  for (const k of [1, 2, 3]) {
    boxWords[k] = el("text", { class: "label hp-box-words", x: M[k]! + 55, y: 394, "text-anchor": "middle" });
    root.append(boxWords[k]);
  }
  const stations: Record<number, StationParts> = { 1: station(1, stationLayer), 2: station(2, stationLayer), 3: station(3, stationLayer) };
  // A machine is picked by a click or by Enter, to open its take down panel.
  for (const k of [1, 2, 3]) {
    const g = stations[k]!.group;
    g.setAttribute("tabindex", "0");
    g.setAttribute("role", "button");
    g.setAttribute("aria-label", `Station ${k}'s machine: take down or bring up`);
    g.addEventListener("click", () => onPick?.(k));
    g.addEventListener("keydown", (event) => {
      if ((event as KeyboardEvent).key === "Enter" || (event as KeyboardEvent).key === " ") {
        event.preventDefault();
        onPick?.(k);
      }
    });
  }

  const jobLayer = el("g", { class: "hp-jobs" });
  const flightLayer = el("g", { class: "hp-flights" });
  const ringLayer = el("g", {});
  const badgeLayer = el("g", {});
  root.append(jobLayer, flightLayer, ringLayer, badgeLayer);

  const badges: Record<string, { set(n: number): void }> = {
    "inbound.1": badge(badgeLayer, Q[1]! + 93, 150),
    "inbound.2": badge(badgeLayer, Q[2]! + 93, 150),
    "inbound.3": badge(badgeLayer, Q[3]! + 93, 150),
    "outbound.3": badge(badgeLayer, OUT + 52, 150),
    shipped: badge(badgeLayer, DOCK + 33, 128),
  };

  const crates = new Map<number, SVGGElement>();
  const timers = new Set<number>();
  let previous: State | null = null;

  function later(fn: () => void, ms: number): void {
    const id = window.setTimeout(() => {
      timers.delete(id);
      fn();
    }, ms);
    timers.add(id);
  }

  function slide(node: SVGElement, from: Point, to: Point, delay = 0): void {
    node.style.transform = translate(to);
    if (reducedMotion()) {
      node.classList.add("is-moved");
      later(() => node.classList.remove("is-moved"), 700);
      return;
    }
    node.animate([{ transform: translate(from) }, { transform: translate(to) }], { duration: DUR, easing: EASE, delay, fill: "backwards" });
  }

  function newCrate(id: number): SVGGElement {
    const g = el(
      "g",
      { class: "hp-job", "data-job": id },
      el("use", { href: "#hp-crate", width: 36, height: 32 }),
      el("use", { class: "hp-job-card", href: "#hp-tag", x: 16, y: 13, width: 9, height: 15 }),
      // A kanban card: its colour, with its letter or station number, so the kinds read apart without colour too.
      el("g", { class: "hp-job-kcard", display: "none" }, el("rect", { x: 14, y: 9, width: 12, height: 17, rx: 2, stroke: "#fff", "stroke-width": 1.2 }), el("text", { x: 20, y: 21.5, "text-anchor": "middle" })),
    ) as SVGGElement;
    return g;
  }

  function cardFlight(delay: number): void {
    if (reducedMotion()) return;
    const card = el("use", { href: "#hp-card", width: 14, height: 20, class: "hp-flying-card" });
    flightLayer.append(card);
    const start: Point = { x: DOCK + 26, y: 292 };
    const keyframes = [start, { x: DOCK + 26, y: LANE_Y - 10 }, { x: TRAY.x + TRAY.w, y: LANE_Y - 10 }, { x: TRAY.x + 130, y: TRAY.y + 6 }].map((p) => ({ transform: translate(p) }));
    card.style.transform = keyframes[0]!.transform;
    const animation = card.animate(keyframes, { duration: FLIGHT, delay, easing: "ease-in-out", fill: "both" });
    animation.onfinish = () => card.remove();
    animation.oncancel = () => card.remove();
  }

  let trayTimer: number | null = null;

  function drawTray(free: number, total: number): void {
    if (trayTimer !== null) {
      window.clearTimeout(trayTimer);
      timers.delete(trayTimer);
      trayTimer = null;
    }
    traySlots.replaceChildren();
    const shown = Math.min(total, 8);
    for (let j = 0; j < shown; j++) {
      const x = TRAY.x + 8 + 21 * j;
      if (j < Math.min(free, shown)) traySlots.append(el("use", { href: "#hp-card", x, y: TRAY.y + 5, width: 18, height: 26 }));
      else traySlots.append(el("rect", { x: x + 1, y: TRAY.y + 6, width: 16, height: 24, rx: 2.5, fill: "none", stroke: "var(--border-strong)", "stroke-dasharray": "3 2" }));
    }
    trayText.textContent = `${free} of ${total} free`;
  }

  function render(view: FloorView): void {
    const { state } = view;
    const animate = view.animate && previous !== null;
    const before = previous;
    // The same state again only redraws the stations and the ring, so a card still riding back is not cut short.
    const same = previous === state;

    if (!same) drawJobs();
    function drawJobs(): void {
    // Jobs, keyed by id.
    const seen = new Set<number>();
    const targets: { id: number; p: Point }[] = [];
    for (const [zone, ids] of Object.entries(state.zones)) {
      ids.forEach((id, i) => {
        const p = place(zone, i);
        seen.add(id);
        if (p) targets.push({ id, p });
        else crates.get(id)?.setAttribute("display", "none");
      });
    }
    targets.sort((a, b) => a.p.y - b.p.y || a.p.x - b.p.x);

    let shippedCards = 0;
    for (const [id, node] of crates) {
      if (seen.has(id)) continue;
      crates.delete(id);
      const shipped = animate && before && !state.jobs[id] && state.shipped > before.shipped;
      if (shipped && !reducedMotion()) {
        if (before.jobs[id]?.card && view.cardLane !== false) shippedCards++;
        const from = node.style.transform;
        node.style.transform = translate(DOCK_SPOT);
        const a = node.animate([{ transform: from }, { transform: translate(DOCK_SPOT), opacity: 1 }, { transform: translate({ x: DOCK_SPOT.x + 8, y: DOCK_SPOT.y - 4 }), opacity: 0 }], { duration: DUR + 240, easing: EASE, fill: "forwards" });
        a.onfinish = () => node.remove();
        a.oncancel = () => node.remove();
      } else {
        node.remove();
      }
    }
    for (let j = 0; j < shippedCards; j++) cardFlight(DUR + j * 180);

    for (const { id, p } of targets) {
      let node = crates.get(id);
      const job = state.jobs[id]!;
      if (!node) {
        node = newCrate(id);
        crates.set(id, node);
        jobLayer.append(node);
        const released = animate && before && id >= before.nextJobId;
        if (released) slide(node, RAW_SPOT, p);
        else node.style.transform = translate(p);
      } else {
        node.removeAttribute("display");
        const old = node.style.transform;
        jobLayer.append(node);
        if (old !== translate(p)) {
          if (animate) {
            const m = /translate\(([-\d.]+)px, ([-\d.]+)px\)/.exec(old);
            slide(node, m ? { x: Number(m[1]), y: Number(m[2]) } : p, p);
          } else node.style.transform = translate(p);
        }
      }
      node.classList.toggle("is-bare", !job.card);
      const look = cardLookOf(job.card);
      const plain = look === "C";
      node.querySelector(".hp-job-card")!.setAttribute("display", plain ? "inline" : "none");
      const kcard = node.querySelector(".hp-job-kcard")!;
      kcard.setAttribute("display", look && !plain ? "inline" : "none");
      if (look && !plain) {
        kcard.querySelector("rect")!.setAttribute("fill", look === "P" ? PRODUCTION_PINK : "var(--card-stock)");
        kcard.querySelector("text")!.textContent = look === "P" || look === "M" ? look : look === "K0" ? "R" : look.slice(1);
      }
    }
    // Keep paint order: rows behind first.
    for (const { id } of targets) jobLayer.append(crates.get(id)!);

    // Badges.
    for (const [zone, b] of Object.entries(badges)) b.set(zone === "shipped" ? state.shipped : state.zones[zone]?.length ?? 0);
    dockCrates.setAttribute("display", state.shipped > 0 ? "inline" : "none");

    // Tray. When a card is riding back, its slot fills as it lands.
    const box = view.releaseBox === undefined ? Object.keys(state.boxes)[0] : view.releaseBox;
    const free = box ? state.boxes[box] ?? 0 : 0;
    const total = view.releaseCards ?? view.totalCards;
    if (shippedCards > 0 && before) {
      drawTray(box ? before.boxes[box] ?? 0 : 0, total);
      trayTimer = window.setTimeout(() => {
        trayTimer = null;
        drawTray(free, total);
      }, DUR + FLIGHT + (shippedCards - 1) * 180);
      timers.add(trayTimer);
    } else drawTray(free, total);
    }

    // The mode's own furniture: the card lane, the tray or the plan, finished piles and station boxes.
    lane.setAttribute("display", view.cardLane === false ? "none" : "inline");
    trayGroup.setAttribute("display", view.releaseBox === null ? "none" : "inline");
    planText.textContent = view.releaseBox === null ? (view.plan ?? "") : "";
    for (const k of [1, 2]) {
      const n = state.zones[`outbound.${k}`]?.length;
      outLabels[k]!.textContent = n === undefined ? "" : `Station ${k} finished: ${n}`;
    }
    for (const k of [1, 2, 3]) {
      const list = view.stationBoxes?.(k) ?? [];
      const words = boxWords[k]!;
      words.replaceChildren();
      if (list.length === 0) continue;
      words.append(el("tspan", {}, "Free cards: "));
      list.forEach((b, i) => {
        if (i > 0) words.append(el("tspan", {}, ", "));
        words.append(el("tspan", { fill: b.look === "P" ? PRODUCTION_PINK : "var(--card-stock)", "font-weight": 800 }, b.look === "K" ? `${b.free} of ${b.of}` : `${b.look} ${b.free} of ${b.of}`));
      });
    }

    // Stations: lamp, status, breakdown or hold tag, turn flag. A machine taken down goes dark.
    for (const k of [1, 2, 3]) {
      const parts = stations[k]!;
      const busy = (state.zones[`machine.${k}`]?.length ?? 0) > 0;
      const down = view.down(k);
      const hold = view.hold?.(k) ?? "up";
      parts.group.classList.toggle("is-held", hold === "held" || hold === "comingUp");
      parts.group.classList.toggle("is-selected", view.selected === k);
      const lamp = down ? { cy: 13, color: "var(--lamp-down)", cls: "is-down" } : busy ? { cy: 49, color: "var(--lamp-run)", cls: "" } : { cy: 31, color: "var(--lamp-amber)", cls: "" };
      parts.lamps.replaceChildren(
        el("circle", { cx: 123, cy: 184 + lamp.cy, r: 12, fill: lamp.color, opacity: 0.32, class: lamp.cls ? "hp-glow is-down" : "hp-glow" }),
        el("use", { href: "#hp-lamps", x: 112, y: 184, width: 22, height: 62 }),
        el("circle", { cx: 123, cy: 184 + lamp.cy, r: 7, fill: lamp.color }),
      );
      parts.status.textContent = `${STATION_NAMES[k]}, ${hold === "held" || hold === "comingUp" ? "taken down" : down ? "broken down" : busy ? "working" : "waiting for work"}`;
      const left = view.downLeft(k);
      const pending = view.pending(k);
      if (hold !== "up") {
        parts.tag.removeAttribute("display");
        parts.tag.setAttribute("class", hold === "goingDown" ? "down-tag hp-tag-pending" : "down-tag hp-tag-down");
        parts.tagText.textContent = hold === "held" ? "Down" : hold === "goingDown" ? "Goes down next round" : "Down, back up next round";
      } else if (down) {
        parts.tag.removeAttribute("display");
        parts.tag.setAttribute("class", "down-tag hp-tag-down");
        parts.tagText.textContent = left > 1 ? `Down, ${left} rounds left` : left === 1 ? "Down this round" : "Down this round";
      } else if (pending > 0) {
        parts.tag.removeAttribute("display");
        parts.tag.setAttribute("class", "down-tag hp-tag-pending");
        parts.tagText.textContent = "Breaks next round";
      } else parts.tag.setAttribute("display", "none");
      parts.turn.setAttribute("display", view.active === k ? "inline" : "none");
      parts.name.setAttribute("class", view.active === k ? "label hp-active-name" : "label");
    }

    // Check round's ring.
    ringLayer.replaceChildren();
    if (view.selected) {
      const b = zoneBox(`machine.${view.selected}`)!;
      ringLayer.append(el("rect", { class: "hp-ring hp-ring-selected", x: b.x - 4, y: b.y - 4, width: b.w + 8, height: b.h + 8, rx: 12 }));
    }
    if (view.focus) {
      const b = zoneBox(view.focus.zone);
      if (b) ringLayer.append(el("rect", { class: `hp-ring hp-ring-${view.focus.tone}`, x: b.x, y: b.y, width: b.w, height: b.h, rx: 10 }));
    }

    desc.textContent = describe(view);
    previous = state;
  }

  return {
    root,
    render,
    destroy() {
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
      for (const a of root.getAnimations?.({ subtree: true }) ?? []) a.cancel();
    },
  };
}

/** The board in words, for a screen reader. */
export function describe(view: FloorView): string {
  const { state } = view;
  const parts: string[] = [];
  for (const k of [1, 2, 3]) {
    const waiting = state.zones[`inbound.${k}`]?.length ?? 0;
    parts.push(`${waiting === 1 ? "1 job waits" : `${waiting} jobs wait`} for Station ${k}`);
    const busy = (state.zones[`machine.${k}`]?.length ?? 0) > 0;
    const hold = view.hold?.(k) ?? "up";
    const downWords = hold === "held" || hold === "comingUp" ? " and is taken down" : view.down(k) ? " and is broken down" : hold === "goingDown" ? " and goes down next round" : "";
    parts.push(`Station ${k}'s machine ${busy ? "holds a job" : "is empty"}${downWords}`);
  }
  const out = state.zones["outbound.3"]?.length ?? 0;
  parts.push(`${out === 1 ? "1 job is" : `${out} jobs are`} ready to ship`, `${state.shipped} shipped`);
  const box = view.releaseBox === undefined ? Object.keys(state.boxes)[0] : view.releaseBox;
  if (box) parts.push(`${state.boxes[box] ?? 0} of ${view.releaseCards ?? view.totalCards} cards free to bring in new jobs`);
  else if (view.plan) parts.push(view.plan);
  return `${parts.join(". ")}.`;
}
