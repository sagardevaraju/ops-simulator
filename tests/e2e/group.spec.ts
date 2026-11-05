/**
 * Items 24, 26 and 35 in the browser: a whole class round on a real local server. An instructor
 * starts a class, two groups join by code on phones, teammates chat, one suggests and another
 * commits, a group of one commits alone, the instructor reveals, and every screen shows the same
 * comparison. The server is scripts/local_server.ts on a throwaway database, serving the build this
 * run's webServer just made, so nothing here can reach a real account.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { expect, test, type Browser, type Page } from "@playwright/test";
import { expectHouseWords, expectNoOverflow, expectNoOverlap, expectPlainWords } from "./helpers";

const PORT = 4191;
const BASE = `http://localhost:${String(PORT)}`;
const INSTRUCTOR_CODE = "group-spec-instructor-code";
let server: ChildProcess | null = null;

// One server and one rooms switch, shared by every test here, so they run one at a time.
test.describe.configure({ mode: "serial" });

test.beforeAll(async () => {
  const child = spawn(process.execPath, ["--experimental-strip-types", "--no-warnings", "scripts/local_server.ts", "--port", String(PORT)], {
    env: { ...process.env, INSTRUCTOR_CODE },
    stdio: ["ignore", "pipe", "inherit"],
  });
  server = child;
  await new Promise<void>((resolve, reject) => {
    child.stdout?.on("data", (data: Buffer) => {
      if (String(data).includes("Local class server at")) resolve();
    });
    child.on("exit", (code) => reject(new Error(`The local server stopped with code ${String(code)}`)));
  });
});
test.afterAll(() => {
  server?.kill();
});

type Opened = { page: Page; errors: string[]; close(): Promise<void> };

/** One person on their own device, so each has their own storage and cookies. */
async function device(browser: Browser, width: number, height: number, hash: string): Promise<Opened> {
  const context = await browser.newContext({ baseURL: BASE, viewport: { width, height }, colorScheme: "dark" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`/${hash}`);
  return { page, errors, close: () => context.close() };
}

async function join(page: Page, mode: "start" | "join", code: string, name: string): Promise<void> {
  await expect(page.locator("h1")).toHaveText("Join your class");
  if (mode === "join") await page.locator("label", { hasText: "Join a teammate's group" }).click();
  // Lower case on purpose: a phone keyboard may not capitalize.
  await page.locator("#room-code").fill(code.toLowerCase());
  await page.locator("#room-name").fill(name);
  await page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(page.locator(".room-code")).toHaveText(/^[A-Z2-9]{6}$/);
}

async function say(page: Page, text: string): Promise<void> {
  await page.locator(".chat-form input").fill(text);
  await page.locator(".chat-form").getByRole("button", { name: "Send" }).click();
  await expect(page.locator(".chat-form input")).toHaveValue("");
}

/** The comparison's rows as text, without the "(you)" a group's own row carries. */
const tableRows = (page: Page) => page.locator("#room-compare-h ~ .table-scroll tbody tr").evaluateAll((rows) => rows.map((r) => (r.textContent ?? "").replace(" (you)", "")));

const noSideScroll = async (page: Page) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);

test("a class plays one round: join by code, chat, suggest, commit, reveal", async ({ browser }) => {
  test.setTimeout(600_000);

  // The instructor starts a class on a laptop.
  const admin = await device(browser, 1440, 900, "#/admin");
  await expect(admin.page.locator("h1")).toHaveText("Run a class");
  await expect(admin.page.locator(".room-switch")).toContainText("Group play is on.");
  await admin.page.locator("#admin-code").fill("wrong code");
  await admin.page.getByRole("button", { name: "Start a class" }).click();
  await expect(admin.page.getByRole("alert")).toContainText("That instructor code is not right.");
  await admin.page.locator("#admin-code").fill(INSTRUCTOR_CODE);
  await admin.page.getByRole("button", { name: "Start a class" }).click();
  await expect(admin.page.locator("h1")).toHaveText("Your class");
  const classCode = (await admin.page.locator(".admin-code").innerText()).trim();
  expect(classCode).toMatch(/^[A-Z2-9]{6}$/);
  await expect(admin.page.locator(".admin-join")).toContainText("#/join");
  // The admin token never stays in the address bar.
  expect(admin.page.url()).not.toContain("admin=");

  // Ada starts group 1 on a phone, Bo joins it with its group code, and Cy starts group 2 alone.
  const ada = await device(browser, 375, 812, "#/join");
  await join(ada.page, "start", classCode, "Ada");
  const groupCode = (await ada.page.locator(".room-code").innerText()).trim();
  await expect(ada.page.locator(".step-kicker")).toHaveText("Group 1");
  const bo = await device(browser, 390, 844, "#/join");
  // A class code under "join a teammate" is caught before anything is made.
  await bo.page.locator("label", { hasText: "Join a teammate's group" }).click();
  await bo.page.locator("#room-code").fill(classCode);
  await bo.page.locator("#room-name").fill("Bo");
  await bo.page.getByRole("button", { name: "Join", exact: true }).click();
  await expect(bo.page.getByRole("alert")).toContainText("That's the class code");
  await bo.page.reload();
  await join(bo.page, "join", groupCode, "Bo");
  await expect(bo.page.locator(".step-kicker")).toHaveText("Group 1");
  const cy = await device(browser, 375, 812, "#/join");
  await join(cy.page, "start", classCode, "Cy");
  await expect(cy.page.locator(".step-kicker")).toHaveText("Group 2");

  // Everyone sees who is in their own group, and only their own.
  await expect(ada.page.locator(".room-members li")).toHaveText(["Ada (you)", "Bo"]);
  await expect(bo.page.locator(".room-members li")).toHaveText(["Ada", "Bo (you)"]);
  await expect(cy.page.locator(".room-members li")).toHaveText(["Cy (you)"]);
  await expect(admin.page.locator(".admin-table tbody tr")).toHaveCount(2, { timeout: 15_000 });
  await expect(admin.page.locator(".admin-table tbody tr").first()).toContainText("Ada, Bo");

  // Chat reaches the group and the instructor, as plain text, and no other group.
  await expect(ada.page.locator(".chat-notice")).toHaveText("Only your group and your instructor can read this chat.");
  await say(ada.page, "<b>Cards</b> keep the floor safe if the plan is off");
  await expect(bo.page.locator(".chat-msg")).toHaveText(["Ada<b>Cards</b> keep the floor safe if the plan is off"]);
  await expect(bo.page.locator(".chat-list b")).toHaveCount(0);
  await admin.page.locator(".admin-table tbody tr").first().getByRole("button", { name: "Chat" }).click();
  await expect(admin.page.locator(".chat-msg")).toHaveText(["Ada<b>Cards</b> keep the floor safe if the plan is off"]);
  await say(admin.page, "Two minutes left");
  await expect(ada.page.locator(".chat-msg.is-instructor")).toHaveText("InstructorTwo minutes left");
  await expect(cy.page.locator(".chat-empty")).toBeVisible();
  await expect(cy.page.locator("main")).not.toContainText("keep the floor safe");
  await expect(cy.page.locator("main")).not.toContainText("Ada");

  // Ada suggests a cap of 10. Bo sees it, agrees on why, and commits it. Ada sees who did.
  await ada.page.locator("label", { hasText: "Cap the floor" }).click();
  await ada.page.locator("#room-shipped").fill("95");
  await ada.page.locator("label", { hasText: "Levels off" }).click();
  await ada.page.locator("#room-floor").fill("10");
  await ada.page.getByRole("button", { name: "Suggest this", exact: true }).click();
  await expect(bo.page.locator(".room-proposal")).toHaveText("Ada suggested 10 cards.");
  await expect(bo.page.locator(".room-status")).toHaveText("Ada suggested 10 cards.");
  const commitTen = bo.page.getByRole("button", { name: "Commit 10 cards" });
  await expect(commitTen).toBeDisabled();
  await bo.page.getByLabel("We agree on why this is our call").check();
  await commitTen.click();
  await expect(ada.page.locator("h1")).toHaveText("Your group has committed");
  await expect(ada.page.locator(".room-status")).toHaveText("Bo committed your group's call: 10 cards.");
  await expect(ada.page.locator(".step-kicker")).toHaveText("Group 1, committed by Bo");
  await bo.close();

  // Cy, alone, picks a pace and commits it alone.
  await expect(cy.page.locator(".room-table")).toContainText("Pick a call below and put it on the table, then commit it.");
  await cy.page.locator("#room-shipped").fill("90");
  await cy.page.locator("label", { hasText: "Keeps climbing" }).click();
  await cy.page.getByRole("button", { name: "Suggest this", exact: true }).click();
  await expect(cy.page.locator(".room-proposal")).toHaveText("You suggested a pace of 100% of the plan.");
  await cy.page.getByLabel("I know why this is my call").check();
  await cy.page.getByRole("button", { name: "Commit Pace 100%" }).click();
  await expect(cy.page.locator("h1")).toHaveText("Your group has committed");

  // The instructor sees both commits, and never what they were, before the reveal.
  await expect(admin.page.locator(".admin-table tbody tr td:nth-child(3)")).toHaveText(["Committed", "Committed"], { timeout: 15_000 });
  await expect(admin.page.locator("main")).not.toContainText("10 cards");
  await expect(ada.page.locator("main")).not.toContainText("Pace 100%");
  await expect(cy.page.locator("main")).not.toContainText("10 cards");

  // Projector mode hides the chat and the controls and keeps the code big.
  await admin.page.getByRole("button", { name: "Projector mode" }).click();
  await expect(admin.page.locator(".admin-chat")).toBeHidden();
  await expect(admin.page.getByRole("button", { name: "End session" })).toBeHidden();
  await expect(admin.page.locator(".admin-code")).toBeVisible();
  expect(await admin.page.locator(".admin-code").evaluate((e) => parseFloat(getComputedStyle(e).fontSize))).toBeGreaterThanOrEqual(64);
  await admin.page.getByRole("button", { name: "Leave projector mode" }).click();

  // The reveal asks once more, then every screen runs the same comparison from the published seed.
  await admin.page.getByRole("button", { name: "Reveal every group's call" }).click();
  await admin.page.getByRole("button", { name: "Press again to reveal now" }).click();
  for (const screen of [ada, cy, admin]) await expect(screen.page.locator("#room-compare-h")).toBeVisible({ timeout: 480_000 });
  const headline = (await admin.page.locator("#admin-result-h").innerText()).trim();
  expect(headline).toMatch(/^The plan was (right on|\d+% too (high|low))\.$/);
  for (const screen of [ada, cy]) await expect(screen.page.locator("h1")).toHaveText(headline);

  // Each group's call, then the four baselines, in number order, and the same numbers everywhere.
  const rows = await tableRows(admin.page);
  expect(rows.map((r) => r.split(" of plan")[0]?.replace(/\d+%$/, "").trim())).toEqual(["Group 1: 10 cards", "Group 2: Pace 100%", "A pace at the plan", "Let every order straight in", "7 cards", "12 cards"]);
  expect(await tableRows(ada.page)).toEqual(rows);
  expect(await tableRows(cy.page)).toEqual(rows);
  await expect(ada.page.locator("#room-compare-h ~ .table-scroll tr.is-you th")).toContainText("Group 1");
  await expect(cy.page.locator("#room-compare-h ~ .table-scroll tr.is-you th")).toContainText("Group 2");

  // Each group sees its own result and verdict. The instructor's screen shows no verdict.
  await expect(ada.page.locator("#room-yours-h")).toHaveText("Your group chose 10 cards");
  await expect(cy.page.locator("#room-yours-h")).toHaveText("Your group chose a pace of 100% of the plan");
  for (const screen of [ada, cy]) await expect(screen.page.locator(".goal")).toHaveCount(1);
  await expect(admin.page.locator(".goal")).toHaveCount(0);

  // A student who arrives after the reveal waits for it, and is never offered the decision form.
  const late = await device(browser, 375, 812, "#/join");
  await join(late.page, "start", classCode, "Dee");
  await expect(late.page.locator("h1")).toHaveText(/^(The reveal is in|The plan was)/);
  await expect(late.page.locator("#room-suggest-h")).toHaveCount(0);
  await expect(late.page.locator(".loading-note, #room-compare-h").first()).toBeVisible();
  expect(late.errors).toEqual([]);
  await late.close();

  // Phones never scroll sideways, the words follow the house rules, and nothing threw.
  for (const screen of [ada, cy]) {
    await noSideScroll(screen.page);
    await expectHouseWords(screen.page);
    await expectPlainWords(screen.page);
    await expectNoOverlap(screen.page);
  }
  await expectHouseWords(admin.page);
  await expectNoOverlap(admin.page);
  await expectNoOverflow(admin.page);
  for (const screen of [admin, ada, cy]) expect(screen.errors).toEqual([]);

  // End session closes the room on every screen.
  await admin.page.getByRole("button", { name: "End session" }).click();
  await admin.page.getByRole("button", { name: "Press again to end it" }).click();
  await expect(ada.page.locator("h1")).toHaveText("This session has ended", { timeout: 15_000 });
  for (const screen of [admin, ada, cy]) await screen.close();
});

test("the join screen says plainly when group play is off", async ({ browser }) => {
  const off = (on: boolean) => fetch(`${BASE}/api/settings`, { method: "POST", headers: { authorization: `Bearer ${INSTRUCTOR_CODE}`, "content-type": "application/json" }, body: JSON.stringify({ roomsOn: on }) });
  expect((await off(false)).status).toBe(200);
  try {
    const student = await device(browser, 375, 812, "#/join");
    await expect(student.page.locator("h1")).toHaveText("Group play is off right now");
    await expect(student.page.getByRole("link", { name: "Plan on your own" })).toHaveAttribute("href", "#/decide");
    await noSideScroll(student.page);
    await student.close();
  } finally {
    await off(true);
  }
});

test("solo screens make no server call", async ({ browser }) => {
  const solo = await device(browser, 1280, 900, "#/");
  const calls: string[] = [];
  solo.page.on("request", (request) => {
    if (request.url().includes("/api/")) calls.push(request.url());
  });
  await solo.page.reload();
  await expect(solo.page.getByRole("link", { name: "In a class? Join with a code" })).toHaveAttribute("href", "#/join");
  await solo.page.goto("/#/decide");
  await expect(solo.page.locator("h1")).toHaveText("Here's your line");
  expect(calls).toEqual([]);
  await solo.close();
});
