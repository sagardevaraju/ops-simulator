/**
 * The one site build, item 16: a static site with hash based routing. Each screen arrives here as
 * it is built, and a screen that is not built has no route, no link and no "coming soon".
 */
import "uplot/dist/uPlot.min.css";
import "../ui/styles.css";
import { h } from "../ui/dom";
import { experimentsScreen } from "../ui/experiments";
import { decisionGameScreen } from "../ui/decisionGame";
import { handPlayScreen } from "../ui/handPlay";
import { homeScreen } from "../ui/home";
import type { Screen } from "../ui/screen";
import { testTabScreen } from "../ui/testTab";

const SITE = "Push and Pull Production Control Simulator";
const root = document.documentElement;

// ---------- Theme ----------

type Theme = "system" | "light" | "dark";
const THEME_KEY = "ops-sim-theme";

function savedTheme(): Theme {
  try {
    const value = localStorage.getItem(THEME_KEY);
    return value === "light" || value === "dark" ? value : "system";
  } catch {
    return "system";
  }
}

function applyTheme(theme: Theme): void {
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

// A change of system theme redraws the charts too, since uPlot paints on canvas.
window.matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => {
  if (!root.dataset.theme) window.dispatchEvent(new Event("themechange"));
});

function themeControl(): HTMLElement {
  const current = savedTheme();
  const options: [Theme, string][] = [
    ["system", "System"],
    ["light", "Day"],
    ["dark", "Night"],
  ];
  return h(
    "div",
    { class: "seg seg-sm", role: "radiogroup", "aria-label": "Theme" },
    options.map(([value, label]) =>
      h("label", {}, h("input", { type: "radio", name: "theme", value, checked: value === current, onchange: () => applyTheme(value) }), label),
    ),
  );
}

// ---------- Shell ----------

// Players see one way in. The experiments are for instructors, behind a quiet footer link, and the
// correctness checks sit on a route nothing links to.
const NAV: { id: Screen["nav"]; href: string; label: string }[] = [{ id: "play", href: "#/play", label: "Play" }];

const navLinks = NAV.map((item) => h("a", { href: item.href, "data-nav": item.id ?? "" }, item.label));
const main = h("main", { id: "main", class: "shell" });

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
          h("a", { class: "brand", href: "#/" }, h("span", { class: "brand-mark", "aria-hidden": "true" }), h("span", {}, "Push and Pull", h("span", { class: "brand-sub" }, " Production Control Simulator"))),
          h("nav", { class: "app-nav", "aria-label": "Screens" }, navLinks),
          themeControl(),
        ),
      ),
      main,
      h(
        "footer",
        { class: "app-footer" },
        h(
          "div",
          { class: "app-footer-inner" },
          h("span", {}, "Everything runs in your browser. Nothing is saved or sent anywhere."),
          h("a", { class: "footer-link", href: "#/experiments" }, "For instructors"),
        ),
      ),
    ),
  );
}

// ---------- Routes ----------

let current: Screen | null = null;

function notFound(path: string): Screen {
  const root = h(
    "div",
    { class: "stack-loose" },
    h("header", { class: "stack-tight page-head" }, h("h1", { tabindex: "-1" }, "There's nothing here")),
    h(
      "div",
      { class: "failure", role: "alert" },
      h("h3", {}, h("span", { class: "andon andon-down", "aria-hidden": "true" }), `We couldn't find ${path}`),
      h("p", {}, "The link may be old or mistyped. Head back to the start and you can play from there."),
      h("div", { class: "btn-group" }, h("a", { class: "btn btn-primary", href: "#/" }, "Go to the start"), h("a", { class: "btn", href: "#/play" }, "Start playing")),
    ),
  );
  return { title: "Not found", nav: null, root };
}

function screenFor(hash: string): Screen {
  const path = hash.replace(/^#/, "") || "/";
  const parts = path.split("/").filter(Boolean);
  if (parts.length === 0) return homeScreen();
  if (parts[0] === "experiments" && parts.length <= 2) return experimentsScreen(parts[1] ? decodeURIComponent(parts[1]) : undefined);
  if (parts[0] === "play" && parts.length === 1) return handPlayScreen();
  if (parts[0] === "decide" && parts.length === 1) return decisionGameScreen();
  if (parts[0] === "_checks" && parts.length === 1) return testTabScreen();
  return notFound(path);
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
