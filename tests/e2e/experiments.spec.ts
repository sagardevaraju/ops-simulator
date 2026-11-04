import { expect, test, type Page } from "@playwright/test";
import { twoFrames, expectHouseWords, expectNoOverflow, expectNoOverlap, open, pageErrors, shoot, THEMES, WIDTHS } from "./helpers";

/** Runs the chosen slice and returns how long it took in the browser, start click to results. */
async function runAndWait(page: Page): Promise<number> {
  const started = Date.now();
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Results" })).toBeVisible({ timeout: 170_000 });
  return (Date.now() - started) / 1000;
}

/** No level that is not settled may carry a number, and every figure carries an evidence tag. */
async function expectHonestStates(page: Page): Promise<void> {
  const unsettled = page.locator("table.results-wide .state-unsettled");
  for (const text of await unsettled.allTextContents()) expect(text).toBe("not yet settled");
  for (const text of await page.locator("table.results-wide .state-growing").allTextContents()) expect(text).toMatch(/^grows( [+−]\d+\.\d{4} per round)?$/);
  const figures = await page.locator("table.results-wide .figure").count();
  const tagged = await page.locator("table.results-wide .figure:has(.tag)").count();
  const unsettledCount = await unsettled.count();
  expect(tagged + unsettledCount).toBe(figures);
}

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`E1 runs and reads honestly at ${width} ${theme}`, async ({ page }, info) => {
      await open(page, "#/_experiments/E1", width, theme);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("When does push equal pull?");
      // Empty state before a run.
      await expect(page.getByRole("heading", { name: "No results for this choice yet" })).toBeVisible();
      await expectNoOverlap(page);
      if (width === 1440 && theme === "dark") await shoot(page, "experiments-empty-1440-dark", info);

      const seconds = await runAndWait(page);
      await expect(page.locator("#results-h")).toBeFocused();
      console.log(`E1, hand off literal, 10 replications, 20 cells: ${seconds.toFixed(1)} s in ${info.project.name} at ${width} ${theme}`);
      await expect(page.locator(".run-record")).toContainText("in a background worker");
      await expect(page.locator(".chart canvas")).toHaveCount(3);
      await expect(page.locator("table.results-wide tbody tr:not(.row-note):not(.group-head)")).toHaveCount(20);
      await expectHonestStates(page);
      await expectHouseWords(page);
      await expectNoOverlap(page);
      await expectNoOverflow(page);
      expect(pageErrors(page)).toEqual([]);
      await shoot(page, `experiments-e1-${width}-${theme}`, info);
    });
  }
}

test("the loading state shows progress, and cancel stops the run", async ({ page }, info) => {
  await open(page, "#/_experiments/E2b", 1440, "dark");
  await page.getByRole("button", { name: "Run", exact: true }).click();
  const status = page.getByRole("status");
  await expect(status).toContainText("Running E2b");
  await expect(page.locator("progress")).toBeVisible();
  await expect(page.getByRole("radio", { name: "None" })).toBeDisabled();
  await page.waitForTimeout(1500);
  await expectNoOverlap(page);
  await shoot(page, "experiments-running-1440-dark", info);
  await page.getByRole("button", { name: "Cancel run" }).click();
  await expect(page.getByRole("heading", { name: "Run cancelled" })).toBeVisible();
  await expect(page.getByRole("radio", { name: "None" })).toBeEnabled();
  await shoot(page, "experiments-cancelled-1440-dark", info);
});

test("the guard rail setting states the lesson as its recorded test found it", async ({ page }, info) => {
  await open(page, "#/_experiments/GuardRail", 1440, "dark");
  const reading = page.locator(".reading");
  await expect(reading).toContainText("A cap's main value is its guard rail: replicated on a new seed around output 0.75, when orders exceed capacity.");
  await expect(reading.locator(".tag")).toHaveText(["replicated on a new seed", "exploratory"]);
  const seconds = await runAndWait(page);
  console.log(`GuardRail, hand off literal, 10 replications, 45 cells: ${seconds.toFixed(1)} s`);
  await expectHonestStates(page);
  await expectHouseWords(page);
  await expectNoOverflow(page);
  await shoot(page, "experiments-guardrail-1440-dark", info);
});

test("the experiments open at their unlinked route, and the header leads to the simulation", async ({ page }) => {
  await open(page, "#/_experiments", 1440, "dark");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("When does push equal pull?");
  await open(page, "#/", 1440, "dark");
  await page.getByRole("navigation", { name: "Screens" }).getByRole("link", { name: "Run a simulation" }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run a simulation");
  await twoFrames(page);
});

test("RT5 has no sweep axis, so its summary counts one point and never a fraction", async ({ page }) => {
  await open(page, "#/_experiments/E2a.rt5", 1440, "dark");
  await expect(page.locator(".run-summary")).toContainText("5 cells, 5 settings at one point");
  await expectHouseWords(page);
});

test("an unknown setting shows a failure plate", async ({ page }, info) => {
  await open(page, "#/_experiments/E9", 1280, "dark");
  await expect(page.getByRole("alert")).toContainText("There is no setting called E9");
  await expectNoOverflow(page);
  await shoot(page, "experiments-unknown-1280-dark", info);
});

test("charts survive forced colors", async ({ page }, info) => {
  await open(page, "#/_experiments/E3", 1440, "dark");
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await runAndWait(page);
  await expect(page.locator(".chart canvas")).toHaveCount(3);
  expect(pageErrors(page)).toEqual([]);
  await shoot(page, "experiments-e3-forced-colors-1440", info);
});

test("reduced motion stops the gear and the skeleton shimmer", async ({ page }) => {
  await open(page, "#/_experiments/E2b", 1280, "dark");
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.getByRole("button", { name: "Run", exact: true }).click();
  await expect(page.locator(".loading-note .gear")).toBeVisible();
  const animation = await page.locator(".loading-note .gear").evaluate((el) => getComputedStyle(el).animationName);
  expect(animation).toBe("none");
  await page.getByRole("button", { name: "Cancel run" }).click();
});
