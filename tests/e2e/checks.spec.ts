import { expect, test } from "@playwright/test";
import { expectHouseWords, expectNoOverflow, expectNoOverlap, open, pageErrors, shoot, THEMES, WIDTHS } from "./helpers";

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`checks at ${width} ${theme}`, async ({ page }, info) => {
      await open(page, "#/_checks", width, theme);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Correctness checks");
      await expect(page.locator(".tier-result").first()).toHaveText("All 8 passed", { timeout: 60_000 });
      // Every trace and hand list says Sagar has not checked it.
      for (const id of ["hand-traces", "long-traces", "hashes", "live-gate", "cross-check"]) {
        await expect(page.locator(`[data-check="${id}"]`).getByText("not yet checked by Sagar").first()).toBeVisible();
      }
      // The course check's first run, as it ran, with its one failure.
      const first = page.locator('[data-check="course-first-run"]');
      await expect(first.locator(".status")).toHaveText("1 of 30 failed");
      await expect(first).toContainText("push 0.8536: WIP, 5r / (1 - r) failed");
      // Longer checks wait for the button, and say so.
      await expect(page.locator('[data-check="course-simulation"] .status')).toHaveText("Not run yet");
      await expectHouseWords(page);
      await expectNoOverlap(page);
      await expectNoOverflow(page);
      expect(pageErrors(page)).toEqual([]);
      await shoot(page, `checks-${width}-${theme}`, info);
    });
  }
}

test("the longer checks run in the background, can be cancelled, and then all pass", async ({ page }, info) => {
  test.setTimeout(900_000);
  await open(page, "#/_checks", 1440, "light");
  await expect(page.locator(".tier-result").first()).toHaveText("All 8 passed", { timeout: 60_000 });
  await page.getByRole("button", { name: "Run the 3 longer checks" }).click();
  await expect(page.getByRole("button", { name: "Cancel the longer checks" })).toBeVisible();
  await expect(page.locator('[data-check="best-case"] .status')).toHaveText("Running");
  await shoot(page, "checks-running-1440-light", info);
  await page.getByRole("button", { name: "Cancel the longer checks" }).click();
  await expect(page.getByText("Cancelled. Checks that finished before you cancelled keep their results.")).toBeVisible();

  const started = Date.now();
  await page.getByRole("button", { name: "Run the 3 longer checks" }).click();
  await expect(page.locator(".tier-result").nth(1)).toHaveText("All 3 passed", { timeout: 840_000 });
  console.log(`The 3 longer checks: ${((Date.now() - started) / 1000).toFixed(0)} s in ${info.project.name}`);
  await expectNoOverflow(page);
  await shoot(page, "checks-all-passed-1440-light", info);
});
