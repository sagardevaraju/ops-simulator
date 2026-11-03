/**
 * The start screen. It says plainly what the game teaches and which screens are ready. The lesson's
 * words follow the recorded results in docs/guard_rail_tests.md ("Results") exactly: the guard rail
 * is replicated on a new seed around output 0.75 when orders exceed capacity, and the claim about
 * floor work at equal output failed its test, so the game makes no claim from that test.
 */
import { CHECKS } from "../checks";
import { NAMED_SETTINGS } from "../experiments/settings";
import { evidenceTag, h } from "./dom";
import type { Screen } from "./screen";

export function homeScreen(): Screen {
  const quick = CHECKS.filter((c) => c.tier === "fast").length;
  const root = h(
    "div",
    { class: "stack-loose home" },
    h(
      "header",
      { class: "stack page-head home-head" },
      h("span", { class: "nameplate" }, "Operations Excellence, Northwestern MEM"),
      h("h1", { tabindex: "-1" }, "Push and Pull Production Control Simulator"),
      h(
        "p",
        { class: "lede" },
        "When you cannot be sure what your line can really do, should you set a release rate or cap the work on the floor? This simulator runs both on the same plant, so you can see what each mistake costs.",
      ),
      h("div", { class: "btn-group" }, h("a", { class: "btn btn-primary btn-lg", href: "#/play" }, "Start playing")),
    ),

    h(
      "section",
      { class: "section", "aria-labelledby": "lesson-h" },
      h("header", {}, h("h2", { id: "lesson-h" }, "What it teaches")),
      h(
        "div",
        { class: "lesson-grid" },
        h(
          "div",
          { class: "plate stack lesson" },
          h("div", { class: "row" }, h("span", { class: "nameplate" }, "The lesson"), evidenceTag("replicated")),
          h("p", { class: "display" }, "Buy a cap for its guard rail."),
          h(
            "p",
            {},
            "Around output 0.75 jobs per round, when orders exceed capacity, a wrong card count costs little, and a wrong release rate costs a lot. That is the guard rail, and it is the main reason to cap the floor.",
          ),
          h(
            "ul",
            { class: "facts-list" },
            h(
              "li",
              {},
              "A 10% or 20% cut in cards loses 0.11 to 0.14 of the output that the same size cut in the release rate loses.",
              evidenceTag("measured"),
            ),
            h("li", {}, "One card too many adds 1 job to the floor. A release rate 5% too high adds about 12.5 jobs.", evidenceTag("measured")),
            h("li", {}, "Further out, near output 0.62, the rail did not meet its bars, so the lesson is stated around output 0.75 only.", evidenceTag("measured")),
          ),
          h(
            "p",
            { class: "small muted" },
            "From the recorded guard rail test on the Python gate model, run 2026-11-03 on a new seed, 731904265, with 200 replications under both hand off values. Its thresholds were assumed under Sagar's instruction of 2026-10-31 and were not read by him before the run.",
          ),
        ),
        h(
          "div",
          { class: "stack" },
          h(
            "div",
            { class: "plate-sunken stack-tight" },
            h("h3", {}, "Think of a road"),
            h(
              "p",
              {},
              "Push is a ramp meter: a light lets one car on every so often. A cap is a garage with a fixed number of passes, and a car gets on only when another hands its pass back. Both drive the same road. Set the light too fast and cars pile up without limit. Hand out too many passes and you have exactly that many extra cars.",
            ),
          ),
          h(
            "div",
            { class: "plate-sunken stack-tight" },
            h("div", { class: "row" }, h("h3", {}, "What the evidence ruled out"), evidenceTag("failed")),
            h("p", {}, "A second claim, about how much floor work a cap saves at equal output, failed its recorded test. The game makes no claim about it."),
          ),
          h(
            "dl",
            { class: "facts plate-sunken" },
            h("dt", {}, "The plant"),
            h("dd", {}, "Three stations, each 0.80 jobs per round, SCV 0.20. It stays fixed. The plan figure is what may be off."),
            h("dt", {}, "Units"),
            h("dd", {}, "Times in rounds, rates in jobs per round, floor WIP in jobs."),
            h("dt", {}, "A job"),
            h("dd", {}, "One unit of work moving down the line."),
          ),
        ),
      ),
    ),

    h(
      "section",
      { class: "section", "aria-labelledby": "ready-h" },
      h("header", {}, h("h2", { id: "ready-h" }, "Ready to use"), h("p", {}, "Everything runs in this browser. Nothing is stored or sent.")),
      h(
        "div",
        { class: "grid-2" },
        h(
          "a",
          { class: "plate stack-tight tile", href: "#/experiments" },
          h("span", { class: "nameplate" }, "Experiments"),
          h("h3", {}, "Rerun the named settings"),
          h(
            "p",
            {},
            `${NAMED_SETTINGS.length} named settings the deck cites, on the record's seed, with 95% intervals. A level is shown only once it has settled, and a growing queue shows its growth rate.`,
          ),
          h("span", { class: "btn tile-action" }, "Open the experiments"),
        ),
        h(
          "a",
          { class: "plate stack-tight tile", href: "#/checks" },
          h("span", { class: "nameplate" }, "Correctness checks"),
          h("h3", {}, "See the model checked live"),
          h(
            "p",
            {},
            `${CHECKS.length} checks: conservation, best case bounds, Little's Law, hand traces, the course's figures, seeds and replay hashes. ${quick} run when the screen opens.`,
          ),
          h("span", { class: "btn tile-action" }, "Open the checks"),
        ),
      ),
    ),

    h(
      "section",
      { class: "section", "aria-labelledby": "words-h" },
      h("header", {}, h("h2", { id: "words-h" }, "How each number is labelled")),
      h(
        "dl",
        { class: "evidence-key" },
        h("dt", {}, evidenceTag("measured")),
        h("dd", {}, "From a simulation run, with a 95% interval where it varies."),
        h("dt", {}, evidenceTag("arithmetic")),
        h("dd", {}, "Follows from the rules, such as a cap's floor equalling the cap under a backlog. Taught, and not counted as evidence."),
        h("dt", {}, evidenceTag("exploratory")),
        h("dd", {}, "A pattern found after looking at the data. Not a confirmed claim."),
        h("dt", {}, evidenceTag("replicated")),
        h("dd", {}, "A claim that passed its own recorded test on a seed chosen after the claim was written."),
        h("dt", {}, evidenceTag("failed")),
        h("dd", {}, "A claim whose recorded test did not pass. It is not stated as true anywhere."),
      ),
    ),
  );
  return { title: "Start", nav: "home", root };
}
