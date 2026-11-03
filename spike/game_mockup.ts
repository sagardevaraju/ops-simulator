/**
 * A still mockup of the hand play game screen, for Sagar's approval before the real screen is
 * rebuilt. It shows the slide start of CONWIP at 7 cards (module contract, "Slide start"): round 1,
 * Station 3's turn. Open with npm run dev at /spike/game_mockup.html, add ?theme=dark for night.
 */
import { Stage } from "../src/board/three/stage";

const params = new URLSearchParams(location.search);
const theme = params.get("theme");
if (theme === "dark" || theme === "light") document.documentElement.dataset.theme = theme;

const stageEl = document.getElementById("stage")!;
const stage = new Stage(stageEl);
stage.setMargins({ top: 108, bottom: 104, left: 28, right: 28 });

// The slide start: Station 3 machine and one waiting, Station 2 machine, Station 1 machine and three waiting.
stage.show({
  zones: {
    "machine.3": [true],
    "inbound.3": [true],
    "machine.2": [true],
    "inbound.2": [],
    "machine.1": [true],
    "inbound.1": [true, true, true],
  },
  freeCards: 0,
  totalCards: 7,
  shipped: 0,
  active: 3,
  status: { 1: "working", 2: "working", 3: "working" },
});

const coach = document.getElementById("coach")!;
const leader = document.getElementById("leader")!;
const line = leader.querySelector("line")!;
const hudTop = document.querySelector<HTMLElement>(".hud-top")!;

function placeLabels(): void {
  const anchors = stage.anchors();
  for (const el of document.querySelectorAll<HTMLElement>("[data-anchor]")) {
    const a = anchors[el.dataset.anchor!];
    if (!a) continue;
    el.style.transform = `translate(${Math.round(a.x)}px, ${Math.round(a.y)}px)`;
  }

  // The coach stands well clear of the top HUD, with a short leader to the machine's outline.
  const target = anchors[coach.dataset.target!];
  if (!target) return;
  const w = coach.offsetWidth;
  const h = coach.offsetHeight;
  const safeTop = hudTop.getBoundingClientRect().bottom + 40;
  // Up and to the left of the machine, over the empty rack space, so it never covers the station itself.
  const x = Math.max(24, Math.min(innerWidth - w - 24, target.x - w - 64));
  const y = Math.max(safeTop, target.y - h - 24);
  coach.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  line.setAttribute("x1", String(Math.round(x + w - 2)));
  line.setAttribute("y1", String(Math.round(y + h - 2)));
  line.setAttribute("x2", String(Math.round(target.x)));
  line.setAttribute("y2", String(Math.round(target.y - 4)));
}

stageEl.addEventListener("stagefit", placeLabels);
placeLabels();
window.addEventListener("resize", placeLabels);
matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => stage.retheme());
if (params.has("still")) stage.freeze();
document.documentElement.dataset.ready = "true";
