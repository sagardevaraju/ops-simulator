/**
 * Who can see and do what. Each `it` is one promise the server makes, read top to bottom.
 *
 * Runs the real dispatcher on a real libSQL file through tests/helpers/api_harness.ts, with no
 * network. The clock is a plain number, so a test moves time by assigning to it.
 *
 * The commit, reveal, lock and end session routes come with later items. Where a test needs one
 * of those to have happened, it writes the same rows directly and says so.
 */
import { createHash } from "node:crypto";
import type { Scenario } from "../../src/core/types";
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearExpired, countOrphans, handleClear } from "../../api/cron/clear";
import { dispatch } from "../../api/index";
import { requireAdmin, ADMIN_COOKIE } from "../../src/server/auth";
import { ERROR_STATUS, Refusal } from "../../src/server/http";
import { ERROR_MESSAGES, MAX_ACTIONS_PER_GROUP, MAX_GROUP_ROWS_PER_SESSION, MAX_GROUPS_PER_SESSION, POLL_PAGE_ACTIONS, type Joined, type JoinResponse, type PollUpdate, type Revealed } from "../../src/transport/transport";
import { endSession } from "../../src/server/routes/session";
import { HOUR, INSTRUCTOR_CODE, makeHarness, MINUTE, scenario, START_TIME, VERSIONS, type ApiReply, type Harness } from "../helpers/api_harness";

// The error table is read from the spec itself, so the code cannot drift from it unnoticed.
const SPEC_STATUS = new Map<string, number>();
for (const line of readFileSync("docs/data_model.md", "utf8").split("## Error codes")[1]?.split("**Client only")[0]?.split("\n") ?? []) {
  const status = line.match(/^\| (\d{3})\b/)?.[1];
  const codes = line.split("|")[2];
  if (status && codes) for (const m of codes.matchAll(/`(\w+)`/g)) if (m[1]) SPEC_STATUS.set(m[1], Number(status));
}

const codesSeen = new Set<string>();
function expectRefused(reply: ApiReply, code: string): void {
  expect(reply.body).toEqual({ code });
  expect(reply.status).toBe(SPEC_STATUS.get(code));
  codesSeen.add(code);
}

let h: Harness;
beforeEach(async () => {
  h = await makeHarness();
});
afterEach(() => h.close());

// Small steps the tests are written in.

type Session = { sessionId: string; classCode: string; adminToken: string };

async function newSession(settings = scenario()): Promise<Session> {
  const reply = await h.post("session", { token: INSTRUCTOR_CODE, body: { settings } });
  expect(reply.status).toBe(200);
  const body = reply.body as { sessionId: string; classCode: string; adminLink: string };
  return { sessionId: body.sessionId, classCode: body.classCode, adminToken: body.adminLink.split("=")[1] ?? "" };
}

/** Each player joins from their own address unless a test says otherwise, as phones on a class network would not. */
let nextAddress = 0;
async function join(code: string, nickname = "Ada", address = `10.0.${String(Math.floor(nextAddress / 250))}.${String(nextAddress++ % 250)}`): Promise<JoinResponse> {
  const reply = await h.post("join", { address, body: { code, nickname } });
  expect(reply.status).toBe(200);
  return reply.body as unknown as JoinResponse;
}

/** A session with one group holding one player, who holds all three stations. */
async function newGroup(): Promise<{ session: Session; ada: JoinResponse }> {
  const session = await newSession();
  return { session, ada: await join(session.classCode, "Ada") };
}

let nextActionId = 0;
function endTurn(seq: number, overrides: Record<string, unknown> = {}) {
  return {
    kind: "endTurn", station: 3, seq, actionId: `action ${String(nextActionId++)}`, seat: 1, round: 1, hash: 7, flagged: false,
    summary: { round: 1, wip: 7, shipped: seq },
    ...overrides,
  };
}

const send = (token: string, action: unknown, extra: Record<string, unknown> = {}) =>
  h.post("action", { token, body: { action, versions: VERSIONS, ...extra } });

const poll = (token: string, groupId: string, version = 0, seq = 0, chatId = 0) =>
  h.get("poll", { token, query: { groupId, version, seq, chatId } });

async function allRows(): Promise<string> {
  const tables = await h.db.read("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
  const out: Record<string, unknown> = {};
  for (const t of tables) out[String(t["name"])] = await h.db.read(`SELECT * FROM ${String(t["name"])}`);
  return JSON.stringify(out);
}

const setPhase = (sessionId: string, phase: string) => h.db.write("UPDATE sessions SET phase = ? WHERE id = ?", [phase, sessionId]);

/** What the commit route (item 26) will write. */
async function writeCommit(group: Joined, sessionId: string, attempt = 1): Promise<void> {
  await h.db.write("INSERT INTO decisions (group_id, attempt, session_id, method, value, prediction, created_at) VALUES (?, ?, ?, 'conwip', 5, '[1,2]', 0)", [
    group.groupId, attempt, sessionId,
  ]);
}

/** What the reveal route (item 26) will write. */
async function writeReveal(sessionId: string, attempt: number): Promise<void> {
  await h.db.writeAll([
    { sql: "UPDATE sessions SET revealed_attempt = ?, phase = 'revealed' WHERE id = ?", args: [attempt, sessionId] },
    { sql: "UPDATE groups SET version = version + 1 WHERE session_id = ?", args: [sessionId] },
  ]);
}

const seedsOf = async (sessionId: string): Promise<Record<string, number>> =>
  JSON.parse(String((await h.db.read("SELECT attempt_seeds FROM sessions WHERE id = ?", [sessionId]))[0]?.["attempt_seeds"])) as Record<string, number>;

describe("attempt seeds stay on the server", () => {
  it("draws its own seed and does not use one from the scenario", async () => {
    const { sessionId } = await newSession(scenario({ decisionSeed: 22, handPlaySeed: 11 }));
    const seeds = await seedsOf(sessionId);
    expect(Object.keys(seeds)).toEqual(["1"]);
    expect(seeds["1"]).not.toBe(22);
    expect(seeds["1"]).not.toBe(11);
  });

  it("join never returns a seed, and never even reads the column", async () => {
    const session = await newSession();
    const seed = String((await seedsOf(session.sessionId))["1"]);
    h.statements.length = 0;
    const first = await h.post("join", { body: { code: session.classCode, nickname: "Ada" } });
    const second = await h.post("join", { body: { code: (first.body as unknown as JoinResponse).groupCode, nickname: "Bo" } });
    for (const reply of [first, second]) {
      expect(JSON.stringify(reply.body)).not.toContain(seed);
      expect(JSON.stringify(reply.body)).not.toMatch(/attempt_?seed/i);
    }
    expect(h.statements.filter((s) => s.sql.includes("attempt_seeds"))).toEqual([]);
  });

  it("lookup never returns a seed, and never even reads the column", async () => {
    const session = await newSession();
    const { groupCode } = await join(session.classCode);
    const seed = String((await seedsOf(session.sessionId))["1"]);
    h.statements.length = 0;
    for (const code of [session.classCode, groupCode]) {
      const reply = await h.post("lookup", { body: { code } });
      expect(reply.status).toBe(200);
      expect(JSON.stringify(reply.body)).not.toContain(seed);
    }
    expect(h.statements.filter((s) => s.sql.includes("attempt_seeds"))).toEqual([]);
  });

  it("poll gives no seed before the reveal", async () => {
    const { session, ada } = await newGroup();
    const seed = String((await seedsOf(session.sessionId))["1"]);
    h.statements.length = 0;
    const update = (await poll(ada.playerToken, ada.groupId)).body as Extract<PollUpdate, { changed: true }>;
    expect(update.revealed).toBeNull();
    expect(JSON.stringify(update)).not.toContain(seed);
    expect(h.statements.filter((s) => s.sql.includes("attempt_seeds"))).toEqual([]);
  });

  it("after a reveal, carries only the revealed attempt's seed, never a later one", async () => {
    const { session, ada } = await newGroup();
    // Attempt 2 has started, as startNextAttempt (item 32) will do, but only attempt 1 is revealed.
    await h.db.write("UPDATE sessions SET attempt_seeds = ?, attempt = 2 WHERE id = ?", [JSON.stringify({ "1": 3_141_592_653, "2": 2_718_281_828 }), session.sessionId]);
    await writeReveal(session.sessionId, 1);

    const reply = await poll(ada.playerToken, ada.groupId);
    const revealed = (reply.body as { revealed: Revealed }).revealed;
    expect(revealed.attempt).toBe(1);
    expect(revealed.attemptSeed).toBe(3_141_592_653);
    expect(JSON.stringify(reply.body)).not.toContain("2718281828");
  });
});

describe("decisions stay hidden until the reveal", () => {
  it("another group's poll shows nothing of a commit, and shows it after the reveal", async () => {
    const session = await newSession();
    const ada = await join(session.classCode, "Ada");
    const bo = await join(session.classCode, "Bo");
    await writeCommit(ada, session.sessionId);

    const before = (await poll(bo.playerToken, bo.groupId)).body as Extract<PollUpdate, { changed: true }>;
    expect(before.revealed).toBeNull();
    expect(JSON.stringify(before)).not.toContain("conwip");

    await writeReveal(session.sessionId, 1);
    const after = (await poll(bo.playerToken, bo.groupId)).body as Extract<PollUpdate, { changed: true }>;
    expect(after.revealed?.decisions).toEqual([{ groupNumber: 1, method: "conwip", value: 5, prediction: [1, 2] }]);
  });
});

describe("tokens are stored hashed", () => {
  it("no raw player or admin token sits anywhere in the database", async () => {
    const { session, ada } = await newGroup();
    const dump = await allRows();
    expect(ada.playerToken.length).toBeGreaterThanOrEqual(22); // At least 128 random bits in base64url.
    expect(dump).not.toContain(ada.playerToken);
    expect(dump).not.toContain(session.adminToken);
    expect(dump).toContain(createHash("sha256").update(ada.playerToken).digest("hex"));
    expect(dump).toContain(createHash("sha256").update(session.adminToken).digest("hex"));
  });

  it("the instructor code is not stored either", async () => {
    await newGroup();
    expect(await allRows()).not.toContain(INSTRUCTOR_CODE);
  });
});

describe("a poll never writes", () => {
  it("an unchanged poll is one read and changes no row", async () => {
    const { ada } = await newGroup();
    const before = await allRows();
    h.statements.length = 0;
    const reply = await poll(ada.playerToken, ada.groupId, ada.version);
    expect(reply.body).toEqual({ changed: false });
    expect(h.statements).toHaveLength(1);
    expect(h.statements[0]?.kind).toBe("read");
    expect(await allRows()).toBe(before);
  });

  it("a changed poll only reads and changes no row", async () => {
    const { ada } = await newGroup();
    await send(ada.playerToken, endTurn(1));
    const before = await allRows();
    h.statements.length = 0;
    const reply = await poll(ada.playerToken, ada.groupId);
    expect((reply.body as { changed: boolean }).changed).toBe(true);
    expect(h.statements.every((s) => s.kind === "read" && /^\s*SELECT/i.test(s.sql))).toBe(true);
    expect(await allRows()).toBe(before);
  });

  it("an admin poll only reads and changes no row", async () => {
    const { session, ada } = await newGroup();
    const before = await allRows();
    h.statements.length = 0;
    const reply = await h.get("poll", { adminCookie: session.adminToken, query: { groupId: ada.groupId, version: 0, seq: 0, chatId: 0 } });
    expect(reply.status).toBe(200);
    expect(h.statements.every((s) => s.kind === "read")).toBe(true);
    expect(await allRows()).toBe(before);
  });

  it("does not bump activity, so a forgotten tab cannot keep data alive", async () => {
    const { session, ada } = await newGroup();
    h.time.now += 10 * MINUTE;
    await poll(ada.playerToken, ada.groupId);
    const row = (await h.db.read("SELECT last_activity_at FROM sessions WHERE id = ?", [session.sessionId]))[0];
    expect(row?.["last_activity_at"]).toBe(0);
  });

  it("the polled statement finds its rows through indexes, with no table scan", async () => {
    const { ada } = await newGroup();
    h.statements.length = 0;
    await poll(ada.playerToken, ada.groupId, ada.version);
    const plan = await h.db.read(`EXPLAIN QUERY PLAN ${h.statements[0]?.sql ?? ""}`, ["x"]);
    const steps = plan.map((p) => String(p["detail"]));
    expect(steps).toHaveLength(3);
    for (const step of steps) expect(step).toMatch(/^SEARCH .* USING (UNIQUE )?(COVERING )?INDEX /);
  });
});

describe("the action log", () => {
  it("numbers actions in order and returns the group's new version", async () => {
    const { ada } = await newGroup();
    const first = await send(ada.playerToken, endTurn(1));
    expect(first.body).toEqual({ seq: 1, version: ada.version + 1 });
    const second = await send(ada.playerToken, endTurn(2));
    expect(second.body).toEqual({ seq: 2, version: ada.version + 2 });
  });

  it("a repeated action id returns the original sequence number and logs nothing twice", async () => {
    const { ada } = await newGroup();
    const action = endTurn(1);
    await send(ada.playerToken, action);
    await send(ada.playerToken, endTurn(2));
    const retry = await send(ada.playerToken, action);
    expect(retry.body).toEqual({ seq: 1, version: ada.version + 2 });
    expect(await h.db.read("SELECT seq FROM actions WHERE group_id = ?", [ada.groupId])).toHaveLength(2);
  });

  it("a retry still gets its original answer after the session has ended", async () => {
    const { session, ada } = await newGroup();
    const action = endTurn(1);
    await send(ada.playerToken, action);
    await endSession(h.db, session.sessionId, h.time.now);
    expect((await send(ada.playerToken, action)).status).toBe(200);
  });

  it("the wrong sequence number is a conflict, and the log does not change", async () => {
    const { ada } = await newGroup();
    await send(ada.playerToken, endTurn(1));
    expectRefused(await send(ada.playerToken, endTurn(1)), "sequence_conflict");
    expectRefused(await send(ada.playerToken, endTurn(5)), "sequence_conflict");
    expect(await h.db.read("SELECT seq FROM actions WHERE group_id = ?", [ada.groupId])).toHaveLength(1);
  });

  it("the same action id can be used by two different groups", async () => {
    const session = await newSession();
    const ada = await join(session.classCode, "Ada");
    const bo = await join(session.classCode, "Bo");
    const action = endTurn(1);
    expect((await send(ada.playerToken, action)).status).toBe(200);
    expect((await send(bo.playerToken, action)).status).toBe(200);
  });

  it("two teammates racing for one sequence number: one wins and one gets a conflict", async () => {
    const session = await newSession();
    const ada = await join(session.classCode, "Ada");
    const bo = await join(ada.groupCode, "Bo");
    const replies = await Promise.all([
      send(ada.playerToken, endTurn(1, { seat: 1, kind: "checkRound" })),
      send(bo.playerToken, endTurn(1, { seat: 2, kind: "checkRound" })),
    ]);
    expect(replies.map((r) => r.status).sort()).toEqual([200, 409]);
    expect(await h.db.read("SELECT seq FROM actions WHERE group_id = ?", [ada.groupId])).toHaveLength(1);
  });

  it("a client cannot write the server's committed marker", async () => {
    const { ada } = await newGroup();
    expectRefused(await send(ada.playerToken, endTurn(1, { kind: "committed", attempt: 1 })), "invalid_request");
  });

  it("negative or malformed numbers are refused", async () => {
    const { ada } = await newGroup();
    expectRefused(await send(ada.playerToken, endTurn(1, { summary: { round: 1, wip: -1, shipped: 0 } })), "invalid_request");
    expectRefused(await send(ada.playerToken, endTurn(1, { hash: 1.5 })), "invalid_request");
    expectRefused(await h.post("action", { token: ada.playerToken, rawBody: "not json" }), "invalid_request");
  });

  it("keeps no names, and stores only the fields it knows", async () => {
    const { ada } = await newGroup();
    await send(ada.playerToken, endTurn(1, { sneaky: "extra field", nickname: "Ada" }));
    const row = (await h.db.read("SELECT payload FROM actions WHERE group_id = ?", [ada.groupId]))[0];
    expect(JSON.parse(String(row?.["payload"]))).toEqual({ kind: "endTurn", station: 3, seat: 1, round: 1 });
  });
});

describe("activity and the session version", () => {
  const sessionRow = async (id: string) =>
    (await h.db.read("SELECT version, last_activity_at FROM sessions WHERE id = ?", [id]))[0] as unknown as { version: number; last_activity_at: number };

  it("an action bumps activity at most every 5 seconds", async () => {
    const { session, ada } = await newGroup();
    await send(ada.playerToken, endTurn(1));
    expect((await sessionRow(session.sessionId)).last_activity_at).toBe(START_TIME);
    h.time.now += 4_999;
    await send(ada.playerToken, endTurn(2));
    expect((await sessionRow(session.sessionId)).last_activity_at).toBe(START_TIME);
    h.time.now += 1;
    await send(ada.playerToken, endTurn(3));
    expect((await sessionRow(session.sessionId)).last_activity_at).toBe(START_TIME + 5_000);
  });

  it("the session version moves on every changed summary, with no throttle, and not on an unchanged one", async () => {
    const { session, ada } = await newGroup();
    const summary = { round: 1, wip: 7, shipped: 0 };
    await send(ada.playerToken, endTurn(1, { summary }));
    const after = (await sessionRow(session.sessionId)).version;
    await send(ada.playerToken, endTurn(2, { summary }));
    expect((await sessionRow(session.sessionId)).version).toBe(after);
    await send(ada.playerToken, endTurn(3, { summary: { ...summary, shipped: 1 } }));
    await send(ada.playerToken, endTurn(4, { summary: { ...summary, shipped: 2 } }));
    expect((await sessionRow(session.sessionId)).version).toBe(after + 2);
  });

  it("a join and a leave always move the session version", async () => {
    const { session, ada } = await newGroup();
    const start = (await sessionRow(session.sessionId)).version;
    const bo = await join(ada.groupCode, "Bo");
    expect((await sessionRow(session.sessionId)).version).toBe(start + 1);
    await h.post("leave", { token: bo.playerToken });
    expect((await sessionRow(session.sessionId)).version).toBe(start + 2);
  });
});

describe("group checks", () => {
  it("a player cannot read another group's board or chat", async () => {
    const session = await newSession();
    const ada = await join(session.classCode, "Ada");
    const bo = await join(session.classCode, "Bo");
    await send(bo.playerToken, endTurn(1));
    await h.db.write("INSERT INTO chat_messages (group_id, member_id, text, created_at) VALUES (?, NULL, 'secret plan', 0)", [bo.groupId]);

    expectRefused(await poll(ada.playerToken, bo.groupId), "wrong_group");
    // And Ada's own poll holds nothing from Bo's group.
    const own = await poll(ada.playerToken, ada.groupId);
    expect(JSON.stringify(own.body)).not.toContain("secret plan");
    expect((own.body as { actions: unknown[] }).actions).toEqual([]);
  });

  it("an action that names another group is refused, not rerouted", async () => {
    const session = await newSession();
    const ada = await join(session.classCode, "Ada");
    const bo = await join(session.classCode, "Bo");
    expectRefused(await send(ada.playerToken, endTurn(1), { groupId: bo.groupId }), "wrong_group");
    expect(await h.db.read("SELECT seq FROM actions WHERE group_id IN (?, ?)", [ada.groupId, bo.groupId])).toEqual([]);
  });

  it("an admin can read a group in their own session, not one in another session", async () => {
    const first = await newGroup();
    const second = await newGroup();
    const query = (groupId: string) => ({ groupId, version: 0, seq: 0, chatId: 0 });
    const own = await h.get("poll", { adminCookie: first.session.adminToken, query: query(first.ada.groupId) });
    expect(own.status).toBe(200);
    expectRefused(await h.get("poll", { adminCookie: first.session.adminToken, query: query(second.ada.groupId) }), "wrong_group");
    expectRefused(await h.get("poll", { adminCookie: "not a token", query: query(first.ada.groupId) }), "invalid_admin_token");
  });

  it("no credential gets missing_token, and an unknown one gets invalid_token", async () => {
    const { ada } = await newGroup();
    expectRefused(await h.get("poll", { query: { groupId: ada.groupId, version: 0, seq: 0, chatId: 0 } }), "missing_token");
    expectRefused(await poll("made up token", ada.groupId), "invalid_token");
    expectRefused(await send("made up token", endTurn(1)), "invalid_token");
  });
});

describe("seat checks", () => {
  it("deals stations by player count: 1 has all three, 2 split 1 and 2 from 3, 3 take one each", async () => {
    const { ada } = await newGroup();
    expect(ada.stations).toEqual([1, 2, 3]);
    const bo = await join(ada.groupCode, "Bo");
    expect(bo.stations).toEqual([3]);
    const seen = (await poll(ada.playerToken, ada.groupId)).body as { members: unknown[] };
    expect(seen.members).toEqual([
      { seat: 1, nickname: "Ada", stations: [1, 2] },
      { seat: 2, nickname: "Bo", stations: [3] },
    ]);
    const cy = await join(ada.groupCode, "Cy");
    expect(cy.stations).toEqual([3]);
    expect(((await poll(ada.playerToken, ada.groupId)).body as { members: { stations: number[] }[] }).members.map((m) => m.stations)).toEqual([[1], [2], [3]]);
  });

  it("a player cannot act for a station they do not hold", async () => {
    const { ada } = await newGroup();
    const bo = await join(ada.groupCode, "Bo"); // Ada now holds 1 and 2, Bo holds 3.
    expectRefused(await send(ada.playerToken, endTurn(1, { station: 3 })), "wrong_seat");
    expectRefused(await send(bo.playerToken, endTurn(1, { seat: 2, station: 1 })), "wrong_seat");
    expect((await send(bo.playerToken, endTurn(1, { seat: 2, station: 3 }))).status).toBe(200);
  });

  it("a release counts as Station 1's action", async () => {
    const { ada } = await newGroup();
    const bo = await join(ada.groupCode, "Bo");
    expectRefused(await send(bo.playerToken, endTurn(1, { seat: 2, kind: "release", count: 1 })), "wrong_seat");
    expect((await send(ada.playerToken, endTurn(1, { kind: "release", count: 1 }))).status).toBe(200);
  });

  it("a player cannot claim another seat, since the seat comes from the token", async () => {
    const { ada } = await newGroup();
    expectRefused(await send(ada.playerToken, endTurn(1, { seat: 2 })), "wrong_seat");
  });

  it("any member can rewind or check the round", async () => {
    const { ada } = await newGroup();
    const bo = await join(ada.groupCode, "Bo");
    expect((await send(bo.playerToken, endTurn(1, { seat: 2, kind: "checkRound" }))).status).toBe(200);
    expect((await send(bo.playerToken, endTurn(2, { seat: 2, kind: "rewind", toRound: 1 }))).status).toBe(200);
  });
});

describe("joining: capacity and locks", () => {
  it("a class code always starts a new group, and a group code joins that group", async () => {
    const session = await newSession();
    const ada = await join(session.classCode, "Ada");
    const bo = await join(session.classCode, "Bo");
    const cy = await join(ada.groupCode, "Cy");
    expect([ada.groupNumber, bo.groupNumber]).toEqual([1, 2]);
    expect(bo.groupId).not.toBe(ada.groupId);
    expect(cy.groupId).toBe(ada.groupId);
  });

  it("a fourth player is refused, and a freed seat can be taken", async () => {
    const { ada } = await newGroup();
    const bo = await join(ada.groupCode, "Bo");
    await join(ada.groupCode, "Cy");
    expectRefused(await h.post("join", { body: { code: ada.groupCode, nickname: "Di" } }), "group_full");

    await h.post("leave", { token: bo.playerToken });
    const di = await join(ada.groupCode, "Di");
    expect(di.seat).toBe(2);
  });

  it(`a class code refuses a new group past ${String(MAX_GROUPS_PER_SESSION)} groups with a player in them`, async () => {
    const session = await newSession();
    for (let i = 0; i < MAX_GROUPS_PER_SESSION; i++) await join(session.classCode, `P${String(i)}`);
    expectRefused(await h.post("join", { body: { code: session.classCode, nickname: "Late" } }), "session_full");
    const count = await h.db.read("SELECT COUNT(*) AS n FROM groups WHERE session_id = ?", [session.sessionId]);
    expect(count[0]?.["n"]).toBe(MAX_GROUPS_PER_SESSION);
  });

  it("a group everyone left stops counting toward the 30, and is never handed to a newcomer", async () => {
    const session = await newSession();
    const players: JoinResponse[] = [];
    for (let i = 0; i < MAX_GROUPS_PER_SESSION; i++) players.push(await join(session.classCode, `P${String(i)}`));
    await h.post("leave", { token: players[4]?.playerToken });
    const late = await join(session.classCode, "Late");
    expect(late.groupId).not.toBe(players[4]?.groupId);
    expect(late.groupNumber).toBe(MAX_GROUPS_PER_SESSION + 1);
  });

  it("a group that was played in is never handed to strangers, but stops counting once everyone has left", async () => {
    const session = await newSession();
    const players: JoinResponse[] = [];
    for (let i = 0; i < MAX_GROUPS_PER_SESSION; i++) players.push(await join(session.classCode, `P${String(i)}`));
    const played = players[2];
    if (!played) throw new Error("no player");
    await send(played.playerToken, endTurn(1));
    await h.post("leave", { token: played.playerToken });
    const late = await join(session.classCode, "Late");
    expect(late.groupId).not.toBe(played.groupId);
    expect(late.groupNumber).toBe(MAX_GROUPS_PER_SESSION + 1);
  });

  it("joining an emptied group by its code brings it back into the 30, so the cap applies there too", async () => {
    const session = await newSession();
    const players: JoinResponse[] = [];
    for (let i = 0; i < MAX_GROUPS_PER_SESSION; i++) players.push(await join(session.classCode, `P${String(i)}`));
    const gone = players[7];
    if (!gone) throw new Error("no player");
    await h.post("leave", { token: gone.playerToken });
    await join(session.classCode, "Takes the freed place");
    expectRefused(await h.post("join", { body: { code: gone.groupCode, nickname: "Back" } }), "session_full");
    // A current member's own reload still gets through.
    const stay = players[8];
    const reload = await h.post("join", { body: { code: stay?.groupCode, nickname: "P8", playerToken: stay?.playerToken } });
    expect(reload.status).toBe(200);
  });

  it("an emptied group rejoined just as a new group starts elsewhere still keeps the 30", async () => {
    const session = await newSession();
    const players: JoinResponse[] = [];
    for (let i = 0; i < MAX_GROUPS_PER_SESSION; i++) players.push(await join(session.classCode, `P${String(i)}`));
    const gone = players[3];
    await h.post("leave", { token: gone?.playerToken });
    // The rejoin reads 29 groups with players, then a new group starts before its write.
    h.beforeNextBatch(async () => void (await h.post("join", { address: "198.18.1.1", body: { code: session.classCode, nickname: "New" } })));
    expectRefused(await h.post("join", { address: "198.18.1.2", body: { code: gone?.groupCode, nickname: "Back" } }), "session_full");
    const active = await h.db.read("SELECT COUNT(DISTINCT group_id) AS n FROM members WHERE left_at IS NULL");
    expect(active[0]?.["n"]).toBe(MAX_GROUPS_PER_SESSION);
  });

  it("many joining at once still stop at the limits, with no seat or number given twice", async () => {
    const session = await newSession();
    const attempts = Array.from({ length: MAX_GROUPS_PER_SESSION + 5 }, (_, i) => h.post("join", { address: `10.7.0.${String(i)}`, body: { code: session.classCode, nickname: `P${String(i)}` } }));
    const statuses = (await Promise.all(attempts)).map((r) => r.status);
    expect(statuses.filter((s) => s === 200)).toHaveLength(MAX_GROUPS_PER_SESSION);
    const numbers = await h.db.read("SELECT DISTINCT number FROM groups");
    expect(numbers).toHaveLength(MAX_GROUPS_PER_SESSION);

    const first = (await h.db.read("SELECT group_code, id FROM groups WHERE number = 1"))[0];
    const seats = await Promise.all(Array.from({ length: 5 }, (_, i) => h.post("join", { body: { code: first?.["group_code"], nickname: `S${String(i)}` } })));
    expect(seats.filter((r) => r.status === 200)).toHaveLength(2);
    const taken = await h.db.read("SELECT seat FROM members WHERE group_id = ? ORDER BY seat", [String(first?.["id"])]);
    expect(taken.map((m) => m["seat"])).toEqual([1, 2, 3]);
  });

  it("a refused new group leaves no stray member or code", async () => {
    const session = await newSession();
    for (let i = 0; i < MAX_GROUPS_PER_SESSION; i++) await join(session.classCode, `P${String(i)}`);
    const before = await allRows();
    await h.post("join", { body: { code: session.classCode, nickname: "Late" } });
    expect(await allRows()).toBe(before);
  });

  it("a locked group refuses new players, and its members keep playing", async () => {
    const { ada } = await newGroup();
    await h.db.write("UPDATE groups SET locked = 1 WHERE id = ?", [ada.groupId]); // As admin/manage lock (item 32) will.
    expectRefused(await h.post("join", { body: { code: ada.groupCode, nickname: "Bo" } }), "group_locked");
    expect((await send(ada.playerToken, endTurn(1))).status).toBe(200);
  });

  it("a scenario code never joins a group", async () => {
    await h.db.writeAll([
      { sql: "INSERT INTO scenarios (code, settings, versions, keep, created_at, expires_at) VALUES ('SCENA2', ?, '{}', 1, 0, NULL)", args: [JSON.stringify(scenario())] },
      { sql: "INSERT INTO codes (code, kind, target_id, expires_at) VALUES ('SCENA2', 'scenario', 'SCENA2', NULL)" },
    ]);
    expectRefused(await h.post("join", { body: { code: "SCENA2", nickname: "Ada" } }), "code_not_active");
  });

  it("a blank or overlong nickname is refused", async () => {
    const session = await newSession();
    expectRefused(await h.post("join", { body: { code: session.classCode, nickname: "   " } }), "invalid_request");
    expectRefused(await h.post("join", { body: { code: session.classCode, nickname: "x".repeat(25) } }), "invalid_request");
  });

  it("a client on the wrong version is refused before it takes a seat", async () => {
    const session = await newSession();
    const reply = await h.post("join", { body: { code: session.classCode, nickname: "Ada", versions: { ...VERSIONS, engine: 2 } } });
    expectRefused(reply, "wrong_version");
    expect(await h.db.read("SELECT id FROM members")).toEqual([]);
  });
});

describe("versions are pinned per session", () => {
  it("an action from a client on another version is refused", async () => {
    const { ada } = await newGroup();
    expectRefused(await h.post("action", { token: ada.playerToken, body: { action: endTurn(1), versions: { ...VERSIONS, plant: 9 } } }), "wrong_version");
    expectRefused(await h.post("action", { token: ada.playerToken, body: { action: endTurn(1) } }), "wrong_version");
  });
});

describe("phases and commits", () => {
  it("hand play stops at the decision, and a propose waits for it", async () => {
    const { session, ada } = await newGroup();
    const propose = { kind: "propose", method: "conwip", value: 5, prediction: [80, 1, 3] };
    expectRefused(await send(ada.playerToken, endTurn(1, propose)), "not_in_this_phase");
    await setPhase(session.sessionId, "decision");
    expectRefused(await send(ada.playerToken, endTurn(1)), "not_in_this_phase");
    expect((await send(ada.playerToken, endTurn(1, propose))).status).toBe(200);
  });

  it("a session with no guided rounds starts at the decision", async () => {
    const session = await newSession(scenario({ guidedRounds: 0 }));
    expect((await join(session.classCode)).phase).toBe("decision");
  });

  it("no rewind after a commit, and no second propose", async () => {
    const { session, ada } = await newGroup();
    await setPhase(session.sessionId, "decision");
    expect((await send(ada.playerToken, endTurn(1, { kind: "rewind", toRound: 1 }))).status).toBe(200);
    await writeCommit(ada, session.sessionId);
    expectRefused(await send(ada.playerToken, endTurn(2, { kind: "rewind", toRound: 1 })), "rewind_after_commit");
    expectRefused(await send(ada.playerToken, endTurn(2, { kind: "propose", method: "conwip", value: 5, prediction: [] })), "already_committed");
  });

  it("the next attempt allows a rewind again", async () => {
    const { session, ada } = await newGroup();
    await setPhase(session.sessionId, "decision");
    await writeCommit(ada, session.sessionId, 1);
    await h.db.write("UPDATE sessions SET attempt = 2 WHERE id = ?", [session.sessionId]);
    expect((await send(ada.playerToken, endTurn(1, { kind: "rewind", toRound: 1 }))).status).toBe(200);
  });
});

describe("creating a session", () => {
  const create = (token?: string, body: unknown = { settings: scenario() }) => h.post("session", { token, body });

  it("needs the instructor code", async () => {
    expectRefused(await create(undefined), "missing_token");
    expectRefused(await create("a wrong guess"), "invalid_instructor_code");
    expect((await create(INSTRUCTOR_CODE)).status).toBe(200);
  });

  it("an empty server setting matches nothing, so it fails closed", async () => {
    h.close();
    h = await makeHarness({ instructorCode: "" });
    expectRefused(await h.post("session", { token: "anything", body: { settings: scenario() } }), "invalid_instructor_code");
  });

  it("refuses when rooms are off, and spends no session", async () => {
    await h.db.write("UPDATE settings SET rooms_on = 0");
    expectRefused(await create(INSTRUCTOR_CODE), "rooms_off");
    await h.db.write("UPDATE settings SET rooms_on = 1");
    const row = (await h.db.read("SELECT session_count FROM settings"))[0];
    expect(row?.["session_count"]).toBe(0);
  });

  it("has no monthly cap, and counts afresh each month", async () => {
    for (let i = 0; i < 4; i++) expect((await create(INSTRUCTOR_CODE)).status).toBe(200);
    expect((await h.db.read("SELECT session_count FROM settings"))[0]?.["session_count"]).toBe(4);
    h.time.now += 31 * 24 * HOUR;
    expect((await create(INSTRUCTOR_CODE)).status).toBe(200);
    expect((await h.db.read("SELECT session_count FROM settings"))[0]?.["session_count"]).toBe(1);
  });

  it("refuses settings that fail the validator, and spends no session", async () => {
    expectRefused(await create(INSTRUCTOR_CODE, { settings: scenario({ lineLength: 11 }) }), "invalid_settings");
    const noDecision: Partial<Scenario> = scenario();
    delete noDecision.decision;
    expectRefused(await create(INSTRUCTOR_CODE, { settings: noDecision }), "invalid_settings");
    expectRefused(await create(INSTRUCTOR_CODE, { settings: { schema: 1 } }), "invalid_settings");
    expectRefused(await create(INSTRUCTOR_CODE, { settings: scenario({ warmUp: 200 }) }), "invalid_settings");
    expect((await h.db.read("SELECT session_count FROM settings"))[0]?.["session_count"]).toBe(0);
  });

  it("a room plays by hand, so it needs exactly 3 stations", async () => {
    const five = scenario({ lineLength: 5, stations: [1, 2, 3, 4, 5].map(() => ({ successPpm: 800_000, k: 1, breakdownStartPpm: 0, breakdownLengthRounds: 0 })) });
    expectRefused(await create(INSTRUCTOR_CODE, { settings: five }), "invalid_settings");
  });

  it("a create that fails after its checks spends no session", async () => {
    h.close();
    h = await makeHarness({ newCode: () => "SAME22" });
    expect((await create(INSTRUCTOR_CODE)).status).toBe(200);
    // Every later class code collides, so this create fails after passing every check.
    expect((await create(INSTRUCTOR_CODE)).status).toBe(500);
    expect((await h.db.read("SELECT session_count FROM settings"))[0]?.["session_count"]).toBe(1);
  });

  it("needs exactly one of a scenario code or settings", async () => {
    expectRefused(await create(INSTRUCTOR_CODE, {}), "invalid_request");
    expectRefused(await create(INSTRUCTOR_CODE, { settings: scenario(), scenarioCode: "SCENA2" }), "invalid_request");
  });

  it("copies a scenario code's settings, and refuses a code that is not active", async () => {
    expectRefused(await create(INSTRUCTOR_CODE, { scenarioCode: "NAPE22" }), "code_not_active");
    await h.db.writeAll([
      { sql: "INSERT INTO scenarios (code, settings, versions, keep, created_at, expires_at) VALUES ('SCENA2', ?, '{}', 1, 0, NULL)", args: [JSON.stringify(scenario({ label: "From a code" }))] },
      { sql: "INSERT INTO codes (code, kind, target_id, expires_at) VALUES ('SCENA2', 'scenario', 'SCENA2', NULL)" },
    ]);
    const reply = await create(INSTRUCTOR_CODE, { scenarioCode: "SCENA2" });
    expect(reply.status).toBe(200);
    const joined = await join(String(reply.body["classCode"]));
    expect(joined.scenario.label).toBe("From a code");
  });

  it("gets a fresh class code when the first one collides", async () => {
    const codes = ["SAME22", "SAME22", "THEN22", "GRPA22"];
    h.close();
    h = await makeHarness({ newCode: () => codes.shift() ?? "SPARE2" });
    await h.post("session", { token: INSTRUCTOR_CODE, body: { settings: scenario() } });
    const second = await h.post("session", { token: INSTRUCTOR_CODE, body: { settings: scenario() } });
    expect(second.body["classCode"]).toBe("THEN22");
  });
});

describe("expiry is checked on every read", () => {
  /** Monday's session expires at 3 AM Central on Tuesday, which is 09:00 UTC. */
  const EXPIRY = Date.UTC(2026, 10, 3, 9);

  it("past its expiry, a token, a class code and a group code all stop working, even with the rows still there", async () => {
    const { session, ada } = await newGroup();
    h.time.now = EXPIRY;
    expectRefused(await poll(ada.playerToken, ada.groupId), "token_expired");
    expectRefused(await send(ada.playerToken, endTurn(1)), "token_expired");
    expectRefused(await h.post("leave", { token: ada.playerToken }), "token_expired");
    expectRefused(await h.post("lookup", { body: { code: session.classCode } }), "code_not_active");
    expectRefused(await h.post("join", { body: { code: ada.groupCode, nickname: "Bo" } }), "code_not_active");
    expect((await h.db.read("SELECT id FROM members"))).toHaveLength(1);
  });

  it("just before its expiry, a token still works", async () => {
    const { ada } = await newGroup();
    h.time.now = EXPIRY - 1;
    expect((await poll(ada.playerToken, ada.groupId)).status).toBe(200);
  });

  it("a session active in its last hour is treated as extended, even before the nightly job", async () => {
    h.time.now = EXPIRY - 80 * MINUTE; // Made at 1:40 AM, so it can still play at 2:30.
    const { ada } = await newGroup();
    h.time.now = EXPIRY - 30 * MINUTE;
    await send(ada.playerToken, endTurn(1));
    h.time.now = EXPIRY + HOUR;
    expect((await poll(ada.playerToken, ada.groupId)).status).toBe(200);
  });

  it("a session's whole life is bounded from creation, however active it stays", async () => {
    const { session, ada } = await newGroup();
    // Activity just before every 3 AM, as one action a night would give, written directly since play is over by then.
    const nights = [Date.UTC(2026, 10, 3, 9), Date.UTC(2026, 10, 4, 9), Date.UTC(2026, 10, 5, 9), Date.UTC(2026, 10, 6, 9)];
    for (const night of nights) await h.db.write("UPDATE sessions SET last_activity_at = ? WHERE id = ?", [night - MINUTE, session.sessionId]);
    h.time.now = Date.UTC(2026, 10, 5, 9) - 1; // Third 3 AM after creation, minus a moment.
    expect((await poll(ada.playerToken, ada.groupId)).status).toBe(200);
    h.time.now = Date.UTC(2026, 10, 5, 9);
    expectRefused(await poll(ada.playerToken, ada.groupId), "token_expired");
  });

  it("activity before the last hour earns no extension", async () => {
    h.time.now = EXPIRY - 2 * HOUR - 10 * MINUTE;
    const { ada } = await newGroup();
    h.time.now = EXPIRY - 2 * HOUR;
    await send(ada.playerToken, endTurn(1));
    h.time.now = EXPIRY;
    expectRefused(await send(ada.playerToken, endTurn(2)), "token_expired");
  });

  it("creating a session close to 3 AM is not activity and earns no extension", async () => {
    h.time.now = EXPIRY - 10 * MINUTE;
    const { ada } = await newGroup();
    h.time.now = EXPIRY;
    expectRefused(await send(ada.playerToken, endTurn(1)), "token_expired");
  });

  it("an expired scenario code is not active, and a kept one always is", async () => {
    await h.db.writeAll([
      { sql: "INSERT INTO scenarios (code, settings, versions, keep, created_at, expires_at) VALUES ('AGED22', ?, '{}', 0, 0, ?)", args: [JSON.stringify(scenario()), START_TIME] },
      { sql: "INSERT INTO codes (code, kind, target_id, expires_at) VALUES ('AGED22', 'scenario', 'AGED22', ?)", args: [START_TIME] },
      { sql: "INSERT INTO scenarios (code, settings, versions, keep, created_at, expires_at) VALUES ('KEPT22', ?, '{}', 1, 0, NULL)", args: [JSON.stringify(scenario())] },
      { sql: "INSERT INTO codes (code, kind, target_id, expires_at) VALUES ('KEPT22', 'scenario', 'KEPT22', NULL)" },
    ]);
    expectRefused(await h.post("lookup", { body: { code: "AGED22" } }), "code_not_active");
    const kept = await h.post("lookup", { body: { code: "KEPT22" } });
    expect(kept.body["kind"]).toBe("scenario");
    expect(kept.body["settings"]).toEqual(scenario());
  });

  it("past 90 minutes play stops: actions and joins are refused alike", async () => {
    const { session, ada } = await newGroup();
    h.time.now = START_TIME + 90 * MINUTE - 1;
    expect((await send(ada.playerToken, endTurn(1))).status).toBe(200);
    h.time.now = START_TIME + 90 * MINUTE;
    expectRefused(await send(ada.playerToken, endTurn(2)), "session_ended");
    expectRefused(await h.post("join", { body: { code: session.classCode, nickname: "Late" } }), "session_ended");
    expectRefused(await h.post("join", { body: { code: ada.groupCode, nickname: "Late" } }), "session_ended");
  });

  it("past 90 minutes a poll still answers, so a late reveal reaches everyone", async () => {
    const { session, ada } = await newGroup();
    h.time.now = START_TIME + 3 * HOUR;
    await writeReveal(session.sessionId, 1);
    const reply = await poll(ada.playerToken, ada.groupId, ada.version);
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ phase: "revealed", revealed: { attempt: 1 } });
  });
});

describe("leaving", () => {
  it("marks the player left, keeps the row, and their token stops working", async () => {
    const { ada } = await newGroup();
    const bo = await join(ada.groupCode, "Bo");
    expect((await h.post("leave", { token: bo.playerToken })).status).toBe(200);

    const row = (await h.db.read("SELECT left_at, nickname FROM members WHERE seat = 2"))[0];
    expect(row?.["left_at"]).toBe(START_TIME);
    expect(row?.["nickname"]).toBe("Bo");
    expectRefused(await poll(bo.playerToken, ada.groupId), "removed_from_group");
    expectRefused(await send(bo.playerToken, endTurn(1, { seat: 2, station: 3 })), "removed_from_group");
  });

  it("a retried leave is fine", async () => {
    const { ada } = await newGroup();
    await h.post("leave", { token: ada.playerToken });
    expect((await h.post("leave", { token: ada.playerToken })).status).toBe(200);
  });

  it("does not hand the leaver's stations to anyone, since there is no automatic takeover", async () => {
    const { ada } = await newGroup();
    const bo = await join(ada.groupCode, "Bo");
    await h.post("leave", { token: bo.playerToken });
    const update = (await poll(ada.playerToken, ada.groupId)).body as { members: unknown[] };
    expect(update.members).toEqual([{ seat: 1, nickname: "Ada", stations: [1, 2] }]);
  });

  it("needs a token", async () => {
    expectRefused(await h.post("leave"), "missing_token");
    expectRefused(await h.post("leave", { token: "made up" }), "invalid_token");
  });
});

describe("end session", () => {
  it("clears chat and every nickname at once, and keeps the member rows", async () => {
    const { session, ada } = await newGroup();
    const bo = await join(ada.groupCode, "Bo");
    await h.db.write("INSERT INTO chat_messages (group_id, member_id, text, created_at) VALUES (?, NULL, 'hello', 0)", [ada.groupId]);

    await endSession(h.db, session.sessionId, h.time.now);

    expect(await h.db.read("SELECT id FROM chat_messages")).toEqual([]);
    const members = await h.db.read("SELECT nickname FROM members");
    expect(members.map((m) => m["nickname"])).toEqual(["", ""]);
    expect(bo.playerToken).toBeTruthy();
    expect(await allRows()).not.toContain("Ada");
  });

  it("the next poll returns the ended phase and not invalid_token, even from a client up to date", async () => {
    const { session, ada } = await newGroup();
    await endSession(h.db, session.sessionId, h.time.now);
    const reply = await poll(ada.playerToken, ada.groupId, ada.version);
    expect(reply.status).toBe(200);
    expect(reply.body).toMatchObject({ changed: true, phase: "ended", chat: [] });
    expect((reply.body as { members: unknown[] }).members).toEqual([{ seat: 1, nickname: "", stations: [1, 2, 3] }]);
  });

  it("still answers ended past the 90 minute limit", async () => {
    const { session, ada } = await newGroup();
    await endSession(h.db, session.sessionId, h.time.now);
    h.time.now += 91 * MINUTE;
    expect((await poll(ada.playerToken, ada.groupId)).body).toMatchObject({ phase: "ended" });
  });

  it("refuses actions and joins, and its codes stop looking active", async () => {
    const { session, ada } = await newGroup();
    await endSession(h.db, session.sessionId, h.time.now);
    expectRefused(await send(ada.playerToken, endTurn(1)), "session_ended");
    expectRefused(await h.post("join", { body: { code: ada.groupCode, nickname: "Bo" } }), "session_ended");
    expectRefused(await h.post("join", { body: { code: session.classCode, nickname: "Bo" } }), "session_ended");
    expectRefused(await h.post("lookup", { body: { code: session.classCode } }), "code_not_active");
    expect((await h.post("leave", { token: ada.playerToken })).status).toBe(200);
  });
});

describe("rate limits on guessing", () => {
  const guess = (route: "lookup" | "join", address = "203.0.113.9") =>
    h.post(route, { address, body: { code: "NAPE22", nickname: "Guess" } });

  for (const route of ["lookup", "join"] as const) {
    it(`${route}: the 11th failure in a minute is refused, per address, and clears the next minute`, async () => {
      for (let i = 0; i < 10; i++) expectRefused(await guess(route), "code_not_active");
      const limited = await guess(route);
      expectRefused(limited, "rate_limited");
      expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);

      expectRefused(await guess(route, "203.0.113.10"), "code_not_active"); // Another address is not affected.
      h.time.now += MINUTE;
      expectRefused(await guess(route), "code_not_active");
    });
  }

  it("a correct code is never refused by the failure limit, so one bad guesser cannot block a shared address", async () => {
    const session = await newSession();
    for (let i = 0; i < 11; i++) await guess("lookup");
    for (let i = 0; i < 11; i++) await guess("join");
    expect((await h.post("lookup", { address: "203.0.113.9", body: { code: session.classCode } })).status).toBe(200);
    expect((await h.post("join", { address: "203.0.113.9", body: { code: session.classCode, nickname: "Honest" } })).status).toBe(200);
  });

  it("a whole class joining from one address is not limited by failures, since only failures count there", async () => {
    const session = await newSession();
    for (let i = 0; i < 15; i++) await join(session.classCode, `P${String(i)}`, "203.0.113.60");
    expect(await h.db.read("SELECT count FROM failed_lookups WHERE kind <> 'class_join'")).toEqual([]);
  });

  it("an expired count stops counting, even in the same window", async () => {
    const start = h.time.now - (h.time.now % MINUTE);
    const key = (await (async () => {
      await guess("join");
      return String((await h.db.read("SELECT address_hash FROM failed_lookups"))[0]?.["address_hash"]);
    })());
    await h.db.write("UPDATE failed_lookups SET count = 10, expires_at = ? WHERE address_hash = ?", [h.time.now, key]);
    expectRefused(await guess("join"), "code_not_active");
    const row = (await h.db.read("SELECT count FROM failed_lookups WHERE window_start = ?", [start]))[0];
    expect(row?.["count"]).toBe(1);
  });

  it("stores a keyed hash of the address, never the address", async () => {
    await guess("lookup");
    const dump = await allRows();
    expect(dump).not.toContain("203.0.113.9");
    expect(dump).not.toContain(createHash("sha256").update("203.0.113.9").digest("hex"));
    h.time.now += 2 * HOUR;
    await guess("lookup");
    expect(await h.db.read("SELECT window_start FROM failed_lookups")).toHaveLength(1); // The old row went within the hour.
  });
});

describe("admin only access", () => {
  const adminRequest = (headers: Record<string, string>) => new Request("http://local.test/api/admin/summary", { headers });
  const refusedBy = async (request: Request): Promise<string> => {
    try {
      await requireAdmin(request, h.deps);
      return "allowed";
    } catch (error) {
      return error instanceof Refusal ? error.code : "threw";
    }
  };

  it("a player's token is not an admin credential", async () => {
    const { ada } = await newGroup();
    const code = await refusedBy(adminRequest({ authorization: `Bearer ${ada.playerToken}` }));
    expect(code).toBe("not_admin");
    expectRefused({ status: ERROR_STATUS.not_admin, body: { code }, headers: new Headers() }, "not_admin");
  });

  it("the right cookie passes, and a wrong one or none does not", async () => {
    const { session } = await newGroup();
    expect(await refusedBy(adminRequest({ cookie: `${ADMIN_COOKIE}=${session.adminToken}` }))).toBe("allowed");
    expect(await refusedBy(adminRequest({ cookie: `${ADMIN_COOKIE}=wrong` }))).toBe("invalid_admin_token");
    expect(await refusedBy(adminRequest({}))).toBe("missing_token");
  });

  it("routes not built yet are not reachable, for a player or anyone else", async () => {
    const { ada } = await newGroup();
    for (const route of ["results", "scenario"]) {
      expectRefused(await h.post(route, { token: ada.playerToken }), "not_found");
    }
  });
});

describe("the dispatcher", () => {
  it("an unknown route or a wrong method is not_found", async () => {
    expectRefused(await h.post("nothing"), "not_found");
    expectRefused(await h.get("join"), "not_found");
    expectRefused(await h.post("poll"), "not_found");
    expectRefused(await h.post("constructor"), "not_found");
  });

  it("reaches a route named by the rewrite's query as well as by the path", async () => {
    const request = new Request("http://local.test/api/index?route=lookup", { method: "POST", headers: { "x-real-ip": "198.51.100.9" }, body: JSON.stringify({ code: "NAPE22" }) });
    expect(await (await dispatch(request, h.deps)).json()).toEqual({ code: "code_not_active" });
  });

  it("a poll with bad parameters is invalid_request", async () => {
    const { ada } = await newGroup();
    expectRefused(await h.get("poll", { token: ada.playerToken, query: { groupId: ada.groupId, version: "x", seq: 0, chatId: 0 } }), "invalid_request");
    expectRefused(await h.get("poll", { token: ada.playerToken, query: { version: 0, seq: 0, chatId: 0 } }), "invalid_request");
  });

  it("a failure in our own code says nothing about why", async () => {
    const { ada } = await newGroup();
    h.db.close();
    const reply = await poll(ada.playerToken, ada.groupId);
    expect(reply.status).toBe(500);
    expect(reply.body).toEqual({ code: "server_failure" });
    h = await makeHarness();
  });
});

describe("the cron route", () => {
  it("refuses a call with no secret or the wrong one", async () => {
    const call = (headers: Record<string, string>) => handleClear(new Request("http://local.test/api/cron/clear", { headers }), h.deps);
    for (const headers of [{}, { authorization: "Bearer wrong" }] as Record<string, string>[]) {
      const response = await call(headers);
      expectRefused({ status: response.status, body: (await response.json()) as Record<string, unknown>, headers: response.headers }, "cron_secret_required");
    }
    expect(await h.db.read("SELECT id FROM clearing_runs")).toEqual([]);
  });
});

describe("joining again: retries and reloads", () => {
  const TOKEN = "client_made_token_0123456789abcdef";
  const joinWith = (code: string, token: string, nickname = "Ada") => h.post("join", { body: { code, nickname, playerToken: token } });

  it("a retried join with the same client token gets the same seat and takes no second one", async () => {
    const session = await newSession();
    const first = await joinWith(session.classCode, TOKEN);
    const again = await joinWith(session.classCode, TOKEN);
    expect(again.body).toEqual(first.body);
    expect(await h.db.read("SELECT id FROM members")).toHaveLength(1);
    expect(await h.db.read("SELECT id FROM groups")).toHaveLength(1);
  });

  it("a reload with the token joins nothing new, by group code too", async () => {
    const { ada } = await newGroup();
    const bo = await joinWith(ada.groupCode, TOKEN, "Bo");
    const reload = await joinWith(ada.groupCode, TOKEN, "Bo");
    expect(reload.body["seat"]).toBe(bo.body["seat"]);
    expect(await h.db.read("SELECT id FROM members")).toHaveLength(2);
  });

  it("a retry still gets its seat after the group locked or play time ran out", async () => {
    const { ada } = await newGroup();
    const first = await joinWith(ada.groupCode, TOKEN, "Bo");
    await h.db.write("UPDATE groups SET locked = 1");
    h.time.now += 2 * HOUR;
    const again = await joinWith(ada.groupCode, TOKEN, "Bo");
    expect(again.status).toBe(200);
    expect(again.body["seat"]).toBe(first.body["seat"]);
  });

  it("two sends of one join at once still take one seat", async () => {
    const session = await newSession();
    const replies = await Promise.all([joinWith(session.classCode, TOKEN), joinWith(session.classCode, TOKEN)]);
    expect(replies.map((r) => r.status)).toEqual([200, 200]);
    expect(replies[0]?.body["groupId"]).toBe(replies[1]?.body["groupId"]);
    expect(await h.db.read("SELECT id FROM members")).toHaveLength(1);
  });

  it("a token cannot carry a seat into another group, and a token that left stays out", async () => {
    const session = await newSession();
    await joinWith(session.classCode, TOKEN);
    const other = await join(session.classCode, "Bo");
    expectRefused(await joinWith(other.groupCode, TOKEN), "wrong_group");
    await h.post("leave", { token: TOKEN });
    expectRefused(await joinWith(session.classCode, TOKEN), "removed_from_group");
  });

  it("a malformed or weak client token is refused", async () => {
    const session = await newSession();
    for (const weak of ["short", "a".repeat(43), "ab".repeat(20), "abcdefghi".repeat(4), "has spaces in it, so no good at all"]) {
      expectRefused(await joinWith(session.classCode, weak), "invalid_request");
    }
    expect((await joinWith(session.classCode, "Zx9_Qe4-Lm2Rt7Yp1Wv8Nk")).status).toBe(200);
  });
});

describe("races between a check and its write", () => {
  it("an action can't land after its player leaves between the check and the write", async () => {
    const { ada } = await newGroup();
    h.beforeNextBatch(async () => void (await h.db.write("UPDATE members SET left_at = 1")));
    expectRefused(await send(ada.playerToken, endTurn(1)), "removed_from_group");
    expect(await h.db.read("SELECT seq FROM actions")).toEqual([]);
  });

  it("an action can't land after End session between the check and the write", async () => {
    const { session, ada } = await newGroup();
    h.beforeNextBatch(() => endSession(h.db, session.sessionId, h.time.now));
    expectRefused(await send(ada.playerToken, endTurn(1)), "session_ended");
    expect(await h.db.read("SELECT seq FROM actions")).toEqual([]);
  });

  it("a join can't land after End session between the check and the write", async () => {
    const { session, ada } = await newGroup();
    h.beforeNextBatch(() => endSession(h.db, session.sessionId, h.time.now));
    expectRefused(await h.post("join", { body: { code: ada.groupCode, nickname: "Bo" } }), "session_ended");
    h.beforeNextBatch(() => endSession(h.db, session.sessionId, h.time.now));
    await setPhase(session.sessionId, "guided");
    expectRefused(await h.post("join", { body: { code: session.classCode, nickname: "Cy" } }), "session_ended");
    expect(await h.db.read("SELECT id FROM members")).toHaveLength(1);
  });

  it("a join racing the nightly clear fails cleanly and leaves no orphans", async () => {
    const { session, ada } = await newGroup();
    h.beforeNextBatch(async () => void (await clearExpired(h.db, Date.UTC(2026, 10, 3, 9))));
    expectRefused(await h.post("join", { body: { code: ada.groupCode, nickname: "Bo" } }), "code_not_active");
    expect(await countOrphans(h.db)).toBe(0);
    expect(await h.db.read("SELECT id FROM sessions WHERE id = ?", [session.sessionId])).toEqual([]);
  });

  it("a class join racing the nightly clear fails cleanly too", async () => {
    const session = await newSession();
    h.beforeNextBatch(async () => void (await clearExpired(h.db, Date.UTC(2026, 10, 3, 9))));
    expectRefused(await h.post("join", { body: { code: session.classCode, nickname: "Bo" } }), "code_not_active");
    expect(await countOrphans(h.db)).toBe(0);
  });

  it("an action can't land after rooms go off between the check and the write", async () => {
    const { ada } = await newGroup();
    h.beforeNextBatch(async () => void (await h.db.write("UPDATE settings SET rooms_on = 0")));
    expectRefused(await send(ada.playerToken, endTurn(1)), "rooms_off");
  });
});

describe("rooms off", () => {
  it("stops joins and actions, and polls still answer so a reveal can be seen", async () => {
    const { session, ada } = await newGroup();
    await h.db.write("UPDATE settings SET rooms_on = 0");
    expectRefused(await h.post("join", { body: { code: ada.groupCode, nickname: "Bo" } }), "rooms_off");
    expectRefused(await h.post("join", { body: { code: session.classCode, nickname: "Bo" } }), "rooms_off");
    expectRefused(await send(ada.playerToken, endTurn(1)), "rooms_off");
    await writeReveal(session.sessionId, 1);
    expect((await poll(ada.playerToken, ada.groupId)).body).toMatchObject({ phase: "revealed" });
  });
});

describe("bounds on one group", () => {
  it(`actions stop at ${String(MAX_ACTIONS_PER_GROUP)}`, async () => {
    const { ada } = await newGroup();
    await h.db.write("UPDATE groups SET last_seq = ? WHERE id = ?", [MAX_ACTIONS_PER_GROUP, ada.groupId]);
    expectRefused(await send(ada.playerToken, endTurn(MAX_ACTIONS_PER_GROUP + 1)), "action_limit_reached");
    expect(ERROR_MESSAGES.action_limit_reached).not.toMatch(/wait|again/i);
  });

  it("a later join keeps an admin's reassignment and gives the newcomer only free stations", async () => {
    const { ada } = await newGroup();
    await join(ada.groupCode, "Bo");
    // As admin/manage reassign (item 32) will: Ada keeps only Station 1, Bo keeps Station 3, Station 2 is free.
    await h.db.writeAll([
      { sql: "UPDATE members SET stations = '[1]' WHERE seat = 1" },
      { sql: "UPDATE members SET stations = '[3]' WHERE seat = 2" },
    ]);
    const cy = await join(ada.groupCode, "Cy");
    expect(cy.stations).toEqual([2]);
    const rows = await h.db.read("SELECT seat, stations FROM members ORDER BY seat");
    expect(rows.map((r) => r["stations"])).toEqual(["[1]", "[3]", "[2]"]);
  });
});

describe("what a leave writes", () => {
  it("moves the group version and clears the leaver's stations in the row", async () => {
    const { ada } = await newGroup();
    const bo = await join(ada.groupCode, "Bo");
    const before = Number((await h.db.read("SELECT version FROM groups"))[0]?.["version"]);
    await h.post("leave", { token: bo.playerToken });
    expect((await h.db.read("SELECT version FROM groups"))[0]?.["version"]).toBe(before + 1);
    expect((await h.db.read("SELECT stations FROM members WHERE seat = 2"))[0]?.["stations"]).toBe("[]");
  });
});

describe("the out of sync flag and hash", () => {
  const groupRow = async () => (await h.db.read("SELECT flagged, last_hash FROM groups"))[0];
  const sessionVersion = async () => Number((await h.db.read("SELECT version FROM sessions"))[0]?.["version"]);
  const same = { round: 1, wip: 7, shipped: 0 };

  it("stores the last hash, and the flag names the seat that raised it", async () => {
    const { ada } = await newGroup();
    const bo = await join(ada.groupCode, "Bo");
    await send(ada.playerToken, endTurn(1, { station: 1, hash: 4242, summary: same }));
    expect(await groupRow()).toEqual({ flagged: 0, last_hash: 4242 });

    const v = await sessionVersion();
    await send(bo.playerToken, endTurn(2, { seat: 2, flagged: true, summary: same }));
    expect((await groupRow())?.["flagged"]).toBe(2);
    expect(await sessionVersion()).toBe(v + 1); // The flag alone moves the session version.

    await send(ada.playerToken, endTurn(3, { station: 1, summary: same }));
    expect((await groupRow())?.["flagged"]).toBe(2); // Another seat's clean action does not clear it.
    await send(bo.playerToken, endTurn(4, { seat: 2, summary: same }));
    expect((await groupRow())?.["flagged"]).toBe(0);
  });
});

describe("a duplicate action id", () => {
  it("with different content is a conflict, not a silent success", async () => {
    const { ada } = await newGroup();
    const action = endTurn(1);
    await send(ada.playerToken, action);
    expectRefused(await send(ada.playerToken, { ...action, hash: 99 }), "sequence_conflict");
    expect((await send(ada.playerToken, action)).status).toBe(200);
  });

  it("is refused by the database itself, not only by the route", async () => {
    const { ada } = await newGroup();
    await send(ada.playerToken, endTurn(1, { actionId: "same" }));
    await expect(
      h.db.write("INSERT INTO actions (group_id, seq, action_id, payload, created_at) VALUES (?, 2, 'same', '{}', 0)", [ada.groupId]),
    ).rejects.toThrow(/UNIQUE/);
  });
});

describe("body size", () => {
  it("is counted in bytes, so a body of few but wide characters is refused", async () => {
    const session = await newSession();
    const narrow = await h.post("join", { body: { code: session.classCode, nickname: "Ada", pad: "a".repeat(60_000) } });
    expect(narrow.status).toBe(200);
    const wide = await h.post("join", { body: { code: session.classCode, nickname: "Bo", pad: "é".repeat(33_000) } });
    expectRefused(wide, "invalid_request");
  });

  it("a declared length past the limit is refused without reading the body", async () => {
    const request = new Request("http://local.test/api/lookup", { method: "POST", headers: { "content-length": "999999" }, body: JSON.stringify({ code: "ABCDE2" }) });
    expect(await (await dispatch(request, h.deps)).json()).toEqual({ code: "invalid_request" });
  });
});

describe("poll paging", () => {
  it(`returns at most ${String(POLL_PAGE_ACTIONS)} actions, says more wait, and the next poll gets the rest`, async () => {
    const { ada } = await newGroup();
    const rows = Array.from({ length: 600 }, (_, i) => ({
      sql: "INSERT INTO actions (group_id, seq, action_id, payload, hash, summary, flagged, created_at) VALUES (?, ?, ?, ?, 1, '{\"round\":1,\"wip\":0,\"shipped\":0}', 0, 0)",
      args: [ada.groupId, i + 1, `a${String(i)}`, JSON.stringify({ kind: "checkRound", seat: 1, round: 1 })],
    }));
    await h.db.writeAll([...rows, { sql: "UPDATE groups SET last_seq = 600, version = version + 1 WHERE id = ?", args: [ada.groupId] }]);

    h.reads.length = 0;
    const first = (await poll(ada.playerToken, ada.groupId, ada.version)).body as Extract<PollUpdate, { changed: true }>;
    // The database itself returns one page and one row more, not the whole log.
    const actionRead = h.reads.find((r) => r.sql.includes("FROM actions"));
    expect(actionRead?.rows).toBe(POLL_PAGE_ACTIONS + 1);
    expect(first.actions).toHaveLength(POLL_PAGE_ACTIONS);
    expect(first.more).toBe(true);
    expect(first.version).toBe(ada.version);
    const second = (await poll(ada.playerToken, ada.groupId, first.version, POLL_PAGE_ACTIONS)).body as Extract<PollUpdate, { changed: true }>;
    expect(second.actions.map((a) => a.seq)).toEqual(Array.from({ length: 100 }, (_, i) => POLL_PAGE_ACTIONS + 1 + i));
    expect(second.more).toBe(false);
    expect(second.version).toBe(ada.version + 1);
  });
});

describe("admin recovery controls", () => {
  const manage = (session: Session, command: Record<string, unknown>) => h.post("admin/manage", { adminCookie: session.adminToken, body: command });

  it("need the admin cookie: a player token is not_admin, a wrong cookie is invalid_admin_token", async () => {
    const { session, ada } = await newGroup();
    expectRefused(await h.post("admin/manage", { token: ada.playerToken, body: { kind: "lockJoins", locked: true } }), "not_admin");
    expectRefused(await h.post("admin/manage", { adminCookie: "wrong", body: { kind: "lockJoins", locked: true } }), "invalid_admin_token");
    expectRefused(await manage(session, { kind: "noSuchCommand" }), "invalid_request");
  });

  it("remove a group: its players are out, its code is closed, and it frees a place in the 30", async () => {
    const session = await newSession();
    const players: JoinResponse[] = [];
    for (let i = 0; i < MAX_GROUPS_PER_SESSION; i++) players.push(await join(session.classCode, `P${String(i)}`));
    const bad = players[5];
    if (!bad) throw new Error("no player");
    expect((await manage(session, { kind: "removeGroup", groupId: bad.groupId })).body).toEqual({ classCode: null });
    expectRefused(await poll(bad.playerToken, bad.groupId), "removed_from_group");
    expectRefused(await send(bad.playerToken, endTurn(1)), "removed_from_group");
    expectRefused(await h.post("join", { body: { code: bad.groupCode, nickname: "Back" } }), "group_locked");
    expect((await h.post("join", { body: { code: session.classCode, nickname: "Late" } })).status).toBe(200);
  });

  it("cannot remove a group from another session", async () => {
    const first = await newGroup();
    const second = await newGroup();
    expectRefused(await manage(first.session, { kind: "removeGroup", groupId: second.ada.groupId }), "wrong_group");
  });

  it("lock joins: no new player by either code, players in keep playing, a held seat still reloads, and unlock reopens", async () => {
    const { session, ada } = await newGroup();
    await manage(session, { kind: "lockJoins", locked: true });
    expectRefused(await h.post("join", { body: { code: session.classCode, nickname: "Bo" } }), "group_locked");
    expectRefused(await h.post("join", { body: { code: ada.groupCode, nickname: "Bo" } }), "group_locked");
    expect((await send(ada.playerToken, endTurn(1))).status).toBe(200);
    expect((await h.post("join", { body: { code: session.classCode, nickname: "Ada", playerToken: ada.playerToken } })).status).toBe(200);
    await manage(session, { kind: "lockJoins", locked: false });
    expect((await h.post("join", { body: { code: ada.groupCode, nickname: "Bo" } })).status).toBe(200);
  });

  it("a fresh class code cancels the old one, and group codes and seats are untouched", async () => {
    const { session, ada } = await newGroup();
    const fresh = await manage(session, { kind: "newClassCode" });
    const code = String(fresh.body["classCode"]);
    expect(code).not.toBe(session.classCode);
    expectRefused(await h.post("lookup", { body: { code: session.classCode } }), "code_not_active");
    expect((await h.post("lookup", { body: { code } })).body).toEqual({ kind: "class" });
    expect((await h.post("join", { body: { code, nickname: "Bo" } })).status).toBe(200);
    expect((await h.post("join", { body: { code: ada.groupCode, nickname: "Cy" } })).status).toBe(200);
    expect((await poll(ada.playerToken, ada.groupId)).status).toBe(200);
    expect(await countOrphans(h.db)).toBe(0);
  });

  it("End session through the route, and nothing else works on an ended session", async () => {
    const { session, ada } = await newGroup();
    await manage(session, { kind: "endSession" });
    expect((await poll(ada.playerToken, ada.groupId)).body).toMatchObject({ phase: "ended" });
    expectRefused(await manage(session, { kind: "newClassCode" }), "session_ended");
  });
});

describe("one player, one seat", () => {
  it("entering the group code of the seat this browser holds returns that seat, not a second one", async () => {
    const session = await newSession();
    const ada = await join(session.classCode, "Ada");
    const fresh = "Fresh_token_for_group_code_9xYz";
    const again = await h.post("join", { body: { code: ada.groupCode, nickname: "Ada", playerToken: fresh, heldToken: ada.playerToken } });
    expect(again.body).toMatchObject({ seat: 1, groupId: ada.groupId, playerToken: ada.playerToken });
    expect(await h.db.read("SELECT id FROM members")).toHaveLength(1);
  });

  it("a held seat in another group does not stop a join elsewhere", async () => {
    const session = await newSession();
    const ada = await join(session.classCode, "Ada");
    const other = await join(session.classCode, "Bo");
    const reply = await h.post("join", { body: { code: other.groupCode, nickname: "Ada", heldToken: ada.playerToken } });
    expect(reply.body).toMatchObject({ groupId: other.groupId, seat: 2 });
  });
});

describe("stored group rows", () => {
  it(`a session stores at most ${String(MAX_GROUP_ROWS_PER_SESSION)} group rows, so starting and leaving cannot fill the database`, async () => {
    const session = await newSession();
    const rows = Array.from({ length: MAX_GROUP_ROWS_PER_SESSION }, (_, i) => ({
      sql: "INSERT INTO groups (id, session_id, group_code, number, last_activity_at) VALUES (?, ?, ?, ?, 0)",
      args: [`old${String(i)}`, session.sessionId, `OLD${String(i)}`, i + 1],
    }));
    await h.db.writeAll(rows);
    expectRefused(await h.post("join", { body: { code: session.classCode, nickname: "Late" } }), "session_full");
  });
});

describe("playUntil", () => {
  it("is null in the create reply, and set in every join reply once play has started", async () => {
    const created = await h.post("session", { token: INSTRUCTOR_CODE, body: { settings: scenario() } });
    expect(created.body["playUntil"]).toBeNull();
    h.time.now += 10 * MINUTE;
    const ada = await join(String(created.body["classCode"]));
    expect(ada.playUntil).toBe(START_TIME + 10 * MINUTE + 90 * MINUTE);
    h.time.now += 5 * MINUTE;
    const bo = await join(ada.groupCode, "Bo");
    expect(bo.playUntil).toBe(ada.playUntil);
  });
});

describe("a late joiner", () => {
  it("polling with the version join returned still gets the board's history", async () => {
    const { ada } = await newGroup();
    await send(ada.playerToken, endTurn(1));
    await send(ada.playerToken, endTurn(2));
    const bo = await join(ada.groupCode, "Bo");
    const update = (await poll(bo.playerToken, bo.groupId, bo.version, 0)).body as Extract<PollUpdate, { changed: true }>;
    expect(update.changed).toBe(true);
    expect(update.actions.map((a) => a.seq)).toEqual([1, 2]);
    expect((await poll(bo.playerToken, bo.groupId, bo.version, 2)).body).toEqual({ changed: false });
  });
});

describe("play time starts at the first join", () => {
  it("a session made well before class is not cut short, and the create reply says play has not started", async () => {
    const created = await h.post("session", { token: INSTRUCTOR_CODE, body: { settings: scenario() } });
    expect(created.body["playUntil"]).toBeNull();
    h.time.now += 3 * HOUR;
    const ada = await join(String(created.body["classCode"]));
    h.time.now += 89 * MINUTE;
    expect((await send(ada.playerToken, endTurn(1))).status).toBe(200);
    h.time.now += MINUTE;
    expectRefused(await send(ada.playerToken, endTurn(2)), "session_ended");
    const row = (await h.db.read("SELECT play_started_at FROM sessions"))[0];
    expect(row?.["play_started_at"]).toBe(START_TIME + 3 * HOUR);
  });

  it("later joins do not move the start", async () => {
    const { ada } = await newGroup();
    h.time.now += 30 * MINUTE;
    await join(ada.groupCode, "Bo");
    expect((await h.db.read("SELECT play_started_at FROM sessions"))[0]?.["play_started_at"]).toBe(START_TIME);
  });
});

describe("the admin cookie on poll", () => {
  const query = (groupId: string) => ({ groupId, version: 0, seq: 0, chatId: 0 });

  it("a stale player token in the same browser does not lock the admin out", async () => {
    const { session, ada } = await newGroup();
    const reply = await h.get("poll", { token: "an old token from last week", adminCookie: session.adminToken, query: query(ada.groupId) });
    expect(reply.status).toBe(200);
  });

  it("an admin's poll of an expired session is refused", async () => {
    const { session, ada } = await newGroup();
    h.time.now = Date.UTC(2026, 10, 3, 9);
    expectRefused(await h.get("poll", { adminCookie: session.adminToken, query: query(ada.groupId) }), "token_expired");
  });
});

describe("end session on a session living on its read extension", () => {
  it("still answers ended and not token_expired", async () => {
    h.time.now = Date.UTC(2026, 10, 3, 9) - 80 * MINUTE;
    const { session, ada } = await newGroup();
    h.time.now = Date.UTC(2026, 10, 3, 9) - 30 * MINUTE;
    await send(ada.playerToken, endTurn(1));
    h.time.now = Date.UTC(2026, 10, 3, 10); // Past the stored expiry, inside the read extension.
    await endSession(h.db, session.sessionId, h.time.now);
    expect((await poll(ada.playerToken, ada.groupId)).body).toMatchObject({ phase: "ended" });
  });
});

describe("the error table in docs/data_model.md", () => {
  it("matches the status map in the code, code for code", () => {
    expect(SPEC_STATUS.size).toBe(26);
    expect(Object.fromEntries(SPEC_STATUS)).toEqual(ERROR_STATUS);
  });

  // Keep this last. It reads the codes the tests above actually produced.
  it("every code in the table has been produced by a test above with its status", () => {
    expect([...SPEC_STATUS.keys()].filter((code) => !codesSeen.has(code))).toEqual([]);
  });
});
