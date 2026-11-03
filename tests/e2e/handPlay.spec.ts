/**
 * Hand play in the browser. The independent check is the course table in docs/module_contract.md:
 * CONWIP at 7 cards, played literally from the slide start, ships 1, 2, 3, 3, 4, 5, 6, 7 after
 * rounds 1 to 8. Check round must find the contract's own example mistake.
 */
import { expect, test, type Page } from "@playwright/test";
import { expectHouseWords, expectNoOverflow, expectNoOverlap, open, pageErrors, shoot, THEMES, WIDTHS } from "./helpers";

const screen = (page: Page) => page.locator(".hand-play");
const step = (page: Page, kind: string) => page.locator(`[data-step="${kind}"]`);

async function playTurnByHand(page: Page): Promise<void> {
  const station = Number(await screen(page).getAttribute("data-active"));
  await step(page, "finish").click();
  await step(page, "start").click();
  if (await step(page, "transfer").isEnabled()) await step(page, "transfer").click();
  if (station === 1) {
    // One job for each free card, the rule Station 1 follows.
    let free = Number((await page.locator('[data-stat="cards"]').innerText()).split(" ")[0]);
    while (free-- > 0) await step(page, "release").click();
  }
  await step(page, "done").click();
}

async function playRoundsByHand(page: Page, rounds: number): Promise<void> {
  for (let i = 0; i < rounds * 3; i++) await playTurnByHand(page);
}

async function autoRounds(page: Page, rounds: number): Promise<void> {
  for (let i = 0; i < rounds; i++) {
    const next = String(Number(await screen(page).getAttribute("data-round")) + 1);
    await page.locator('[data-auto="round"]').click();
    await expect(screen(page)).toHaveAttribute("data-round", next, { timeout: 30_000 });
    await expect(page.locator('[data-auto="round"]')).toBeEnabled();
  }
}

test("eight rounds played by hand ship 1, 2, 3, 3, 4, 5, 6, 7, as the course table says", async ({ page }) => {
  await open(page, "#/play", 1440, "light");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run the line by hand");
  await playRoundsByHand(page, 8);
  await expect(screen(page)).toHaveAttribute("data-round", "9");
  await expect(page.locator('[data-stat="shipped"]')).toHaveText("7 jobs");
  await expect(page.locator(".hp-tally .val")).toHaveText(["1", "2", "3", "3", "4", "5", "6", "7"]);
  // Correct play never puts more jobs on the floor than there are cards.
  await expect(page.locator('[data-stat="floor"]')).toHaveText("7 jobs");
  await page.getByRole("button", { name: "Check round" }).click();
  await expect(page.locator('[data-check="todo"]')).toContainText("Station 3 still has work to do");
  expect(pageErrors(page)).toEqual([]);
});

test("the round can play itself and reaches the same board", async ({ page }) => {
  await open(page, "#/play", 1440, "light");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await autoRounds(page, 4);
  await expect(page.locator(".hp-tally .val")).toHaveText(["1", "2", "3", "3"]);
  expect(pageErrors(page)).toEqual([]);
});

test("Check round names the first mistake in plain words, and rewind clears it", async ({ page }, info) => {
  await open(page, "#/play", 1440, "light");
  // The contract's example: Station 3 finishes and ships, then is done without starting the next job.
  await step(page, "finish").click();
  await step(page, "transfer").click();
  await step(page, "done").click();
  await page.getByRole("button", { name: "Check round" }).click();
  const result = page.locator('[data-check="wrong"]');
  await expect(result).toContainText("Round 1, Station 3 went off track");
  await expect(result).toContainText("Station 3's machine should hold 1 job, and it holds no jobs.");
  await expect(result).toContainText("If the machine is empty and a job is waiting, start it.");
  await expect(page.locator(".hp-ring-wrong")).toHaveCount(1);
  await expectNoOverflow(page);
  await page.waitForTimeout(1400);
  await shoot(page, "play-check-1440-light", info);

  await page.getByRole("button", { name: "Rewind a round" }).click();
  await expect(screen(page)).toHaveAttribute("data-round", "1");
  await expect(screen(page)).toHaveAttribute("data-active", "3");
  await expect(page.locator(".hp-ring")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Nothing to rewind yet" })).toBeDisabled();
});

test("rewind goes back one round at a time", async ({ page }) => {
  await open(page, "#/play", 1440, "light");
  await playRoundsByHand(page, 2);
  await expect(page.locator('[data-stat="shipped"]')).toHaveText("2 jobs");
  await page.getByRole("button", { name: "Rewind a round" }).click();
  await expect(screen(page)).toHaveAttribute("data-round", "2");
  await expect(page.locator('[data-stat="shipped"]')).toHaveText("1 job");
  await expect(page.locator(".hp-tally .val")).toHaveText(["1"]);
  await page.getByRole("button", { name: "Rewind a round" }).click();
  await expect(screen(page)).toHaveAttribute("data-round", "1");
  await expect(page.locator('[data-stat="shipped"]')).toHaveText("0 jobs");
});

test("a broken machine shows on the board and holds its job", async ({ page }) => {
  await open(page, "#/play", 1440, "light");
  await page.getByRole("radio", { name: "2 rounds" }).check();
  await page.getByRole("button", { name: "Break it" }).click();
  await expect(page.locator(".hp-tag-pending")).toHaveCount(1);
  await playRoundsByHand(page, 1);
  await expect(page.locator(".hp-tag-down")).toHaveText("Down, 2 rounds left");
  await expect(page.locator('[data-station="2"] .label-muted')).toHaveText("robot arm, broken down");
  // Round 2: Station 2's machine is empty, so it still loads a job, which then sits through round 3.
  await playRoundsByHand(page, 1);
  await playTurnByHand(page);
  await step(page, "finish").click();
  await expect(page.locator(".hp-message")).toHaveText("Station 2 is broken down, so its job can't finish this round.");
  expect(pageErrors(page)).toEqual([]);
});

test("the home screen's start button opens hand play", async ({ page }) => {
  await open(page, "#/", 1440, "light");
  await page.getByRole("link", { name: "Start playing" }).click();
  await expect(page).toHaveURL(/#\/play$/);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run the line by hand");
});

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`hand play at ${width} ${theme}: no overlap, no overflow, house words`, async ({ page }, info) => {
      await open(page, "#/play", width, theme);
      await playRoundsByHand(page, 3);
      await step(page, "finish").click();
      await expectHouseWords(page);
      await expectNoOverlap(page);
      await expectNoOverflow(page);
      await page.getByRole("button", { name: "Check round" }).click();
      await expect(page.locator(".hp-check-result")).toBeVisible();
      await expectNoOverlap(page);
      await expectNoOverflow(page);
      expect(pageErrors(page)).toEqual([]);
      await page.waitForTimeout(1400);
      await shoot(page, `play-${width}-${theme}`, info);
    });
  }
}
