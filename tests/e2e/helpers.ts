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
