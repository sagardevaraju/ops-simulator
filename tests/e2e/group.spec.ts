/**
 * Items 24, 26, 35 and 47 in the browser: whole class rounds on a real local server. An instructor
 * starts a class, two groups join by code on phones, teammates chat, one suggests and another
 * commits, a group of one commits alone, the instructor reveals, and every screen shows the same
 * comparison. A second class opens with hand play: two teammates run one line together on Play's
 * game screen, each on their own stations, then move on to the shared call. The server is
 * scripts/local_server.ts on a throwaway database, serving the build this run's webServer just
 * made, so nothing here can reach a real account.
 */
import { spawn, type ChildProcess } from "node:child_process";
import { devices, expect, test, type Browser, type Page } from "@playwright/test";
import { expectHouseWords, expectLaneRideHome, expectNoOverflow, expectNoOverlap, expectPlainWords, twoFrames, watchCards } from "./helpers";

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
  // In hand play the group code shows on the room page, hidden under the board, and in the board's panel.
  await expect(page.locator(".room-code").first()).toHaveText(/^[A-Z2-9]{6}$/);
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
  // This class goes straight to the shared call. Hand play has its own test below.
  await admin.page.getByRole("button", { name: "Move on to the shared call" }).click();
  await admin.page.getByRole("button", { name: "Press again to end hand play" }).click();
  await expect(admin.page.locator(".step-kicker")).toHaveText("Groups are deciding. 0 groups in, 0 committed.");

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

const board = (page: Page) => page.locator("[data-game]");

/** Plays the active station's turn by the rules, through the keyboard action list that mirrors every click on the line. */
async function playTurn(page: Page): Promise<void> {
  const game = board(page);
  const station = Number(await game.getAttribute("data-active"));
  const round = await game.getAttribute("data-round");
  const act = (kind: string) => page.locator(`[data-action="${kind}"]`).dispatchEvent("click");
  await act("finish");
  await act("start");
  if (station === 3) await act("transfer");
  if (station === 1) {
    // One job for each free card, the rule Station 1 follows.
    let free = Number(await game.getAttribute("data-free"));
    while (free-- > 0) await act("release");
  }
  await act("end");
  // End turn asks again when the rules still call for a step, so a skipped step is always a choice.
  if ((await game.getAttribute("data-active")) === String(station) && (await game.getAttribute("data-round")) === round) await act("end");
}

type Player = { page: Page; stations: number[] };

/** One round of the shared line: each turn waits until the board of the player who runs that station has caught up. */
async function playRound(players: Player[], round: number): Promise<void> {
  for (const station of [3, 2, 1]) {
    const runner = players.find((p) => p.stations.includes(station))!;
    await expect(board(runner.page)).toHaveAttribute("data-round", String(round), { timeout: 15_000 });
    await expect(board(runner.page)).toHaveAttribute("data-active", String(station), { timeout: 15_000 });
    await playTurn(runner.page);
  }
}

test("a class plays the line by hand together, then makes its call", async ({ browser }) => {
  test.setTimeout(600_000);

  // The instructor starts a class with hand play, CONWIP by default, under their own name.
  const admin = await device(browser, 1440, 900, "#/admin");
  await expect(admin.page.getByLabel("CONWIP")).toBeChecked();
  await admin.page.locator("#admin-code").fill(INSTRUCTOR_CODE);
  await admin.page.getByLabel("Your name, as your class will see it in chat").fill("Prof Watson");
  await admin.page.getByRole("button", { name: "Start a class" }).click();
  await expect(admin.page.locator(".step-kicker")).toHaveText("Hand play, CONWIP. 0 groups in.");
  const classCode = (await admin.page.locator(".admin-code").innerText()).trim();

  // Ada starts a group on a laptop and lands on Play's game screen, with the whole line hers for now.
  const ada = await device(browser, 1440, 900, "#/join");
  await join(ada.page, "start", classCode, "Ada");
  await expect(board(ada.page)).toBeVisible();
  const groupCode = (await ada.page.locator(".group-side .room-code").innerText()).trim();
  expect(groupCode).toMatch(/^[A-Z2-9]{6}$/);
  await expect(ada.page.locator("[data-group-hands]")).toHaveText("You run all three stations, so every turn is yours. Teammates who join later take some of them.");
  await expect(ada.page.locator("[data-turn-who]")).toHaveText("Your turn");

  // Bo joins with the group code. Stations are dealt by player count: Ada runs 1 and 2, Bo runs 3.
  const bo = await device(browser, 1440, 900, "#/join");
  await join(bo.page, "join", groupCode, "Bo");
  await expect(board(bo.page)).toBeVisible();
  await expect(bo.page.locator("[data-group-hands]")).toHaveText("You run Station 3. Ada runs Stations 1 and 2. Turns go 3, 2, 1, so watch the line while a teammate plays.");
  await expect(ada.page.locator(".group-member")).toHaveText([/^Ada \(you\)Stations 1 and 2/, /^BoStation 3/], { timeout: 15_000 });
  for (const p of [ada.page, bo.page]) await p.locator("[data-start]").click();

  // Each sees whose turn it is. Bo goes first, at Station 3, and Ada can't move there.
  await expect(bo.page.locator("[data-turn-who]")).toHaveText("Your turn");
  await expect(ada.page.locator("[data-turn-who]")).toHaveText("Bo's turn");
  await expect(ada.page.locator("[data-coach]")).toContainText("Bo is playing Station 3. Watch the line. Your next turn is Station 2.");
  await expect(ada.page.locator('[data-action="finish"]')).toHaveCount(0);
  await expect(ada.page.locator('[data-action="end"]')).toBeDisabled();
  await expect(ada.page.locator(".floor-word.is-mine")).toHaveText(["Station 1: You", "Station 2: You"]);

  // Two full rounds, each on their own stations, ship 1 then 2, the course table's first numbers, on both boards.
  const players: Player[] = [{ page: ada.page, stations: [1, 2] }, { page: bo.page, stations: [3] }];
  await playRound(players, 1);
  for (const p of [ada.page, bo.page]) await expect(board(p)).toHaveAttribute("data-shipped", "1", { timeout: 15_000 });
  await playRound(players, 2);
  for (const p of [ada.page, bo.page]) {
    await expect(board(p)).toHaveAttribute("data-round", "3", { timeout: 15_000 });
    await expect(board(p)).toHaveAttribute("data-shipped", "2");
  }
  // Each sees the other's moves in the panel's news too.
  await expect(ada.page.locator(".group-news")).toContainText("Bo ended Station 3's turn.");
  await expect(bo.page.locator(".group-news")).toContainText("Ada ended round 2.");

  // Bo plays Station 3 in round 3. Ada reloads partway and comes back to the same seat and board.
  await expect(board(bo.page)).toHaveAttribute("data-active", "3");
  await playTurn(bo.page);
  await expect(board(ada.page)).toHaveAttribute("data-active", "2", { timeout: 15_000 });
  const before = { round: await board(ada.page).getAttribute("data-round"), shipped: await board(ada.page).getAttribute("data-shipped"), floor: await board(ada.page).getAttribute("data-floor") };
  await ada.page.reload();
  await ada.page.locator("[data-start]").click();
  await expect(board(ada.page)).toHaveAttribute("data-active", "2", { timeout: 15_000 });
  await expect(ada.page.locator("[data-turn-who]")).toHaveText("Your turn");
  expect({ round: await board(ada.page).getAttribute("data-round"), shipped: await board(ada.page).getAttribute("data-shipped"), floor: await board(ada.page).getAttribute("data-floor") }).toEqual(before);
  await expect(ada.page.locator(".group-side .room-code")).toHaveText(groupCode);

  // Check round works from the shared log: it finds Station 2 still to do.
  await ada.page.locator('[data-tool="check"]').click();
  await expect(ada.page.locator("[data-coach]")).toContainText("Still to do");
  await expect(ada.page.locator("[data-coach]")).toContainText("Station 2 still has work to do. Nothing is wrong yet.");

  // The instructor sees each group's hand play, and posts to its chat under their name.
  await expect(admin.page.locator(".admin-table tbody tr").first()).toContainText("Round 3 of 8, 3 shipped", { timeout: 15_000 });
  await admin.page.locator(".admin-table tbody tr").first().getByRole("button", { name: "Chat" }).click();
  await expect(admin.page.locator(".chat-notice")).toHaveText("Only Group 1 and you can read this chat. They see your messages as Prof Watson.");
  await say(admin.page, "Two minutes left");
  await expect(admin.page.locator(".chat-msg")).toHaveText(["YouTwo minutes left"]);
  await expect(admin.page.locator(".chat-msg.is-instructor")).toHaveCount(0);
  await expect(ada.page.locator(".group-side .chat-msg.is-instructor")).toHaveText("Prof WatsonTwo minutes left", { timeout: 15_000 });
  await admin.page.screenshot({ path: "docs/design_screens/group-admin-hand-play-1440-dark.png", fullPage: true, scale: "css", animations: "disabled" });

  // Ada plays Station 2's turn, and the player board is kept as a screenshot mid round.
  await playTurn(ada.page);
  await expect(board(bo.page)).toHaveAttribute("data-active", "1", { timeout: 15_000 });
  await twoFrames(ada.page);
  await ada.page.screenshot({ path: "docs/design_screens/group-play-1440-dark.png", scale: "css", animations: "disabled" });

  // Bo rewinds to the start of round 3. Ada sees the notice naming him, and both boards go back.
  await bo.page.locator('[data-tool="rewind"]').click();
  await expect(ada.page.locator(".group-news li").first()).toHaveText("Bo rewound to the start of round 3.", { timeout: 15_000 });
  await expect(ada.page.locator(".toast")).toHaveText("Bo rewound to the start of round 3.");
  for (const p of [ada.page, bo.page]) {
    await expect(board(p)).toHaveAttribute("data-round", "3");
    await expect(board(p)).toHaveAttribute("data-active", "3");
    await expect(board(p)).toHaveAttribute("data-shipped", "2");
  }

  // The words follow the house rules, nothing overlaps, and nothing threw.
  for (const screen of [ada, bo]) {
    await expectHouseWords(screen.page);
    await expectNoOverlap(screen.page);
    expect(screen.errors).toEqual([]);
  }

  // The instructor moves the class on. Both land on the shared call, where Ada suggests and Bo commits.
  await admin.page.getByRole("button", { name: "Move on to the shared call" }).click();
  await admin.page.getByRole("button", { name: "Press again to end hand play" }).click();
  for (const p of [ada.page, bo.page]) {
    await expect(board(p)).toHaveCount(0, { timeout: 15_000 });
    await expect(p.locator("h1")).toHaveText("Make your group's call");
    await expect(p.locator(".room-status")).toHaveText("Your instructor moved the class on to the shared call, so hand play is over.");
  }
  // The instructor's message stays in the chat, under their name.
  await expect(bo.page.locator(".chat-msg.is-instructor")).toHaveText("Prof WatsonTwo minutes left");
  await ada.page.locator("label", { hasText: "Cap the floor" }).click();
  await ada.page.locator("#room-shipped").fill("95");
  await ada.page.locator("label", { hasText: "Levels off" }).click();
  await ada.page.locator("#room-floor").fill("10");
  await ada.page.getByRole("button", { name: "Suggest this", exact: true }).click();
  await expect(bo.page.locator(".room-proposal")).toHaveText("Ada suggested 10 cards.", { timeout: 15_000 });
  await bo.page.getByLabel("We agree on why this is our call").check();
  await bo.page.getByRole("button", { name: "Commit 10 cards" }).click();
  await expect(ada.page.locator("h1")).toHaveText("Your group has committed", { timeout: 15_000 });

  // The instructor reveals, and the group's screens open the reveal.
  await expect(admin.page.locator(".admin-table tbody tr td:nth-child(3)")).toHaveText(["Committed"], { timeout: 15_000 });
  await admin.page.getByRole("button", { name: "Reveal every group's call" }).click();
  await admin.page.getByRole("button", { name: "Press again to reveal now" }).click();
  for (const p of [ada.page, bo.page]) await expect(p.locator("h1")).toHaveText(/^(The reveal is in|The plan was)/, { timeout: 15_000 });
  for (const screen of [admin, ada, bo]) expect(screen.errors).toEqual([]);
  await admin.page.getByRole("button", { name: "End session" }).click();
  await admin.page.getByRole("button", { name: "Press again to end it" }).click();
  for (const screen of [admin, ada, bo]) await screen.close();
});

test("a teammate's shipped job's card rides the return lane home on the other screen, and the free count there rises only as it lands", async ({ browser }) => {
  test.setTimeout(300_000);
  const admin = await device(browser, 1440, 900, "#/admin");
  await admin.page.locator("#admin-code").fill(INSTRUCTOR_CODE);
  await admin.page.getByLabel("Your name, as your class will see it in chat").fill("Prof Watson");
  await admin.page.getByRole("button", { name: "Start a class" }).click();
  const classCode = (await admin.page.locator(".admin-code").innerText()).trim();
  const ada = await device(browser, 1440, 900, "#/join");
  await join(ada.page, "start", classCode, "Ada");
  const groupCode = (await ada.page.locator(".group-side .room-code").innerText()).trim();
  const bo = await device(browser, 1440, 900, "#/join");
  await join(bo.page, "join", groupCode, "Bo");
  await expect(ada.page.locator(".group-member")).toHaveText([/^Ada \(you\)/, /^Bo/], { timeout: 15_000 });
  for (const p of [ada.page, bo.page]) await p.locator("[data-start]").click();
  await expect(board(ada.page)).toHaveAttribute("data-active", "3");

  // A ship is two moves in the group's log: the card to the post, then the job to the truck. Ada's
  // screen takes them in two updates whenever its once a second poll falls between them, which once
  // left her card to jump into the post in place. So Bo's job move reaches the server only once Ada's
  // screen has drawn the card leaving the job, and the card must still ride the lane home.
  let split = false;
  await bo.page.route("**/api/action", async (route) => {
    const action = (route.request().postDataJSON() as { action?: { kind?: string; toZone?: string } } | null)?.action;
    if (action?.kind === "move" && action.toZone === "shipped") {
      const left = () => (window as unknown as { cardFrames?: { inAir: number }[] }).cardFrames?.some((f) => f.inAir > 0) ?? false;
      split = await ada.page.waitForFunction(left, undefined, { timeout: 15_000 }).then(
        () => true,
        () => false,
      );
    }
    await route.continue();
  });
  // Every frame on Ada's screen. While the card is on its way, news from the server and a click on a
  // machine both draw her board again: the click is made in her page on the first frame the card is
  // seen on the lane, so it is mid ride however slow the machine.
  await watchCards(ada.page, '[data-select="1"]');
  // Bo plays Station 3 on his own screen and ships the first job. It reaches Ada through the class server.
  await playTurn(bo.page);
  await expectLaneRideHome(ada.page);
  expect(split, "Ada's card left the job before Bo's job move reached the server").toBe(true);
  for (const p of [admin, ada, bo]) await p.close();
});

/** One person on their own phone: a touch screen, held upright or sideways. */
async function phoneDevice(browser: Browser, name: "iPhone 13" | "iPhone 13 landscape", hash: string): Promise<Opened> {
  const { defaultBrowserType, ...device } = devices[name];
  void defaultBrowserType;
  const context = await browser.newContext({ ...device, baseURL: BASE, colorScheme: "dark" });
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto(`/${hash}`);
  return { page, errors, close: () => context.close() };
}

/** No page scroll, and the element sits wholly inside the window. */
async function inWindow(page: Page, selector: string): Promise<void> {
  await noSideScroll(page);
  const box = await page.locator(selector).boundingBox();
  const size = page.viewportSize()!;
  expect(box, selector).not.toBeNull();
  expect(box!.x >= 0 && box!.y >= 0 && box!.x + box!.width <= size.width + 1 && box!.y + box!.height <= size.height + 1, `${selector} inside the window`).toBe(true);
}

test("on phones, the group's board fits, its panel opens as a sheet, and the chat works", async ({ browser }) => {
  test.setTimeout(300_000);
  const admin = await device(browser, 1440, 900, "#/admin");
  await admin.page.locator("#admin-code").fill(INSTRUCTOR_CODE);
  await admin.page.getByLabel("Your name, as your class will see it in chat").fill("Prof Watson");
  await admin.page.getByRole("button", { name: "Start a class" }).click();
  await expect(admin.page.locator(".step-kicker")).toHaveText("Hand play, CONWIP. 0 groups in.");
  const classCode = (await admin.page.locator(".admin-code").innerText()).trim();

  // Ada holds her phone upright, Bo holds his sideways. Ada runs Stations 1 and 2, Bo runs 3.
  const ada = await phoneDevice(browser, "iPhone 13", "#/join");
  await join(ada.page, "start", classCode, "Ada");
  await expect(board(ada.page)).toBeVisible();
  // The panel is folded away on a phone, so its words are read as text rather than as shown.
  const groupCode = ((await ada.page.locator(".group-side .room-code").textContent()) ?? "").trim();
  const bo = await phoneDevice(browser, "iPhone 13 landscape", "#/join");
  await join(bo.page, "join", groupCode, "Bo");
  await expect(board(bo.page)).toBeVisible();
  await expect(ada.page.locator(".group-member")).toHaveCount(2, { timeout: 15_000 });
  for (const p of [ada.page, bo.page]) {
    await inWindow(p, "[data-start]");
    await p.locator("[data-start]").tap();
    await expect(board(p)).toHaveClass(/is-phone/);
  }

  // Whose turn it is stays in view on both phones, and so does End turn.
  await expect(bo.page.locator("[data-turn-who]")).toHaveText("Your turn");
  await expect(ada.page.locator("[data-turn-who]")).toHaveText("Bo's turn");
  for (const p of [ada.page, bo.page]) {
    await inWindow(p, "[data-turn-who]");
    await inWindow(p, '[data-action="end"]');
    await inWindow(p, '[data-tool="group"]');
  }
  await twoFrames(ada.page);
  await ada.page.screenshot({ path: "docs/design_screens/group-play-phone-390x664.png", scale: "css", animations: "disabled" });
  await twoFrames(bo.page);
  await bo.page.screenshot({ path: "docs/design_screens/group-play-phone-750x342.png", scale: "css", animations: "disabled" });

  // Ada opens the group's panel as a sheet over the board while Bo plays. The sheet fills her screen,
  // so when Bo ends his turn, the top of the sheet says it is hers.
  await ada.page.locator('[data-tool="group"]').tap();
  const side = ada.page.locator(".group-side");
  await expect(side).toBeInViewport({ ratio: 0.95 });
  await expect(side.locator(".group-side-close")).toHaveText("Back to the line");
  // Bo plays his turn by tapping End turn on his phone, after the steps.
  await playTurn(bo.page);
  await expect(ada.page.locator("[data-turn-who]")).toHaveText("Your turn", { timeout: 15_000 });
  await expect(side.locator(".group-side-close")).toHaveText("Your turn, back to the line");
  await expect(side.locator(".group-side-close")).toHaveClass(/is-turn/);
  const sheet = await side.boundingBox();
  expect(sheet!.width).toBeGreaterThanOrEqual(ada.page.viewportSize()!.width - 1);
  await expect(side.locator(".group-member.is-playing")).toContainText("Ada");
  await side.locator(".chat-form input").tap();
  await side.locator(".chat-form input").fill("Starting Station 2 now");
  await side.locator(".chat-form").getByRole("button", { name: "Send" }).tap();
  await expect(side.locator(".chat-form input")).toHaveValue("");
  await expect(bo.page.locator(".group-side .chat-msg")).toContainText(["Starting Station 2 now"], { timeout: 15_000 });
  // Bo's panel is folded away, so his Group button carries a dot for the new message.
  await expect(bo.page.locator('[data-tool="group"]')).toHaveClass(/has-unread/);
  await expect(bo.page.locator('[data-tool="group"]')).toHaveAccessibleName(/new messages/);
  await ada.page.screenshot({ path: "docs/design_screens/group-play-phone-sheet-390x664.png", scale: "css", animations: "disabled" });
  // Where the keyboard takes the bottom of the window, the layout stays upright and the chat box in view.
  const upright = ada.page.viewportSize()!;
  await side.locator(".chat-form input").tap();
  await ada.page.setViewportSize({ width: upright.width, height: Math.round(upright.height * 0.55) });
  await expect(board(ada.page)).toHaveClass(/is-portrait/);
  await expect(side.locator(".chat-form input")).toBeInViewport({ ratio: 1 });
  // Whatever the sheet scrolls into view stops below Back to the line, and Playing now stays whole.
  const pad = await side.evaluate((el) => parseFloat(getComputedStyle(el).scrollPaddingTop));
  const head = await side.locator(".group-side-close").evaluate((el) => el.getBoundingClientRect().height);
  expect(pad).toBeGreaterThanOrEqual(head);
  expect(await side.locator(".group-member-now").evaluate((el) => el.scrollWidth <= el.clientWidth && getComputedStyle(el).whiteSpace === "nowrap")).toBe(true);
  await ada.page.setViewportSize(upright);
  await side.locator(".group-side-close").tap();
  await expect(side).not.toBeInViewport();
  await inWindow(ada.page, "[data-turn-who]");

  // Bo opens the sheet sideways too, and it closes again.
  await bo.page.locator('[data-tool="group"]').tap();
  await expect(bo.page.locator(".group-side")).toBeInViewport({ ratio: 0.95 });
  await expect(bo.page.locator(".group-side .chat-msg")).toContainText(["Starting Station 2 now"]);
  await expect(bo.page.locator('[data-tool="group"]')).not.toHaveClass(/has-unread/);
  // Sideways the chat comes first, above the members, and the board behind the sheet dims.
  const chatTop = (await bo.page.locator(".group-side .chat").boundingBox())!.y;
  const membersTop = (await bo.page.locator(".group-side .group-card").boundingBox())!.y;
  expect(chatTop).toBeLessThan(membersTop);
  await expect(bo.page.locator(".group-side .chat-form input")).toBeInViewport();
  await expect.poll(() => board(bo.page).evaluate((el) => getComputedStyle(el, "::after").opacity)).toBe("1");
  await bo.page.screenshot({ path: "docs/design_screens/group-play-phone-sheet-750x342.png", scale: "css", animations: "disabled" });
  await bo.page.locator(".group-side").getByRole("button", { name: "Back to the line" }).tap();
  await expect(bo.page.locator(".group-side")).not.toBeInViewport();

  for (const screen of [ada, bo]) {
    await expectHouseWords(screen.page);
    expect(screen.errors).toEqual([]);
  }
  await admin.page.getByRole("button", { name: "End session" }).click();
  await admin.page.getByRole("button", { name: "Press again to end it" }).click();
  for (const screen of [admin, ada, bo]) await screen.close();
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
