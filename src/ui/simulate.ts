/**
 * The simulation mode at #/simulate: an instructor puts the line on a projector and the class
 * watches it run itself. Every round comes from the engine's runRound through src/ui/simModel.ts,
 * the 3D board only draws what the engine decided, and the flat board takes over without WebGL.
 * The methods come from METHODS and each method's controls from its own params, so a method added
 * later shows up here with no change to this screen.
 *
 * The screen is hand play's game frame (src/board/game.css): the line fills the window, the round
 * and the way back home float on top, the run controls sit in a dock at the bottom, the live
 * numbers stand in a slim rail on the right, and the settings slide over that rail when wanted.
 * On a phone the same parts stack in a grid instead, with Settings and Summary as sheets (see PHONE).
 */
import "../board/board.css";
import "../board/game.css";
import "./simulate.css";
import { STATION_NAMES } from "../board/copy";
import { createFloor, type Floor } from "../board/floor";
import { Stage, webglAvailable, type StageView } from "../board/three/stage";
import { PPM } from "../core/plant";
import { planned } from "../methods/mrp";
import type { ParamSpec } from "../core/types";
import { liveChart, liveKey, markerIcon, type LiveHandle, type LiveSeries } from "./charts";
import { h, svg } from "./dom";
import type { Screen } from "./screen";
import { setupOf, viewOf } from "./simBoard";
import { COPYRIGHT } from "./copyright";
import {
  BREAKDOWN_OPTIONS,
  breakdownEvery,
  breakdownPpmEvery,
  cellLook,
  cellNames,
  choiceSummary,
  DEFAULT_SHARED,
  defaultChoice,
  SentenceKeeper,
  lineCapacity,
  methodHow,
  methodName,
  methodStyle,
  moduleFor,
  newSeed,
  paramInPlay,
  paramWords,
  runningSeries,
  sameChoice,
  SIM,
  SimLine,
  simMethods,
  stationBoxes,
  valueWords,
  type LineChoice,
  type Shared,
} from "./simModel";

/**
 * A kanban card takes about three quarters of a second to fly, so it flies only at the speeds that
 * give a round that long. At Fast the jobs still move, and each card changes in place.
 */
const SPEEDS = [
  { id: "slow", label: "Slow", ms: 1600, animate: true, cards: true },
  { id: "normal", label: "Normal", ms: 850, animate: true, cards: true },
  { id: "fast", label: "Fast", ms: 260, animate: true, cards: false },
  { id: "fastest", label: "Fastest", ms: 40, animate: false, cards: false },
] as const;
type Speed = (typeof SPEEDS)[number];
/** The time between rounds at Normal, which One round's card moves take at the least. */
const NORMAL_MS = SPEEDS[1].ms;

/** A run stops here, so a forgotten tab never runs the floor up without end. */
const MAX_ROUNDS = 10_000;
const STATIONS = [1, 2, 3];
const LINE_NAMES = ["Line A", "Line B"];
/**
 * A phone, held either way. Every phone layout in simulate.css sits behind this same query, so a
 * desktop window never changes. On a phone the round moves into the dock, the right column becomes
 * sheets, and the board frames itself in the space the grid gives it.
 */
const PHONE = "(max-width: 760px), (max-height: 500px)";

type View = "one" | "compare";
type Draft = { view: View; lines: [LineChoice, LineChoice]; shared: Shared };
type Margins = { top: number; bottom: number; left: number; right: number };

const ICONS = {
  play: "M7 5v14l12-7z",
  pause: "M8 5v14m8-14v14",
  step: "M5 5v14l9-7zM17 5v14",
  reset: "M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5",
  settings: "M4 7h9m4 0h3M4 17h3m4 0h9M15 4.5v5M9 14.5v5",
  home: "M4 11.5 12 5l8 6.5M6.5 9.8V19h11V9.8",
  // The Summary handle's chevron points the way the panel will move: left to open it, right to close it.
  opens: "M14.5 6 8.5 12l6 6",
  closes: "M9.5 6l6 6-6 6",
  // On a phone the Summary handle has no column to point at, so it shows a small chart instead.
  chart: "M4 19.5h16M7 16v-5m5 5V6.5m5 9.5v-7.5",
};

function icon(d: string, solid = false): SVGElement {
  return svg("svg", { class: solid ? "sim-icon is-solid" : "sim-icon", viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d }));
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function chip(choice: LineChoice, text = choiceSummary(choice), short: string | null = null): HTMLElement {
  const style = methodStyle(choice.method);
  // The narrowest phones show the short form instead, from simulate.css, so the chip stays one line. The full text stays for screen readers.
  return h("span", { class: `chip chip-${style.hue}`, "data-short": short }, h("i", { class: `marker marker-${style.hue}`, "aria-hidden": "true" }), h("span", { class: "chip-text" }, text));
}

// ---------- One board ----------

type BoardHandle = { root: HTMLElement; draw(line: SimLine, animate: boolean, name: string | null, cardsFly?: boolean, roundMs?: number): void; fit(m: Margins): void; view(v: StageView): void; destroy(): void };

type BoardHost = {
  lite: boolean;
  still: boolean;
  slow: number;
  lineCount(): number;
  /** Whether the screen is laid out for a phone, where the floor's words step aside rather than cover each other. */
  phone(): boolean;
  /** The camera the boards take now: see boardView in the screen. */
  view(): StageView;
  /** The machine whose panel is open, so the floor marks the same machine. */
  selected(): number | null;
  /** A click on a machine opens its panel. */
  pick(station: number): void;
  /** A click on the floor that lands on no machine closes it. */
  miss(): void;
};

/** What the post's count is called: the release loop's own cards. */
function freeWords(line: SimLine): string {
  const look = line.module.releaseBox?.split(".")[1];
  return look === "K" ? "Free raw cards" : look === "M" ? "Free move cards" : "Free cards";
}

/** MRP's plan for the round about to be played, by the engine's own planned. */
function planNext(line: SimLine): number | null {
  return line.choice.method === "mrp" ? planned(line.state.params, line.state.round) : null;
}

/** A card's mark, as the board draws it: P, M, or the owner's station number under 1 card, R for raw. */
function cardMark(look: "K" | "P" | "M", box: string): string {
  if (look !== "K") return look;
  const owner = box.split(".")[2];
  return owner === "0" ? "R" : String(owner);
}

/** A station's flag on the floor and its Take down or Bring up button, from the engine's state. */
function machineWords(line: SimLine, k: number): { tag: string | null; short: string | null; tone: "down" | "amber" | "run" | null; button: string; down: boolean; disabled: boolean } {
  const status = line.holdStatus(k);
  if (status === "goingDown") return { tag: "Goes down next round", short: "Goes down next round", tone: "amber", button: "Bring up", down: false, disabled: false };
  if (status === "held") return { tag: "Down", short: "Down", tone: "down", button: "Bring up", down: false, disabled: false };
  if (status === "comingUp") return { tag: "Back up next round", short: "Back up next round", tone: "run", button: "Bring up", down: false, disabled: true };
  if (line.wasDown(k)) {
    const left = line.breakdownLeft(k);
    // A phone's board is narrow, so its flag says the same in fewer words.
    return {
      tag: left > 0 ? `Broken down, ${plural(left, "more round", "more rounds")}` : "Broken down, back next round",
      short: left > 0 ? `Broken, ${plural(left, "round", "rounds")} left` : "Broken, back next round",
      tone: "down",
      button: "Take down",
      down: true,
      disabled: false,
    };
  }
  return { tag: null, short: null, tone: null, button: "Take down", down: true, disabled: false };
}

/**
 * A compare board's head: the line's name, its method chip, and its own sentence beside them, so a
 * reader never has to match a sentence to its line. One line has no head, since the title plate says it all.
 */
function boardHead(say: HTMLElement | null): { root: HTMLElement; set(name: string | null, choice: LineChoice): void } {
  const name = h("span", { class: "sim-line-name" });
  const chipSlot = h("span", { class: "sim-head-chip" });
  const root = h("div", { class: "sim-board-head", hidden: true }, h("div", { class: "sim-head-tags" }, name, chipSlot), say);
  return {
    root,
    set(lineName, choice) {
      root.hidden = lineName === null;
      name.textContent = lineName ?? "";
      const c = chip(choice);
      c.dataset.chip = lineName === LINE_NAMES[1] ? "1" : "0";
      chipSlot.replaceChildren(...(lineName ? [c] : []));
    },
  };
}

type Placed = { el: HTMLElement; x: number; y: number };

/**
 * A phone's board is small, so words on the floor can land on each other. A word that would cover
 * another steps aside, the way that covers least of the rest, then the shorter way, and stays inside
 * its board. A queue's count moves first, then the orders count, then a station's card row, then a flag over a machine. A station
 * name moves only for another name, and only up or down, since a machine is tapped by its name. A
 * compare board's head never moves. Held upright the line climbs the band, and sideways the words
 * mostly keep their places, so this only steps in where the board is crowded.
 */
function spread(items: Placed[], stageEl: HTMLElement, head: HTMLElement | null): { moved: Moved[]; tangled: HTMLElement[] } {
  const frame = stageEl.getBoundingClientRect();
  // The orders count keeps to the order pallet, so a queue's count beside it steps aside first and no one reads the wrong pile.
  const rank = (el: HTMLElement) => (el.dataset.anchor?.startsWith("plate.") ? 4 : el.classList.contains("sim-tag") ? 3 : el.classList.contains("station-row") ? 2 : el.dataset.count === "orders" ? 1.5 : 1);
  type Box = { p: Placed | null; el: HTMLElement | null; left: number; top: number; w: number; h: number; rank: number; dx: number; dy: number };
  const boxes: Box[] = [];
  for (const p of items) {
    // A station's card row is a tall empty box over its chip, so only the chip counts.
    const el = p.el.classList.contains("station-row") ? p.el.querySelector<HTMLElement>(".floor-chip") : p.el;
    if (!el || el.hidden || p.el.hidden || el.offsetWidth === 0 || el.offsetHeight === 0) continue;
    const r = el.getBoundingClientRect();
    boxes.push({ p, el, left: r.left, top: r.top, w: r.width, h: r.height, rank: rank(p.el), dx: 0, dy: 0 });
  }
  if (head) {
    const r = head.getBoundingClientRect();
    boxes.push({ p: null, el: null, left: r.left, top: r.top, w: r.width, h: r.height, rank: 9, dx: 0, dy: 0 });
  }
  const inside = (b: Box, dx: number, dy: number) =>
    Math.max(0, frame.left + 2 - (b.left + dx)) + Math.max(0, b.left + dx + b.w - (frame.right - 2)) + Math.max(0, frame.top + 2 - (b.top + dy)) + Math.max(0, b.top + dy + b.h - (frame.bottom - 2));
  for (let pass = 0; pass < 24; pass++) {
    // Words first keep near what they count. A crowd that is still tangled after that may step further, since covered words read worse.
    const far = pass < 12 ? 30 : 0;
    let moved = false;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const ox = Math.min(a.left + a.w, b.left + b.w) - Math.max(a.left, b.left);
        const oy = Math.min(a.top + a.h, b.top + b.h) - Math.max(a.top, b.top);
        if (ox <= -3 || oy <= -3 || (a.p === null && b.p === null)) continue;
        // Of two words of the same rank, such as two station names, the later one steps aside.
        const m = a.rank < b.rank ? a : b;
        if (m.p === null) continue;
        // The ways out: just above, below, right or left of this word or of any other, so a word in a crowd can find the gap past it.
        // A station name only steps up or down, so the names always read in order along the line.
        const ways: [number, number][] = [];
        for (const n of boxes) {
          if (n === m) continue;
          ways.push([0, n.top + n.h + 3 - m.top], [0, n.top - 3 - (m.top + m.h)]);
          if (m.rank < 4) ways.push([n.left + n.w + 3 - m.left, 0], [n.left - 3 - (m.left + m.w), 0]);
        }
        const cost = ([dx, dy]: [number, number]) =>
          boxes.reduce((sum, n) => (n === m ? sum : sum + Math.max(0, Math.min(m.left + dx + m.w, n.left + n.w) - Math.max(m.left + dx, n.left)) * Math.max(0, Math.min(m.top + dy + m.h, n.top + n.h) - Math.max(m.top + dy, n.top))), 0) * 4 +
          inside(m, dx, dy) * 1000 +
          // A word that strays far from what it counts misleads, so a long way round costs more than a small overlap.
          (Math.max(0, Math.abs(m.dx + dx) - m.w * 0.9) + Math.max(0, Math.abs(m.dy + dy) - m.h * 1.6)) * far +
          Math.abs(dx) +
          Math.abs(dy) * 1.5;
        const [dx, dy] = ways.reduce((best, way) => (cost(way) < cost(best) ? way : best));
        m.dx += dx;
        m.dy += dy;
        m.left += dx;
        m.top += dy;
        moved = true;
      }
    }
    if (!moved) break;
  }
  // A word still covering another, in a crowd too tight for the steps above, takes the nearest clear spot around where it started.
  // A station name keeps close to its machine, so it only looks a little to either side.
  const hits = (b: Box, x: number, y: number) => boxes.some((n) => n !== b && Math.min(x + b.w, n.left + n.w) - Math.max(x, n.left) > -2 && Math.min(y + b.h, n.top + n.h) - Math.max(y, n.top) > -2);
  for (const b of boxes) {
    if (!b.p || b.rank > 4 || !hits(b, b.left, b.top)) continue;
    const x0 = b.left - b.dx;
    const y0 = b.top - b.dy;
    const reach = b.rank === 4 ? 25 : 90;
    let best: [number, number] | null = null;
    for (let ox = -reach; ox <= reach; ox += 5) {
      for (let oy = -60; oy <= 60; oy += 4) {
        const x = x0 + ox;
        const y = y0 + oy;
        if (x < frame.left + 2 || y < frame.top + 2 || x + b.w > frame.right - 2 || y + b.h > frame.bottom - 2 || hits(b, x, y)) continue;
        if (!best || Math.hypot(ox, oy * 1.5) < Math.hypot(best[0], best[1] * 1.5)) best = [ox, oy];
      }
    }
    if (!best) continue;
    b.dx = best[0];
    b.dy = best[1];
    b.left = x0 + best[0];
    b.top = y0 + best[1];
  }
  const moved: Moved[] = [];
  for (const b of boxes) {
    if (!b.p) continue;
    // A word never steps off its board, where the board's edge would cut it, even one that never had to step aside.
    const inX = Math.max(0, frame.left + 2 - b.left) - Math.max(0, b.left + b.w - (frame.right - 2));
    const inY = Math.max(0, frame.top + 2 - b.top) - Math.max(0, b.top + b.h - (frame.bottom - 2));
    b.dx += inX;
    b.dy += inY;
    b.left += inX;
    b.top += inY;
    if (b.dx === 0 && b.dy === 0) continue;
    b.p.el.style.transform = `translate(${Math.round(b.p.x + b.dx)}px, ${Math.round(b.p.y + b.dy)}px)`;
    moved.push({ p: b.p, by: Math.hypot(b.dx, b.dy), box: { left: b.left - frame.left, top: b.top - frame.top, right: b.left + b.w - frame.left, bottom: b.top + b.h - frame.top } });
  }
  // The words still covering another, in a board too crowded for any step to clear.
  const tangled = boxes.filter((b) => b.p && boxes.some((n) => n !== b && Math.min(b.left + b.w, n.left + n.w) - Math.max(b.left, n.left) > 1 && Math.min(b.top + b.h, n.top + n.h) - Math.max(b.top, n.top) > 1)).map((b) => b.p!.el);
  return { moved, tangled };
}

/** A word spread moved, how far, and where it now stands inside its board. */
type Moved = { p: Placed; by: number; box: { left: number; top: number; right: number; bottom: number } };

/** How far a word on a phone's floor may step aside before a tick leads it back to what it counts. */
const DRIFT = 26;

/** What a compare board carries besides the floor: its sentence for the head. */
type BoardParts = { say: HTMLElement } | null;

/** The 3D board, built from the first line's floor, so the scene is not built twice as the screen opens. */
function stageBoard(host: BoardHost, first: SimLine, parts: BoardParts): BoardHandle {
  const stageEl = h("div", { class: "sim-stage" });
  const labels = h("div", { class: "world-labels", "aria-hidden": "true" });
  // On a phone, short ticks lead from a word that had to step well aside back to what it counts.
  const ticks = svg("svg", { class: "floor-ticks sim-ticks", "aria-hidden": "true" });
  const word = (anchor: string, text: string) => h("span", { class: "floor-word", "data-anchor": anchor }, text);
  const num = (anchor: string, key: string, small: string, up = false) => h("span", { class: `floor-num${up ? " floor-num-up" : ""}`, "data-anchor": anchor, "data-count": key }, h("b", {}, "0"), h("small", {}, small));
  const names = STATIONS.map((k) => word(`plate.${k}`, `Station ${k}`));
  const waits = STATIONS.map((k) => num(`badge.${k}`, String(k), "Waiting"));
  const orders = num("raw", "orders", "Orders waiting");
  const cards = h("span", { class: "floor-num floor-num-up", "data-anchor": "cards", "data-count": "free" }, h("b", {}, "0"), h("small", {}, "Free cards"));
  const shipped = num("shipped", "shipped", "Shipped", true);
  // 2 card's finished piles behind Stations 1 and 2, and each station's own free cards under kanban.
  const outs = [1, 2].map((k) => num(`out.${k}`, `out.${k}`, "Finished", true));
  // The flag over a machine that is down, or about to change, where the floating button used to be.
  const tags = STATIONS.map((k) => h("span", { class: "sim-tag", "data-anchor": `down.${k}`, "data-status": String(k), hidden: true }));
  const boxChips = STATIONS.map((k) => h("span", { class: "floor-chip", "data-box": String(k), hidden: true }));
  const rows = h("div", { class: "world-controls", "aria-hidden": "true" }, STATIONS.map((k) => h("div", { class: "station-row", "data-anchor": `plate.${k}` }, boxChips[k - 1]!)));
  labels.append(...names, ...waits, orders, cards, shipped, ...outs, ...tags);
  const described = h("p", { class: "visually-hidden" });
  stageEl.append(ticks, labels, rows, described);
  const head = boardHead(parts?.say ?? null);
  const root = h("div", { class: "sim-board" }, head.root, stageEl);

  const stage = new Stage(stageEl, {
    lite: host.lite,
    still: host.still,
    slow: host.slow,
    board: setupOf(first),
    // Two lines stack in short, wide boards, so they take the flatter side view and run across the board's width. A phone picks its own.
    view: host.view(),
    onPick: (t) => (t.kind === "machine" ? host.pick(t.station) : host.miss()),
    onMiss: () => host.miss(),
    onShippedShown: (n) => {
      shipped.querySelector("b")!.textContent = String(n);
    },
    // Every card is drawn once and travels where rounds give it time, CONWIP's from the post onto each new job too.
    liveCards: true,
    // The count over the post follows the post, so it goes up as each card lands in it.
    onCardsShown: () => {
      if (current) drawCardCounts(current);
    },
    // A kanban card landing back in its box counts as free from then on.
    onCardHome: () => {
      if (current) drawCardCounts(current);
    },
  });
  /** The line last drawn, so a card landing between rounds can update the counts. */
  let current: SimLine | null = null;
  /** Free cards in the post and in each station's tray, less those still flying home. */
  const drawCardCounts = (line: SimLine): void => {
    const total = line.releaseCards;
    if (planNext(line) === null && total !== null) {
      const free = Math.max(0, (line.freeCards ?? 0) - stage.cardsComing(stage.postCardBox()));
      cards.replaceChildren(h("b", {}, String(free), h("em", {}, ` of ${total}`)), h("small", {}, freeWords(line)));
    }
    STATIONS.forEach((k, i) => {
      const own = stationBoxes(line, k);
      const el = boxChips[i]!;
      el.hidden = own.length === 0;
      el.replaceChildren(
        ...(own.length > 0 ? [h("small", {}, "Free cards")] : []),
        ...own.map((b) =>
          h("span", { class: `card-chip card-${b.look}` }, h("i", { "aria-hidden": "true" }, cardMark(b.look, b.box)), h("b", {}, String(Math.max(0, b.free - stage.cardsComing(b.box)))), h("em", {}, ` of ${b.of}`)),
        ),
      );
    });
  };
  // Every machine can be clicked to take it down, so each one shows the pointer and its outline on hover.
  stage.setActionable(STATIONS.map((k) => `machine.${k}`));

  const put = (): Placed[] => {
    const anchors = stage.anchors();
    const placed: Placed[] = [];
    for (const el of stageEl.querySelectorAll<HTMLElement>("[data-anchor]")) {
      const a = anchors[el.dataset.anchor!];
      if (!a) continue;
      el.style.transform = `translate(${Math.round(a.x)}px, ${Math.round(a.y)}px)`;
      placed.push({ el, x: a.x, y: a.y });
    }
    return placed;
  };
  /**
   * A phone's words step aside from each other. A count still covering another word in a crowded
   * board drops its small print, so it needs less room, and a word that stepped far from what it
   * counts gets a short tick back to it.
   */
  const place = () => {
    stageEl.style.setProperty("--u", `${stage.unit().toFixed(2)}px`);
    for (const el of stageEl.querySelectorAll(".is-terse")) el.classList.remove("is-terse");
    let placed = put();
    if (!host.phone()) {
      ticks.replaceChildren();
      return;
    }
    const others = head.root.hidden ? null : head.root;
    const first = spread(placed, stageEl, others);
    let moved = first.moved;
    const tangled = first.tangled;
    const crowded = tangled.filter((el) => el.matches(".floor-num") && el.querySelector("small"));
    if (crowded.length > 0) {
      for (const el of crowded) el.classList.add("is-terse");
      placed = put();
      moved = spread(placed, stageEl, others).moved;
    }
    ticks.replaceChildren(
      ...moved
        .filter((m) => m.by > DRIFT)
        .map((m) => {
          // From the word's edge nearest its spot to the spot itself.
          const { x, y } = m.p;
          const b = m.box;
          const ex = Math.min(b.right, Math.max(b.left, x));
          const ey = Math.min(b.bottom, Math.max(b.top, y));
          return svg("line", { x1: String(Math.round(ex)), y1: String(Math.round(ey)), x2: String(Math.round(x)), y2: String(Math.round(y)) });
        }),
    );
  };
  stageEl.addEventListener("stagefit", place);

  return {
    root,
    draw(line, animate, name, cardsFly = true, roundMs) {
      current = line;
      stage.configure(setupOf(line));
      stage.show(viewOf(line), animate, cardsFly, roundMs);
      head.set(name, line.choice);
      const s = line.state;
      waits.forEach((el, i) => (el.querySelector("b")!.textContent = String(s.zones[`inbound.${i + 1}`]?.length ?? 0)));
      orders.querySelector("b")!.textContent = String(line.waiting);
      const total = line.releaseCards;
      const plan = planNext(line);
      // Push has no cards and no plan, so nothing stands over the post. Its title chip already says Push.
      cards.hidden = plan === null && total === null;
      if (plan !== null) cards.replaceChildren(h("b", {}, String(plan)), h("small", {}, "Planned next round"));
      else if (total !== null) drawCardCounts(line);
      // Only 2 card has finished piles before the last station.
      const piles = "outbound.1" in s.zones;
      outs.forEach((el, i) => {
        el.hidden = !piles;
        el.querySelector("b")!.textContent = String(s.zones[`outbound.${i + 1}`]?.length ?? 0);
      });
      drawCardCounts(line);
      STATIONS.forEach((k, i) => {
        const words = machineWords(line, k);
        const tag = tags[i]!;
        tag.hidden = words.tag === null;
        tag.textContent = (host.phone() ? words.short : words.tag) ?? "";
        tag.dataset.tone = words.tone ?? "";
        names[i]!.classList.toggle("is-selected", host.selected() === k);
        names[i]!.classList.toggle("is-held", line.holdStatus(k) === "held" || line.holdStatus(k) === "comingUp");
      });
      described.textContent = boardWords(line);
      root.dataset.floor = String(line.floor);
      root.dataset.shipped = String(s.shipped);
      root.dataset.method = line.choice.method;
      root.dataset.orders = String(s.ordersIn);
      place();
    },
    fit(m) {
      stage.setMargins(m);
    },
    view(v) {
      stage.setView(v);
    },
    destroy() {
      stage.destroy();
    },
  };
}

/** The flat board: the same floor hand play draws without WebGL, with a click on a machine opening its panel. */
function flatBoard(host: BoardHost, parts: BoardParts): BoardHandle {
  const floor: Floor = createFloor((k) => host.pick(k));
  const head = boardHead(parts?.say ?? null);
  const orders = h("p", { class: "sim-flat-orders" });
  const root = h("div", { class: "sim-board sim-board-flat" }, head.root, h("div", { class: "sim-flat-frame" }, floor.root, orders));
  return {
    root,
    draw(line, animate, name) {
      const plan = planNext(line);
      floor.render({
        state: line.state,
        active: 0,
        down: (k) => line.wasDown(k),
        downLeft: (k) => line.breakdownLeft(k),
        pending: () => 0,
        hold: (k) => line.holdStatus(k),
        totalCards: line.totalCards ?? 0,
        releaseBox: line.module.releaseBox,
        releaseCards: line.releaseCards ?? 0,
        cardLane: line.choice.method === "conwip",
        stationBoxes: (k) => stationBoxes(line, k).map((b) => ({ look: b.look, free: b.free, of: b.of })),
        plan: plan !== null ? `The plan brings in ${plan} next round` : line.module.releaseBox === null ? (line.choice.params.onArrival === 1 ? "Every order comes straight in" : "New jobs come in at the set pace") : undefined,
        focus: null,
        selected: host.selected(),
        animate,
      });
      head.set(name, line.choice);
      orders.textContent = `${plural(line.waiting, "order", "orders")} waiting to start. ${plural(line.state.shipped, "job", "jobs")} shipped.`;
      root.dataset.floor = String(line.floor);
      root.dataset.shipped = String(line.state.shipped);
      root.dataset.method = line.choice.method;
      root.dataset.orders = String(line.state.ordersIn);
    },
    fit() {},
    view() {},
    destroy() {
      floor.destroy();
    },
  };
}

/** What the board shows, in words, for a screen reader. */
function boardWords(line: SimLine): string {
  const s = line.state;
  const waiting = STATIONS.map((k) => `${s.zones[`inbound.${k}`]?.length ?? 0} waiting at Station ${k}`).join(", ");
  const down = STATIONS.filter((k) => line.wasDown(k)).map((k) => `Station ${k} is down`);
  return [`${methodName(line.choice.method)} line after round ${line.rounds}: ${plural(line.floor, "job", "jobs")} on the floor, ${waiting}`, ...down, `${plural(line.waiting, "order", "orders")} waiting to start, ${s.shipped} shipped.`].join(". ");
}

// ---------- The screen ----------

/**
 * Whether Summary is wanted open. It starts open, and a collapse lasts the visit: in this module for
 * a trip to another screen and back, and in sessionStorage for a reload, where the browser allows it.
 */
let summaryWanted = readSummary();

function readSummary(): boolean {
  try {
    return sessionStorage.getItem("sim-summary") !== "closed";
  } catch {
    return true;
  }
}

function saveSummary(open: boolean): void {
  summaryWanted = open;
  try {
    sessionStorage.setItem("sim-summary", open ? "open" : "closed");
  } catch {
    // Storage is off, so the choice lasts until the page reloads.
  }
}

export function simulateScreen(): Screen {
  const query = new URLSearchParams(location.search);
  const lite = query.get("quality") === "full" ? false : navigator.webdriver || query.get("quality") === "lite";
  const still = query.has("still");
  const slow = Math.max(1, Number(query.get("slow") ?? 1) || 1);
  const flat = query.has("flat") || !webglAvailable();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const phone = matchMedia(PHONE);
  const upright = matchMedia("(orientation: portrait)");

  const methods = simMethods();
  // One line starts on the first method. Line B starts on another, so Compare shows push against CONWIP straight away.
  const firstId = methods[0]!.id;
  const otherId = methods.find((m) => m.id !== firstId)?.id ?? firstId;
  const draft: Draft = { view: "one", lines: [defaultChoice(firstId), defaultChoice(otherId)], shared: { ...DEFAULT_SHARED } };
  /** The breakdown choice is Custom when the starting chance is none of the named ones, as the default is. */
  let breaksCustom = !BREAKDOWN_OPTIONS.some((o) => o.ppm === draft.shared.breakdownPpm);
  let customEvery = draft.shared.breakdownPpm > 0 ? breakdownEvery(draft.shared.breakdownPpm) : 50;
  let applied: Draft = clone(draft);
  let seed: number = SIM.seed;
  let lines: SimLine[] = [];
  let boards: BoardHandle[] = [];
  let running = false;
  let speed: Speed = SPEEDS[1];
  let timer = 0;
  let alive = true;
  let lastSentence = "";
  let keepers: SentenceKeeper[] = [];
  let noteUntil = 0;
  /** The machine whose panel is open. A machine taken down goes down on every line, so one panel serves both. */
  let selected: number | null = null;

  const host: BoardHost = {
    lite,
    still,
    slow,
    lineCount: () => lines.length,
    phone: () => phone.matches,
    view: () => boardView(),
    selected: () => selected,
    pick: (k) => select(k),
    miss: () => selected !== null && select(null),
  };

  // ---------- Top HUD ----------

  const titleSub = h("span", { class: "hud-goal sim-title-sub" });
  const roundNum = h("b", { class: "hud-num" }, "0");
  const roundBox = h("div", { class: "plate-hud hud-round sim-round", role: "status", "aria-live": "off" }, h("span", { class: "hud-eyebrow" }, "Round"), roundNum);
  const settingsBtn = h("button", { class: "plate-hud tool", type: "button", "data-settings": "", "aria-controls": "sim-drawer", "aria-expanded": "true", onclick: () => setDrawer(!drawerOpen, true) }, icon(ICONS.settings), h("span", {}, "Settings"));
  const homeLink = h("a", { class: "plate-hud tool", href: "#/" }, icon(ICONS.home), h("span", {}, "Home"));
  const summaryIcon = h("span", { class: "sim-chevron" });
  const summaryBtn = h("button", { class: "plate-hud tool", type: "button", "data-summary-toggle": "", "aria-controls": "sim-rail", "aria-expanded": "false", onclick: () => setSummary(root.dataset.summary !== "open", true) }, summaryIcon, h("span", {}, "Summary"));
  const hudRight = h("div", { class: "hud-right" }, h("div", { class: "hud-tools" }, summaryBtn, settingsBtn, homeLink));
  const hudTop = h(
    "header",
    { class: "hud-top" },
    h("div", { class: "plate-hud hud-level sim-title" }, h("div", { class: "hud-level-text" }, h("h1", { class: "hud-title", tabindex: "-1" }, "Run a simulation"), titleSub)),
    roundBox,
    hudRight,
  );

  // ---------- The dock ----------

  const playBtn = h("button", { class: "end-turn is-ready sim-play", type: "button", "data-run": "play", onclick: () => setRunning(!running) });
  const stepBtn = h("button", { class: "end-turn auto-turn", type: "button", "data-run": "step", onclick: () => oneRound() }, icon(ICONS.step, true), h("span", { class: "sim-dock-label" }, "One round"), h("kbd", { "aria-label": "Right arrow" }, "→"));
  const resetBtn = h("button", { class: "end-turn auto-turn", type: "button", "data-run": "reset", onclick: () => reset() }, icon(ICONS.reset), h("span", { class: "sim-dock-label" }, "Reset"));
  const speedSeg = h(
    "div",
    { class: "seg seg-sm sim-speed-seg", role: "radiogroup", "aria-label": "Speed" },
    SPEEDS.map((s) => {
      const input = h("input", { type: "radio", name: "sim-speed", value: s.id, checked: s.id === speed.id });
      input.addEventListener("change", () => {
        speed = s;
        if (running) schedule();
      });
      return h("label", {}, input, s.label);
    }),
  );
  const dock = h(
    "div",
    { class: "plate-hud dock sim-dock", role: "group", "aria-label": "Run the line" },
    playBtn,
    stepBtn,
    resetBtn,
    h("span", { class: "dock-rule", "aria-hidden": "true" }),
    h("div", { class: "sim-speed" }, h("span", { class: "hud-eyebrow", "aria-hidden": "true" }, "Speed"), speedSeg),
  );

  // ---------- Setup ----------

  const setup = h("form", { class: "sim-setup", "aria-label": "Settings", onsubmit: (e: Event) => e.preventDefault() });
  const restartNote = h("div", { class: "sim-restart", hidden: true, role: "status" });
  const sharedNote = h("p", { class: "sim-shared-note small", role: "status" });
  const capacityNote = h("p", { class: "small muted" });
  const capacityFlag = h("p", { class: "andon andon-amber sim-flag", hidden: true });

  const fill = (input: HTMLInputElement) => input.style.setProperty("--fill", `${((Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100}%`);

  function lever(opts: { id: string; label: string; value: number; min: number; max: number; step: number; show: (v: number) => string; hint?: string | null; onInput(v: number): void; disabled?: boolean }): HTMLElement {
    const out = h("output", { for: opts.id }, opts.show(opts.value));
    const input = h("input", { type: "range", id: opts.id, min: opts.min, max: opts.max, step: opts.step, value: opts.value, "aria-describedby": opts.hint ? `${opts.id}-hint` : null, disabled: opts.disabled ?? false });
    input.setAttribute("aria-valuetext", opts.show(opts.value));
    fill(input);
    input.addEventListener("input", () => {
      const v = Number(input.value);
      out.textContent = opts.show(v);
      input.setAttribute("aria-valuetext", opts.show(v));
      fill(input);
      opts.onInput(v);
    });
    return h(
      "div",
      { class: `lever${opts.disabled ? " is-off" : ""}` },
      h("div", { class: "lever-head" }, h("label", { for: opts.id }, opts.label), out),
      h("div", { class: "range-wrap" }, input),
      opts.hint ? h("p", { class: "hint small muted", id: `${opts.id}-hint` }, opts.hint) : null,
    );
  }

  function paramControls(index: number, box: HTMLElement): void {
    const choice = draft.lines[index as 0 | 1];
    const module = moduleFor(choice.method);
    const nodes: Node[] = [];
    const how = methodHow(choice.method);
    if (how) nodes.push(h("p", { class: "small muted sim-how" }, how));
    for (const spec of module.params) nodes.push(...paramControl(index, spec));
    box.replaceChildren(...nodes);
  }

  function paramControl(index: number, spec: ParamSpec): HTMLElement[] {
    const choice = draft.lines[index as 0 | 1];
    const words = paramWords(choice.method, spec);
    const id = `p${index}-${spec.id}`;
    const inPlay = paramInPlay(choice.method, spec.id, choice.params);
    const set = (value: number | number[], redraw: boolean) => {
      choice.params = { ...choice.params, [spec.id]: value };
      if (redraw) paramControls(index, setup.querySelector<HTMLElement>(`[data-params="${index}"]`)!);
      lineChanged();
    };
    if (words.toggle) {
      const input = h("input", { type: "checkbox", id, checked: choice.params[spec.id] === 1 });
      input.addEventListener("change", () => {
        set(input.checked ? 1 : 0, true);
        setup.querySelector<HTMLInputElement>(`#${id}`)?.focus();
      });
      return [h("div", { class: "sim-check" }, h("label", {}, input, h("span", {}, words.label)), words.hint ? h("p", { class: "hint small muted" }, words.hint) : null)];
    }
    const show = (v: number) => (spec.unit === "ppm" ? valueWords(spec, Math.round(v * PPM)) : valueWords(spec, v));
    const scale = spec.unit === "ppm" ? PPM : 1;
    if (spec.shape !== "one") return [countField(index, spec, words, set)];
    const value = Number(choice.params[spec.id] ?? spec.slide);
    return [
      lever({
        id,
        label: words.label,
        value: value / scale,
        min: words.min / scale,
        max: words.max / scale,
        step: words.step / scale,
        show,
        hint: inPlay ? words.hint : "Not in play while every order goes straight in.",
        disabled: !inPlay,
        onInput: (x) => set(Math.round(x * scale), false),
      }),
    ];
  }

  /**
   * A list param, one small number box per entry with its name above: a loop's or a station's
   * cards, or a plan's rounds. Each box takes whole numbers in the param's range, and a value out
   * of range snaps back to the nearest one it allows when the box loses focus.
   */
  function countField(index: number, spec: ParamSpec, words: ReturnType<typeof paramWords>, set: (value: number[], redraw: boolean) => void): HTMLElement {
    const choice = draft.lines[index as 0 | 1];
    const names = cellNames(choice.method, spec);
    const look = cellLook(choice.method, spec);
    const current = choice.params[spec.id];
    const values = Array.isArray(current) && current.length === names.length ? current.slice() : names.map((_, i) => (Array.isArray(spec.slide) ? (spec.slide[i] ?? spec.min) : Number(spec.slide)));
    const id = `p${index}-${spec.id}`;
    const clamp = (n: number) => Math.min(words.max, Math.max(words.min, Math.round(n)));
    const cells = names.map((name, i) => {
      const input = h("input", { type: "number", id: `${id}-${i}`, min: words.min, max: words.max, step: 1, value: values[i], inputmode: "numeric", "aria-label": `${words.label}, ${name}` });
      input.addEventListener("input", () => {
        const n = Number(input.value);
        if (input.value === "" || !Number.isInteger(n) || n < words.min || n > words.max || n === values[i]) return;
        values[i] = n;
        set(values.slice(), false);
      });
      input.addEventListener("change", () => {
        const n = Number(input.value);
        const fixed = input.value === "" || !Number.isFinite(n) ? values[i]! : clamp(n);
        input.value = String(fixed);
        if (fixed !== values[i]) {
          values[i] = fixed;
          set(values.slice(), false);
        }
      });
      return h("label", { class: "sim-count" }, h("span", { class: "sim-count-name", "aria-hidden": "true" }, name), input);
    });
    const head = h(
      "legend",
      { class: "sim-counts-label" },
      look ? h("i", { class: `card-mark card-${look}`, "aria-hidden": "true" }, look) : null,
      words.label,
    );
    return h(
      "fieldset",
      { class: "sim-counts", "data-count-param": spec.id, "aria-describedby": words.hint ? `${id}-hint` : null },
      head,
      h("div", { class: "sim-count-row", style: `--cells: ${Math.min(names.length, 4)}` }, cells),
      words.hint ? h("p", { class: "hint small muted", id: `${id}-hint` }, words.hint) : null,
    );
  }

  function methodPicker(index: number): HTMLElement {
    const choice = draft.lines[index as 0 | 1];
    const params = h("div", { class: "stack-tight", "data-params": String(index) });
    const seg = h(
      "div",
      { class: "seg sim-methods", role: "radiogroup", "aria-label": draft.view === "compare" ? `How ${LINE_NAMES[index]} runs` : "How the line runs" },
      methods.map((m) => {
        const style = methodStyle(m.id);
        const input = h("input", { type: "radio", name: `sim-method-${index}`, value: m.id, checked: m.id === choice.method });
        input.addEventListener("change", () => {
          draft.lines[index as 0 | 1] = defaultChoice(m.id);
          paramControls(index, params);
          lineChanged();
        });
        return h("label", {}, input, h("i", { class: `marker marker-${style.hue}`, "aria-hidden": "true" }), methodName(m.id));
      }),
    );
    paramControls(index, params);
    return h(
      "fieldset",
      { class: "sim-line-set", "data-line-setup": String(index) },
      h("legend", { class: "sim-legend" }, draft.view === "compare" ? LINE_NAMES[index] : "How the line runs"),
      seg,
      params,
    );
  }

  function renderSetup(): void {
    const viewSeg = h(
      "div",
      { class: "seg sim-view", role: "radiogroup", "aria-label": "What to show" },
      (
        [
          ["one", "One line"],
          ["compare", "Two lines"],
        ] as const
      ).map(([value, label]) => {
        const input = h("input", { type: "radio", name: "sim-view", value, checked: draft.view === value });
        input.addEventListener("change", () => switchView(value));
        return h("label", {}, input, label);
      }),
    );
    const s = draft.shared;
    const orders = lever({
      id: "sim-orders",
      label: "How fast orders come in",
      value: s.ordersPpm / PPM,
      min: SIM.ordersMinPpm / PPM,
      max: SIM.ordersMaxPpm / PPM,
      step: SIM.ordersStepPpm / PPM,
      show: (v) => `${v.toFixed(2)} a round`,
      hint: "Orders arrive at random, at this rate on average.",
      onInput: (v) => {
        draft.shared = { ...draft.shared, ordersPpm: Math.round(v * PPM) };
        sharedChanged();
      },
    });
    // Custom keeps its own number, so switching to Never and back brings the same one back.
    const breaksChoice = () => (breaksCustom ? "custom" : (BREAKDOWN_OPTIONS.find((o) => o.ppm === draft.shared.breakdownPpm)?.id ?? "custom"));
    const setBreaks = (ppm: number) => {
      draft.shared = { ...draft.shared, breakdownPpm: ppm };
      sharedChanged();
      lengthBox.replaceChildren(lengthLever());
      breaksHint.textContent = breaksWords();
      everyRow.hidden = !breaksCustom;
    };
    const breakdownSeg = h(
      "div",
      { class: "seg", role: "radiogroup", "aria-labelledby": "sim-breaks-label" },
      [
        ...BREAKDOWN_OPTIONS.map((o) => {
          const input = h("input", { type: "radio", name: "sim-breaks", value: o.id, checked: breaksChoice() === o.id, "aria-label": o.ppm > 0 ? `${o.label}, ${o.words}` : o.label });
          input.addEventListener("change", () => {
            breaksCustom = false;
            setBreaks(o.ppm);
          });
          return h("label", {}, input, o.label);
        }),
        (() => {
          const input = h("input", { type: "radio", name: "sim-breaks", value: "custom", checked: breaksChoice() === "custom", "aria-label": "Custom, pick how many rounds between breakdowns" });
          input.addEventListener("change", () => {
            breaksCustom = true;
            setBreaks(breakdownPpmEvery(customEvery));
            everyInput.focus();
          });
          return h("label", {}, input, "Custom");
        })(),
      ],
    );
    const clampEvery = (n: number) => Math.min(SIM.breakdownEveryMax, Math.max(SIM.breakdownEveryMin, Math.round(n)));
    const everyInput = h("input", { type: "number", id: "sim-every", min: SIM.breakdownEveryMin, max: SIM.breakdownEveryMax, step: 1, value: customEvery, inputmode: "numeric", "aria-describedby": "sim-every-range" });
    everyInput.addEventListener("input", () => {
      const n = Number(everyInput.value);
      if (everyInput.value === "" || !Number.isInteger(n) || n < SIM.breakdownEveryMin || n > SIM.breakdownEveryMax || n === customEvery) return;
      customEvery = n;
      setBreaks(breakdownPpmEvery(n));
    });
    everyInput.addEventListener("change", () => {
      const n = Number(everyInput.value);
      const fixed = everyInput.value === "" || !Number.isFinite(n) ? customEvery : clampEvery(n);
      if (fixed !== customEvery) {
        customEvery = fixed;
        setBreaks(breakdownPpmEvery(fixed));
      }
      everyInput.value = String(fixed);
    });
    const everyRow = h(
      "div",
      { class: "sim-every", "data-breaks-custom": "" },
      h("label", { for: "sim-every" }, "Once every"),
      everyInput,
      h("span", { "aria-hidden": "true" }, "rounds"),
      h("span", { class: "small muted", id: "sim-every-range" }, `${SIM.breakdownEveryMin} to ${SIM.breakdownEveryMax.toLocaleString("en-US")}`),
    );
    everyRow.hidden = !breaksCustom;
    const breaksWords = () => {
      if (draft.shared.breakdownPpm === 0) return "No machine breaks down by itself. You can still take one down.";
      const o = BREAKDOWN_OPTIONS.find((x) => x.ppm === draft.shared.breakdownPpm);
      return `Each machine breaks down ${!breaksCustom && o ? o.words : `about once every ${breakdownEvery(draft.shared.breakdownPpm)} rounds`}.`;
    };
    const breaksHint = h("p", { class: "hint small muted" }, breaksWords());
    const lengthLever = () =>
      lever({
        id: "sim-length",
        label: "How long a breakdown lasts",
        value: draft.shared.breakdownRounds,
        min: SIM.breakdownRoundsMin,
        max: SIM.breakdownRoundsMax,
        step: 1,
        show: (v) => plural(v, "round", "rounds"),
        disabled: draft.shared.breakdownPpm === 0,
        onInput: (v) => {
          draft.shared = { ...draft.shared, breakdownRounds: v };
          sharedChanged();
        },
      });
    const lengthBox = h("div", {}, lengthLever());
    const parts: (Node | null)[] = [
      h(
        "fieldset",
        { class: "sim-line-set" },
        h("legend", { class: "sim-legend" }, "What to show"),
        viewSeg,
        draft.view === "compare" ? h("p", { class: "small muted sim-view-hint" }, "Both lines get the same orders and the same breakdowns, so any difference comes from how they run. A machine you take down goes down on both lines.") : null,
      ),
      methodPicker(0),
      draft.view === "compare" ? methodPicker(1) : null,
      restartNote,
      h(
        "fieldset",
        { class: "sim-line-set" },
        h("legend", { class: "sim-legend" }, "Orders and breakdowns"),
        orders,
        capacityNote,
        capacityFlag,
        h("div", { class: "field" }, h("span", { class: "field-label", id: "sim-breaks-label" }, "How often a machine breaks down"), breakdownSeg, everyRow, breaksHint),
        lengthBox,
        sharedNote,
      ),
      h(
        "div",
        { class: "sim-luck" },
        h("p", { class: "small muted" }, "Reset replays the same luck, so a demo plays out the same way twice."),
        h("button", { class: "btn btn-sm", type: "button", "data-luck": "", onclick: () => newLuck() }, "Try different luck"),
      ),
    ];
    setup.replaceChildren(...parts.filter((p): p is Node => p !== null));
    updateCapacity();
    updateRestartNote();
  }

  function updateCapacity(): void {
    const capacity = lineCapacity(draft.shared);
    capacityNote.textContent = `The line can finish about ${capacity.toFixed(2)} jobs a round${draft.shared.breakdownPpm > 0 ? " with these breakdowns" : ""}.`;
    capacityFlag.hidden = draft.shared.ordersPpm / PPM < capacity;
    capacityFlag.textContent = "Orders come in at least as fast as the line can finish them, so work piles up somewhere.";
  }

  /**
   * On a phone the round reads in the dock beside the speed, like the time on a player's controls,
   * since the top bar has room only for the title and the tools. Anywhere else it floats over the line.
   */
  function placeRound(): void {
    if (phone.matches) {
      if (roundBox.parentElement !== dock) dock.prepend(roundBox);
    } else if (roundBox.parentElement !== hudTop) hudTop.insertBefore(roundBox, hudRight);
  }

  // ---------- The settings drawer ----------

  /**
   * Open when the screen first loads on a big screen, so a first time user sees the choices before
   * pressing Play. On a phone the sheet would cover the line, so the line shows first, ready to play
   * on the default settings, with Settings one tap away in the top bar.
   */
  let drawerOpen = !phone.matches;
  /** Whether the Summary sheet is open on a phone. It starts shut and never opens by itself when Settings close. */
  let phoneSummary = false;
  const drawerTitle = h("h2", { class: "sim-drawer-title", id: "sim-drawer-h", tabindex: "-1" }, "Settings");
  const drawerBody = h("div", { class: "sim-drawer-body" }, setup);
  const drawer = h(
    "aside",
    { class: "plate-hud sim-drawer", id: "sim-drawer", "aria-labelledby": "sim-drawer-h", "data-settings-drawer": "" },
    h(
      "div",
      { class: "sim-drawer-head" },
      h("div", { class: "sim-drawer-text" }, drawerTitle, h("p", { class: "sim-drawer-lede" }, "Pick how the line runs and press Play. The line runs by itself, so the class can watch where work piles up.")),
      h("button", { class: "machine-panel-close", type: "button", "aria-label": "Close settings", "data-drawer-close": "", onclick: () => setDrawer(false, true) }, "×"),
    ),
    drawerBody,
  );
  /** The fade at the drawer's foot goes once the last setting is in view. */
  const drawerEnd = () => drawer.classList.toggle("is-end", drawerBody.scrollTop + drawerBody.clientHeight >= drawerBody.scrollHeight - 4);
  drawerBody.addEventListener("scroll", drawerEnd, { passive: true });

  function setDrawer(open: boolean, focus = false): void {
    // A phone shows one thing over the line at a time, so a sheet closes the machine panel.
    if (open && phone.matches && selected !== null) select(null);
    drawerOpen = open;
    // A phone shows one sheet at a time, so Settings take Summary's place rather than wait behind it.
    if (open) phoneSummary = false;
    root.dataset.drawer = open ? "open" : "closed";
    drawer.inert = !open;
    settingsBtn.setAttribute("aria-expanded", String(open));
    layoutSide();
    if (focus) (open ? drawerTitle : settingsBtn).focus({ preventScroll: true });
  }

  /** Opens or collapses Summary. Settings and Summary share the right column, so opening Summary closes Settings. */
  function setSummary(open: boolean, focus = false): void {
    if (phone.matches) {
      if (open && selected !== null) select(null);
      phoneSummary = open;
    } else saveSummary(open);
    if (open && drawerOpen) setDrawer(false);
    else layoutSide();
    if (focus) (open ? railTitle : summaryBtn).focus({ preventScroll: true });
  }

  /**
   * Shows Summary when it is wanted and Settings is shut, and tells the frame whether the right column
   * is taken. While it is, the line, the round and the dock centre on the space left of it. Otherwise
   * they take the full width.
   */
  function layoutSide(): void {
    const shown = (phone.matches ? phoneSummary : summaryWanted) && !drawerOpen;
    const opening = shown && root.dataset.summary !== "open";
    root.dataset.summary = shown ? "open" : "closed";
    // On a phone the sheet opens at its first reading, not wherever it was last left.
    if (opening && phone.matches) railBody.scrollTop = 0;
    // On a big screen the charts take their share of the rail as it opens, not a frame later, so it never shows scrolling.
    if (opening && !phone.matches) fitCharts();
    root.dataset.side = shown || drawerOpen ? "open" : "closed";
    rail.inert = !shown;
    summaryBtn.setAttribute("aria-expanded", String(shown));
    summaryBtn.setAttribute("aria-label", shown ? "Summary, collapse" : "Summary, open");
    summaryIcon.replaceChildren(icon(phone.matches ? ICONS.chart : shown ? ICONS.closes : ICONS.opens));
    // Held sideways Settings take the window's full height, so the dock squeezes left of them.
    root.dataset.sheet = drawerOpen ? "settings" : shown ? "summary" : "none";
    reframe();
  }

  // ---------- Boards, the rail and the sentence ----------

  const boardsEl = h("div", { class: "sim-boards" });
  // Summary: the live numbers, in a panel that slides over the right column like Settings and collapses to its handle.
  const railTitle = h("h2", { class: "sim-drawer-title", id: "sim-rail-h", tabindex: "-1" }, "Summary");
  const railBody = h("div", { class: "sim-rail-body" });
  /**
   * The charts plot the whole run, or only the recent rounds, so a long run's last rounds are not
   * squeezed into a blur. The choice shows once a run is longer than the recent rounds, since before
   * that the two look the same, and a new run starts on the whole run again.
   */
  let recent = false;
  // Each choice is named by its own words, so a screen reader says it once. The words a narrow head leaves off, such as
  // "rounds", stay for screen readers, so the name is whole at every width.
  const RANGES = [
    { id: "all", shown: "Whole", narrow: " run", hidden: "" },
    { id: "recent", shown: `Last ${SIM.recentRounds}`, narrow: "", hidden: " rounds" },
  ] as const;
  const rangeInputs = RANGES.map((r) => {
    const input = h("input", { type: "radio", name: "sim-range", value: r.id, checked: r.id === "all" });
    input.addEventListener("change", () => {
      if (!input.checked) return;
      recent = r.id === "recent";
      updateNumbers();
    });
    return input;
  });
  const rangeSeg = h(
    "div",
    { class: "seg sim-range", role: "radiogroup", "aria-label": "Rounds the charts show", "data-range": "", hidden: true },
    // The words sit in one span, so the label's flex gap never opens between "Whole" and "run".
    RANGES.map((r, i) =>
      h("label", {}, rangeInputs[i]!, h("span", {}, r.shown, r.narrow ? h("span", { class: "sim-range-more" }, r.narrow) : null, r.hidden ? h("span", { class: "visually-hidden" }, r.hidden) : null)),
    ),
  );
  function wholeRun(): void {
    recent = false;
    rangeInputs.forEach((input, i) => (input.checked = RANGES[i]!.id === "all"));
  }
  const rail = h(
    "section",
    { class: "plate-hud sim-rail", id: "sim-rail", "aria-labelledby": "sim-rail-h" },
    h("div", { class: "sim-rail-head" }, railTitle, rangeSeg, h("button", { class: "machine-panel-close", type: "button", "aria-label": "Collapse summary", "data-summary-close": "", onclick: () => setSummary(false, true) }, "×")),
    railBody,
  );
  // On a phone a chart's table opens below the sheet's fold, so the sheet scrolls it into view.
  railBody.addEventListener(
    "toggle",
    (event) => {
      const opened = event.target;
      if (!phone.matches || !(opened instanceof HTMLDetailsElement) || !opened.open) return;
      requestAnimationFrame(() => {
        const view = railBody.getBoundingClientRect();
        const box = opened.getBoundingClientRect();
        const by = Math.min(box.bottom - view.bottom + 8, box.top - view.top - 8);
        if (by > 0) railBody.scrollBy({ top: by, behavior: reduced ? "auto" : "smooth" });
      });
    },
    true,
  );
  const sayEl = h("div", { class: "sim-say" });
  let sentenceEls: HTMLElement[] = [];

  type Tile = { key: string; root: HTMLElement; figures: HTMLElement[]; sub: HTMLElement; chart: LiveHandle };
  let tiles: Tile[] = [];

  function seriesFor(): LiveSeries[] {
    return lines.map((line, i) => {
      const style = methodStyle(line.choice.method);
      // Two lines that would draw alike, such as push against push or 1 card against 2 card kanban, which share a
      // colour and a mark: the second line goes dotted with a hollow mark, so the two can be told apart. Its time from
      // order, a hairline, takes long thin dashes for the same reason, which its weight keeps clear of the dotted line.
      const same = i > 0 && methodStyle(lines[0]!.choice.method).hue === style.hue;
      return {
        name: choiceSummary(line.choice),
        short: lines.length > 1 ? `${LINE_NAMES[i]}, ${methodName(line.choice.method)}` : methodName(line.choice.method),
        hue: style.hue,
        dash: same ? [3, 4] : style.dash,
        marker: style.marker,
        hollow: same,
        secondDash: same ? [7, 3] : undefined,
      };
    });
  }

  /** A line's chip over its figure. A line drawn with a hollow mark wears the same hollow mark here, so the chip is the chart's key. */
  function lineChip(choice: LineChoice, i: number, look: LiveSeries): HTMLElement {
    const c = chip(choice, LINE_NAMES[i]);
    if (look.hollow) c.querySelector(".marker")?.replaceWith(markerIcon(look.marker, true));
    return c;
  }

  function buildNumbers(): void {
    for (const t of tiles) t.chart.destroy();
    // read is a value as the hover readout says it. The readout covers the tile's heading, so each value carries its unit,
    // and the last chart, a pair, reads both of its tile's times.
    const specs: { key: string; title: string; unit: string; format: (y: number) => string; read: (y: number) => string; pair?: boolean }[] = [
      { key: "shipped", title: "Jobs shipped each round", unit: `average, last ${SIM.window} rounds`, format: (y) => y.toFixed(2), read: (y) => `${y.toFixed(2)} a round` },
      { key: "floor", title: "Jobs on the floor", unit: "right now", format: (y) => String(Math.round(y)), read: (y) => plural(Math.round(y), "job", "jobs") },
      { key: "cycle", title: "How long a job takes", unit: `average, last ${SIM.window} rounds`, format: (y) => y.toFixed(1), read: (y) => `${y.toFixed(1)} rounds`, pair: true },
    ];
    const series = seriesFor();
    const two = lines.length > 1;
    tiles = specs.map((spec) => {
      const figures = lines.map((line, i) =>
        h(
          "div",
          { class: "sim-figure", "data-figure": `${spec.key}.${i}` },
          // The chip names the line and wears its method's colour and mark, which the lane's own chip spells out.
          two ? lineChip(line.choice, i, series[i]!) : null,
          spec.key === "cycle"
            ? h(
                "div",
                { class: "sim-pair" },
                // Each caption stands over its number, short enough to sit on one row level with the other, since the note
                // under the figures says what the gap is. Each leads with its line as the chart draws it, the line's own look
                // for the floor and a hairline over a shade for from order, so the captions are the chart's key.
                h("div", { class: "sim-pair-item" }, h("span", { class: "sim-caption" }, liveKey(series[i]!), h("span", {}, "On the floor")), h("b", { class: "sim-big" }, "0")),
                h("div", { class: "sim-pair-item" }, h("span", { class: "sim-caption" }, liveKey(series[i]!, true), h("span", {}, "From order")), h("b", { class: "sim-big sim-big-order" }, "0")),
              )
            : h("b", { class: "sim-big" }, "0"),
        ),
      );
      const sub = h("p", { class: "sim-sub" });
      const chart = liveChart({
        id: `sim-chart-${spec.key}`,
        title: spec.title,
        unit: spec.unit,
        description:
          `${spec.title} by round, ${spec.unit}, for ${series.map((s) => s.name).join(" and ")}.` +
          (spec.pair
            ? " The line with marks is the time on the floor. The thin line over it is the time from order, and the shade between them is the wait outside. A thin line that runs past the top shows a row of small marks over the chart."
            : ""),
        yFormat: spec.format,
        readFormat: spec.read,
        pair: spec.pair
          ? [
              { note: "on the floor", head: "On the floor" },
              { note: "from order", head: "From order" },
            ]
          : undefined,
        // One label style on every chart: the baseline and one round number near the top, with no trailing zeros.
        yTick: (y: number) => String(Number(y.toPrecision(2))),
        yEnds: true,
        series,
        height: chartHeight(),
      });
      const header = h("h2", { class: "sim-tile-title" }, h("span", {}, spec.title), h("span", { class: "unit" }, spec.unit));
      return { key: spec.key, figures, sub, chart, root: h("div", { class: "sim-tile plate-hud", "data-number": spec.key }, header, h("div", { class: "sim-figures" }, figures), sub, chart.root) };
    });
    railBody.replaceChildren(...tiles.map((t) => t.root));
    // On a phone the sheet starts again at its first reading when the view changes under it.
    if (phone.matches) railBody.scrollTop = 0;
    builtHeight = chartHeight();
    lastLayout = "";
    tileSizes.disconnect();
    tileSizes.observe(railBody);
    for (const t of tiles) tileSizes.observe(t.root);
    fitCharts();
  }

  /**
   * Chart heights on a big screen, axes included. At 60 the plot is 32 pixels tall, about the least that
   * two readings of two lines can be told apart in, so the notes give way below that. Under 44 there is
   * hardly a plot left, so the rail scrolls instead, which only a window far shorter than a laptop's needs.
   */
  const CHART_READABLE = 60;
  const CHART_FLOOR = 44;

  /**
   * A phone's charts: taller on a window of 860 pixels or more. Its sheet scrolls, so they keep this
   * height, and two lines get 64 at least, which leaves a 36 pixel plot for the time chart's four lines.
   */
  let builtHeight = 0;
  const chartHeight = () => (lines.length > 1 ? (innerHeight >= 860 ? 72 : 64) : innerHeight >= 860 ? 96 : 72);

  /**
   * On a big screen the charts share the rail's spare height, so the rail fills its column and never
   * scrolls: each the same height, no taller than 96 pixels, and no shorter than a line stays readable
   * at. On a short window, such as a 720 pixel projector, that floor would push the rail past the
   * window, so the notes under the first two readings give way, whose counts the board shows too, then
   * the tiles pack closer, and with two lines the time tile's chips go, since its captions wear the
   * same marks. The note under the times always stays, since it says what the gap between them is. An
   * open table is left out of the sums, so opening one never shrinks the charts.
   */
  function fitCharts(): void {
    cancelAnimationFrame(fitFrame);
    if (tiles.length === 0) return;
    if (phone.matches) {
      delete rail.dataset.tight;
      for (const t of tiles) t.chart.setHeight(chartHeight());
      coverHeads();
      return;
    }
    // A collapsed rail has no height to share, so the charts keep their last share until it opens again.
    const view = railBody.clientHeight;
    if (view === 0) return;
    const most = 96;
    let share = 0;
    for (const level of [0, 1, 2]) {
      if (level === 0) delete rail.dataset.tight;
      else rail.dataset.tight = String(level);
      // Heights to the fraction of a pixel, rounded up, so a share that fits on paper never overflows by one.
      const fixed = Math.ceil(tiles.reduce((sum, t) => sum + t.root.getBoundingClientRect().height - t.chart.root.getBoundingClientRect().height, 0));
      share = Math.floor((view - fixed) / tiles.length);
      if (share >= CHART_READABLE) break;
    }
    // With every note gone the charts take what is left, down to a floor under which the rail scrolls instead.
    const each = Math.max(CHART_FLOOR, Math.min(most, share));
    for (const t of tiles) t.chart.setHeight(each);
    coverHeads();
  }

  /**
   * Tells each chart where its readout may end: halfway across each clear space between the tile's rows
   * of words, so the readout's edge never cuts through a caption, a figure or a chip. A caption and its
   * figure count as one row. On a phone the readout stands just over the chart, where the finger is, and
   * grows up from there, since the tile's heading may be scrolled out of the sheet.
   */
  function coverHeads(): void {
    for (const t of tiles) {
      const top = t.root.getBoundingClientRect().top;
      const box = t.chart.root.querySelector(".chart-box");
      if (!box || t.root.offsetHeight === 0) {
        t.chart.setReadoutSpots(null);
        continue;
      }
      const rows = [...t.root.querySelectorAll<HTMLElement>(".sim-tile-title, .sim-figure > .chip, .sim-figure > .sim-big, .sim-pair-item, .sim-sub")]
        .filter((e) => e.getClientRects().length > 0)
        .map((e) => e.getBoundingClientRect())
        .map((r) => [r.top - top, r.bottom - top] as [number, number])
        .sort((a, b) => a[0] - b[0]);
      // Rows side by side, such as the two lines' figures, merge into one band.
      const bands: [number, number][] = [];
      for (const [a, b] of rows) {
        const last = bands[bands.length - 1];
        if (last && a < last[1] + 0.5) last[1] = Math.max(last[1], b);
        else bands.push([a, b]);
      }
      const chartTop = box.getBoundingClientRect().top - top;
      const gaps = [0, ...bands.map(([, b], i) => (b + (bands[i + 1]?.[0] ?? chartTop)) / 2)];
      t.chart.setReadoutSpots({ gaps: gaps.map((g) => Math.round(g * 2) / 2), anchor: phone.matches ? "bottom" : "top" });
    }
  }

  /** A tile changes height as its figures and note change, so the charts share the room again on the next frame, outside the observer's own pass. */
  let fitFrame = 0;
  const tileSizes = new ResizeObserver(() => {
    cancelAnimationFrame(fitFrame);
    fitFrame = requestAnimationFrame(fitCharts);
  });

  /** On a phone a compare board's head grows as its sentence wraps, and the line below it moves down to stay clear. */
  const heads = new ResizeObserver(() => {
    if (phone.matches && lines.length > 1) fitBoards();
  });

  function ensureBoards(): void {
    if (boards.length === lines.length) return;
    for (const b of boards) b.destroy();
    // One line's sentence sits over the dock. In compare each line's sentence sits in its own board's head.
    const two = lines.length > 1;
    sentenceEls = lines.map(() => h("span", { class: "sim-sentence-text" }));
    const sentences = sentenceEls.map((text, i) => h("p", { class: two ? "sim-sentence sim-sentence-head" : "plate-hud sim-sentence", "data-sentence": String(i), "aria-live": "polite" }, text));
    const parts = (i: number): BoardParts => (two ? { say: sentences[i]! } : null);
    boards = lines.map((line, i) => (flat ? flatBoard(host, parts(i)) : stageBoard(host, line, parts(i))));
    boardsEl.replaceChildren(...boards.map((b) => h("div", { class: "sim-lane" }, b.root)));
    boardsEl.dataset.count = String(boards.length);
    heads.disconnect();
    for (const b of boards) {
      const head = b.root.querySelector(".sim-board-head");
      if (head) heads.observe(head);
    }
    sayEl.replaceChildren(...(two ? [] : sentences));
    fitBoards();
  }

  /**
   * Where the line stands. One line fills the window like hand play and keeps clear of the HUD, the
   * rail and the dock with the sentence over it. In compare each line has its own full width band
   * and a side view, and the top margin is a strip for the board's head and its numbers.
   */
  function margins(): Margins {
    if (phone.matches) return phoneMargins();
    if (lines.length > 1) return { top: 56, bottom: 6, left: 0, right: 0 };
    const top = hudTop.getBoundingClientRect().bottom;
    const dockTop = dock.getBoundingClientRect().top;
    // Before the screen is on the page nothing has a size yet, so the line takes hand play's margins until it does.
    if (!dockTop) return { top: 108, bottom: 160, left: 28, right: 380 };
    // The right column is as wide as whichever of Summary or Settings fills it. Offset widths ignore the slide.
    const right = root.dataset.side === "open" ? Math.max(rail.offsetWidth, drawer.offsetWidth) + 24 + 28 : 28;
    return { top: top + 20, bottom: innerHeight - dockTop + 64, left: 28, right };
  }

  /**
   * On a phone the grid gives the boards their own band between the top bar and the dock, so the
   * margins only keep the floor's words inside it. Each compare board keeps clear of its head, and
   * held sideways a sheet on the right pushes the line into the space left of it.
   */
  function phoneMargins(): Margins {
    if (lines.length > 1) {
      const head = Math.max(0, ...boards.map((b) => b.root.querySelector<HTMLElement>(".sim-board-head")?.offsetHeight ?? 0));
      // Upright with Summary open the floor's words wait, so the line needs no room for them.
      if (upright.matches && root.dataset.summary === "open") return { top: head + 10, bottom: 4, left: 8, right: 8 };
      // The counts hang under the racks in the three quarter view, so the band keeps room for them below the line. Held
      // upright the shipped count stands beside the truck, clear of it, so the band keeps room for it on the right too.
      return { top: head + 14, bottom: 22, left: 34, right: upright.matches ? 46 : 8 };
    }
    const sideways = matchMedia("(orientation: landscape)").matches;
    const sheet = root.dataset.summary === "open" ? rail : drawerOpen ? drawer : null;
    // Held sideways a sheet stands on the right of the line. Held upright it stands under it, and the grid already moved the line.
    const right = sideways && sheet ? Math.max(12, boardsEl.getBoundingClientRect().right - (innerWidth - 12 - sheet.offsetWidth) + 12) : 12;
    // The shipped count stands over the truck and the orders count hangs under the raw stock, so the band keeps room for both.
    return sideways ? { top: 26, bottom: 22, left: 14, right } : { top: 26, bottom: 24, left: 12, right };
  }

  /**
   * The camera. A big screen shows one line in hand play's three quarter view and two lines from the
   * side, in their short wide boards. A phone held upright swings one line round so it climbs the tall
   * band corner to corner. Two lines stacked upright on a phone have boards nearly as tall as they are
   * wide, so they keep the three quarter view, which spreads the floor's words out.
   */
  function boardView(): StageView {
    if (!phone.matches) return lines.length > 1 ? "side" : "standard";
    // Two lines stacked upright have boards nearly as tall as wide, which the three quarter view fills. Side by side, or
    // sharing the band with Summary, their boards are short and wide, which the flat side view fills.
    if (lines.length > 1) return upright.matches && root.dataset.summary !== "open" ? "standard" : "side";
    // One line swings round to climb a band that is tall. Under Summary the band is short and wide, so the line stays square on.
    const band = boardsEl.getBoundingClientRect();
    return upright.matches && band.height >= band.width * 0.75 ? "portrait" : "standard";
  }

  /** The margins the line stands in now, so a reframe can ease from them. */
  let shownMargins: Margins | null = null;
  let reframeFrame = 0;

  function fitBoards(m: Margins = margins()): void {
    cancelAnimationFrame(reframeFrame);
    shownMargins = m;
    const v = boardView();
    for (const b of boards) {
      b.view(v);
      b.fit(m);
    }
  }

  /**
   * Moves the line to the space Summary or Settings leaves, easing over a quarter second as the
   * panel slides. Two lines refit as their boards resize, and still or reduced motion jumps.
   */
  function reframe(): void {
    const to = margins();
    const from = shownMargins;
    // On a phone the grid moves the boards' band at once, so the line follows at once too.
    if (!from || still || reduced || lines.length > 1 || phone.matches || !root.isConnected) return fitBoards(to);
    cancelAnimationFrame(reframeFrame);
    const t0 = performance.now();
    const step = (now: number) => {
      const u = Math.min(1, (now - t0) / 260);
      const e = 1 - (1 - u) ** 3;
      const m = { top: to.top, bottom: to.bottom, left: from.left + (to.left - from.left) * e, right: from.right + (to.right - from.right) * e };
      shownMargins = m;
      for (const b of boards) b.fit(m);
      if (u < 1) reframeFrame = requestAnimationFrame(step);
    };
    reframeFrame = requestAnimationFrame(step);
  }

  /** The notes and empty figures last drawn, so the charts share the rail again only when a tile's height may change. */
  let lastLayout = "";

  function updateNumbers(): void {
    const big = (tile: string, i: number) => tiles.find((t) => t.key === tile)!.figures[i]!.querySelector<HTMLElement>(".sim-big")!;
    lines.forEach((line, i) => {
      const rate = line.shippedRate();
      big("shipped", i).replaceChildren(rate === null ? "0" : rate.toFixed(2), h("small", {}, " a round"));
      big("floor", i).replaceChildren(String(line.floor), h("small", {}, line.floor === 1 ? " job" : " jobs"));
      const cycle = line.startToFinish();
      const cycleBig = big("cycle", i);
      if (cycle === null) cycleBig.replaceChildren("None yet");
      else cycleBig.replaceChildren(cycle.toFixed(1), h("small", {}, " rounds"));
      cycleBig.classList.toggle("is-none", cycle === null);
      // Order to shipping at the same size, so a cap that moves the queue outside never looks faster for customers than it is.
      const wait = line.orderToShip();
      const orderBig = tiles.find((t) => t.key === "cycle")!.figures[i]!.querySelector<HTMLElement>(".sim-big-order")!;
      if (wait === null) orderBig.replaceChildren("None yet");
      else orderBig.replaceChildren(wait.toFixed(1), h("small", {}, " rounds"));
      orderBig.classList.toggle("is-none", wait === null);
    });
    const one = lines.length === 1 ? lines[0]! : null;
    const sub = (key: string, text: string) => (tiles.find((t) => t.key === key)!.sub.textContent = text);
    if (one) {
      sub("shipped", `${plural(one.state.shipped, "job", "jobs")} shipped in all.`);
      const cap = one.totalCards;
      sub("floor", one.waiting > 0 ? `${plural(one.waiting, "more order waits", "more orders wait")} outside the line.` : cap !== null ? `The cards keep it at ${cap} or fewer.` : "No orders are waiting outside.");
      // The two times are averages over the last rounds, so they can still differ after the wait outside has cleared. Every
      // note here says what the gap is, and fits one row at the rail's narrowest, so the charts never change height with it.
      const floorTime = one.startToFinish();
      const orderTime = one.orderToShip();
      const same = floorTime !== null && orderTime !== null && floorTime.toFixed(1) === orderTime.toFixed(1);
      sub(
        "cycle",
        floorTime === null
          ? `No job has shipped in the last ${SIM.window} rounds.`
          : one.waiting > 0
            ? "The gap is the time orders wait outside the line."
            : same
              ? "No orders are waiting outside, so the two match."
              : "The gap is from orders that waited outside earlier.",
      );
    } else {
      sub("shipped", lines.map((l, i) => `${LINE_NAMES[i]} shipped ${l.state.shipped}`).join(". ") + ".");
      sub("floor", `Orders waiting outside: ${lines.map((l, i) => `${LINE_NAMES[i]} ${l.waiting}`).join(", ")}.`);
      sub("cycle", "The gap is the time orders wait outside the line.");
    }
    // A note's new words or a first figure in place of "None yet" can change a tile's height, so the charts share the
    // rail again in this same pass, before the frame is drawn, and the rail never shows scrolling for a frame.
    const layout = tiles.map((t) => `${t.sub.textContent}|${t.root.querySelectorAll(".is-none").length}`).join("/");
    if (layout !== lastLayout) {
      lastLayout = layout;
      fitCharts();
    }
    // The averages run over the whole history, so the first rounds of a recent view still average the rounds before them.
    const played = lines[0]!.history.length;
    const short = played <= SIM.recentRounds;
    if (rangeSeg.hidden !== short) rangeSeg.hidden = short;
    const from = recent ? Math.max(0, played - SIM.recentRounds) : 0;
    const cut = <T>(list: T[]) => (from > 0 ? list.slice(from) : list);
    const xs = cut(lines[0]!.history.map((r) => r.round));
    const runs = lines.map((l) => runningSeries(l.history));
    for (const t of tiles) {
      if (t.key === "shipped") t.chart.set(xs, runs.map((r) => cut(r.shipped)));
      if (t.key === "floor") t.chart.set(xs, runs.map((r) => cut(r.floor)));
      if (t.key === "cycle") t.chart.set(xs, [...runs.map((r) => cut(r.cycle)), ...runs.map((r) => cut(r.order))]);
    }
  }

  function updateSentences(): void {
    const words = lines.map((line, i) => keepers[i]!.next(line));
    const key = words.join("|");
    if (key === lastSentence) return;
    lastSentence = key;
    words.forEach((text, i) => {
      const el = sentenceEls[i];
      if (el && el.textContent !== text) el.textContent = text;
    });
  }

  /** The title plate names the method and its setting, and in compare says both lines share the luck. */
  function updateTitle(): void {
    if (lines.length === 1) {
      const c = chip(lines[0]!.choice, undefined, methodName(lines[0]!.choice.method));
      c.dataset.chip = "0";
      titleSub.replaceChildren(c);
    } else titleSub.replaceChildren(h("span", { class: "chip chip-neutral", "data-short": "Two lines" }, h("span", { class: "chip-text" }, "Two lines, same luck")));
  }

  // ---------- The machine panel ----------

  const panelTitle = h("span", { class: "machine-panel-title", id: "sim-panel-h" });
  const panelState = h("span", { class: "machine-panel-state" });
  const panelBoth = h("span", { class: "machine-panel-state sim-panel-both", hidden: true }, "A machine you take down goes down on both lines.");
  const panelBtn = h("button", { class: "game-btn machine-panel-btn", type: "button", "data-hold-toggle": "" });
  panelBtn.addEventListener("click", () => {
    if (selected === null || panelBtn.getAttribute("aria-disabled") === "true") return;
    hold(selected, panelBtn.dataset.down === "true");
  });
  const machinePanel = h(
    "section",
    { class: "plate-hud machine-panel sim-panel", "data-machine-panel": "", "aria-labelledby": "sim-panel-h", hidden: true },
    h("div", { class: "machine-panel-head" }, h("div", { class: "machine-panel-text" }, panelTitle, panelState, panelBoth), h("button", { class: "machine-panel-close", type: "button", "aria-label": "Close", onclick: () => select(null) }, "×")),
    panelBtn,
  );
  // Keyboard and screen reader users open the panel from here, as a click on a machine does.
  const actions = h(
    "div",
    { class: "action-list", role: "group", "aria-label": "Machines" },
    STATIONS.map((k) => h("button", { class: "game-btn", type: "button", "data-select": String(k), onclick: () => select(k, true) }, `Station ${k}'s machine: take down or bring up`)),
  );

  /** Opens the machine panel on a station, or closes it. */
  function select(k: number | null, focus = false): void {
    selected = k;
    // On a phone the panel takes a sheet's place, so a sheet in the way closes first.
    if (k !== null && phone.matches && (drawerOpen || phoneSummary)) {
      phoneSummary = false;
      if (drawerOpen) setDrawer(false);
      else layoutSide();
    }
    draw(false);
    if (focus && k !== null) panelBtn.focus({ preventScroll: true });
  }

  /** The panel's words: what the machine is doing now, and the one button that changes it. */
  function updatePanel(): void {
    machinePanel.hidden = selected === null;
    root.dataset.panel = selected === null ? "closed" : "open";
    if (selected === null) return;
    const k = selected;
    const line = lines[0]!;
    const both = lines.length > 1;
    const words = machineWords(line, k);
    const status = line.holdStatus(k);
    // The narrowest phones keep the title to the station, so the panel stays one line high. A bigger screen keeps it one run of text.
    if (phone.matches) panelTitle.replaceChildren(`Station ${k}`, h("span", { class: "sim-panel-machine" }, `, the ${STATION_NAMES[k]}`));
    else panelTitle.textContent = `Station ${k}, the ${STATION_NAMES[k]}`;
    panelState.textContent =
      status === "held"
        ? "Down until you bring it back up."
        : status === "goingDown"
          ? "Goes down at the start of next round."
          : status === "comingUp"
            ? "Down now, back up at the start of next round."
            : line.wasDown(k)
              ? `${words.tag}.`
              : both
                ? "Running on both lines."
                : (line.state.zones[`machine.${k}`]?.length ?? 0) > 0
                  ? "Running, with a job in it."
                  : "Running, waiting for work.";
    panelBoth.hidden = !both;
    panelBtn.textContent = words.button;
    panelBtn.dataset.down = String(words.down);
    panelBtn.dataset.hold = String(k);
    // aria-disabled, not disabled, so a keyboard user keeps focus on the button after Bring up.
    if (words.disabled) panelBtn.setAttribute("aria-disabled", "true");
    else panelBtn.removeAttribute("aria-disabled");
    panelBtn.setAttribute("aria-label", `${words.button} Station ${k}${both ? " on both lines" : ""}`);
    panelBtn.title = words.disabled ? "It comes back up at the start of the next round" : "";
    machinePanel.dataset.station = String(k);
  }

  /** Draws every line. roundMs is the time until the next round, which the board fits its card moves inside. */
  function draw(animate: boolean, cards = true, roundMs?: number): void {
    ensureBoards();
    lines.forEach((line, i) => boards[i]!.draw(line, animate && !reduced, lines.length > 1 ? LINE_NAMES[i]! : null, cards, roundMs));
    updateNumbers();
    updateSentences();
    updatePanel();
    const rounds = lines[0]!.rounds;
    if (noteUntil > 0 && rounds > noteUntil) {
      sharedNote.textContent = "";
      noteUntil = 0;
    }
    roundNum.textContent = String(rounds);
    drawerEnd();
    playBtn.replaceChildren(icon(running ? ICONS.pause : ICONS.play, !running), h("span", { class: "sim-dock-label" }, running ? "Pause" : rounds === 0 ? "Play" : "Keep playing"), h("kbd", {}, "Space"));
    playBtn.setAttribute("aria-pressed", String(running));
    playBtn.disabled = rounds >= MAX_ROUNDS;
    stepBtn.disabled = rounds >= MAX_ROUNDS;
    root.dataset.round = String(rounds);
    root.dataset.running = String(running);
    root.dataset.view = applied.view;
  }

  // ---------- Running ----------

  function schedule(): void {
    window.clearTimeout(timer);
    timer = window.setTimeout(tick, speed.ms);
  }

  function tick(): void {
    timer = 0;
    if (!running || !alive) return;
    advance(speed.animate, speed.cards);
    if (running) schedule();
  }

  function advance(animate: boolean, cards = true, roundMs: number = speed.ms): void {
    if (lines[0]!.rounds >= MAX_ROUNDS) {
      setRunning(false);
      sharedNote.textContent = `The run stops at ${MAX_ROUNDS.toLocaleString("en-US")} rounds. Press Reset to start again.`;
      return;
    }
    for (const line of lines) line.step();
    draw(animate, cards, roundMs);
  }

  function setRunning(on: boolean): void {
    running = on && lines[0]!.rounds < MAX_ROUNDS;
    if (running) {
      // Play gives the line the whole screen, so the settings slide away.
      if (drawerOpen) setDrawer(false);
      // The first round plays like every round after it, so nothing jumps as Play is pressed.
      advance(speed.animate, speed.cards);
      schedule();
      return;
    }
    window.clearTimeout(timer);
    draw(false);
  }

  function oneRound(): void {
    if (running) {
      running = false;
      window.clearTimeout(timer);
    }
    // One round always shows its cards travelling, at Normal's pace or the chosen speed's if slower.
    advance(true, true, Math.max(speed.ms, NORMAL_MS));
  }

  function restart(): void {
    running = false;
    window.clearTimeout(timer);
    const count = applied.view === "compare" ? 2 : 1;
    lines = applied.lines.slice(0, count).map((choice) => new SimLine(clone(choice), applied.shared, seed));
    keepers = lines.map(() => new SentenceKeeper());
    wholeRun();
    ensureBoards();
    buildNumbers();
    lastSentence = "";
    sharedNote.textContent = "";
    updateTitle();
    draw(false);
    updateRestartNote();
  }

  /** Reset starts over with the settings on screen, so a change waiting for a restart is never lost. */
  function reset(): void {
    applied = clone(draft);
    restart();
  }

  function newLuck(): void {
    seed = newSeed();
    applied = clone(draft);
    restart();
    sharedNote.textContent = "New luck. The line starts over.";
  }

  /** The rounds played so far, which decide whether a change can wait for the next round. */
  const played = () => lines[0]?.rounds ?? 0;

  function sharedChanged(): void {
    updateCapacity();
    applied.shared = clone(draft.shared);
    if (played() === 0) {
      restart();
      return;
    }
    // The engine reads orders and breakdowns at each round's start, so these apply from the next round.
    for (const line of lines) line.setShared(applied.shared);
    sharedNote.textContent = `Orders and breakdowns change from round ${played() + 1}.`;
    noteUntil = played() + 15;
  }

  function lineChanged(): void {
    if (played() === 0) {
      applied.lines = clone(draft.lines);
      restart();
      return;
    }
    updateRestartNote();
  }

  function pendingLineChange(): boolean {
    const count = applied.view === "compare" ? 2 : 1;
    return lines.some((line, i) => i < count && !sameChoice(line.choice, draft.lines[i as 0 | 1]));
  }

  function updateRestartNote(): void {
    const pending = played() > 0 && pendingLineChange();
    const appearing = pending && restartNote.hidden;
    restartNote.hidden = !pending;
    if (!pending) {
      restartNote.replaceChildren();
      return;
    }
    restartNote.replaceChildren(
      h("p", {}, "A line can't switch how it runs partway through, because its cards and jobs are already on the floor. Start it over to use these settings."),
      h(
        "div",
        { class: "btn-group" },
        h("button", { class: "btn", type: "button", "data-restart": "", onclick: () => applyAndRestart() }, "Restart with these settings"),
        h("button", { class: "btn btn-quiet", type: "button", onclick: () => undoLineChanges() }, "Keep the current run"),
      ),
    );
    if (appearing) showNote();
  }

  /**
   * On a phone the restart note stays pinned at the sheet's foot. A note taller than the sheet's view
   * would push its first line under the sheet's head that way, so it scrolls with the form instead,
   * and the sheet brings the whole note into view from its first line.
   */
  function showNote(): void {
    restartNote.classList.remove("is-loose");
    if (!phone.matches || !drawerOpen || restartNote.hidden) return;
    const view = drawerBody.clientHeight;
    if (restartNote.offsetHeight <= view - 24) return;
    restartNote.classList.add("is-loose");
    const top = restartNote.getBoundingClientRect().top - drawerBody.getBoundingClientRect().top - 8;
    drawerBody.scrollTop += top;
  }

  function applyAndRestart(): void {
    applied = clone(draft);
    restart();
    root.querySelector<HTMLElement>("[data-run=play]")?.focus();
  }

  function undoLineChanges(): void {
    lines.forEach((line, i) => (draft.lines[i as 0 | 1] = clone(line.choice)));
    renderSetup();
  }

  function switchView(view: View): void {
    draft.view = view;
    // Compare starts with two different methods, so it never opens on one method against itself.
    if (view === "compare" && draft.lines[1].method === draft.lines[0].method) {
      const other = methods.find((m) => m.id !== draft.lines[0].method);
      if (other) draft.lines[1] = defaultChoice(other.id);
    }
    root.classList.toggle("is-compare", view === "compare");
    applied = clone(draft);
    restart();
    renderSetup();
    sharedNote.textContent = "";
    setup.querySelector<HTMLInputElement>(`input[name=sim-view][value=${view}]`)?.focus();
  }

  function hold(station: number, down: boolean): void {
    const refusals = lines.map((line) => line.hold(station, down)).filter((r): r is string => r !== null);
    if (refusals.length > 0) console.warn("hold refused", refusals);
    draw(false);
  }

  const root = h(
    "div",
    { class: still ? "game sim is-still" : "game sim", "data-sim": "", "data-flat": flat ? "true" : "false", "data-drawer": drawerOpen ? "open" : "closed" },
    hudTop,
    boardsEl,
    sayEl,
    h("footer", { class: "hud-bottom" }, dock),
    rail,
    drawer,
    machinePanel,
    actions,
    h("p", { class: "game-copyright" }, COPYRIGHT),
  );
  placeRound();
  setDrawer(drawerOpen);

  // A window crossing the phone size moves the round and redraws the Summary handle. Turning a phone keeps it a phone, and the resize refits the line.
  const onPhone = () => {
    placeRound();
    layoutSide();
    updatePanel();
  };
  phone.addEventListener("change", onPhone);

  const onKey = (event: KeyboardEvent) => {
    if (event.key === "Escape") {
      // Escape closes what was opened last: the machine panel, then the settings. Summary stays, and its handle collapses it, except on a phone, where it is a sheet like Settings.
      if (selected !== null) select(null);
      else if (drawerOpen) setDrawer(false, true);
      else if (phone.matches && phoneSummary) setSummary(false, true);
      return;
    }
    const target = event.target as HTMLElement | null;
    if (target?.closest("input, select, textarea, button, a, summary, [tabindex]:not([tabindex=\"-1\"]), [contenteditable]")) return;
    if (event.code === "Space") {
      event.preventDefault();
      setRunning(!running);
    } else if (event.key === "ArrowRight") {
      event.preventDefault();
      oneRound();
    }
  };
  window.addEventListener("keydown", onKey);
  // The rail and the dock set where the line may stand, so the camera refits whenever the window changes.
  const resized = new ResizeObserver(() => {
    drawerEnd();
    if (lines.length > 0 && tiles.length > 0 && chartHeight() !== builtHeight) {
      buildNumbers();
      updateNumbers();
    }
    fitBoards();
  });
  resized.observe(root);

  renderSetup();
  restart();

  return {
    title: "Run a simulation",
    nav: "simulate",
    root,
    destroy() {
      alive = false;
      window.clearTimeout(timer);
      window.removeEventListener("keydown", onKey);
      phone.removeEventListener("change", onPhone);
      resized.disconnect();
      heads.disconnect();
      tileSizes.disconnect();
      cancelAnimationFrame(fitFrame);
      cancelAnimationFrame(reframeFrame);
      for (const t of tiles) t.chart.destroy();
      for (const b of boards) b.destroy();
    },
  };
}
