/**
 * Shared browser checks, taken from the showcase's screenshot script (spike/screenshot_showcase.mjs):
 * no two controls overlap, and nothing overflows its plate or the page with every disclosure open.
 * Screens are checked at desktop widths only for now, as docs/local_trial_plan.md says.
 */
import { expect, type Page, type TestInfo } from "@playwright/test";
import { fileURLToPath } from "node:url";

export const WIDTHS = [1440, 1280] as const;
// The site is dark only, so every screen is checked in the night palette.
export const THEMES = ["dark"] as const;
export type Theme = (typeof THEMES)[number];

const SHOTS = fileURLToPath(new URL("../../docs/design_screens/", import.meta.url));

/** Opens a route with the theme set the way a visitor's system would set it. */
export async function open(page: Page, hash: string, width: number, theme: Theme): Promise<void> {
  await page.setViewportSize({ width, height: 900 });
  await page.emulateMedia({ colorScheme: theme });
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  (page as Page & { errors?: string[] }).errors = errors;
  await page.goto(`/${hash}`);
  await page.evaluate(() => document.fonts.ready);
}

export function pageErrors(page: Page): string[] {
  return (page as Page & { errors?: string[] }).errors ?? [];
}

/** No two visible controls may overlap. A collapsed container once drew one control over another. */
export async function expectNoOverlap(page: Page): Promise<void> {
  const overlaps = await page.evaluate(() => {
    const controls = [...document.querySelectorAll(".btn, .seg, input, select, textarea, .legend-toggle")].filter((e) => e.getClientRects().length > 0);
    const found: string[] = [];
    for (let i = 0; i < controls.length; i++) {
      for (let j = i + 1; j < controls.length; j++) {
        const a = controls[i]!;
        const b = controls[j]!;
        if (a.contains(b) || b.contains(a)) continue;
        const ra = a.getBoundingClientRect();
        const rb = b.getBoundingClientRect();
        const x = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
        const y = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
        if (x > 1 && y > 1) found.push(`${a.tagName.toLowerCase()}.${a.className} over ${b.tagName.toLowerCase()}.${b.className}`);
      }
    }
    return found;
  });
  expect(overlaps, "controls overlap").toEqual([]);
}

/**
 * Nothing may overflow its plate, section, chart or the page with every disclosure open. At desktop
 * widths a results table may not scroll sideways either, so no number is ever hidden. A chart's table
 * twin may scroll inside its plate, as the showcase allows.
 */
export async function expectNoOverflow(page: Page): Promise<void> {
  const overflow = await page.evaluate(() => {
    const details = [...document.querySelectorAll("details")];
    const wasOpen = details.map((d) => d.open);
    for (const d of details) d.open = true;
    const found: string[] = [];
    if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) found.push("page");
    for (const el of document.querySelectorAll(".plate, .section, .chart, .chart-table, .table-scroll, .failure, .empty, .notice")) {
      if (el.getClientRects().length === 0) continue;
      // A chart's table twin may scroll inside its plate, as the showcase allows. Results tables may not.
      if (el.matches(".chart .table-scroll")) continue;
      if (el.scrollWidth > el.clientWidth + 1) found.push(`${el.tagName.toLowerCase()}.${el.className} by ${el.scrollWidth - el.clientWidth}px`);
    }
    details.forEach((d, i) => (d.open = wasOpen[i]!));
    return found;
  });
  expect(overflow, "content overflows").toEqual([]);
}

/** The words the showcase rules out: jobs never coins, and the plant is fixed while the plan figure is off. */
export async function expectHouseWords(page: Page): Promise<void> {
  const text = (await page.locator("body").innerText()).toLowerCase();
  for (const banned of ["coin", "penny", "pennies", "hidden plant", "new plant", "coming soon", "lorem", "wip saving", "not its wip"]) {
    expect(text.includes(banned), `the page says "${banned}"`).toBe(false);
  }
  expect(text, "a value printed as NaN or undefined").not.toMatch(/\b(nan|undefined|infinity)\b/);
  // A raw float, such as 1.6666666666666667, anywhere in the page, shown or behind a disclosure.
  // Each text node on its own, so two neighbouring cells never run together into one number.
  const long = await page.evaluate(() => {
    const found: string[] = [];
    const walk = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    while (walk.nextNode()) {
      const match = walk.currentNode.textContent?.match(/\d\.\d{5,}/g);
      if (match) found.push(...match);
    }
    return found;
  });
  expect(long, "a number with more than 4 decimal places").toEqual([]);
  expect(text, "an en or em dash in the page text").not.toMatch(/[\u2013\u2014]/);
}

/**
 * Waits two frames, so the page has caught up with what just changed. A chart follows its box's
 * width on the next frame, so a resize needs this before a layout check. And headless Chromium
 * draws WebGL in software: closing a page while a 3D board that just opened is still building
 * leaves the next page's screenshot failing with "Unable to capture screenshot", so a test that
 * ends right after a 3D board opens calls this last.
 */
export async function twoFrames(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => requestAnimationFrame(() => done()))));
}

/**
 * One drawn frame of a game board's cards: in the post, on jobs, in the air and riding the return lane,
 * and the Free cards count shown. t is when the frame was recorded, after the board drew it.
 */
export type CardFrame = { t: number; inPost: number; onJobs: number; inAir: number; onLane: number; free: number };
type CardWatch = { cardFrames: CardFrame[]; rideClick: number | null; afterClick: { inAir: number; onLane: number } | null; cardWatch?: number };

/** A card's ride home along the return lane on Play, and its hop from the post onto a new job: PLAY_LANE_MS and CARD_MS in src/board/three/stage.ts. */
export const LANE_RIDE_MS = 1600;
export const CARD_HOP_MS = 760;

/**
 * Records the board's cards on every frame from now on, in place of any recording before, and returns
 * once the first frame is in, so the record starts before anything the test does next. Given a
 * selector, the first frame that shows a card riding the return lane also clicks it, in the page and on
 * that very frame, which draws the board again in the middle of the ride, and notes what the board says
 * the moment that drawing is done. A click sent from the test could arrive after the ride on a busy
 * machine, and a poll of the board from the test could step over the ride altogether.
 */
export async function watchCards(page: Page, clickOnRide?: string): Promise<void> {
  await page.evaluate(
    (click) =>
      new Promise<void>((started) => {
        const w = window as unknown as CardWatch;
        const watch = (w.cardWatch ?? 0) + 1;
        w.cardWatch = watch;
        w.cardFrames = [];
        w.rideClick = null;
        w.afterClick = null;
        const sample = () => {
          if (w.cardWatch !== watch) return;
          requestAnimationFrame(sample);
          const st = document.querySelector<HTMLElement>("[data-game] [data-cards-in-air]");
          const free = document.querySelector('[data-game] [data-count="free"] b');
          if (!st || !free) return;
          const n = (k: string) => Number(st.dataset[k]);
          const f = { t: performance.now(), inPost: n("cardsInPost"), onJobs: n("cardsOnJobs"), inAir: n("cardsInAir"), onLane: n("cardsOnLane"), free: Number(free.firstChild!.textContent) };
          w.cardFrames.push(f);
          started();
          if (click && w.rideClick === null && f.onLane > 0) {
            w.rideClick = f.t;
            document.querySelector<HTMLElement>(click)!.click();
            w.afterClick = { inAir: n("cardsInAir"), onLane: n("cardsOnLane") };
          }
        };
        requestAnimationFrame(sample);
      }),
    clickOnRide ?? null,
  );
}

export const cardFrames = (page: Page) => page.evaluate(() => (window as unknown as CardWatch).cardFrames);

/** The frames where anything changed, one line each, for a failure to show what the board did. */
export function cardStory(frames: CardFrame[]): string {
  const t0 = frames[0]?.t ?? 0;
  const lines: string[] = [];
  let last = "";
  for (const f of frames) {
    const now = `post ${f.inPost}, jobs ${f.onJobs}, air ${f.inAir}, lane ${f.onLane}, free ${f.free}`;
    if (now !== last) lines.push(`+${Math.round(f.t - t0)} ms: ${now}`);
    last = now;
  }
  return `${frames.length} frames\n${lines.join("\n")}`;
}

/**
 * One card's trip in the frames, checked as exactly as the frames can tell however few a slow renderer
 * draws: the card was in the air on every frame from the first that showed it gone until it landed, it
 * landed only once, and it was not home before its trip of ms was due. The trip starts between two
 * frames, after the one before it is first seen in the air, so the frame it is first seen home must come
 * at least ms after that one. Returns the first frame in the air and the first frame home.
 */
export function expectTrip(frames: CardFrame[], ms: number): { left: number; home: number } {
  const story = cardStory(frames);
  const left = frames.findIndex((f) => f.inAir > 0);
  const home = frames.findIndex((f, i) => i > left && f.inAir === 0);
  expect(left, story).toBeGreaterThan(0);
  expect(home, story).toBeGreaterThan(left);
  expect(frames.slice(left, home).filter((f) => f.inAir !== 1), story).toEqual([]);
  expect(frames.slice(home).filter((f) => f.inAir !== 0), story).toEqual([]);
  expect(frames[home]!.t - frames[left - 1]!.t, story).toBeGreaterThan(ms);
  return { left, home };
}

/**
 * After watchCards with a click, as a job ships: waits in the page, which sees every frame, until the
 * Free cards count has risen and held for a few frames, then checks the trip frame by frame. The card
 * left the job and was not home before its 1.6 second ride was due. It rode the return lane on an
 * unbroken run of frames, the click came on the first of them, and the moment that click had drawn the
 * board again the card was still in the air on the lane. From the last frame before it joined the lane
 * to the first after it left, the run spans most of the ride. Each of these holds however few frames a
 * busy machine draws. The count held until the card landed in the post, rose by one on that very frame
 * and stayed. Every one of the 7 cards was drawn exactly once on every frame.
 */
export async function expectLaneRideHome(page: Page, timeout = 15_000): Promise<void> {
  await page.waitForFunction(
    () => {
      const f = (window as unknown as CardWatch).cardFrames;
      const rose = f.findIndex((x) => x.free > f[0]!.free);
      return rose >= 0 && f.length - rose > 5;
    },
    undefined,
    { timeout },
  );
  const { frames, rideClick, afterClick } = await page.evaluate(() => {
    const w = window as unknown as CardWatch;
    return { frames: w.cardFrames, rideClick: w.rideClick, afterClick: w.afterClick };
  });
  const story = cardStory(frames);
  const { left, home } = expectTrip(frames, LANE_RIDE_MS);
  const joined = frames.findIndex((f) => f.onLane > 0);
  let last = joined;
  while (frames[last + 1]?.onLane === 1) last++;
  expect(joined, story).toBeGreaterThanOrEqual(left);
  expect(last, story).toBeLessThan(home);
  expect(frames.filter((f, i) => f.onLane !== 0 && (i < joined || i > last)), story).toEqual([]);
  expect(rideClick, story).toBe(frames[joined]!.t);
  expect(afterClick, story).toEqual({ inAir: 1, onLane: 1 });
  expect(frames[last + 1]!.t - frames[joined - 1]!.t, story).toBeGreaterThan(900);
  const before = frames[0]!.free;
  expect(frames.slice(0, home).filter((f) => f.free !== before), story).toEqual([]);
  expect(frames[home]!.inPost, story).toBe(frames[home - 1]!.inPost + 1);
  expect(frames.slice(home).filter((f) => f.free !== before + 1), story).toEqual([]);
  expect(frames.filter((f) => f.inPost + f.onJobs + f.inAir !== 7), story).toEqual([]);
}

/** Saves a full page screenshot under docs/design_screens with a clear name. */
export async function shoot(page: Page, name: string, info: TestInfo): Promise<void> {
  if (info.project.name !== "chromium") return;
  await page.waitForTimeout(250);
  await page.screenshot({ path: `${SHOTS}${name}.png`, fullPage: true, scale: "css", animations: "disabled" });
}

/** Words players never see on the main path: the jargon the game explains in plain words instead. */
export async function expectPlainWords(page: Page): Promise<void> {
  const text = (await page.locator("main").innerText()).toLowerCase();
  for (const jargon of ["floor wip", "throughput", "conwip", "replication", "measured", "arithmetic", "exploratory", "interval", "utilization", "seed"]) {
    expect(text.includes(jargon), `the player sees "${jargon}"`).toBe(false);
  }
  expect(await page.locator("main .tag").count(), "evidence tags on the main path").toBe(0);
}
