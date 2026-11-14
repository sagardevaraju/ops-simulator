import { expect, test, type Page } from "@playwright/test";
import { expectHouseWords, expectNoOverflow, expectNoOverlap, open, pageErrors, shoot, twoFrames } from "./helpers";

/**
 * The trailer page, #/trailer: the 40 second video, the same story in words, and two ways on. The
 * headless browser may not decode the video, so these checks look at the markup and the layout, never
 * at playback.
 */

/** Phones upright and sideways, a tablet, short laptops and desktops. */
const SIZES = [
  { width: 320, height: 568 },
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 568, height: 320 },
  { width: 844, height: 390 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;
/** At these sizes the heading, the whole video and Play fit in the first window. */
const ONE_SCREEN = new Set(["1024x768", "1280x720", "1440x900", "1920x1080"]);
/** The design screenshots, by size. */
const SHOTS: Record<string, string> = { "1440x900": "trailer-1440-dark", "390x844": "trailer-390-dark", "844x390": "trailer-844x390-dark" };

const video = (page: Page) => page.locator("main video");

for (const size of SIZES) {
  const name = `${size.width}x${size.height}`;
  test(`trailer at ${name}`, async ({ page }, info) => {
    await open(page, "#/trailer", size.width, "dark");
    await page.setViewportSize(size);
    await twoFrames(page);
    await expect(page.locator("main h1")).toHaveText("Hold the Line in 40 seconds");
    await expect(page.locator("h1")).toHaveCount(1);
    await expect(page).toHaveTitle("Trailer | Hold the Line");
    await expect(page.locator("main .lede")).toHaveText("The same line on the same luck, run by MRP and by cards, then played by a class.");
    // Not one of the header's three modes, so none is marked current.
    await expect(page.getByRole("navigation", { name: "Screens" }).locator("[aria-current]")).toHaveCount(0);

    // The video: native controls, played only when asked, with its source and poster from the site itself.
    const v = video(page);
    await expect(v).toHaveCount(1);
    await expect(v).toHaveAccessibleName("Hold the Line trailer");
    await expect(v).toHaveAttribute("controls", "");
    await expect(v).toHaveAttribute("playsinline", "");
    await expect(v).toHaveAttribute("preload", "metadata");
    expect(await v.getAttribute("poster")).toBe("trailer/hold-the-line-trailer.jpg");
    for (const attr of ["autoplay", "loop", "muted"]) expect(await v.getAttribute(attr), attr).toBeNull();
    expect(await v.evaluate((e: HTMLVideoElement) => ({ autoplay: e.autoplay, loop: e.loop, muted: e.muted, paused: e.paused }))).toEqual({ autoplay: false, loop: false, muted: false, paused: true });
    await expect(v.locator("source")).toHaveAttribute("src", "trailer/hold-the-line-trailer.mp4");
    await expect(v.locator("source")).toHaveAttribute("type", "video/mp4");
    await expect(page.locator(".trailer-caption")).toHaveText("40 seconds, with music and no speech. Everything it shows is written out below.");

    // The box is 16 by 9 at every size, fills the column on a phone, and stops at 1024px wide on a desktop.
    const box = (await v.boundingBox())!;
    expect(Math.abs(box.width / box.height - 16 / 9), "a 16 by 9 box").toBeLessThan(0.01);
    expect(box.width).toBeLessThanOrEqual(1024);
    if (size.width < 768 && size.height > size.width) expect(box.width, "the video fills a phone's column").toBeGreaterThanOrEqual(size.width - 2 * 16 - 1);
    // Sideways, the whole video fits in the window once scrolled to.
    if (size.height < 540) expect(box.height, "the video fits a sideways phone's height").toBeLessThanOrEqual(size.height);
    expect(box.width, "never a postage stamp").toBeGreaterThanOrEqual(Math.min(320, size.width - 32));
    // The keyboard reaches the video, right after the header, and it shows a focus ring.
    for (let i = 0; i < 8 && !(await v.evaluate((e) => document.activeElement === e)); i++) await page.keyboard.press("Tab");
    await expect(v).toBeFocused();
    expect(await v.evaluate((e) => getComputedStyle(e).outlineStyle)).toBe("solid");
    expect(await v.evaluate((e) => parseFloat(getComputedStyle(e).outlineWidth))).toBeGreaterThanOrEqual(3);
    await v.evaluate((e: HTMLVideoElement) => e.blur());
    await page.evaluate(() => window.scrollTo(0, 0));

    // Two ways on: the yellow Play, as on the home page, and a quieter link to the simulation.
    const play = page.locator("main [data-cta=play]");
    await expect(play).toHaveText("Play");
    await expect(play).toHaveAttribute("href", "#/play");
    await expect(play).toHaveClass("btn btn-primary btn-lg");
    await expect(page.locator("main .btn-primary")).toHaveCount(1);
    const sim = page.locator("main").getByRole("link", { name: "Run a simulation" });
    await expect(sim).toHaveAttribute("href", "#/simulate");
    for (const target of [play, sim]) expect((await target.boundingBox())!.height, "a 44px tap target").toBeGreaterThanOrEqual(44);
    if (ONE_SCREEN.has(name)) {
      for (const part of [page.locator("main h1"), v, play]) await expect(part).toBeInViewport({ ratio: 1 });
    }

    // The words carry the video for anyone who can't play it or hear it.
    await expect(page.getByRole("heading", { level: 2, name: "What the video shows" })).toBeVisible();
    const shows = page.locator(".trailer-text ol li");
    await expect(shows).toHaveCount(6);
    await expect(shows.nth(1)).toContainText("every job carries a card");
    await expect(shows.nth(3)).toHaveText("After 160 rounds both lines have shipped about the same, 105 and 103. MRP has 48 jobs on the floor and the card line has 12.");
    // The close names all three of the header's ways in, as the video does.
    await expect(shows.nth(5)).toHaveText("It closes on the three ways in: Play, Plan and Watch. Then come the site's name and address.");

    // No dashes and no semicolons in the page's words, the fallback inside the video included.
    for (const text of [await page.locator("main").innerText(), (await page.locator("main").textContent())!]) expect(text).not.toMatch(/[-–—;]/);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "no sideways scroll").toBeLessThanOrEqual(0);
    await expectHouseWords(page);
    await expectNoOverlap(page);
    await expectNoOverflow(page);
    expect(pageErrors(page)).toEqual([]);
    if (SHOTS[name]) {
      // The shot waits until the video has its first details and the browser has stopped fetching, or until it gave up.
      // Chromium's own controls keep their loading spinner up for a moment after that, so the shot waits a little more.
      const settled = (e: HTMLVideoElement) => e.closest("[data-failed]") !== null || (e.readyState >= e.HAVE_METADATA && e.networkState !== e.NETWORK_LOADING);
      await expect.poll(() => v.evaluate(settled), { timeout: 15_000 }).toBe(true);
      await page.waitForTimeout(1500);
      await shoot(page, SHOTS[name], info);
    }
  });
}

test("the home page's Trailer button reaches the trailer, and Play goes on to hand play", async ({ page }) => {
  await open(page, "?still#/", 1440, "dark");
  const link = page.getByRole("link", { name: "Trailer", exact: true });
  await expect(link).toHaveAttribute("href", "#/trailer");
  await link.click();
  await expect(page.locator("main h1")).toHaveText("Hold the Line in 40 seconds");
  await expect(page.locator("main h1")).toBeFocused();
  await expect(page).toHaveTitle("Trailer | Hold the Line");
  await page.locator("main [data-cta=play]").click();
  await expect(page).toHaveURL(/#\/play$/);
  await expect(page.locator("[data-start]")).toBeVisible();
  await twoFrames(page);
});

test("the trailer asks no server for anything but its own files", async ({ page }) => {
  const calls: string[] = [];
  page.on("request", (request) => calls.push(request.url()));
  await open(page, "#/trailer", 1440, "dark");
  await expect(video(page)).toBeVisible();
  await page.waitForTimeout(500);
  const origin = new URL(page.url()).origin;
  expect(calls.filter((url) => !url.startsWith(origin) && !url.startsWith("data:")), "requests to another site").toEqual([]);
  expect(calls.filter((url) => url.includes("/api/")), "server calls").toEqual([]);
});

test("a video that fails to load leaves the poster box and the words", async ({ page }) => {
  await page.route("**/trailer/hold-the-line-trailer.mp4", (route) => route.abort());
  await open(page, "#/trailer", 390, "dark");
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".trailer-figure")).toHaveAttribute("data-failed", "");
  await expect(page.locator(".trailer-caption")).toHaveText("The video didn't load here. Everything it shows is written out below.");
  const box = (await video(page).boundingBox())!;
  expect(Math.abs(box.width / box.height - 16 / 9)).toBeLessThan(0.01);
  await expect(page.locator(".trailer-text ol li")).toHaveCount(6);
  await expect(page.locator("main [data-cta=play]")).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await expectHouseWords(page);
});

test("leaving the page stops the video", async ({ page }) => {
  await open(page, "#/trailer", 1440, "dark");
  const v = video(page);
  // A muted play is allowed without a gesture. It only proves that leaving pauses whatever plays.
  const started = await v.evaluate(async (e: HTMLVideoElement) => {
    e.muted = true;
    try {
      await e.play();
      return true;
    } catch {
      return false;
    }
  });
  test.skip(!started, "this browser cannot play the video here");
  const handle = await v.elementHandle();
  await page.evaluate(() => (location.hash = "#/no-such-screen"));
  await expect(page.locator("main h1")).toHaveText("There's nothing here");
  expect(await handle!.evaluate((e: HTMLVideoElement) => e.paused)).toBe(true);
});
