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

/**
 * Step 1 shows the same 3D line as Play, still, with nothing the player hasn't learned yet: no cards,
 * no Down flag and no shipped count. The rail already holds the goal, and no tries yet.
 */
async function expectFirstStep(page: Page): Promise<void> {
  await expect(page.locator(".decide-still canvas")).toHaveCount(1);
  await expect(page.locator(".floor-art")).toHaveCount(0);
  expect((await page.locator(".decide-still").innerText()).trim()).toBe("");
  const text = await page.locator("main").innerText();
  expect(text).not.toMatch(/\bDown\b|Shipped|Free cards/);
  await expect(page.locator(".stepper-btn")).toHaveCount(0);
  await expect(page.locator(".tries .tries-head")).toHaveText(["Your goal", "Your tries"]);
  await expect(page.locator(".tries-goal")).toHaveText("Ship at least 90% of what the line could really ship, and keep 12 jobs or fewer waiting on the floor.");
  await expect(page.locator(".tries-none")).toHaveText("No tries yet.");
  // The goal lives in the rail only, not again in the step.
  await expect(page.locator(".decide-main").getByText("Your goal")).toHaveCount(0);
  expect((await page.locator(".decide-main").boundingBox())!.width).toBeLessThanOrEqual(961);
}

/** Where the step's column starts, which must be the same on every step. */
const columnLeft = async (page: Page) => Math.round((await page.locator(".decide-main").boundingBox())!.x);

/**
 * Little's Law, read off the table: rounds on the floor are jobs on the floor over jobs shipped a
 * round. Shipped shows as a share of the plan, so the check uses one row's own ratio to another's:
 * for two rows that leveled off, time over jobs must scale as one over the shipped share.
 */
async function expectLittlesLaw(page: Page): Promise<void> {
  await expect(page.locator("table.compare thead th")).toContainText(["Rounds a job spends on the floor"]);
  await expect(page.locator(".little-law")).toHaveText("Every extra card adds a job to the floor, and every job on the floor waits for the ones ahead of it. Output barely moves. Waiting does.");
  const rows = await page.locator("table.compare tbody tr").evaluateAll((trs) => trs.map((tr) => [...tr.querySelectorAll("td")].map((td) => td.textContent ?? "")));
  const settled: { shipped: number; jobs: number; rounds: number }[] = [];
  for (const [shipped, floor, rounds] of rows) {
    expect(rounds).toMatch(/^(\d+\.\d rounds|still climbing|couldn't tell)$/);
    if (floor === "still climbing") expect(rounds).toBe("still climbing");
    const r = rounds!.match(/^(\d+\.\d) rounds$/);
    if (r) settled.push({ shipped: Number(shipped!.match(/^(\d+)%/)![1]), jobs: Number(floor), rounds: Number(r[1]) });
  }
  // Every capped row levels off, so there are always at least two to compare.
  expect(settled.length).toBeGreaterThanOrEqual(2);
  const [a, b] = settled;
  const ratio = a!.rounds / a!.jobs / (b!.rounds / b!.jobs);
  // Shares are rounded to whole percents and times to a tenth, so allow a few percent.
  expect(Math.abs(ratio - b!.shipped / a!.shipped) / (b!.shipped / a!.shipped)).toBeLessThan(0.04);
}

/** Side by side, the two cards' heads and first lines start level. */
async function expectCardsAligned(page: Page): Promise<void> {
  const cards = page.locator(".grid-2.cards-aligned > .plate");
  await expect(cards).toHaveCount(2);
  const tops = async (i: number) => cards.nth(i).locator(":scope > *, :scope > .result-lines > *, :scope > .rail-list > *").evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().top)));
  expect(await tops(0)).toEqual(await tops(1));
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
    await expect(page.getByText("Your goal", { exact: true })).toBeVisible();
    await expectFirstStep(page);
    const left = await columnLeft(page);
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
    // Yellow means only go: the chosen answer is ink, and the one yellow thing is the run button.
    const chosen = page.locator(".seg label:has(input:checked)");
    await expect.poll(() => chosen.evaluate((el) => getComputedStyle(el).backgroundColor)).toBe("rgb(238, 241, 234)");
    await expect(page.locator("main .btn-primary")).toHaveCount(1);
    await expect(page.locator(".stepper-btn")).toHaveText(["1Your line"]);
    await checkStep(page, info, `decide-2-your-call-1440-${theme}`);

    let started = Date.now();
    await page.getByRole("button", { name: "Run the line" }).click();
    await expect(page.getByRole("button", { name: "Stop" })).toBeFocused();
    await expect(page.getByRole("status")).toContainText("Running your call, then four other ways to feed the same line.");
    // The heading stands outside the plate, as on every step, and the still line stands in for the old grey blocks.
    await expect(page.locator("main .plate h1")).toHaveCount(0);
    await expect(page.locator(".decide-running .decide-still canvas")).toHaveCount(1);
    await expect(page.locator(".skeleton")).toHaveCount(0);
    // Nothing in the step bar can be pressed while a run is going.
    await expect(page.locator(".stepper-btn")).toHaveCount(0);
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
    await expectLittlesLaw(page);
    // A floor full to its 10 cards whose customers still wait longer and longer says why, and only then.
    const floorLine = page.locator(".result-line").nth(1);
    const waitLine = page.locator(".result-line").nth(2);
    if ((await floorLine.locator(".result-value strong").innerText()) === "10.0" && (await waitLine.innerText()).includes("Still climbing")) {
      await expect(waitLine).toContainText("Orders piled up outside the floor, because customers order 110% of the plan. Inside, jobs moved fast.");
    } else await expect(waitLine).not.toContainText("Orders piled up outside");
    // Your tries show up now, one small card for this try, with the goal pinned above it.
    await expect(page.locator(".tries")).toBeVisible();
    await expect(page.locator(".tries-none")).toHaveCount(0);
    // Nothing moved sideways when the first try showed up.
    expect(await columnLeft(page)).toBe(left);
    // The runner's band is on the average, not the spread of runs, so no range of runs is promised.
    await expect(page.getByText(/range|most runs landed/i)).toHaveCount(0);
    await expect(page.locator(".tries li .try-head")).toHaveText(["Try 1: 10 cards"]);
    await expect(page.locator(".tries li .try-plan")).toHaveText(/^Plan (ran \d+% (high|low)|was right on)$/);
    await expect(page.locator(".tries li .andon")).toHaveCount(1);
    await checkStep(page, info, `decide-4-what-happened-1440-${theme}`);

    // A done step goes back to that step with your choices kept, and running it again uses the runs already made.
    await page.locator(".stepper-btn", { hasText: "Your call" }).click();
    await expectHeadingFocused(page, "Make your call");
    await expect(page.getByLabel("How much will you ship each round, as a share of the plan?")).toHaveValue("95");
    await expect(page.locator(".lever-card.is-chosen")).toContainText("Cap the floor");
    await page.getByRole("button", { name: "Run the line" }).click();
    await expect(page.locator("main h1")).toHaveText(/^The plan was/);

    await page.getByRole("button", { name: "Try the other way on this line" }).click();
    await expectHeadingFocused(page, "Try the other way");
    await expect(page.locator("#pace")).toBeVisible();
    await checkStep(page, info, `decide-5-the-other-way-1440-${theme}`);
    await page.locator("#pace").fill("90");
    await page.getByRole("button", { name: "Run the other way" }).click();
    await expect(page.locator("main h1")).toHaveText("Your two tries, side by side", { timeout: 300_000 });
    await expect(page.locator("main h1")).toBeFocused();
    await expectCardsAligned(page);
    await checkStep(page, info, `decide-6-side-by-side-1440-${theme}`);

    started = Date.now();
    await page.getByRole("button", { name: "See what a wrong guess costs" }).click();
    await expect(page.locator("main h1")).toHaveText("What a wrong guess costs", { timeout: 300_000 });
    console.log(`The wrong guess runs: ${((Date.now() - started) / 1000).toFixed(1)} s (${theme})`);
    // The two ways stand in step 2's order, pace first, and the bars are explained right under the lede.
    await expect(page.locator(".rail-card h2")).toHaveText(["Set a pace", "Cap the floor"]);
    await expect(page.locator(".rail-key")).toHaveText("The green bar is the share of what the line could ship. Amber dashes mean the floor was still climbing when the run ended.");
    // The guard rail is the lede, above the two cards.
    await expect(page.locator(".rail-lede")).toHaveText("A card cap is a guard rail.");
    const ledeBottom = (await page.locator(".rail-lede").boundingBox())!.y;
    expect(ledeBottom).toBeLessThan((await page.locator(".rail-card").first().boundingBox())!.y);
    // Each row has its share bar, and a floor still climbing has an amber dashed bar too.
    await expect(page.locator(".rail-bar > span")).toHaveCount(6);
    await expect(page.locator(".rail-bar-climbing")).toHaveCount(await page.locator(".rail-cost .climbing").count());
    for (const bar of await page.locator(".rail-bar > span").all()) {
      const width = await bar.evaluate((el) => (el.getBoundingClientRect().width / el.parentElement!.getBoundingClientRect().width) * 100);
      const share = Number((await bar.locator("xpath=ancestor::li").locator(".rail-cost").innerText()).match(/Ships (\d+)%/)![1]);
      expect(Math.abs(width - Math.min(100, share))).toBeLessThan(1);
    }
    await expectCardsAligned(page);
    await expect(page.locator(".tries li")).toHaveCount(1);
    // Step 4 is done now, and goes back to the two tries side by side.
    await page.locator(".stepper-btn", { hasText: "The other way" }).click();
    await expectHeadingFocused(page, "Your two tries, side by side");
    await page.getByRole("button", { name: "See what a wrong guess costs" }).click();
    await expect(page.locator("main h1")).toHaveText("What a wrong guess costs");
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
