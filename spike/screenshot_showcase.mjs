// Takes the design showcase screenshots in docs/design_screens with Playwright.
// Start the dev server first: npm run dev. Then: node spike/screenshot_showcase.mjs [base url]
/* global console, process, document, URL */
import { chromium } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { fileURLToPath } from "node:url";

const base = process.argv[2] ?? "http://localhost:5173";
const outDir = new URL("../docs/design_screens/", import.meta.url);
await mkdir(outDir, { recursive: true });

const browser = await chromium.launch();
try {
  for (const width of [1440, 390]) {
    for (const theme of ["light", "dark"]) {
      const context = await browser.newContext({ viewport: { width, height: 900 }, deviceScaleFactor: 1, colorScheme: theme });
      const page = await context.newPage();
      page.on("pageerror", (err) => console.error("page error:", err.message));
      page.on("console", (msg) => { if (msg.type() === "error") console.error("console:", msg.text()); });
      await page.goto(`${base}/spike/style_showcase.html?theme=${theme}`, { waitUntil: "networkidle" });
      await page.evaluate(() => document.fonts.ready);
      await page.waitForSelector("#chart-wip canvas", { state: "attached" });
      await page.waitForTimeout(400);
      // No two controls may overlap. A collapsed container once drew one segmented control over another.
      const overlaps = await page.evaluate(() => {
        const controls = [...document.querySelectorAll(".btn, .seg, input, select, textarea")].filter((e) => e.getClientRects().length > 0);
        const found = [];
        for (let i = 0; i < controls.length; i++) {
          for (let j = i + 1; j < controls.length; j++) {
            const a = controls[i], b = controls[j];
            if (a.contains(b) || b.contains(a)) continue;
            const ra = a.getBoundingClientRect(), rb = b.getBoundingClientRect();
            const x = Math.min(ra.right, rb.right) - Math.max(ra.left, rb.left);
            const y = Math.min(ra.bottom, rb.bottom) - Math.max(ra.top, rb.top);
            if (x > 1 && y > 1) found.push(`${a.tagName.toLowerCase()}.${a.className} over ${b.tagName.toLowerCase()}.${b.className}`);
          }
        }
        return found;
      });
      if (overlaps.length) throw new Error(`controls overlap at ${width} ${theme}: ${overlaps.join("; ")}`);
      // Nothing may overflow its plate or the page, with every disclosure open. Scrolling regions are allowed to scroll.
      const overflow = await page.evaluate(() => {
        const details = [...document.querySelectorAll("details")];
        for (const d of details) d.open = true;
        const found = [];
        if (document.documentElement.scrollWidth > document.documentElement.clientWidth + 1) found.push("page");
        for (const el of document.querySelectorAll(".plate, .section, .chart, .chart-table")) {
          if (el.scrollWidth > el.clientWidth + 1) found.push(`${el.tagName.toLowerCase()}.${el.className}`);
        }
        for (const d of details) d.open = false;
        return found;
      });
      if (overflow.length) throw new Error(`content overflows at ${width} ${theme}: ${overflow.join("; ")}`);
      const file = fileURLToPath(new URL(`showcase-${width}-${theme}.png`, outDir));
      await page.screenshot({ path: file, fullPage: true, scale: "css" });
      console.log(`wrote ${file}`);
      await context.close();
    }
  }
} finally {
  await browser.close();
}
