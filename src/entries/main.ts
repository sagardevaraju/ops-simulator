/**
 * The one site build, item 16: a static site with hash based routing. Each screen arrives here as
 * it is built, and a screen that is not built has no route, no link and no "coming soon".
 */
import "uplot/dist/uPlot.min.css";
import "../ui/styles.css";
import { h, svg } from "../ui/dom";
import { adminViewScreen } from "../ui/adminView";
import { experimentsScreen } from "../ui/experiments";
import { decisionGameScreen } from "../ui/decisionGame";
import { handPlayScreen } from "../ui/handPlay";
import { homeScreen } from "../ui/home";
import { liveRoundScreen } from "../ui/liveRound";
import type { Screen } from "../ui/screen";
import { simulateScreen } from "../ui/simulate";
import { testTabScreen } from "../ui/testTab";
import { trailerScreen } from "../ui/trailer";
import { COPYRIGHT } from "../ui/copyright";

// The site's name, by Sagar's decision of 2026-11-04. The meta description in index.html keeps the full project name.
const SITE = "Hold the Line";
const root = document.documentElement;

// ---------- Theme ----------

// The site is dark only, by Sagar's decision of 2026-11-03: the night tokens always apply, and there
// is no theme switch and no saved choice.
root.dataset.theme = "dark";

// ---------- Shell ----------

// The header's switch names the three modes, Play, Plan and Watch. Play is back in the header because
// it is one of the three, by Sagar's decision of 2026-11-04. The old experiment tables and the
// correctness checks sit on routes nothing links to.
const NAV: { id: Screen["nav"]; href: string; label: string; icon: string }[] = [
  // A play triangle, a target and a screen, drawn in strokes like the method markers.
  { id: "play", href: "#/play", label: "Play", icon: "M8 5.5v13l10.5-6.5z" },
  { id: "decide", href: "#/decide", label: "Plan", icon: "M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16zm0 4.5a3.5 3.5 0 1 0 0 7 3.5 3.5 0 0 0 0-7z" },
  { id: "simulate", href: "#/simulate", label: "Watch", icon: "M4 5.5h16v10H4zM9 19.5h6M12 15.5v4" },
];

const navIcon = (d: string) => svg("svg", { class: "switch-icon", viewBox: "0 0 24 24", "aria-hidden": "true" }, svg("path", { d }));
const navLinks = NAV.map((item) => h("a", { href: item.href, "data-nav": item.id ?? "" }, navIcon(item.icon), h("span", {}, item.label)));
const main = h("main", { id: "main", class: "shell" });
// The solo screens' promise. Group play sends things, so its screens say so here instead.
const SOLO_FOOTNOTE = "Everything runs in your browser. Nothing is saved or sent anywhere.";
const footnote = h("span", {}, SOLO_FOOTNOTE);

function shell(): void {
  const app = document.querySelector("#app");
  if (!app) return;
  app.replaceWith(
    h(
      "div",
      { id: "app", class: "app" },
      h("a", { class: "skip-link", href: "#main", onclick: (e: Event) => (e.preventDefault(), main.querySelector<HTMLElement>("h1")?.focus()) }, "Skip to content"),
      h(
        "header",
        { class: "app-header" },
        h(
          "div",
          { class: "app-header-inner" },
          // The brand left, the switch centred on the window, and an empty right side as wide as the brand's.
          h("a", { class: "brand", href: "#/", "aria-label": SITE }, h("span", { class: "brand-mark", "aria-hidden": "true" }), h("span", { class: "brand-name" }, SITE)),
          h("nav", { class: "app-nav", "aria-label": "Screens" }, navLinks),
          h("span", { class: "app-header-end", "aria-hidden": "true" }),
        ),
      ),
      main,
      h(
        "footer",
        { class: "app-footer" },
        h(
          "div",
          { class: "app-footer-inner" },
          footnote,
          h("span", { class: "app-footer-copyright" }, COPYRIGHT),
        ),
      ),
    ),
  );
}

// ---------- Routes ----------

let current: Screen | null = null;

/** A link that leads nowhere is not an alarm, so this is a plain plate with a way on. */
function notFound(): Screen {
  const root = h(
    "div",
    { class: "not-found" },
    h(
      "section",
      { class: "plate stack page-head" },
      h("h1", { tabindex: "-1" }, "There's nothing here"),
      h("p", {}, "The link may be old or mistyped. Head back to the start and you can play from there."),
      h("div", { class: "btn-group" }, h("a", { class: "btn btn-primary", href: "#/" }, "Go to the start"), h("a", { class: "btn", href: "#/play" }, "Play")),
    ),
  );
  return { title: "Not found", nav: null, root };
}

function screenFor(hash: string): Screen {
  const path = hash.replace(/^#/, "") || "/";
  const parts = path.split("/").filter(Boolean);
  if (parts.length === 0) return homeScreen();
  if (parts[0] === "_experiments" && parts.length <= 2) return experimentsScreen(parts[1] ? decodeURIComponent(parts[1]) : undefined);
  if (parts[0] === "simulate" && parts.length === 1) return simulateScreen();
  // The instructors' page used to live here. An old link lands on the simulation that replaced it.
  if (parts[0] === "experiments" && parts.length <= 2) {
    history.replaceState(null, "", "#/simulate");
    return simulateScreen();
  }
  if (parts[0] === "play" && parts.length === 1) return handPlayScreen();
  if (parts[0] === "decide" && parts.length === 1) return decisionGameScreen();
  if (parts[0] === "_checks" && parts.length === 1) return testTabScreen();
  // The trailer. Not in the header's switch, and the home page links to it under the routes.
  if (parts[0] === "trailer" && parts.length === 1) return trailerScreen();
  // Group play. Neither is in the header's switch, and the home page links to the join screen only.
  if (parts[0] === "join" && parts.length === 1) return liveRoundScreen();
  if (parts[0] === "admin" && parts.length === 1) return adminViewScreen();
  // The session route's admin link, #admin=<token>. The screen swaps the token for a cookie and clears it from the address.
  if (parts.length === 1 && parts[0]?.startsWith("admin=")) return adminViewScreen(parts[0].slice("admin=".length));
  return notFound();
}

function route(): void {
  // The skip link targets #main, which is not a route.
  if (location.hash === "#main") return;
  current?.destroy?.();
  let next: Screen;
  try {
    next = screenFor(location.hash);
  } catch (error) {
    next = brokenScreen(error);
  }
  current = next;
  main.replaceChildren(next.root);
  footnote.textContent = next.footnote ?? SOLO_FOOTNOTE;
  document.title = next.nav === "home" ? SITE : `${next.title} | ${SITE}`;
  for (const link of navLinks) {
    if (link.dataset.nav === next.nav) link.setAttribute("aria-current", "page");
    else link.removeAttribute("aria-current");
  }
  window.scrollTo(0, 0);
  // Move focus to the new heading so a screen reader hears where it landed. Not on first load.
  if (routed) next.root.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
  routed = true;
}
let routed = false;

function brokenScreen(error: unknown): Screen {
  const detail = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
  const root = h(
    "div",
    { class: "stack-loose" },
    h("header", { class: "stack-tight page-head" }, h("h1", { tabindex: "-1" }, "This screen could not open")),
    h(
      "div",
      { class: "failure", role: "alert" },
      h("h3", {}, h("span", { class: "andon andon-down", "aria-hidden": "true" }), "Something went wrong while building the screen"),
      h("p", {}, "Nothing was lost, since nothing is stored. Reload to try again, or go back to the start."),
      h("div", { class: "btn-group" }, h("button", { class: "btn btn-primary", type: "button", onclick: () => location.reload() }, "Reload"), h("a", { class: "btn", href: "#/" }, "Go to the start")),
      h("details", {}, h("summary", {}, "What the browser reported"), h("pre", {}, detail)),
    ),
  );
  return { title: "Could not open", nav: null, root };
}

shell();
window.addEventListener("hashchange", route);
route();
