import { expect, test } from "@playwright/test";
import { expectHouseWords, expectNoOverflow, expectNoOverlap, open, pageErrors, shoot, THEMES, WIDTHS } from "./helpers";

for (const width of WIDTHS) {
  for (const theme of THEMES) {
    test(`home at ${width} ${theme}`, async ({ page }, info) => {
      await open(page, "#/", width, theme);
      await expect(page.getByRole("heading", { level: 1 })).toHaveText("Push and Pull Production Control Simulator");
      await expect(page.locator("h1")).toHaveCount(1);
      // The lesson follows the recorded guard rail results exactly.
      await expect(page.getByText("Buy a cap for its guard rail.")).toBeVisible();
      await expect(page.locator(".lesson .tag").first()).toHaveText("replicated on a new seed");
      await expect(page.getByText("A second claim, about how much floor work a cap saves at equal output, failed its recorded test.")).toBeVisible();
      // Only screens that are built are linked, and nothing says coming soon.
      await expect(page.getByRole("navigation", { name: "Screens" }).getByRole("link")).toHaveText(["Experiments", "Correctness checks"]);
      await expectHouseWords(page);
      await expectNoOverlap(page);
      await expectNoOverflow(page);
      expect(pageErrors(page)).toEqual([]);
      await shoot(page, `home-${width}-${theme}`, info);
    });
  }
}

test("the theme switch sets the night shift and remembers it", async ({ page }) => {
  await open(page, "#/", 1440, "light");
  await page.getByRole("radio", { name: "Night" }).check();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  const background = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(background).toBe("rgb(17, 24, 32)");
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
  await expect(page.getByRole("radio", { name: "Night" })).toBeChecked();
});

test("keyboard: the skip link comes first and moves focus to the heading", async ({ page }) => {
  await open(page, "#/", 1440, "light");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeInViewport();
  await page.keyboard.press("Enter");
  await expect(page.locator("h1")).toBeFocused();
});

test("an unknown route shows a failure plate with a way on", async ({ page }, info) => {
  await open(page, "#/no-such-screen", 1440, "light");
  await expect(page.getByRole("alert")).toContainText("Nothing lives at /no-such-screen");
  await expect(page.getByRole("link", { name: "Go to the start" })).toBeVisible();
  await expectNoOverflow(page);
  await shoot(page, "not-found-1440-light", info);
});
