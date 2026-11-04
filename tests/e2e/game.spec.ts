import { expect, test, type Page, type TestInfo } from "@playwright/test";
import { expectHouseWords, expectNoOverflow, expectNoOverlap, expectPlainWords, open, pageErrors, shoot, THEMES } from "./helpers";

/** Every step must pass the same checks, and its screenshot is saved for review. */
async function checkStep(page: Page, info: TestInfo, name: string): Promise<void> {
  await expectPlainWords(page);
  await expectHouseWords(page);
  await expectNoOverlap(page);
  await expectNoOverflow(page);
  await shoot(page, name, info);
}

/** The heading of each new step has focus, so a keyboard or screen reader user lands on it. */
async function expectHeadingFocused(page: Page, text: string | RegExp): Promise<void> {
  const h1 = page.locator("main h1");
  await expect(h1).toHaveText(text);
  await expect(h1).toBeFocused();
}

for (const theme of THEMES) {
  test(`a whole game at 1440 ${theme}`, async ({ page }, info) => {
    test.setTimeout(600_000);
    await open(page, "#/decide", 1440, theme);
    await expect(page.locator("main h1")).toHaveText("Here's your line");
    await expect(page.getByText("Your goal")).toBeVisible();
    await checkStep(page, info, `decide-1-your-line-1440-${theme}`);

    await page.getByRole("button", { name: "Make your call" }).click();
    await expectHeadingFocused(page, "Make your call");
    // An empty guess is caught with a plain sentence, and focus goes to the field.
    await page.getByRole("button", { name: "Run the line" }).click();
    await expect(page.getByRole("alert")).toContainText("Guess how much you'll ship");
    await expect(page.getByLabel("How much will you ship each round, as a share of the plan?")).toBeFocused();
    await page.getByText("Cap the floor").click();
    await page.getByLabel("How much will you ship each round, as a share of the plan?").fill("95");
    await page.getByText("Levels off").click();
    await page.getByLabel("About how many jobs will be waiting on the floor?").fill("9");
    await expect(page.getByText("With 10 cards it can't be more than 10.")).toBeVisible();
    await checkStep(page, info, `decide-2-your-call-1440-${theme}`);

    let started = Date.now();
    await page.getByRole("button", { name: "Run the line" }).click();
    await expect(page.getByRole("button", { name: "Stop" })).toBeFocused();
    await expect(page.getByRole("status")).toContainText("Running your line 200 times");
    await shoot(page, `decide-3-running-1440-${theme}`, info);
    await expect(page.locator("main h1")).toHaveText(/^The plan was/, { timeout: 300_000 });
    console.log(`First run, your choice and four others at 200 replications: ${((Date.now() - started) / 1000).toFixed(1)} s (${theme})`);
    await expect(page.locator("main h1")).toBeFocused();
    await expect(page.getByText("You chose 10 cards.")).toBeVisible();
    // Each visit draws its own plan, so the floor may level off at the cap, below it when orders are light, or be too close to call.
    await expect(page.locator(".result-line").nth(1)).toContainText(/leveled off|We couldn't tell/);
    await expect(page.getByText(/Your guesses scored \d+ out of 100\./)).toBeVisible();
    // A queue that hasn't settled never shows a count as if it were steady.
    for (const cell of await page.locator("table.compare td").allTextContents()) expect(cell).not.toMatch(/^\d+\.\d+ climbing/);
    await checkStep(page, info, `decide-4-what-happened-1440-${theme}`);

    await page.getByRole("button", { name: "Try the other way on this line" }).click();
    await expectHeadingFocused(page, "Try the other way");
    await expect(page.locator("#pace")).toBeVisible();
    await checkStep(page, info, `decide-5-the-other-way-1440-${theme}`);
    await page.locator("#pace").fill("90");
    await page.getByRole("button", { name: "Run it" }).click();
    await expect(page.locator("main h1")).toHaveText("Your two tries, side by side", { timeout: 300_000 });
    await expect(page.locator("main h1")).toBeFocused();
    await checkStep(page, info, `decide-6-side-by-side-1440-${theme}`);

    started = Date.now();
    await page.getByRole("button", { name: "See what a wrong guess costs" }).click();
    await expect(page.locator("main h1")).toHaveText("What a wrong guess costs", { timeout: 300_000 });
    console.log(`The wrong guess runs: ${((Date.now() - started) / 1000).toFixed(1)} s (${theme})`);
    await expect(page.getByText("A card cap is a guard rail.")).toBeVisible();
    await expect(page.locator(".tries li")).toHaveCount(1);
    await checkStep(page, info, `decide-7-wrong-guess-1440-${theme}`);

    await page.getByRole("button", { name: "Try a new plan" }).click();
    await expectHeadingFocused(page, "Make your call");
    expect(pageErrors(page)).toEqual([]);
  });
}

test("hand play's level end leads on to the decision game", async ({ page }) => {
  await open(page, "#/play", 1440, "dark");
  const next = page.locator('[data-overlay="end"] a', { hasText: "Next: plan a real shift" });
  await expect(next).toHaveAttribute("href", "#/decide");
});

test("stopping a run goes back to your call and says so", async ({ page }, info) => {
  await open(page, "#/decide", 1280, "dark");
  await page.getByRole("button", { name: "Make your call" }).click();
  await page.getByLabel("How much will you ship each round, as a share of the plan?").fill("100");
  await page.getByText("Keeps climbing").click();
  await page.getByRole("button", { name: "Run the line" }).click();
  await page.getByRole("button", { name: "Stop" }).click();
  await expect(page.getByText("You stopped the run. Nothing from it is shown.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Run the line" })).toBeFocused();
  await expectNoOverflow(page);
  await shoot(page, "decide-stopped-1280-dark", info);
});

test("your line at 1280 in both themes", async ({ page }, info) => {
  for (const theme of THEMES) {
    await open(page, "#/decide", 1280, theme);
    await expect(page.locator("main h1")).toHaveText("Here's your line");
    await checkStep(page, info, `decide-1-your-line-1280-${theme}`);
  }
});
