/**
 * Hand play, item 30, as a game: the player picks one of five ways to run the line (push, CONWIP,
 * 1 card and 2 card kanban, MRP) and runs it on three stations by clicking the line itself. Every outcome comes from the engine through src/board/session.ts, Check round compares
 * the board with a clean copy (src/board/checkRound.ts), and the 3D board (src/board/three) only
 * draws what the engine decided. Where WebGL is missing, the flat board takes over.
 *
 * Item 47 plays the same screen as a group (src/ui/groupPlay.ts): given a GroupLink, each player
 * moves only on their own stations, every move goes to the group's shared log, and a panel beside
 * the board holds the group. Without one, this is solo play exactly as before.
 */
import "../board/game.css";
import { checkRound } from "../board/checkRound";
import { checkWords, HOLD_WORDS, MODE_COPY, outcomeWords, STATION_NAMES } from "../board/copy";
import { boardSetup, jobLook, releaseStep, transferLabel } from "../board/modeView";
import { HandSession, MODE_IDS, type HoldStatus, type ModeId, type Outcome, type StepKind } from "../board/session";
import type { HandGame } from "../core/replay";
import type { ActionBody, RunSettings } from "../core/types";
import { modeLesson, stationsTakenDown } from "../board/summary";
import { PRODUCTION_PINK } from "../board/three/models";
import { Stage, targetKey, webglAvailable, type BoardView, type Target } from "../board/three/stage";
import { h, svg } from "./dom";
import { handPlayFlatScreen } from "./handPlayFlat";
import type { Screen } from "./screen";
import { COPYRIGHT } from "./copyright";
import { PHONE_QUERY, tapWords } from "./phone";

/** The mode in the address, so a link can open the picker on one way to run the line. */
function modeFromAddress(): ModeId {
  const asked = new URLSearchParams(location.search).get("mode") ?? new URLSearchParams(location.hash.split("?")[1] ?? "").get("mode");
  return MODE_IDS.find((m) => m === asked) ?? "conwip";
}

type Step = { kind: StepKind; label: string; needed: boolean; done: boolean; blocked?: boolean; wrong?: boolean };

function icon(d: string): SVGElement {
  return svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d }));
}

const ICONS = {
  auto: "M4 6.5v11l7.5-5.5zm8.5 0v11l7.5-5.5z",
  check: "M9 4h6m-6 0a2 2 0 0 0-2 2H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-1a2 2 0 0 0-2-2m-6 0a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2M8.5 13.5l2.5 2.5 4.5-5",
  rewind: "M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5",
  pause: "M8.5 5.5v13m7-13v13",
  group: "M4 5.5h16v10H11l-4.5 3.5v-3.5H4zM8 9.5h8M8 12.5h5",
};

function arrow(): SVGElement {
  return svg("svg", { class: "token-arrow", viewBox: "0 0 16 16", "aria-hidden": "true" }, svg("path", { d: "M13 8H3m4-4L3 8l4 4" }));
}

/** The board as the engine has it, in the shape the 3D stage draws. */
function viewOf(session: HandSession): BoardView {
  const s = session.state;
  const zones: BoardView["zones"] = {};
  for (const [zone, ids] of Object.entries(s.zones)) zones[zone] = ids.map((id) => ({ id, card: jobLook(session, id) }));
  const status: BoardView["status"] = {};
  const held: Record<number, boolean> = {};
  for (const k of [1, 2, 3]) {
    status[k] = session.isDown(k) ? "down" : (s.zones[`machine.${k}`]?.length ?? 0) > 0 ? "working" : "idle";
    held[k] = session.heldBy(k) > 0;
  }
  const over = session.round > MODE_COPY[session.mode].rounds;
  return { zones, freeCards: session.freeCards, totalCards: session.totalCards, shipped: s.shipped, active: over ? null : session.active, status, held };
}

/** What a group game adds to the screen. See src/ui/groupPlay.ts. */
export type GroupLink = {
  mode: ModeId;
  settings: RunSettings;
  /** The panel beside the board: the group, its news and its chat. */
  side: HTMLElement;
  /** False until the group's log so far has been played, so nobody moves on an old board. */
  ready(): boolean;
  /** The stations this player runs now. */
  stations(): readonly number[];
  /** Who runs a station, in words: a teammate's name, or null when nobody does. */
  runner(station: number): string | null;
  /** The engine's actions one move recorded, and the game it started from. */
  sent(actions: ActionBody[], from: HandGame): void;
};

/** The screen, plus what a group game needs to drive it from the shared log. */
export type GameBoard = Screen & {
  readonly session: HandSession;
  /** Shows a session that moved on, or was rebuilt, from the shared log. */
  show(session: HandSession, animate: boolean): void;
  notify(text: string): void;
  /** Redraws after the group's stations, names or readiness changed. */
  refresh(): void;
};

/** The panel beside the board in a group game, on a wide enough window. */
export const GROUP_SIDE_PX = 336;
const sideOpen = () => innerWidth >= 1100;

/**
 * Held upright the board swings round so the line climbs the screen, with the coach and the dock
 * under it. Turned sideways the coach and the dock make a rail down the right, beside the board.
 */
type Fit = "desk" | "portrait" | "landscape";
function fitOf(): Fit {
  if (!matchMedia(PHONE_QUERY).matches) return "desk";
  return innerHeight >= innerWidth ? "portrait" : "landscape";
}

type Placed = { el: HTMLElement; x: number; y: number };

/**
 * A phone's board is small, so words on the floor can land on each other. A word that would cover
 * another steps aside, the shorter way. The station names and the down flags stay put, since the
 * turn and a machine's state read from them, and a station's card row moves before a count does not.
 */
function spread(items: Placed[], wide: number, fixed: DOMRect[]): void {
  const rank = (el: HTMLElement) => (el.classList.contains("down-flag") || el.dataset.anchor?.startsWith("plate.") ? 3 : el.classList.contains("station-row") ? 2 : 1);
  // The plates over the board, such as the HUD and the coach, never move, so a word steps out from under them.
  const boxes = [
    ...items
      .filter((p) => p.el.offsetWidth > 0 && p.el.offsetHeight > 0)
      .map((p) => {
        const r = p.el.getBoundingClientRect();
        return { p: p as Placed | null, left: r.left, top: r.top, w: r.width, h: r.height, rank: rank(p.el), dx: 0, dy: 0 };
      }),
    ...fixed.map((r) => ({ p: null as Placed | null, left: r.left, top: r.top, w: r.width, h: r.height, rank: 9, dx: 0, dy: 0 })),
  ];
  for (let pass = 0; pass < 10; pass++) {
    let moved = false;
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]!;
        const b = boxes[j]!;
        const ox = Math.min(a.left + a.w, b.left + b.w) - Math.max(a.left, b.left);
        const oy = Math.min(a.top + a.h, b.top + b.h) - Math.max(a.top, b.top);
        if (ox <= -2 || oy <= -2 || (a.p === null && b.p === null)) continue;
        const m = a.rank < b.rank ? a : b;
        const o = m === a ? b : a;
        // Of the four ways clear of this word, the one that covers least of the rest, then the shortest.
        const ways: [number, number][] = [
          [0, o.top + o.h + 2 - m.top],
          [0, o.top - 2 - (m.top + m.h)],
          [o.left + o.w + 2 - m.left, 0],
          [o.left - 2 - (m.left + m.w), 0],
        ];
        const cost = ([dx, dy]: [number, number]) =>
          boxes.reduce((sum, n) => (n === m ? sum : sum + Math.max(0, Math.min(m.left + dx + m.w, n.left + n.w) - Math.max(m.left + dx, n.left)) * Math.max(0, Math.min(m.top + dy + m.h, n.top + n.h) - Math.max(m.top + dy, n.top))), 0) * 4 +
          Math.abs(dx) +
          Math.abs(dy);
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
  for (const b of boxes) {
    if (!b.p || (b.dx === 0 && b.dy === 0)) continue;
    const half = b.w / 2;
    const x = Math.min(wide - half - 4, Math.max(half + 4, b.p.x + b.dx));
    b.p.el.style.transform = `translate(${Math.round(x)}px, ${Math.round(b.p.y + b.dy)}px)`;
  }
}

/** The flat board, where WebGL is missing or the address asks for it with ?flat. */
const flatWanted = () => !webglAvailable() || new URLSearchParams(location.search).has("flat");

/** A group game on the same board solo play would pick here: the 3D board, or the flat one where it can't start. */
export function groupGameBoard(link: GroupLink): GameBoard {
  if (flatWanted()) return handPlayFlatScreen(link);
  try {
    return gameScreen(link);
  } catch (error) {
    console.warn("3D board could not start, using the flat board", error);
    return handPlayFlatScreen(link);
  }
}

export function handPlayScreen(): Screen {
  if (flatWanted()) return handPlayFlatScreen();
  try {
    return gameScreen();
  } catch (error) {
    console.warn("3D board could not start, using the flat board", error);
    return handPlayFlatScreen();
  }
}

function gameScreen(link?: GroupLink): GameBoard {
  const group = link ?? null;
  const query = new URLSearchParams(location.search);
  const lite = query.get("quality") === "full" ? false : navigator.webdriver || query.get("quality") === "lite";
  const still = query.has("still");
  const slow = Math.max(1, Number(query.get("slow") ?? 1) || 1);
  let mode: ModeId = group?.mode ?? modeFromAddress();
  /** The mode highlighted in the picker, which becomes the mode when the shift starts. */
  let picked: ModeId = mode;
  let session = group ? new HandSession(mode, group.settings) : new HandSession(mode);
  let said = "";
  let check: ReturnType<typeof checkRound> | null = null;
  let toastTimer = 0;
  let paused = false;
  let alive = true;
  let started = query.has("skipintro");
  /** A move the rules do not call for waits for a second press, so a mistake is always a choice. */
  let confirm: "release" | "end" | null = null;
  let autoplaying = false;
  /** Rounds the game played for the player, so the level end never claims them as the player's own. */
  let autoRounds = 0;
  const rounds = () => MODE_COPY[mode].rounds;
  const copy = () => MODE_COPY[mode];

  // ---------- Frame ----------

  const stageEl = h("div", { class: "game-stage" });
  const labels = h("div", { class: "world-labels", "aria-hidden": "true" });
  const controls = h("div", { class: "world-controls", "aria-hidden": "true" });
  const floorWord = (anchor: string, text: string) => h("span", { class: "floor-word", "data-anchor": anchor }, text);
  const plates = [1, 2, 3].map((k) => floorWord(`plate.${k}`, `Station ${k}`));
  const counts = [1, 2, 3].map((k) => h("span", { class: "floor-num", "data-anchor": `badge.${k}`, "data-count": String(k) }, h("b", {}, "0"), h("small", {}, "Waiting")));
  const outCounts = [1, 2].map((k) => h("span", { class: "floor-num floor-num-up", "data-anchor": `out.${k}`, "data-count": `out.${k}` }, h("b", {}, "0"), h("small", {}, `Station ${k} finished`)));
  const freeCount = h("span", { class: "floor-num floor-num-up", "data-anchor": "cards", "data-count": "free" }, h("b", {}, "0", h("em", {}, " of 7")), h("small", {}, "Free cards"));
  const shippedCount = h("span", { class: "floor-num floor-num-up", "data-anchor": "shipped", "data-count": "shipped" }, h("b", {}, "0"), h("small", {}, "Shipped"));
  /** Each station's own free cards under kanban, in the card's own colour and mark. */
  const boxChips = [1, 2, 3].map((k) => h("span", { class: "floor-chip", "data-box": String(k) }));
  /** One row under each station's name with its own free cards under kanban. */
  const stationRows = [1, 2, 3].map((k) => h("div", { class: "station-row", "data-anchor": `row.${k}` }, boxChips[k - 1]!));
  /**
   * The one place a machine is taken down or brought back up: a panel that opens when the player
   * clicks a machine, for that machine only, and closes on a click elsewhere or Escape.
   */
  let selected: number | null = null;
  const panelTitle = h("span", { class: "machine-panel-title", id: "machine-panel-h" });
  const panelState = h("span", { class: "machine-panel-state" });
  const panelBtn = h("button", { class: "game-btn machine-panel-btn", type: "button", "data-hold-toggle": "", onclick: () => selected !== null && toggleHold(selected) });
  const panelClose = h("button", { class: "machine-panel-close", type: "button", "aria-label": "Close", onclick: () => select(null) }, "×");
  const machinePanel = h(
    "section",
    { class: "plate-hud machine-panel", "data-machine-panel": "", "aria-labelledby": "machine-panel-h", hidden: true },
    h("div", { class: "machine-panel-head" }, h("div", { class: "machine-panel-text" }, panelTitle, panelState), panelClose),
    panelBtn,
  );
  const downTags = [1, 2, 3].map((k) => h("span", { class: "down-flag", "data-anchor": `down.${k}`, "data-down": String(k), hidden: true }));
  const rawWord = floorWord("raw", "Raw stock");
  labels.append(rawWord, ...plates, ...counts, ...outCounts, freeCount, shippedCount, ...downTags);
  controls.append(...stationRows);
  const leaderLine = svg("line");
  const leader = svg("svg", { class: "leader", "aria-hidden": "true" }, leaderLine);

  const coachChip = h("span", { class: "coach-chip" });
  const coachEyebrowText = h("span", {});
  const coachSaid = h("p", { class: "coach-said" });
  const coachLine = h("p", { class: "coach-line" });
  const coachRule = h("p", { class: "coach-rule", hidden: true });
  const coachSteps = h("ol", { class: "coach-steps", "aria-label": "This turn's steps" });
  const coachAction = h("div", { class: "coach-action" });
  const coach = h("aside", { class: "coach", "aria-live": "polite", "data-coach": "" }, h("span", { class: "coach-eyebrow" }, coachChip, coachEyebrowText), coachSaid, coachLine, coachRule, coachSteps, coachAction);

  const toast = h("div", { class: "plate-hud toast", role: "status" });

  const levelNum = h("span", { class: "level-num", "aria-hidden": "true" });
  const levelTitle = h("span", { class: "hud-title" });
  const levelGoal = h("span", { class: "hud-goal" });
  const roundLabel = h("span", { class: "hud-round-label" });
  const pips = h("span", { class: "round-pips", "aria-hidden": "true" });
  const planRow = h("span", { class: "plan-row", "data-plan": "", hidden: true });
  const inUse = h("span", { class: "hud-num" });
  const floorStat = h("div", { class: "plate-hud hud-stat", "data-stat": "floor" }, h("span", { class: "hud-eyebrow" }, "On the floor"), inUse);
  const autoBtn = h("button", { class: "end-turn auto-turn", type: "button", "data-tool": "auto", onclick: () => void autoRound() }, icon(ICONS.auto), "Play the round");
  const checkBtn = h("button", { class: "plate-hud tool", type: "button", "data-tool": "check", onclick: () => runCheck() }, icon(ICONS.check), h("span", {}, "Check round"));
  const rewindBtn = h("button", { class: "plate-hud tool", type: "button", "data-tool": "rewind", onclick: () => rewind() }, icon(ICONS.rewind), h("span", {}, "Rewind"));
  const pauseBtn = h("button", { class: "plate-hud tool tool-icon", type: "button", "aria-label": "Pause", "data-tool": "pause", hidden: group !== null, onclick: () => setPaused(true) }, icon(ICONS.pause));
  // On a narrow window the group's panel folds away behind this button.
  const sideBtn = h("button", { class: "plate-hud tool group-side-toggle", type: "button", "aria-expanded": "false", "data-tool": "group", hidden: group === null, onclick: () => toggleSide() }, icon(ICONS.group), h("span", { class: "tool-long" }, "Group and chat"), h("span", { class: "tool-short" }, "Group"));

  const tokens = [1, 2, 3].map((k) => h("span", { class: "token", "data-token": String(k) }, String(k)));
  const endTurnBtn = h("button", { class: "end-turn", type: "button", "data-action": "end", onclick: () => endTurn() }, "End turn", h("kbd", {}, "Space"));
  /** In a group, whose turn it is, said in the dock beside the turn order. */
  const turnWho = h("span", { class: "turn-who", "data-turn-who": "", hidden: group === null });
  const actions = h("div", { class: "action-list", role: "group", "aria-label": "Actions this turn" });

  // ---------- Overlays ----------

  const pickerButtons = MODE_IDS.map((id, i) =>
    h(
      "button",
      { class: "mode-tile", type: "button", role: "radio", "data-pick": id, onclick: () => pick(id) },
      h("span", { class: "mode-num", "aria-hidden": "true" }, String(i + 1)),
      h("span", { class: "mode-text" }, h("b", {}, MODE_COPY[id].name), h("small", {}, MODE_COPY[id].pick)),
    ),
  );
  const introTitle = h("h2", { id: "intro-h" });
  const introBody = h("div", { class: "mode-detail" });
  const intro = h(
    "div",
    { class: "overlay", "data-overlay": "intro", hidden: started },
    h(
      "div",
      { class: "overlay-card overlay-wide", role: "dialog", "aria-modal": "true", "aria-labelledby": "pick-h", "aria-describedby": "intro-h" },
      h(
        "div",
        { class: "mode-pick" },
        h("span", { class: "hud-eyebrow", id: "pick-h" }, "Pick how to run the line"),
        h("div", { class: "mode-tiles", role: "radiogroup", "aria-labelledby": "pick-h" }, pickerButtons),
      ),
      h("div", { class: "mode-about" }, introTitle, introBody, h("div", { class: "overlay-actions" }, h("button", { class: "game-btn is-primary", type: "button", "data-start": "", onclick: () => begin() }, group ? "Go to the line" : "Start the shift"))),
    ),
  );
  if (group) {
    // A group's way to run the line is the instructor's pick, so the picker stays out of it.
    intro.querySelector(".mode-pick")?.remove();
    intro.querySelector(".overlay-card")?.classList.add("is-group-intro");
  }
  const pause = h(
    "div",
    { class: "overlay", "data-overlay": "pause", hidden: true },
    h(
      "div",
      { class: "overlay-card", role: "dialog", "aria-modal": "true", "aria-labelledby": "pause-h" },
      h("h2", { id: "pause-h" }, "Paused"),
      h("p", {}, "Your line waits right where you left it."),
      h(
        "div",
        { class: "overlay-actions" },
        h("button", { class: "game-btn is-primary", type: "button", onclick: () => setPaused(false) }, "Back to the line"),
        h("button", { class: "game-btn", type: "button", onclick: () => restart() }, "Start the level over"),
        h("button", { class: "game-btn", type: "button", "data-switch": "", onclick: () => openPicker() }, "Try another way"),
        h("a", { class: "game-btn", href: "#/" }, "Back to the home screen"),
      ),
    ),
  );
  const endBody = h("div", { class: "end-body" });
  const endEyebrow = h("span", { class: "hud-eyebrow" });
  const endTitle = h("h2", { id: "end-h" });
  const ending = h(
    "div",
    { class: "overlay", "data-overlay": "end", hidden: true },
    h(
      "div",
      { class: "overlay-card", role: "dialog", "aria-modal": "true", "aria-labelledby": "end-h" },
      endEyebrow,
      endTitle,
      endBody,
      h(
        "div",
        { class: "overlay-actions" },
        ...(group
          ? // In a group the instructor moves everyone on to the shared call, so the line is all there is to look at.
            [h("button", { class: "game-btn is-primary", type: "button", onclick: () => (ending.hidden = true) }, "Look at the line")]
          : [
              // The level leads on to the decision game, so the two read as one game.
              h("a", { class: "game-btn is-primary", href: "#/decide" }, "Next: plan a real shift"),
              h("button", { class: "game-btn", type: "button", "data-switch": "", onclick: () => openPicker() }, "Try another way"),
              h("button", { class: "game-btn", type: "button", onclick: () => restart() }, "Play it again"),
              h("button", { class: "game-btn", type: "button", onclick: () => (ending.hidden = true) }, "Look at the line"),
            ]),
      ),
    ),
  );

  const heading = h("h1", { class: "visually-hidden", tabindex: "-1" });
  const root = h(
    "div",
    { class: `${still ? "game is-still" : "game"}${group ? " is-group" : ""}`, "data-game": "" },
    heading,
    h(
      "header",
      { class: "hud-top" },
      h("div", { class: "plate-hud hud-level" }, levelNum, h("div", { class: "hud-level-text" }, levelTitle, levelGoal)),
      h("div", { class: "plate-hud hud-round", role: "group", "aria-label": "Round" }, roundLabel, pips, planRow),
      h("div", { class: "hud-right" }, floorStat, h("div", { class: "hud-tools" }, checkBtn, rewindBtn, pauseBtn, sideBtn)),
    ),
    stageEl,
    actions,
    h(
      "footer",
      { class: "hud-bottom" },
      h(
        "div",
        { class: "plate-hud dock" },
        h("div", { class: "turn-order", role: "group", "aria-label": "Turn order" }, h("span", { class: "hud-eyebrow" }, "Turns run", h("br"), "right to left"), tokens[0], arrow(), tokens[1], arrow(), tokens[2]),
        h("span", { class: "dock-rule", "aria-hidden": "true" }),
        turnWho,
        endTurnBtn,
        autoBtn,
      ),
    ),
    controls,
    machinePanel,
    h("p", { class: "game-copyright" }, COPYRIGHT),
    toast,
    intro,
    pause,
    ending,
    group?.side ?? null,
  );
  stageEl.append(labels, leader, coach);

  const stage = new Stage(stageEl, {
    lite,
    still,
    slow,
    board: boardSetup(session),
    onPick: (t) => pickTarget(t),
    onMiss: () => selected !== null && select(null),
    onHover: () => {},
    // The free card count follows the post, so it ticks up as each card lands back home.
    onCardsShown: (free, landed) => {
      if (session.mode !== "conwip") return;
      freeCount.querySelector("b")?.replaceChildren(String(free), h("em", {}, ` of ${session.releaseCards}`));
      if (landed) pulse(freeCount);
    },
    // The shipped count moves when the crate reaches the truck, not at the click.
    onShippedShown: (shipped, arrived) => {
      shippedCount.querySelector("b")!.textContent = String(shipped);
      if (arrived) pulse(shippedCount);
    },
  });
  /** The width the group's panel takes beside the board, 0 when it folds away. */
  const sideWidth = () => (group && sideOpen() ? GROUP_SIDE_PX : 0);
  const deskMargins = () => ({ top: 108, bottom: 104, left: 28, right: 28 + sideWidth() });
  let fit: Fit = fitOf();
  /** The margins last given the board on a phone, so it is fitted again only when they change. */
  let phoneMargins = { top: 0, bottom: 0, left: 0, right: 0 };
  /** Sets the layout for the window: the desktop's, or a phone's upright or sideways. */
  function applyFit(): void {
    const was = fit;
    fit = fitOf();
    root.classList.toggle("is-phone", fit !== "desk");
    root.classList.toggle("is-portrait", fit === "portrait");
    root.classList.toggle("is-landscape", fit === "landscape");
    stage.setView(fit === "portrait" ? "portrait" : "standard");
    if (fit === "desk" && was !== "desk") stage.setMargins(deskMargins());
    // A phone's margins are worked out again for the new layout.
    if (fit !== was) phoneMargins = { top: 0, bottom: 0, left: 0, right: 0 };
  }
  applyFit();
  stage.setMargins(deskMargins());

  // ---------- A group's turns ----------

  /** In a group, only the active station's player moves, and only once the board has caught up. */
  const mineNow = () => !group || (group.ready() && group.stations().includes(session.active));
  const ownStation = (k: number) => !group || (group.ready() && group.stations().includes(k));

  /** The player's next turn after the active one, in the order 3, 2, 1. */
  function nextOwnTurn(): number | null {
    const own = [...(group?.stations() ?? [])].sort((a, b) => b - a);
    return own.find((k) => k < session.active) ?? own[0] ?? null;
  }

  function turnNotice(): void {
    const k = session.active;
    const who = group?.runner(k);
    if (group && !group.ready()) notify("Hold on, the board is catching up with your group.");
    else notify(who ? `It's ${who}'s turn at Station ${k}. Stations go 3, then 2, then 1.` : `Nobody runs Station ${k} right now, so the line waits there.`);
  }

  /** Runs a move. In a group, what the engine applied goes to the shared log too. */
  function played<T>(run: () => T): T {
    if (!group) return run();
    const from = session.game;
    session.recorder = [];
    try {
      return run();
    } finally {
      const sent = session.recorder;
      session.recorder = null;
      if (sent.length > 0) group.sent(sent, from);
    }
  }

  function toggleSide(force?: boolean): void {
    const open = force ?? !root.classList.contains("is-side-open");
    root.classList.toggle("is-side-open", open);
    sideBtn.setAttribute("aria-expanded", String(open));
  }

  // ---------- The engine's steps for the active station ----------

  function steps(): Step[] {
    const k = session.active;
    const p = session.pressed;
    const list: Step[] = [
      { kind: "finish", label: "Finish", needed: session.finishDue(), done: p.has("finish"), blocked: session.isDown(k) && session.canFinish() },
      { kind: "start", label: "Start next", needed: session.startWouldMove() && session.stepOpen("start"), done: p.has("start") },
    ];
    const pass = transferLabel(mode, k);
    if (pass) list.push({ kind: "transfer", label: pass, needed: session.hasTransfer() && session.stepOpen("transfer"), done: p.has("transfer") });
    if (k === 1) {
      const r = releaseStep(session);
      list.push({ kind: "release", label: r.label, needed: r.needed, done: r.done, blocked: r.blocked, wrong: r.wrong });
    }
    return list;
  }

  /** What the hand off would do, from the engine's own preview: jobs fetched and jobs shipped. */
  function passPreview(): { fetched: number; shipped: number } {
    const after = session.previewTransfer();
    const k = session.active;
    return {
      fetched: (after.zones[`inbound.${k}`]?.length ?? 0) - (session.state.zones[`inbound.${k}`]?.length ?? 0),
      shipped: after.shippedNow.length + after.shipped - session.state.shipped,
    };
  }

  function instruction(step: Step | undefined): string {
    const k = session.active;
    const release = releaseStep(session);
    if (release.wrong && k === 1) {
      if (mode === "conwip") return `A job came in without a card, so the floor is over the cap of ${session.totalCards}. Rewind to undo it, or press End turn and see what Check round says.`;
      if (session.hasCards) return "A job came in without a card. Rewind to undo it, or press End turn and see what Check round says.";
      return "You brought in more jobs than the plan says. Rewind to undo it, or press End turn and see what Check round says.";
    }
    if (!step && k === 1 && session.hasCards && session.freeCards === 0 && !session.pressed.has("release")) {
      if (mode === "conwip") return `No card is free: all ${session.totalCards} are on jobs and the floor is full, so no new job comes in. Press End turn.`;
      if (mode === "kanban1") return "No raw card is free, so no new job comes in. Press End turn.";
      return "No blue card is free at Station 1, so no new job comes in. Press End turn.";
    }
    if (!step && k === 1 && mode === "mrp" && session.ruleReleaseTotal() === 0) return "The plan brings in no new jobs this round. Press End turn to finish the round.";
    if (!step && session.isDown(k)) return `Station ${k} is down, so its machine can't finish anything this round. Press End turn to ${k > 1 ? `hand over to Station ${k - 1}` : "finish the round"}.`;
    if (!step) return k > 1 ? `That's everything for Station ${k}. Press End turn to hand over to Station ${k - 1}.` : "That's everything for Station 1. Press End turn to finish the round.";
    if (step.kind === "finish") return `Click the ${STATION_NAMES[k]} to finish its job.`;
    if (step.kind === "start" && session.isDown(k)) return `Station ${k} is down, but the rules still load its empty machine. Click the rack waiting for Station ${k} to start the next job.`;
    if (step.kind === "start") {
      if (mode === "kanban1") return `Click the rack waiting for Station ${k} to start the next job with one of Station ${k}'s cards.`;
      if (mode === "kanban2") return `Click the rack waiting for Station ${k} to start the next job with a pink card.`;
      return `Click the rack waiting for Station ${k} to start the next job.`;
    }
    if (step.kind === "transfer") {
      if (mode !== "kanban2") return "Click the truck to ship the finished job.";
      const { fetched, shipped } = passPreview();
      if (fetched > 0 && shipped > 0) return "Click the truck to fetch from Station 2 and ship.";
      if (fetched > 0) return `Click Station ${k - 1}'s finished pile to fetch ${fetched === 1 ? "the job" : `${fetched} jobs`} with your blue cards.`;
      return "Click the truck to ship the finished job.";
    }
    const more = session.ruleReleaseCount();
    if (mode === "push") return "Click the raw stock to bring in this round's new job.";
    if (mode === "mrp") return `Click the raw stock to bring in a job. The plan says ${session.ruleReleaseTotal()} this round, ${more} to go.`;
    const free = more === 1 ? "1 card is free." : `${more} cards are free.`;
    if (mode === "kanban1") return `Click the card post to bring in a job. ${more === 1 ? "1 raw card is free." : `${more} raw cards are free.`}`;
    if (mode === "kanban2") return `Click the card post to bring in a job. ${more === 1 ? "1 blue card is free." : `${more} blue cards are free.`}`;
    return `Click the card post to bring in a job. ${free}`;
  }

  function actionable(): string[] {
    if (session.round > rounds()) return [];
    const k = session.active;
    const keys = [`machine.${k}`, `pile.${k}`];
    if (k === 3) keys.push("ship.3");
    if (mode === "kanban2" && k > 1) keys.push(`fetch.${k}`);
    if (k === 1) keys.push("release.1");
    return keys;
  }

  // ---------- Drawing ----------

  function holdLabel(status: HoldStatus): string {
    return status === "up" ? HOLD_WORDS.takeDown : status === "goingDown" ? HOLD_WORDS.cancel : status === "held" ? HOLD_WORDS.bringUp : HOLD_WORDS.comingUp;
  }

  function drawFloorWords(): void {
    const s = session.state;
    const cap = session.hasCards;
    rawWord.textContent = cap ? "Raw stock" : tapWords("Raw stock, click to bring in");
    // The count over the post: free cards in the release loop, or the plan where there are no cards.
    if (mode === "push") freeCount.replaceChildren(h("b", {}, "1"), h("small", {}, "New job each round"));
    else if (mode === "mrp") {
      const plan = session.planFor(Math.min(session.round, rounds()));
      freeCount.replaceChildren(h("b", {}, String(plan)), h("small", {}, "Planned this round"));
    } else if (mode !== "conwip") {
      freeCount.replaceChildren(h("b", {}, String(session.freeCards), h("em", {}, ` of ${session.releaseCards}`)), h("small", {}, mode === "kanban1" ? "Free raw cards" : "Free move cards"));
    }
    freeCount.dataset.anchor = cap ? "cards" : "raw.top";
    for (const [i, el] of outCounts.entries()) {
      el.hidden = mode !== "kanban2";
      el.querySelector("b")!.textContent = String(s.zones[`outbound.${i + 1}`]?.length ?? 0);
    }
    for (const [i, el] of boxChips.entries()) {
      const k = i + 1;
      const chips: HTMLElement[] = [];
      const own = (look: string, box: string, of: number) =>
        h("span", { class: `card-chip card-${look}`, title: "" }, h("i", { "aria-hidden": "true" }, look === "P" ? "P" : look === "M" ? "M" : String(k)), h("b", {}, String(session.boxCards(box))), h("em", {}, ` of ${of}`));
      const params = session.settings.params;
      if (mode === "kanban1" && Array.isArray(params.cards)) chips.push(own("K", `box.K.${k}`, params.cards[k]!));
      if (mode === "kanban2" && Array.isArray(params.production) && Array.isArray(params.move)) {
        chips.push(own("P", `box.P.${k}`, params.production[k - 1]!));
        if (k > 1) chips.push(own("M", `box.M.${k}`, params.move[k - 1]!));
      }
      el.hidden = chips.length === 0;
      el.replaceChildren(...(chips.length > 0 ? [h("small", {}, "Free cards"), ...chips] : []));
    }
    const over = session.round > rounds();
    if (over) selected = null;
    machinePanel.hidden = selected === null;
    root.classList.toggle("is-panel-open", selected !== null);
    root.classList.toggle("is-checking", check !== null && !over);
    if (selected !== null) {
      const k = selected;
      const status = session.holdStatus(k);
      panelTitle.textContent = `Station ${k}, the ${STATION_NAMES[k]}`;
      panelState.textContent =
        status === "held" ? "Down until you bring it back up." : status === "goingDown" ? "Goes down at the start of next round." : status === "comingUp" ? "Down now, back up at the start of next round." : session.isDown(k) ? "Broken down this round." : (session.state.zones[`machine.${k}`]?.length ?? 0) > 0 ? "Running, with a job in it." : "Running, waiting for work.";
      if (group && !ownStation(k)) {
        const who = group.runner(k);
        panelState.textContent += who ? ` Only ${who} can take it down or bring it up.` : " Nobody runs this station right now.";
      }
      panelBtn.textContent = holdLabel(status);
      panelBtn.dataset.status = status;
      panelBtn.disabled = paused || autoplaying || status === "comingUp" || !ownStation(k);
      machinePanel.dataset.station = String(k);
    }
    for (const k of [1, 2, 3]) {
      const status = session.holdStatus(k);
      const tag = downTags[k - 1]!;
      tag.hidden = status === "up";
      tag.dataset.status = status;
      tag.textContent = status === "held" ? HOLD_WORDS.tagDown : status === "goingDown" ? HOLD_WORDS.tagGoingDown : status === "comingUp" ? `${HOLD_WORDS.tagDown}, ${HOLD_WORDS.tagComingUp.toLowerCase()}` : "";
    }
  }

  function draw(animate = true): void {
    const s = session.state;
    const over = session.round > rounds();
    stage.show(viewOf(session), animate);
    stage.setActionable(actionable());
    stage.setFocus(check && (check.kind === "mistake" || check.kind === "stillToDo") ? { zone: check.first.zone, tone: check.kind === "mistake" ? "wrong" : "todo" } : null);

    levelNum.textContent = String(MODE_IDS.indexOf(mode) + 1);
    levelTitle.textContent = copy().title;
    levelGoal.textContent = copy().goal;
    heading.textContent = `Hand play: ${copy().name}`;
    const shownRound = Math.min(session.round, rounds());
    roundLabel.replaceChildren("Round ", h("b", {}, String(shownRound)), ` of ${rounds()}`);
    pips.replaceChildren(...Array.from({ length: rounds() }, (_, i) => h("i", { class: i + 1 < session.round ? "is-done" : i + 1 === session.round ? "is-now" : "" })));
    // MRP's plan, one number over each round, so the player can see what is coming.
    planRow.hidden = mode !== "mrp";
    if (mode === "mrp") {
      planRow.replaceChildren(
        h("span", { class: "plan-label" }, "Plan"),
        ...Array.from({ length: rounds() }, (_, i) => h("i", { class: i + 1 === session.round ? "is-now" : "", "aria-label": `Round ${i + 1}: ${session.planFor(i + 1)} planned` }, String(session.planFor(i + 1)))),
      );
    }
    const onFloor = session.floorJobs();
    const cap = session.hasCards ? session.totalCards : null;
    inUse.replaceChildren(String(onFloor), h("small", {}, cap !== null ? ` of ${cap} max` : onFloor === 1 ? " job" : " jobs"));
    floorStat.classList.toggle("is-full", cap !== null && onFloor === cap);
    floorStat.classList.toggle("is-over", cap !== null && (onFloor > cap || session.bareJobs() > 0));
    // In a group the round is played for you only when you run every station.
    autoBtn.hidden = session.round < 4 || over || (group !== null && group.stations().length < 3);
    const offCap = releaseStep(session).wrong;
    // Playing on from a board over the cap would hide the mistake, so the round waits for a rewind.
    autoBtn.disabled = autoplaying || paused || offCap;
    autoBtn.title = offCap ? "Rewind to fix the floor first" : "";
    for (const [i, el] of counts.entries()) {
      const n = s.zones[`inbound.${i + 1}`]?.length ?? 0;
      el.querySelector("b")!.textContent = String(n);
    }
    drawFloorWords();
    plates.forEach((el, i) => {
      if (group) {
        const k = i + 1;
        const holds = group.stations().includes(k);
        el.textContent = holds ? `Station ${k}: You` : `Station ${k}: ${group.runner(k) ?? "Nobody"}`;
        el.classList.toggle("is-mine", holds);
      }
      el.classList.toggle("is-active", !over && session.active === i + 1);
      el.classList.toggle("is-selected", selected === i + 1);
      el.classList.toggle("is-held", session.heldBy(i + 1) > 0);
    });
    tokens.forEach((el, i) => {
      el.classList.toggle("is-now", !over && session.active === i + 1);
      el.classList.toggle("is-done", !over && session.active < i + 1);
      if (group) el.classList.toggle("is-mine", group.stations().includes(i + 1));
    });
    if (group) {
      const who = group.runner(session.active);
      turnWho.textContent = over ? "Shift over" : !group.ready() ? "Catching up" : mineNow() ? "Your turn" : who ? `${who}'s turn` : "Nobody's turn";
      turnWho.classList.toggle("is-mine", !over && mineNow());
    }

    const list = steps();
    const next = list.find((st) => st.needed);
    endTurnBtn.classList.toggle("is-ready", !over && !next);
    endTurnBtn.disabled = over || paused || autoplaying || !mineNow();
    checkBtn.disabled = over || (session.turnEnds.length === 0 && session.pressed.size === 0 && session.presses.length === 0);
    rewindBtn.disabled = !session.canRewind() || (group !== null && !group.ready());

    // The coach: one thing to do next, or Check round's finding.
    coach.classList.remove("is-check");
    coach.style.removeProperty("--tone");
    coachRule.hidden = true;
    coachAction.replaceChildren();
    if (over) {
      coachChip.textContent = copy().name;
      coachEyebrowText.textContent = "Complete";
      coachSaid.textContent = "";
      coachLine.textContent = `The shift is over. Your line shipped ${s.shipped === 1 ? "1 job" : `${s.shipped} jobs`}.`;
      coachSteps.hidden = true;
      coachAction.append(h("button", { class: "game-btn is-primary", type: "button", onclick: () => (ending.hidden = false) }, "See your results"));
    } else if (check) {
      const words = checkWords(check);
      coach.classList.add("is-check");
      coach.style.setProperty("--tone", words.tone === "good" ? "var(--lamp-run)" : words.tone === "todo" ? "var(--lamp-amber)" : "var(--lamp-down)");
      coachChip.textContent = words.tone === "good" ? "All good" : words.tone === "todo" ? "Still to do" : "Off track";
      coachEyebrowText.textContent = "Check round";
      coachSaid.textContent = "";
      coachLine.textContent = `${words.heading}. ${words.body}`;
      if (words.rule) {
        coachRule.hidden = false;
        coachRule.replaceChildren(h("b", {}, "The rule: "), words.rule);
      }
      coachSteps.hidden = words.tone !== "todo";
      if (check.kind === "mistake") {
        const r = check.round;
        coachAction.append(h("button", { class: "game-btn", type: "button", "data-fix": "", onclick: () => rewindTo(r) }, `Rewind to round ${r} to fix it`));
      }
    } else if (group && !mineNow()) {
      // A teammate's turn: who is playing, and when this player's own turn comes. The steps are theirs to follow.
      const k = session.active;
      const who = group.runner(k);
      const mineNext = nextOwnTurn();
      coachChip.textContent = `Station ${k}`;
      coachEyebrowText.textContent = !group.ready() ? "Catching up" : who ? `${who}'s turn` : "Nobody on it";
      coachSaid.textContent = "";
      coachLine.textContent = !group.ready()
        ? "Loading your group's moves so far."
        : who
          ? `${who} is playing Station ${k}. Watch the line.${mineNext !== null ? ` Your next turn is Station ${mineNext}.` : ""}`
          : `Nobody runs Station ${k} right now. A teammate can join with your group code, or ask your instructor.`;
      coachSteps.hidden = true;
    } else {
      coachChip.textContent = `Station ${session.active}`;
      coachEyebrowText.textContent = session.turn === 0 && session.pressed.size === 0 ? "Goes first" : "Your turn";
      // A refusal or a nudge is the one thing to read, so it takes the main line on its own.
      coachSaid.textContent = "";
      coachLine.textContent = tapWords(confirm ? said : instruction(next));
      coachSteps.hidden = false;
    }
    coachSteps.replaceChildren(
      ...list.map((st, i) => h("li", { class: st === next ? "is-now" : st.wrong ? "is-wrong" : st.blocked ? "is-blocked" : st.done ? "is-done" : "" }, h("i", {}, st.blocked ? "×" : st.done && st !== next ? "✓" : String(i + 1)), st.label)),
    );

    // Keyboard and screen reader actions mirror the clickable line.
    const k = session.active;
    const pass = transferLabel(mode, k);
    const buttons: [string, string, () => Outcome][] = over || !mineNow()
      ? []
      : [
          ["finish", `Finish the job at Station ${k}`, () => session.finish()],
          ["start", `Start the next job at Station ${k}`, () => session.start()],
          ...(pass ? ([["transfer", k === 3 && mode !== "kanban2" ? "Ship finished jobs" : `${pass} at Station ${k}`, () => session.transfer()]] as [string, string, () => Outcome][]) : []),
          ...(k === 1 ? ([["release", "Bring in a job", () => session.releaseOne()]] as [string, string, () => Outcome][]) : []),
        ];
    actions.replaceChildren(
      ...buttons.map(([kind, label, run]) => h("button", { class: "game-btn", type: "button", "data-action": kind, onclick: () => (kind === "release" ? bringIn() : act(run)) }, label)),
      // Keyboard and screen reader users open the machine panel from here, as a click on a machine does.
      ...(over ? [] : [1, 2, 3].map((n) => h("button", { class: "game-btn", type: "button", "data-select": String(n), onclick: () => select(n, true) }, `Station ${n}'s machine: take down or bring up`))),
    );

    root.dataset.mode = mode;
    root.dataset.round = String(session.round);
    root.dataset.active = String(session.active);
    root.dataset.shipped = String(s.shipped);
    root.dataset.free = String(session.freeCards);
    root.dataset.floor = String(onFloor);
    placeLabels();
    if (over && ending.hidden && !ending.dataset.shown) showEnding();
  }

  function placeLabels(): void {
    const anchors = stage.anchors();
    // Where no card post stands, the plan count sits over the raw stock instead.
    const rawTop = anchors.raw;
    if (rawTop) anchors["raw.top"] = { x: rawTop.x, y: rawTop.y - stage.unit() * 5.2, visible: rawTop.visible };
    root.style.setProperty("--u", `${stage.unit().toFixed(2)}px`);
    const phone = fit !== "desk";
    const wide = stageEl.clientWidth;
    const placed: Placed[] = [];
    for (const el of [...labels.querySelectorAll<HTMLElement>("[data-anchor]"), ...stationRows]) {
      const a = anchors[el.dataset.anchor!];
      if (!a) continue;
      let { x, y } = a;
      if (phone) {
        // A phone's board is small, so a station's card row hangs right under its name, and every
        // word stays inside the screen even where the line runs up to its edge.
        const row = stationRows.indexOf(el as HTMLDivElement);
        if (row >= 0) y = (anchors[`plate.${row + 1}`]?.y ?? y) + plates[row]!.offsetHeight + 3;
        const half = el.offsetWidth / 2;
        x = Math.min(wide - half - 4, Math.max(half + 4, x));
      }
      el.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
      if (phone) placed.push({ el, x, y });
    }
    if (phone) spread(placed, wide, [...root.querySelectorAll(".hud-top .plate-hud, .coach, .dock")].filter((e) => e.getClientRects().length > 0).map((e) => e.getBoundingClientRect()));
    // The coach stands beside the machine it is about, on whichever side keeps the machine and the
    // top HUD clear, with a leader line to its target.
    const k = check && check.kind !== "allRight" ? check.station : session.active;
    const next = steps().find((st) => st.needed);
    const targetAnchor = check ? `top.${k}` : next?.kind === "transfer" ? "top.ship" : next?.kind === "release" ? "top.release" : `top.${k}`;
    const target = anchors[targetAnchor];
    if (!target) return;
    if (fit !== "desk") return placePhone(target);
    // Keep clear of every machine, the post, the down flags and the counts above the post and the truck, as near the target as possible.
    const avoid = [...[1, 2, 3].map((n) => stage.machineBox(n)), stage.postBox()];
    const host = stageEl.getBoundingClientRect();
    for (const el of [freeCount, shippedCount, ...downTags]) {
      if (el.hidden) continue;
      const r = el.getBoundingClientRect();
      avoid.push({ left: r.left - host.left, right: r.right - host.left, top: r.top - host.top, bottom: r.bottom - host.top });
    }
    const safeTop = (root.querySelector(".hud-top")?.getBoundingClientRect().bottom ?? 90) + 24;
    // Overlap with anything on the line costs far more than distance, so the coach covers as little as it can.
    const overlap = (x: number, y: number) =>
      avoid.reduce((sum, b) => sum + Math.max(0, Math.min(x + w, b.right + 6) - Math.max(x, b.left - 6)) * Math.max(0, Math.min(y + hgt, b.bottom + 6) - Math.max(y, b.top - 6)), 0);
    // Search the open band above the line for the least covered spot nearest the target.
    let best: { x: number; y: number; cost: number; width: number } | null = null;
    let w = 352;
    let hgt = 0;
    // The coach keeps its width on a wide window and shrinks to fit a phone's.
    for (const width of [Math.max(200, Math.min(352, innerWidth - 48 - sideWidth()))]) {
      coach.style.width = `${width}px`;
      w = width;
      hgt = coach.offsetHeight;
      const maxX = innerWidth - w - 24 - sideWidth();
      // A tall plate, such as a Check round finding, may go further down to stay clear of the counts.
      for (let y = safeTop; y <= safeTop + (hgt > 150 ? 200 : 120); y += 20) {
        for (let x = 24; x <= maxX; x += 12) {
          const cost = overlap(x, y) * 40 + Math.abs(x + w / 2 - target.x) + (y - safeTop) * 2;
          if (!best || cost < best.cost) best = { x, y, cost, width };
        }
      }
    }
    // A window too narrow for any spot still gets one: the left edge, just under the top plates.
    best ??= { x: 24, y: safeTop, cost: 0, width: w };
    coach.style.width = `${best.width}px`;
    w = best.width;
    hgt = coach.offsetHeight;
    const x = best.x;
    const y = best.y;
    coach.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    const fromX = x + w / 2 < target.x ? x + w - 2 : x + 2;
    leaderLine.setAttribute("x1", String(Math.round(fromX)));
    leaderLine.setAttribute("y1", String(Math.round(y + hgt - 2)));
    leaderLine.setAttribute("x2", String(Math.round(target.x)));
    leaderLine.setAttribute("y2", String(Math.round(target.y)));
  }

  /**
   * A phone's coach has a fixed place: over the dock when the phone is upright, at the top of the
   * rail when it is sideways. The board fits in what is left, so nothing on it is ever covered.
   */
  function placePhone(target: { x: number; y: number }): void {
    coach.style.removeProperty("width");
    coach.style.removeProperty("transform");
    const dock = root.querySelector(".hud-bottom")!.getBoundingClientRect();
    const top = root.querySelector(".hud-top")!.getBoundingClientRect();
    root.style.setProperty("--dock-room", `${Math.round(innerHeight - dock.top)}px`);
    root.style.setProperty("--hud-bottom", `${Math.round(top.bottom)}px`);
    const host = stageEl.getBoundingClientRect();
    const c = coach.getBoundingClientRect();
    const box = { left: c.left - host.left, right: c.right - host.left, top: c.top - host.top, bottom: c.bottom - host.top };
    root.style.setProperty("--coach-room", `${Math.round(innerHeight - c.top)}px`);
    // The leader leaves the coach's edge that faces the board, square to the target where it can.
    const portrait = fit === "portrait";
    const fromX = portrait ? Math.min(box.right - 18, Math.max(box.left + 18, target.x)) : box.left + 2;
    const fromY = portrait ? box.top + 2 : Math.min(box.bottom - 18, Math.max(box.top + 18, target.y));
    leaderLine.setAttribute("x1", String(Math.round(fromX)));
    leaderLine.setAttribute("y1", String(Math.round(fromY)));
    leaderLine.setAttribute("x2", String(Math.round(target.x)));
    leaderLine.setAttribute("y2", String(Math.round(target.y)));
    const gap = 6;
    const margins = portrait
      ? { top: Math.round(top.bottom) + gap + 26, bottom: Math.round(innerHeight - Math.min(c.top, dock.top)) + gap + 12, left: gap, right: gap }
      : { top: Math.round(top.bottom) + gap, bottom: gap, left: gap + 4, right: Math.round(innerWidth - Math.min(c.left, dock.left)) + gap };
    const same = Object.entries(margins).every(([key, v]) => Math.abs(phoneMargins[key as keyof typeof margins] - v) < 2);
    if (same) return;
    phoneMargins = margins;
    // Fitting the board again calls back here through stagefit, with the labels on the new board.
    stage.setMargins(margins);
  }

  function showEnding(): void {
    ending.dataset.shown = "true";
    const all = session.rounds.slice(0, rounds());
    const top = Math.max(1, ...all.map((r) => r.shipped));
    const perRound = all.map((r, i) => r.shipped - (i === 0 ? 0 : all[i - 1]!.shipped));
    const last = perRound.slice(-4);
    const steady = last.length === 4 && last.every((n) => n === last[0]);
    const most = Math.max(...all.map((r) => r.wip));
    const shipped = all[all.length - 1]?.shipped ?? 0;
    endEyebrow.textContent = `${copy().name} complete`;
    const downRounds = (r: number) => [1, 2, 3].filter((n) => (session.game.roundStarts[r - 1]?.heldBy[n] ?? 0) > 0 || (session.game.roundStarts[r - 1]?.downLeft[n] ?? 0) > 0);
    const anyDown = all.some((r) => downRounds(r.round).length > 0);
    endTitle.textContent = mode === "conwip" && !anyDown ? "The line is flowing" : "Here's how your line ran";
    const lines: (string | Node)[] = [`Your line shipped `, h("b", {}, shipped === 1 ? "1 job" : `${shipped} jobs`), ` in ${rounds()} rounds.`];
    const lesson = mode === "conwip" ? [] : modeLesson(session, all);
    if (mode === "conwip" || lesson.length === 0) {
      if (steady && last[0] === 1) lines.push(` From round ${rounds() - 3} on it shipped one job every round, as fast as machines that each finish one job a round can go.`);
      else if (steady) lines.push(` For the last four rounds it shipped ${last[0]} jobs every round.`);
    }
    const capWords =
      mode === "conwip"
        ? most <= session.totalCards
          ? `The floor never held more than ${most} jobs at the end of a round. That's the cards at work: with ${session.totalCards} cards and a card on every job, it can't hold more.`
          : `The floor reached ${most} jobs, more than the ${session.totalCards} cards, because some jobs came in without a card. Check round shows where.`
        : "";
    // A round where nothing shipped is explained from the player's own board, not assumed.
    const flat = all.filter((r, i) => i > 0 && perRound[i] === 0).map((r) => r.round);
    const flatDown = flat.filter((r) => downRounds(r).length > 0);
    const gap =
      flatDown.length > 0
        ? `No job shipped in round ${flat.join(", ").replace(/, (\d+)$/, " or $1")}. ${flatDown.length === flat.length ? "A machine was down then" : `A machine was down in round ${flatDown.join(", ").replace(/, (\d+)$/, " and $1")}`}, so work stopped behind it.`
        : mode === "conwip" && flat.length > 0
        ? `No job shipped in round ${flat.join(" or ")}: the packer had nothing to finish, because a gap further up the line had just reached it.`
        : mode !== "conwip" && flat.length > 0 && lesson.length === 0
          ? `No job shipped in round ${flat.join(", ").replace(/, (\d+)$/, " or $1")}.`
          : "";
    const verdict = checkRound(session.module, session.settings, session.turnEnds, session.presses, session.state, session.active);
    // After the last round the next turn has not been played, so only a real mistake counts against the run.
    const clean = verdict.kind !== "mistake";
    const down = stationsTakenDown(session);
    const cleanWords = clean
      ? autoRounds > 0
        ? `Clean run: every turn matched the rules, with ${autoRounds === 1 ? "1 round" : `${autoRounds} rounds`} played for you.`
        : "Clean run: every turn you played matched the rules."
      : `Check round finds a turn off the rules in round ${verdict.kind === "mistake" ? verdict.round : ""}. Rewind there to see what changed.`;
    endBody.replaceChildren(
      ...[
        h("p", {}, ...lines),
        h("span", { class: "hud-eyebrow" }, "Total shipped by the end of each round"),
        h("ol", { class: "end-tally", "aria-label": "Total shipped by the end of each round" }, all.map((r) => h("li", { class: flat.includes(r.round) ? "is-flat" : "", "aria-label": `Round ${r.round}: ${r.shipped} shipped in all` }, h("b", {}, String(r.shipped)), h("span", { style: `height: ${(r.shipped / top) * 78}%` })))),
        h("ol", { class: "end-axis", "aria-hidden": "true" }, all.map((r) => h("li", {}, String(r.round)))),
        h("span", { class: "end-axis-title", "aria-hidden": "true" }, "Round"),
        gap ? h("p", {}, gap) : null,
        ...lesson.map((line) => h("p", { "data-lesson": "" }, line)),
        capWords ? h("p", {}, capWords) : null,
        mode === "conwip" && down.length > 0 ? h("p", {}, "While a machine was down, the cards stopped new jobs from piling up in front of it. Try the same with Push to see the difference.") : null,
        h("p", { class: clean ? "end-clean" : "end-off" }, cleanWords),
      ].filter((n): n is HTMLElement => n !== null),
    );
    ending.hidden = false;
    ending.querySelector<HTMLElement>(".game-btn")?.focus();
  }

  // ---------- Actions ----------

  function act(run: () => Outcome, animate = true, anyTurn = false): void {
    if (paused || !started || session.round > rounds() || autoplaying) return;
    if (!anyTurn && !mineNow()) {
      turnNotice();
      draw(false);
      return;
    }
    confirm = null;
    const round = session.round;
    let outcome: Outcome;
    try {
      outcome = played(run);
    } catch (error) {
      notify("That move didn't go through. The line is as it was.");
      console.warn(error);
      draw(false);
      return;
    }
    check = null;
    said = outcome.kind === "turnOver" || outcome.kind === "roundOver" ? "" : outcomeWords(outcome, mode);
    draw(animate);
    if (outcome.kind === "roundOver" && session.round > round && session.round <= rounds()) showToast(round, session.state.shipped);
    else if (said) notify(said);
  }

  function endTurn(): void {
    if (paused || !started || session.round > rounds() || autoplaying) return;
    if (!mineNow()) return turnNotice();
    const next = steps().find((st) => st.needed);
    if (next && confirm !== "end") {
      confirm = "end";
      check = null;
      said = `The rules still call for one more step here: ${next.label.toLowerCase()}. Press End turn again to skip it anyway.`;
      draw(false);
      return;
    }
    confirm = null;
    act(() => session.endTurn());
  }

  function bringIn(): void {
    if (!mineNow()) return turnNotice();
    const noCard = session.hasCards && session.freeCards === 0;
    const pastPlan = !session.hasCards && session.ruleReleaseCount() === 0;
    if ((noCard || pastPlan) && confirm !== "release") {
      confirm = "release";
      check = null;
      if (session.hasCards) stage.shakePost();
      said = noCard
        ? mode === "conwip"
          ? `No free card: all ${session.totalCards} are on jobs, so nothing comes in until a job ships. Click again to push one in without a card.`
          : mode === "kanban1"
            ? "No raw card is free, so nothing comes in until Station 1 starts a job and sends one home. Click again to push one in without a card."
            : "No blue card is free at Station 1, so nothing comes in until Station 2 fetches a job. Click again to push one in without a card."
        : mode === "push"
          ? "Push brings in one job a round, and this round's job is in. Click again to bring in one more anyway."
          : `The plan says ${session.ruleReleaseTotal() === 1 ? "1 job" : `${session.ruleReleaseTotal()} jobs`} this round, and that's what came in. Click again to bring in one more anyway.`;
      draw(false);
      return;
    }
    confirm = null;
    act(() => session.releaseOne());
    if (noCard && mode === "conwip") notify("That job came in with no card, so the floor now holds more jobs than there are cards. That's how push works, and Check round will flag it.");
    else if (noCard) notify("That job came in with no card. That's how push works, and Check round will flag it.");
    else if (pastPlan) notify(mode === "push" ? "That's one more than push brings in. Check round will flag it." : "That's one more than the plan. Check round will flag it.");
  }

  function toggleHold(k: number): void {
    if (paused || !started || session.round > rounds() || autoplaying) return;
    const status = session.holdStatus(k);
    if (status === "comingUp" || !ownStation(k)) return;
    // A machine is its station's to take down, on any turn, as in a solo game. In a group the hold is
    // signed by the station, so whoever runs it later, after a teammate joins or leaves, can bring it back up.
    if (group) session.holder = k;
    act(() => (status === "up" ? session.hold(k) : session.release(k)), false, true);
    panelBtn.focus({ preventScroll: true });
  }

  function pulse(el: HTMLElement): void {
    el.classList.remove("is-pulse");
    void el.offsetWidth;
    el.classList.add("is-pulse");
  }

  const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

  /** Plays the rest of the round by the rules, one engine step at a time, so the player can watch it. */
  async function autoRound(): Promise<void> {
    if (autoplaying || paused || !started || session.round > rounds()) return;
    if (group && group.stations().length < 3) return;
    if (!mineNow()) return turnNotice();
    autoplaying = true;
    check = null;
    confirm = null;
    const round = session.round;
    autoRounds++;
    draw(false);
    try {
      // In a group the loop stops when the board is rebuilt from the log, or the turn is no longer this player's.
      const playing = session;
      for (let guard = 0; guard < 80 && session.round === round && session === playing && mineNow(); guard++) {
        const outcome = played(() => session.autoStep());
        said = "";
        draw(true);
        if (outcome.kind === "roundOver" && session.round <= rounds()) showToast(round, session.state.shipped);
        else if (outcome.kind !== "turnOver") notify(outcomeWords(outcome, mode));
        while (stage.animating) await wait(60);
        await wait(still ? 0 : 260);
        if (!alive) return;
      }
    } catch (error) {
      notify("The line stopped partway. Everything up to here still stands.");
      console.warn(error);
    } finally {
      autoplaying = false;
      if (alive) draw(false);
    }
  }

  function rewindTo(round: number): void {
    if (group) {
      // One entry in the shared log, so teammates read one notice.
      if (!group.ready()) return turnNotice();
      played(() => session.rewindTo(round));
    } else {
      let guard = 0;
      while (session.round > round && guard++ < 50) session.rewind();
      if (!session.roundUntouched()) session.rewind();
    }
    check = null;
    confirm = null;
    said = "";
    notify(`Back to the start of round ${session.round}.`);
    delete ending.dataset.shown;
    ending.hidden = true;
    draw(false);
  }

  function clearToast(): void {
    window.clearTimeout(toastTimer);
    toast.classList.remove("is-on");
  }

  /** Opens the machine panel on a station, or closes it. */
  function select(k: number | null, focus = false): void {
    selected = k;
    draw(false);
    if (focus && k !== null) panelBtn.focus({ preventScroll: true });
  }

  function pickTarget(target: Target): void {
    if (paused || !started || session.round > rounds() || autoplaying) return;
    const k = session.active;
    const mine = actionable().includes(targetKey(target));
    // A click on a machine opens its panel, unless it is the active machine's finish move, which comes first.
    const finishing = target.kind === "machine" && mine && session.canFinish() && mineNow();
    selected = target.kind === "machine" && !finishing ? target.station : null;
    if (target.kind === "machine" && !finishing) {
      check = null;
      confirm = null;
      draw(false);
      return;
    }
    if (!mine) {
      check = null;
      confirm = null;
      notify(`It's Station ${k}'s turn. Stations go 3, then 2, then 1.`);
      draw(false);
      return;
    }
    if (!mineNow()) {
      check = null;
      confirm = null;
      turnNotice();
      draw(false);
      return;
    }
    if (target.kind === "machine") act(() => session.finish());
    else if (target.kind === "pile") act(() => session.start());
    else if (target.kind === "ship" || target.kind === "fetch") act(() => session.transfer());
    else bringIn();
  }

  function runCheck(): void {
    check = checkRound(session.module, session.settings, session.turnEnds, session.presses, session.state, session.active);
    // A phone's finding needs the room, so the last move's toast makes way for it.
    if (fit !== "desk") clearToast();
    draw(false);
  }

  function rewind(): void {
    if (!session.canRewind()) return;
    if (group && !group.ready()) return turnNotice();
    const outcome = played(() => session.rewind());
    check = null;
    said = "";
    confirm = null;
    notify(outcomeWords(outcome, mode));
    delete ending.dataset.shown;
    ending.hidden = true;
    draw(false);
  }

  /** A fresh game in the current mode, with the floor set up for it. */
  function newGame(): void {
    session = new HandSession(mode);
    stage.configure(boardSetup(session));
    autoRounds = 0;
    confirm = null;
    clearToast();
    check = null;
    said = "";
    delete ending.dataset.shown;
    ending.hidden = true;
  }

  function restart(): void {
    newGame();
    setPaused(false);
    draw(false);
  }

  // ---------- The mode picker ----------

  function drawPicker(): void {
    const c = MODE_COPY[picked];
    for (const btn of pickerButtons) {
      const on = btn.dataset.pick === picked;
      btn.setAttribute("aria-checked", String(on));
      btn.classList.toggle("is-on", on);
      btn.tabIndex = on ? 0 : -1;
    }
    introTitle.textContent = c.name;
    const key: [string, string][] = [["var(--crate)", "A job"]];
    if (picked === "conwip") key.push(["var(--card-stock)", "Its card"]);
    if (picked === "kanban1") key.push(["var(--card-stock)", "A card, marked with the station that owns it, or R for a raw card"]);
    if (picked === "kanban2") key.push([PRODUCTION_PINK, "Production card, P"], ["var(--card-stock)", "Move card, M"]);
    key.push(["var(--signal)", "Whose turn it is"]);
    introBody.replaceChildren(
      ...c.intro.map((line, i) => (i === 0 && picked === "conwip" ? h("p", {}, "This line runs on CONWIP: every job on the floor carries one of ", h("b", {}, "7 cards"), ", so a new job comes in only when a job ships and frees up its card.") : h("p", {}, tapWords(line)))),
      h("span", { class: "hud-eyebrow" }, "Each turn, in order"),
      h("ol", { class: "mode-rules" }, c.rules.map((rule) => h("li", {}, tapWords(rule)))),
      h("ul", { class: "intro-key" }, key.map(([color, words]) => h("li", {}, h("i", { style: `background: ${color}` }), words))),
      h("p", {}, h("b", {}, "Your goal: "), c.goal.replace(/^Goal: /, "").replace(/^./, (ch) => ch.toLowerCase()), "."),
    );
    if (group) introBody.append(h("p", { class: "group-hands", "data-group-hands": "" }, handsWords()));
  }

  /** Who runs what in a group, said once before the shift. */
  function handsWords(): string {
    if (!group) return "";
    const own = [...group.stations()].sort((a, b) => a - b);
    const list = (ks: number[]) => (ks.length === 1 ? `Station ${ks[0]}` : `Stations ${ks.slice(0, -1).join(", ")} and ${ks[ks.length - 1]}`);
    if (own.length === 3) return "You run all three stations, so every turn is yours. Teammates who join later take some of them.";
    // Each teammate once, with every station they run.
    const byRunner = new Map<string, number[]>();
    for (const k of [1, 2, 3].filter((n) => !own.includes(n))) {
      const who = group.runner(k) ?? "Nobody";
      byRunner.set(who, [...(byRunner.get(who) ?? []), k]);
    }
    const others = [...byRunner].map(([who, ks]) => `${who} runs ${list(ks)}.`);
    return `${own.length > 0 ? `You run ${list(own)}.` : "You run no station right now."} ${others.join(" ")} Turns go 3, 2, 1, so watch the line while a teammate plays.`;
  }

  function pick(id: ModeId): void {
    picked = id;
    drawPicker();
  }

  function openPicker(): void {
    picked = mode;
    paused = false;
    pause.hidden = true;
    ending.hidden = true;
    started = false;
    drawPicker();
    intro.hidden = false;
    intro.querySelector<HTMLElement>(".mode-tile.is-on")?.focus();
    draw(false);
  }

  function begin(): void {
    // A group's game is the shared log's, so going to the line never starts it over.
    if (!group && (picked !== mode || session.turnEnds.length > 0 || session.pressed.size > 0 || session.presses.length > 0)) {
      mode = picked;
      newGame();
    }
    started = true;
    intro.hidden = true;
    draw(false);
    endTurnBtn.focus({ preventScroll: true });
  }

  function setPaused(on: boolean): void {
    paused = on;
    pause.hidden = !on;
    if (on) pause.querySelector<HTMLElement>(".game-btn")?.focus();
    draw(false);
  }

  /** What a move did, said once in the toast above the dock, so the coach stays short. */
  function notify(text: string): void {
    toast.replaceChildren(tapWords(text));
    toast.classList.add("is-on");
    window.clearTimeout(toastTimer);
    // Long enough to read: about a second per eight words, at least three and a half seconds.
    toastTimer = window.setTimeout(() => toast.classList.remove("is-on"), Math.min(9000, 3500 + text.length * 40));
  }

  function showToast(round: number, shipped: number): void {
    toast.replaceChildren(`Round ${round} done. `, h("b", {}, shipped === 1 ? "1 job" : `${shipped} jobs`), " shipped so far.");
    toast.classList.add("is-on");
    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => toast.classList.remove("is-on"), 2200);
  }

  const onKey = (event: KeyboardEvent) => {
    // A group's picker is the instructor's, so the arrow keys can't change the rules on show.
    if (!intro.hidden && !group && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
      // Arrow keys move through the picker, as in any radio group.
      const i = MODE_IDS.indexOf(picked);
      const next = MODE_IDS[(i + (event.key === "ArrowDown" ? 1 : MODE_IDS.length - 1)) % MODE_IDS.length]!;
      event.preventDefault();
      pick(next);
      intro.querySelector<HTMLElement>(".mode-tile.is-on")?.focus();
      return;
    }
    if (event.key === "Escape") {
      if (selected !== null && !paused) select(null);
      // A group game never pauses, since the line is everyone's.
      else if (started && ending.hidden && !group) setPaused(!paused);
      return;
    }
    if (event.code === "Space" && started && !paused && ending.hidden) {
      const tag = (event.target as HTMLElement | null)?.tagName;
      if (tag === "BUTTON" || tag === "A") return;
      event.preventDefault();
      endTurn();
    }
  };
  const onTheme = () => {
    stage.retheme();
    draw(false);
  };
  const onFit = () => {
    if (fitOf() !== fit) applyFit();
    placeLabels();
  };
  // The group's panel folds away on a narrow window, and the board takes the room back.
  let sideShown = sideWidth();
  const onSide = () => {
    if (sideWidth() === sideShown) return;
    sideShown = sideWidth();
    if (fit === "desk") stage.setMargins({ right: 28 + sideShown });
  };
  // With the on screen keyboard up, a phone's group panel shrinks to the room left above it, so the
  // chat box stays in view while the player types.
  const viewport = window.visualViewport;
  const onViewport = () => {
    if (!viewport || fit === "desk") return;
    root.style.setProperty("--viewport-h", `${Math.round(viewport.height)}px`);
    root.style.setProperty("--viewport-top", `${Math.round(viewport.offsetTop)}px`);
  };
  if (group && viewport) {
    viewport.addEventListener("resize", onViewport);
    viewport.addEventListener("scroll", onViewport);
  }
  window.addEventListener("keydown", onKey);
  window.addEventListener("themechange", onTheme);
  stageEl.addEventListener("stagefit", onFit);
  window.addEventListener("resize", onFit);
  if (group) window.addEventListener("resize", onSide);

  const teardown = () => {
    alive = false;
    window.removeEventListener("keydown", onKey);
    window.removeEventListener("themechange", onTheme);
    window.removeEventListener("resize", onFit);
    window.removeEventListener("resize", onSide);
    viewport?.removeEventListener("resize", onViewport);
    viewport?.removeEventListener("scroll", onViewport);
    window.clearTimeout(toastTimer);
    stage.destroy();
  };
  try {
    drawPicker();
    draw(false);
  } catch (error) {
    // A group's board that can't start leaves nothing listening, since a key press there would send moves.
    if (group) teardown();
    throw error;
  }
  const sideClose = group ? h("button", { class: "game-btn group-side-close", type: "button", onclick: () => toggleSide(false) }, "Back to the line") : null;
  if (sideClose) group?.side.prepend(sideClose);
  return {
    title: "Hand play",
    nav: "play",
    root,
    get session() {
      return session;
    },
    show(next, animate) {
      session = next;
      check = null;
      confirm = null;
      said = "";
      // A rewind may take the line back from the end of the shift.
      if (session.round <= rounds()) {
        delete ending.dataset.shown;
        ending.hidden = true;
      }
      if (!intro.hidden) drawPicker();
      draw(animate);
    },
    notify,
    refresh() {
      if (!intro.hidden) drawPicker();
      draw(false);
    },
    destroy() {
      teardown();
      sideClose?.remove();
    },
  };
}
