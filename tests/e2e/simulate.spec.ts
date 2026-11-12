/**
 * The simulation mode at #/simulate, in the browser. The line runs itself through the engine, so
 * these tests check what the instructor sees: the screen wears hand play's full window frame and
 * never scrolls, the settings drawer comes from the method list and opens on first load, Play and
 * Pause and One round move the round counter, a machine clicked on the floor opens its panel and,
 * taken down, shows "Goes down next round", then "Down", then "Back up next round", Compare runs
 * two lines on the same luck, and the old experiments screen still opens at its unlinked route.
 * Playwright drives the browser, so the board draws in its lite mode.
 */
import { devices, expect, test, type Page } from "@playwright/test";
import { methodName, simMethods } from "../../src/ui/simModel";
import { twoFrames, expectHouseWords, expectNoOverflow, expectNoOverlap, open, pageErrors, shoot, THEMES, WIDTHS } from "./helpers";

/** The methods the setup offers, in METHODS order, so a method added later needs no change here. */
const METHOD_NAMES = simMethods().map((m) => methodName(m.id));

const sim = (page: Page) => page.locator("[data-sim]");
const round = async (page: Page) => Number(await sim(page).getAttribute("data-round"));
const drawer = (page: Page) => page.locator("[data-settings-drawer]");
const panel = (page: Page) => page.locator("[data-machine-panel]");
const holdButton = (page: Page) => page.locator("[data-machine-panel] [data-hold-toggle]");
const settingsButton = (page: Page) => page.getByRole("button", { name: "Settings", exact: true });
const summary = (page: Page) => page.locator(".sim-rail");
const summaryHandle = (page: Page) => page.locator("[data-summary-toggle]");

/** The middle of an element's box, across. */
async function centreX(page: Page, selector: string): Promise<number> {
  const box = (await page.locator(selector).first().boundingBox())!;
  return box.x + box.width / 2;
}

/** Runs at the fastest speed until the counter reaches at least the given round, then pauses. */
/** The copyright line shows, inside the window, and clear of the dock, the boards and both side panels. */
async function expectCopyrightClear(page: Page): Promise<void> {
  const problems = await page.evaluate(() => {
    const line = document.querySelector<HTMLElement>(".sim .game-copyright");
    if (!line || line.getClientRects().length === 0) return ["no copyright line"];
    const r = line.getBoundingClientRect();
    const found: string[] = [];
    if (r.left < 0 || r.top < 0 || r.right > innerWidth || r.bottom > innerHeight) found.push("copyright runs off the screen");
    for (const e of document.querySelectorAll<HTMLElement>(".sim-dock, .sim-board, .sim-rail, .sim-drawer, .sim-say")) {
      const b = e.getBoundingClientRect();
      // One line's board is the whole window's backdrop, as on Play. Compare's two boards are panels.
      if (b.width === 0 || b.right <= 0 || b.left >= innerWidth || (b.width >= innerWidth - 2 && b.height >= innerHeight - 2)) continue;
      const x = Math.min(r.right, b.right) - Math.max(r.left, b.left);
      const y = Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top);
      if (x > 1 && y > 1) found.push(`copyright overlaps ${e.className}`);
    }
    return found;
  });
  expect(problems, "copyright").toEqual([]);
}

async function runTo(page: Page, target: number): Promise<void> {
  await page.getByRole("radio", { name: "Fastest" }).check({ force: true });
  await page.locator('[data-run="play"]').click();
  await expect.poll(() => round(page), { timeout: 150_000 }).toBeGreaterThanOrEqual(target);
  await page.locator('[data-run="play"]').click();
  await expect(sim(page)).toHaveAttribute("data-running", "false");
}

/** Opens the settings drawer, which Play closes. */
async function openSettings(page: Page): Promise<void> {
  if (await drawer(page).isVisible()) return;
  await settingsButton(page).click();
  await expect(drawer(page)).toBeVisible();
}

/** Clicks a station's machine on a 3D board, just above its name on the floor, as a player would. */
async function clickMachine(page: Page, station: number, board = 0): Promise<void> {
  const name = page.locator(".sim-stage").nth(board).locator(`.floor-word[data-anchor="plate.${station}"]`);
  const box = (await name.boundingBox())!;
  await page.mouse.click(box.x + box.width / 2, box.y - box.height * 1.2);
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toHaveAttribute("data-station", String(station));
}

/** Opens the machine panel from the keyboard list, as a screen reader user would. */
async function selectMachine(page: Page, station: number): Promise<void> {
  await page.locator(`[data-select="${station}"]`).dispatchEvent("click");
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toHaveAttribute("data-station", String(station));
}

/** The whole screen fits the window: no page scroll either way, and the rail and dock sit inside it uncut. */
async function expectOneScreen(page: Page): Promise<void> {
  const fit = await page.evaluate(() => {
    const doc = document.documentElement;
    const rail = document.querySelector<HTMLElement>(".sim-rail-body")!;
    const dock = document.querySelector<HTMLElement>(".sim-dock")!.getBoundingClientRect();
    return {
      page: doc.scrollHeight <= innerHeight && doc.scrollWidth <= innerWidth,
      rail: rail.scrollHeight <= rail.clientHeight + 1,
      dock: dock.bottom <= innerHeight && dock.right <= innerWidth,
    };
  });
  expect(fit, "the screen fits one window").toEqual({ page: true, rail: true, dock: true });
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
    test(`the settings drawer comes from the method list and is open on first load at ${width} ${theme}`, async ({ page }, info) => {
      await open(page, "#/simulate", width, theme);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run a simulation");
      await expect(page.getByRole("navigation", { name: "Screens" }).getByRole("link", { name: "Watch" })).toHaveAttribute("aria-current", "page");
      // The game frame covers the site header, as hand play does, and the settings are open for a first look.
      await expect(sim(page)).toHaveCSS("position", "fixed");
      await expect(drawer(page)).toBeVisible();
      await expect(settingsButton(page)).toHaveAttribute("aria-expanded", "true");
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
      // The title plate names the method and its setting.
      await expect(page.locator("[data-chip]")).toHaveText("Push, every order straight in");
      await straightIn.uncheck();
      // CONWIP's own param: its cards.
      await page.locator("label", { hasText: "CONWIP" }).first().click();
      await expect(page.getByRole("slider", { name: "Cards" })).toHaveValue("12");
      await expect(page.getByRole("slider", { name: "Release pace" })).toHaveCount(0);
      await expect(page.locator("[data-chip]")).toHaveText("CONWIP, 12 cards");
      await page.locator("label", { hasText: "Push" }).first().click();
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

test("the settings close on Play, on their close button and on Escape, and the Settings button opens them again", async ({ page }) => {
  await open(page, "#/simulate", 1280, "dark");
  await page.setViewportSize({ width: 1280, height: 800 });
  const rail = page.locator(".sim-rail");
  await expect(drawer(page)).toBeVisible();
  await expect(rail).toBeHidden();
  await page.getByRole("button", { name: "Close settings" }).click();
  await expect(drawer(page)).toBeHidden();
  await expect(rail).toBeVisible();
  await expect(settingsButton(page)).toHaveAttribute("aria-expanded", "false");
  await expect(settingsButton(page)).toBeFocused();
  await settingsButton(page).click();
  await expect(drawer(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toBeHidden();
  await settingsButton(page).click();
  await page.locator('[data-run="play"]').click();
  await expect(sim(page)).toHaveAttribute("data-running", "true");
  await expect(drawer(page)).toBeHidden();
  await page.locator('[data-run="play"]').click();
  // A setting changed with the drawer open again behaves as before: before the first round it starts the line over.
  await page.locator('[data-run="reset"]').click();
  await openSettings(page);
  await page.locator("label", { hasText: "CONWIP" }).first().click();
  await expect(page.locator("[data-chip]")).toHaveText("CONWIP, 12 cards");
  expect(pageErrors(page)).toEqual([]);
});

test("Summary collapses to its handle and reopens, never sits open with Settings, and stays collapsed on a reload", async ({ page }) => {
  await open(page, "#/simulate", 1440, "dark");
  // Settings open on first load, so Summary waits behind them, then shows when they close.
  await expect(summary(page)).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(summary(page)).toBeVisible();
  await expect(summaryHandle(page)).toHaveAttribute("aria-expanded", "true");
  await expect(summaryHandle(page)).toContainText("Summary");
  // Collapsed, the line, the round and the dock take the full width.
  const truckOpen = (await page.locator('.sim-stage [data-count="shipped"]').boundingBox())!;
  await summaryHandle(page).click();
  await expect(summary(page)).toBeHidden();
  await expect(summaryHandle(page)).toHaveAttribute("aria-expanded", "false");
  await expect.poll(async () => Math.abs((await centreX(page, ".sim-dock")) - 720)).toBeLessThan(2);
  await expect.poll(async () => Math.abs((await centreX(page, ".sim-round")) - 720)).toBeLessThan(2);
  await expect.poll(async () => (await page.locator('.sim-stage [data-count="shipped"]').boundingBox())!.x).toBeGreaterThan(truckOpen.x + 150);
  // Open again from the handle, and collapse from its own close button.
  await summaryHandle(page).click();
  await expect(summary(page)).toBeVisible();
  await expect.poll(async () => Math.abs((await centreX(page, ".sim-round")) - (await centreX(page, ".sim-dock")))).toBeLessThan(2);
  await expect.poll(() => centreX(page, ".sim-dock")).toBeLessThan(620);
  await page.getByRole("button", { name: "Collapse summary" }).click();
  await expect(summary(page)).toBeHidden();
  // Opening one closes the other.
  await settingsButton(page).click();
  await expect(drawer(page)).toBeVisible();
  await summaryHandle(page).click();
  await expect(summary(page)).toBeVisible();
  await expect(drawer(page)).toBeHidden();
  await settingsButton(page).click();
  await expect(summary(page)).toBeHidden();
  await page.keyboard.press("Escape");
  await expect(summary(page)).toBeVisible();
  // A collapse lasts the visit, through a reload.
  await summaryHandle(page).click();
  await page.reload();
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toBeHidden();
  await expect(summary(page)).toBeHidden();
  await expect(summaryHandle(page)).toHaveAttribute("aria-expanded", "false");
  expect(pageErrors(page)).toEqual([]);
});

for (const [width, height] of [
  [1440, 900],
  [1280, 800],
] as const) {
  test(`one line and compare fit ${width} by ${height} with no page scroll, with Summary open and collapsed`, async ({ page }, info) => {
    // Four states and two runs in one test, so it gets the long timeout.
    test.slow();
    await open(page, "#/simulate", width, "dark");
    await page.setViewportSize({ width, height });
    await runTo(page, 15);
    await expect(summary(page)).toBeVisible();
    await expectOneScreen(page);
    await summaryHandle(page).click();
    await expect(summary(page)).toBeHidden();
    await expect.poll(async () => Math.abs((await centreX(page, ".sim-round")) - width / 2)).toBeLessThan(2);
    await expectOneScreen(page);
    await expectNoOverlap(page);
    await expectCopyrightClear(page);
    await shoot(page, `simulate-running-closed-${width}-dark`, info);
    // Compare, collapsed first: the two boards run the full width, so the round and the dock centre on the window.
    await openSettings(page);
    await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
    await runTo(page, 15);
    await expect(summary(page)).toBeHidden();
    const boards = page.locator(".sim-board");
    const full = (await boards.nth(0).boundingBox())!;
    expect(full.width).toBeGreaterThan(width - 50);
    expect(Math.abs((await centreX(page, ".sim-dock")) - width / 2)).toBeLessThan(2);
    expect(Math.abs((await centreX(page, ".sim-round")) - width / 2)).toBeLessThan(2);
    await expectOneScreen(page);
    await expectNoOverlap(page);
    await expectCopyrightClear(page);
    await shoot(page, `simulate-compare-closed-${width}-dark`, info);
    // With Summary open the boards narrow to the space left of it, and the panel shows A and B side by side.
    await summaryHandle(page).click();
    await expect(summary(page)).toBeVisible();
    await expect.poll(async () => (await boards.nth(0).boundingBox())!.width).toBeLessThan(width - 300);
    const railLeft = (await summary(page).boundingBox())!.x;
    const narrow = (await boards.nth(0).boundingBox())!;
    expect(narrow.x + narrow.width).toBeLessThan(railLeft);
    await expect(page.locator('[data-number="shipped"] .chip')).toHaveText(["Line A", "Line B"]);
    await expectOneScreen(page);
    await expectNoOverlap(page);
    await expectCopyrightClear(page);
    expect(pageErrors(page)).toEqual([]);
  });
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

test("breakdowns take Never, Rarely, Often or a custom number of rounds, and the default is a custom 50", async ({ page }) => {
  await open(page, "#/simulate", 1280, "dark");
  const group = page.getByRole("radiogroup", { name: "How often a machine breaks down" });
  await expect(group.getByRole("radio")).toHaveCount(4);
  await expect(group.getByRole("radio", { name: /^Sometimes/ })).toHaveCount(0);
  const custom = group.getByRole("radio", { name: /^Custom/ });
  const every = page.getByRole("spinbutton", { name: "Once every" });
  const hint = page.getByText(/^Each machine breaks down/);
  await expect(custom).toBeChecked();
  await expect(every).toHaveValue("50");
  await expect(hint).toHaveText("Each machine breaks down about once every 50 rounds.");
  await expect(page.getByText("The line can finish about 0.73 jobs a round with these breakdowns.")).toBeVisible();
  // A new number applies as it is typed.
  await every.fill("100");
  await expect(hint).toHaveText("Each machine breaks down about once every 100 rounds.");
  await expect(page.getByText("The line can finish about 0.73 jobs a round with these breakdowns.")).toBeHidden();
  // A number out of range snaps to the nearest one allowed when the box loses focus.
  await every.fill("1");
  await every.blur();
  await expect(every).toHaveValue("2");
  await expect(hint).toHaveText("Each machine breaks down about once every 2 rounds.");
  // A named choice hides the box, and Custom brings back the same number.
  await group.getByRole("radio", { name: /^Often/ }).check({ force: true });
  await expect(every).toBeHidden();
  await expect(hint).toHaveText("Each machine breaks down about once every 20 rounds.");
  await custom.check({ force: true });
  await expect(every).toHaveValue("2");
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  expect(pageErrors(page)).toEqual([]);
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
  await expect(page.locator(".sim-round")).toContainText(String(paused + 1));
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
  // The three readings stand in the rail, each a big number over a small chart, the table one click away.
  await expect(page.locator(".sim-rail .chart canvas")).toHaveCount(3);
  await expect(page.locator(".sim-rail details.chart-table")).toHaveCount(3);
  for (const d of await page.locator(".sim-rail details.chart-table").all()) await expect(d).not.toHaveAttribute("open", "");
  await expect(page.locator(".sim-sentence")).not.toHaveText("Press Play and the line runs itself, one round at a time.");
  // The round, the sentence and the dock share one axis, the middle of the line's space left of the rail.
  const centre = async (selector: string) => {
    const box = (await page.locator(selector).boundingBox())!;
    return box.x + box.width / 2;
  };
  const axis = await centre(".sim-dock");
  expect(Math.abs((await centre(".sim-round")) - axis)).toBeLessThan(2);
  expect(Math.abs((await centre(".sim-sentence")) - axis)).toBeLessThan(2);
  // The rail never covers the line: the truck's count stands left of it.
  const railLeft = (await page.locator(".sim-rail").boundingBox())!.x;
  const shipped = (await page.locator('.sim-stage [data-count="shipped"]').boundingBox())!;
  expect(shipped.x + shipped.width).toBeLessThan(railLeft);
  await expectOneScreen(page);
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

test("one line fits a 1280 by 800 window with no page scroll, and so does its machine panel", async ({ page }, info) => {
  await open(page, "#/simulate", 1280, "dark");
  await page.setViewportSize({ width: 1280, height: 800 });
  await twoFrames(page);
  await expectOneScreen(page);
  await runTo(page, 20);
  await expectOneScreen(page);
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await shoot(page, "simulate-running-1280-dark", info);
  await clickMachine(page, 3);
  await expect(panel(page)).toContainText("Station 3, the packer");
  await expect(holdButton(page)).toHaveText("Take down");
  await expectOneScreen(page);
  await shoot(page, "simulate-panel-1280-dark", info);
  expect(pageErrors(page)).toEqual([]);
});

test("a machine clicked on the floor goes down next round and stays down until it is brought up", async ({ page }, info) => {
  await open(page, "#/simulate", 1440, "dark");
  const tag = page.locator('.sim-board [data-status="2"]');
  const button = holdButton(page);
  await expect(panel(page)).toBeHidden();
  await page.locator('[data-run="step"]').click();
  // No button floats over the machines any more. A click on the machine opens its panel.
  await expect(page.locator(".sim-stage button")).toHaveCount(0);
  await clickMachine(page, 2);
  await expect(panel(page)).toContainText("Station 2, the robot arm");
  await expect(button).toHaveText("Take down");
  await expect(tag).toBeHidden();
  await button.click();
  await expect(tag).toHaveText("Goes down next round");
  await expect(button).toHaveText("Bring up");
  await expect(panel(page)).toContainText("Goes down at the start of next round.");
  await page.locator('[data-run="step"]').click();
  await expect(tag).toHaveText("Down");
  await expect(page.locator(".sim-sentence")).toContainText("Station 2 is down until you bring it back up.");
  await runTo(page, 25);
  await expect(tag).toHaveText("Down");
  await expect(panel(page)).toContainText("Down until you bring it back up.");
  await expectOneScreen(page);
  await shoot(page, "simulate-held-1440-dark", info);
  // From the keyboard, since Safari doesn't focus a button it was clicked on.
  await button.focus();
  await page.keyboard.press("Enter");
  await expect(tag).toHaveText("Back up next round");
  // Disabled for the press, yet still focusable, so a keyboard user keeps their place.
  await expect(button).toHaveAttribute("aria-disabled", "true");
  await expect(button).toBeFocused();
  await page.locator('[data-run="step"]').click();
  await expect(tag).toBeHidden();
  await expect(button).toHaveText("Take down");
  await expect(button).not.toHaveAttribute("aria-disabled");
  // Bringing up a machine before it goes down simply cancels it, from the keyboard's way in too.
  await selectMachine(page, 1);
  await expect(button).toBeFocused();
  await button.click();
  await expect(page.locator('.sim-board [data-status="1"]')).toHaveText("Goes down next round");
  await button.click();
  await expect(page.locator('.sim-board [data-status="1"]')).toBeHidden();
  // Escape closes the panel, and a click on the floor away from a machine does too.
  await page.keyboard.press("Escape");
  await expect(panel(page)).toBeHidden();
  await clickMachine(page, 3);
  await page.mouse.click(700, 140);
  await expect(panel(page)).toBeHidden();
  await expectNoOverlap(page);
  expect(pageErrors(page)).toEqual([]);
});

test("a change to orders waits for the next round, and a change to the method offers a restart", async ({ page }) => {
  await open(page, "#/simulate", 1440, "dark");
  await page.locator("label", { hasText: "CONWIP" }).first().click();
  await runTo(page, 10);
  const at = await round(page);
  await openSettings(page);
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
  await expect(page.locator("[data-chip]")).toHaveText("CONWIP, 15 cards");
  // Reset starts over with the settings on screen, so a change waiting for a restart is never lost.
  await runTo(page, 5);
  await openSettings(page);
  await page.getByRole("slider", { name: "Cards" }).fill("9");
  await expect(restart).toBeVisible();
  await page.locator('[data-run="reset"]').click();
  await expect(page.locator("[data-chip]")).toHaveText("CONWIP, 9 cards");
  await expect(restart).toBeHidden();
  await expect(page.getByRole("slider", { name: "How fast orders come in" })).toHaveValue("0.9");
  expect(pageErrors(page)).toEqual([]);
});

test("Compare runs two lines on the same luck, stacked, with their numbers side by side", async ({ page }, info) => {
  await open(page, "#/simulate", 1440, "dark");
  await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
  await expect(page.locator(".sim-board")).toHaveCount(2);
  await expect(page.locator(".sim-board-head .chip")).toHaveText(["Push, pace 1.00", "CONWIP, 12 cards"]);
  await expect(page.locator(".sim-line-name")).toHaveText(["Line A", "Line B"]);
  await page.getByRole("slider", { name: "How fast orders come in" }).fill("0.95");
  await runTo(page, 40);
  const boards = page.locator(".sim-board");
  // Same luck: the same orders reach both lines, round for round.
  const orders = await boards.evaluateAll((list) => list.map((b) => (b as HTMLElement).dataset.orders));
  expect(Number(orders[0])).toBeGreaterThan(20);
  expect(orders[1]).toBe(orders[0]);
  expect(Number(await boards.nth(1).getAttribute("data-floor"))).toBeLessThanOrEqual(12);
  // The rail shows A and B side by side, each under its own chip.
  for (const key of ["shipped", "floor", "cycle"]) {
    await expect(page.locator(`[data-number="${key}"] .sim-figure`)).toHaveCount(2);
    await expect(page.locator(`[data-number="${key}"] .chip`)).toHaveText(["Line A", "Line B"]);
  }
  const [shipA, shipB] = [await page.locator('[data-figure="shipped.0"] .sim-big').boundingBox(), await page.locator('[data-figure="shipped.1"] .sim-big').boundingBox()];
  expect(Math.abs(shipA!.y - shipB!.y)).toBeLessThan(2);
  expect(shipB!.x).toBeGreaterThan(shipA!.x + 40);
  // Each line's sentence sits in its own board's head, beside its chip, so nothing stacks over the dock.
  await expect(page.locator(".sim-sentence")).toHaveCount(2);
  for (const i of [0, 1]) await expect(boards.nth(i).locator(".sim-board-head .sim-sentence")).toHaveCount(1);
  await expect(page.locator(".sim-say .sim-sentence")).toHaveCount(0);
  // The two lines stack, each half the height left between the HUD and the dock.
  const [a, b] = [(await boards.nth(0).boundingBox())!, (await boards.nth(1).boundingBox())!];
  expect(Math.abs(a.x - b.x)).toBeLessThan(2);
  expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
  expect(Math.abs(a.height - b.height)).toBeLessThan(2);
  expect(a.height).toBeGreaterThan(330);
  expect(b.y + b.height).toBeLessThan((await page.locator(".sim-dock").boundingBox())!.y);
  // A machine taken down goes down on both lines, from one panel.
  await clickMachine(page, 2, 0);
  await expect(panel(page)).toContainText("A machine you take down goes down on both lines.");
  await holdButton(page).click();
  await expect(boards.nth(0).locator('[data-status="2"]')).toHaveText("Goes down next round");
  await expect(boards.nth(1).locator('[data-status="2"]')).toHaveText("Goes down next round");
  await expect(holdButton(page)).toHaveAttribute("aria-label", "Bring up Station 2 on both lines");
  await expectOneScreen(page);
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await expectHouseWords(page);
  await expectNoStatsWords(page);
  expect(pageErrors(page)).toEqual([]);
  await page.keyboard.press("Escape");
  await shoot(page, "simulate-compare-1440-dark", info);
  await page.setViewportSize({ width: 1280, height: 800 });
  await twoFrames(page);
  await expectOneScreen(page);
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await shoot(page, "simulate-compare-1280-dark", info);
});

test("Space opens a chart's table when the table has focus, rather than playing", async ({ page }) => {
  await open(page, "#/simulate", 1440, "dark");
  await page.keyboard.press("Escape");
  const summary = page.locator('[data-number="floor"] summary');
  await summary.focus();
  await page.keyboard.press("Space");
  await expect(sim(page)).toHaveAttribute("data-running", "false");
  await expect(page.locator('[data-number="floor"] details')).toHaveAttribute("open", "");
});

test("the flat board takes over without WebGL, in the same frame with the same controls", async ({ page }, info) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/?flat#/simulate");
  await expect(sim(page)).toHaveAttribute("data-flat", "true");
  await expect(page.locator(".sim-board-flat svg.floor")).toBeVisible();
  await expect(drawer(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(drawer(page)).toBeHidden();
  for (const run of ["play", "step", "reset"]) await expect(page.locator(`.sim-dock [data-run="${run}"]`)).toBeVisible();
  await expect(page.locator(".sim-rail [data-number]")).toHaveCount(3);
  // A click on a machine in the drawing opens the same panel.
  await page.locator('.sim-board-flat [data-station="1"]').click();
  await expect(panel(page)).toHaveAttribute("data-station", "1");
  await holdButton(page).click();
  await page.locator('[data-run="step"]').click();
  await expect(page.locator('.sim-board-flat [data-station="1"] .down-tag text')).toHaveText("Down");
  await expectOneScreen(page);
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await shoot(page, "simulate-flat-1440-dark", info);
  // Compare on the flat board takes the same full width boards once Summary is collapsed.
  await page.keyboard.press("Escape");
  await openSettings(page);
  await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
  await page.keyboard.press("Escape");
  await expect(summary(page)).toBeVisible();
  await summaryHandle(page).click();
  await expect(summary(page)).toBeHidden();
  await expect(page.locator(".sim-board-flat")).toHaveCount(2);
  await expect(page.locator(".sim-board-flat .sim-sentence")).toHaveCount(2);
  await page.locator('[data-run="step"]').click();
  await expect.poll(async () => (await page.locator(".sim-board-flat").first().boundingBox())!.width).toBeGreaterThan(1380);
  await expectOneScreen(page);
  await expectNoOverlap(page);
  await shoot(page, "simulate-flat-compare-1440-dark", info);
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
  await expect(page.getByRole("link", { name: "For instructors" })).toHaveCount(0);
  await page.getByRole("navigation", { name: "Screens" }).getByRole("link", { name: "Watch" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run a simulation");
  // Home leads back out of the full window frame.
  await page.getByRole("link", { name: "Home" }).click();
  await expect(page).toHaveURL(/#\/$/);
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
  await openSettings(page);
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
    await expect(page.locator("[data-chip]")).toHaveText("1 card Kanban, cards 3/5/5/5");
    await expect(post).toContainText("3 of 3");
    await expect(post).toContainText("Free raw cards");
    await expect(page.locator('.sim-stage [data-box="1"]')).toContainText("5 of 5");
    // A change before the first round starts the line over with it, and a value out of range snaps back.
    await page.getByRole("spinbutton", { name: "Cards in each loop, Station 2" }).fill("7");
    await expect(page.locator("[data-chip]")).toHaveText("1 card Kanban, cards 3/5/7/5");
    await page.getByRole("spinbutton", { name: "Cards in each loop, Station 2" }).fill("0");
    await page.getByRole("spinbutton", { name: "Cards in each loop, Station 2" }).blur();
    await expect(page.getByRole("spinbutton", { name: "Cards in each loop, Station 2" })).toHaveValue("1");
    await expect(page.locator("[data-chip]")).toHaveText("1 card Kanban, cards 3/5/1/5");
    await expectNoOverlap(page);
    await expectNoOverflow(page);
    await shoot(page, `simulate-kanban1-${width}-dark`, info);

    // 2 card: production and move cards at each station, pink P and blue M on the floor.
    await pick(page, "2 card Kanban");
    await expect(page.locator('[data-count-param="production"] input')).toHaveCount(3);
    await expect(page.locator('[data-count-param="move"] input')).toHaveCount(3);
    await expect(page.locator('[data-count-param="production"] .card-mark')).toHaveText("P");
    await expect(page.locator('[data-count-param="move"] .card-mark')).toHaveText("M");
    await expect(page.locator("[data-chip]")).toHaveText("2 card Kanban, production 2/3/3, move 2/3/3");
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
    await expect(page.locator("[data-chip]")).toHaveText("MRP, plan 4/2/2/1/4/4/4/4");
    await expect(post).toHaveText("4Planned next round");
    await expect(page.locator(".sim-stage [data-box]:not([hidden])")).toHaveCount(0);
    await expectNoOverlap(page);
    await expectNoOverflow(page);
    await shoot(page, `simulate-mrp-${width}-dark`, info);
    expect(pageErrors(page)).toEqual([]);
  });
}

test("kanban cards fly at Slow and change in place at Fast, where a round is shorter than a flight", async ({ page }) => {
  await open(page, "#/simulate", 1440, "dark");
  await pick(page, "1 card Kanban");
  const stage = page.locator(".sim-stage");
  const inAir = async () => Number(await stage.getAttribute("data-cards-in-air"));
  // One round at a time, a card leaves the post for the new job, and lands.
  await page.locator('[data-run="step"]').click();
  await expect.poll(inAir).toBeGreaterThan(0);
  await expect(stage).toHaveAttribute("data-animating", "false");
  expect(await inAir()).toBe(0);
  // At Fast the next round starts before a card could land, so none takes off, and the first round after Play still animates.
  await page.getByRole("radio", { name: "Fast", exact: true }).check({ force: true });
  await page.locator('[data-run="play"]').click();
  let most = 0;
  let moved = false;
  for (let i = 0; i < 25; i++) {
    most = Math.max(most, await inAir());
    moved ||= (await stage.getAttribute("data-animating")) === "true";
    await page.waitForTimeout(80);
  }
  await page.locator('[data-run="play"]').click();
  expect(most).toBe(0);
  expect(moved).toBe(true);
  expect(pageErrors(page)).toEqual([]);
});

/** Puts the pointer on a chart's plot, a fraction of the way across, and returns the chart's readout. */
async function readChart(page: Page, key: string, across = 0.6) {
  const plot = (await page.locator(`#sim-chart-${key} .u-over`).boundingBox())!;
  await page.mouse.move(plot.x + plot.width * across, plot.y + plot.height / 2);
  return page.locator(`[data-number="${key}"] .chart-readout`);
}

/**
 * A chart's readout, shown, never ends partway through a row of words in its tile: every title, chip,
 * caption, figure and note is either wholly under the readout or wholly clear of it.
 */
async function expectReadoutClean(page: Page, key: string): Promise<void> {
  const readout = await readChart(page, key);
  await expect(readout).toHaveText(/^Round \d+\./);
  const cut = await page.locator(`[data-number="${key}"]`).evaluate((tile) => {
    const r = tile.querySelector(".chart-readout")!.getBoundingClientRect();
    const found: string[] = [];
    for (const e of tile.querySelectorAll<HTMLElement>(".sim-tile-title > span, .sim-figure > .chip, .sim-caption, .sim-big, .sim-sub")) {
      if (e.getClientRects().length === 0) continue;
      const b = e.getBoundingClientRect();
      for (const edge of [r.top, r.bottom]) if (b.top < edge - 0.5 && b.bottom > edge + 0.5) found.push(`"${e.textContent?.trim()}" at ${Math.round(edge - b.top)} of ${Math.round(b.height)}`);
    }
    if (r.bottom > tile.querySelector(".chart-box")!.getBoundingClientRect().top + 0.5) found.push("the chart");
    return found;
  });
  expect(cut, `the ${key} readout's edge cuts through`).toEqual([]);
  await page.mouse.move(10, 500);
}

/** What the time chart draws, read from its uPlot: series names in drawing order, the bands and the last value of each series. */
async function drawn(page: Page) {
  return page.locator("#sim-chart-cycle").evaluate((box) => {
    const u = (box as HTMLElement & { uplot: { series: { label?: string }[]; bands: { series: number[] }[]; data: (number | null)[][]; scales: { y: { max: number } } } }).uplot;
    return { labels: u.series.slice(1).map((s) => s.label ?? ""), bands: u.bands.map((b) => b.series), last: u.data.slice(1).map((d) => d[d.length - 1] ?? null), top: u.scales.y.max, data: u.data.slice(1) };
  });
}

/** The round a chart's readout names, such as 12 from "Round 12. 0.62 a round." */
async function readoutRound(page: Page, key: string, across: number): Promise<number> {
  const readout = await readChart(page, key, across);
  await expect(readout).toHaveText(/^Round \d+\./);
  return Number(/^Round (\d+)/.exec(await readout.innerText())![1]);
}

test("the post has a slot for every card, its count is the cards standing in it, every card is drawn once, and no job leaves the raw stock without its card", async ({ page }) => {
  test.slow();
  await open(page, "#/simulate", 1440, "dark");
  const stage = page.locator(".sim-stage").first();
  // What each board shows of the cards right now: the count over the post, the cards standing in it,
  // every card drawn (in the post, in a station's tray, on a job or in the air), every card the line
  // has, and the jobs off the raw stock pallet whose clip is empty though the engine gave them a card.
  const boards = () =>
    page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>(".sim-stage")].map((st) => {
        const label = st.querySelector('[data-count="free"]')!;
        const n = (key: string) => Number(st.dataset[key]);
        let trays = 0;
        let of = Number(/of (\d+)/.exec(label.textContent!)![1]);
        for (const chip of st.querySelectorAll(".card-chip")) {
          trays += Number(chip.querySelector("b")!.textContent);
          of += Number(/of (\d+)/.exec(chip.textContent!)![1]);
        }
        return { label: Number(label.querySelector("b")!.firstChild!.textContent), post: n("cardsInPost"), drawn: n("cardsInPost") + trays + n("cardsOnJobs") + n("cardsInAir"), of, air: n("cardsInAir"), bare: n("bareJobs") };
      }),
    );
  const wrong: string[] = [];
  let air = 0;
  /** Reads every board and keeps any reading that breaks a promise. */
  const check = async (when: string) => {
    for (const c of await boards()) {
      air = Math.max(air, c.air);
      if (c.label !== c.post || c.drawn !== c.of || c.bare !== 0) wrong.push(`${when}: ${JSON.stringify(c)}`);
    }
  };
  /** Plays at a speed for some rounds, reading the boards every few frames. */
  const watch = async (speed: string, rounds: number) => {
    await page.getByRole("radio", { name: speed, exact: true }).check({ force: true });
    const from = await round(page);
    await page.locator('[data-run="play"]').click();
    while ((await round(page)) < from + rounds) {
      await check(speed);
      await page.waitForTimeout(30);
    }
    await page.locator('[data-run="play"]').click();
    await check(`${speed}, paused`);
  };

  // CONWIP's cards run up to 30, and the post grows a slot for each, all of them free at the start.
  await openSettings(page);
  await page.locator("label", { hasText: "CONWIP" }).first().click();
  await page.getByRole("slider", { name: "Cards" }).fill("30");
  await expect(stage).toHaveAttribute("data-post-slots", "30");
  await expect(stage).toHaveAttribute("data-cards-in-post", "30");
  await expect(stage.locator('[data-count="free"] b')).toHaveText("30 of 30");
  // Few cards and orders faster than the line can finish, so new jobs often wait for a card coming home.
  await page.getByRole("slider", { name: "Cards" }).fill("3");
  await page.getByRole("slider", { name: "How fast orders come in" }).fill("0.9");
  await expect(stage).toHaveAttribute("data-post-slots", "3");
  // At Slow and Normal the cards travel, and the count follows the post as each one leaves and lands.
  await watch("Normal", 12);
  expect(air, "cards fly at Normal").toBeGreaterThan(0);
  await watch("Slow", 4);
  // Pause lands every card at once.
  await page.getByRole("radio", { name: "Normal", exact: true }).check({ force: true });
  await page.locator('[data-run="play"]').click();
  await page.waitForTimeout(1200);
  await page.locator('[data-run="play"]').click();
  await check("after Pause");
  await expect(stage).toHaveAttribute("data-cards-in-air", "0");
  // One round pressed again and again, faster than a round's cards can move.
  for (let i = 0; i < 8; i++) {
    await page.locator('[data-run="step"]').click();
    await check("One round, pressed fast");
  }
  // At Fast cards change in place.
  await watch("Fast", 25);

  // The kanbans' posts hold the raw cards or Station 1's move cards, and the station trays count theirs.
  for (const [method, name, slots] of [
    ["1 card Kanban", "Cards in each loop, Raw", "9"],
    ["2 card Kanban", "Move cards, Station 1", "9"],
  ] as const) {
    await pick(page, method);
    await page.getByRole("spinbutton", { name }).fill(slots);
    await page.getByRole("spinbutton", { name }).blur();
    const restart = page.getByRole("button", { name: "Restart with these settings" });
    if (await restart.isVisible()) await restart.click();
    await expect(stage).toHaveAttribute("data-post-slots", slots);
    await watch("Normal", 10);
    await watch("Fast", 20);
  }

  // Two lines, each its own board: CONWIP against 2 card Kanban.
  await openSettings(page);
  await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
  await pick(page, "CONWIP", 0);
  await pick(page, "2 card Kanban", 1);
  const restart = page.getByRole("button", { name: "Restart with these settings" });
  if (await restart.isVisible()) await restart.click();
  await expect(page.locator(".sim-stage")).toHaveCount(2);
  await watch("Normal", 10);
  expect(wrong).toEqual([]);
  expect(pageErrors(page)).toEqual([]);
});

test("the Shipped count on the board is the engine's at every frame, so it never ticks after the card its job freed is counted, and it matches the Summary at Fast", async ({ page }) => {
  test.slow();
  await open(page, "#/simulate", 1440, "dark");
  // Every frame, what each board shows as shipped, what the engine has shipped, and the free cards count over the post.
  await page.evaluate(() => {
    const w = window as unknown as { frames: { round: number; boards: { shown: number; engine: number; free: number | null }[]; summary: string }[] };
    w.frames = [];
    const sample = () => {
      requestAnimationFrame(sample);
      w.frames.push({
        round: Number(document.querySelector<HTMLElement>("[data-sim]")?.dataset.round),
        boards: [...document.querySelectorAll<HTMLElement>(".sim-board")].map((b) => ({
          shown: Number(b.querySelector('.sim-stage [data-count="shipped"] b')?.textContent),
          engine: Number(b.dataset.shipped),
          free: b.querySelector('.sim-stage [data-count="free"]:not([hidden]) b') ? Number(b.querySelector('.sim-stage [data-count="free"] b')!.firstChild!.textContent) : null,
        })),
        summary: [...document.querySelectorAll(".sim-sub")].map((e) => e.textContent ?? "").find((t) => t.includes("shipped")) ?? "",
      });
    };
    requestAnimationFrame(sample);
  });
  const frames = () => page.evaluate(() => (window as unknown as { frames: { round: number; boards: { shown: number; engine: number; free: number | null }[]; summary: string }[] }).frames.splice(0));
  const play = async (speed: string, rounds: number) => {
    await page.getByRole("radio", { name: speed, exact: true }).check({ force: true });
    const from = await round(page);
    await page.locator('[data-run="play"]').click();
    await expect.poll(() => round(page), { timeout: 60_000 }).toBeGreaterThanOrEqual(from + rounds);
    await page.locator('[data-run="play"]').click();
    await page.waitForTimeout(100);
    return frames();
  };

  // One CONWIP line of 12 cards, where a shipped job's card flies home and lands in the post within the round.
  await pick(page, "CONWIP");
  await page.getByRole("slider", { name: "Cards" }).fill("12");
  await page.getByRole("slider", { name: "How fast orders come in" }).fill("0.7");
  await page.keyboard.press("Escape");
  await frames();
  const normal = await play("Normal", 12);
  const behind = normal.filter((f) => f.boards[0]!.shown !== f.boards[0]!.engine);
  expect(behind.slice(0, 3), "frames where the board's Shipped count is not the engine's").toEqual([]);
  // Not a quiet run: jobs shipped, and the free count rose as their cards landed in the post.
  expect(normal.at(-1)!.boards[0]!.engine).toBeGreaterThan(normal[0]!.boards[0]!.engine);
  expect(normal.some((f, i) => i > 0 && f.boards[0]!.free! > normal[i - 1]!.boards[0]!.free!)).toBe(true);

  // Two lines at Fast with Summary open, where the board used to run two jobs behind the Summary.
  await openSettings(page);
  await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
  await pick(page, "Push", 0);
  await pick(page, "CONWIP", 1);
  const restart = page.getByRole("button", { name: "Restart with these settings" });
  if (await restart.isVisible()) await restart.click();
  await page.getByRole("slider", { name: "How fast orders come in" }).fill("0.95");
  await page.keyboard.press("Escape");
  if ((await summaryHandle(page).getAttribute("aria-expanded")) !== "true") await summaryHandle(page).click();
  await frames();
  const fast = await play("Fast", 40);
  const off = fast.filter((f) => f.boards.some((b) => b.shown !== b.engine));
  expect(off.slice(0, 3), "frames where a board's Shipped count is not the engine's").toEqual([]);
  const last = fast.at(-1)!;
  expect(last.summary).toBe(`Line A shipped ${last.boards[0]!.shown}. Line B shipped ${last.boards[1]!.shown}.`);
  expect(last.boards[0]!.engine).toBeGreaterThan(fast[0]!.boards[0]!.engine);
  expect(pageErrors(page)).toEqual([]);
});

test("a chart's readout carries its unit, and two lines of one method family are told apart", async ({ page }) => {
  await open(page, "#/simulate", 1440, "dark");
  await pick(page, "1 card Kanban");
  await runTo(page, 40);
  // The readout covers the tile's heading while the pointer is on the chart, so it has to read alone.
  await expect(await readChart(page, "shipped")).toHaveText(/^Round \d+\. \d\.\d\d a round\.$/);
  await expect(await readChart(page, "floor")).toHaveText(/^Round \d+\. \d+ jobs?\.$/);
  // The time chart reads both its times, on one row so it covers only the heading.
  const cycle = await readChart(page, "cycle");
  await expect(cycle).toHaveText(/^Round \d+\. \d+\.\d rounds on the floor, \d+\.\d from order\.$/);
  expect((await cycle.boundingBox())!.height, "one row").toBeLessThan(50);
  await page.mouse.move(10, 500);
  // The two times are averages, so the tile says they match only when the numbers on it do.
  const times = await page.locator('[data-number="cycle"] .sim-big').allInnerTexts();
  const sub = page.locator('[data-number="cycle"] .sim-sub');
  if (times[0] === times[1]) await expect(sub).toHaveText("No orders are waiting outside, so the two match.");
  else await expect(sub).not.toHaveText("No orders are waiting outside, so the two match.");

  // 1 card against 2 card kanban share a colour and a mark, so Line B goes hollow in its chips, as in the charts.
  await openSettings(page);
  await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
  await pick(page, "2 card Kanban", 1);
  await page.locator('[data-run="reset"]').click();
  const chips = page.locator('[data-number="floor"] .sim-figure .chip');
  await expect(chips.nth(0).locator(".marker")).toHaveCount(1);
  await expect(chips.nth(1).locator("svg.legend-marker")).toHaveCount(1);
  // The time chart's key tells the four lines apart. Line B's floor line is the short dotted dash with a hollow mark.
  // The times from order are hairlines with no mark: Line A's solid, Line B's in long thin dashes, so the two differ
  // from each other and neither can be taken for Line B's floor.
  const keys = page.locator('[data-number="cycle"] .sim-caption svg.live-key');
  await expect(keys).toHaveCount(4);
  await expect(keys.nth(0).locator("path").first()).toHaveAttribute("stroke-dasharray", "10 4 2 4");
  await expect(keys.nth(2).locator("path").first()).toHaveAttribute("stroke-dasharray", "3 4");
  await expect(keys.nth(2).locator("path").nth(1)).toHaveAttribute("fill", "var(--surface)");
  for (const i of [1, 3]) await expect(keys.nth(i).locator("path")).toHaveCount(1);
  await expect(keys.nth(1).locator("path")).not.toHaveAttribute("stroke-dasharray", /./);
  await expect(keys.nth(3).locator("path")).toHaveAttribute("stroke-dasharray", "7 3");
  await runTo(page, 30);
  const both = await readChart(page, "cycle", 0.9);
  const reading = "(\\d+\\.\\d rounds on the floor, \\d+\\.\\d from order|none yet)";
  await expect(both).toHaveText(new RegExp(`^Round \\d+\\. Line A, 1 card Kanban: ${reading}\\. Line B, 2 card Kanban: ${reading}\\.$`));
  // The readout's edge falls between rows of words, so no chip, caption or figure is cut in half under it.
  for (const key of ["shipped", "floor", "cycle"]) await expectReadoutClean(page, key);
  // Push against CONWIP already differ, so both keep their own solid mark.
  await pick(page, "Push", 0);
  await pick(page, "CONWIP", 1);
  await page.locator('[data-run="reset"]').click();
  await expect(page.locator('[data-number="floor"] .sim-figure .chip svg.legend-marker')).toHaveCount(0);
  expect(pageErrors(page)).toEqual([]);
});

test("the time chart draws the time from order over the time on the floor, in its key, its readout and its table", async ({ page }) => {
  await open(page, "#/simulate", 1440, "dark");
  // Few cards, so orders wait outside the line and the two times part.
  await pick(page, "CONWIP");
  await page.getByRole("slider", { name: "Cards" }).fill("5");
  await runTo(page, 120);
  const tile = page.locator('[data-number="cycle"]');
  const onFloor = (await tile.locator(".sim-big:not(.sim-big-order)").innerText()).replace(" rounds", "");
  const fromOrder = (await tile.locator(".sim-big-order").innerText()).replace(" rounds", "");
  expect(Number(fromOrder)).toBeGreaterThan(Number(onFloor));
  // Each caption leads with its line as the chart draws it, so the two captions are the chart's key. They sit level, on
  // one row each, and the note under them says what the gap between the two times is.
  await expect(tile.locator(".sim-tile-title > span").first()).toHaveText("How long a job takes");
  await expect(tile.locator(".sim-caption")).toHaveText(["On the floor", "From order"]);
  const captions = await tile.locator(".sim-caption").evaluateAll((list) => list.map((c) => c.getBoundingClientRect()).map((r) => [Math.round(r.top), Math.round(r.height)]));
  expect(captions[0]).toEqual(captions[1]);
  expect(captions[0]![1]).toBeLessThan(20);
  await expect(tile.locator(".sim-sub")).toHaveText("The gap is the time orders wait outside the line.");
  await expect(tile.locator(".sim-caption svg.live-key")).toHaveCount(2);
  await expect(tile.locator(".chart-box")).toHaveAttribute("aria-label", /The thin line over it is the time from order/);
  // At the last round the readout says the two figures over the chart.
  const now = await round(page);
  await expect(await readChart(page, "cycle", 0.999)).toHaveText(`Round ${now}. ${onFloor} rounds on the floor, ${fromOrder} from order.`);
  await page.mouse.move(10, 500);
  // What is drawn: the time from order first, so the line on the floor draws over it, and one band from it down to the
  // line on the floor. The last values drawn are the figures, so a swapped series fails here.
  let chart = await drawn(page);
  expect(chart.labels).toEqual(["CONWIP, 5 cards, from order", "CONWIP, 5 cards"]);
  expect(chart.bands).toEqual([[1, 2]]);
  expect(chart.last.map((v) => v!.toFixed(1))).toEqual([fromOrder, onFloor]);
  // The table twin has a column for each time, newest round first, and the time from order is never the shorter.
  await tile.locator("summary").click();
  const table = tile.locator("table");
  await expect(table.locator("thead th")).toHaveText(["Round", "On the floor", "From order"]);
  await expect(table.locator("tbody tr")).toHaveCount(20);
  await expect(table.locator("tbody tr").first().locator("td")).toHaveText([String(now), onFloor, fromOrder]);
  for (const row of await table.locator("tbody tr").all()) {
    const [floor, order] = (await row.locator("td.num").allInnerTexts()).map(Number);
    expect(order!).toBeGreaterThanOrEqual(floor!);
  }
  await tile.locator("summary").click();
  await expectHouseWords(page);
  await expectNoStatsWords(page);

  // Two lines: each line's name spans its two times in the table, and the readout reads all four.
  await openSettings(page);
  await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
  await pick(page, "Push", 0);
  await pick(page, "CONWIP", 1);
  await page.getByRole("slider", { name: "Cards" }).fill("5");
  await page.locator('[data-run="reset"]').click();
  await runTo(page, 60);
  const later = await round(page);
  await expect(tile.locator(".sim-caption")).toHaveText(["On the floor", "From order", "On the floor", "From order"]);
  const figures = (await tile.locator(".sim-big").allInnerTexts()).map((t) => t.replace(" rounds", ""));
  await expect(await readChart(page, "cycle", 0.999)).toHaveText(
    `Round ${later}. Line A, Push: ${figures[0]} rounds on the floor, ${figures[1]} from order. Line B, CONWIP: ${figures[2]} rounds on the floor, ${figures[3]} from order.`,
  );
  await page.mouse.move(10, 500);
  // Both times from order draw first, then both lines on the floor, and each band joins one line's two times.
  chart = await drawn(page);
  expect(chart.labels).toEqual(["Push, pace 1.00, from order", "CONWIP, 5 cards, from order", "Push, pace 1.00", "CONWIP, 5 cards"]);
  expect(chart.bands).toEqual([
    [1, 3],
    [2, 4],
  ]);
  expect(chart.last.map((v) => v!.toFixed(1))).toEqual([figures[1], figures[3], figures[0], figures[2]]);
  await tile.locator("summary").click();
  await expect(table.locator("thead tr").first().locator("th")).toHaveText(["Round", "Line A, Push", "Line B, CONWIP"]);
  await expect(table.locator("thead tr").nth(1).locator("th")).toHaveText(["On the floor", "From order", "On the floor", "From order"]);
  await expect(table.locator("tbody tr").first().locator("td")).toHaveText([String(later), ...figures]);
  // An open table runs on under the chart, so the rail fits its column again once it is shut.
  await tile.locator("summary").click();
  await expectOneScreen(page);
  await expectHouseWords(page);
  expect(pageErrors(page)).toEqual([]);
});

test("every chart says its x axis counts rounds, in the corner under its y axis, with no extra height", async ({ page }) => {
  await open(page, "#/simulate", 1280, "dark");
  await page.setViewportSize({ width: 1280, height: 720 });
  await runTo(page, 20);
  for (const key of ["shipped", "floor", "cycle"]) {
    const label = page.locator(`#sim-chart-${key} .chart-x-label`);
    await expect(label).toHaveText("Round");
    await expect(label).toBeVisible();
    await expect(label).toHaveAttribute("aria-hidden", "true");
    // Left of the plot and below it, on the row of the axis numbers, inside the chart.
    const [box, plot, chart] = [(await label.boundingBox())!, (await page.locator(`#sim-chart-${key} .u-over`).boundingBox())!, (await page.locator(`#sim-chart-${key}`).boundingBox())!];
    expect(box.x + box.width).toBeLessThanOrEqual(plot.x);
    expect(box.y).toBeGreaterThanOrEqual(plot.y + plot.height);
    expect(box.y + box.height).toBeLessThanOrEqual(chart.y + chart.height + 0.5);
  }
  // A 720 pixel projector holds the rail with nothing scrolling, one line and two, the note under the times still says
  // what the gap is, and no readout ends partway through a row of words.
  await expectOneScreen(page);
  const gapNote = page.locator('[data-number="cycle"] .sim-sub');
  await expect(gapNote).toBeVisible();
  await expect(gapNote).toContainText(/gap|outside/);
  for (const key of ["shipped", "floor", "cycle"]) await expectReadoutClean(page, key);
  await openSettings(page);
  await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
  await runTo(page, 20);
  await expectOneScreen(page);
  await expectNoOverlap(page);
  await expect(gapNote).toBeVisible();
  await expect(gapNote).toHaveText("The gap is the time orders wait outside the line.");
  for (const key of ["shipped", "floor", "cycle"]) await expectReadoutClean(page, key);
  // And at the next laptop size up.
  await page.setViewportSize({ width: 1366, height: 768 });
  await twoFrames(page);
  await expectOneScreen(page);
  await expect(gapNote).toBeVisible();
  for (const key of ["shipped", "floor", "cycle"]) await expectReadoutClean(page, key);
  expect(pageErrors(page)).toEqual([]);
});

test("when the wait outside runs away, the time on the floor keeps a quarter of the chart and the time from order leaves through the top", async ({ page }) => {
  await open(page, "#/simulate", 1440, "dark");
  // Three cards on the class's luck: orders pile up outside, and from about round 90 the time from order is more than
  // three times the time on the floor.
  await pick(page, "CONWIP");
  await page.getByRole("slider", { name: "Cards" }).fill("3");
  await runTo(page, 160);
  const chart = await drawn(page);
  const own = Math.max(...chart.data[1]!.filter((v): v is number => v !== null));
  const order = chart.last[0]!;
  expect(own / chart.top, "the line on the floor keeps a quarter of the plot").toBeGreaterThanOrEqual(0.25);
  expect(order, "the time from order runs past the top").toBeGreaterThan(chart.top);
  // The figure, the readout and the table still say the true time.
  const fromOrder = (await page.locator('[data-number="cycle"] .sim-big-order').innerText()).replace(" rounds", "");
  expect(fromOrder).toBe(order.toFixed(1));
  await expect(await readChart(page, "cycle", 0.999)).toContainText(`${fromOrder} from order`);
  await page.mouse.move(10, 500);
  await page.locator('[data-number="cycle"] summary').click();
  await expect(page.locator('[data-number="cycle"] tbody tr').first().locator("td").nth(2)).toHaveText(fromOrder);
  expect(pageErrors(page)).toEqual([]);
});

test("a long run's charts switch between the whole run and the last 200 rounds, from the keyboard too, and Reset brings back the whole run", async ({ page }, info) => {
  test.slow();
  await open(page, "#/simulate", 1440, "dark");
  const range = page.getByRole("radiogroup", { name: "Rounds the charts show" });
  const whole = range.getByRole("radio", { name: "Whole run" });
  const recent = range.getByRole("radio", { name: "Last 200 rounds" });
  // A short run shows the same either way, so the choice waits until the run is longer than the recent rounds: hidden
  // at round 200, shown at round 201.
  // Fastest can run some rounds past its target before the pause lands, so it stops well short and steps the rest.
  await runTo(page, 150);
  expect(await round(page)).toBeLessThan(200);
  while ((await round(page)) < 200) await page.locator('[data-run="step"]').click();
  await expect.poll(() => round(page)).toBe(200);
  await expect(range).toBeHidden();
  await page.locator('[data-run="step"]').click();
  await expect.poll(() => round(page)).toBe(201);
  await expect(range).toBeVisible();
  await runTo(page, 240);
  await expect(range).toBeVisible();
  await expect(whole).toBeChecked();
  expect(await readoutRound(page, "shipped", 0.002)).toBeLessThan(5);
  await page.mouse.move(10, 500);
  // From the keyboard: the arrow moves the choice, and the line stays where it is.
  const at = await round(page);
  await whole.focus();
  await page.keyboard.press("ArrowRight");
  await expect(recent).toBeChecked();
  await expect(recent).toBeFocused();
  expect(await round(page)).toBe(at);
  for (const key of ["shipped", "floor", "cycle"]) {
    const first = await readoutRound(page, key, 0.002);
    expect(first).toBeGreaterThanOrEqual(at - 199);
    expect(first).toBeLessThan(at - 190);
  }
  await page.mouse.move(10, 500);
  await expectOneScreen(page);
  await expectNoOverlap(page);
  await shoot(page, "simulate-recent-1440-dark", info);
  // The table twin keeps its last 20 rounds either way.
  await page.locator('[data-number="floor"] summary').click();
  await expect(page.locator('[data-number="floor"] tbody tr')).toHaveCount(20);
  await page.locator('[data-number="floor"] summary').click();
  // Reset starts a new run on the whole run, with the choice out of sight again.
  await page.locator('[data-run="reset"]').click();
  await expect.poll(() => round(page)).toBe(0);
  await expect(range).toBeHidden();
  await expect(page.locator('input[name="sim-range"][value="all"]')).toBeChecked();
  expect(pageErrors(page)).toEqual([]);
});

test("Compare runs a kanban line against push on the same luck, and a machine clicked on either line goes down on both", async ({ page }, info) => {
  await open(page, "#/simulate", 1440, "dark");
  await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
  await pick(page, "1 card Kanban", 1);
  await expect(page.locator(".sim-board-head .chip")).toHaveText(["Push, pace 1.00", "1 card Kanban, cards 3/5/5/5"]);
  await runTo(page, 30);
  const boards = page.locator(".sim-board");
  const orders = await boards.evaluateAll((list) => list.map((b) => (b as HTMLElement).dataset.orders));
  expect(orders[1]).toBe(orders[0]);
  expect(Number(await boards.nth(1).getAttribute("data-floor"))).toBeLessThanOrEqual(18);
  await clickMachine(page, 3, 1);
  await holdButton(page).click();
  await page.locator('[data-run="step"]').click();
  await expect(boards.nth(0).locator('[data-status="3"]')).toHaveText("Down");
  await expect(boards.nth(1).locator('[data-status="3"]')).toHaveText("Down");
  await expect(page.locator(".sim-sentence").nth(1)).toContainText("Station 3 is down until you bring it back up.");
  await clickMachine(page, 3, 0);
  await holdButton(page).click();
  await page.locator('[data-run="step"]').click();
  await expect(boards.nth(1).locator('[data-status="3"]')).toBeHidden();
  await page.keyboard.press("Escape");
  await expectOneScreen(page);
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
  await selectMachine(page, 2);
  await holdButton(page).click();
  await page.locator('[data-run="step"]').click();
  await expect(page.locator('.sim-board-flat [data-station="2"] .down-tag text')).toHaveText("Down");
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await shoot(page, "simulate-flat-mrp-1440-dark", info);
});

// ---------- Phones ----------

/**
 * Phones held upright and sideways, as Playwright's iPhone 13 emulates them: a touch screen with a
 * phone's browser, at each size. The site's other browser checks stay at desktop widths.
 */
const PHONES = [
  { name: "the first iPhone SE", device: "iPhone 13", width: 320, height: 568 },
  { name: "iPhone SE", device: "iPhone 13", width: 375, height: 667 },
  { name: "iPhone 13", device: "iPhone 13", width: 390, height: 664 },
  { name: "a large phone", device: "iPhone 13", width: 430, height: 740 },
  { name: "the first iPhone SE sideways", device: "iPhone 13 landscape", width: 568, height: 320 },
  { name: "iPhone SE sideways", device: "iPhone 13 landscape", width: 667, height: 375 },
  { name: "iPhone 13 sideways", device: "iPhone 13 landscape", width: 750, height: 342 },
  { name: "a large phone sideways", device: "iPhone 13 landscape", width: 844, height: 390 },
] as const;
type Phone = (typeof PHONES)[number];

/** A phone's browser at one size. The device's own browser type is left out, so the phone runs in the project's browser. */
function phoneOptions(phone: Phone) {
  const d = devices[phone.device];
  return { userAgent: d.userAgent, deviceScaleFactor: d.deviceScaleFactor, isMobile: d.isMobile, hasTouch: d.hasTouch, viewport: { width: phone.width, height: phone.height }, screen: { width: phone.width, height: phone.height } };
}

const UPRIGHT = PHONES[2];
const SIDEWAYS = PHONES[6];

/** Opens the screen on a phone, recording page errors for pageErrors. */
async function openPhone(page: Page): Promise<void> {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  (page as Page & { errors?: string[] }).errors = errors;
  await page.goto("/#/simulate");
  await page.evaluate(() => document.fonts.ready);
  await twoFrames(page);
}

/**
 * Everything fits the phone's window with nothing cut off or covered: no page scroll either way,
 * every part of the screen inside the window, the dock, the copyright, the sentence and the line's
 * band clear of each other and of any open panel, every control in the dock and the top bar at
 * least 44 pixels each way, every word in the dock and the title whole, the speeds clear of each
 * other, and every word on the floor at a size a phone reads, inside its own board, clear of a
 * sheet and clear of every other word on the floor.
 */
async function expectPhoneFits(page: Page): Promise<void> {
  // A sheet that just opened is still sliding in, so let every transition land first.
  await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
  const problems = await page.evaluate(() => {
    const found: string[] = [];
    const doc = document.documentElement;
    const game = document.querySelector<HTMLElement>(".sim")!;
    if (doc.scrollWidth > innerWidth + 1 || doc.scrollHeight > innerHeight + 1) found.push("the page scrolls");
    if (game.scrollWidth > game.clientWidth + 1 || game.scrollHeight > game.clientHeight + 1) found.push("the screen runs past its frame");
    const box = (selector: string): DOMRect | null => {
      const e = document.querySelector<HTMLElement>(selector);
      return e && e.getClientRects().length > 0 && getComputedStyle(e).visibility !== "hidden" ? e.getBoundingClientRect() : null;
    };
    const parts: Record<string, DOMRect | null> = {
      title: box(".sim-title"),
      tools: box(".hud-tools"),
      sentence: box(".sim-say .sim-sentence"),
      dock: box(".sim-dock"),
      copyright: box(".sim .game-copyright"),
      band: box(".sim-boards"),
      summary: box(".sim-rail"),
      settings: box(".sim-drawer"),
      panel: box("[data-machine-panel]"),
    };
    const overlap = (a: DOMRect, b: DOMRect) => Math.min(a.right, b.right) - Math.max(a.left, b.left) > 1 && Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top) > 1;
    for (const [name, r] of Object.entries(parts)) {
      if (r && (r.left < -0.5 || r.top < -0.5 || r.right > innerWidth + 0.5 || r.bottom > innerHeight + 0.5)) found.push(`${name} runs off the screen`);
    }
    const apart: [string, string][] = [
      ["title", "tools"],
      ["dock", "copyright"],
      ["dock", "sentence"],
      ["dock", "band"],
      ["dock", "summary"],
      ["dock", "settings"],
      ["dock", "panel"],
      ["copyright", "band"],
      ["copyright", "summary"],
      ["copyright", "settings"],
      ["sentence", "band"],
      ["panel", "band"],
    ];
    for (const [a, b] of apart) if (parts[a] && parts[b] && overlap(parts[a]!, parts[b]!)) found.push(`${a} overlaps ${b}`);
    for (const e of document.querySelectorAll<HTMLElement>(".sim-dock button, .sim-dock .seg label, .hud-tools .tool, [data-machine-panel] button, .sim-drawer-head button, .sim-rail-head button")) {
      if (e.getClientRects().length === 0) continue;
      const r = e.getBoundingClientRect();
      if (r.width < 44 || r.height < 44) found.push(`${e.textContent?.trim() || e.getAttribute("aria-label")} is ${Math.round(r.width)} by ${Math.round(r.height)}`);
    }
    // A label kept for screen readers alone is clipped to a pixel on purpose. Every other word shows whole.
    for (const e of document.querySelectorAll<HTMLElement>(".sim-dock-label, .sim-title .chip, .sim-dock .seg label, .hud-tools .tool span")) {
      if (e.getClientRects().length === 0 || getComputedStyle(e).clip !== "auto") continue;
      if (e.scrollWidth > e.clientWidth + 1) found.push(`"${e.textContent?.trim()}" is cut short`);
    }
    const speeds = [...document.querySelectorAll<HTMLElement>(".sim-dock .seg label")].map((e) => e.getBoundingClientRect());
    for (let i = 1; i < speeds.length; i++) if (speeds[i]!.left < speeds[i - 1]!.right - 1) found.push(`speeds ${i} and ${i + 1} overlap`);
    // A sheet that stands beside the line must leave its words clear. One that covers the whole band, as Settings do held upright, covers them on purpose.
    const open = parts.summary ?? parts.settings;
    const sheet = open && parts.band && open.left > parts.band.left + parts.band.width / 3 ? open : null;
    for (const stage of document.querySelectorAll<HTMLElement>(".sim-stage")) {
      const s = stage.getBoundingClientRect();
      for (const e of stage.querySelectorAll<HTMLElement>(".floor-word, .floor-num, .sim-tag")) {
        if (e.getClientRects().length === 0) continue;
        const r = e.getBoundingClientRect();
        const name = e.textContent?.trim();
        if (r.left < s.left - 2 || r.right > s.right + 2 || r.top < s.top - 2 || r.bottom > s.bottom + 2) found.push(`"${name}" leaves its board`);
        // In compare held sideways a sheet covers Line B whole, so only Line A's words must stay clear of it.
        const covered = sheet !== null && s.left >= sheet.left - 2;
        if (sheet && !covered && overlap(r, sheet)) found.push(`"${name}" sits under a sheet`);
      }
      const words = [...stage.querySelectorAll<HTMLElement>(".floor-word, .floor-num, .sim-tag, .floor-chip")].filter((e) => e.getClientRects().length > 0 && e.offsetWidth > 0);
      for (let i = 0; i < words.length; i++) {
        for (let j = i + 1; j < words.length; j++) {
          if (overlap(words[i]!.getBoundingClientRect(), words[j]!.getBoundingClientRect())) found.push(`"${words[i]!.textContent?.trim()}" and "${words[j]!.textContent?.trim()}" overlap`);
        }
      }
      for (const e of stage.querySelectorAll<HTMLElement>(".floor-word")) if (e.offsetWidth > 0 && parseFloat(getComputedStyle(e).fontSize) < 12) found.push(`"${e.textContent}" is under 12 pixels`);
      for (const e of stage.querySelectorAll<HTMLElement>(".floor-num small, .floor-num em")) if (e.offsetWidth > 0 && parseFloat(getComputedStyle(e).fontSize) < 11) found.push(`"${e.textContent}" is under 11 pixels`);
    }
    return found;
  });
  expect(problems, "the screen fits the phone").toEqual([]);
}

/** Taps the middle of a station's machine on a 3D board, just above its name on the floor. */
async function tapMachine(page: Page, station: number, board = 0): Promise<void> {
  const name = page.locator(".sim-stage").nth(board).locator(`.floor-word[data-anchor="plate.${station}"]`);
  const box = (await name.boundingBox())!;
  await page.touchscreen.tap(box.x + box.width / 2, box.y - box.height * 1.2);
  await expect(panel(page)).toBeVisible();
  await expect(panel(page)).toHaveAttribute("data-station", String(station));
}

/** Plays at the fastest speed by tapping, until the counter reaches the round, then pauses. */
async function tapRunTo(page: Page, target: number): Promise<void> {
  await page.locator(".sim-dock label", { hasText: "Fastest" }).tap();
  await page.locator('[data-run="play"]').tap();
  await expect.poll(() => round(page), { timeout: 150_000 }).toBeGreaterThanOrEqual(target);
  await page.locator('[data-run="play"]').tap();
  await expect(sim(page)).toHaveAttribute("data-running", "false");
}

/** The element at a point is the given control, or inside it, so nothing covers it. */
async function expectReachable(page: Page, selector: string): Promise<void> {
  const free = await page.locator(selector).evaluate((e) => {
    const r = e.getBoundingClientRect();
    const hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
    return hit !== null && (hit === e || e.contains(hit));
  });
  expect(free, `${selector} can be tapped`).toBe(true);
}

for (const phone of PHONES) {
  test.describe(`on ${phone.name}, ${phone.width} by ${phone.height}`, () => {
    test.use(phoneOptions(phone));

    test("the line shows first, then runs and fits the window with nothing cut off or covered", async ({ page }, info) => {
      await openPhone(page);
      // The board shows first, with Settings one tap away, and the keyboard hints stay hidden on a touch screen.
      await expect(drawer(page)).toBeHidden();
      await expect(summary(page)).toBeHidden();
      await expect(settingsButton(page)).toHaveAttribute("aria-expanded", "false");
      await expect(page.locator(".sim-sentence")).toHaveText("Press Play and the line runs itself, one round at a time.");
      await expect(page.locator(".sim kbd").first()).toBeAttached();
      for (const kbd of await page.locator(".sim kbd").all()) await expect(kbd).toBeHidden();
      // The round reads in the dock, beside the speed.
      await expect(page.locator(".sim-dock .sim-round")).toHaveCount(1);
      for (const run of ["play", "step", "reset"]) await expectReachable(page, `[data-run="${run}"]`);
      await expectPhoneFits(page);
      await expectCopyrightClear(page);
      await tapRunTo(page, 20);
      await expect(page.locator(".sim-sentence")).not.toHaveText("Press Play and the line runs itself, one round at a time.");
      await expect(page.locator(".sim-dock .sim-round")).toContainText(String(await round(page)));
      await expectPhoneFits(page);
      await expectCopyrightClear(page);
      await expectNoOverlap(page);
      await expectNoOverflow(page);
      // The board takes a fair share of the window: the whole width, less the gutters.
      const band = (await page.locator(".sim-boards").boundingBox())!;
      expect(band.width).toBeGreaterThan(phone.width - 30);
      await shoot(page, `simulate-phone-${phone.width}x${phone.height}`, info);
      expect(pageErrors(page)).toEqual([]);
    });
  });
}

test.describe("on a phone held upright", () => {
  test.use(phoneOptions(UPRIGHT));

  test("Settings and Summary open as sheets, one at a time, and close again", async ({ page }, info) => {
    await openPhone(page);
    await settingsButton(page).tap();
    await expect(drawer(page)).toBeVisible();
    await expect(settingsButton(page)).toHaveAttribute("aria-expanded", "true");
    // The sheet leaves the top bar and the dock in reach, so Play and its own close are a tap away.
    await expectReachable(page, '[data-run="play"]');
    await expectReachable(page, "[data-drawer-close]");
    await expectReachable(page, "[data-summary-toggle]");
    await expectPhoneFits(page);
    await expectNoOverlap(page);
    await shoot(page, "simulate-phone-settings-390x664", info);
    await page.locator("[data-drawer-close]").tap();
    await expect(drawer(page)).toBeHidden();
    await expect(settingsButton(page)).toHaveAttribute("aria-expanded", "false");
    // Closing Settings never opens Summary by itself.
    await expect(summary(page)).toBeHidden();
    await tapRunTo(page, 12);
    await summaryHandle(page).tap();
    await expect(summary(page)).toBeVisible();
    await expect(summaryHandle(page)).toHaveAttribute("aria-expanded", "true");
    // Summary takes the sentence's place under the line, and the line stays in view above it.
    await expect(page.locator(".sim-say")).toBeHidden();
    const band = (await page.locator(".sim-boards").boundingBox())!;
    const sheet = (await summary(page).boundingBox())!;
    expect(band.height).toBeGreaterThan(120);
    expect(band.y + band.height).toBeLessThanOrEqual(sheet.y + 1);
    await expect(page.locator(".sim-rail .chart canvas")).toHaveCount(3);
    await expectPhoneFits(page);
    await shoot(page, "simulate-phone-summary-390x664", info);
    // Opening Settings closes Summary, and closing Settings leaves both shut.
    await settingsButton(page).tap();
    await expect(drawer(page)).toBeVisible();
    await expect(summary(page)).toBeHidden();
    await page.locator("[data-drawer-close]").tap();
    await expect(summary(page)).toBeHidden();
    await expect(page.locator(".sim-say")).toBeVisible();
    // Opening Summary closes Settings, and its own close shuts it.
    await settingsButton(page).tap();
    await summaryHandle(page).tap();
    await expect(summary(page)).toBeVisible();
    await expect(drawer(page)).toBeHidden();
    await page.locator("[data-summary-close]").tap();
    await expect(summary(page)).toBeHidden();
    expect(pageErrors(page)).toEqual([]);
  });

  test("Play, One round and Reset run the line from the dock", async ({ page }) => {
    await openPhone(page);
    await page.locator('[data-run="step"]').tap();
    await expect.poll(() => round(page)).toBe(1);
    await page.locator('[data-run="play"]').tap();
    await expect(sim(page)).toHaveAttribute("data-running", "true");
    await expect.poll(() => round(page)).toBeGreaterThan(2);
    await page.locator('[data-run="play"]').tap();
    await expect(sim(page)).toHaveAttribute("data-running", "false");
    const paused = await round(page);
    await page.locator('[data-run="step"]').tap();
    await expect.poll(() => round(page)).toBe(paused + 1);
    await page.locator('[data-run="reset"]').tap();
    await expect.poll(() => round(page)).toBe(0);
    expect(pageErrors(page)).toEqual([]);
  });

  test("a tapped machine opens its panel in the sentence's place, with the top bar and the dock still in reach", async ({ page }, info) => {
    await openPhone(page);
    await page.locator('[data-run="step"]').tap();
    await tapMachine(page, 2);
    await expect(panel(page)).toContainText("Station 2, the robot arm");
    await expectReachable(page, "[data-hold-toggle]");
    await expectReachable(page, "[data-machine-panel] .machine-panel-close");
    await expectReachable(page, '[data-run="step"]');
    for (const tool of ["[data-summary-toggle]", "[data-settings]", '.hud-tools a[href="#/"]']) await expectReachable(page, tool);
    // It stands over the dock, under the line.
    const box = (await panel(page).boundingBox())!;
    const dock = (await page.locator(".sim-dock").boundingBox())!;
    expect(box.y + box.height).toBeLessThanOrEqual(dock.y + 1);
    await expectPhoneFits(page);
    await holdButton(page).tap();
    await expect(page.locator('.sim-board [data-status="2"]')).toHaveText("Goes down next round");
    await page.locator('[data-run="step"]').tap();
    await expect(page.locator('.sim-board [data-status="2"]')).toHaveText("Down");
    await expect(page.locator(".sim-sentence")).toContainText("Station 2 is down until you bring it back up.");
    await expectPhoneFits(page);
    await shoot(page, "simulate-phone-panel-390x664", info);
    // A selected machine that is down keeps its name plain, since the red flag over it says so.
    await expect(page.locator('.floor-word[data-anchor="plate.2"]')).toHaveCSS("text-decoration-line", "none");
    await panel(page).getByRole("button", { name: "Close" }).tap();
    await expect(panel(page)).toBeHidden();
    // Opening a sheet closes the panel, one thing over the line at a time.
    await tapMachine(page, 1);
    await settingsButton(page).tap();
    await expect(drawer(page)).toBeVisible();
    await expect(panel(page)).toBeHidden();
    expect(pageErrors(page)).toEqual([]);
  });

  test("a method changed partway through a run shows its restart note in view, pinned at the sheet's foot", async ({ page }) => {
    await openPhone(page);
    for (let i = 0; i < 3; i++) await page.locator('[data-run="step"]').tap();
    await settingsButton(page).tap();
    await expect(drawer(page)).toBeVisible();
    await page.locator(".sim-methods label").nth(2).tap();
    const restart = page.locator("[data-restart]");
    await expect(restart).toBeVisible();
    const inView = async () =>
      restart.evaluate((button) => {
        const r = button.getBoundingClientRect();
        const body = button.closest(".sim-drawer-body")!.getBoundingClientRect();
        return r.top >= body.top - 0.5 && r.bottom <= body.bottom + 0.5;
      });
    await expect.poll(inView).toBe(true);
    // It stays in view as the sheet scrolls on to the settings under it.
    await page.locator(".sim-drawer-body").evaluate((body) => body.scrollBy(0, 200));
    await expect.poll(inView).toBe(true);
    await expectReachable(page, "[data-restart]");
    await restart.tap();
    await expect.poll(() => round(page)).toBe(0);
    expect(pageErrors(page)).toEqual([]);
  });

  test("Summary opens at its top each time, and an opened table scrolls into view", async ({ page }) => {
    await openPhone(page);
    for (let i = 0; i < 4; i++) await page.locator('[data-run="step"]').tap();
    await summaryHandle(page).tap();
    await expect(summary(page)).toBeVisible();
    const body = page.locator(".sim-rail-body");
    await body.evaluate((e) => (e.scrollTop = e.scrollHeight));
    await page.locator("[data-summary-close]").tap();
    await expect(summary(page)).toBeHidden();
    await summaryHandle(page).tap();
    await expect(summary(page)).toBeVisible();
    expect(await body.evaluate((e) => e.scrollTop)).toBe(0);
    // The last chart's table opens below the fold, and the sheet brings it up.
    const last = page.locator(".sim-rail details").last();
    await last.locator("summary").tap();
    await expect
      .poll(() =>
        last.evaluate((d) => {
          const r = d.getBoundingClientRect();
          const view = d.closest(".sim-rail-body")!.getBoundingClientRect();
          return r.top >= view.top - 1 && r.top < view.bottom - 40;
        }),
      )
      .toBe(true);
    expect(pageErrors(page)).toEqual([]);
  });

  test("Compare stacks the two lines, each with its own head, and a tapped machine goes down on both", async ({ page }, info) => {
    await openPhone(page);
    await settingsButton(page).tap();
    await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
    await page.locator("[data-drawer-close]").tap();
    await expect(page.locator(".sim-board")).toHaveCount(2);
    await tapRunTo(page, 15);
    const boards = page.locator(".sim-board");
    const [a, b] = [(await boards.nth(0).boundingBox())!, (await boards.nth(1).boundingBox())!];
    expect(b.y).toBeGreaterThanOrEqual(a.y + a.height);
    expect(a.height).toBeGreaterThan(150);
    for (const i of [0, 1]) await expect(boards.nth(i).locator(".sim-board-head .sim-sentence")).toBeVisible();
    await expectPhoneFits(page);
    await expectNoOverlap(page);
    await shoot(page, "simulate-phone-compare-390x664", info);
    await tapMachine(page, 3, 1);
    await holdButton(page).tap();
    await expect(boards.nth(0).locator('[data-status="3"]')).toHaveText("Goes down next round");
    await expect(boards.nth(1).locator('[data-status="3"]')).toHaveText("Goes down next round");
    await expectPhoneFits(page);
    // In compare Summary takes the lower half as it does for one line, and both lines stay in view above it.
    await panel(page).getByRole("button", { name: "Close" }).tap();
    await summaryHandle(page).tap();
    await expect(page.locator('[data-number="shipped"] .chip')).toHaveText(["Line A", "Line B"]);
    const sheet = (await summary(page).boundingBox())!;
    for (const i of [0, 1]) {
      const board = (await boards.nth(i).boundingBox())!;
      expect(board.y + board.height).toBeLessThanOrEqual(sheet.y + 1);
      expect(board.height).toBeGreaterThan(60);
      await expect(boards.nth(i).locator(".sim-line-name")).toBeVisible();
    }
    await expectPhoneFits(page);
    await shoot(page, "simulate-phone-compare-summary-390x664", info);
    expect(pageErrors(page)).toEqual([]);
  });
});

test.describe("on a phone held sideways", () => {
  test.use(phoneOptions(SIDEWAYS));

  test("the sheets stand on the right, the line moves left of them, and Play stays in reach", async ({ page }, info) => {
    await openPhone(page);
    await tapRunTo(page, 12);
    // The sentence reads in the top bar, between the title and the tools.
    const sentence = (await page.locator(".sim-say .sim-sentence").boundingBox())!;
    const title = (await page.locator(".sim-title").boundingBox())!;
    expect(sentence.y).toBeLessThan(title.y + title.height);
    await summaryHandle(page).tap();
    await expect(summary(page)).toBeVisible();
    const sheet = (await summary(page).boundingBox())!;
    await expect.poll(async () => (await page.locator('.sim-stage [data-count="shipped"]').boundingBox())!.x + 30).toBeLessThan(sheet.x);
    await expectReachable(page, '[data-run="play"]');
    await expectReachable(page, "[data-summary-close]");
    await expectPhoneFits(page);
    await shoot(page, "simulate-phone-summary-750x342", info);
    await page.locator("[data-summary-close]").tap();
    await expect(summary(page)).toBeHidden();
    await settingsButton(page).tap();
    await expect(drawer(page)).toBeVisible();
    await expectReachable(page, '[data-run="play"]');
    await expectPhoneFits(page);
    // Settings take the window's full height, so most of the form shows at once.
    const form = (await drawer(page).boundingBox())!;
    expect(form.height).toBeGreaterThan(SIDEWAYS.height - 24);
    await shoot(page, "simulate-phone-settings-750x342", info);
    // Play closes Settings, as on a big screen.
    await page.locator('[data-run="play"]').tap();
    await expect(drawer(page)).toBeHidden();
    await page.locator('[data-run="play"]').tap();
    await tapMachine(page, 1);
    await expectReachable(page, "[data-hold-toggle]");
    await expectReachable(page, "[data-settings]");
    await expectPhoneFits(page);
    await shoot(page, "simulate-phone-panel-750x342", info);
    // A sheet and the panel never squeeze each other: Summary closes the panel, and a tapped machine closes Summary.
    await summaryHandle(page).tap();
    await expect(summary(page)).toBeVisible();
    await expect(panel(page)).toBeHidden();
    await tapMachine(page, 1);
    await expect(summary(page)).toBeHidden();
    expect(pageErrors(page)).toEqual([]);
  });

  test("Compare puts the two lines side by side", async ({ page }, info) => {
    await openPhone(page);
    await settingsButton(page).tap();
    await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
    await page.locator("[data-drawer-close]").tap();
    await tapRunTo(page, 15);
    const boards = page.locator(".sim-board");
    const [a, b] = [(await boards.nth(0).boundingBox())!, (await boards.nth(1).boundingBox())!];
    expect(Math.abs(a.y - b.y)).toBeLessThan(2);
    expect(b.x).toBeGreaterThanOrEqual(a.x + a.width);
    await expectPhoneFits(page);
    await expectNoOverlap(page);
    await shoot(page, "simulate-phone-compare-750x342", info);
    await tapMachine(page, 2, 0);
    await expectPhoneFits(page);
    // Summary covers Line B and leaves Line A in view.
    await summaryHandle(page).tap();
    await expect(summary(page)).toBeVisible();
    await page.evaluate(() => Promise.all(document.getAnimations().map((a) => a.finished.catch(() => null))));
    const sheet = (await summary(page).boundingBox())!;
    const lineA = (await boards.nth(0).boundingBox())!;
    expect(lineA.x + lineA.width).toBeLessThanOrEqual(sheet.x + 1);
    await expectPhoneFits(page);
    expect(pageErrors(page)).toEqual([]);
  });
});

/** The height of each board's drawing, top to bottom. */
async function stageHeights(page: Page): Promise<number[]> {
  return page.locator(".sim-stage").evaluateAll((stages) => stages.map((s) => Math.round(s.getBoundingClientRect().height)));
}

/** The longest sentence the screen says about one line, put in the sentence's place for a frame to see what the line does. */
const LONGEST = "No card is free at the start of the line, so no new job starts until one comes back. The extra orders wait outside the line.";

test.describe("on the first iPhone SE held upright", () => {
  const OLD = PHONES[0];
  test.use(phoneOptions(OLD));

  test("the line keeps its size as the sentence changes, and keeps a fair band under Summary or a machine panel", async ({ page }) => {
    await openPhone(page);
    // The chip in the title says the method in one line.
    const chipBox = (await page.locator(".sim-title .chip").boundingBox())!;
    expect(chipBox.height).toBeLessThan(32);
    const first = await stageHeights(page);
    await page.locator('[data-run="step"]').tap();
    await expect(page.locator(".sim-say .sim-sentence")).not.toHaveText("Press Play and the line runs itself, one round at a time.");
    expect(await stageHeights(page)).toEqual(first);
    // Even the longest sentence leaves the line where it is, and keeps to its three lines.
    await page.locator(".sim-say .sim-sentence-text").evaluate((e, text) => (e.textContent = text), LONGEST);
    await twoFrames(page);
    expect(await stageHeights(page)).toEqual(first);
    const say = (await page.locator(".sim-say .sim-sentence").boundingBox())!;
    expect(say.height).toBeLessThan(80);
    // A machine panel lies in the sentence's place, one line high, and the line keeps its size.
    await tapMachine(page, 2);
    const box = (await panel(page).boundingBox())!;
    expect(box.height).toBeLessThan(80);
    expect((await page.locator(".machine-panel-title").boundingBox())!.height).toBeLessThan(22);
    expect(await stageHeights(page)).toEqual(first);
    await holdButton(page).tap();
    await page.locator('[data-run="step"]').tap();
    expect(await stageHeights(page)).toEqual(first);
    await expectPhoneFits(page);
    await panel(page).getByRole("button", { name: "Close" }).tap();
    // After 12 rounds Summary leaves the line at least 140 pixels, with its words still clear of each other.
    for (let i = 0; i < 10; i++) await page.locator('[data-run="step"]').tap();
    await summaryHandle(page).tap();
    await expect(summary(page)).toBeVisible();
    expect((await stageHeights(page))[0]).toBeGreaterThanOrEqual(139);
    await expectPhoneFits(page);
    await page.locator("[data-summary-close]").tap();
    // Settings cover the line, and the line waits behind them, so none of it peeks out at the sheet's edges.
    await settingsButton(page).tap();
    await expect(page.locator(".sim-boards")).toHaveCSS("visibility", "hidden");
    // A method changed now brings its whole note into view below the sheet's head.
    await page.locator(".sim-methods label").nth(2).tap();
    await expect
      .poll(() =>
        page.locator(".sim-restart").evaluate((note) => {
          const r = note.getBoundingClientRect();
          const body = note.closest(".sim-drawer-body")!.getBoundingClientRect();
          return r.top >= body.top - 0.5 && r.bottom <= body.bottom + 0.5;
        }),
      )
      .toBe(true);
    expect(pageErrors(page)).toEqual([]);
  });

  test("two lines with a machine panel open keep boards a hand can read", async ({ page }) => {
    await openPhone(page);
    await settingsButton(page).tap();
    await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
    await page.locator("[data-drawer-close]").tap();
    const chipBox = (await page.locator(".sim-title .chip").boundingBox())!;
    expect(chipBox.height).toBeLessThan(32);
    for (let i = 0; i < 10; i++) await page.locator('[data-run="step"]').tap();
    await expectPhoneFits(page);
    // The boards are small, so this opens the panel the way a screen reader does, from the machine's own button.
    await page.locator('[data-select="1"]').dispatchEvent("click");
    await expect(panel(page)).toBeVisible();
    const box = (await panel(page).boundingBox())!;
    expect(box.height).toBeLessThan(80);
    for (const h of await stageHeights(page)) expect(h).toBeGreaterThanOrEqual(100);
    // The floor's words wait, all but the chosen station's name, so nothing piles up in the short boards.
    await expect(page.locator(".sim-stage").first().locator(".floor-word.is-selected")).toBeVisible();
    await expect(page.locator('.sim-stage [data-count="orders"]').first()).toBeHidden();
    await expectPhoneFits(page);
    expect(pageErrors(page)).toEqual([]);
  });
});

for (const phone of [PHONES[4], PHONES[5], PHONES[6]]) {
  test.describe(`on ${phone.name}, ${phone.width} by ${phone.height}, with two lines past round 200`, () => {
    test.use(phoneOptions(phone));

    test("Summary's head holds its title, the range and its close button inside the sheet", async ({ page }) => {
      test.slow();
      await openPhone(page);
      await settingsButton(page).tap();
      await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
      await page.locator("[data-drawer-close]").tap();
      await tapRunTo(page, 205);
      await summaryHandle(page).tap();
      await expect(summary(page)).toBeVisible();
      const range = page.getByRole("radiogroup", { name: "Rounds the charts show" });
      await expect(range).toBeVisible();
      await expect(range.getByRole("radio", { name: "Whole run" })).toBeChecked();
      await expect(range.getByRole("radio", { name: "Last 200 rounds" })).toHaveCount(1);
      const fit = await page.evaluate(() => {
        const sheet = document.querySelector(".sim-rail")!.getBoundingClientRect();
        const head = document.querySelector<HTMLElement>(".sim-rail-head")!;
        const out = [...head.children].map((e) => e.getBoundingClientRect()).filter((b) => b.left < sheet.left - 0.5 || b.right > sheet.right + 0.5 || b.right > innerWidth + 0.5).length;
        return { out, height: head.offsetHeight };
      });
      expect(fit.out, "parts of the head outside the sheet").toBe(0);
      expect(fit.height).toBeLessThanOrEqual(54);
      await expectReachable(page, "[data-summary-close]");
      await expectReachable(page, '[data-range] input[value="recent"]');
      await expectPhoneFits(page);
      // A tap on the range moves the charts to the recent rounds.
      await page.locator("[data-range] label").nth(1).tap();
      await expect(range.getByRole("radio", { name: "Last 200 rounds" })).toBeChecked();
      expect(pageErrors(page)).toEqual([]);
    });
  });
}

test.describe("on the first iPhone SE held sideways", () => {
  const OLD = PHONES[4];
  test.use(phoneOptions(OLD));

  test("the line keeps its size as the sentence changes or a panel opens, and Play stays whole beside Settings", async ({ page }) => {
    await openPhone(page);
    const first = await stageHeights(page);
    await page.locator('[data-run="step"]').tap();
    await expect(page.locator(".sim-say .sim-sentence")).not.toHaveText("Press Play and the line runs itself, one round at a time.");
    expect(await stageHeights(page)).toEqual(first);
    await page.locator(".sim-say .sim-sentence-text").evaluate((e, text) => (e.textContent = text), LONGEST);
    await twoFrames(page);
    expect(await stageHeights(page)).toEqual(first);
    // The sentence keeps to the top bar's height.
    const say = (await page.locator(".sim-say .sim-sentence").boundingBox())!;
    const title = (await page.locator(".sim-title").boundingBox())!;
    expect(say.y + say.height).toBeLessThanOrEqual(title.y + title.height + 4);
    // A machine taken down keeps its panel in the top bar's height, and the line keeps its size.
    await tapMachine(page, 2);
    await holdButton(page).tap();
    await page.locator('[data-run="step"]').tap();
    await expect(page.locator(".sim-sentence")).toContainText("Station 2 is down");
    const box = (await panel(page).boundingBox())!;
    expect(box.height).toBeLessThan(76);
    expect(await stageHeights(page)).toEqual(first);
    await expectPhoneFits(page);
    await panel(page).getByRole("button", { name: "Close" }).tap();
    // Beside Settings, Play keeps to its icon rather than a cut word.
    await settingsButton(page).tap();
    await expect(drawer(page)).toBeVisible();
    await expectPhoneFits(page);
    await expectReachable(page, '[data-run="play"]');
    // Two lines side by side keep their words clear of each other.
    await page.getByRole("radio", { name: "Two lines" }).check({ force: true });
    await page.locator("[data-drawer-close]").tap();
    await tapRunTo(page, 20);
    await expectPhoneFits(page);
    expect(pageErrors(page)).toEqual([]);
  });
});
