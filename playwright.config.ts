import { existsSync } from "node:fs";
import { defineConfig, devices, webkit } from "@playwright/test";

// WebKit runs when its browser is installed. Installing it is a download, so this config never
// does it, and the run says plainly when WebKit was left out.
const PORT = Number(process.env.E2E_PORT ?? 4180);
const hasWebkit = existsSync(webkit.executablePath());
if (!hasWebkit && !process.env.TEST_WORKER_INDEX) console.warn("WebKit is not installed here, so the browser tests run in Chromium only. Run npx playwright install webkit to add it.");

export default defineConfig({
  testDir: "tests/e2e",
  // Each test runs the real engine in the page's worker, so a few at a time keeps timings honest.
  workers: 3,
  timeout: 180_000,
  expect: { timeout: 15_000 },
  reporter: [["list"]],
  // Port 4173 is npm run trial's, which may be open for viewing, so the tests serve their own build on another port.
  use: { baseURL: `http://localhost:${PORT}` },
  webServer: { command: `npm run build && npx vite preview --port ${PORT} --strictPort`, port: PORT, reuseExistingServer: false, timeout: 180_000 },
  projects: [
    { name: "chromium", use: { ...devices["Desktop Chrome"] } },
    ...(hasWebkit ? [{ name: "webkit", use: { ...devices["Desktop Safari"] } }] : []),
  ],
});
