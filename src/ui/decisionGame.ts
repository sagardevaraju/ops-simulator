/**
 * The decision game, item 23, the main screen. The player gets a plan figure that may be off, picks
 * a pace or a card cap, guesses what will happen, runs it, and sees how far off the plan was. Then
 * they try the other way on the same line and the same luck, see what the same 20% mistake costs on
 * each way, and move to a new plan. Everything runs in this browser through the batch runner in a
 * worker, on the local fake with no server. The words come from docs/game_copy.md.
 */
import { Stage, webglAvailable, type BoardView } from "../board/three/stage";
import { BatchCancelled, runExperiment, type CellResult } from "../experiments/runner";
import { gear, h } from "./dom";
import { floorArt } from "./floor";
import {
  BASELINES,
  drawPlan,
  GAME,
  guardRailLevers,
  jobs,
  leverCell,
  leverId,
  leverShort,
  leverWords,
  outcomeOf,
  per100Words,
  percent,
  percentRange,
  planErrorPct,
  planHeadline,
  roundsOnFloor,
  sameLever,
  scoreOf,
  type Lever,
  type Outcome,
  type Plan,
  type Prediction,
} from "./gameModel";
import type { Screen } from "./screen";

type Step = "brief" | "decide" | "reveal" | "other" | "compare" | "rail";

type Attempt = {
  plan: Plan;
  first: { lever: Lever; prediction: Prediction } | null;
  second: Lever | null;
  /** Every result on this attempt's line, by lever id. Kept for this visit only. */
  results: Map<string, CellResult>;
};

type Game = { seed: number; attempts: Attempt[]; step: Step; draft: { kind: "pace" | "cards"; pct: number; cards: number; shipped: string; settles: "yes" | "no" | ""; floor: string } };

/** A fresh random seed for each visit, never one of the recorded tests' seeds. */
function freshSeed(): number {
  const reserved = new Set([20261110, 731904265]);
  for (;;) {
    const value = crypto.getRandomValues(new Uint32Array(1))[0]!;
    if (!reserved.has(value)) return value;
  }
}

let game: Game | null = null;

function newGame(): Game {
  const seed = freshSeed();
  return { seed, attempts: [{ plan: drawPlan(seed, 0), first: null, second: null, results: new Map() }], step: "brief", draft: defaultDraft() };
}

const defaultDraft = (): Game["draft"] => ({ kind: "pace", pct: 100, cards: 10, shipped: "", settles: "", floor: "" });

const reducedMotion = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

// ---------- Small pieces ----------

const STEPS: { id: Step; label: string }[] = [
  { id: "brief", label: "Your line" },
  { id: "decide", label: "Your call" },
  { id: "reveal", label: "What happened" },
  { id: "other", label: "The other way" },
  { id: "rail", label: "What a wrong guess costs" },
];

/**
 * The step bar. A done step is a button back to it, with everything you chose kept. While a run is
 * going, nothing in it can be pressed, so a run never lands on a step you've left.
 */
function stepper(step: Step, back: ((to: Step) => void) | null): HTMLElement {
  const current = step === "compare" ? "other" : step;
  const index = STEPS.findIndex((s) => s.id === current);
  return h(
    "ol",
    { class: "stepper", "aria-label": "Steps" },
    STEPS.map((s, i) => {
      const parts = [h("span", { class: "stepper-n" }, i + 1), h("span", {}, s.label)];
      const done = i < index;
      return h(
        "li",
        { class: done ? "is-done" : i === index ? "is-current" : null, "aria-current": i === index ? "step" : null },
        done && back ? h("button", { class: "stepper-btn", type: "button", onclick: () => back(s.id) }, parts) : parts,
      );
    }),
  );
}

/** How far off the plan ran, for a try's card. */
function planRan(plan: Plan): string {
  const e = Math.round(planErrorPct(plan));
  return e === 0 ? "Plan was right on" : e > 0 ? `Plan ran ${e}% high` : `Plan ran ${-e}% low`;
}

/** The tries you've run, one small card each, or null before the first. */
function triesStrip(g: Game): HTMLElement | null {
  const items = g.attempts
    .filter((a) => a.first && a.results.has(leverId(a.first.lever)))
    .map((a, i) => {
      const outcome = outcomeOf(a.plan, a.first!.lever, a.results.get(leverId(a.first!.lever))!);
      const verdict = outcome.goal.verdict;
      const lamp = verdict === "met" ? "andon-run" : verdict === "edge" ? "andon-amber" : "andon-down";
      const word = verdict === "met" ? "Goal met" : verdict === "edge" ? "Too close to call" : "Goal missed";
      return h(
        "li",
        { class: `try try-${verdict}` },
        h("span", { class: "try-head" }, `Try ${i + 1}: ${leverShort(a.first!.lever)}`),
        h("span", { class: "try-plan" }, planRan(a.plan)),
        h("span", { class: `andon ${lamp} try-goal` }, word),
      );
    });
  if (items.length === 0) return null;
  return h(
    "aside",
    { class: "tries", "aria-label": "Your tries" },
    h("h2", { class: "tries-head" }, "Your tries"),
    h("p", { class: "tries-goal" }, "Your goal: ship 90% of what the line could, 12 or fewer waiting."),
    h("ol", {}, items),
  );
}

/** The line as Play first shows it: three machines at work and a few jobs waiting, with no cards and nothing shipped yet. */
const STILL_VIEW: BoardView = {
  zones: {
    "inbound.1": [1, 2, 3].map((id) => ({ id, card: null })),
    "machine.1": [{ id: 4, card: null }],
    "inbound.2": [5, 6].map((id) => ({ id, card: null })),
    "machine.2": [{ id: 7, card: null }],
    "inbound.3": [{ id: 8, card: null }],
    "machine.3": [{ id: 9, card: null }],
  },
  freeCards: 0,
  totalCards: 0,
  shipped: 0,
  active: null,
  status: { 1: "working", 2: "working", 3: "working" },
};

/**
 * The same 3D line as Play, drawn once and still: a push floor, so no card post and no card lane,
 * and no words over it. Without WebGL it is the flat drawing. Decorative, since the words say it.
 */
function lineStill(): { root: HTMLElement; destroy(): void } {
  if (!webglAvailable()) return { root: h("div", { class: "floor-frame", "aria-hidden": "true" }, floorArt()), destroy() {} };
  const root = h("div", { class: "decide-still", "aria-hidden": "true" });
  const query = new URLSearchParams(location.search);
  const lite = query.get("quality") === "full" ? false : navigator.webdriver || query.get("quality") === "lite";
  const stage = new Stage(root, { lite, still: true, view: "standard", board: { releaseSlots: 0, releaseLook: "C", cardLane: false, outboundPiles: false } });
  stage.setMargins({ top: 12, bottom: 12, left: 12, right: 12 });
  stage.show(STILL_VIEW, false);
  // One frame and stop. The board only gets a size once the page shows it, so it draws again then.
  root.addEventListener("stagefit", () => stage.freeze());
  stage.freeze();
  return { root, destroy: () => stage.destroy() };
}

function leverHow(kind: "pace" | "cards"): string {
  return kind === "pace"
    ? "New jobs go onto the floor at a steady pace. You choose how fast, as a share of the plan."
    : "You hand out a fixed number of cards. A job needs a card to start and gives it back when it ships. So the floor never holds more jobs than you have cards.";
}

/** One result in plain sentences. */
function resultLines(lever: Lever, outcome: Outcome, prediction: Prediction | null): HTMLElement {
  const lines: Node[] = [];
  const range = percentRange(outcome.shippedPct);
  lines.push(
    h(
      "div",
      { class: "result-line" },
      h("span", { class: "result-label" }, "Shipped each round"),
      h("span", { class: "result-value" }, h("strong", { class: "num" }, `${percent(outcome.shippedPct.mean)} of the plan`)),
      h(
        "span",
        { class: "result-guess" },
        `That's ${percent(outcome.ceilingShare.mean * 100)} of what the line could really ship.${range ? ` Most runs landed between ${range.replace(" to ", " and ")}.` : ""}${prediction ? ` You guessed ${percent(prediction.shippedPct)} of the plan.` : ""}`,
      ),
    ),
  );
  const floor = outcome.floor;
  lines.push(
    h(
      "div",
      { class: "result-line" },
      h("span", { class: "result-label" }, "Jobs waiting on the floor"),
      floor.kind === "settled"
        ? h("span", { class: "result-value" }, h("strong", { class: "num" }, jobs(floor.jobs.mean)), floor.pinned ? " and it leveled off right at your card count." : ", and it leveled off.")
        : floor.kind === "climbing"
          ? h("span", { class: "result-value" }, h("strong", { class: "climbing" }, "Still climbing"), `, ${per100Words(floor.per100.mean)}. Any count would only tell you how long we ran it.`)
          : h("span", { class: "result-value" }, h("strong", {}, "We couldn't tell."), " After 5,000 rounds it hadn't clearly leveled off or kept climbing."),
      prediction
        ? h("span", { class: "result-guess" }, prediction.settles ? `You guessed it would level off${prediction.floorJobs !== null ? ` at about ${prediction.floorJobs}` : ""}.` : "You guessed it would keep climbing.")
        : null,
    ),
  );
  const wait = outcome.wait;
  lines.push(
    h(
      "div",
      { class: "result-line" },
      h("span", { class: "result-label" }, "Customer wait"),
      wait.kind === "settled"
        ? h("span", { class: "result-value" }, h("strong", { class: "num" }, `${Math.round(wait.rounds.mean)} rounds`), " on average, from order to shipping.")
        : wait.kind === "climbing"
          ? // A floor full to its cards, as the count above shows it, holds steady, so the wait that climbs is orders queuing outside it.
            lever.kind === "cards" && floor.kind === "settled" && jobs(floor.jobs.mean) === jobs(lever.cards)
            ? h("span", { class: "result-value" }, h("strong", { class: "climbing" }, "Still climbing."), " Orders piled up outside the floor, because customers order 110% of the plan. Inside, jobs moved fast.")
            : h("span", { class: "result-value" }, h("strong", { class: "climbing" }, "Still climbing."), " Customers waited longer and longer.")
          : h("span", { class: "result-value" }, h("strong", {}, "We couldn't tell."), " The wait hadn't clearly settled."),
    ),
  );
  return h("div", { class: "result-lines" }, lines);
}

function goalBox(outcome: Outcome): HTMLElement {
  const g = outcome.goal;
  const lamp = g.verdict === "met" ? "andon-run" : g.verdict === "edge" ? "andon-amber" : "andon-down";
  const head = g.verdict === "met" ? "You hit the goal." : g.verdict === "edge" ? "Too close to call." : "You missed the goal.";
  return h("div", { class: `goal goal-${g.verdict}` }, h("strong", { class: `andon ${lamp}` }, head), g.reasons.length && g.verdict !== "edge" ? h("ul", {}, g.reasons.map((r) => h("li", {}, r))) : g.verdict === "edge" ? h("span", {}, "It doesn't count as met.") : null);
}

function floorCell(outcome: Outcome): string {
  const f = outcome.floor;
  return f.kind === "settled" ? jobs(f.jobs.mean) : f.kind === "climbing" ? "still climbing" : "couldn't tell";
}
function waitCell(outcome: Outcome): string {
  const w = outcome.wait;
  return w.kind === "settled" ? `${Math.round(w.rounds.mean)} rounds` : w.kind === "climbing" ? "still climbing" : "couldn't tell";
}

/** Little's Law's time on the floor, to one decimal, or the floor's own state when it has no steady time. */
function floorTimeCell(plan: Plan, outcome: Outcome): string {
  const rounds = roundsOnFloor(plan, outcome);
  if (rounds !== null) return `${rounds.toFixed(1)} rounds`;
  return outcome.floor.kind === "climbing" ? "still climbing" : "couldn't tell";
}

function compareTable(caption: string, plan: Plan, rows: { name: string; you?: boolean; outcome: Outcome }[]): HTMLElement {
  return h(
    "table",
    { class: "results compare" },
    h("caption", { class: "visually-hidden" }, caption),
    h("thead", {}, h("tr", {}, h("th", { scope: "col" }, "Way to feed the line"), h("th", { scope: "col", class: "num" }, "Shipped each round"), h("th", { scope: "col", class: "num" }, "Jobs waiting on the floor"), h("th", { scope: "col", class: "num" }, "Rounds a job spends on the floor"), h("th", { scope: "col", class: "num" }, "Customer wait"))),
    h(
      "tbody",
      {},
      rows.map((r) =>
        h(
          "tr",
          { class: r.you ? "is-you" : null },
          h("th", { scope: "row" }, r.name, r.you ? h("span", { class: "you-mark" }, " (you)") : null),
          h("td", { class: "num" }, `${percent(r.outcome.shippedPct.mean)} of plan`),
          h("td", { class: r.outcome.floor.kind === "climbing" ? "num climbing" : "num" }, floorCell(r.outcome)),
          h("td", { class: r.outcome.floor.kind === "climbing" ? "num climbing" : "num", "data-little": "" }, floorTimeCell(plan, r.outcome)),
          h("td", { class: r.outcome.wait.kind === "climbing" ? "num climbing" : "num" }, waitCell(r.outcome)),
        ),
      ),
    ),
  );
}

const baselineName = (lever: Lever) => (lever.kind === "pace" ? "A pace at the plan" : lever.kind === "arrival" ? "Let every order straight in" : `${lever.cards} cards`);

// ---------- The screen ----------

export function decisionGameScreen(): Screen {
  if (!game) game = newGame();
  const g = game;
  const host = h("div", { class: "decide-step" });
  let controller: AbortController | null = null;
  let leaving = false;
  /** The 3D still on screen, if any, so it is let go when the step changes. */
  let still: { root: HTMLElement; destroy(): void } | null = null;
  const freshStill = () => {
    still?.destroy();
    still = lineStill();
    return still.root;
  };
  const dropStill = () => {
    still?.destroy();
    still = null;
  };

  const attempt = () => g.attempts[g.attempts.length - 1]!;

  /** Shows a step, then brings its heading into view and gives it focus, so nobody lands on a blank page. */
  const go = (step: Step, focus = true) => {
    g.step = step;
    paint();
    if (!focus) return;
    const heading = host.querySelector<HTMLElement>("h1");
    window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" });
    heading?.focus({ preventScroll: true });
  };

  /** Runs the levers this attempt doesn't have yet, with progress and a stop button. */
  const runLevers = async (levers: Lever[], words: string, back: Step, next: Step) => {
    const a = attempt();
    const missing = levers.filter((l, i) => !a.results.has(leverId(l)) && levers.findIndex((m) => sameLever(m, l)) === i);
    if (missing.length === 0) return go(next);
    controller = new AbortController();
    const bar = h("progress", { max: missing.length, value: 0, "aria-label": "Progress" });
    const status = h("span", {}, `${words} 0 of ${missing.length} done.`);
    const stop = h("button", { class: "btn", type: "button", onclick: () => controller?.abort() }, "Stop");
    dropStill();
    host.replaceChildren(
      h("h1", { id: "running-h", tabindex: "-1", class: "step-title" }, "Running the line"),
      h(
        "section",
        { class: "plate stack decide-running", "aria-labelledby": "running-h" },
        h("div", { class: "loading-note", role: "status" }, gear(), status),
        bar,
        h("div", { class: "row row-between" }, h("span", { class: "muted small" }, `Each run is ${GAME.horizon.toLocaleString("en-US")} rounds, repeated ${GAME.replications} times with different luck.`), stop),
        freshStill(),
      ),
    );
    stepHost.replaceChildren(stepper(g.step, null));
    stop.focus();
    try {
      const outcome = await runExperiment(
        { cells: missing.map((l) => leverCell(a.plan, l)), seed: a.plan.seed, attempt: a.plan.attempt, replications: GAME.replications },
        {
          signal: controller.signal,
          readyMs: 10_000,
          onProgress: (p) => {
            bar.value = p.cellsDone;
            status.textContent = `${words} ${p.cellsDone} of ${missing.length} done.`;
          },
        },
      );
      missing.forEach((l) => {
        const r = outcome.results.find((x) => x.cellId === leverCell(a.plan, l).id);
        if (r) a.results.set(leverId(l), r);
      });
      controller = null;
      if (!leaving) go(next);
    } catch (error) {
      controller = null;
      if (leaving) return;
      if (error instanceof BatchCancelled) {
        g.step = back;
        paint();
        const note = h("p", { class: "notice", role: "status" }, "You stopped the run. Nothing from it is shown. Run it again when you're ready.");
        host.querySelector(".step-body")?.prepend(note);
        host.querySelector<HTMLElement>("button.btn-primary")?.focus();
      } else {
        const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
        const retry = h("button", { class: "btn btn-primary", type: "button", onclick: () => void runLevers(levers, words, back, next) }, "Try again");
        const heading = h("h1", { tabindex: "-1", class: "step-title" }, "The run stopped before it finished");
        dropStill();
        stepHost.replaceChildren(stepper(g.step, go));
        host.replaceChildren(
          h(
            "div",
            { class: "failure", role: "alert" },
            heading,
            h("p", {}, "Nothing is lost. Your tries so far are still here. Try again, and if it keeps happening, reload the page."),
            h("div", { class: "btn-group" }, retry, h("button", { class: "btn", type: "button", onclick: () => go(back) }, "Go back")),
            h("details", {}, h("summary", {}, "What the browser reported"), h("pre", {}, detail)),
          ),
        );
        heading.focus();
      }
    }
  };

  // ---------- Steps ----------

  const brief = (): Node[] => [
    h("h1", { tabindex: "-1", class: "step-title" }, "Here's your line"),
    h(
      "div",
      { class: "step-body stack" },
      h("p", { class: "lede" }, "Three machines in a row. Every job goes through all three, then ships."),
      freshStill(),
      h(
        "div",
        { class: "brief-points" },
        h("p", {}, "Your planner says how many jobs the line can make each round. We'll call that 100%."),
        h("p", {}, "But the planner can be off by up to 20%, too high or too low. You won't find out which until the end."),
        h("p", {}, "Customers order a little more than the plan, 110% of it. So there's always more work waiting than the plan says the line can handle."),
        h("p", {}, `A round is one tick of the clock. Each run lasts ${GAME.horizon.toLocaleString("en-US")} rounds.`),
      ),
      h("div", { class: "goal-card" }, h("strong", {}, "Your goal"), h("span", {}, "Ship at least 90% of what the line could really ship, and keep 12 jobs or fewer waiting on the floor.")),
      h("div", { class: "row" }, h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => go("decide") }, "Make your call")),
    ),
  ];

  const leverPicker = (only: "pace" | "cards" | null, onChange: () => void): HTMLElement => {
    const d = g.draft;
    if (only) d.kind = only;
    const wrap = h("div", { class: "stack" });
    const draw = () => {
      const paceOut = h("output", {}, `${d.pct}% of the plan`);
      const cardsOut = h("output", {}, `${d.cards} ${d.cards === 1 ? "card" : "cards"}`);
      const pace = h("input", { type: "range", id: "pace", min: GAME.paceMin, max: GAME.paceMax, step: GAME.paceStep, value: d.pct, "aria-describedby": "pace-help" });
      const cards = h("input", { type: "range", id: "cards", min: GAME.cardsMin, max: GAME.cardsMax, step: 1, value: d.cards, "aria-describedby": "cards-help" });
      const fill = (input: HTMLInputElement) => input.style.setProperty("--fill", `${((Number(input.value) - Number(input.min)) / (Number(input.max) - Number(input.min))) * 100}%`);
      pace.addEventListener("input", () => {
        d.pct = Number(pace.value);
        paceOut.textContent = `${d.pct}% of the plan`;
        fill(pace);
        onChange();
      });
      cards.addEventListener("input", () => {
        d.cards = Number(cards.value);
        cardsOut.textContent = `${d.cards} ${d.cards === 1 ? "card" : "cards"}`;
        fill(cards);
        onChange();
      });
      fill(pace);
      fill(cards);
      const choice = (kind: "pace" | "cards", title: string) => {
        const input = h("input", { type: "radio", name: "lever", value: kind, checked: d.kind === kind });
        input.addEventListener("change", () => {
          d.kind = kind;
          draw();
          onChange();
          wrap.querySelector<HTMLInputElement>(`input[value="${kind}"]`)?.focus();
        });
        return h("label", { class: `lever-card${d.kind === kind ? " is-chosen" : ""}` }, input, h("span", { class: "lever-card-title" }, h("i", { class: `marker marker-${kind === "pace" ? "push" : "conwip"}`, "aria-hidden": "true" }), title), h("span", { class: "lever-card-how" }, leverHow(kind)));
      };
      const picker = only
        ? null
        : h("fieldset", { class: "lever-cards" }, h("legend", { class: "field-label" }, "You can feed the line in one of two ways. Pick one."), choice("pace", "Set a pace"), choice("cards", "Cap the floor"));
      const slider =
        d.kind === "pace"
          ? h(
              "div",
              { class: "lever", style: "--plan-frac: 0.66667" },
              h("div", { class: "lever-head" }, h("label", { for: "pace" }, "Pace"), paceOut),
              h("div", { class: "range-wrap" }, pace, h("span", { class: "notch", "aria-hidden": "true" })),
              h("div", { class: "range-scale" }, h("span", {}, "60%"), h("span", { class: "plan" }, "the plan, 100%"), h("span", {}, "120%")),
              h("p", { class: "hint small muted", id: "pace-help" }, "100% means exactly the pace the plan says the line can keep up with."),
            )
          : h(
              "div",
              { class: "lever" },
              h("div", { class: "lever-head" }, h("label", { for: "cards" }, "Cards"), cardsOut),
              h("div", { class: "range-wrap" }, cards),
              h("div", { class: "range-scale" }, h("span", {}, "1"), h("span", {}, "20 cards")),
              h("p", { class: "hint small muted", id: "cards-help" }, "The floor can never hold more jobs than this."),
            );
      wrap.replaceChildren(...[picker, slider].filter(Boolean) as Node[]);
    };
    draw();
    return wrap;
  };

  const decide = (): Node[] => {
    const d = g.draft;
    const errors = h("p", { class: "error-text", role: "alert" });
    const shipped = h("input", { type: "number", id: "guess-shipped", inputmode: "decimal", min: 0, max: 200, step: 1, value: d.shipped, "aria-describedby": "guess-shipped-unit" });
    const floor = h("input", { type: "number", id: "guess-floor", inputmode: "decimal", min: 0, max: 500, step: 0.5, value: d.floor, "aria-describedby": "guess-floor-hint" });
    const floorHint = h("span", { class: "hint", id: "guess-floor-hint" });
    const floorField = h("div", { class: "field" }, h("label", { for: "guess-floor" }, "About how many jobs will be waiting on the floor?"), h("div", { class: "input-unit" }, floor, h("span", { class: "unit" }, "jobs")), floorHint);
    const syncFloor = () => {
      floorField.hidden = d.settles !== "yes";
      floorHint.textContent = d.kind === "cards" ? `With ${d.cards} cards it can't be more than ${d.cards}.` : "";
      floor.max = d.kind === "cards" ? String(d.cards) : "500";
    };
    // A fixed field stops reading as an error at once, so a stale message never sits beside a good answer.
    const clear = (input: HTMLInputElement) => {
      input.removeAttribute("aria-invalid");
      errors.textContent = "";
    };
    shipped.addEventListener("input", () => {
      d.shipped = shipped.value;
      clear(shipped);
    });
    floor.addEventListener("input", () => {
      d.floor = floor.value;
      clear(floor);
    });
    const settle = (value: "yes" | "no", label: string) => {
      const input = h("input", { type: "radio", name: "settles", value, checked: d.settles === value });
      input.addEventListener("change", () => {
        d.settles = value;
        syncFloor();
      });
      return h("label", {}, input, label);
    };
    const picker = leverPicker(null, syncFloor);
    syncFloor();

    const form = h(
      "form",
      { class: "step-body stack", novalidate: true },
      h("div", { class: "plate stack" }, picker),
      h(
        "div",
        { class: "plate stack guesses" },
        h("h2", {}, "Now guess what will happen"),
        h("p", { class: "muted" }, "Your guesses don't change the run. They're just for you."),
        h(
          "div",
          { class: "field" },
          h("label", { for: "guess-shipped" }, "How much will you ship each round, as a share of the plan?"),
          h("div", { class: "input-unit input-short" }, shipped, h("span", { class: "unit", id: "guess-shipped-unit" }, "%")),
        ),
        h("fieldset", { class: "field" }, h("legend", { class: "field-label" }, "Will the pile of jobs on the floor level off, or keep climbing?"), h("div", { class: "seg", role: "radiogroup" }, settle("yes", "Levels off"), settle("no", "Keeps climbing"))),
        floorField,
        errors,
      ),
      h("div", { class: "row" }, h("button", { class: "btn btn-primary btn-lg", type: "submit" }, "Run the line")),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const problems: string[] = [];
      const shippedValue = Number(d.shipped);
      if (d.shipped.trim() === "" || !Number.isFinite(shippedValue) || shippedValue < 0 || shippedValue > 200) problems.push("Guess how much you'll ship, from 0% to 200% of the plan.");
      if (d.settles === "") problems.push("Say whether the pile will level off or keep climbing.");
      const floorValue = Number(d.floor);
      const cap = d.kind === "cards" ? d.cards : 500;
      if (d.settles === "yes" && (d.floor.trim() === "" || !Number.isFinite(floorValue) || floorValue < 0 || floorValue > cap)) problems.push(d.kind === "cards" ? `Guess how many jobs will wait, from 0 to ${d.cards}.` : "Guess how many jobs will wait on the floor.");
      shipped.setAttribute("aria-invalid", String(problems.some((p) => p.includes("ship"))));
      floor.setAttribute("aria-invalid", String(problems.some((p) => p.includes("wait"))));
      errors.textContent = problems.join(" ");
      if (problems.length) {
        (problems[0]!.includes("ship") ? shipped : problems[0]!.includes("pile") ? form.querySelector<HTMLInputElement>('input[name="settles"]')! : floor).focus();
        return;
      }
      const lever: Lever = d.kind === "pace" ? { kind: "pace", pct: d.pct } : { kind: "cards", cards: d.cards };
      attempt().first = { lever, prediction: { shippedPct: shippedValue, settles: d.settles === "yes", floorJobs: d.settles === "yes" ? floorValue : null } };
      attempt().second = null;
      void runLevers([lever, ...BASELINES], "Running your call, then four other ways to feed the same line.", "decide", "reveal");
    });
    return [h("h1", { tabindex: "-1", class: "step-title" }, "Make your call"), form];
  };

  const reveal = (): Node[] => {
    const a = attempt();
    const first = a.first!;
    const outcome = outcomeOf(a.plan, first.lever, a.results.get(leverId(first.lever))!);
    const headline = planHeadline(a.plan);
    const score = scoreOf(first.prediction, outcome);
    const rows = [{ name: leverShort(first.lever), you: true, outcome }, ...BASELINES.filter((l) => !sameLever(l, first.lever)).map((l) => ({ name: baselineName(l), outcome: outcomeOf(a.plan, l, a.results.get(leverId(l))!) }))];
    return [
      h("p", { class: "step-kicker" }, `You chose ${leverWords(first.lever)}.`),
      h("h1", { tabindex: "-1", class: "step-title reveal-big" }, headline.big),
      h(
        "div",
        { class: "step-body stack" },
        h("p", { class: "lede" }, headline.under),
        h("div", { class: "plate stack" }, resultLines(first.lever, outcome, first.prediction), goalBox(outcome), h("p", { class: "score" }, "Your guesses scored ", h("strong", { class: "num" }, String(score.score)), " out of 100.")),
        h("p", { class: "small muted honest" }, "These are averages over 200 runs of this same line, each with different luck. The range shows where most runs landed."),
        h(
          "section",
          { class: "stack-tight", "aria-labelledby": "others-h" },
          h("h2", { id: "others-h" }, "How other choices did on this same line"),
          compareTable("Your choice and four other ways to feed the same line, on the same luck", a.plan, rows),
          h("p", { class: "little-law" }, "Every extra card adds a job to the floor, and every job on the floor waits for the ones ahead of it. Output barely moves. Waiting does."),
        ),
        h("div", { class: "row" }, h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => go("other") }, "Try the other way on this line")),
      ),
    ];
  };

  const other = (): Node[] => {
    const a = attempt();
    const otherKind = a.first!.lever.kind === "pace" ? "cards" : "pace";
    const picker = leverPicker(otherKind, () => {});
    return [
      h("h1", { tabindex: "-1", class: "step-title" }, "Try the other way"),
      h(
        "div",
        { class: "step-body stack" },
        h("p", { class: "lede" }, "Same line, same plan, same luck. This time feed it the other way. You don't need to guess this round."),
        h("div", { class: "plate stack" }, picker),
        h(
          "div",
          { class: "row" },
          h(
            "button",
            {
              class: "btn btn-primary btn-lg",
              type: "button",
              onclick: () => {
                const d = g.draft;
                const lever: Lever = otherKind === "pace" ? { kind: "pace", pct: d.pct } : { kind: "cards", cards: d.cards };
                a.second = lever;
                void runLevers([lever], "Running it 200 times on the same luck.", "other", "compare");
              },
            },
            "Run the other way",
          ),
        ),
      ),
    ];
  };

  const compare = (): Node[] => {
    const a = attempt();
    const first = a.first!.lever;
    const second = a.second!;
    const o1 = outcomeOf(a.plan, first, a.results.get(leverId(first))!);
    const o2 = outcomeOf(a.plan, second, a.results.get(leverId(second))!);
    const rail = guardRailLevers(a.plan);
    return [
      h("h1", { tabindex: "-1", class: "step-title" }, "Your two tries, side by side"),
      h(
        "div",
        { class: "step-body stack" },
        h("p", { class: "lede" }, `${planHeadline(a.plan).big} Here's how each way did on it.`),
        h(
          "div",
          { class: "grid-2 cards-aligned" },
          [
            [first, o1, "Your first call"],
            [second, o2, "The other way"],
          ].map(([lever, outcome, title]) => h("div", { class: "plate stack" }, h("h2", {}, title as string, h("span", { class: "muted" }, `: ${leverWords(lever as Lever)}`)), resultLines(lever as Lever, outcome as Outcome, null), goalBox(outcome as Outcome))),
        ),
        h(
          "div",
          { class: "row" },
          h("button", { class: "btn btn-primary btn-lg", type: "button", onclick: () => void runLevers([...rail.pace, ...rail.cards], "Running both ways with a 20% mistake, on this same line.", "compare", "rail") }, "See what a wrong guess costs"),
        ),
      ),
    ];
  };

  const railStep = (): Node[] => {
    const a = attempt();
    const rail = guardRailLevers(a.plan);
    const out = (l: Lever) => outcomeOf(a.plan, l, a.results.get(leverId(l))!);
    const paces = rail.pace.map(out) as [Outcome, Outcome, Outcome];
    const caps = rail.cards.map(out) as [Outcome, Outcome, Outcome];
    const share = (o: Outcome) => Math.round(o.ceilingShare.mean * 100);
    const floorWords = (o: Outcome) =>
      o.floor.kind === "settled" ? `${jobs(o.floor.jobs.mean)} jobs waiting, leveled off.` : o.floor.kind === "climbing" ? `Jobs waiting: still climbing, ${per100Words(o.floor.per100.mean)}.` : "Jobs waiting: we couldn't tell.";
    // Each row's bar is its share of what the line could ship. A floor still climbing gets an amber dashed bar under it.
    const row = (title: string, o: Outcome) =>
      h(
        "li",
        {},
        h("span", { class: "rail-what" }, title),
        h("span", { class: "rail-cost" }, `Ships ${share(o)}% of what the line could. `, h("span", { class: o.floor.kind === "climbing" ? "climbing" : null }, floorWords(o))),
        h(
          "span",
          { class: "rail-bars", "aria-hidden": "true" },
          h("span", { class: "rail-bar" }, h("span", { style: `width: ${Math.min(100, Math.max(0, share(o)))}%` })),
          o.floor.kind === "climbing" ? h("span", { class: "rail-bar rail-bar-climbing" }) : null,
        ),
      );
    const cardsName = (l: Lever) => (l.kind === "cards" ? `${l.cards} cards` : "");

    // What this plan showed, said from the runs themselves rather than assumed.
    const capsSettled = caps.every((o) => o.floor.kind === "settled");
    const capSwing = Math.max(...caps.map((o) => Math.abs(share(o) - share(caps[1]))));
    const capSentence = capsSettled
      ? `Off by 20% either way, the cap moved your output by ${capSwing} ${capSwing === 1 ? "point" : "points"} at most, and the floor always leveled off.`
      : "Off by 20% either way, the cap kept the floor in check, though one run hadn't clearly leveled off.";
    const paceFloods = paces[2].floor.kind === "climbing";
    const paceLoss = share(paces[1]) - share(paces[0]);
    const paceParts: string[] = [];
    if (paceFloods) paceParts.push("20% too fast, and the floor never stopped filling.");
    else paceParts.push("This time 20% too fast didn't flood the floor, because orders were light and the line had room to spare.");
    if (paceLoss >= 3) paceParts.push(`20% too slow cost you ${paceLoss} points of output.`);
    else if (paces[1].floor.kind === "climbing") paceParts.push("20% too slow happened to land near the right pace, because the plan itself was too high. The pace at the plan was already flooding the floor.");
    else paceParts.push("20% too slow cost you almost nothing this time.");

    return [
      h("h1", { tabindex: "-1", class: "step-title" }, "What a wrong guess costs"),
      h(
        "div",
        { class: "step-body stack" },
        h("p", { class: "display rail-lede" }, "A card cap is a guard rail."),
        h("p", { class: "lede" }, `Nobody knows their line exactly. So we took a sensible starting point for each way, a pace at the plan and ${cardsName(rail.cards[1])}, and made it 20% wrong, once too low and once too high. Same line, same luck.`),
        h(
          "div",
          { class: "grid-2 cards-aligned" },
          h(
            "div",
            { class: "plate stack-tight rail-card" },
            h("h2", {}, h("i", { class: "marker marker-conwip", "aria-hidden": "true" }), " Cap the floor"),
            h("ul", { class: "rail-list" }, row(`20% too few, ${cardsName(rail.cards[0])}`, caps[0]), row(`Starting point, ${cardsName(rail.cards[1])}`, caps[1]), row(`20% too many, ${cardsName(rail.cards[2])}`, caps[2])),
            h("p", { class: "rail-sum" }, capSentence),
          ),
          h(
            "div",
            { class: "plate stack-tight rail-card" },
            h("h2", {}, h("i", { class: "marker marker-push", "aria-hidden": "true" }), " Set a pace"),
            h("ul", { class: "rail-list" }, row("20% too slow, 80% of the plan", paces[0]), row("Starting point, the plan", paces[1]), row("20% too fast, 120% of the plan", paces[2])),
            h("p", { class: "rail-sum" }, paceParts.join(" ")),
          ),
        ),
        h(
          "div",
          { class: "takeaway" },
          h(
            "p",
            {},
            "When you're not sure what your line can do, a cap keeps a bad guess small. Too few cards cost you a little output, and too many add a few jobs before the cap stops them. A pace has nothing like that. The right pace depends on what the line can really do, which is the very thing you don't know. Too slow and you give up output. Too fast and the floor just keeps filling.",
          ),
          paceFloods ? null : h("p", { class: "notice" }, "Try a new plan. When the plan runs high, you'll likely see a fast pace flood the floor."),
          h("p", { class: "small muted honest" }, "We tested this idea on 200 fresh runs, for a busy line like this one that ships about three quarters of a job each round and has more orders than it can make. On a quieter line the gap is smaller."),
        ),
        h(
          "div",
          { class: "row" },
          h(
            "button",
            {
              class: "btn btn-primary btn-lg",
              type: "button",
              onclick: () => {
                g.attempts.push({ plan: drawPlan(g.seed, g.attempts.length), first: null, second: null, results: new Map() });
                g.draft = { ...defaultDraft(), kind: g.attempts[g.attempts.length - 2]?.first?.lever.kind === "cards" ? "cards" : "pace" };
                go("decide");
              },
            },
            "Try a new plan",
          ),
        ),
      ),
    ];
  };

  /** A done step's button: the step you pressed, with the other way's result if you already have it. */
  const backTo = (to: Step) => go(to === "other" && attempt().second && attempt().results.has(leverId(attempt().second!)) ? "compare" : to);

  const paint = () => {
    const step = g.step;
    dropStill();
    const body = step === "brief" ? brief() : step === "decide" ? decide() : step === "reveal" ? reveal() : step === "other" ? other() : step === "compare" ? compare() : railStep();
    host.replaceChildren(...body);
    stepHost.replaceChildren(stepper(step, backTo));
    // Your tries show up once there is one, and until then the step has the page to itself.
    const tries = triesStrip(g);
    triesHost.replaceChildren(...(tries ? [tries] : []));
    triesHost.hidden = tries === null;
    root.classList.toggle("has-tries", tries !== null);
  };

  const stepHost = h("div", { class: "stepper-host" });
  const triesHost = h("div", { class: "tries-host" });
  const root = h("div", { class: "decide" }, h("div", { class: "decide-layout" }, h("div", { class: "decide-main" }, stepHost, host), triesHost));
  paint();

  return {
    title: "Plan a shift",
    nav: "decide",
    root,
    destroy() {
      leaving = true;
      controller?.abort();
      dropStill();
    },
  };
}
