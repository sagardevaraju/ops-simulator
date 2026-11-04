/**
 * The simulation mode at #/simulate: an instructor puts the line on a projector and the class
 * watches it run itself. Every round comes from the engine's runRound through src/ui/simModel.ts,
 * the 3D board only draws what the engine decided, and the flat board takes over without WebGL.
 * The methods come from METHODS and each method's controls from its own params, so a method added
 * later shows up here with no change to this screen.
 */
import "../board/board.css";
import "../board/game.css";
import "./simulate.css";
import { createFloor, type Floor } from "../board/floor";
import { Stage, webglAvailable, type BoardView } from "../board/three/stage";
import { PPM } from "../core/plant";
import type { ParamSpec } from "../core/types";
import { liveChart, type LiveHandle, type LiveSeries } from "./charts";
import { h, svg } from "./dom";
import type { Screen } from "./screen";
import {
  BREAKDOWN_OPTIONS,
  choiceSummary,
  DEFAULT_SHARED,
  defaultChoice,
  SentenceKeeper,
  lineCapacity,
  loopCount,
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
  valueWords,
  type LineChoice,
  type Shared,
} from "./simModel";

const SPEEDS = [
  { id: "slow", label: "Slow", ms: 1600, animate: true },
  { id: "normal", label: "Normal", ms: 850, animate: true },
  { id: "fast", label: "Fast", ms: 260, animate: true },
  { id: "fastest", label: "Fastest", ms: 40, animate: false },
] as const;
type Speed = (typeof SPEEDS)[number];

/** A run stops here, so a forgotten tab never runs the floor up without end. */
const MAX_ROUNDS = 10_000;
/** The card post on the 3D board has seven slots. Past that the count says the real number. */
const POST_SLOTS = 7;
const STATIONS = [1, 2, 3];
const LINE_NAMES = ["Line A", "Line B"];

type View = "one" | "compare";
type Draft = { view: View; lines: [LineChoice, LineChoice]; shared: Shared };

const ICONS = {
  play: "M7 5v14l12-7z",
  pause: "M8 5v14m8-14v14",
  step: "M5 5v14l9-7zM17 5v14",
  reset: "M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5",
};

function icon(d: string, solid = false): SVGElement {
  return svg("svg", { class: solid ? "sim-icon is-solid" : "sim-icon", viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d }));
}

const clone = <T>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

function chip(choice: LineChoice, text = choiceSummary(choice)): HTMLElement {
  const style = methodStyle(choice.method);
  return h("span", { class: `chip chip-${style.hue}` }, h("i", { class: `marker marker-${style.hue}`, "aria-hidden": "true" }), text);
}

// ---------- One board ----------

type BoardHandle = { root: HTMLElement; draw(line: SimLine, animate: boolean, name: string | null): void; destroy(): void };

type BoardHost = {
  lite: boolean;
  still: boolean;
  slow: number;
  onHold(station: number, down: boolean): void;
  lineCount(): number;
};

/** The engine's board in the shape the 3D stage draws. The post shows up to seven cards, and the words say the real count. */
function viewOf(line: SimLine): BoardView {
  const s = line.state;
  const zones: BoardView["zones"] = {};
  for (const [zone, ids] of Object.entries(s.zones)) zones[zone] = ids.map((id) => ({ id, card: !!s.jobs[id]?.card }));
  const status: BoardView["status"] = {};
  for (const k of STATIONS) status[k] = line.wasDown(k) ? "down" : (s.zones[`machine.${k}`]?.length ?? 0) > 0 ? "working" : "idle";
  const free = line.freeCards ?? 0;
  return { zones, freeCards: Math.min(free, POST_SLOTS), totalCards: Math.min(line.totalCards ?? 0, POST_SLOTS), shipped: s.shipped, active: null, status };
}

/** A station's status tag and its Take down or Bring up button, from the engine's state. */
function machineWords(line: SimLine, k: number): { tag: string | null; tone: "down" | "amber" | "run" | null; button: string; down: boolean; disabled: boolean } {
  const status = line.holdStatus(k);
  if (status === "goingDown") return { tag: "Goes down next round", tone: "amber", button: "Bring up", down: false, disabled: false };
  if (status === "held") return { tag: "Down", tone: "down", button: "Bring up", down: false, disabled: false };
  if (status === "comingUp") return { tag: "Back up next round", tone: "run", button: "Bring up", down: false, disabled: true };
  if (line.wasDown(k)) {
    const left = line.breakdownLeft(k);
    return { tag: left > 0 ? `Broken down, ${plural(left, "more round", "more rounds")}` : "Broken down, back next round", tone: "down", button: "Take down", down: true, disabled: false };
  }
  return { tag: null, tone: null, button: "Take down", down: true, disabled: false };
}

function machineControls(host: BoardHost): { root: HTMLElement; items: HTMLElement[]; update(line: SimLine): void } {
  const items = STATIONS.map((k) => {
    const tag = h("span", { class: "sim-tag", "data-status": String(k), hidden: true });
    const button = h("button", { class: "btn btn-sm sim-hold", type: "button", "data-hold": String(k) });
    button.addEventListener("click", () => {
      if (button.getAttribute("aria-disabled") === "true") return;
      host.onHold(k, button.dataset.down === "true");
    });
    return h("div", { class: "sim-machine", "data-anchor": `top.${k}`, "data-name": `Station ${k}` }, tag, button);
  });
  const update = (line: SimLine) => {
    STATIONS.forEach((k, i) => {
      const words = machineWords(line, k);
      const item = items[i]!;
      const tag = item.querySelector<HTMLElement>(".sim-tag")!;
      const button = item.querySelector<HTMLButtonElement>("button")!;
      tag.hidden = words.tag === null;
      tag.textContent = words.tag ?? "";
      tag.dataset.tone = words.tone ?? "";
      button.textContent = words.button;
      button.dataset.down = String(words.down);
      // aria-disabled, not disabled, so a keyboard user keeps focus on the button after Bring up.
      if (words.disabled) button.setAttribute("aria-disabled", "true");
      else button.removeAttribute("aria-disabled");
      const both = host.lineCount() > 1 ? " on both lines" : "";
      button.setAttribute("aria-label", `${words.button} Station ${k}${both}`);
      button.title = words.disabled ? "It comes back up at the start of the next round" : "";
      item.classList.toggle("is-down", words.tone === "down");
    });
  };
  return { root: h("div", { class: "sim-controls" }, items), items, update };
}

function stageBoard(host: BoardHost): BoardHandle {
  const stageEl = h("div", { class: "sim-stage" });
  const labels = h("div", { class: "world-labels", "aria-hidden": "true" });
  const word = (anchor: string, text: string) => h("span", { class: "floor-word", "data-anchor": anchor }, text);
  const num = (anchor: string, key: string, small: string, up = false) => h("span", { class: `floor-num${up ? " floor-num-up" : ""}`, "data-anchor": anchor, "data-count": key }, h("b", {}, "0"), h("small", {}, small));
  const waits = STATIONS.map((k) => num(`badge.${k}`, String(k), "Waiting"));
  const orders = num("raw", "orders", "Orders waiting");
  const cards = h("span", { class: "floor-num floor-num-up", "data-anchor": "cards", "data-count": "free" }, h("b", {}, "0"), h("small", {}, "Free cards"));
  const shipped = num("shipped", "shipped", "Shipped", true);
  labels.append(...STATIONS.map((k) => word(`plate.${k}`, `Station ${k}`)), ...waits, orders, cards, shipped);
  const controls = machineControls(host);
  const described = h("p", { class: "visually-hidden" });
  stageEl.append(labels, controls.root, described);
  const head = h("div", { class: "sim-board-head" });
  const root = h("div", { class: "sim-board" }, head, stageEl);

  const stage = new Stage(stageEl, {
    lite: host.lite,
    still: host.still,
    slow: host.slow,
    onShippedShown: (n) => {
      shipped.querySelector("b")!.textContent = String(n);
    },
  });
  stage.setMargins(host.lineCount() > 1 ? { top: 52, bottom: 8, left: 44, right: 20 } : { top: 64, bottom: 24, left: 16, right: 16 });

  const place = () => {
    const anchors = stage.anchors();
    stageEl.style.setProperty("--u", `${stage.unit().toFixed(2)}px`);
    for (const el of stageEl.querySelectorAll<HTMLElement>("[data-anchor]")) {
      const a = anchors[el.dataset.anchor!];
      if (a) el.style.transform = `translate(${Math.round(a.x)}px, ${Math.round(a.y)}px)`;
    }
  };
  stageEl.addEventListener("stagefit", place);
  window.addEventListener("resize", place);

  return {
    root,
    draw(line, animate, name) {
      stage.show(viewOf(line), animate);
      head.replaceChildren(...(name ? [h("span", { class: "sim-line-name" }, name)] : []), chip(line.choice));
      const s = line.state;
      waits.forEach((el, i) => (el.querySelector("b")!.textContent = String(s.zones[`inbound.${i + 1}`]?.length ?? 0)));
      orders.querySelector("b")!.textContent = String(line.waiting);
      const total = line.totalCards;
      if (total === null) cards.replaceChildren(h("small", { class: "floor-note" }, `No cards in ${methodName(line.choice.method)}`));
      else cards.replaceChildren(h("b", {}, String(line.freeCards ?? 0), h("em", {}, ` of ${total}`)), h("small", {}, "Free cards"));
      controls.update(line);
      described.textContent = boardWords(line);
      root.dataset.floor = String(line.floor);
      root.dataset.shipped = String(s.shipped);
      root.dataset.method = line.choice.method;
      root.dataset.orders = String(s.ordersIn);
      place();
    },
    destroy() {
      window.removeEventListener("resize", place);
      stage.destroy();
    },
  };
}

function flatBoard(host: BoardHost): BoardHandle {
  const floor: Floor = createFloor();
  const controls = machineControls(host);
  const head = h("div", { class: "sim-board-head" });
  const orders = h("p", { class: "sim-flat-orders" });
  const root = h("div", { class: "sim-board sim-board-flat" }, head, h("div", { class: "floor-frame" }, floor.root), h("div", { class: "sim-flat-controls" }, orders, controls.root));
  return {
    root,
    draw(line, animate, name) {
      floor.render({
        state: line.state,
        active: 0,
        down: (k) => line.wasDown(k),
        downLeft: (k) => line.breakdownLeft(k),
        pending: () => 0,
        totalCards: line.totalCards ?? 0,
        focus: null,
        animate,
      });
      head.replaceChildren(...(name ? [h("span", { class: "sim-line-name" }, name)] : []), chip(line.choice));
      orders.textContent = `${plural(line.waiting, "order", "orders")} waiting to start. ${plural(line.state.shipped, "job", "jobs")} shipped.`;
      controls.update(line);
      root.dataset.floor = String(line.floor);
      root.dataset.shipped = String(line.state.shipped);
      root.dataset.method = line.choice.method;
      root.dataset.orders = String(line.state.ordersIn);
    },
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

export function simulateScreen(): Screen {
  const query = new URLSearchParams(location.search);
  const lite = query.get("quality") === "full" ? false : navigator.webdriver || query.get("quality") === "lite";
  const still = query.has("still");
  const slow = Math.max(1, Number(query.get("slow") ?? 1) || 1);
  const flat = query.has("flat") || !webglAvailable();
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  const methods = simMethods();
  // One line starts on the first method. Line B starts on another, so Compare shows push against CONWIP straight away.
  const firstId = methods[0]!.id;
  const otherId = methods.find((m) => m.id !== firstId)?.id ?? firstId;
  const draft: Draft = { view: "one", lines: [defaultChoice(firstId), defaultChoice(otherId)], shared: { ...DEFAULT_SHARED } };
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

  const host: BoardHost = { lite, still, slow, onHold: (k, down) => hold(k, down), lineCount: () => lines.length };

  // ---------- Toolbar ----------

  const playBtn = h("button", { class: "btn btn-primary sim-play", type: "button", "data-run": "play", onclick: () => setRunning(!running) });
  const stepBtn = h("button", { class: "btn", type: "button", "data-run": "step", onclick: () => oneRound() }, icon(ICONS.step, true), "One round", h("kbd", { "aria-label": "Right arrow" }, "→"));
  const resetBtn = h("button", { class: "btn", type: "button", "data-run": "reset", onclick: () => reset() }, icon(ICONS.reset), "Reset");
  const roundNum = h("b", {}, "0");
  const roundBox = h("div", { class: "sim-round", role: "status", "aria-live": "off" }, h("span", {}, "Round"), roundNum);
  const speedSeg = h(
    "div",
    { class: "seg seg-sm", role: "radiogroup", "aria-label": "Speed" },
    SPEEDS.map((s) => {
      const input = h("input", { type: "radio", name: "sim-speed", value: s.id, checked: s.id === speed.id });
      input.addEventListener("change", () => {
        speed = s;
        if (running) schedule();
      });
      return h("label", {}, input, s.label);
    }),
  );
  const wideBtn = h("button", { class: "btn btn-quiet", type: "button", "aria-pressed": "false", onclick: () => toggleWide() }, "Hide settings");
  const toolbar = h(
    "div",
    { class: "sim-toolbar plate", role: "group", "aria-label": "Run the line" },
    h("div", { class: "sim-run" }, playBtn, stepBtn, resetBtn),
    h("div", { class: "sim-speed" }, h("span", { class: "sim-speed-label", "aria-hidden": "true" }, "Speed"), speedSeg),
    roundBox,
    wideBtn,
  );

  // ---------- Setup ----------

  const setup = h("form", { class: "sim-setup plate", "aria-label": "Settings", onsubmit: (e: Event) => e.preventDefault() });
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
    if (spec.shape === "byLoop") {
      const values = Array.isArray(choice.params[spec.id]) ? (choice.params[spec.id] as number[]).slice() : new Array<number>(loopCount(spec)).fill(Number(spec.slide));
      return values.map((v, i) =>
        lever({
          id: `${id}-${i}`,
          label: `${words.label}, loop ${i + 1}`,
          value: v / scale,
          min: words.min / scale,
          max: words.max / scale,
          step: words.step / scale,
          show,
          onInput: (x) => {
            values[i] = Math.round(x * scale);
            set(values.slice(), false);
          },
        }),
      );
    }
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
          ["compare", "Compare two lines"],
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
    const breakdownSeg = h(
      "div",
      { class: "seg", role: "radiogroup", "aria-labelledby": "sim-breaks-label" },
      BREAKDOWN_OPTIONS.map((o) => {
        const input = h("input", { type: "radio", name: "sim-breaks", value: o.id, checked: s.breakdownPpm === o.ppm, "aria-label": o.ppm > 0 ? `${o.label}, ${o.words}` : o.label });
        input.addEventListener("change", () => {
          draft.shared = { ...draft.shared, breakdownPpm: o.ppm };
          sharedChanged();
          lengthBox.replaceChildren(lengthLever());
          breaksHint.textContent = breaksWords();
        });
        return h("label", {}, input, o.label);
      }),
    );
    const breaksWords = () => {
      const o = BREAKDOWN_OPTIONS.find((x) => x.ppm === draft.shared.breakdownPpm);
      return o && o.ppm > 0 ? `Each machine breaks down ${o.words}.` : "No machine breaks down by itself. You can still take one down.";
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
      h("fieldset", { class: "sim-line-set" }, h("legend", { class: "sim-legend" }, "What to show"), viewSeg),
      methodPicker(0),
      draft.view === "compare" ? methodPicker(1) : null,
      draft.view === "compare" ? h("p", { class: "small muted" }, "Both lines get the same orders and the same breakdowns, so any difference comes from how they run. A machine you take down goes down on both lines.") : null,
      restartNote,
      h(
        "fieldset",
        { class: "sim-line-set" },
        h("legend", { class: "sim-legend" }, "Orders and breakdowns"),
        orders,
        capacityNote,
        capacityFlag,
        h("div", { class: "field" }, h("span", { class: "field-label", id: "sim-breaks-label" }, "How often a machine breaks down"), breakdownSeg, breaksHint),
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

  // ---------- Board and numbers ----------

  const boardsEl = h("div", { class: "sim-boards" });
  const numbersEl = h("section", { class: "sim-numbers", "aria-label": "Live numbers" });
  let sentenceEls: HTMLElement[] = [];
  const main = h("div", { class: "sim-main" }, boardsEl, numbersEl);

  type Tile = { key: string; root: HTMLElement; figures: HTMLElement[]; sub: HTMLElement; chart: LiveHandle };
  let tiles: Tile[] = [];

  function seriesFor(): LiveSeries[] {
    return lines.map((line, i) => {
      const style = methodStyle(line.choice.method);
      const same = i > 0 && lines[0]!.choice.method === line.choice.method;
      return { name: choiceSummary(line.choice), short: lines.length > 1 ? `${LINE_NAMES[i]}, ${methodName(line.choice.method)}` : methodName(line.choice.method), hue: style.hue, dash: same ? [3, 4] : style.dash, marker: style.marker, hollow: same };
    });
  }

  function buildNumbers(): void {
    for (const t of tiles) t.chart.destroy();
    const specs = [
      { key: "shipped", title: "Jobs shipped each round", unit: `average, last ${SIM.window} rounds`, format: (y: number) => y.toFixed(2) },
      { key: "floor", title: "Jobs on the floor", unit: "right now", format: (y: number) => String(Math.round(y)) },
      { key: "cycle", title: "How long a job takes, start to finish", unit: `average, last ${SIM.window} rounds`, format: (y: number) => y.toFixed(1) },
    ];
    const series = seriesFor();
    tiles = specs.map((spec) => {
      const figures = lines.map((line, i) =>
        h(
          "div",
          { class: "sim-figure", "data-figure": `${spec.key}.${i}` },
          lines.length > 1 ? chip(line.choice, `${LINE_NAMES[i]}, ${methodName(line.choice.method)}`) : null,
          spec.key === "cycle"
            ? h(
                "div",
                { class: "sim-pair" },
                h("div", { class: "sim-pair-item" }, h("b", { class: "sim-big" }, "0"), h("span", { class: "sim-caption" }, "on the floor")),
                h("div", { class: "sim-pair-item" }, h("b", { class: "sim-big sim-big-order" }, "0"), h("span", { class: "sim-caption" }, "from order, with the wait outside")),
              )
            : h("b", { class: "sim-big" }, "0"),
        ),
      );
      const sub = h("p", { class: "small muted sim-sub" });
      const chart = liveChart({
        id: `sim-chart-${spec.key}`,
        title: spec.title,
        unit: spec.unit,
        description: `${spec.title} by round, ${spec.unit}, for ${series.map((s) => s.name).join(" and ")}.`,
        yFormat: spec.format,
        series,
        height: 150,
      });
      const header = h("h2", { class: "sim-tile-title" }, h("span", {}, spec.title), h("span", { class: "unit" }, spec.unit));
      return { key: spec.key, figures, sub, chart, root: h("div", { class: "sim-tile plate", "data-number": spec.key }, header, h("div", { class: "sim-figures" }, figures), sub, chart.root) };
    });
    numbersEl.replaceChildren(...tiles.map((t) => t.root));
  }

  function ensureBoards(): void {
    if (boards.length === lines.length) return;
    for (const b of boards) b.destroy();
    boards = lines.map(() => (flat ? flatBoard(host) : stageBoard(host)));
    // Each line's sentence sits right under its own board, so compare never leaves a reader guessing which is which.
    sentenceEls = boards.map((_b, i) => h("p", { class: "sim-sentence", "data-sentence": String(i), "aria-live": "polite" }));
    boardsEl.replaceChildren(...boards.map((b, i) => h("div", { class: "sim-lane" }, b.root, sentenceEls[i])));
    boardsEl.dataset.count = String(boards.length);
  }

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
      // Order to shipping at the same size, so a cap that moves the queue outside never looks faster for customers than it is.
      const wait = line.orderToShip();
      const orderBig = tiles.find((t) => t.key === "cycle")!.figures[i]!.querySelector<HTMLElement>(".sim-big-order")!;
      if (wait === null) orderBig.replaceChildren("None yet");
      else orderBig.replaceChildren(wait.toFixed(1), h("small", {}, " rounds"));
    });
    const one = lines.length === 1 ? lines[0]! : null;
    const sub = (key: string, text: string) => (tiles.find((t) => t.key === key)!.sub.textContent = text);
    if (one) {
      sub("shipped", `${plural(one.state.shipped, "job", "jobs")} shipped in all.`);
      const cap = one.totalCards;
      sub("floor", one.waiting > 0 ? `${plural(one.waiting, "more order waits", "more orders wait")} outside the line.` : cap !== null ? `The cards keep it at ${cap} or fewer.` : "No orders are waiting outside.");
      sub("cycle", one.startToFinish() === null ? `No job has shipped in the last ${SIM.window} rounds.` : one.waiting > 0 ? "The gap is the time orders wait outside the line." : "No orders are waiting outside, so the two match.");
    } else {
      sub("shipped", lines.map((l, i) => `${LINE_NAMES[i]} shipped ${l.state.shipped}`).join(". ") + ".");
      sub("floor", lines.map((l, i) => `${LINE_NAMES[i]}: ${plural(l.waiting, "order", "orders")} waiting outside`).join(". ") + ".");
      sub("cycle", "The gap between the two is the time orders wait outside the line.");
    }
    const xs = lines[0]!.history.map((r) => r.round);
    const runs = lines.map((l) => runningSeries(l.history));
    for (const t of tiles) {
      if (t.key === "shipped") t.chart.set(xs, runs.map((r) => r.shipped));
      if (t.key === "floor") t.chart.set(xs, runs.map((r) => r.floor));
      if (t.key === "cycle") t.chart.set(xs, runs.map((r) => r.cycle));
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

  function draw(animate: boolean): void {
    ensureBoards();
    lines.forEach((line, i) => boards[i]!.draw(line, animate && !reduced, lines.length > 1 ? LINE_NAMES[i]! : null));
    updateNumbers();
    updateSentences();
    const rounds = lines[0]!.rounds;
    if (noteUntil > 0 && rounds > noteUntil) {
      sharedNote.textContent = "";
      noteUntil = 0;
    }
    roundNum.textContent = String(rounds);
    playBtn.replaceChildren(icon(running ? ICONS.pause : ICONS.play, !running), running ? "Pause" : rounds === 0 ? "Play" : "Keep playing", h("kbd", {}, "Space"));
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
    advance(speed.animate);
    if (running) schedule();
  }

  function advance(animate: boolean): void {
    if (lines[0]!.rounds >= MAX_ROUNDS) {
      setRunning(false);
      sharedNote.textContent = `The run stops at ${MAX_ROUNDS.toLocaleString("en-US")} rounds. Press Reset to start again.`;
      return;
    }
    for (const line of lines) line.step();
    draw(animate);
  }

  function setRunning(on: boolean): void {
    running = on && lines[0]!.rounds < MAX_ROUNDS;
    if (running) {
      advance(speed.animate);
      schedule();
    } else window.clearTimeout(timer);
    draw(false);
  }

  function oneRound(): void {
    if (running) {
      running = false;
      window.clearTimeout(timer);
    }
    advance(true);
  }

  function restart(): void {
    running = false;
    window.clearTimeout(timer);
    const count = applied.view === "compare" ? 2 : 1;
    lines = applied.lines.slice(0, count).map((choice) => new SimLine(clone(choice), applied.shared, seed));
    keepers = lines.map(() => new SentenceKeeper());
    ensureBoards();
    buildNumbers();
    lastSentence = "";
    sharedNote.textContent = "";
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
    applied = clone(draft);
    restart();
    renderSetup();
    root.classList.toggle("is-compare", view === "compare");
    sharedNote.textContent = view === "compare" ? "Two lines, same luck. Press Play to run them together." : "";
    setup.querySelector<HTMLInputElement>(`input[name=sim-view][value=${view}]`)?.focus();
  }

  function hold(station: number, down: boolean): void {
    const refusals = lines.map((line) => line.hold(station, down)).filter((r): r is string => r !== null);
    if (refusals.length > 0) console.warn("hold refused", refusals);
    draw(false);
  }

  function toggleWide(): void {
    const wide = !root.classList.contains("is-wide");
    root.classList.toggle("is-wide", wide);
    wideBtn.textContent = wide ? "Show settings" : "Hide settings";
    wideBtn.setAttribute("aria-pressed", String(wide));
  }

  const root = h(
    "div",
    { class: "sim", "data-sim": "", "data-flat": flat ? "true" : "false" },
    h(
      "header",
      { class: "page-head sim-head" },
      h("h1", { tabindex: "-1" }, "Run a simulation"),
      h("p", { class: "lede" }, "Pick how the line runs and press Play. The line runs by itself, so the class can watch where work piles up."),
    ),
    toolbar,
    h("div", { class: "sim-layout" }, setup, main),
  );

  const onKey = (event: KeyboardEvent) => {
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
      for (const t of tiles) t.chart.destroy();
      for (const b of boards) b.destroy();
    },
  };
}
