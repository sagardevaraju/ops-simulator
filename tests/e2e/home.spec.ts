import { expect, test, type Page } from "@playwright/test";
import { expectHouseWords, expectNoOverflow, expectNoOverlap, expectPlainWords, open, pageErrors, shoot, twoFrames } from "./helpers";

/** docs/design_home.md section 7: the home page's acceptance checks. */

/** Every size the home page is checked at: phones, tablets, short laptops and desktops. */
const SIZES = [
  { width: 375, height: 812 },
  { width: 390, height: 844 },
  { width: 768, height: 1024 },
  { width: 1024, height: 768 },
  { width: 1280, height: 720 },
  { width: 1440, height: 760 },
  { width: 1440, height: 900 },
  { width: 1920, height: 1080 },
] as const;
/** At these sizes the whole page part fits in one window: the words, Play, both routes, both boards and all three lessons. */
const ONE_SCREEN = new Set(["1024x768", "1280x720", "1440x760", "1440x900", "1920x1080"]);

/** Everything a visitor must see on the home page, in the order a narrow window stacks it. */
const PARTS = ["h1", "[data-cta=play]", ".home-board[data-method=push]", ".home-board[data-method=push] .home-board-nums", ".home-board[data-method=conwip]", ".home-board[data-method=conwip] .home-board-nums", ".home-learn li >> nth=0", ".home-learn li >> nth=1", ".home-learn li >> nth=2", "[data-route=decide]", "[data-route=simulate]", "[data-route=trailer]"];

/**
 * Header A: the brand left and one switch centred on the window, with exactly Play, Plan and Watch.
 * None is current on the home page. Each link is a 44px tap target, and the brand keeps its name on a phone.
 */
async function expectHeader(page: Page, width: number): Promise<void> {
  const nav = page.getByRole("navigation", { name: "Screens" });
  await expect(nav.getByRole("link")).toHaveText(["Play", "Plan", "Watch"]);
  expect(await nav.getByRole("link").evaluateAll((els) => els.map((e) => e.getAttribute("href")))).toEqual(["#/play", "#/decide", "#/simulate"]);
  await expect(nav.locator("[aria-current]")).toHaveCount(0);
  await expect(nav.locator("svg")).toHaveCount(3);
  for (const link of await nav.getByRole("link").all()) expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  const box = (await nav.boundingBox())!;
  expect(Math.abs(box.x + box.width / 2 - width / 2), "the switch sits at the window's centre").toBeLessThanOrEqual(2);
  await expect(page.getByRole("link", { name: "Hold the Line", exact: true })).toHaveAttribute("href", "#/");
  if (width >= 520) await expect(page.locator(".brand-name")).toHaveText("Hold the Line");
  await expect(page.locator(".app-header")).not.toContainText("Push and Pull");
}

const board = (page: Page, method: "push" | "conwip") => page.locator(`.home-board[data-method="${method}"]`);
const num = async (page: Page, method: "push" | "conwip", key: "round" | "floor" | "shipped") => Number(await board(page, method).getAttribute(`data-${key}`));

for (const size of SIZES) {
  const name = `${size.width}x${size.height}`;
  test(`home at ${name}`, async ({ page }, info) => {
    await open(page, "?still#/", size.width, "dark");
    await page.setViewportSize(size);
    await twoFrames(page);
    await expect(page.locator("h1")).toHaveText("Starting more jobs doesn't get more jobs done.");
    await expect(page).toHaveTitle("Hold the Line");
    await expect(page.locator("h1")).toHaveCount(1);
    // Nothing scrolls sideways at any size.
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    if (ONE_SCREEN.has(name)) {
      // A laptop or larger shows every part at once, with no scrolling.
      for (const part of PARTS) await expect(page.locator(part), part).toBeInViewport({ ratio: 1 });
    } else {
      // A tablet or phone stacks them: the words and Play, the boards, what you'll learn, then the routes. Each shows once scrolled to.
      const tops: number[] = [];
      for (const part of PARTS) {
        const el = page.locator(part);
        await el.scrollIntoViewIfNeeded();
        await expect(el, part).toBeInViewport();
        tops.push(await el.evaluate((e) => e.getBoundingClientRect().top + window.scrollY));
      }
      expect(tops, "the parts stack in order").toEqual([...tops].sort((x, y) => x - y));
      await page.evaluate(() => window.scrollTo(0, 0));
    }
    // Every tap target is at least 44px tall.
    for (const target of ["[data-cta=play]", ".home-route:has([data-route=decide])", ".home-route:has([data-route=simulate])"]) {
      expect((await page.locator(target).boundingBox())!.height, target).toBeGreaterThanOrEqual(44);
    }
    // The two quiet links are 44px tall on a phone or tablet, and at least 32px on a short laptop, where a mouse points at them.
    for (const target of ["[data-route=join]", "[data-route=trailer]"]) {
      expect((await page.locator(target).boundingBox())!.height, target).toBeGreaterThanOrEqual(size.width < 1024 || size.height > 800 ? 44 : 32);
    }
    // The class line never slips under the learn strip, where it would be hidden.
    const classLine = (await page.locator(".home-class").boundingBox())!;
    const learn = (await page.locator(".home-learn").boundingBox())!;
    expect(classLine.y + classLine.height <= learn.y || classLine.y >= learn.y + learn.height, "the class line clear of the learn strip").toBe(true);
    // The board's figures stay readable, and its chip never runs into them.
    for (const method of ["push", "conwip"] as const) {
      const chip = (await board(page, method).locator(".chip").boundingBox())!;
      const nums = (await board(page, method).locator(".home-board-nums").boundingBox())!;
      expect(chip.x + chip.width, `${method} chip clear of its figures`).toBeLessThan(nums.x);
      expect(await board(page, method).locator(".home-board-nums b").first().evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(22);
    }
    // Play is the one yellow button, and it goes to hand play.
    const play = page.locator("[data-cta=play]");
    await expect(play).toHaveText("Play");
    // Play stands alone, and the route cards sit about 24px under it on a laptop.
    await expect(page.locator(".home-cta")).toHaveText("Play");
    if (ONE_SCREEN.has(name)) {
      const gap = (await page.locator(".home-routes").boundingBox())!.y - ((await play.boundingBox())!.y + (await play.boundingBox())!.height);
      expect(Math.abs(gap - 24), "the routes sit 24px under Play").toBeLessThanOrEqual(4);
    }
    expect(await play.getAttribute("href")).toMatch(/#\/play$/);
    await expect(page.locator("main .btn-primary")).toHaveCount(1);
    // One link per secondary route.
    await expect(page.locator("[data-route=decide]")).toHaveCount(1);
    await expect(page.locator("[data-route=simulate]")).toHaveCount(1);
    expect(await page.locator("[data-route=decide]").getAttribute("href")).toMatch(/#\/decide$/);
    expect(await page.locator("[data-route=simulate]").getAttribute("href")).toMatch(/#\/simulate$/);
    // The trailer link sits by the class link, a quiet text link in the same size and colour, and it never moves the boards.
    const trailer = page.locator("[data-route=trailer]");
    await expect(trailer).toHaveText("Watch the trailer");
    expect(await trailer.getAttribute("href")).toMatch(/#\/trailer$/);
    await expect(page.locator(".home-class a")).toHaveText(["In a class? Join with a code", "Watch the trailer"]);
    const look = (e: Element) => [getComputedStyle(e).fontSize, getComputedStyle(e).fontWeight, getComputedStyle(e).color].join(" ");
    expect(await trailer.evaluate(look)).toBe(await page.locator("[data-route=join]").evaluate(look));
    if (size.width >= 375) expect((await trailer.boundingBox())!.y, "one row with the class link").toBe((await page.locator("[data-route=join]").boundingBox())!.y);
    const stage = await page.locator(".home-stage").boundingBox();
    await trailer.evaluate((e: HTMLElement) => (e.style.display = "none"));
    expect(await page.locator(".home-stage").boundingBox(), "the boards stay put").toEqual(stage);
    await trailer.evaluate((e: HTMLElement) => (e.style.display = ""));
    // No dashes and no semicolons in the page's prose.
    for (const text of await page.locator("h1, .lede, .home-cta, .home-route, .home-learn").allInnerTexts()) expect(text).not.toMatch(/[-–—;]/);
    await expect(page.getByRole("link", { name: "For instructors" })).toHaveCount(0);
    await expectHeader(page, size.width);
    await expect(page.locator('a[href*="checks"]')).toHaveCount(0);
    await expect(page.locator(".home-stage")).toHaveAttribute("role", "group");
    // The headline leads, with no nameplate repeating the header's brand, and the board calls the capped line Pull.
    await expect(page.locator(".home .nameplate")).toHaveCount(0);
    await expect(page.locator(".home-board .chip")).toHaveText(["Push", "Pull, 12 cards"]);
    await expectPlainWords(page);
    await expectHouseWords(page);
    await expectNoOverlap(page);
    await expectNoOverflow(page);
    expect(pageErrors(page)).toEqual([]);
    await shoot(page, `home-${name}-dark`, info);
  });
}

test("live: both lines run from the engine, push fills and CONWIP stays at or under its cards", async ({ page }) => {
  await open(page, "#/", 1440, "dark");
  await expect(page.locator(".home")).toHaveAttribute("data-hero", "live");
  expect(await num(page, "push", "round")).toBeGreaterThanOrEqual(120);
  expect(await num(page, "conwip", "round")).toBeGreaterThanOrEqual(120);
  const before = await num(page, "push", "round");
  let conwipMost = await num(page, "conwip", "floor");
  for (let i = 0; i < 6; i++) {
    await page.waitForTimeout(500);
    conwipMost = Math.max(conwipMost, await num(page, "conwip", "floor"));
  }
  expect(await num(page, "push", "round")).toBeGreaterThan(before);
  expect(await num(page, "push", "floor")).toBeGreaterThan(await num(page, "conwip", "floor"));
  expect(conwipMost).toBeLessThanOrEqual(12);
  // The figure says the engine's count, and the screen reader hears the same.
  await expect(board(page, "push").locator(".home-board-nums b").first()).toHaveText(String(await num(page, "push", "floor")));
  await expect(page.locator(".home-board canvas")).toHaveCount(2);
  await twoFrames(page);
});

test("still: the boards show round 240 and do not move", async ({ page }) => {
  await open(page, "?still#/", 1440, "dark");
  await expect(page.locator(".home")).toHaveAttribute("data-hero", "still");
  expect(await num(page, "push", "round")).toBe(240);
  expect(await num(page, "conwip", "round")).toBe(240);
  await twoFrames(page);
  const stage = page.locator(".home-stage");
  const first = await stage.screenshot();
  await page.waitForTimeout(1000);
  expect(await stage.screenshot()).toEqual(first);
  expect(await num(page, "push", "round")).toBe(240);
});

test("reduced motion: the boards are still too", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "#/", 1440, "dark");
  await expect(page.locator(".home")).toHaveAttribute("data-hero", "still");
  await page.waitForTimeout(1200);
  expect(await num(page, "push", "round")).toBe(240);
  await twoFrames(page);
});

test("flat: without WebGL the boards are the flat floor, with chips and figures", async ({ page }) => {
  await open(page, "?flat#/", 1440, "dark");
  await expect(page.locator(".home")).toHaveAttribute("data-hero", "flat");
  await expect(page.locator("canvas")).toHaveCount(0);
  await expect(page.locator(".home-board")).toHaveCount(2);
  await expect(page.locator(".home-board svg.floor")).toHaveCount(2);
  await expect(page.locator(".home-board .chip")).toHaveText(["Push", "Pull, 12 cards"]);
  await expect(page.locator(".home-board-nums")).toHaveCount(2);
  expect(await num(page, "push", "floor")).toBeGreaterThan(await num(page, "conwip", "floor"));
  await expectNoOverflow(page);
  expect(pageErrors(page)).toEqual([]);
});

test("leaving and coming back twice leaves no stray board or timer", async ({ page }) => {
  // Counts the timers set for the boards' next round that are still waiting to fire.
  await page.addInitScript(() => {
    const live = new Set<number>();
    const set = window.setTimeout.bind(window);
    const clear = window.clearTimeout.bind(window);
    (window as unknown as { liveRounds: () => number }).liveRounds = () => live.size;
    window.setTimeout = ((fn: () => void, ms?: number, ...rest: unknown[]) => {
      const id = set(() => {
        live.delete(id);
        fn();
      }, ms, ...rest) as unknown as number;
      if (ms === 850) live.add(id);
      return id;
    }) as typeof window.setTimeout;
    window.clearTimeout = ((id?: number) => {
      if (id !== undefined) live.delete(id);
      clear(id);
    }) as typeof window.clearTimeout;
  });
  await open(page, "#/", 1440, "dark");
  for (let i = 0; i < 2; i++) {
    await page.evaluate(() => (location.hash = "#/simulate"));
    await expect(page.locator("[data-sim]")).toBeVisible();
    await twoFrames(page);
    expect(await page.evaluate(() => (window as unknown as { liveRounds: () => number }).liveRounds())).toBe(0);
    await page.evaluate(() => (location.hash = "#/"));
    await expect(page.locator(".home")).toHaveAttribute("data-hero", "live");
  }
  await expect(page.locator(".home-board canvas")).toHaveCount(2);
  await expect(page.locator("canvas")).toHaveCount(2);
  expect(await page.evaluate(() => (window as unknown as { liveRounds: () => number }).liveRounds())).toBe(1);
  await twoFrames(page);
});

test("the site is always dark, with no theme switch", async ({ page }) => {
  await open(page, "#/", 1440, "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(background).toBe("rgb(17, 24, 32)");
  await expect(page.getByRole("radiogroup", { name: "Theme" })).toHaveCount(0);
  await twoFrames(page);
});

test("keyboard: the skip link comes first and moves focus to the heading", async ({ page }) => {
  await open(page, "#/", 1440, "dark");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("h1")).toBeFocused();
  await twoFrames(page);
});

test("an unknown route shows a plain plate with a way on", async ({ page }, info) => {
  await open(page, "#/no-such-screen", 1440, "dark");
  await expect(page.locator("main h1")).toHaveText("There's nothing here");
  await expect(page.getByRole("alert")).toHaveCount(0);
  await expect(page.locator("main .andon")).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Go to the start" })).toHaveAttribute("href", "#/");
  await expect(page.locator("main").getByRole("link", { name: "Play" })).toHaveAttribute("href", "#/play");
  await expectHouseWords(page);
  await expectNoOverflow(page);
  await shoot(page, "not-found-1440-dark", info);
});

test("the old checks route is gone, and the checks live on an unlinked route", async ({ page }) => {
  await open(page, "#/checks", 1440, "dark");
  await expect(page.locator("main h1")).toHaveText("There's nothing here");
  await page.goto("/#/_checks");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Correctness checks");
});

test("Plan a shift and the not found page never scroll sideways on a phone", async ({ page }) => {
  for (const hash of ["#/decide", "#/no-such-screen"]) {
    await open(page, hash, 375, "dark");
    await page.setViewportSize({ width: 375, height: 812 });
    await twoFrames(page);
    await expect(page.locator("main h1")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), hash).toBeLessThanOrEqual(0);
  }
  // Step 2 too, with its two ways and its guesses.
  await open(page, "#/decide", 375, "dark");
  await page.setViewportSize({ width: 375, height: 812 });
  await page.getByRole("button", { name: "Make your call" }).click();
  await expect(page.locator("main h1")).toHaveText("Make your call");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  await twoFrames(page);
});

test("the header switch marks Plan on Plan a shift, never in yellow, and stays centred on a phone", async ({ page }, info) => {
  await open(page, "#/decide", 1440, "dark");
  const nav = page.getByRole("navigation", { name: "Screens" });
  await expect(nav.getByRole("link", { name: "Plan" })).toHaveAttribute("aria-current", "page");
  await expect(page).toHaveTitle("Plan a shift | Hold the Line");
  await expect(nav.locator("[aria-current]")).toHaveCount(1);
  const background = await nav.getByRole("link", { name: "Plan" }).evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(background).not.toBe("rgb(255, 210, 63)");
  for (const width of [1440, 375]) {
    await page.setViewportSize({ width, height: 812 });
    const box = (await nav.boundingBox())!;
    expect(Math.abs(box.x + box.width / 2 - width / 2), `centred at ${width}`).toBeLessThanOrEqual(2);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  }
  // At 375 the brand is the mark alone, and the header stays one row.
  await expect(page.locator(".brand-name")).toBeHidden();
  expect((await page.locator(".app-header").boundingBox())!.height).toBeLessThanOrEqual(64);
  if (info.project.name === "chromium") await page.locator(".app-header").screenshot({ path: new URL("../../docs/design_screens/header-375-dark.png", import.meta.url).pathname });
  await twoFrames(page);
});
