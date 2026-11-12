/**
 * The trailer: the 40 second video, played only when a visitor presses play, and the same story in
 * words under it, so the page reads well without the video. The files are static, in
 * public/trailer, and come from the site's own address. Nothing here sends anything anywhere.
 */
import { h } from "./dom";
import type { Screen } from "./screen";

/** Relative paths, so the files load from wherever the site is served, as Vite's base "./" does for the rest. */
const VIDEO = "trailer/hold-the-line-trailer.mp4";
const POSTER = "trailer/hold-the-line-trailer.jpg";

const CAPTION = "40 seconds, with music and no speech. Everything it shows is written out below.";
const FAILED = "The video didn't load here. Everything it shows is written out below.";

/** What the video shows, in order, for anyone who can't play it or hear it. */
const SHOWS = [
  "A line fed by MRP keeps starting jobs, and its floor fills up.",
  "On CONWIP, every job carries a card. With no free card, no new job starts.",
  "The same line on the same luck, MRP above and cards below. MRP never looks at the floor, so when a machine goes down it keeps starting jobs while the cards wait.",
  "After 160 rounds both lines have shipped about the same, 105 and 103. MRP has 48 jobs on the floor and the card line has 12.",
  "A class joins with one code, and the instructor sees every group. Each group plays one board together.",
  "It closes on the three ways in: Play, Plan and Watch. Then come the site's name and address.",
];

export function trailerScreen(): Screen {
  const caption = h("figcaption", { id: "trailer-caption", class: "trailer-caption" }, CAPTION);
  // A missing file or a browser that can't decode it leaves the poster and the words. The caption says so.
  const failed = () => {
    caption.textContent = FAILED;
    figure.dataset.failed = "";
  };
  const video = h(
    "video",
    {
      class: "trailer-video",
      controls: true,
      playsinline: true,
      preload: "metadata",
      poster: POSTER,
      width: 1920,
      height: 1080,
      "aria-label": "Hold the Line trailer",
      "aria-describedby": "trailer-caption",
      onerror: failed,
    },
    h("source", { src: VIDEO, type: "video/mp4", onerror: failed }),
    // Only a browser with no video support at all shows this.
    h("p", {}, "This browser can't play video. Everything it shows is written out below."),
  );
  const figure = h("figure", { class: "trailer-figure" }, video, caption);

  const root = h(
    "div",
    { class: "trailer" },
    h(
      "header",
      { class: "trailer-head page-head" },
      h("h1", { tabindex: "-1" }, "Hold the Line in 40 seconds"),
      h("p", { class: "lede" }, "The same line on the same luck, run by MRP and by cards, then played by a class."),
    ),
    figure,
    h(
      "nav",
      { class: "trailer-next", "aria-label": "Ways on" },
      h("a", { class: "btn btn-primary btn-lg", href: "#/play", "data-cta": "play" }, "Play"),
      h("a", { class: "trailer-link", href: "#/simulate", "data-route": "simulate" }, "Run a simulation"),
    ),
    h(
      "section",
      { class: "trailer-text", "aria-labelledby": "trailer-text-h" },
      h("h2", { id: "trailer-text-h" }, "What the video shows"),
      h(
        "ol",
        {},
        SHOWS.map((line) => h("li", {}, line)),
      ),
    ),
  );

  return {
    title: "Trailer",
    nav: null,
    root,
    destroy() {
      video.pause();
    },
  };
}
