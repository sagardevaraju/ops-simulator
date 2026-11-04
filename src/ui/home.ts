/**
 * The start screen: an invitation to play. One line on what you'll do, a big start button and the
 * floor drawing. The words come from docs/game_copy.md.
 */
import { h } from "./dom";
import { floorArt } from "./floor";
import type { Screen } from "./screen";

export function homeScreen(): Screen {
  const root = h(
    "div",
    { class: "home" },
    h(
      "header",
      { class: "home-hero page-head" },
      h("span", { class: "nameplate" }, "Push and Pull Production Control Simulator"),
      h("h1", { tabindex: "-1" }, "Run a small factory line and see how many jobs you can ship."),
      h("p", { class: "lede" }, "Your planner tells you how much the line can make. The planner might be wrong. You choose how to feed the line, then you see what happens."),
      h("div", { class: "home-start" }, h("a", { class: "btn btn-primary btn-lg btn-start", href: "#/play" }, "Start playing"), h("span", { class: "muted" }, "About five minutes.")),
    ),
    h("div", { class: "floor-frame home-floor" }, floorArt()),
  );
  return { title: "Start", nav: "home", root };
}
