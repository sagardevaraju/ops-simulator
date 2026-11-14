/**
 * The start screen, docs/design_home.md: the lesson, running. Two copies of the same line on the same
 * luck, push on top and CONWIP below, with orders coming in faster than the line can finish. The top
 * floor fills while the bottom holds at its cards, and both ship about the same. Every number on the
 * boards comes from the engine through SimLine, never from this file. Beside them, one big way in,
 * Play, and the other two routes under it.
 */
import "../board/board.css";
import { createFloor, type Floor } from "../board/floor";
import { Stage, webglAvailable } from "../board/three/stage";
import { h, svg } from "./dom";
import type { Screen } from "./screen";
import { setupOf, viewOf } from "./simBoard";
import { HERO, heroLine, type SimLine } from "./simModel";

type Method = "push" | "conwip";
const METHODS: readonly Method[] = ["push", "conwip"];
/** The fade between the loop's last round and its first, the same as --dur-2. */
const FADE_MS = 200;

/** The home page calls the two ways Push and Pull, as its words and its learn list do. The other screens keep their own names. */
const NAMES: Record<Method, string> = { push: "Push", conwip: "Pull" };
const nameOf = (line: SimLine) => NAMES[line.choice.method as Method];

/** A board's chip, from the line itself, so the card count it names is the engine's own. */
function chipWords(line: SimLine): string {
  return line.totalCards === null ? nameOf(line) : `${nameOf(line)}, ${line.totalCards} cards`;
}

const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

/** What a board shows, in words, for a screen reader. */
function boardWords(line: SimLine): string {
  return `${nameOf(line)} line after round ${line.rounds}: ${plural(line.floor, "job", "jobs")} on the floor and ${line.state.shipped} shipped.`;
}

type Board = { root: HTMLElement; draw(line: SimLine, animate: boolean): void; destroy(): void };

/** The chip, the two figures and the hidden sentence every board carries, in 3D or flat. */
function boardParts(line: SimLine): { chip: HTMLElement; nums: HTMLElement; described: HTMLElement; set(line: SimLine): void } {
  const hue = line.choice.method === "push" ? "push" : "conwip";
  const chip = h("span", { class: `chip chip-${hue}` }, h("i", { class: `marker marker-${hue}`, "aria-hidden": "true" }), chipWords(line));
  const floor = h("b", {}, "0");
  const shipped = h("b", {}, "0");
  const nums = h("div", { class: "home-board-nums", "aria-hidden": "true" }, h("div", {}, floor, h("small", {}, "on the floor")), h("div", {}, shipped, h("small", {}, "shipped")));
  const described = h("p", { class: "visually-hidden" });
  return {
    chip,
    nums,
    described,
    set(l) {
      floor.textContent = String(l.floor);
      shipped.textContent = String(l.state.shipped);
      described.textContent = boardWords(l);
    },
  };
}

function mark(root: HTMLElement, line: SimLine): void {
  root.dataset.round = String(line.rounds);
  root.dataset.floor = String(line.floor);
  root.dataset.shipped = String(line.state.shipped);
}

/** A live 3D board in the simulation's side view. Crates past a rack's slots are not drawn, and the figure says the real count. */
function stageBoard(first: SimLine, opts: { lite: boolean; still: boolean }): Board {
  const parts = boardParts(first);
  const root = h("div", { class: "home-board", "data-method": first.choice.method }, parts.chip, parts.nums, parts.described);
  const stage = new Stage(root, { lite: opts.lite, still: opts.still, view: "side", board: setupOf(first) });
  stage.setMargins({ top: 48, bottom: 8, left: 8, right: 8 });
  // A still board draws one frame and stops. The board only gets a size once the page shows it, so it draws again then.
  if (opts.still) root.addEventListener("stagefit", () => stage.freeze());
  return {
    root,
    draw(line, animate) {
      stage.configure(setupOf(line));
      stage.show(viewOf(line), animate);
      if (opts.still) stage.freeze();
      parts.set(line);
      mark(root, line);
    },
    destroy() {
      stage.destroy();
    },
  };
}

/** The flat board without WebGL: the floor hand play draws, rendered once. */
function flatBoard(first: SimLine): Board {
  const parts = boardParts(first);
  const floor: Floor = createFloor();
  // The hidden sentence says what the drawing shows, so the drawing itself stays quiet.
  floor.root.setAttribute("aria-hidden", "true");
  const root = h("div", { class: "home-board home-board-flat", "data-method": first.choice.method }, h("div", { class: "home-board-art" }, floor.root), parts.chip, parts.nums, parts.described);
  return {
    root,
    draw(line) {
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
        plan: line.module.releaseBox === null ? "New jobs come in at the set pace" : undefined,
        focus: null,
        animate: false,
      });
      parts.set(line);
      mark(root, line);
    },
    destroy() {
      floor.destroy();
    },
  };
}

/** A secondary way in: a title and one line. The title is the one link, and it stretches over the whole card, so the card is the tap target. */
function route(name: string, href: string, id: string, line: string): HTMLElement {
  return h("div", { class: "plate home-route" }, h("a", { class: "home-route-title", href, "data-route": id }, name), h("p", { class: "home-route-line" }, line));
}

export function homeScreen(): Screen {
  const query = new URLSearchParams(location.search);
  const flat = query.has("flat") || !webglAvailable();
  const still = query.has("still");
  const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const mode: "live" | "still" | "flat" = flat ? "flat" : still || reduced ? "still" : "live";
  const lite = query.get("quality") === "full" ? false : navigator.webdriver || query.get("quality") === "lite";

  // A live page starts warmed up, so the gap shows at once. A still or flat page shows one later frame.
  const start = mode === "live" ? HERO.warmRounds : HERO.stillRound;
  let lines = METHODS.map((m) => heroLine(m, start));
  const boards = lines.map((line) => (mode === "flat" ? flatBoard(line) : stageBoard(line, { lite, still })));
  boards.forEach((b, i) => b.draw(lines[i]!, false));

  const stageEl = h("div", { class: "home-stage", role: "group", "aria-label": "Two copies of the same line on the same luck, push on top and pull below" }, boards.map((b) => b.root));

  // One grid with four parts. A wide window puts the words and routes left of the boards and the
  // learn strip across the bottom, all in one screen. A narrow one stacks them: the words and Play,
  // the boards, what you'll learn, then the other routes.
  const root = h(
    "div",
    { class: "home", "data-hero": mode },
    h(
      "div",
      { class: "home-intro page-head" },
      h("h1", { tabindex: "-1" }, "Starting more jobs doesn't get more jobs done."),
      h("p", { class: "lede" }, "Same line and same luck, fed two ways. Push keeps starting jobs and its floor fills, while pull caps it with cards and ships about as much."),
      h(
        "div",
        { class: "home-cta" },
        h("a", { class: "btn btn-primary btn-lg", href: "#/play", "data-cta": "play" }, "Play"),
        // The trailer sits beside Play in the plain outlined style, so Play stays the one yellow button.
        // A film frame with a play mark tells it apart from Play itself.
        h(
          "a",
          { class: "btn btn-lg", href: "#/trailer", "data-cta": "trailer" },
          svg("svg", { class: "btn-icon", viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d: "M3.5 5.5h17v13h-17zM10 9.25v5.5l4.75-2.75z" })),
          h("span", {}, "Trailer"),
        ),
      ),
    ),
    h(
      "nav",
      { class: "home-routes", "aria-label": "More ways in" },
      route("Plan a shift", "#/decide", "decide", "See what a wrong capacity guess costs you."),
      route("Run a simulation", "#/simulate", "simulate", "Watch two methods side by side on the same luck."),
      h("p", { class: "home-class" }, h("a", { href: "#/join", "data-route": "join" }, "In a class? Join with a code")),
    ),
    stageEl,
    h(
      "section",
      { class: "home-learn", "aria-labelledby": "home-learn-h" },
      h("h2", { id: "home-learn-h" }, "What you'll learn"),
      h(
        "ul",
        {},
        h("li", {}, h("span", { class: "chip chip-push" }, h("i", { class: "marker marker-push", "aria-hidden": "true" }), "Push"), h("span", {}, "Keep releasing work and the floor fills. Jobs wait longer and you ship no more.")),
        h("li", {}, h("span", { class: "chip chip-conwip" }, h("i", { class: "marker marker-conwip", "aria-hidden": "true" }), "Pull"), h("span", {}, "Cap the floor with cards. You ship about the same with far less waiting.")),
        h("li", {}, h("span", { class: "chip chip-neutral" }, "Little's Law"), h("span", {}, "Jobs on the floor equal what you ship a round times how long a job takes. Cap the floor and the wait falls with it.")),
      ),
    ),
  );

  // ---------- The live loop ----------

  // One timer at a time, for the next round or the fade, so leaving the page clears everything.
  let timer = 0;
  let inView = true;
  const running = () => mode === "live" && inView && !document.hidden;

  const schedule = () => {
    if (timer || !running()) return;
    timer = window.setTimeout(tick, HERO.tickMs);
  };
  const pause = () => {
    window.clearTimeout(timer);
    timer = 0;
  };

  function tick(): void {
    timer = 0;
    if (!running()) return;
    if (lines[0]!.rounds >= HERO.loopRound) {
      // Fade out, start both lines again from the warm round on the same luck, and fade back in.
      stageEl.classList.add("is-fading");
      timer = window.setTimeout(() => {
        timer = 0;
        lines = METHODS.map((m) => heroLine(m, HERO.warmRounds));
        boards.forEach((b, i) => b.draw(lines[i]!, false));
        stageEl.classList.remove("is-fading");
        schedule();
      }, FADE_MS);
      return;
    }
    lines.forEach((line, i) => {
      line.step();
      boards[i]!.draw(line, true);
    });
    schedule();
  }

  const onVisibility = () => (document.hidden ? pause() : schedule());
  // The boards rest while the hero is mostly scrolled away.
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) inView = entry.intersectionRatio >= 0.25;
      if (inView) schedule();
      else pause();
    },
    { threshold: [0, 0.25, 0.5, 1] },
  );
  if (mode === "live") {
    document.addEventListener("visibilitychange", onVisibility);
    observer.observe(stageEl);
    schedule();
  }

  return {
    title: "Start",
    nav: "home",
    root,
    destroy() {
      pause();
      observer.disconnect();
      document.removeEventListener("visibilitychange", onVisibility);
      for (const b of boards) b.destroy();
    },
  };
}
