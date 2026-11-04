/**
 * The simulation mode at #/simulate, in the browser. The line runs itself through the engine, so
 * these tests check what the instructor sees: the setup comes from the method list, Play and Pause
 * and One round move the round counter, a machine taken down shows "Goes down next round", then
 * "Down", then "Back up next round", Compare runs two lines on the same luck, and the old
 * experiments screen still opens at its unlinked route. Playwright drives the browser, so the board
 * draws in its lite mode.
 */
import { expect, test, type Page } from "@playwright/test";
import { methodName, simMethods } from "../../src/ui/simModel";
import { twoFrames, expectHouseWords, expectNoOverflow, expectNoOverlap, open, pageErrors, shoot, THEMES, WIDTHS } from "./helpers";

/** The methods the setup offers, in METHODS order, so a method added later needs no change here. */
const METHOD_NAMES = simMethods().map((m) => methodName(m.id));

const sim = (page: Page) => page.locator("[data-sim]");
const round = async (page: Page) => Number(await sim(page).getAttribute("data-round"));

/** Runs at the fastest speed until the counter reaches at least the given round, then pauses. */
async function runTo(page: Page, target: number): Promise<void> {
  await page.getByRole("radio", { name: "Fastest" }).check({ force: true });
  await page.locator('[data-run="play"]').click();
  await expect.poll(() => round(page), { timeout: 150_000 }).toBeGreaterThanOrEqual(target);
  await page.locator('[data-run="play"]').click();
  await expect(sim(page)).toHaveAttribute("data-running", "false");
}

/** Words an instructor's screen never shows: the statistics terms the old page used. */
async function expectNoStatsWords(page: Page): Promise<void> {
  const text = (await page.locator("main").innerText()).toLowerCase();
  for (const word of ["replication", "interval", "settled", "named setting", "seed", "throughput", "utilization"]) {
    expect(text.includes(word), `the screen says "${word}"`).toBe(false);
  }
  expect(text, "a semicolon in the screen's words").not.toContain(";");
}

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`the setup comes from the method list at ${width} ${theme}`, async ({ page }, info) => {
      await open(page, "#/simulate", width, theme);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run a simulation");
      await expect(page.getByRole("link", { name: "Run a simulation" })).toHaveAttribute("aria-current", "page");
      const methods = page.getByRole("radiogroup", { name: "How the line runs" }).getByRole("radio");
      await expect(methods).toHaveCount(METHOD_NAMES.length);
      await expect(page.getByRole("radiogroup", { name: "How the line runs" }).locator("label")).toHaveText(METHOD_NAMES);
      // Push's own params: its pace, and the switch that lets every order straight in.
      await expect(page.getByRole("slider", { name: "Release pace" })).toBeVisible();
      const straightIn = page.getByRole("checkbox", { name: "Let every order straight onto the floor" });
      await expect(straightIn).toBeVisible();
      await straightIn.check();
      // Out of play, the pace collapses to one line, as the design system's lever does.
      await expect(page.locator("#p0-releaseRatePpm")).toBeDisabled();
      await expect(page.locator(".lever.is-off")).toContainText("Release pace");
      await expect(page.locator(".sim-board-head .chip")).toHaveText("Push, every order straight in");
      await straightIn.uncheck();
      // CONWIP's own param: its cards.
      await page.locator("label", { hasText: "CONWIP" }).first().click();
      await expect(page.getByRole("slider", { name: "Cards" })).toHaveValue("12");
      await expect(page.getByRole("slider", { name: "Release pace" })).toHaveCount(0);
      // The shared controls, with units in plain words.
      await expect(page.getByRole("slider", { name: "How fast orders come in" })).toBeVisible();
      await expect(page.getByRole("radiogroup", { name: "How often a machine breaks down" })).toBeVisible();
      await expect(page.getByRole("slider", { name: "How long a breakdown lasts" })).toHaveAttribute("aria-valuetext", "5 rounds");
      await expect(page.getByText("The line can finish about 0.73 jobs a round with these breakdowns.")).toBeVisible();
      await expect(page.locator(".sim-sentence")).toHaveText("Press Play and the line runs itself, one round at a time.");
      expect(await round(page)).toBe(0);
      await expectNoOverlap(page);
      await expectNoOverflow(page);
      await expectHouseWords(page);
      await expectNoStatsWords(page);
      expect(pageErrors(page)).toEqual([]);
      await shoot(page, `simulate-setup-${width}-${theme}`, info);
    });
  }
}

test("orders at or above what the line can finish are flagged", async ({ page }) => {
  await open(page, "#/simulate", 1440, "dark");
  const flag = page.getByText("Orders come in at least as fast as the line can finish them");
  await expect(flag).toBeHidden();
  await page.getByRole("slider", { name: "How fast orders come in" }).fill("0.95");
  await expect(flag).toBeVisible();
  await page.getByRole("radio", { name: /^Never/ }).check({ force: true });
  await expect(page.getByText("The line can finish about 0.80 jobs a round.")).toBeVisible();
  await expect(page.locator("#sim-length")).toBeDisabled();
});

test("Play runs the line by itself, Pause stops it, One round adds one, and Reset starts over", async ({ page }, info) => {
  await open(page, "#/simulate", 1440, "dark");
  await expect(page.locator('[data-run="play"]')).toContainText("Play");
  await runTo(page, 30);
  const paused = await round(page);
  await page.waitForTimeout(600);
  expect(await round(page), "the line stays paused").toBe(paused);
  await expect(page.locator('[data-run="play"]')).toContainText("Keep playing");
  await page.locator('[data-run="step"]').click();
  await expect.poll(() => round(page)).toBe(paused + 1);
  // The numbers come from the rounds played: something shipped, and the floor is never negative.
  const board = page.locator(".sim-board").first();
  expect(Number(await board.getAttribute("data-shipped"))).toBeGreaterThan(0);
  expect(Number(await board.getAttribute("data-floor"))).toBeGreaterThanOrEqual(0);
  await expect(page.locator('[data-figure="shipped.0"] .sim-big')).toHaveText(/^\d\.\d\d a round$/);
  await expect(page.locator('[data-figure="cycle.0"] .sim-big:not(.sim-big-order)')).toHaveText(/^\d+\.\d rounds$/);
  // Order to shipping sits beside it at the same size, and is never shorter than the time on the floor.
  const onFloor = parseFloat(await page.locator('[data-figure="cycle.0"] .sim-big:not(.sim-big-order)').innerText());
  const fromOrder = parseFloat(await page.locator('[data-figure="cycle.0"] .sim-big-order').innerText());
  expect(fromOrder).toBeGreaterThanOrEqual(onFloor);
  await expect(page.locator(".chart canvas")).toHaveCount(3);
  await expect(page.locator(".sim-sentence")).not.toHaveText("Press Play and the line runs itself, one round at a time.");
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await expectHouseWords(page);
  await expectNoStatsWords(page);
  await shoot(page, "simulate-running-1440-dark", info);
  // Space plays and pauses when no control has focus.
  await page.locator("h1").click();
  await page.keyboard.press("Space");
  await expect(sim(page)).toHaveAttribute("data-running", "true");
  await page.keyboard.press("Space");
  await expect(sim(page)).toHaveAttribute("data-running", "false");
  await page.locator('[data-run="reset"]').click();
  await expect.poll(() => round(page)).toBe(0);
  await expect(page.locator('[data-figure="cycle.0"] .sim-big')).toHaveText(["None yet", "None yet"]);
  expect(pageErrors(page)).toEqual([]);
});

test("a machine taken down goes down next round and stays down until it is brought up", async ({ page }, info) => {
  await open(page, "#/simulate", 1440, "dark");
  const board = page.locator(".sim-board").first();
  const button = board.locator('[data-hold="2"]');
  const tag = board.locator('[data-status="2"]');
  await page.locator('[data-run="step"]').click();
  await expect(button).toHaveText("Take down");
  await expect(tag).toBeHidden();
  await button.click();
  await expect(tag).toHaveText("Goes down next round");
  await expect(button).toHaveText("Bring up");
  await page.locator('[data-run="step"]').click();
  await expect(tag).toHaveText("Down");
  await expect(page.locator(".sim-sentence")).toContainText("Station 2 is down until you bring it back up.");
  await runTo(page, 25);
  await expect(tag).toHaveText("Down");
  await shoot(page, "simulate-held-1440-dark", info);
  await button.click();
  await expect(tag).toHaveText("Back up next round");
  // Disabled for the click, yet still focusable, so a keyboard user keeps their place.
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toBeFocused();
  await page.locator('[data-run="step"]').click();
  await expect(tag).toBeHidden();
  await expect(button).toHaveText("Take down");
  await expect(button).not.toHaveAttribute("aria-disabled");
  // Bringing up a machine before it goes down simply cancels it.
  await board.locator('[data-hold="1"]').click();
  await expect(board.locator('[data-status="1"]')).toHaveText("Goes down next round");
  await board.locator('[data-hold="1"]').click();
  await expect(board.locator('[data-status="1"]')).toBeHidden();
  await expectNoOverlap(page);
  expect(pageErrors(page)).toEqual([]);
});

test("a change to orders waits for the next round, and a change to the method offers a restart", async ({ page }) => {
  await open(page, "#/simulate", 1440, "dark");
  await page.locator("label", { hasText: "CONWIP" }).first().click();
  await runTo(page, 10);
  const at = await round(page);
  await page.getByRole("slider", { name: "How fast orders come in" }).fill("0.9");
  await expect(page.locator(".sim-shared-note")).toHaveText(`Orders and breakdowns change from round ${at + 1}.`);
  expect(await round(page), "the run goes on").toBe(at);
  await page.getByRole("slider", { name: "Cards" }).fill("15");
  const restart = page.getByRole("button", { name: "Restart with these settings" });
  await expect(restart).toBeVisible();
  await page.getByRole("button", { name: "Keep the current run" }).click();
  await expect(restart).toBeHidden();
  await expect(page.getByRole("slider", { name: "Cards" })).toHaveValue("12");
  await page.getByRole("slider", { name: "Cards" }).fill("15");
  await restart.click();
  await expect.poll(() => round(page)).toBe(0);
  await expect(page.locator(".sim-board-head .chip").first()).toHaveText("CONWIP, 15 cards");
  // Reset starts over with the settings on screen, so a change waiting for a restart is never lost.
  await runTo(page, 5);
  await page.getByRole("slider", { name: "Cards" }).fill("9");
  await expect(restart).toBeVisible();
  await page.locator('[data-run="reset"]').click();
  await expect(page.locator(".sim-board-head .chip").first()).toHaveText("CONWIP, 9 cards");
  await expect(restart).toBeHidden();
  await expect(page.getByRole("slider", { name: "How fast orders come in" })).toHaveValue("0.9");
  expect(pageErrors(page)).toEqual([]);
});

test("Compare runs two lines on the same luck with their numbers side by side", async ({ page }, info) => {
  await open(page, "#/simulate", 1440, "dark");
  await page.getByRole("radio", { name: "Compare two lines" }).check({ force: true });
  await expect(page.locator(".sim-board")).toHaveCount(2);
  await expect(page.locator(".sim-board-head .chip")).toHaveText(["Push, pace 1.00", "CONWIP, 12 cards"]);
  await page.getByRole("slider", { name: "How fast orders come in" }).fill("0.95");
  await runTo(page, 40);
  const boards = page.locator(".sim-board");
  // Same luck: the same orders reach both lines, round for round.
  const orders = await boards.evaluateAll((list) => list.map((b) => (b as HTMLElement).dataset.orders));
  expect(Number(orders[0])).toBeGreaterThan(20);
  expect(orders[1]).toBe(orders[0]);
  expect(Number(await boards.nth(1).getAttribute("data-floor"))).toBeLessThanOrEqual(12);
  for (const key of ["shipped", "floor", "cycle"]) await expect(page.locator(`[data-number="${key}"] .sim-figure`)).toHaveCount(2);
  await expect(page.locator(".sim-sentence")).toHaveCount(2);
  // A machine taken down goes down on both lines.
  await boards.nth(0).locator('[data-hold="2"]').click();
  await expect(boards.nth(0).locator('[data-status="2"]')).toHaveText("Goes down next round");
  await expect(boards.nth(1).locator('[data-status="2"]')).toHaveText("Goes down next round");
  await expect(boards.nth(1).locator('[data-hold="2"]')).toHaveAttribute("aria-label", "Bring up Station 2 on both lines");
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await expectHouseWords(page);
  await expectNoStatsWords(page);
  expect(pageErrors(page)).toEqual([]);
  await shoot(page, "simulate-compare-1440-dark", info);
  await page.setViewportSize({ width: 1280, height: 900 });
  await twoFrames(page);
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await shoot(page, "simulate-compare-1280-dark", info);
  // With the settings hidden, the two lines sit side by side and both sentences fit one screen.
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.getByRole("button", { name: "Hide settings" }).click();
  await twoFrames(page);
  const [a, b] = [await boards.nth(0).boundingBox(), await boards.nth(1).boundingBox()];
  expect(Math.abs(a!.y - b!.y)).toBeLessThan(2);
  const sentence = await page.locator(".sim-sentence").nth(1).boundingBox();
  expect(sentence!.y + sentence!.height).toBeLessThan(900);
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await shoot(page, "simulate-compare-wide-1440-dark", info);
});

test("Space opens a chart's table when the table has focus, rather than playing", async ({ page }) => {
  await open(page, "#/simulate", 1440, "dark");
  const summary = page.locator('[data-number="floor"] summary');
  await summary.focus();
  await page.keyboard.press("Space");
  await expect(sim(page)).toHaveAttribute("data-running", "false");
  await expect(page.locator('[data-number="floor"] details')).toHaveAttribute("open", "");
});

test("Hide settings gives the board the full width", async ({ page }) => {
  await open(page, "#/simulate", 1280, "dark");
  const before = await page.locator(".sim-board").first().boundingBox();
  await page.getByRole("button", { name: "Hide settings" }).click();
  await expect(page.locator(".sim-setup")).toBeHidden();
  const after = await page.locator(".sim-board").first().boundingBox();
  expect(after!.width).toBeGreaterThan(before!.width + 200);
  await page.getByRole("button", { name: "Show settings" }).click();
  await expect(page.locator(".sim-setup")).toBeVisible();
});

test("the flat board takes over without WebGL, with the same controls", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?flat#/simulate");
  await expect(sim(page)).toHaveAttribute("data-flat", "true");
  await expect(page.locator(".sim-board-flat svg.floor")).toBeVisible();
  const board = page.locator(".sim-board").first();
  await board.locator('[data-hold="1"]').click();
  await page.locator('[data-run="step"]').click();
  await expect(board.locator('[data-status="1"]')).toHaveText("Down");
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await shoot(page, "simulate-flat-1440-dark", info);
});

test("reduced motion still runs the line, with every move a jump", async ({ page }) => {
  await open(page, "#/simulate", 1280, "dark");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.reload();
  await page.locator('[data-run="step"]').click();
  await page.locator('[data-run="step"]').click();
  await expect.poll(() => round(page)).toBe(2);
  await expect(page.locator(".sim-stage")).toHaveAttribute("data-animating", "false");
  expect(pageErrors(page)).toEqual([]);
});

test("the old instructors' page opens at its unlinked route, and old links land on the simulation", async ({ page }) => {
  await open(page, "#/", 1440, "dark");
  await expect(page.getByRole("link", { name: "For instructors" })).toHaveAttribute("href", "#/simulate");
  await page.getByRole("link", { name: "For instructors" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run a simulation");
  await page.goto("/#/_experiments/E1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("When does push equal pull?");
  await expect(page.locator(".setting-list a").first()).toHaveAttribute("href", /^#\/_experiments\//);
  await expect(page.locator(`header a[href^="#/_experiments"], footer a[href^="#/_experiments"]`)).toHaveCount(0);
  await page.goto("/#/experiments/E1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run a simulation");
  expect(page.url()).toMatch(/#\/simulate$/);
  await twoFrames(page);
});

/** Picks a method for a line by its name in the setup list. */
async function pick(page: Page, name: string, line = 0): Promise<void> {
  await page.locator(`[data-line-setup="${line}"] label`, { hasText: name }).click();
}

for (const width of WIDTHS) {
  test(`kanban and MRP set up from their own params, with their own floor, at ${width}`, async ({ page }, info) => {
    await open(page, "#/simulate", width, "dark");
    const post = page.locator('.sim-stage [data-count="free"]');
    // 1 card: a box per loop, the raw loop first, and the post holds the raw cards.
    await pick(page, "1 card Kanban");
    const cards = page.locator('[data-count-param="cards"] input');
    await expect(cards).toHaveCount(4);
    expect(await cards.evaluateAll((list) => list.map((i) => (i as HTMLInputElement).value))).toEqual(["3", "5", "5", "5"]);
    await expect(page.getByRole("spinbutton", { name: "Cards in each loop, Raw" })).toBeVisible();
    await expect(page.locator(".sim-board-head .chip")).toHaveText("1 card Kanban, cards 3/5/5/5");
    await expect(post).toContainText("3 of 3");
    await expect(post).toContainText("Free raw cards");
    await expect(page.locator('.sim-stage [data-box="1"]')).toContainText("5 of 5");
    // A change before the first round starts the line over with it, and a value out of range snaps back.
    await page.getByRole("spinbutton", { name: "Cards in each loop, Station 2" }).fill("7");
    await expect(page.locator(".sim-board-head .chip")).toHaveText("1 card Kanban, cards 3/5/7/5");
    await page.getByRole("spinbutton", { name: "Cards in each loop, Station 2" }).fill("0");
    await page.getByRole("spinbutton", { name: "Cards in each loop, Station 2" }).blur();
    await expect(page.getByRole("spinbutton", { name: "Cards in each loop, Station 2" })).toHaveValue("1");
    await expect(page.locator(".sim-board-head .chip")).toHaveText("1 card Kanban, cards 3/5/1/5");
    await expectNoOverlap(page);
    await expectNoOverflow(page);
    await shoot(page, `simulate-kanban1-${width}-dark`, info);

    // 2 card: production and move cards at each station, pink P and blue M on the floor.
    await pick(page, "2 card Kanban");
    await expect(page.locator('[data-count-param="production"] input')).toHaveCount(3);
    await expect(page.locator('[data-count-param="move"] input')).toHaveCount(3);
    await expect(page.locator('[data-count-param="production"] .card-mark')).toHaveText("P");
    await expect(page.locator('[data-count-param="move"] .card-mark')).toHaveText("M");
    await expect(page.locator(".sim-board-head .chip")).toHaveText("2 card Kanban, production 2/3/3, move 2/3/3");
    await expect(post).toContainText("Free move cards");
    await runTo(page, 12);
    await expect(page.locator('.sim-stage [data-box="1"] .card-chip i')).toHaveText(["P"]);
    await expect(page.locator('.sim-stage [data-box="2"] .card-chip i')).toHaveText(["P", "M"]);
    await expect(page.locator('.sim-stage [data-count="out.1"]')).toBeVisible();
    await expectNoOverlap(page);
    await expectNoOverflow(page);
    await expectHouseWords(page);
    await expectNoStatsWords(page);
    await shoot(page, `simulate-kanban2-${width}-dark`, info);

    // MRP: the plan's 8 rounds, no card post, and the plan for the next round on the floor.
    await pick(page, "MRP");
    await page.getByRole("button", { name: "Restart with these settings" }).click();
    await expect(page.locator('[data-count-param="schedule"] input')).toHaveCount(8);
    await expect(page.getByRole("spinbutton", { name: "Jobs to let in, by round, Round 8" })).toHaveValue("4");
    await expect(page.locator(".sim-board-head .chip")).toHaveText("MRP, plan 4/2/2/1/4/4/4/4");
    await expect(post).toHaveText("4Planned next round");
    await expect(page.locator(".sim-stage [data-box]:not([hidden])")).toHaveCount(0);
    await expectNoOverlap(page);
    await expectNoOverflow(page);
    await shoot(page, `simulate-mrp-${width}-dark`, info);
    expect(pageErrors(page)).toEqual([]);
  });
}

test("Compare runs a kanban line against push on the same luck, and a machine goes down on both", async ({ page }, info) => {
  await open(page, "#/simulate", 1440, "dark");
  await page.getByRole("radio", { name: "Compare two lines" }).check({ force: true });
  await pick(page, "1 card Kanban", 1);
  await expect(page.locator(".sim-board-head .chip")).toHaveText(["Push, pace 1.00", "1 card Kanban, cards 3/5/5/5"]);
  await runTo(page, 30);
  const boards = page.locator(".sim-board");
  const orders = await boards.evaluateAll((list) => list.map((b) => (b as HTMLElement).dataset.orders));
  expect(orders[1]).toBe(orders[0]);
  expect(Number(await boards.nth(1).getAttribute("data-floor"))).toBeLessThanOrEqual(18);
  await boards.nth(1).locator('[data-hold="3"]').click();
  await page.locator('[data-run="step"]').click();
  await expect(boards.nth(0).locator('[data-status="3"]')).toHaveText("Down");
  await expect(boards.nth(1).locator('[data-status="3"]')).toHaveText("Down");
  await expect(page.locator(".sim-sentence").nth(1)).toContainText("Station 3 is down until you bring it back up.");
  await boards.nth(0).locator('[data-hold="3"]').click();
  await page.locator('[data-run="step"]').click();
  await expect(boards.nth(1).locator('[data-status="3"]')).toBeHidden();
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await page.getByRole("button", { name: "Hide settings" }).click();
  await twoFrames(page);
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await shoot(page, "simulate-compare-kanban-1440-dark", info);
  expect(pageErrors(page)).toEqual([]);
});

test("the flat board draws each method's own floor: cards where it has them, and no card tray for push or MRP", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?flat#/simulate");
  const tray = page.locator(".sim-board-flat .card-tray");
  const plan = page.locator(".sim-board-flat .hp-plan-text");
  await expect(tray).toHaveAttribute("display", "none");
  await expect(plan).toHaveText("New jobs come in at the set pace");
  await pick(page, "CONWIP");
  await expect(tray).toHaveAttribute("display", "inline");
  await pick(page, "2 card Kanban");
  await page.locator('[data-run="step"]').click();
  await page.locator('[data-run="step"]').click();
  await expect(page.locator(".sim-board-flat")).toContainText("Free cards:");
  await shoot(page, "simulate-flat-kanban2-1440-dark", info);
  await pick(page, "MRP");
  await page.getByRole("button", { name: "Restart with these settings" }).click();
  await expect(tray).toHaveAttribute("display", "none");
  await expect(plan).toHaveText("The plan brings in 4 next round");
  await page.locator('.sim-board [data-hold="2"]').click();
  await page.locator('[data-run="step"]').click();
  await expect(page.locator('.sim-board [data-status="2"]')).toHaveText("Down");
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await shoot(page, "simulate-flat-mrp-1440-dark", info);
});
