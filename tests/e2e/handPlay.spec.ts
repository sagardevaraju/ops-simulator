/**
 * Hand play in the browser, on the 3D game screen. The independent check is the course table in
 * docs/module_contract.md: CONWIP at 7 cards, played literally from the slide start, ships 1, 2, 3,
 * 3, 4, 5, 6, 7 after rounds 1 to 8. Check round must find the contract's own example mistake.
 * Playwright drives the browser, so the board draws in its lite mode: no post processing.
 */
import { devices, expect, test, type Page } from "@playwright/test";
import { expectHouseWords, expectNoOverflow, open, pageErrors, shoot, THEMES, WIDTHS } from "./helpers";

const game = (page: Page) => page.locator("[data-game]");

async function start(page: Page): Promise<void> {
  await page.locator("[data-start]").click();
  await expect(page.locator('[data-overlay="intro"]')).toBeHidden();
}

/** The keyboard and screen reader action list mirrors every click on the line. */
async function act(page: Page, kind: string): Promise<void> {
  await page.locator(`[data-action="${kind}"]`).dispatchEvent("click");
}

/** End turn asks again when the rules still call for a step, so a skipped step is always a choice. */
async function endTurn(page: Page): Promise<void> {
  const before = await game(page).getAttribute("data-active");
  const round = await game(page).getAttribute("data-round");
  await act(page, "end");
  if ((await game(page).getAttribute("data-active")) === before && (await game(page).getAttribute("data-round")) === round) await act(page, "end");
}

async function playTurn(page: Page): Promise<void> {
  const station = Number(await game(page).getAttribute("data-active"));
  await act(page, "finish");
  await act(page, "start");
  if (station === 3) await act(page, "transfer");
  if (station === 1) {
    // One job for each free card, the rule Station 1 follows.
    let free = Number(await game(page).getAttribute("data-free"));
    while (free-- > 0) await act(page, "release");
  }
  await endTurn(page);
}

async function playRounds(page: Page, rounds: number): Promise<void> {
  for (let i = 0; i < rounds * 3; i++) await playTurn(page);
}

/** No HUD plate, coach or floor word may cover another, and none may run off the screen. */
async function expectCleanLayout(page: Page): Promise<void> {
  const problems = await page.evaluate(() => {
    const els = [...document.querySelectorAll<HTMLElement>(".hud-top .plate-hud, .dock, .coach, .floor-word, .floor-num, .toast.is-on, .game-copyright")].filter((e) => e.getClientRects().length > 0 && getComputedStyle(e).opacity !== "0");
    const found: string[] = [];
    const name = (e: Element) => `${e.className} "${(e.textContent ?? "").trim().slice(0, 24)}"`;
    for (const e of els) {
      const r = e.getBoundingClientRect();
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) found.push(`${name(e)} runs off the screen`);
      if (e.scrollWidth > e.clientWidth + 1) found.push(`${name(e)} cuts off its text`);
    }
    for (let i = 0; i < els.length; i++) {
      for (let j = i + 1; j < els.length; j++) {
        const a = els[i]!.getBoundingClientRect();
        const b = els[j]!.getBoundingClientRect();
        const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
        const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
        if (x > 1 && y > 1) found.push(`${name(els[i]!)} overlaps ${name(els[j]!)}`);
      }
    }
    return found;
  });
  expect(problems, "layout").toEqual([]);
}

test("the intro explains CONWIP in one sentence and starts the shift", async ({ page }) => {
  await open(page, "#/play", 1440, "dark");
  const intro = page.locator('[data-overlay="intro"]');
  await expect(intro).toBeVisible();
  await expect(intro).toContainText("every job on the floor carries one of 7 cards, so a new job comes in only when a job ships and frees up its card.");
  await start(page);
  await expect(page.locator("[data-coach]")).toContainText("Click the packer to finish its job.");
  expect(pageErrors(page)).toEqual([]);
});

test("eight rounds played by hand ship 1, 2, 3, 3, 4, 5, 6, 7, as the course table says", async ({ page }) => {
  await open(page, "#/play", 1440, "dark");
  await start(page);
  await playRounds(page, 8);
  const ending = page.locator('[data-overlay="end"]');
  await expect(ending).toBeVisible();
  await expect(ending.locator(".end-tally b")).toHaveText(["1", "2", "3", "3", "4", "5", "6", "7"]);
  await expect(ending).toContainText("Your line shipped 7 jobs in 8 rounds.");
  await expect(ending).toContainText("From round 5 on it shipped one job every round");
  await expect(ending).toContainText("The floor never held more than 7 jobs");
  expect(pageErrors(page)).toEqual([]);
});

test("Check round names the first mistake in plain words, and rewind clears it", async ({ page }, info) => {
  await open(page, "#/play", 1440, "dark");
  await start(page);
  // The contract's example: Station 3 finishes and ships, then ends its turn without starting the next job.
  await act(page, "finish");
  await act(page, "transfer");
  await act(page, "end");
  await expect(page.locator("[data-coach]")).toContainText("Press End turn again to skip it anyway.");
  await act(page, "end");
  await page.locator('[data-tool="check"]').click();
  const coach = page.locator("[data-coach]");
  await expect(coach).toContainText("Round 1, Station 3 went off track");
  await expect(coach).toContainText("Station 3's machine should hold 1 job, and it holds no jobs.");
  await expect(coach).toContainText("If the machine is empty and a job is waiting, start it.");
  await expectCleanLayout(page);
  await shoot(page, "play-check-1440-dark", info);

  await page.locator('[data-tool="rewind"]').click();
  await expect(game(page)).toHaveAttribute("data-round", "1");
  await expect(game(page)).toHaveAttribute("data-active", "3");
  await expect(page.locator(".toast")).toContainText("Back to the start of round 1.");
  await expect(page.locator('[data-tool="rewind"]')).toBeDisabled();
});

test("the empty card post refuses the first click, and a job pushed in without a card puts the floor over the cap", async ({ page }) => {
  await open(page, "#/play", 1440, "dark");
  await start(page);
  await playRounds(page, 3);
  // Round 4: Stations 3 and 2 by the rules, then Station 1 with every card on a job.
  await playTurn(page);
  await playTurn(page);
  await expect(game(page)).toHaveAttribute("data-free", "0");
  await act(page, "finish");
  await act(page, "start");
  await expect(page.locator("[data-coach]")).toContainText("No card is free: all 7 are on jobs and the floor is full");
  await expect(page.locator('[data-stat="floor"]')).toHaveClass(/is-full/);
  await act(page, "release");
  await expect(page.locator("[data-coach]")).toContainText("No free card: all 7 are on jobs");
  await expect(page.locator('[data-stat="floor"] .hud-num')).toContainText("7");
  await act(page, "release");
  await expect(page.locator('[data-stat="floor"]')).toHaveClass(/is-over/);
  await expect(page.locator('[data-stat="floor"] .hud-num')).toContainText("8");
  await expect(page.locator(".toast")).toContainText("That job came in with no card");
  await expect(page.locator("[data-coach] .coach-steps li.is-wrong")).toHaveText(/Over the cap/);
  await page.locator('[data-tool="check"]').click();
  await expect(page.locator("[data-coach]")).toContainText("Round 4, Station 1 went off track");
  await expect(page.locator("[data-coach]")).toContainText("Station 1 brings in one new job for each free card, and no more.");
  expect(pageErrors(page)).toEqual([]);
});

test("from round 4 the round can play itself, and the level end hands over to the results", async ({ page }) => {
  await open(page, "#/play", 1440, "dark");
  await start(page);
  await expect(page.locator('[data-tool="auto"]')).toBeHidden();
  await playRounds(page, 3);
  await expect(page.locator('[data-tool="auto"]')).toBeVisible();
  for (let r = 4; r <= 8; r++) {
    await page.locator('[data-tool="auto"]').click();
    await expect(game(page)).toHaveAttribute("data-round", String(r + 1), { timeout: 60_000 });
  }
  const ending = page.locator('[data-overlay="end"]');
  await expect(ending).toBeVisible();
  await expect(ending.locator(".end-tally b")).toHaveText(["1", "2", "3", "3", "4", "5", "6", "7"]);
  await expect(ending).toContainText("No job shipped in round 4");
  await expect(ending).toContainText("Clean run: every turn matched the rules, with 5 rounds played for you.");
  await page.getByRole("button", { name: "Look at the line" }).click();
  await expect(page.locator("[data-coach]")).toContainText("The shift is over.");
  await page.getByRole("button", { name: "See your results" }).click();
  await expect(ending).toBeVisible();
});

test("rewind goes back one round at a time", async ({ page }) => {
  await open(page, "#/play", 1440, "dark");
  await start(page);
  await playRounds(page, 2);
  await expect(game(page)).toHaveAttribute("data-shipped", "2");
  await page.locator('[data-tool="rewind"]').click();
  await expect(game(page)).toHaveAttribute("data-round", "2");
  await expect(game(page)).toHaveAttribute("data-shipped", "1");
  await page.locator('[data-tool="rewind"]').click();
  await expect(game(page)).toHaveAttribute("data-round", "1");
  await expect(game(page)).toHaveAttribute("data-shipped", "0");
});

test("Escape pauses the game, and Space ends a turn", async ({ page }) => {
  await open(page, "#/play", 1440, "dark");
  await start(page);
  await act(page, "finish");
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-overlay="pause"]')).toBeVisible();
  await page.getByRole("button", { name: "Back to the line" }).click();
  await page.locator("[data-game] h1").focus();
  // Start next is still to do, so the first Space only asks.
  await page.keyboard.press("Space");
  await expect(page.locator("[data-coach]")).toContainText("Press End turn again to skip it anyway.");
  await page.keyboard.press("Space");
  await expect(game(page)).toHaveAttribute("data-active", "2");
});

test("without WebGL the flat board takes over", async ({ page }) => {
  await page.addInitScript(() => {
    const real = HTMLCanvasElement.prototype.getContext;
    HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
      if (kind.startsWith("webgl")) return null;
      return (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
    } as typeof real;
  });
  await open(page, "#/play", 1440, "dark");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run the line by hand");
});

test("the home screen's start button opens hand play", async ({ page }) => {
  await open(page, "#/", 1440, "dark");
  // The page's own Play button, not the header switch's Play link.
  await page.locator("main [data-cta=play]").click();
  await expect(page).toHaveURL(/#\/play$/);
  await expect(page.locator('[data-overlay="intro"]')).toBeVisible();
});

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`hand play at ${width} ${theme}: clean layout, house words`, async ({ page }, info) => {
      await open(page, "#/play", width, theme);
      await expectCleanLayout(page);
      await start(page);
      await expectCleanLayout(page);
      await playRounds(page, 3);
      await act(page, "finish");
      await expectHouseWords(page);
      await expectNoOverflow(page);
      await expectCleanLayout(page);
      // Station 1's turn puts the coach at the far end of the line.
      await act(page, "start");
      await endTurn(page);
      await act(page, "finish");
      await endTurn(page);
      await expectCleanLayout(page);
      expect(pageErrors(page)).toEqual([]);
      await shoot(page, `play-${width}-${theme}`, info);
    });
  }
}

// ---------- Phones ----------

/** A phone's browser, without the device's own choice of browser, so each project keeps its own. */
function phone(name: "iPhone 13" | "iPhone 13 landscape", width: number, height: number) {
  const { defaultBrowserType, ...device } = devices[name];
  void defaultBrowserType;
  return { ...device, viewport: { width, height }, screen: { width, height } };
}

const PHONES = [
  { label: "iPhone SE upright", use: phone("iPhone 13", 375, 667) },
  { label: "iPhone 13 upright", use: phone("iPhone 13", 390, 664) },
  { label: "large phone upright", use: phone("iPhone 13", 430, 740) },
  { label: "iPhone SE sideways", use: phone("iPhone 13 landscape", 667, 375) },
  { label: "iPhone 13 sideways", use: phone("iPhone 13 landscape", 750, 342) },
  { label: "large phone sideways", use: phone("iPhone 13 landscape", 844, 390) },
];

async function openPhone(page: Page, query = ""): Promise<string[]> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.emulateMedia({ colorScheme: "dark" });
  await page.goto(`/${query}#/play`);
  await page.evaluate(() => document.fonts.ready);
  await expect(page.locator('[data-overlay="intro"]')).toBeVisible();
  return errors;
}

/**
 * On a phone: no page scroll either way, every plate, word and control inside the window with its
 * words whole, no plate covering another or a word on the floor, no two floor words on top of each
 * other, and every control at least 44 pixels square.
 */
async function expectPhoneLayout(page: Page): Promise<void> {
  const problems = await page.evaluate(() => {
    const shown = (e: Element) => {
      if (e.getClientRects().length === 0) return false;
      const style = getComputedStyle(e);
      return style.visibility !== "hidden" && style.opacity !== "0";
    };
    const name = (e: Element) => `${e.className.toString()} "${(e.textContent ?? "").trim().slice(0, 24)}"`;
    const found: string[] = [];
    const doc = document.documentElement;
    if (doc.scrollWidth > innerWidth + 1 || doc.scrollHeight > innerHeight + 1) found.push(`the page scrolls, ${doc.scrollWidth} by ${doc.scrollHeight}`);
    const game = document.querySelector<HTMLElement>("[data-game]")!;
    if (game.scrollLeft !== 0 || game.scrollTop !== 0) found.push("the game has scrolled inside itself");
    const overlay = [...document.querySelectorAll(".overlay")].find(shown);
    const plates = overlay ? [] : [...document.querySelectorAll(".hud-top .plate-hud, .dock, .coach, .machine-panel, .game-copyright")].filter(shown);
    const words = overlay ? [] : [...document.querySelectorAll(".floor-word, .floor-num, .down-flag, .station-row .floor-chip")].filter(shown);
    const controls = [...(overlay ?? game).querySelectorAll("button, a")].filter((e) => shown(e) && !e.closest(".action-list"));
    const coach = document.querySelector(".coach");
    if (coach && shown(coach) && coach.scrollHeight > coach.clientHeight + 1) found.push("the coach hides some of its words below its edge");
    for (const e of [...plates, ...words, ...controls]) {
      const r = e.getBoundingClientRect();
      if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) {
        // A control inside a card that scrolls is in reach once the card scrolls to it.
        const scroller = e.closest(".overlay-card");
        if (!scroller || scroller.scrollHeight <= scroller.clientHeight) found.push(`${name(e)} runs off the screen`);
      }
      if (e.scrollWidth > e.clientWidth + 1 && !e.matches(".coach")) found.push(`${name(e)} cuts off its words`);
    }
    for (const e of controls) {
      const r = e.getBoundingClientRect();
      if (r.width < 43.5 || r.height < 43.5) found.push(`${name(e)} is ${Math.round(r.width)} by ${Math.round(r.height)}, under 44`);
    }
    const hit = (a: Element, b: Element) => {
      const ra = a.getBoundingClientRect();
      const rb = b.getBoundingClientRect();
      return Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left) > 1 && Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top) > 1;
    };
    const all = [...plates, ...words];
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i]!;
        const b = all[j]!;
        if (a.contains(b) || b.contains(a)) continue;
        if (hit(a, b)) found.push(`${name(a)} overlaps ${name(b)}`);
      }
    }
    return found;
  });
  expect(problems, "phone layout").toEqual([]);
}

/** Taps the board just where a player would: the station's name for its machine, the count in front of a rack for the rack. */
async function tapOn(page: Page, selector: string, edge: "top" | "bottom"): Promise<void> {
  const box = await page.locator(selector).first().boundingBox();
  expect(box, selector).not.toBeNull();
  await page.touchscreen.tap(box!.x + box!.width / 2, edge === "top" ? box!.y + 1 : box!.y + box!.height - 1);
}

/** Plays every step the coach names by tapping the board, and ends each turn with the End turn button. */
async function tapThroughLevel(page: Page): Promise<void> {
  for (let guard = 0; guard < 300; guard++) {
    if (await page.locator('[data-overlay="end"]').isVisible()) return;
    const k = await game(page).getAttribute("data-active");
    const now = page.locator(".coach-steps li.is-now");
    const step = (await now.count()) > 0 ? await now.innerText() : "";
    const before = await page.evaluate(() => JSON.stringify((document.querySelector("[data-game]") as HTMLElement).dataset) + document.querySelector(".coach-steps")!.innerHTML);
    if (/Finish/.test(step)) await tapOn(page, `.floor-word[data-anchor="plate.${k}"]`, "top");
    else if (/Start/.test(step)) await tapOn(page, `.floor-num[data-anchor="badge.${k}"]`, "top");
    else if (/Ship/.test(step)) await tapOn(page, '.floor-num[data-count="shipped"]', "bottom");
    else if (/Bring/.test(step)) await tapOn(page, '.floor-num[data-count="free"]', "bottom");
    else await page.locator('[data-action="end"]').tap();
    // Every tap on the line moves the game on: a tap that lands on nothing is a miss.
    await expect.poll(() => page.evaluate(() => JSON.stringify((document.querySelector("[data-game]") as HTMLElement).dataset) + document.querySelector(".coach-steps")!.innerHTML), { message: `a tap for "${step}" at Station ${k} did nothing` }).not.toBe(before);
  }
  throw new Error("the level never ended");
}

for (const { label, use } of PHONES) {
  test.describe(`on a phone, ${label}`, () => {
    test.use(use);

    test("every screen fits, with nothing covered or out of reach", async ({ page }, info) => {
      const errors = await openPhone(page);
      await expectPhoneLayout(page);
      await page.locator("[data-start]").tap();
      await expect(page.locator('[data-overlay="intro"]')).toBeHidden();
      await expect(game(page)).toHaveClass(/is-phone/);
      await expectPhoneLayout(page);
      await playRounds(page, 3);
      await act(page, "finish");
      await expectPhoneLayout(page);
      // Station 1's turn, then Check round's longest finding.
      await act(page, "start");
      await endTurn(page);
      await act(page, "finish");
      await endTurn(page);
      await expectPhoneLayout(page);
      await shoot(page, `play-phone-${use.viewport.width}x${use.viewport.height}`, info);
      await page.locator('[data-tool="check"]').tap();
      await expect(page.locator("[data-coach]")).toContainText("Check round");
      await expectPhoneLayout(page);
      await shoot(page, `play-phone-check-${use.viewport.width}x${use.viewport.height}`, info);
      // The machine panel takes the coach's place.
      await tapOn(page, '.floor-word[data-anchor="plate.2"]', "top");
      await expect(page.locator("[data-machine-panel]")).toBeVisible();
      await expectPhoneLayout(page);
      await page.locator(".machine-panel-close").tap();
      await expect(page.locator("[data-machine-panel]")).toBeHidden();
      await page.locator('[data-tool="pause"]').tap();
      await expect(page.locator('[data-overlay="pause"]')).toBeVisible();
      await expectPhoneLayout(page);
      await page.getByRole("button", { name: "Back to the line" }).tap();
      await expectHouseWords(page);
      expect(errors).toEqual([]);
    });
  });
}

for (const { label, use } of [PHONES[1]!, PHONES[4]!]) {
  test.describe(`on a phone, ${label}`, () => {
    test.use(use);

    test("a whole level plays by tapping the line, through to the results", async ({ page }, info) => {
      test.setTimeout(300_000);
      const errors = await openPhone(page);
      await page.locator("[data-start]").tap();
      await tapThroughLevel(page);
      const ending = page.locator('[data-overlay="end"]');
      await expect(ending.locator(".end-tally b")).toHaveText(["1", "2", "3", "3", "4", "5", "6", "7"]);
      await expect(ending).toContainText("Your line shipped 7 jobs in 8 rounds.");
      await expectPhoneLayout(page);
      await shoot(page, `play-phone-end-${use.viewport.width}x${use.viewport.height}`, info);
      const next = page.getByRole("link", { name: "Next: plan a real shift" });
      await next.scrollIntoViewIfNeeded();
      await expect(next).toBeInViewport();
      await page.getByRole("button", { name: "Look at the line" }).tap();
      await expect(page.locator("[data-coach]")).toContainText("The shift is over.");
      await expectPhoneLayout(page);
      expect(errors).toEqual([]);
    });
  });
}

test.describe("on a phone, the words", () => {
  test.use(PHONES[1]!.use);

  test("say tap instead of click, and the key hints are gone", async ({ page }) => {
    await openPhone(page);
    await expect(page.locator('[data-overlay="intro"]')).toContainText("Tap a station's machine and piles to work its turn.");
    await page.locator("[data-start]").tap();
    await expect(page.locator("[data-coach]")).toContainText("Tap the packer to finish its job.");
    await expect(page.locator(".game kbd")).toBeHidden();
    expect(await game(page).innerText()).not.toMatch(/\bclick/i);
    // Picking the 2 card kanban shows each station's own cards on the floor without covering anything.
    await page.locator('[data-tool="pause"]').tap();
    await page.locator('[data-overlay="pause"] [data-switch]').tap();
    await page.locator('[data-pick="kanban2"]').tap();
    await page.locator("[data-start]").tap();
    await expect(game(page)).toHaveAttribute("data-mode", "kanban2");
    await expect(page.locator(".station-row .floor-chip").first()).toBeVisible();
    await expectPhoneLayout(page);
  });

  test("the flat board fits a phone too", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/?flat#/play");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run the line by hand");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    const small = await page.evaluate(() =>
      [...document.querySelectorAll(".hand-play button, .hand-play summary, .hand-play .seg label")]
        .filter((e) => e.getClientRects().length > 0)
        .map((e) => e.getBoundingClientRect().height)
        .filter((height) => height < 43.5),
    );
    expect(small, "controls under 44 pixels tall").toEqual([]);
    await expect(page.locator(".hand-play")).toContainText("Tap a machine on the floor to pick it.");
    await page.locator('[data-step="finish"]').tap();
    await expect(page.locator(".hp-step.is-pressed")).toHaveCount(1);
  });
});
