import { existsSync } from "node:fs";
import { defineConfig, devices, webkit } from "@playwright/test";

// WebKit runs when its browser is installed. Installing it is a download, so this config never
// does it, and the run says plainly when WebKit was left out.
const hasWebkit = existsSync(webkit.executablePath());
if (!hasWebkit && !process.env.TEST_WORKER_INDEX) console.warn("WebKit is not installed here, so the browser tests run in Chromium only. Run npx playwright install webkit to add it.");

export default defineConfig({
  testDir: "tests/e2e",
  // Each test runs the real engine in the page's worker, so a few at a time keeps timings honest.
  workers: 3,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  use: { baseURL: "http://localhost:4173" },
  webServer: { command: "npm run build && npm run preview -- --port 4173 --strictPort", port: 4173, reuseExistingServer: false, timeout: 180_000 },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    ...(hasWebkit ? [{ name: "webkit", use: { ...devices["Desktop Safari"] } }] : []),
  ],
});
