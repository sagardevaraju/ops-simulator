import { expect, test } from "@playwright/test";
import { expectHouseWords, expectNoOverflow, expectNoOverlap, expectPlainWords, open, pageErrors, shoot, THEMES, WIDTHS } from "./helpers";

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`home at ${width} ${theme}`, async ({ page }, info) => {
      await open(page, "#/", width, theme);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Run a small factory line and see how many jobs you can ship.");
      await expect(page.locator("h1")).toHaveCount(1);
      await expect(page.getByRole("link", { name: "Start playing" })).toHaveAttribute("href", "#/play");
      await expect(page.locator(".home-floor svg")).toBeVisible();
      // Players see one way in. Instructors get the simulation, in the header and the footer, and the checks are not linked at all.
      await expect(page.getByRole("navigation", { name: "Screens" }).getByRole("link")).toHaveText(["Learn the line", "Plan a shift", "Run a simulation"]);
      await expect(page.getByRole("link", { name: "For instructors" })).toHaveAttribute("href", "#/simulate");
      await expect(page.locator('a[href*="checks"]')).toHaveCount(0);
      await expectPlainWords(page);
      await expectHouseWords(page);
      await expectNoOverlap(page);
      await expectNoOverflow(page);
      expect(pageErrors(page)).toEqual([]);
      await shoot(page, `home-${width}-${theme}`, info);
    });
  }
}

test("the site is always dark, with no theme switch", async ({ page }) => {
  await open(page, "#/", 1440, "dark");
  await page.emulateMedia({ colorScheme: "light" });
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(background).toBe("rgb(17, 24, 32)");
  await expect(page.getByRole("radiogroup", { name: "Theme" })).toHaveCount(0);
});

test("keyboard: the skip link comes first and moves focus to the heading", async ({ page }) => {
  await open(page, "#/", 1440, "dark");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("h1")).toBeFocused();
});

test("an unknown route shows a failure plate with a way on", async ({ page }, info) => {
  await open(page, "#/no-such-screen", 1440, "dark");
  await expect(page.getByRole("alert")).toContainText("We couldn't find /no-such-screen");
  await expect(page.getByRole("link", { name: "Go to the start" })).toBeVisible();
  await expectNoOverflow(page);
  await shoot(page, "not-found-1440-dark", info);
});

test("the old checks route is gone, and the checks live on an unlinked route", async ({ page }) => {
  await open(page, "#/checks", 1440, "dark");
  await expect(page.getByRole("alert")).toContainText("We couldn't find");
  await page.goto("/#/_checks");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Correctness checks");
});
