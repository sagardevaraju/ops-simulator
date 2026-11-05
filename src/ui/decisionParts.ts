/**
 * Pieces of the decision game that the live round shows too: the lever picker, a result in plain
 * sentences, the goal box and the comparison table. Moved here from decisionGame.ts unchanged, so
 * Plan looks and behaves as before. The words come from docs/game_copy.md.
 */
import { h } from "./dom";
import { jobs, per100Words, percent, roundsOnFloor, GAME, type Lever, type Outcome, type Plan, type Prediction } from "./gameModel";

/** What the picker edits: the lever chosen and each slider's place. */
export type LeverDraft = { kind: "pace" | "cards"; pct: number; cards: number };

export function leverHow(kind: "pace" | "cards"): string {
  return kind === "pace"
    ? "New jobs go onto the floor at a steady pace. You choose how fast, as a share of the plan."
    : "You hand out a fixed number of cards. A job needs a card to start and gives it back when it ships. So the floor never holds more jobs than you have cards.";
}

/** One result in plain sentences. */
export function resultLines(lever: Lever, outcome: Outcome, prediction: Prediction | null): HTMLElement {
  const lines: Node[] = [];
  lines.push(
    h(
      "div",
      { class: "result-line" },
      h("span", { class: "result-label" }, "Shipped each round"),
      h("span", { class: "result-value" }, h("strong", { class: "num" }, `${percent(outcome.shippedPct.mean)} of the plan`)),
      h(
        "span",
        { class: "result-guess" },
        `That's ${percent(outcome.ceilingShare.mean * 100)} of what the line could really ship.${prediction ? ` You guessed ${percent(prediction.shippedPct)} of the plan.` : ""}`,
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

export function goalBox(outcome: Outcome): HTMLElement {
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

export function compareTable(caption: string, plan: Plan, rows: { name: string; you?: boolean; outcome: Outcome }[]): HTMLElement {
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

export const baselineName = (lever: Lever) => (lever.kind === "pace" ? "A pace at the plan" : lever.kind === "arrival" ? "Let every order straight in" : `${lever.cards} cards`);

/**
 * The two ways to feed the line, each with its slider. With only set, just that way's slider shows.
 * Changes go straight into the draft, so a step can be left and come back to as it was.
 */
export function leverPicker(d: LeverDraft, only: "pace" | "cards" | null, onChange: () => void): HTMLElement {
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
}
