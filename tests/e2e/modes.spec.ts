/**
 * The five modes in hand play, and taking machines down. The independent checks are the course
 * table in docs/module_contract.md ("Results", literal, shipped after each round) and slide 37's
 * plan for MRP. Playwright drives the browser, so the 3D board draws in its lite mode.
 */
import { expect, test, type Page } from "@playwright/test";
import { expectHouseWords, expectNoOverflow, open, pageErrors, shoot, WIDTHS } from "./helpers";

const game = (page: Page) => page.locator("[data-game]");
const coach = (page: Page) => page.locator("[data-coach]");

async function act(page: Page, kind: string): Promise<void> {
  await page.locator(`[data-action="${kind}"]`).dispatchEvent("click");
}

async function pickMode(page: Page, mode: string): Promise<void> {
  await page.locator(`[data-pick="${mode}"]`).click();
  await expect(page.locator(`[data-pick="${mode}"]`)).toHaveAttribute("aria-checked", "true");
}

async function startMode(page: Page, mode: string, width = 1440): Promise<void> {
  await open(page, "#/play", width, "dark");
  await pickMode(page, mode);
  await page.locator("[data-start]").click();
  await expect(page.locator('[data-overlay="intro"]')).toBeHidden();
  await expect(game(page)).toHaveAttribute("data-mode", mode);
}

/** End turn asks again when the rules still call for a step, so a skipped step is always a choice. */
async function endTurn(page: Page): Promise<void> {
  const before = await game(page).getAttribute("data-active");
  const round = await game(page).getAttribute("data-round");
  await act(page, "end");
  if ((await game(page).getAttribute("data-active")) === before && (await game(page).getAttribute("data-round")) === round) await act(page, "end");
}

/** One turn by the rules, through the keyboard and screen reader action list. */
async function playTurn(page: Page): Promise<void> {
  const station = Number(await game(page).getAttribute("data-active"));
  await act(page, "finish");
  await act(page, "start");
  if (await page.locator('[data-action="transfer"]').count()) await act(page, "transfer");
  if (station === 1) {
    // Bring in jobs while the coach's next step is still to bring one in, as the rules allow.
    for (let i = 0; i < 8; i++) {
      const now = page.locator("[data-coach] .coach-steps li.is-now");
      if ((await now.count()) === 0 || !(await now.innerText()).includes("Bring in")) break;
      await act(page, "release");
    }
  }
  await endTurn(page);
}

async function playRounds(page: Page, rounds: number): Promise<void> {
  for (let i = 0; i < rounds * 3; i++) await playTurn(page);
}

const COURSE: Record<string, { rounds: number; shipped: string[] }> = {
  push: { rounds: 8, shipped: ["1", "2", "3", "3", "4", "5", "6", "7"] },
  kanban1: { rounds: 8, shipped: ["1", "1", "2", "2", "3", "3", "4", "4"] },
  kanban2: { rounds: 12, shipped: ["2", "2", "3", "4", "5", "6", "7", "8", "9", "9", "10", "10"] },
  mrp: { rounds: 8, shipped: ["1", "2", "3", "3", "4", "5", "6", "7"] },
};

test("the picker offers five ways to run the line, starts on CONWIP, and shows each mode's rules", async ({ page }) => {
  await open(page, "#/play", 1440, "dark");
  const tiles = page.locator("[data-pick]");
  await expect(tiles).toHaveCount(5);
  await expect(tiles.locator("b")).toHaveText(["Push", "CONWIP", "1 card Kanban", "2 card Kanban", "MRP"]);
  await expect(page.locator('[data-pick="conwip"]')).toHaveAttribute("aria-checked", "true");
  const intro = page.locator('[data-overlay="intro"]');
  await pickMode(page, "kanban2");
  await expect(intro).toContainText("A pink production card lets it start a job. A blue move card lets it fetch a finished job");
  await expect(intro.locator(".mode-rules li")).toHaveCount(4);
  await expect(intro).toContainText("Production card, P");
  await expect(intro).toContainText("Move card, M");
  await pickMode(page, "mrp");
  await expect(intro).toContainText("4, 2, 2, 1, 4, 4, 4 and 4");
  // Arrow keys move through the picker, as in any radio group.
  await page.locator('[data-pick="mrp"]').focus();
  await page.keyboard.press("ArrowUp");
  await expect(page.locator('[data-pick="kanban2"]')).toHaveAttribute("aria-checked", "true");
  await expectHouseWords(page);
  expect(pageErrors(page)).toEqual([]);
});

for (const [mode, course] of Object.entries(COURSE)) {
  test(`${mode} played by hand ships what the course table says, and the level end sums it up`, async ({ page }, info) => {
    // Every step of 8 to 12 rounds goes through the page, which takes a while on a busy machine.
    test.setTimeout(480_000);
    await startMode(page, mode);
    await expect(coach(page)).toContainText("Click the packer to finish its job.");
    await playRounds(page, course.rounds);
    const ending = page.locator('[data-overlay="end"]');
    await expect(ending).toBeVisible();
    await expect(ending.locator(".end-tally b")).toHaveText(course.shipped);
    await expect(ending).toContainText(`Your line shipped ${course.shipped[course.shipped.length - 1]} jobs in ${course.rounds} rounds.`);
    await expect(ending).toContainText("Clean run: every turn you played matched the rules.");
    if (mode === "kanban1") await expect(ending).toContainText("It shipped one job every other round.");
    if (mode === "kanban2") await expect(ending).toContainText("From round 10 it shipped one job every other round.");
    if (mode === "mrp") await expect(ending).toContainText("21 jobs were there at the end, 20 waiting and 1 in its machine");
    if (mode === "push") await expect(ending).toContainText("take a machine down");
    await expectHouseWords(page);
    expect(pageErrors(page)).toEqual([]);
    await shoot(page, `play-${mode}-end-1440-dark`, info);
  });
}

test("2 card shows production and move cards apart, in each station's own box", async ({ page }, info) => {
  await startMode(page, "kanban2");
  await expect(page.locator('[data-box="1"] .card-chip')).toHaveCount(1);
  await expect(page.locator('[data-box="2"] .card-P')).toBeVisible();
  await expect(page.locator('[data-box="2"] .card-M')).toBeVisible();
  const pink = await page.locator('[data-box="2"] .card-P i').evaluate((e) => getComputedStyle(e).backgroundColor);
  const blue = await page.locator('[data-box="2"] .card-M i').evaluate((e) => getComputedStyle(e).backgroundColor);
  expect(pink).not.toBe(blue);
  await expect(page.locator('[data-count="free"]')).toContainText("Free move cards");
  // Round 1, Station 3 (slide 26 start, as probe/slide_rules.py traces it): both its production cards
  // ride on finished jobs, so it cannot start, and its move cards are on its own waiting jobs, so it
  // cannot fetch. It only ships, and the two production cards come home.
  await act(page, "finish");
  await act(page, "start");
  await expect(page.locator('[data-box="3"] .card-P')).toContainText("0 of 2");
  await expect(coach(page)).toContainText("Click the truck to ship the finished job.");
  await act(page, "transfer");
  await expect(game(page)).toHaveAttribute("data-shipped", "2");
  await expect(page.locator('[data-box="3"] .card-P')).toContainText("2 of 2");
  await endTurn(page);
  await page.locator('[data-tool="check"]').click();
  // Station 3's turn matched the rules, and Station 2 has not started yet.
  await expect(coach(page)).toContainText("Station 2 still has work to do. Nothing is wrong yet.");
  await shoot(page, "play-kanban2-1440-dark", info);
  expect(pageErrors(page)).toEqual([]);
});

test("1 card: the coach never sends you back to start once shipping freed the card, and End turn doesn't nag", async ({ page }) => {
  await startMode(page, "kanban1");
  await act(page, "finish");
  // Station 3's one card rides on the finished job, so start can't happen. The coach moves on to ship.
  await expect(page.locator("[data-coach] .coach-steps li.is-now")).toHaveText(/Ship/);
  await act(page, "transfer");
  await expect(coach(page)).toContainText("That's everything for Station 3. Press End turn");
  await act(page, "end");
  await expect(game(page)).toHaveAttribute("data-active", "2");
  await page.locator('[data-tool="check"]').click();
  await expect(coach(page)).not.toContainText("went off track");
  expect(pageErrors(page)).toEqual([]);
});

test("MRP shows the plan for each round, and an extra job is a choice Check round flags", async ({ page }) => {
  await startMode(page, "mrp");
  const plan = page.locator("[data-plan] i");
  await expect(plan).toHaveText(["4", "2", "2", "1", "4", "4", "4", "4"]);
  await expect(plan.nth(0)).toHaveClass(/is-now/);
  await playTurn(page);
  await playTurn(page);
  await act(page, "finish");
  await act(page, "start");
  for (let i = 0; i < 4; i++) await act(page, "release");
  await expect(game(page)).toHaveAttribute("data-floor", "10");
  // The plan is used up, so the next click only asks.
  await act(page, "release");
  await expect(coach(page)).toContainText("The plan says 4 jobs this round");
  await act(page, "release");
  await expect(game(page)).toHaveAttribute("data-floor", "11");
  await expect(page.locator("[data-coach] .coach-steps li.is-wrong")).toHaveText(/Over the plan/);
  await page.locator('[data-tool="check"]').click();
  await expect(coach(page)).toContainText("Round 1, Station 1 went off track");
  await expect(coach(page)).toContainText("Station 1 brings in exactly what the plan says for this round");
  expect(pageErrors(page)).toEqual([]);
});

test("1 card numbers each card with the station that owns it, and waits for a card of its own", async ({ page }) => {
  await startMode(page, "kanban1");
  await expect(page.locator('[data-box="3"] .card-chip')).toContainText("0 of 1");
  // Station 3 finishes, but its only card is still on the finished job, so it cannot start yet.
  await act(page, "finish");
  await expect(page.locator("[data-coach] .coach-steps li.is-now")).toHaveText(/Ship/);
  await act(page, "transfer");
  await expect(page.locator('[data-box="3"] .card-chip')).toContainText("1 of 1");
  expect(pageErrors(page)).toEqual([]);
});

/** Opens the one machine panel on a station, as a click on its machine does. */
async function selectMachine(page: Page, station: number): Promise<void> {
  await page.locator(`[data-select="${station}"]`).dispatchEvent("click");
  await expect(page.locator("[data-machine-panel]")).toBeVisible();
  await expect(page.locator("[data-machine-panel]")).toHaveAttribute("data-station", String(station));
}

test("take a machine down and bring it back up from the one machine panel, with Check round and rewind treating it right", async ({ page }, info) => {
  await startMode(page, "push");
  const panel = page.locator("[data-machine-panel]");
  const hold = page.locator("[data-hold-toggle]");
  const flag = page.locator('[data-down="2"]');
  // Nothing to take down shows on the floor until a machine is picked.
  await expect(panel).toBeHidden();
  await expect(page.getByRole("button", { name: "Take down", exact: true })).toHaveCount(0);
  await selectMachine(page, 2);
  await expect(panel).toContainText("Station 2, the robot arm");
  await expect(hold).toHaveText("Take down");
  await expect(flag).toBeHidden();
  await hold.click();
  await expect(hold).toHaveText("Cancel the take down");
  await expect(flag).toHaveText("Goes down next round");
  await expect(panel).toContainText("Goes down at the start of next round.");
  await expect(page.locator(".toast")).toContainText("Station 2 goes down at the start of next round");
  // A hold still waiting can be called off.
  await hold.click();
  await expect(hold).toHaveText("Take down");
  await expect(flag).toBeHidden();
  await hold.click();
  // Escape closes the panel and the hold stays.
  await page.locator("[data-game] h1").focus();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await expect(page.locator('[data-overlay="pause"]')).toBeHidden();
  await playRounds(page, 1);
  await expect(flag).toHaveText("Down");
  await selectMachine(page, 2);
  await expect(hold).toHaveText("Bring up");
  await expect(panel).toContainText("Down until you bring it back up.");
  await expectHouseWords(page);
  await shoot(page, "play-hold-1440-dark", info);
  // Down for good: push keeps bringing jobs in, and they pile up in front of Station 2.
  await playRounds(page, 2);
  await expect(page.locator('[data-count="2"] b')).not.toHaveText("0");
  await page.locator('[data-tool="check"]').click();
  await expect(coach(page)).not.toContainText("went off track");
  await hold.click();
  await expect(flag).toContainText("back up next round");
  await expect(hold).toBeDisabled();
  await playRounds(page, 1);
  await expect(flag).toBeHidden();
  await expect(hold).toHaveText("Take down");
  // A hold made this round goes away with a rewind to the round's start.
  await selectMachine(page, 3);
  await hold.click();
  await expect(page.locator('[data-down="3"]')).toBeVisible();
  await page.locator('[data-tool="rewind"]').click();
  await expect(page.locator('[data-down="3"]')).toBeHidden();
  await expect(hold).toHaveText("Take down");
  expect(pageErrors(page)).toEqual([]);
});

test("taking down a CONWIP machine stops new jobs at the cap, and the level end says so", async ({ page }) => {
  test.setTimeout(480_000);
  await startMode(page, "conwip");
  await selectMachine(page, 2);
  await page.locator("[data-hold-toggle]").click();
  await playRounds(page, 8);
  const ending = page.locator('[data-overlay="end"]');
  await expect(ending).toBeVisible();
  await expect(ending).toContainText("The floor never held more than 7 jobs");
  await expect(ending).toContainText("While a machine was down, the cards stopped new jobs from piling up");
  expect(pageErrors(page)).toEqual([]);
});

test("the pause menu and the level end lead back to the picker", async ({ page }) => {
  await startMode(page, "kanban1");
  await page.keyboard.press("Escape");
  await page.locator('[data-overlay="pause"] [data-switch]').click();
  await expect(page.locator('[data-overlay="intro"]')).toBeVisible();
  await expect(page.locator('[data-pick="kanban1"]')).toHaveAttribute("aria-checked", "true");
  await pickMode(page, "push");
  await page.locator("[data-start]").click();
  await expect(game(page)).toHaveAttribute("data-mode", "push");
  await expect(game(page)).toHaveAttribute("data-round", "1");
  expect(pageErrors(page)).toEqual([]);
});

for (const width of WIDTHS) {
  for (const mode of ["kanban2", "mrp"]) {
    test(`${mode} at ${width}: nothing on the floor covers anything else`, async ({ page }, info) => {
      await startMode(page, mode, width);
      await playRounds(page, 3);
      await selectMachine(page, 2);
      await page.locator("[data-hold-toggle]").click();
      const problems = await page.evaluate(() => {
        const els = [...document.querySelectorAll<HTMLElement>(".hud-top .plate-hud, .dock, .coach, .floor-word, .floor-num, .station-row > *, .down-flag, .machine-panel")].filter((e) => e.getClientRects().length > 0 && !e.hidden);
        const found: string[] = [];
        const name = (e: Element) => `${e.className} "${(e.textContent ?? "").trim().slice(0, 24)}"`;
        for (const e of els) {
          const r = e.getBoundingClientRect();
          if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) found.push(`${name(e)} runs off the screen`);
        }
        for (let i = 0; i < els.length; i++) {
          for (let j = i + 1; j < els.length; j++) {
            if (els[i]!.contains(els[j]!) || els[j]!.contains(els[i]!)) continue;
            const a = els[i]!.getBoundingClientRect();
            const b = els[j]!.getBoundingClientRect();
            const x = Math.min(a.right, b.right) - Math.max(a.left, b.left);
            const y = Math.min(a.bottom, b.bottom) - Math.max(a.top, b.top);
            if (x > 1 && y > 1) found.push(`${name(els[i]!)} overlaps ${name(els[j]!)}`);
          }
        }
        return found;
      });
      expect(problems, "layout").toEqual([]);
      await expectNoOverflow(page);
      await shoot(page, `play-${mode}-${width}-dark`, info);
    });
  }
}

test.describe("without WebGL", () => {
  test.beforeEach(async ({ page }) => {
    await page.addInitScript(() => {
      const real = HTMLCanvasElement.prototype.getContext;
      HTMLCanvasElement.prototype.getContext = function (this: HTMLCanvasElement, kind: string, ...rest: unknown[]) {
        if (kind.startsWith("webgl")) return null;
        return (real as (...a: unknown[]) => unknown).call(this, kind, ...rest);
      } as typeof real;
    });
  });

  test("the flat board picks modes, shows 2 card's two cards apart, and takes machines down", async ({ page }, info) => {
    await open(page, "#/play", 1440, "dark");
    await page.getByRole("radio", { name: "2 card Kanban" }).check({ force: true });
    await expect(page.locator(".nameplate").first()).toHaveText("Hand play, 2 card Kanban");
    const marks = await page.locator(".hp-job-kcard:not([display='none']) text").allTextContents();
    expect(new Set(marks)).toEqual(new Set(["P", "M"]));
    const fills = await page.locator(".hp-job-kcard:not([display='none']) rect").evaluateAll((rs) => [...new Set(rs.map((r) => r.getAttribute("fill")))]);
    expect(fills).toHaveLength(2);
    // No switch shows until a machine on the floor is picked.
    const hold = page.locator("[data-hold-toggle]");
    await expect(hold).toBeHidden();
    await page.locator('.hp-station[data-station="1"]').click();
    await hold.click();
    await expect(hold).toHaveText("Cancel the take down");
    await expect(page.locator(".hp-floor")).toContainText("Goes down next round");
    await page.locator('[data-auto="round"]').click();
    await expect(page.locator("[data-round]").first()).toHaveAttribute("data-round", "2", { timeout: 60_000 });
    await expect(page.locator(".hp-floor")).toContainText("Down");
    await expect(hold).toHaveText("Bring up");
    await page.getByRole("button", { name: "Check round" }).click();
    await expect(page.locator("[data-check]")).not.toHaveAttribute("data-check", "wrong");
    await shoot(page, "play-flat-kanban2-1440-dark", info);
    await page.getByRole("radio", { name: "MRP" }).check({ force: true });
    await expect(page.locator("[data-plan]")).toContainText("4");
    await expectHouseWords(page);
    expect(pageErrors(page)).toEqual([]);
  });
});
