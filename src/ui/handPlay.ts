/**
 * Hand play, item 30, as a game: the player runs CONWIP on three stations by clicking the line
 * itself. Every outcome comes from the engine through src/board/session.ts, Check round compares
 * the board with a clean copy (src/board/checkRound.ts), and the 3D board (src/board/three) only
 * draws what the engine decided. Where WebGL is missing, the flat board takes over.
 */
import "../board/game.css";
import { checkRound } from "../board/checkRound";
import { checkWords, outcomeWords, STATION_NAMES } from "../board/copy";
import { HandSession, type Outcome, type StepKind } from "../board/session";
import { Stage, targetKey, webglAvailable, type BoardView, type Target } from "../board/three/stage";
import { h, svg } from "./dom";
import { handPlayFlatScreen } from "./handPlayFlat";
import type { Screen } from "./screen";

const ROUNDS = 8;
const THEME_KEY = "ops-sim-theme";

type Step = { kind: StepKind; label: string; needed: boolean; done: boolean; blocked?: boolean; wrong?: boolean };

function icon(d: string): SVGElement {
  return svg("svg", { viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d }));
}

const ICONS = {
  auto: "M4 6.5v11l7.5-5.5zm8.5 0v11l7.5-5.5z",
  check: "M9 4h6m-6 0a2 2 0 0 0-2 2H6a1 1 0 0 0-1 1v12a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V7a1 1 0 0 0-1-1h-1a2 2 0 0 0-2-2m-6 0a2 2 0 0 1 2-2h2a2 2 0 0 1 2 2M8.5 13.5l2.5 2.5 4.5-5",
  rewind: "M4 12a8 8 0 1 0 2.4-5.7M4 4v4.5h4.5",
  pause: "M8.5 5.5v13m7-13v13",
};

function arrow(): SVGElement {
  return svg("svg", { class: "token-arrow", viewBox: "0 0 16 16", "aria-hidden": "true" }, svg("path", { d: "M13 8H3m4-4L3 8l4 4" }));
}

/** The board as the engine has it, in the shape the 3D stage draws. */
function viewOf(session: HandSession): BoardView {
  const s = session.state;
  const zones: BoardView["zones"] = {};
  for (const [zone, ids] of Object.entries(s.zones)) zones[zone] = ids.map((id) => ({ id, card: !!s.jobs[id]?.card }));
  const status: BoardView["status"] = {};
  for (const k of [1, 2, 3]) status[k] = session.isDown(k) ? "down" : (s.zones[`machine.${k}`]?.length ?? 0) > 0 ? "working" : "idle";
  return { zones, freeCards: session.freeCards, totalCards: session.totalCards, shipped: s.shipped, active: session.round > ROUNDS ? null : session.active, status };
}

function savedTheme(): "system" | "light" | "dark" {
  try {
    const t = localStorage.getItem(THEME_KEY);
    return t === "light" || t === "dark" ? t : "system";
  } catch {
    return "system";
  }
}

function applyTheme(theme: "system" | "light" | "dark"): void {
  const root = document.documentElement;
  if (theme === "system") delete root.dataset.theme;
  else root.dataset.theme = theme;
  try {
    if (theme === "system") localStorage.removeItem(THEME_KEY);
    else localStorage.setItem(THEME_KEY, theme);
  } catch {
    // Storage can be blocked. The choice then lasts for this page only.
  }
  window.dispatchEvent(new Event("themechange"));
}

export function handPlayScreen(): Screen {
  if (!webglAvailable()) return handPlayFlatScreen();
  try {
    return gameScreen();
  } catch (error) {
    console.warn("3D board could not start, using the flat board", error);
    return handPlayFlatScreen();
  }
}

function gameScreen(): Screen {
  const query = new URLSearchParams(location.search);
  const lite = query.get("quality") === "full" ? false : navigator.webdriver || query.get("quality") === "lite";
  const still = query.has("still");
  const slow = Math.max(1, Number(query.get("slow") ?? 1) || 1);
  let session = new HandSession();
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

  // ---------- Frame ----------

  const stageEl = h("div", { class: "game-stage" });
  const labels = h("div", { class: "world-labels", "aria-hidden": "true" });
  const floorWord = (anchor: string, text: string) => h("span", { class: "floor-word", "data-anchor": anchor }, text);
  const plates = [1, 2, 3].map((k) => floorWord(`plate.${k}`, `Station ${k}`));
  const counts = [1, 2, 3].map((k) => h("span", { class: "floor-num", "data-anchor": `badge.${k}`, "data-count": String(k) }, h("b", {}, "0"), h("small", {}, "Waiting")));
  const freeCount = h("span", { class: "floor-num floor-num-up", "data-anchor": "cards", "data-count": "free" }, h("b", {}, "0", h("em", {}, " of 7")), h("small", {}, "Free cards"));
  const shippedCount = h("span", { class: "floor-num floor-num-up", "data-anchor": "shipped", "data-count": "shipped" }, h("b", {}, "0"), h("small", {}, "Shipped"));
  labels.append(floorWord("raw", "Raw stock"), ...plates, ...counts, freeCount, shippedCount);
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

  const roundLabel = h("span", { class: "hud-round-label" });
  const pips = h("span", { class: "round-pips", "aria-hidden": "true" });
  const inUse = h("span", { class: "hud-num" });
  const floorStat = h("div", { class: "plate-hud hud-stat", "data-stat": "floor" }, h("span", { class: "hud-eyebrow" }, "On the floor"), inUse);
  const autoBtn = h("button", { class: "end-turn auto-turn", type: "button", "data-tool": "auto", onclick: () => void autoRound() }, icon(ICONS.auto), "Play the round");
  const checkBtn = h("button", { class: "plate-hud tool", type: "button", "data-tool": "check", onclick: () => runCheck() }, icon(ICONS.check), h("span", {}, "Check round"));
  const rewindBtn = h("button", { class: "plate-hud tool", type: "button", "data-tool": "rewind", onclick: () => rewind() }, icon(ICONS.rewind), h("span", {}, "Rewind"));
  const pauseBtn = h("button", { class: "plate-hud tool tool-icon", type: "button", "aria-label": "Pause", "data-tool": "pause", onclick: () => setPaused(true) }, icon(ICONS.pause));

  const tokens = [1, 2, 3].map((k) => h("span", { class: "token", "data-token": String(k) }, String(k)));
  const endTurnBtn = h("button", { class: "end-turn", type: "button", "data-action": "end", onclick: () => endTurn() }, "End turn", h("kbd", {}, "Space"));
  const actions = h("div", { class: "action-list", role: "group", "aria-label": "Actions this turn" });

  // ---------- Overlays ----------

  const intro = h(
    "div",
    { class: "overlay", "data-overlay": "intro", hidden: started },
    h(
      "div",
      { class: "overlay-card", role: "dialog", "aria-modal": "true", "aria-labelledby": "intro-h" },
      h("span", { class: "hud-eyebrow" }, "Level 1"),
      h("h2", { id: "intro-h" }, "Learn the line"),
      h("p", {}, "This line runs on CONWIP: every job on the floor carries one of ", h("b", {}, "7 cards"), ", so a new job comes in only when a job ships and frees up its card."),
      h("p", {}, "Stations take turns from the end of the line back to the start: 3, then 2, then 1. Click a station's machine and piles to work its turn."),
      h(
        "ul",
        { class: "intro-key" },
        h("li", {}, h("i", { style: "background: var(--crate)" }), "A job"),
        h("li", {}, h("i", { style: "background: var(--card-stock)" }), "Its card"),
        h("li", {}, h("i", { style: "background: var(--signal)" }), "Whose turn it is"),
      ),
      h("p", {}, h("b", {}, "Your goal:"), " keep jobs flowing for 8 rounds."),
      h("div", { class: "overlay-actions" }, h("button", { class: "game-btn is-primary", type: "button", "data-start": "", onclick: () => begin() }, "Start the shift")),
    ),
  );
  const themeButtons = (["light", "dark", "system"] as const).map((t) =>
    h("button", { type: "button", "aria-pressed": String(savedTheme() === t), onclick: () => setTheme(t) }, t === "light" ? "Day" : t === "dark" ? "Night" : "System"),
  );
  const pause = h(
    "div",
    { class: "overlay", "data-overlay": "pause", hidden: true },
    h(
      "div",
      { class: "overlay-card", role: "dialog", "aria-modal": "true", "aria-labelledby": "pause-h" },
      h("h2", { id: "pause-h" }, "Paused"),
      h("p", {}, "Your line waits right where you left it."),
      h("span", { class: "hud-eyebrow" }, "Lighting"),
      h("div", { class: "theme-seg", role: "group", "aria-label": "Lighting" }, themeButtons),
      h(
        "div",
        { class: "overlay-actions" },
        h("button", { class: "game-btn is-primary", type: "button", onclick: () => setPaused(false) }, "Back to the line"),
        h("button", { class: "game-btn", type: "button", onclick: () => restart() }, "Start the level over"),
        h("a", { class: "game-btn", href: "#/" }, "Leave to the start"),
      ),
    ),
  );
  const endBody = h("div", { class: "end-body" });
  const ending = h(
    "div",
    { class: "overlay", "data-overlay": "end", hidden: true },
    h(
      "div",
      { class: "overlay-card", role: "dialog", "aria-modal": "true", "aria-labelledby": "end-h" },
      h("span", { class: "hud-eyebrow" }, "Level 1 complete"),
      h("h2", { id: "end-h" }, "The line is flowing"),
      endBody,
      h(
        "div",
        { class: "overlay-actions" },
        h("button", { class: "game-btn is-primary", type: "button", onclick: () => restart() }, "Play it again"),
        h("button", { class: "game-btn", type: "button", onclick: () => (ending.hidden = true) }, "Look at the line"),
        h("a", { class: "game-btn", href: "#/" }, "Back to the start"),
      ),
    ),
  );

  const root = h(
    "div",
    { class: still ? "game is-still" : "game", "data-game": "" },
    h("h1", { class: "visually-hidden", tabindex: "-1" }, "Hand play, level 1: learn the line"),
    h(
      "header",
      { class: "hud-top" },
      h(
        "div",
        { class: "plate-hud hud-level" },
        h("span", { class: "level-num", "aria-hidden": "true" }, "1"),
        h("div", { class: "hud-level-text" }, h("span", { class: "hud-title" }, "Learn the line"), h("span", { class: "hud-goal" }, "Goal: keep jobs flowing for 8 rounds")),
      ),
      h("div", { class: "plate-hud hud-round", role: "group", "aria-label": "Round" }, roundLabel, pips),
      h("div", { class: "hud-right" }, floorStat, h("div", { class: "hud-tools" }, checkBtn, rewindBtn, pauseBtn)),
    ),
    stageEl,
    h(
      "footer",
      { class: "hud-bottom" },
      h(
        "div",
        { class: "plate-hud dock" },
        h("div", { class: "turn-order", role: "group", "aria-label": "Turn order" }, h("span", { class: "hud-eyebrow" }, "Turns run", h("br"), "right to left"), tokens[0], arrow(), tokens[1], arrow(), tokens[2]),
        h("span", { class: "dock-rule", "aria-hidden": "true" }),
        endTurnBtn,
        autoBtn,
      ),
    ),
    actions,
    toast,
    intro,
    pause,
    ending,
  );
  stageEl.append(labels, leader, coach);

  const stage = new Stage(stageEl, {
    lite,
    still,
    slow,
    onPick: (t) => pick(t),
    onHover: () => {},
    // The free card count follows the post, so it ticks up as each card lands back home.
    onCardsShown: (free, landed) => {
      freeCount.querySelector("b")?.replaceChildren(String(free), h("em", {}, ` of ${session.totalCards}`));
      if (landed) pulse(freeCount);
    },
    // The shipped count moves when the crate reaches the truck, not at the click.
    onShippedShown: (shipped, arrived) => {
      shippedCount.querySelector("b")!.textContent = String(shipped);
      if (arrived) pulse(shippedCount);
    },
  });
  stage.setMargins({ top: 108, bottom: 104, left: 28, right: 28 });

  // ---------- The engine's steps for the active station ----------

  function floorJobs(): number {
    const s = session.state;
    return s.nextJobId - 1 - s.shipped;
  }

  function steps(): Step[] {
    const k = session.active;
    const p = session.pressed;
    const list: Step[] = [
      { kind: "finish", label: "Finish", needed: session.canFinish(), done: p.has("finish") },
      { kind: "start", label: "Start next", needed: session.startWouldMove(), done: p.has("start") },
    ];
    if (k === 3) list.push({ kind: "transfer", label: "Ship", needed: session.hasTransfer(), done: p.has("transfer") });
    if (k === 1) {
      const over = floorJobs() > session.totalCards;
      const blocked = session.freeCards === 0 && !p.has("release");
      list.push({ kind: "release", label: over ? "Over the cap" : blocked ? "No card" : "Bring in", needed: session.ruleReleaseCount() > 0, done: !over && p.has("release") && session.ruleReleaseCount() === 0, blocked: blocked || over, wrong: over });
    }
    return list;
  }

  function instruction(step: Step | undefined): string {
    const k = session.active;
    if (floorJobs() > session.totalCards) {
      return `A job came in without a card, so the floor is over the cap of ${session.totalCards}. Rewind to undo it, or press End turn and see what Check round says.`;
    }
    if (!step && k === 1 && session.freeCards === 0 && !session.pressed.has("release")) {
      return `No card is free: all ${session.totalCards} are on jobs and the floor is full, so no new job comes in. Press End turn.`;
    }
    if (!step) return k > 1 ? `That's everything for Station ${k}. Press End turn to hand over to Station ${k - 1}.` : "That's everything for Station 1. Press End turn to finish the round.";
    if (step.kind === "finish") return `Click the ${STATION_NAMES[k]} to finish its job.`;
    if (step.kind === "start") return `Click the rack waiting for Station ${k} to start the next job.`;
    if (step.kind === "transfer") return "Click the truck to ship the finished job.";
    const free = session.ruleReleaseCount();
    return `Click the card post to bring in a job. ${free === 1 ? "1 card is free." : `${free} cards are free.`}`;
  }

  function actionable(): string[] {
    if (session.round > ROUNDS) return [];
    const k = session.active;
    const keys = [`machine.${k}`, `pile.${k}`];
    if (k === 3) keys.push("ship.3");
    if (k === 1) keys.push("release.1");
    return keys;
  }

  // ---------- Drawing ----------

  function draw(animate = true): void {
    const s = session.state;
    const over = session.round > ROUNDS;
    stage.show(viewOf(session), animate);
    stage.setActionable(actionable());
    stage.setFocus(check && (check.kind === "mistake" || check.kind === "stillToDo") ? { zone: check.first.zone, tone: check.kind === "mistake" ? "wrong" : "todo" } : null);

    const shownRound = Math.min(session.round, ROUNDS);
    roundLabel.replaceChildren("Round ", h("b", {}, String(shownRound)), ` of ${ROUNDS}`);
    pips.replaceChildren(...Array.from({ length: ROUNDS }, (_, i) => h("i", { class: i + 1 < session.round ? "is-done" : i + 1 === session.round ? "is-now" : "" })));
    const onFloor = s.nextJobId - 1 - s.shipped;
    inUse.replaceChildren(String(onFloor), h("small", {}, ` of ${session.totalCards} max`));
    floorStat.classList.toggle("is-full", onFloor === session.totalCards);
    floorStat.classList.toggle("is-over", onFloor > session.totalCards);
    autoBtn.hidden = session.round < 4 || over;
    // Playing on from a board over the cap would hide the mistake, so the round waits for a rewind.
    autoBtn.disabled = autoplaying || paused || onFloor > session.totalCards;
    autoBtn.title = onFloor > session.totalCards ? "Rewind to fix the floor first" : "";
    for (const [i, el] of counts.entries()) {
      const n = s.zones[`inbound.${i + 1}`]?.length ?? 0;
      el.querySelector("b")!.textContent = String(n);
    }
    plates.forEach((el, i) => el.classList.toggle("is-active", !over && session.active === i + 1));
    tokens.forEach((el, i) => {
      el.classList.toggle("is-now", !over && session.active === i + 1);
      el.classList.toggle("is-done", !over && session.active < i + 1);
    });

    const list = steps();
    const next = list.find((st) => st.needed);
    endTurnBtn.classList.toggle("is-ready", !over && !next);
    endTurnBtn.disabled = over || paused || autoplaying;
    checkBtn.disabled = over || (session.turnEnds.length === 0 && session.pressed.size === 0);
    rewindBtn.disabled = !session.canRewind();

    // The coach: one thing to do next, or Check round's finding.
    coach.classList.remove("is-check");
    coach.style.removeProperty("--tone");
    coachRule.hidden = true;
    coachAction.replaceChildren();
    if (over) {
      coachChip.textContent = "Level 1";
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
    } else {
      coachChip.textContent = `Station ${session.active}`;
      coachEyebrowText.textContent = session.turn === 0 && session.pressed.size === 0 ? "Goes first" : "Your turn";
      // A refusal or a nudge is the one thing to read, so it takes the main line on its own.
      coachSaid.textContent = "";
      coachLine.textContent = confirm ? said : instruction(next);
      coachSteps.hidden = false;
    }
    coachSteps.replaceChildren(
      ...list.map((st, i) => h("li", { class: st === next ? "is-now" : st.wrong ? "is-wrong" : st.blocked ? "is-blocked" : st.done ? "is-done" : "" }, h("i", {}, st.blocked ? "×" : st.done && st !== next ? "✓" : String(i + 1)), st.label)),
    );

    // Keyboard and screen reader actions mirror the clickable line.
    const k = session.active;
    const buttons: [string, string, () => Outcome][] = over
      ? []
      : [
          ["finish", `Finish the job at Station ${k}`, () => session.finish()],
          ["start", `Start the next job at Station ${k}`, () => session.start()],
          ...(k === 3 ? ([["transfer", "Ship finished jobs", () => session.transfer()]] as [string, string, () => Outcome][]) : []),
          ...(k === 1 ? ([["release", "Bring in a job", () => session.releaseOne()]] as [string, string, () => Outcome][]) : []),
        ];
    actions.replaceChildren(...buttons.map(([kind, label, run]) => h("button", { class: "game-btn", type: "button", "data-action": kind, onclick: () => (kind === "release" ? bringIn() : act(run)) }, label)));

    root.dataset.round = String(session.round);
    root.dataset.active = String(session.active);
    root.dataset.shipped = String(s.shipped);
    root.dataset.free = String(session.freeCards);
    placeLabels();
    if (over && ending.hidden && !ending.dataset.shown) showEnding();
  }

  function placeLabels(): void {
    const anchors = stage.anchors();
    root.style.setProperty("--u", `${stage.unit().toFixed(2)}px`);
    for (const el of labels.querySelectorAll<HTMLElement>("[data-anchor]")) {
      const a = anchors[el.dataset.anchor!];
      if (a) el.style.transform = `translate(${Math.round(a.x)}px, ${Math.round(a.y)}px)`;
    }
    // The coach stands beside the machine it is about, on whichever side keeps the machine and the
    // top HUD clear, with a leader line to its target.
    const k = check && check.kind !== "allRight" ? check.station : session.active;
    const next = steps().find((st) => st.needed);
    const targetAnchor = check ? `top.${k}` : next?.kind === "transfer" ? "top.ship" : next?.kind === "release" ? "top.release" : `top.${k}`;
    const target = anchors[targetAnchor];
    if (!target) return;
    // Keep clear of every machine and of the counts above the post and the truck, as near the target as possible.
    const avoid = [...[1, 2, 3].map((n) => stage.machineBox(n)), stage.postBox()];
    for (const el of [freeCount, shippedCount]) {
      const r = el.getBoundingClientRect();
      const host = stageEl.getBoundingClientRect();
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
    for (const width of [352]) {
      coach.style.width = `${width}px`;
      w = width;
      hgt = coach.offsetHeight;
      const maxX = innerWidth - w - 24;
      for (let y = safeTop; y <= safeTop + 120; y += 20) {
        for (let x = 24; x <= maxX; x += 12) {
          const cost = overlap(x, y) * 40 + Math.abs(x + w / 2 - target.x) + (y - safeTop) * 2;
          if (!best || cost < best.cost) best = { x, y, cost, width };
        }
      }
    }
    coach.style.width = `${best!.width}px`;
    w = best!.width;
    hgt = coach.offsetHeight;
    const x = best!.x;
    const y = best!.y;
    coach.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    const fromX = x + w / 2 < target.x ? x + w - 2 : x + 2;
    leaderLine.setAttribute("x1", String(Math.round(fromX)));
    leaderLine.setAttribute("y1", String(Math.round(y + hgt - 2)));
    leaderLine.setAttribute("x2", String(Math.round(target.x)));
    leaderLine.setAttribute("y2", String(Math.round(target.y)));
  }

  function showEnding(): void {
    ending.dataset.shown = "true";
    const rounds = session.rounds.slice(0, ROUNDS);
    const top = Math.max(1, ...rounds.map((r) => r.shipped));
    const perRound = rounds.map((r, i) => r.shipped - (i === 0 ? 0 : rounds[i - 1]!.shipped));
    const last = perRound.slice(-4);
    const steady = last.length === 4 && last.every((n) => n === last[0]);
    const most = Math.max(...rounds.map((r) => r.wip));
    const shipped = rounds[rounds.length - 1]?.shipped ?? 0;
    const lines: (string | Node)[] = [`Your line shipped `, h("b", {}, shipped === 1 ? "1 job" : `${shipped} jobs`), ` in ${ROUNDS} rounds.`];
    if (steady && last[0] === 1) lines.push(" From round 5 on it shipped one job every round, as fast as machines that each finish one job a round can go.");
    else if (steady) lines.push(` For the last four rounds it shipped ${last[0]} jobs every round.`);
    const cap = most <= session.totalCards ? `The floor never held more than ${most} jobs at the end of a round. That's the cards at work: with ${session.totalCards} cards and a card on every job, it can't hold more.` : `The floor reached ${most} jobs, more than the ${session.totalCards} cards, because some jobs came in without a card. Check round shows where.`;
    // A round where nothing shipped is explained from the player's own board, not assumed.
    const flat = rounds.filter((r, i) => i > 0 && perRound[i] === 0).map((r) => r.round);
    const gap = flat.length > 0 ? `No job shipped in round ${flat.join(" or ")}: the packer had nothing to finish, because a gap further up the line had just reached it.` : "";
    const verdict = checkRound(session.module, session.settings, session.turnEnds, session.presses, session.state, session.active);
    // After round 8 the next turn has not been played, so only a real mistake counts against the run.
    const clean = verdict.kind !== "mistake";
    endBody.replaceChildren(
      ...[
      h("p", {}, ...lines),
      h("span", { class: "hud-eyebrow" }, "Total shipped by the end of each round"),
      h("ol", { class: "end-tally", "aria-label": "Total shipped by the end of each round" }, rounds.map((r) => h("li", { class: flat.includes(r.round) ? "is-flat" : "", "aria-label": `Round ${r.round}: ${r.shipped} shipped in all` }, h("b", {}, String(r.shipped)), h("span", { style: `height: ${(r.shipped / top) * 78}%` })))),
      h("ol", { class: "end-axis", "aria-hidden": "true" }, rounds.map((r) => h("li", {}, String(r.round)))),
      h("span", { class: "end-axis-title", "aria-hidden": "true" }, "Round"),
      gap ? h("p", {}, gap) : null,
      h("p", {}, cap),
      h("p", { class: clean ? "end-clean" : "end-off" }, clean ? (autoRounds > 0 ? `Clean run: every turn matched the rules, with ${autoRounds === 1 ? "1 round" : `${autoRounds} rounds`} played for you.` : "Clean run: every turn you played matched the rules.") : `Check round finds a turn off the rules in round ${verdict.kind === "mistake" ? verdict.round : ""}. Rewind there to see what changed.`),
      ].filter((n): n is HTMLElement => n !== null),
    );
    ending.hidden = false;
    ending.querySelector<HTMLElement>(".game-btn")?.focus();
  }

  // ---------- Actions ----------

  function act(run: () => Outcome, animate = true): void {
    if (paused || !started || session.round > ROUNDS || autoplaying) return;
    confirm = null;
    const round = session.round;
    let outcome: Outcome;
    try {
      outcome = run();
    } catch (error) {
      notify("That move didn't go through. The line is as it was.");
      console.warn(error);
      draw(false);
      return;
    }
    check = null;
    said = outcome.kind === "turnOver" || outcome.kind === "roundOver" ? "" : outcomeWords(outcome);
    draw(animate);
    if (outcome.kind === "roundOver" && session.round > round && session.round <= ROUNDS) showToast(round, session.state.shipped);
    else if (said) notify(said);
  }

  function endTurn(): void {
    if (paused || !started || session.round > ROUNDS || autoplaying) return;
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
    if (session.freeCards === 0 && confirm !== "release") {
      confirm = "release";
      check = null;
      stage.shakePost();
      said = `No free card: all ${session.totalCards} are on jobs, so nothing comes in until a job ships. Click again to push one in without a card.`;
      draw(false);
      return;
    }
    const bare = session.freeCards === 0;
    confirm = null;
    act(() => session.releaseOne());
    if (bare) notify("That job came in with no card, so the floor now holds more jobs than there are cards. That's how push works, and Check round will flag it.");
  }

  function pulse(el: HTMLElement): void {
    el.classList.remove("is-pulse");
    void el.offsetWidth;
    el.classList.add("is-pulse");
  }

  const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

  /** Plays the rest of the round by the rules, one engine step at a time, so the player can watch it. */
  async function autoRound(): Promise<void> {
    if (autoplaying || paused || !started || session.round > ROUNDS) return;
    autoplaying = true;
    check = null;
    confirm = null;
    const round = session.round;
    autoRounds++;
    draw(false);
    try {
      for (let guard = 0; guard < 60 && session.round === round; guard++) {
        const outcome = session.autoStep();
        said = "";
        draw(true);
        if (outcome.kind === "roundOver" && session.round <= ROUNDS) showToast(round, session.state.shipped);
        else if (outcome.kind !== "turnOver") notify(outcomeWords(outcome));
        while (stage.animating) await wait(60);
        await wait(still ? 0 : 260);
        if (!alive) return;
      }
    } finally {
      autoplaying = false;
      if (alive) draw(false);
    }
  }

  function rewindTo(round: number): void {
    let guard = 0;
    while (session.round > round && guard++ < 50) session.rewind();
    if (!session.roundUntouched()) session.rewind();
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

  function pick(target: Target): void {
    if (paused || !started || session.round > ROUNDS || autoplaying) return;
    const k = session.active;
    const mine = actionable().includes(targetKey(target));
    if (!mine) {
      check = null;
      confirm = null;
      notify(`It's Station ${k}'s turn. Stations go 3, then 2, then 1.`);
      draw(false);
      return;
    }
    if (target.kind === "machine") act(() => session.finish());
    else if (target.kind === "pile") act(() => session.start());
    else if (target.kind === "ship") act(() => session.transfer());
    else bringIn();
  }

  function runCheck(): void {
    check = checkRound(session.module, session.settings, session.turnEnds, session.presses, session.state, session.active);
    draw(false);
  }

  function rewind(): void {
    if (!session.canRewind()) return;
    const outcome = session.rewind();
    check = null;
    said = "";
    confirm = null;
    notify(outcomeWords(outcome));
    delete ending.dataset.shown;
    ending.hidden = true;
    draw(false);
  }

  function restart(): void {
    session = new HandSession();
    autoRounds = 0;
    confirm = null;
    clearToast();
    check = null;
    said = "";
    delete ending.dataset.shown;
    ending.hidden = true;
    setPaused(false);
    draw(false);
  }

  function begin(): void {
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

  function setTheme(theme: "system" | "light" | "dark"): void {
    applyTheme(theme);
    themeButtons.forEach((b, i) => b.setAttribute("aria-pressed", String(["light", "dark", "system"][i] === theme)));
  }

  /** What a move did, said once in the toast above the dock, so the coach stays short. */
  function notify(text: string): void {
    toast.replaceChildren(text);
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
    if (event.key === "Escape") {
      if (started && ending.hidden) setPaused(!paused);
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
  const onFit = () => placeLabels();
  window.addEventListener("keydown", onKey);
  window.addEventListener("themechange", onTheme);
  const media = matchMedia("(prefers-color-scheme: dark)");
  media.addEventListener("change", onTheme);
  stageEl.addEventListener("stagefit", onFit);
  window.addEventListener("resize", onFit);

  draw(false);
  return {
    title: "Hand play",
    nav: null,
    root,
    destroy() {
      alive = false;
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("themechange", onTheme);
      media.removeEventListener("change", onTheme);
      window.removeEventListener("resize", onFit);
      window.clearTimeout(toastTimer);
      stage.destroy();
    },
  };
}
