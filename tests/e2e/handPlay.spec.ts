/**
 * Hand play in the browser, on the 3D game screen. The independent check is the course table in
 * docs/module_contract.md: CONWIP at 7 cards, played literally from the slide start, ships 1, 2, 3,
 * 3, 4, 5, 6, 7 after rounds 1 to 8. Check round must find the contract's own example mistake.
 * Playwright drives the browser, so the board draws in its lite mode: no post processing.
 */
import { devices, expect, test, type Page } from "@playwright/test";
import { CARD_HOP_MS, cardFrames, cardStory, expectHouseWords, expectLaneRideHome, expectNoOverflow, expectTrip, open, pageErrors, shoot, THEMES, watchCards, WIDTHS } from "./helpers";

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
  // The coach slides to its place after each move, so the layout is read once it has stopped, as the player sees it.
  await expect
    .poll(() =>
      page.evaluate(
        () =>
          new Promise<boolean>((resolve) => {
            const coach = document.querySelector(".coach");
            if (!coach) return resolve(true);
            const a = coach.getBoundingClientRect();
            requestAnimationFrame(() => requestAnimationFrame(() => {
              const b = coach.getBoundingClientRect();
              resolve(Math.abs(a.left - b.left) + Math.abs(a.top - b.top) < 0.5);
            }));
          }),
      ),
    )
    .toBe(true);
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

test("a shipped job's card rides the return lane home over many frames, a click on the board does not cut it short, and the free count rises only as it lands", async ({ page }) => {
  await open(page, "#/play", 1440, "dark");
  await start(page);
  const stage = page.locator("[data-game] [data-cards-in-air]");
  // While the card is on its way, the player opens a machine's panel, which draws the board again. The
  // click is made in the page on the first frame the card is seen on the lane, so it is mid ride however
  // slow the machine.
  await watchCards(page, '[data-select="2"]');
  // Station 3 finishes, starts the next job and ships the finished one.
  await act(page, "finish");
  await act(page, "start");
  await act(page, "transfer");
  await expectLaneRideHome(page);
  // At Station 1 a new job takes its card from the post: the card hops across, drawn once all the way.
  await endTurn(page);
  await expect(game(page)).toHaveAttribute("data-active", "2");
  await act(page, "finish");
  await act(page, "start");
  await endTurn(page);
  await expect(game(page)).toHaveAttribute("data-active", "1");
  await watchCards(page);
  await act(page, "finish");
  await act(page, "start");
  await act(page, "release");
  await expect(stage).toHaveAttribute("data-animating", "false", { timeout: 10_000 });
  const hop = await cardFrames(page);
  // It was in the air on every frame until it landed on the job, and not there before its hop was due.
  expectTrip(hop, CARD_HOP_MS);
  expect(hop.filter((f) => f.inPost + f.onJobs + f.inAir !== 7), cardStory(hop)).toEqual([]);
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
  // The layout as it rests, once the shipped job's card is home, its count has popped and the coach has settled.
  await expect(page.locator("[data-game] [data-animating]")).toHaveAttribute("data-animating", "false", { timeout: 10_000 });
  await page.waitForTimeout(700);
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
  { label: "first iPhone SE upright", use: phone("iPhone 13", 320, 568) },
  { label: "iPhone SE upright", use: phone("iPhone 13", 375, 667) },
  { label: "iPhone 13 upright", use: phone("iPhone 13", 390, 664) },
  { label: "large phone upright", use: phone("iPhone 13", 430, 740) },
  { label: "first iPhone SE sideways", use: phone("iPhone 13 landscape", 568, 320) },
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
    if (coach && shown(coach) && coach.scrollHeight > coach.clientHeight + 1) {
      // Check round's finding may scroll, as long as its button stays pinned in view at its foot.
      const fix = coach.querySelector(".coach-action .game-btn");
      const pinned = coach.matches(".is-check") && fix && fix.getBoundingClientRect().bottom <= coach.getBoundingClientRect().bottom + 1;
      if (!pinned) found.push("the coach hides some of its words below its edge");
    }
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
    // The machine panel is a sheet over the dock and the foot of the coach, on purpose.
    const sheet = (a: Element, b: Element) => a.matches(".machine-panel") && b.matches(".coach, .dock, .game-copyright");
    for (let i = 0; i < all.length; i++) {
      for (let j = i + 1; j < all.length; j++) {
        const a = all[i]!;
        const b = all[j]!;
        if (a.contains(b) || b.contains(a) || sheet(a, b) || sheet(b, a)) continue;
        if (hit(a, b)) found.push(`${name(a)} overlaps ${name(b)}`);
      }
    }
    return found;
  });
  expect(problems, "phone layout").toEqual([]);
}

/** Taps a word on the floor, just where a player would: the lit station's name, or a count, which stand for what they name. */
async function tapOn(page: Page, selector: string): Promise<void> {
  const box = await page.locator(selector).first().boundingBox();
  expect(box, selector).not.toBeNull();
  await page.touchscreen.tap(box!.x + box!.width / 2, box!.y + box!.height / 2);
}

/** Plays every step the coach names by tapping the board, and ends each turn with the End turn button. */
async function tapThroughLevel(page: Page): Promise<void> {
  for (let guard = 0; guard < 300; guard++) {
    if (await page.locator('[data-overlay="end"]').isVisible()) return;
    const k = await game(page).getAttribute("data-active");
    const now = page.locator(".coach-steps li.is-now");
    const step = (await now.count()) > 0 ? await now.innerText() : "";
    const before = await page.evaluate(() => JSON.stringify((document.querySelector("[data-game]") as HTMLElement).dataset) + document.querySelector(".coach-steps")!.innerHTML);
    // Every other step goes through the lit station's name, which always does the step in hand.
    const viaName = guard % 2 === 1;
    if (step && viaName) await tapOn(page, `.floor-word[data-anchor="plate.${k}"]`);
    else if (/Finish/.test(step)) await tapOn(page, `.floor-word[data-anchor="plate.${k}"]`);
    else if (/Start/.test(step)) await tapOn(page, `.floor-num[data-anchor="badge.${k}"]`);
    else if (/Ship/.test(step)) await tapOn(page, '.floor-num[data-count="shipped"]');
    else if (/Bring/.test(step)) await tapOn(page, '.floor-num[data-count="free"]');
    else await page.locator('[data-action="end"]').tap();
    await expect(page.locator("[data-machine-panel]"), `a tap for "${step}" opened a machine panel`).toBeHidden();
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
      await page.locator('[data-select="2"]').dispatchEvent("click");
      await expect(page.locator("[data-machine-panel]")).toBeVisible();
      await expect(page.locator("[data-coach]")).toBeVisible();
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

const phoneNamed = (label: string) => PHONES.find((p) => p.label === label)!;

for (const { label, use } of [phoneNamed("iPhone 13 upright"), phoneNamed("iPhone 13 sideways"), phoneNamed("first iPhone SE upright")]) {
  test.describe(`on a phone, ${label}`, () => {
    test.use(use);

    test("a whole level plays by tapping the line, through to the results", async ({ page }, info) => {
      test.setTimeout(300_000);
      const errors = await openPhone(page);
      await page.locator("[data-start]").tap();
      await tapThroughLevel(page);
      const ending = page.locator('[data-overlay="end"]');
      // The results open at their top, not scrolled down to the focused button.
      expect(await ending.locator(".overlay-card").evaluate((card) => card.scrollTop)).toBe(0);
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
  test.use(phoneNamed("iPhone 13 upright").use);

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

// ---------- What the phone review found ----------

/** The board's size on screen, as the floor words read it: CSS pixels per world unit. */
const boardUnit = (page: Page) => page.evaluate(() => getComputedStyle(document.querySelector("[data-game]")!).getPropertyValue("--u"));

for (const label of ["first iPhone SE upright", "iPhone SE upright", "first iPhone SE sideways", "iPhone SE sideways"]) {
  test.describe(`on a phone, ${label}`, () => {
    const { use } = phoneNamed(label);
    test.use(use);

    test("the board keeps its size from step to step and comes back to it after Check round, and what a move did is said in the coach", async ({ page }) => {
      const errors = await openPhone(page);
      await page.locator("[data-start]").tap();
      const size = await boardUnit(page);
      await act(page, "finish");
      // No toast over the board: the news is a line in the coach.
      await expect(page.locator(".coach-news")).toContainText("finished");
      await expect(page.locator(".toast")).not.toHaveClass(/is-on/);
      expect(await boardUnit(page)).toBe(size);
      await act(page, "start");
      await act(page, "transfer");
      await endTurn(page);
      expect(await boardUnit(page)).toBe(size);
      // Station 2 skips its steps, and Check round says so. Upright the board moves in on Station 2
      // for as long as the finding is up. Sideways it has the room already, so it keeps its size.
      await act(page, "end");
      await act(page, "end");
      await page.locator('[data-tool="check"]').tap();
      await expect(page.locator("[data-coach]")).toContainText("went off track");
      if (label.includes("sideways")) expect(await boardUnit(page)).toBe(size);
      await expect(page.locator("[data-fix]")).toBeInViewport({ ratio: 1 });
      await expectPhoneLayout(page);
      await page.locator("[data-fix]").tap();
      expect(await boardUnit(page)).toBe(size);
      expect(errors).toEqual([]);
    });

    test("a tap on the lit station's name does the step in hand, and the coach stays up beside the machine panel", async ({ page }) => {
      await openPhone(page);
      await page.locator("[data-start]").tap();
      await tapOn(page, '.floor-word[data-anchor="plate.3"]');
      await expect(page.locator("[data-machine-panel]")).toBeHidden();
      await expect(page.locator(".coach-steps li.is-now")).toContainText("Start next");
      await tapOn(page, '.floor-word[data-anchor="plate.3"]');
      await expect(page.locator(".coach-steps li.is-now")).toContainText("Ship");
      await page.locator('[data-select="1"]').dispatchEvent("click");
      await expect(page.locator("[data-machine-panel]")).toBeVisible();
      await expect(page.locator("[data-coach]")).toBeVisible();
      await expect(page.locator("[data-coach] .coach-line")).toBeInViewport({ ratio: 1 });
      await expectPhoneLayout(page);
    });

    test("a machine taken down and brought back before it went down is not reported as down", async ({ page }) => {
      test.setTimeout(120_000);
      await openPhone(page);
      await page.locator("[data-start]").tap();
      await page.locator('[data-select="2"]').dispatchEvent("click");
      await page.locator("[data-hold-toggle]").tap();
      await expect(page.locator("[data-hold-toggle]")).toHaveText(/Cancel/);
      await page.locator("[data-hold-toggle]").tap();
      await page.locator(".machine-panel-close").tap();
      await playRounds(page, 8);
      const ending = page.locator('[data-overlay="end"]');
      await expect(ending).toBeVisible();
      await expect(ending.locator("h2")).toHaveText("The line is flowing");
      await expect(ending).not.toContainText("was down");
    });
  });
}

test.describe("on a short phone held sideways", () => {
  test.use(phoneNamed("first iPhone SE sideways").use);

  test("the HUD keeps to one slim row: the title whole in at most two lines, square tools, no goal line", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    // Push has the longest title.
    await page.goto("/?mode=push#/play");
    await page.locator("[data-start]").tap();
    const hud = await page.evaluate(() => {
      const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
      const title = document.querySelector<HTMLElement>(".hud-title")!;
      return {
        bottom: r(".hud-top").bottom,
        titleLines: Math.round(title.getBoundingClientRect().height / parseFloat(getComputedStyle(title).lineHeight || "20")),
        tools: [...document.querySelectorAll<HTMLElement>(".hud-tools .tool")].filter((t) => t.getClientRects().length > 0).map((t) => [Math.round(t.getBoundingClientRect().width), Math.round(t.getBoundingClientRect().height)]),
        goal: getComputedStyle(document.querySelector(".hud-goal")!).display,
      };
    });
    expect(hud.bottom).toBeLessThan(64);
    expect(hud.titleLines).toBeLessThanOrEqual(2);
    // The title is whole, not cut off with an ellipsis.
    expect(await page.locator(".hud-title").evaluate((t) => t.scrollHeight <= t.clientHeight + 1 && t.scrollWidth <= t.clientWidth + 1)).toBe(true);
    // Push's count over the raw stock keeps to its number, so its small print can't run into Station 1.
    await expect(page.locator('.floor-num[data-count="free"] small')).toBeHidden();
    for (const tool of hud.tools) expect(tool).toEqual([44, 44]);
    expect(hud.goal).toBe("none");
    await expectPhoneLayout(page);
  });
});

test.describe("on the first iPhone SE upright", () => {
  test.use(phoneNamed("first iPhone SE upright").use);

  test("MRP's plan fits its round plate, one number under each round", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/?mode=mrp#/play");
    await page.locator("[data-start]").tap();
    const fits = await page.evaluate(() => {
      const box = document.querySelector(".hud-round")!.getBoundingClientRect();
      return [...document.querySelectorAll(".plan-row i")].every((i) => {
        const r = i.getBoundingClientRect();
        return r.left >= box.left && r.right <= box.right;
      });
    });
    expect(fits).toBe(true);
    await expectPhoneLayout(page);
  });

  test("the intro shows a cue while it has more to read, and the floor's words stay behind it", async ({ page }) => {
    await openPhone(page);
    const cue = page.locator('[data-overlay="intro"] .more-cue');
    await expect(cue).toBeVisible();
    await expect(page.locator(".world-labels")).toBeHidden();
    await page.locator('[data-overlay="intro"] .overlay-card').evaluate((card) => card.scrollTo(0, card.scrollHeight));
    await expect(cue).toBeHidden();
  });

  test("the flat board's way picker wraps instead of pushing the page sideways", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/?flat#/play");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run the line by hand");
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });

  test("the 2 card kanban's floor words neither cover each other nor leave the screen", async ({ page }) => {
    await page.emulateMedia({ colorScheme: "dark" });
    await page.goto("/?mode=kanban2#/play");
    await page.locator("[data-start]").tap();
    await expectPhoneLayout(page);
    for (let i = 0; i < 6; i++) await playTurn(page);
    await expectPhoneLayout(page);
    // A finished pile is labelled only once it holds a job.
    const labelled = await page.evaluate(() => [...document.querySelectorAll<HTMLElement>('.floor-num[data-count^="out."]')].filter((e) => !e.hidden).every((e) => e.querySelector("b")!.textContent !== "0"));
    expect(labelled).toBe(true);
  });
});

// ---------- What the second phone review found ----------

/** Plays the turn in hand by the rules, through the keyboard actions, quickly. */
async function playTurnQuick(page: Page): Promise<void> {
  const now = page.locator(".coach-steps li.is-now");
  for (let guard = 0; guard < 12 && (await now.count()) > 0; guard++) {
    const step = await now.innerText();
    await act(page, /Finish/.test(step) ? "finish" : /Start/.test(step) ? "start" : /Bring/.test(step) ? "release" : "transfer");
  }
  await endTurn(page);
}

/** The board's size and the camera it uses. */
const boardLook = (page: Page) => page.evaluate(() => {
  const g = document.querySelector<HTMLElement>("[data-game]")!;
  return `${getComputedStyle(g).getPropertyValue("--u")} ${g.dataset.view ?? ""}`;
});

for (const { label, use } of PHONES) {
  test.describe(`on a phone, ${label}`, () => {
    test.use(use);

    test("the board keeps its size and its camera from round 1 to the end of the level", async ({ page }) => {
      test.setTimeout(240_000);
      for (const mode of ["conwip", "mrp"]) {
        await page.emulateMedia({ colorScheme: "dark" });
        await page.goto(`/?mode=${mode}#/play`);
        await page.locator("[data-start]").tap();
        // Play the round waits in the dock from round 1, so the dock is one height all level.
        await expect(page.locator('[data-tool="auto"]')).toBeVisible();
        await expect(page.locator('[data-tool="auto"]')).toBeDisabled();
        await expect(page.locator('[data-tool="auto"]')).toContainText("Opens in round 4");
        const look = await boardLook(page);
        expect(look, "the camera is chosen").toMatch(/px (portrait|standard)$/);
        const seen = new Set<string>();
        for (let turn = 0; turn < 40 && !(await page.locator('[data-overlay="end"]').isVisible()); turn++) {
          await playTurnQuick(page);
          seen.add(`${await game(page).getAttribute("data-round")}: ${await boardLook(page)}`.replace(/^\d+: /, ""));
          if ((await game(page).getAttribute("data-round")) === "4") await expect(page.locator('[data-tool="auto"]')).toBeEnabled();
        }
        await expect(page.locator('[data-overlay="end"]')).toBeVisible();
        expect([...seen], `${mode}: the board's size and camera through the level`).toEqual([look]);
      }
    });

    test("Check round keeps the station that went wrong in view, with its button in reach", async ({ page }) => {
      await openPhone(page, "?mode=kanban2");
      await page.locator("[data-start]").tap();
      const size = await boardLook(page);
      for (let i = 0; i < 4; i++) await playTurnQuick(page);
      // Round 2, Station 2 ends its turn with its steps undone.
      await expect(game(page)).toHaveAttribute("data-active", "2");
      await act(page, "end");
      await act(page, "end");
      await page.locator('[data-tool="check"]').tap();
      await expect(page.locator("[data-coach]")).toContainText("Station 2 went off track");
      // While the coach asks for a rewind, End turn is a plain button, not the lit one.
      const endLit = () =>
        page.locator('[data-action="end"]').evaluate((b) => {
          const probe = document.createElement("span");
          probe.style.background = "var(--signal)";
          b.parentElement!.append(probe);
          const signal = getComputedStyle(probe).backgroundColor;
          probe.remove();
          return getComputedStyle(b).backgroundColor === signal;
        });
      // Its colour eases over, so this waits for it to settle.
      await expect.poll(endLit, { message: "End turn lit while Check round is up" }).toBe(false);
      const inView = async () =>
        page.evaluate(() => {
          const r = (s: string) => document.querySelector(s)!.getBoundingClientRect();
          const name = document.querySelector<HTMLElement>('.floor-word[data-anchor="plate.2"]')!;
          const n = name.getBoundingClientRect();
          const coach = r(".coach");
          const portrait = document.querySelector("[data-game]")!.classList.contains("is-portrait");
          const shown = getComputedStyle(name).visibility !== "hidden" && n.width > 0;
          // Upright the room is between the HUD and the coach. Sideways it is left of the coach's rail.
          const inRoom = n.top >= r(".hud-top").bottom - 1 && n.left >= -1 && (portrait ? n.bottom <= coach.top + 1 : n.right <= coach.left + 1 && n.bottom <= innerHeight + 1);
          return { shown, inRoom, name: [n.left, n.top, n.right, n.bottom].map(Math.round), coach: [coach.left, coach.top].map(Math.round) };
        });
      expect(await inView(), "Station 2's name, beside the machine that went wrong").toMatchObject({ shown: true, inRoom: true });
      await expect(page.locator("[data-fix]")).toBeInViewport({ ratio: 1 });
      await expectPhoneLayout(page);
      // Upright the rule opens behind a tap. It scrolls under a cue, and the button stays in reach.
      const fold = page.locator(".coach-rule-fold summary");
      if (await fold.isVisible()) {
        await fold.tap();
        await expect(page.locator(".coach-rule-fold")).toHaveAttribute("open", "");
        // The board moves up again for the taller coach once the rule has opened.
        await expect.poll(inView, { message: "Station 2 with the rule open" }).toMatchObject({ shown: true, inRoom: true });
        await expect(page.locator("[data-fix]")).toBeInViewport({ ratio: 1 });
        const body = page.locator(".coach-body");
        if (await body.evaluate((b) => b.scrollHeight > b.clientHeight + 2)) {
          await expect(page.locator(".coach-more")).toBeVisible();
          await body.evaluate((b) => b.scrollTo(0, b.scrollHeight));
          await expect(page.locator(".coach-more")).toBeHidden();
        }
      }
      await page.locator("[data-fix]").tap();
      expect(await boardLook(page), "the board's size and camera after the rewind").toBe(size);
    });

    test("the level end's buttons are in reach, with a cue while there is more to read", async ({ page }) => {
      test.setTimeout(120_000);
      await openPhone(page);
      await page.locator("[data-start]").tap();
      await playRounds(page, 8);
      const ending = page.locator('[data-overlay="end"]');
      await expect(ending).toBeVisible();
      for (const name of ["Next: plan a real shift", "Try another way", "Play it again", "Look at the line"]) {
        const button = ending.getByRole(name.startsWith("Next") ? "link" : "button", { name });
        await expect(button, name).toBeInViewport({ ratio: 1 });
        // Nothing stands over it, so a tap lands on it.
        expect(await button.evaluate((b) => { const r = b.getBoundingClientRect(); const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2); return at === b || b.contains(at); }), name).toBe(true);
      }
      const card = ending.locator(".overlay-card");
      if (await card.evaluate((c) => c.scrollHeight > c.clientHeight + 8)) {
        await expect(ending.locator(".more-cue")).toBeVisible();
        await card.evaluate((c) => c.scrollTo(0, c.scrollHeight));
        await expect(ending.locator(".more-cue")).toBeHidden();
      }
    });
  });
}

test.describe("on the first iPhone SE upright, a tap", () => {
  test.use(phoneNamed("first iPhone SE upright").use);

  test("goes through a count that does nothing this turn, and a step the turn doesn't need is dimmed", async ({ page }) => {
    await openPhone(page);
    await page.locator("[data-start]").tap();
    await playTurnQuick(page);
    await expect(game(page)).toHaveAttribute("data-active", "2");
    const counts = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".floor-num")].filter((e) => e.getClientRects().length > 0).map((e) => {
        const r = e.getBoundingClientRect();
        const at = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return { count: e.dataset.count, live: e.classList.contains("is-live"), takesTap: at === e || e.contains(at) };
      }),
    );
    // Station 2's own rack is the one count a tap works, and every other lets the tap through to the board.
    for (const c of counts) expect(c, `count ${c.count}`).toEqual({ ...c, takesTap: c.live });
    expect(counts.filter((c) => c.live).map((c) => c.count)).toEqual(["2"]);
    // A turn that is done before all its steps, such as Station 3's with nothing to ship, dims the rest.
    const skipped = page.locator(".coach-steps li.is-skip i");
    for (let guard = 0; guard < 60 && (await skipped.count()) === 0; guard++) {
      const now = page.locator(".coach-steps li.is-now");
      if ((await now.count()) === 0) await endTurn(page);
      else {
        const step = await now.innerText();
        await act(page, /Finish/.test(step) ? "finish" : /Start/.test(step) ? "start" : /Bring/.test(step) ? "release" : "transfer");
      }
    }
    await expect(skipped.first()).toBeAttached();
    expect(Number(await skipped.first().evaluate((i) => getComputedStyle(i).opacity))).toBeLessThan(0.5);
  });
});
