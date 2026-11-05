/**
 * The nightly clear, deletion order and the 3 AM clock. Item 43. As in access.test.ts, this runs
 * the real code on a local libSQL file with a plain number for a clock.
 */
import { readFileSync, rmSync } from "node:fs";
import { execFileSync } from "node:child_process";
import { createClient } from "@libsql/client";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { clearExpired, countOrphans, handleClear, sessionDeletes } from "../../api/cron/clear";
import { effectiveExpiry, foreignKeysEnforced, next3amCentral, centralMonth } from "../../src/server/db";
import { generateCode } from "../../src/server/codes";
import { endSession } from "../../src/server/routes/session";
import { CODE_ALPHABET, isCodeFormat, type JoinResponse } from "../../src/transport/transport";
import { CRON_SECRET, HOUR, INSTRUCTOR_CODE, makeHarness, MINUTE, scenario, START_TIME, VERSIONS, type Harness } from "../helpers/api_harness";

let h: Harness;
beforeEach(async () => {
  h = await makeHarness();
});
afterEach(() => h.close());

/** Monday's session expires at 3 AM Central on Tuesday. */
const EXPIRY = Date.UTC(2026, 10, 3, 9);
/** Made at 1:35 AM, late enough to still be playing in the last hour before 3 AM. */
const LATE_START = EXPIRY - 85 * MINUTE;
const CHILD_TABLES = ["chat_messages", "decisions", "actions", "members", "groups", "sessions"];

async function count(table: string, where = "1 = 1"): Promise<number> {
  return Number((await h.db.read(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`))[0]?.["n"]);
}

/** A session with one group, one player, and a row in every child table. */
async function fullSession() {
  const created = await h.post("session", { token: INSTRUCTOR_CODE, body: { settings: scenario() } });
  const sessionId = String(created.body["sessionId"]);
  const classCode = String(created.body["classCode"]);
  const joined = (await h.post("join", { body: { code: classCode, nickname: "Ada" } })).body as unknown as JoinResponse;
  await h.db.writeAll([
    { sql: "INSERT INTO chat_messages (group_id, member_id, text, created_at) SELECT id, (SELECT id FROM members WHERE group_id = groups.id), 'hi', 0 FROM groups WHERE id = ?", args: [joined.groupId] },
    { sql: "INSERT INTO decisions (group_id, attempt, session_id, method, value, prediction, created_at) VALUES (?, 1, ?, 'conwip', 5, '[]', 0)", args: [joined.groupId, sessionId] },
    { sql: "INSERT INTO actions (group_id, seq, action_id, payload, hash, summary, flagged, created_at) VALUES (?, 1, 'a1', '{}', 1, '{}', 0, 0)", args: [joined.groupId] },
    { sql: "UPDATE groups SET last_seq = 1 WHERE id = ?", args: [joined.groupId] },
  ]);
  return { sessionId, classCode, joined };
}

async function sendAction(joined: JoinResponse) {
  const action = { kind: "checkRound", seq: 2, actionId: "later", seat: 1, round: 1, hash: 1, flagged: false, summary: { round: 1, wip: 0, shipped: 0 } };
  const reply = await h.post("action", { token: joined.playerToken, body: { action, versions: VERSIONS } });
  expect(reply.status).toBe(200);
}

describe("the schema", () => {
  it("no foreign key cascades, on any table", async () => {
    const tables = await h.db.read("SELECT name FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
    const rules: string[] = [];
    for (const t of tables) {
      for (const fk of await h.db.read(`PRAGMA foreign_key_list(${String(t["name"])})`)) rules.push(`${String(fk["on_delete"])} ${String(fk["on_update"])}`);
    }
    expect(rules.length).toBe(7);
    expect(new Set(rules)).toEqual(new Set(["NO ACTION NO ACTION"]));
  });

  it("locally, deleting a parent with a child still attached raises an error", async () => {
    const { sessionId, joined } = await fullSession();
    await expect(h.db.write("DELETE FROM sessions WHERE id = ?", [sessionId])).rejects.toThrow(/FOREIGN KEY/);
    await expect(h.db.write("DELETE FROM groups WHERE id = ?", [joined.groupId])).rejects.toThrow(/FOREIGN KEY/);
    expect(await count("sessions")).toBe(1);
  });

  it("locally, a foreign key is enforced, and the probe for the hosting spike says so and leaves nothing", async () => {
    expect(await foreignKeysEnforced(h.db)).toBe(true);
    expect(await count("groups")).toBe(0);
  });

  it("every table and index in docs/data_model.md exists", async () => {
    const names = new Set((await h.db.read("SELECT name FROM sqlite_schema")).map((r) => String(r["name"])));
    for (const name of ["sessions", "groups", "members", "actions", "decisions", "chat_messages", "codes", "scenarios", "saved_results", "settings", "clearing_runs", "failed_lookups"]) {
      expect(names).toContain(name);
    }
    for (const index of ["sessions_class_code", "sessions_admin_token_hash", "sessions_expires_at", "groups_group_code", "groups_session_id", "members_token_hash", "members_active_seat", "members_group_id", "actions_group_action_id", "decisions_session_attempt", "chat_messages_group_id", "chat_messages_member_id", "codes_target_id", "scenarios_expires_at", "clearing_runs_ran_at", "failed_lookups_expires_at"]) {
      expect(names).toContain(index);
    }
  });

  it("the settings row exists once, and a second apply through the script changes nothing", () => {
    const path = `.tmp/api/script_${String(process.pid)}.db`;
    for (let i = 0; i < 2; i++) {
      const out = execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "scripts/apply_schema.ts", `file:${path}`], { encoding: "utf8" });
      expect(out).toContain("12 tables");
    }
    rmSync(path, { force: true });
  });

  it("the script rebuilds a local file left by an older schema, rather than breaking on it", async () => {
    const path = `.tmp/api/old_${String(process.pid)}.db`;
    const old = createClient({ url: `file:${path}` });
    await old.executeMultiple("CREATE TABLE sessions (id TEXT PRIMARY KEY, class_code TEXT); INSERT INTO sessions VALUES ('s', 'C'); PRAGMA user_version = 1;");
    old.close();
    const out = execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "scripts/apply_schema.ts", `file:${path}`], { encoding: "utf8" });
    expect(out).toContain("12 tables");
    const fresh = createClient({ url: `file:${path}` });
    const columns = (await fresh.execute("PRAGMA table_info(sessions)")).rows.map((r) => String(r["name"]));
    expect(columns).toContain("joins_locked");
    expect((await fresh.execute("SELECT COUNT(*) AS n FROM sessions")).rows[0]?.["n"]).toBe(0);
    expect((await fresh.execute("PRAGMA user_version")).rows[0]?.["user_version"]).toBeGreaterThanOrEqual(2);
    fresh.close();
    rmSync(path, { force: true });
  });

  it("the script refuses a remote database unless told plainly", () => {
    expect(() =>
      execFileSync(process.execPath, ["--experimental-strip-types", "--no-warnings", "scripts/apply_schema.ts", "libsql://example.invalid"], { encoding: "utf8", stdio: "pipe" }),
    ).toThrow(/needs --remote/);
  });
});

describe("the deletion order", () => {
  it("is exactly the order in docs/data_model.md", () => {
    expect(sessionDeletes(["x"]).map((d) => d.table)).toEqual(["chat_messages", "decisions", "actions", "members", "codes", "groups", "sessions"]);
  });

  it("the clear runs those deletes in that order, with no cascade to do the work", async () => {
    await fullSession();
    h.time.now = EXPIRY;
    h.statements.length = 0;
    await clearExpired(h.db, h.time.now);
    const order = h.statements.filter((s) => s.kind === "write").map((s) => s.sql.match(/^DELETE FROM (\w+)/)?.[1]).filter(Boolean);
    expect(order.slice(0, 7)).toEqual(["chat_messages", "decisions", "actions", "members", "codes", "groups", "sessions"]);
  });

  it("any other order fails, which is what keeps a missed child visible", async () => {
    await fullSession();
    await expect(h.db.write("DELETE FROM members")).rejects.toThrow(/FOREIGN KEY/); // Chat still points at them.
  });
});

describe("the nightly clear", () => {
  it("deletes an expired session and every child row, including its class and group codes", async () => {
    await fullSession();
    expect(await count("codes")).toBe(2);
    h.time.now = EXPIRY;
    const { counts, orphans } = await clearExpired(h.db, h.time.now);
    for (const table of [...CHILD_TABLES, "codes"]) expect(await count(table)).toBe(0);
    expect(orphans).toBe(0);
    expect(counts).toMatchObject({ chat_messages: 1, decisions: 1, actions: 1, members: 1, codes: 2, groups: 1, sessions: 1, extended: 0 });
  });

  it("leaves a session that has not expired alone", async () => {
    await fullSession();
    h.time.now = EXPIRY - 1;
    await clearExpired(h.db, h.time.now);
    expect(await count("sessions")).toBe(1);
    expect(await count("members")).toBe(1);
  });

  it("extends a session with activity in the last hour by one night, and clears it the next night if idle", async () => {
    h.time.now = LATE_START;
    const { joined, sessionId } = await fullSession();
    h.time.now = EXPIRY - 30 * MINUTE;
    await sendAction(joined);

    h.time.now = EXPIRY + 5 * MINUTE;
    const first = await clearExpired(h.db, h.time.now);
    expect(first.counts["extended"]).toBe(1);
    expect(first.counts["sessions"]).toBe(0);
    const row = (await h.db.read("SELECT expires_at FROM sessions WHERE id = ?", [sessionId]))[0];
    expect(row?.["expires_at"]).toBe(Date.UTC(2026, 10, 4, 9));

    h.time.now = Date.UTC(2026, 10, 4, 9, 5);
    expect((await clearExpired(h.db, h.time.now)).counts["sessions"]).toBe(1);
    expect(await count("sessions")).toBe(0);
  });

  it("activity before the last hour earns nothing", async () => {
    h.time.now = LATE_START;
    const { joined } = await fullSession();
    h.time.now = EXPIRY - 61 * MINUTE;
    await sendAction(joined);
    h.time.now = EXPIRY;
    expect((await clearExpired(h.db, h.time.now)).counts["sessions"]).toBe(1);
  });

  it("activity at exactly one hour before counts", async () => {
    h.time.now = LATE_START;
    const { joined } = await fullSession();
    h.time.now = EXPIRY - HOUR;
    await sendAction(joined);
    h.time.now = EXPIRY;
    expect((await clearExpired(h.db, h.time.now)).counts["extended"]).toBe(1);
  });

  it("an ended session is cleared even if active in the last hour, and its member rows stayed until now", async () => {
    h.time.now = LATE_START;
    const { joined, sessionId } = await fullSession();
    h.time.now = EXPIRY - 10 * MINUTE;
    await sendAction(joined);
    await endSession(h.db, sessionId, h.time.now);
    expect(await count("members")).toBe(1);
    h.time.now = EXPIRY;
    expect((await clearExpired(h.db, h.time.now)).counts["sessions"]).toBe(1);
    expect(await count("members")).toBe(0);
  });

  it("keeps saved results and kept scenarios, and clears expired scenarios and their codes", async () => {
    await fullSession();
    await h.db.writeAll([
      { sql: "INSERT INTO saved_results (id, labels, decisions, predictions, outcomes, versions, created_at) VALUES ('r1', '[]', '[]', '[]', '[]', '{}', 0)" },
      { sql: "INSERT INTO scenarios (code, settings, versions, keep, created_at, expires_at) VALUES ('KEPT22', '{}', '{}', 1, 0, NULL)" },
      { sql: "INSERT INTO codes (code, kind, target_id, expires_at) VALUES ('KEPT22', 'scenario', 'KEPT22', NULL)" },
      { sql: "INSERT INTO scenarios (code, settings, versions, keep, created_at, expires_at) VALUES ('AGED22', '{}', '{}', 0, 0, ?)", args: [EXPIRY] },
      { sql: "INSERT INTO codes (code, kind, target_id, expires_at) VALUES ('AGED22', 'scenario', 'AGED22', ?)", args: [EXPIRY] },
    ]);
    h.time.now = EXPIRY;
    const { counts, orphans } = await clearExpired(h.db, h.time.now);
    expect(orphans).toBe(0);
    expect(counts["scenarios"]).toBe(1);
    expect(await count("saved_results")).toBe(1);
    expect((await h.db.read("SELECT code FROM scenarios")).map((r) => r["code"])).toEqual(["KEPT22"]);
    expect((await h.db.read("SELECT code FROM codes")).map((r) => r["code"])).toEqual(["KEPT22"]);
  });

  it("records its counts, keeps a run for 30 days and clears older runs and rate limit rows", async () => {
    await fullSession();
    await h.db.writeAll([
      { sql: "INSERT INTO clearing_runs (id, ran_at, counts, expires_at) VALUES ('old', 0, '{}', 1)" },
      { sql: "INSERT INTO failed_lookups (address_hash, kind, window_start, count, expires_at) VALUES ('a', 'join', 0, 1, 1)" },
    ]);
    h.time.now = EXPIRY;
    await clearExpired(h.db, h.time.now);
    const runs = await h.db.read("SELECT ran_at, counts, expires_at FROM clearing_runs");
    expect(runs).toHaveLength(1);
    expect(runs[0]?.["ran_at"]).toBe(EXPIRY);
    expect(runs[0]?.["expires_at"]).toBe(EXPIRY + 30 * 24 * HOUR);
    expect(JSON.parse(String(runs[0]?.["counts"]))).toMatchObject({ sessions: 1, orphans: 0 });
    expect(await count("failed_lookups", "kind <> 'class_join'")).toBe(0);
  });

  it("the orphan check notices a code with nothing behind it, and the route reports failure", async () => {
    await h.db.write("INSERT INTO codes (code, kind, target_id, expires_at) VALUES ('LAST22', 'group', 'gone', NULL)");
    expect(await countOrphans(h.db)).toBe(1);
    const response = await handleClear(new Request("http://local.test/api/cron/clear", { headers: { authorization: `Bearer ${CRON_SECRET}` } }), h.deps);
    expect(response.status).toBe(500);
    const run = await h.db.read("SELECT counts FROM clearing_runs");
    expect(JSON.parse(String(run[0]?.["counts"]))).toMatchObject({ orphans: 1 });
  });

  it("with the right secret, the route clears and replies with its counts", async () => {
    await fullSession();
    h.time.now = EXPIRY;
    const response = await handleClear(new Request("http://local.test/api/cron/clear", { headers: { authorization: `Bearer ${CRON_SECRET}` } }), h.deps);
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ counts: { sessions: 1 } });
  });

  it("an empty secret setting refuses everyone", async () => {
    const response = await handleClear(new Request("http://local.test/api/cron/clear", { headers: { authorization: "Bearer " } }), { ...h.deps, cronSecret: "" });
    expect(response.status).toBe(403);
  });
});

describe("3 AM Central, worked by hand", () => {
  // Central Daylight Time is UTC minus 5, so 3 AM is 08:00 UTC. Central Standard Time is UTC minus 6, so 3 AM is 09:00 UTC.
  // In 2026 clocks go forward on March 8 at 2 AM and back on November 1 at 2 AM.
  it.each([
    ["an ordinary winter morning", Date.UTC(2026, 0, 15, 16), Date.UTC(2026, 0, 16, 9)],
    ["an ordinary summer morning", Date.UTC(2026, 6, 15, 16), Date.UTC(2026, 6, 16, 8)],
    ["the night before clocks go back, 3 AM is still daylight time", Date.UTC(2026, 9, 31, 2), Date.UTC(2026, 9, 31, 8)],
    ["the day clocks go back, 3 AM is standard time", Date.UTC(2026, 9, 31, 20), Date.UTC(2026, 10, 1, 9)],
    ["the night clocks go forward, 3 AM is daylight time", Date.UTC(2026, 2, 8, 2), Date.UTC(2026, 2, 8, 8)],
    ["the day after clocks go forward", Date.UTC(2026, 2, 8, 20), Date.UTC(2026, 2, 9, 8)],
    ["exactly at 3 AM rolls to the next day", Date.UTC(2026, 0, 16, 9), Date.UTC(2026, 0, 17, 9)],
    ["one millisecond before 3 AM stays today", Date.UTC(2026, 0, 16, 9) - 1, Date.UTC(2026, 0, 16, 9)],
    ["across a month end", Date.UTC(2026, 0, 31, 20), Date.UTC(2026, 1, 1, 9)],
    ["across a year end", Date.UTC(2026, 11, 31, 20), Date.UTC(2027, 0, 1, 9)],
  ])("%s", (_name, from, expected) => {
    expect(next3amCentral(from)).toBe(expected);
  });

  it("an extension repeats only while activity continues", () => {
    const base = { phase: "guided", expires_at: EXPIRY, created_at: START_TIME };
    expect(effectiveExpiry({ ...base, last_activity_at: 0 })).toBe(EXPIRY);
    expect(effectiveExpiry({ ...base, last_activity_at: EXPIRY - HOUR })).toBe(Date.UTC(2026, 10, 4, 9));
    expect(effectiveExpiry({ ...base, last_activity_at: Date.UTC(2026, 10, 4, 8, 30) })).toBe(Date.UTC(2026, 10, 5, 9));
    expect(effectiveExpiry({ phase: "ended", expires_at: EXPIRY, last_activity_at: EXPIRY - 1, created_at: START_TIME })).toBe(EXPIRY);
    // Never past the third 3 AM after creation, however late the activity.
    expect(effectiveExpiry({ ...base, last_activity_at: Date.UTC(2026, 10, 5, 8, 30) })).toBe(Date.UTC(2026, 10, 5, 9));
  });

  it("the month counter uses the Central calendar", () => {
    expect(centralMonth(Date.UTC(2026, 11, 1, 5))).toBe("2026-11"); // 11 PM on Nov 30 in Chicago.
    expect(centralMonth(Date.UTC(2026, 11, 1, 7))).toBe("2026-12");
  });

  it("the start time the tests use is what they claim", () => {
    expect(next3amCentral(START_TIME)).toBe(EXPIRY);
  });
});

describe("chat rows", () => {
  it("hold at most 500 characters", async () => {
    const { joined } = await fullSession();
    await expect(h.db.write("INSERT INTO chat_messages (group_id, text, created_at) VALUES (?, ?, 0)", [joined.groupId, "x".repeat(501)])).rejects.toThrow(/CHECK/);
    await h.db.write("INSERT INTO chat_messages (group_id, text, created_at) VALUES (?, ?, 0)", [joined.groupId, "x".repeat(500)]);
  });

  it("the orphan check notices a chat message whose member is gone", async () => {
    const { joined } = await fullSession();
    await h.db.write("PRAGMA foreign_keys = OFF");
    await h.db.write("INSERT INTO chat_messages (group_id, member_id, text, created_at) VALUES (?, 'gone', 'hi', 0)", [joined.groupId]);
    await h.db.write("PRAGMA foreign_keys = ON");
    expect(await countOrphans(h.db)).toBe(1);
  });
});

describe("generated codes", () => {
  it("are 6 characters from an alphabet of 32 with no 0, O, 1 or I, and always a letter", () => {
    expect(CODE_ALPHABET).toHaveLength(32);
    expect(CODE_ALPHABET).not.toMatch(/[0O1I]/);
    for (let i = 0; i < 2000; i++) {
      const code = generateCode();
      expect(code).toMatch(/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/);
      expect(code).toMatch(/[A-Z]/);
    }
  });

  it("an all digit entry is never a code", () => {
    expect(isCodeFormat("234567")).toBe(false);
    expect(isCodeFormat("ABCDE2")).toBe(true);
    expect(isCodeFormat("ABCDE0")).toBe(false);
    expect(isCodeFormat("ABCDE")).toBe(false);
  });
});

describe("vercel.json", () => {
  const config = JSON.parse(readFileSync("vercel.json", "utf8")) as {
    git: { deploymentEnabled: boolean };
    crons: { path: string; schedule: string }[];
    rewrites: { source: string; destination: string }[];
    headers: { source: string; headers: { key: string; value: string }[] }[];
  };

  it("keeps automatic deployment off", () => {
    expect(config.git.deploymentEnabled).toBe(false);
  });

  it("runs the clear once a day at 09:00 UTC, which is at or after 3 AM Central all year if Vercel reads it as UTC", () => {
    expect(config.crons).toEqual([{ path: "/api/cron/clear", schedule: "0 9 * * *" }]);
  });

  it("holds the rewrite to the dispatcher and the security headers", () => {
    expect(config.rewrites[0]?.destination).toContain("/api/index");
    const keys = config.headers[0]?.headers.map((x) => x.key);
    expect(keys).toContain("Content-Security-Policy");
    expect(keys).toContain("X-Content-Type-Options");
  });

  it("caches the built assets for a year, since each build renames them, and not the page", () => {
    const cache = config.headers.filter((x) => x.headers.some((y) => y.key === "Cache-Control"));
    expect(cache).toEqual([{ source: "/assets/(.*)", headers: [{ key: "Cache-Control", value: "public, max-age=31536000, immutable" }] }]);
  });
});
