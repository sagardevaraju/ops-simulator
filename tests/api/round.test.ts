/**
 * Items 26, 34, 35 and 43: who can see and do what in the live round. Commit, reveal, admin login,
 * the admin summary, status, settings and chat, each `it` one promise the server makes.
 *
 * Runs the real dispatcher on a real libSQL file through tests/helpers/api_harness.ts, with no
 * network. The cron route's refusal without its secret is in access.test.ts, "the cron route".
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ADMIN_COOKIE } from "../../src/server/auth";
import { ERROR_STATUS } from "../../src/server/http";
import { MAX_CHAT_LENGTH, type AdminOverview, type JoinResponse, type PollUpdate, type Revealed } from "../../src/transport/transport";
import { HOUR, INSTRUCTOR_CODE, makeHarness, scenario, VERSIONS, type ApiReply, type Harness } from "../helpers/api_harness";

let h: Harness;
beforeEach(async () => {
  h = await makeHarness();
});
afterEach(() => h.close());

function expectRefused(reply: ApiReply, code: keyof typeof ERROR_STATUS): void {
  expect(reply.body).toEqual({ code });
  expect(reply.status).toBe(ERROR_STATUS[code]);
}

type Session = { sessionId: string; classCode: string; adminToken: string };

/** A session that opens at the decision, as the admin view makes it. */
async function newSession(): Promise<Session> {
  const reply = await h.post("session", { token: INSTRUCTOR_CODE, body: { settings: scenario({ guidedRounds: 0 }) } });
  expect(reply.status).toBe(200);
  const body = reply.body as { sessionId: string; classCode: string; adminLink: string };
  return { sessionId: body.sessionId, classCode: body.classCode, adminToken: body.adminLink.split("#admin=")[1] ?? "" };
}

let address = 0;
async function join(code: string, nickname: string): Promise<JoinResponse> {
  const reply = await h.post("join", { address: `10.1.0.${String(address++)}`, body: { code, nickname } });
  expect(reply.status).toBe(200);
  return reply.body as unknown as JoinResponse;
}

/** A session with two groups: Ada and Bo in group 1, Cy alone in group 2. */
async function twoGroups() {
  const session = await newSession();
  const ada = await join(session.classCode, "Ada");
  const bo = await join(ada.groupCode, "Bo");
  const cy = await join(session.classCode, "Cy");
  return { session, ada, bo, cy };
}

const PREDICTION = [95, 1, 10];
let nextId = 0;
const propose = (player: JoinResponse, seq: number, value = 10, prediction = PREDICTION) =>
  h.post("action", {
    token: player.playerToken,
    body: {
      versions: VERSIONS,
      action: { kind: "propose", method: "conwip", value, prediction, seq, actionId: `p${String(nextId++)}`, seat: player.seat, round: 0, hash: 0, summary: { round: 0, wip: 0, shipped: 0 }, flagged: false },
    },
  });
const commit = (player: JoinResponse, proposalSeq: number, value = 10, extra: Record<string, unknown> = {}) =>
  h.post("commit", { token: player.playerToken, body: { proposalSeq, method: "conwip", value, prediction: PREDICTION, versions: VERSIONS, ...extra } });
const chat = (player: JoinResponse, text: string, extra: Record<string, unknown> = {}) =>
  h.post("chat", { token: player.playerToken, body: { text, versions: VERSIONS, ...extra } });
const adminChat = (session: Session, groupId: string, text: string) =>
  h.post("chat", { adminCookie: session.adminToken, body: { text, groupId, versions: VERSIONS } });
const poll = (player: JoinResponse, groupId = player.groupId) => h.get("poll", { token: player.playerToken, query: { groupId, version: 0, seq: 0, chatId: 0 } });
const summary = (session: Session, version = 0, stamp = 0) => h.post("admin/summary", { adminCookie: session.adminToken, body: { version, stamp } });
const changed = (reply: ApiReply) => reply.body as unknown as Extract<PollUpdate, { changed: true }>;
const seedOf = async (sessionId: string) => (JSON.parse(String((await h.db.read("SELECT attempt_seeds FROM sessions WHERE id = ?", [sessionId]))[0]?.["attempt_seeds"])) as Record<string, number>)["1"];

describe("one group cannot see another's call or chat", () => {
  it("a player cannot poll another group, so neither its log nor its chat", async () => {
    const { ada, cy } = await twoGroups();
    await propose(ada, 1);
    await chat(ada, "cards keep the floor in check");
    expectRefused(await poll(cy, ada.groupId), "wrong_group");
    const own = changed(await poll(cy));
    expect(JSON.stringify(own)).not.toContain("cards keep the floor");
    expect(own.actions).toEqual([]);
  });

  it("a player cannot post into another group's chat, even by naming it", async () => {
    const { ada, cy } = await twoGroups();
    expectRefused(await chat(cy, "hi", { groupId: ada.groupId }), "wrong_group");
    expect(changed(await poll(ada)).chat).toEqual([]);
  });

  it("a commit cannot name another group", async () => {
    const { ada, cy } = await twoGroups();
    await propose(cy, 1);
    expectRefused(await commit(cy, 1, 10, { groupId: ada.groupId }), "wrong_group");
  });
});

describe("decisions stay hidden until the reveal", () => {
  it("no poll, own group's or another's, carries a decision or a seed before the reveal", async () => {
    const { session, ada, cy } = await twoGroups();
    await propose(ada, 1, 12);
    expect((await commit(ada, 1, 12)).status).toBe(200);
    const seed = String(await seedOf(session.sessionId));
    for (const reply of [await poll(ada), await poll(cy)]) {
      expect(changed(reply).revealed).toBeNull();
      expect(JSON.stringify(reply.body)).not.toContain(seed);
    }
    // Cy's group sees nothing of the commit at all, not even the marker.
    expect(changed(await poll(cy)).actions).toEqual([]);
  });

  it("the admin's overview says who committed and never what", async () => {
    const { session, ada } = await twoGroups();
    await propose(ada, 1, 12, [80, 0, -1]);
    await h.post("commit", { token: ada.playerToken, body: { proposalSeq: 1, method: "conwip", value: 12, prediction: [80, 0, -1], versions: VERSIONS } });
    h.statements.length = 0;
    const reply = await summary(session);
    const overview = reply.body as unknown as AdminOverview;
    expect(overview.groups.map((g) => [g.number, g.committed, g.members])).toEqual([[1, true, ["Ada", "Bo"]], [2, false, ["Cy"]]]);
    expect(JSON.stringify(overview)).not.toMatch(/conwip|prediction|seed/);
    expect(h.statements.filter((s) => /attempt_seeds|d\.value|method/.test(s.sql))).toEqual([]);
  });

  it("the reveal publishes every decision and only this attempt's seed, and every group's next poll carries it", async () => {
    const { session, ada, cy } = await twoGroups();
    await propose(ada, 1, 12);
    await commit(ada, 1, 12);
    await propose(cy, 1, 7, [90, 1, 7]);
    expect((await commit(cy, 1, 7, { prediction: [90, 1, 7] })).status).toBe(200);
    const reply = await h.post("reveal", { adminCookie: session.adminToken });
    expect(reply.status).toBe(200);
    const revealed = reply.body as unknown as Revealed;
    expect(revealed).toEqual({
      attempt: 1,
      attemptSeed: await seedOf(session.sessionId),
      decisions: [
        { groupNumber: 1, method: "conwip", value: 12, prediction: PREDICTION },
        { groupNumber: 2, method: "conwip", value: 7, prediction: [90, 1, 7] },
      ],
    });
    for (const player of [ada, cy]) expect(changed(await poll(player))).toMatchObject({ phase: "revealed", revealed });
  });

  it("a reveal retried after a lost reply gets the same answer, and it moves nothing twice", async () => {
    const { session, ada } = await twoGroups();
    await propose(ada, 1);
    await commit(ada, 1);
    const first = await h.post("reveal", { adminCookie: session.adminToken });
    const version = Number((await h.db.read("SELECT version FROM sessions WHERE id = ?", [session.sessionId]))[0]?.["version"]);
    const again = await h.post("reveal", { adminCookie: session.adminToken });
    expect(again.body).toEqual(first.body);
    expect(Number((await h.db.read("SELECT version FROM sessions WHERE id = ?", [session.sessionId]))[0]?.["version"])).toBe(version);
  });

  it("after the reveal no commit or proposal lands", async () => {
    const { session, ada, cy } = await twoGroups();
    await propose(cy, 1);
    await h.post("reveal", { adminCookie: session.adminToken });
    expectRefused(await commit(cy, 1), "not_in_this_phase");
    expectRefused(await propose(ada, 1), "not_in_this_phase");
  });
});

describe("the admin routes are for the admin only", () => {
  it("a player's token is refused on reveal, the summary and manage", async () => {
    const { ada } = await twoGroups();
    for (const route of ["reveal", "admin/summary", "admin/manage"]) expectRefused(await h.post(route, { token: ada.playerToken, body: {} }), "not_admin");
  });

  it("a player's token is not an admin token at login either", async () => {
    const { ada } = await twoGroups();
    expectRefused(await h.post("admin/login", { body: { token: ada.playerToken } }), "invalid_admin_token");
  });

  it("no credential at all, or a wrong cookie, is refused", async () => {
    await twoGroups();
    expectRefused(await h.post("reveal"), "missing_token");
    expectRefused(await h.post("reveal", { adminCookie: "not-a-real-admin-token-at-all" }), "invalid_admin_token");
    expectRefused(await h.post("admin/summary", { adminCookie: "not-a-real-admin-token-at-all", body: { version: 0, stamp: 0 } }), "invalid_admin_token");
  });

  it("login swaps the token for a cookie scripts can't read, sent only to the API, that lasts as long as the session", async () => {
    const { session } = await twoGroups();
    const reply = await h.post("admin/login", { body: { token: session.adminToken } });
    expect(reply.status).toBe(200);
    const cookie = reply.headers.get("set-cookie") ?? "";
    expect(cookie).toMatch(new RegExp(`^${ADMIN_COOKIE}=${session.adminToken};`));
    for (const part of ["Path=/api", "HttpOnly", "Secure", "SameSite=Strict"]) expect(cookie).toContain(part);
    const maxAge = Number(cookie.match(/Max-Age=(\d+)/)?.[1]);
    const expires = Number((await h.db.read("SELECT expires_at FROM sessions WHERE id = ?", [session.sessionId]))[0]?.["expires_at"]);
    expect(maxAge).toBe(Math.floor((expires - h.time.now) / 1000));
    expect(reply.body).toEqual({});
  });

  it("a malformed login is refused before the database is asked", async () => {
    h.statements.length = 0;
    expectRefused(await h.post("admin/login", { body: { token: "short" } }), "invalid_request");
    expectRefused(await h.post("admin/login", { body: {} }), "invalid_request");
    expect(h.statements).toEqual([]);
  });

  it("one session's admin cannot reveal, read or post in another's", async () => {
    const one = await twoGroups();
    const other = await newSession();
    const dee = await join(other.classCode, "Dee");
    expectRefused(await adminChat(one.session, dee.groupId, "hello"), "wrong_group");
    expectRefused(await h.get("poll", { adminCookie: one.session.adminToken, query: { groupId: dee.groupId, version: 0, seq: 0, chatId: 0 } }), "wrong_group");
    await h.post("reveal", { adminCookie: one.session.adminToken });
    expect(changed(await poll(dee)).phase).toBe("decision");
  });
});

describe("expired credentials are refused", () => {
  /** Past the session's expiry with no activity in its last hour, so no extension applies. */
  const expire = (sessionId: string) => h.db.write("UPDATE sessions SET expires_at = ?, last_activity_at = 0 WHERE id = ?", [h.time.now, sessionId]);

  it("a player's commit and chat after expiry", async () => {
    const { session, ada } = await twoGroups();
    await propose(ada, 1);
    await expire(session.sessionId);
    expectRefused(await commit(ada, 1), "token_expired");
    expectRefused(await chat(ada, "hi"), "token_expired");
  });

  it("the admin's login, reveal, summary and chat after expiry", async () => {
    const { session, ada } = await twoGroups();
    await expire(session.sessionId);
    expectRefused(await h.post("admin/login", { body: { token: session.adminToken } }), "token_expired");
    expectRefused(await h.post("reveal", { adminCookie: session.adminToken }), "token_expired");
    expectRefused(await summary(session), "token_expired");
    expectRefused(await adminChat(session, ada.groupId, "hi"), "token_expired");
  });
});

describe("the app version is pinned", () => {
  it("a commit or chat message from another version is refused", async () => {
    const { ada } = await twoGroups();
    await propose(ada, 1);
    const other = { ...VERSIONS, app: VERSIONS.app + 1 };
    expectRefused(await commit(ada, 1, 10, { versions: other }), "wrong_version");
    expectRefused(await chat(ada, "hi", { versions: other }), "wrong_version");
    expectRefused(await commit(ada, 1, 10, { versions: undefined }), "wrong_version");
    expect(await h.db.read("SELECT 1 FROM decisions")).toEqual([]);
    expect(await h.db.read("SELECT 1 FROM chat_messages")).toEqual([]);
  });
});

describe("a shared commit", () => {
  it("any member commits the newest proposal, and the log shows who did", async () => {
    const { ada, bo } = await twoGroups();
    await propose(ada, 1, 10);
    expect((await commit(bo, 1, 10)).status).toBe(200);
    const log = changed(await poll(ada)).actions;
    expect(log.map((a) => [a.seq, a.kind, a.seat])).toEqual([[1, "propose", 1], [2, "committed", 2]]);
    expect(log[1]).toMatchObject({ attempt: 1, hash: null, summary: null });
  });

  it("refuses to commit over a teammate's newer proposal", async () => {
    const { ada, bo } = await twoGroups();
    await propose(ada, 1, 10);
    await propose(bo, 2, 12);
    expectRefused(await commit(ada, 1, 10), "sequence_conflict");
    expect((await commit(ada, 2, 12)).status).toBe(200);
  });

  it("the commit must carry what the proposal said, and must name a proposal", async () => {
    const { ada } = await twoGroups();
    await propose(ada, 1, 10);
    expectRefused(await commit(ada, 1, 11), "invalid_request");
    expectRefused(await h.post("commit", { token: ada.playerToken, body: { proposalSeq: 1, method: "conwip", value: 10, prediction: [95, 1, 9], versions: VERSIONS } }), "invalid_request");
    expectRefused(await commit(ada, 2, 10), "invalid_request");
  });

  it("refuses a choice off the menu or a guess out of range", async () => {
    const { ada } = await twoGroups();
    await propose(ada, 1, 25);
    expectRefused(await commit(ada, 1, 25), "invalid_request");
    const body = (method: string, value: number, prediction: number[]) => ({ token: ada.playerToken, body: { proposalSeq: 1, method, value, prediction, versions: VERSIONS } });
    expectRefused(await h.post("commit", body("push", 1_250_000, [95, 0, -1])), "invalid_request");
    expectRefused(await h.post("commit", body("push", 1_010_000, [95, 0, -1])), "invalid_request");
    expectRefused(await h.post("commit", body("conwip", 10, [95, 1, 11])), "invalid_request");
    expectRefused(await h.post("commit", body("mrp", 10, [95, 0, -1])), "invalid_request");
  });

  it("refuses a proposal off the menu, so it can never block the call before it", async () => {
    const { ada, bo } = await twoGroups();
    await propose(ada, 1, 10);
    expectRefused(await propose(bo, 2, 50), "invalid_request");
    expectRefused(await propose(bo, 2, 10, [95, 1, 11]), "invalid_request");
    expect((await commit(ada, 1, 10)).status).toBe(200);
  });

  it("a second commit is refused, and so is a proposal or rewind after it", async () => {
    const { ada, bo } = await twoGroups();
    await propose(ada, 1);
    await commit(ada, 1);
    expectRefused(await commit(bo, 1), "already_committed");
    expectRefused(await propose(bo, 3), "already_committed");
    expect((await h.db.read("SELECT COUNT(*) AS n FROM decisions"))[0]?.["n"]).toBe(1);
  });

  it("two teammates committing at once: one lands, the other hears already_committed", async () => {
    const { ada, bo } = await twoGroups();
    await propose(ada, 1);
    h.beforeNextBatch(async () => void (await commit(bo, 1)));
    expectRefused(await commit(ada, 1), "already_committed");
    expect((await h.db.read("SELECT COUNT(*) AS n FROM actions WHERE action_id = 'committed 1'"))[0]?.["n"]).toBe(1);
  });

  it("moves the session version, so the admin's overview shows it", async () => {
    const { session, ada } = await twoGroups();
    await propose(ada, 1);
    const before = (await summary(session)).body as unknown as AdminOverview;
    await commit(ada, 1);
    const after = (await summary(session, before.version, before.stamp)).body as unknown as AdminOverview;
    expect(after.version).toBeGreaterThan(before.version);
    expect(after.groups[0]?.committed).toBe(true);
  });
});

describe("chat", () => {
  it("takes up to 500 characters and no more, and nothing blank", async () => {
    const { ada } = await twoGroups();
    expectRefused(await chat(ada, "x".repeat(MAX_CHAT_LENGTH + 1)), "invalid_request");
    expectRefused(await chat(ada, "   "), "invalid_request");
    expectRefused(await chat(ada, 7 as unknown as string), "invalid_request");
    expect((await chat(ada, "x".repeat(MAX_CHAT_LENGTH))).status).toBe(200);
  });

  it("lets each player post once a second, and a teammate is not held up by it", async () => {
    const { ada, bo } = await twoGroups();
    expect((await chat(ada, "one")).status).toBe(200);
    const limited = await chat(ada, "two");
    expectRefused(limited, "rate_limited");
    expect(limited.headers.get("retry-after")).toBe("1");
    expect((await chat(bo, "mine")).status).toBe(200);
    h.time.now += 1_000;
    expect((await chat(ada, "two")).status).toBe(200);
    expect(changed(await poll(ada)).chat.map((m) => m.text)).toEqual(["one", "mine", "two"]);
  });

  it("two sends at once still land only one", async () => {
    const { ada } = await twoGroups();
    h.beforeNextBatch(async () => void (await chat(ada, "first")));
    expectRefused(await chat(ada, "second"), "rate_limited");
    expect((await h.db.read("SELECT text FROM chat_messages")).map((r) => r["text"])).toEqual(["first"]);
  });

  it("marks each reader's own messages, so a seat taken again never claims the last holder's words", async () => {
    const { session, ada, bo } = await twoGroups();
    await chat(bo, "from Bo");
    await h.post("leave", { token: bo.playerToken });
    const dee = await join(ada.groupCode, "Dee");
    expect(dee.seat).toBe(bo.seat);
    h.time.now += 1_000;
    await chat(dee, "from Dee");
    expect(changed(await poll(dee)).chat.map((m) => [m.seat, m.nickname, m.text, m.mine])).toEqual([[2, "Bo", "from Bo", false], [2, "Dee", "from Dee", true]]);
    expect(changed(await poll(ada)).chat.map((m) => m.mine)).toEqual([false, false]);
    await adminChat(session, ada.groupId, "from the instructor");
    const admin = changed(await h.get("poll", { adminCookie: session.adminToken, query: { groupId: ada.groupId, version: 0, seq: 0, chatId: 0 } }));
    expect(admin.chat.map((m) => m.mine)).toEqual([false, false, true]);
  });

  it("stores markup as plain text, exactly as typed", async () => {
    const { ada, bo } = await twoGroups();
    const text = "<img src=x onerror=alert(1)> & <b>bold</b>";
    await chat(ada, text);
    expect(changed(await poll(bo)).chat[0]).toMatchObject({ seat: 1, nickname: "Ada", text });
  });

  it("the admin posts into a group in their session, and players see it with no seat", async () => {
    const { session, ada } = await twoGroups();
    expect((await adminChat(session, ada.groupId, "Two minutes left")).status).toBe(200);
    expectRefused(await adminChat(session, ada.groupId, "again"), "rate_limited");
    expect(changed(await poll(ada)).chat).toMatchObject([{ seat: null, nickname: "", text: "Two minutes left" }]);
  });

  it("moves the group's version and the overview's stamp, not the session version", async () => {
    const { session, ada } = await twoGroups();
    const before = (await summary(session)).body as unknown as AdminOverview;
    const groupBefore = Number((await h.db.read("SELECT version FROM groups WHERE id = ?", [ada.groupId]))[0]?.["version"]);
    h.time.now += 10_000;
    await chat(ada, "hi");
    expect(Number((await h.db.read("SELECT version FROM groups WHERE id = ?", [ada.groupId]))[0]?.["version"])).toBe(groupBefore + 1);
    const after = (await summary(session, before.version, before.stamp)).body as unknown as AdminOverview;
    expect(after.version).toBe(before.version);
    expect(after.stamp).toBe(h.time.now);
  });

  it("is refused once the session has ended, and for a player who left", async () => {
    const { session, ada, bo } = await twoGroups();
    await h.post("leave", { token: bo.playerToken });
    expectRefused(await chat(bo, "hi"), "removed_from_group");
    await h.post("admin/manage", { adminCookie: session.adminToken, body: { kind: "endSession" } });
    expectRefused(await chat(ada, "hi"), "session_ended");
    expectRefused(await adminChat(session, ada.groupId, "hi"), "session_ended");
  });
});

describe("the instructor's name", () => {
  it("signs the admin's messages for players, and the admin's own poll marks them as theirs", async () => {
    const reply = await h.post("session", { token: INSTRUCTOR_CODE, body: { settings: scenario({ guidedRounds: 0 }), instructorName: " Prof Watson " } });
    const body = reply.body as { classCode: string; adminLink: string };
    const session = { sessionId: "", classCode: body.classCode, adminToken: body.adminLink.split("#admin=")[1] ?? "" };
    const ada = await join(session.classCode, "Ada");
    await chat(ada, "Hi");
    h.time.now += 1_000;
    expect((await adminChat(session, ada.groupId, "Two minutes left")).status).toBe(200);
    expect(changed(await poll(ada)).chat.map((m) => [m.nickname, m.mine])).toEqual([["Ada", true], ["Prof Watson", false]]);
    const own = await h.get("poll", { adminCookie: session.adminToken, query: { groupId: ada.groupId, version: 0, seq: 0, chatId: 0 } });
    expect(changed(own).chat.map((m) => [m.seat, m.nickname, m.mine])).toEqual([[1, "Ada", false], [null, "Prof Watson", true]]);
    expect(((await summary(session)).body as unknown as AdminOverview).instructorName).toBe("Prof Watson");
  });

  it("a student tab in the instructor's browser still reads as the student, and a stale seat as the admin", async () => {
    const reply = await h.post("session", { token: INSTRUCTOR_CODE, body: { settings: scenario({ guidedRounds: 0 }), instructorName: "Prof. SD" } });
    const body = reply.body as { classCode: string; adminLink: string };
    const session = { sessionId: "", classCode: body.classCode, adminToken: body.adminLink.split("#admin=")[1] ?? "" };
    const ada = await join(session.classCode, "Ada");
    await chat(ada, "Hi");
    h.time.now += 1_000;
    await adminChat(session, ada.groupId, "Hello");
    const query = { groupId: ada.groupId, version: 0, seq: 0, chatId: 0 };
    const both = await h.get("poll", { token: ada.playerToken, adminCookie: session.adminToken, query });
    expect(changed(both).chat.map((m) => [m.nickname, m.mine])).toEqual([["Ada", true], ["Prof. SD", false]]);
    const stale = await h.get("poll", { token: "an old token from last week", adminCookie: session.adminToken, query });
    expect(changed(stale).chat.map((m) => [m.nickname, m.mine])).toEqual([["Ada", false], ["Prof. SD", true]]);
  });

  it("takes up to 30 characters after trimming, keeps a blank as no name, and refuses anything else", async () => {
    const make = (instructorName: unknown) => h.post("session", { token: INSTRUCTOR_CODE, body: { settings: scenario(), instructorName } });
    expectRefused(await make("x".repeat(31)), "invalid_request");
    expectRefused(await make(["Prof"]), "invalid_request");
    expect((await make(`  ${"x".repeat(30)}  `)).status).toBe(200);
    expect((await make("   ")).status).toBe(200);
    expect((await h.db.read("SELECT instructor_name FROM sessions ORDER BY created_at, rowid")).map((r) => r["instructor_name"])).toEqual(["x".repeat(30), ""]);
  });
});

describe("moving the class on to the shared call", () => {
  const manage = (session: Session, body: Record<string, unknown>) => h.post("admin/manage", { adminCookie: session.adminToken, body });
  async function guided(): Promise<Session> {
    const reply = await h.post("session", { token: INSTRUCTOR_CODE, body: { settings: scenario({ guidedRounds: 2 }) } });
    const body = reply.body as { sessionId: string; classCode: string; adminLink: string };
    return { sessionId: body.sessionId, classCode: body.classCode, adminToken: body.adminLink.split("#admin=")[1] ?? "" };
  }

  it("is for the admin only", async () => {
    const session = await guided();
    const ada = await join(session.classCode, "Ada");
    expectRefused(await h.post("admin/manage", { token: ada.playerToken, body: { kind: "startDecision" } }), "not_admin");
    expectRefused(await h.post("admin/manage", { body: { kind: "startDecision" } }), "missing_token");
    expectRefused(await h.post("admin/manage", { adminCookie: "not-a-real-admin-token-at-all", body: { kind: "startDecision" } }), "invalid_admin_token");
    expect((await h.db.read("SELECT phase FROM sessions"))[0]?.["phase"]).toBe("guided");
  });

  it("moves only this admin's session, and every one of its groups sees the new phase", async () => {
    const session = await guided();
    const other = await guided();
    const ada = await join(session.classCode, "Ada");
    const cy = await join(session.classCode, "Cy");
    const dee = await join(other.classCode, "Dee");
    const before = (await summary(session)).body as unknown as AdminOverview;
    expect(before.phase).toBe("guided");
    const polled = [changed(await poll(ada)), changed(await poll(cy))];
    expect((await manage(session, { kind: "startDecision" })).status).toBe(200);
    const after = (await summary(session)).body as unknown as AdminOverview;
    expect([after.phase, after.version]).toEqual(["decision", before.version + 1]);
    for (const [player, last] of [[ada, polled[0]!], [cy, polled[1]!]] as const) {
      const next = await h.get("poll", { token: player.playerToken, query: { groupId: player.groupId, version: last.version, seq: 0, chatId: 0 } });
      expect(changed(next).phase).toBe("decision");
    }
    expect(changed(await poll(dee)).phase).toBe("guided");
  });

  it("is refused outside guided play, and a repeat changes nothing", async () => {
    const session = await guided();
    expect((await manage(session, { kind: "startDecision" })).status).toBe(200);
    const version = ((await summary(session)).body as unknown as AdminOverview).version;
    expectRefused(await manage(session, { kind: "startDecision" }), "not_in_this_phase");
    expect(((await summary(session)).body as unknown as AdminOverview).version).toBe(version);
    const decision = await newSession();
    expectRefused(await manage(decision, { kind: "startDecision" }), "not_in_this_phase");
    await h.post("reveal", { adminCookie: decision.adminToken });
    expectRefused(await manage(decision, { kind: "startDecision" }), "not_in_this_phase");
    await manage(session, { kind: "endSession" });
    expectRefused(await manage(session, { kind: "startDecision" }), "session_ended");
  });
});

describe("the admin summary", () => {
  it("answers null when nothing changed, in one read past the credential", async () => {
    const { session } = await twoGroups();
    const first = (await summary(session)).body as unknown as AdminOverview;
    expect(first).toMatchObject({ phase: "decision", attempt: 1, joinsLocked: false, versions: VERSIONS });
    h.statements.length = 0;
    const again = await summary(session, first.version, first.stamp);
    expect(again.body).toBeNull();
    expect(h.statements.filter((s) => s.kind === "write")).toEqual([]);
    expect(h.statements.length).toBe(2);
  });

  it("lists only groups with a player, by number, with no group code", async () => {
    const { session, cy } = await twoGroups();
    await h.post("leave", { token: cy.playerToken });
    const overview = (await summary(session)).body as unknown as AdminOverview;
    expect(overview.groups.map((g) => g.number)).toEqual([1]);
    expect(JSON.stringify(overview)).not.toContain(cy.groupCode);
    expect(overview.classCode).toBe(session.classCode);
  });

  it("refuses a malformed since", async () => {
    const { session } = await twoGroups();
    expectRefused(await h.post("admin/summary", { adminCookie: session.adminToken, body: { version: -1, stamp: 0 } }), "invalid_request");
  });
});

describe("the rooms switch", () => {
  it("status needs no credential and never writes", async () => {
    h.statements.length = 0;
    const reply = await h.post("status");
    expect(reply.body).toEqual({ roomsOn: true });
    expect(h.statements.filter((s) => s.kind === "write")).toEqual([]);
  });

  it("settings needs the instructor code, and a player's token is not one", async () => {
    const { ada } = await twoGroups();
    expectRefused(await h.post("settings", { body: { roomsOn: false } }), "missing_token");
    expectRefused(await h.post("settings", { token: ada.playerToken, body: { roomsOn: false } }), "invalid_instructor_code");
    expectRefused(await h.post("settings", { token: INSTRUCTOR_CODE, body: { roomsOn: "no" } }), "invalid_request");
    expect((await h.post("status")).body).toEqual({ roomsOn: true });
  });

  it("off stops commits and chat at once, while polls and the reveal still work", async () => {
    const { session, ada } = await twoGroups();
    await propose(ada, 1);
    expect((await h.post("settings", { token: INSTRUCTOR_CODE, body: { roomsOn: false } })).status).toBe(200);
    expect((await h.post("status")).body).toEqual({ roomsOn: false });
    expectRefused(await commit(ada, 1), "rooms_off");
    expectRefused(await chat(ada, "hi"), "rooms_off");
    expectRefused(await adminChat(session, ada.groupId, "hi"), "rooms_off");
    expect((await h.post("reveal", { adminCookie: session.adminToken })).status).toBe(200);
    expect(changed(await poll(ada)).phase).toBe("revealed");
    await h.post("settings", { token: INSTRUCTOR_CODE, body: { roomsOn: true } });
    expect((await h.post("status")).body).toEqual({ roomsOn: true });
  });
});

describe("play time", () => {
  it("past 90 minutes a commit and a chat message are refused, as actions are", async () => {
    const { ada } = await twoGroups();
    await propose(ada, 1);
    h.time.now += 1.5 * HOUR;
    expectRefused(await commit(ada, 1), "session_ended");
    expectRefused(await chat(ada, "hi"), "session_ended");
  });
});
