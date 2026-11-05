/**
 * The nightly clear. It needs the cron secret, extends a session active in its last hour, deletes
 * the rest in the order docs/data_model.md gives, none by cascade, asserts no orphans remain, and
 * records its counts. saved_results and kept scenarios are never touched.
 */
import { secretMatches, bearerToken } from "../../src/server/auth.js";
import { effectiveExpiry, type Db, type SqlValue, type Stmt } from "../../src/server/db.js";
import { failureResponse, liveDeps, Refusal, refusalResponse, reply, type Deps } from "../../src/server/http.js";

const CLEARING_RUN_KEEP_MS = 30 * 24 * 3_600_000;

/** The deletion order as written. Group codes go while their groups can still be found. */
export function sessionDeletes(ids: string[]): (Stmt & { table: string })[] {
  const list = ids.map(() => "?").join(", ");
  const inGroups = `SELECT id FROM groups WHERE session_id IN (${list})`;
  const one = (table: string, where: string, args: SqlValue[] = ids) => ({
    table,
    sql: `DELETE FROM ${table} WHERE ${where} RETURNING 1`,
    args,
  });
  return [
    one("chat_messages", `group_id IN (${inGroups})`),
    one("decisions", `group_id IN (${inGroups})`),
    one("actions", `group_id IN (${inGroups})`),
    one("members", `group_id IN (${inGroups})`),
    one("codes", `(kind = 'group' AND target_id IN (${inGroups})) OR (kind = 'class' AND target_id IN (${list}))`, [...ids, ...ids]),
    one("groups", `session_id IN (${list})`),
    one("sessions", `id IN (${list})`),
  ];
}

/** Rows whose parent is gone. Runs whether or not the database enforces foreign keys. */
const ORPHAN_CHECKS: Record<string, string> = {
  groups: "SELECT COUNT(*) AS n FROM groups WHERE session_id NOT IN (SELECT id FROM sessions)",
  members: "SELECT COUNT(*) AS n FROM members WHERE group_id NOT IN (SELECT id FROM groups)",
  actions: "SELECT COUNT(*) AS n FROM actions WHERE group_id NOT IN (SELECT id FROM groups)",
  decisions:
    "SELECT COUNT(*) AS n FROM decisions WHERE group_id NOT IN (SELECT id FROM groups) OR session_id NOT IN (SELECT id FROM sessions)",
  chat_messages:
    "SELECT COUNT(*) AS n FROM chat_messages WHERE group_id NOT IN (SELECT id FROM groups) OR (member_id IS NOT NULL AND member_id NOT IN (SELECT id FROM members))",
  codes: `SELECT COUNT(*) AS n FROM codes WHERE
    (kind = 'class' AND target_id NOT IN (SELECT id FROM sessions)) OR
    (kind = 'group' AND target_id NOT IN (SELECT id FROM groups)) OR
    (kind = 'scenario' AND target_id NOT IN (SELECT code FROM scenarios))`,
};

export async function countOrphans(db: Db): Promise<number> {
  const names = Object.keys(ORPHAN_CHECKS);
  const results = await db.readAll(names.map((name) => ({ sql: String(ORPHAN_CHECKS[name]) })));
  return results.reduce((sum, rows) => sum + Number(rows[0]?.["n"] ?? 0), 0);
}

export type ClearCounts = Record<string, number>;

export async function clearExpired(db: Db, now: number): Promise<{ counts: ClearCounts; orphans: number }> {
  const counts: ClearCounts = { extended: 0, chat_messages: 0, decisions: 0, actions: 0, members: 0, codes: 0, groups: 0, sessions: 0, scenarios: 0 };
  const due = await db.read("SELECT id, phase, expires_at, last_activity_at, created_at FROM sessions WHERE expires_at <= ?", [now]);
  const remove: string[] = [];
  const extend: Stmt[] = [];
  for (const row of due) {
    const effective = effectiveExpiry({
      phase: String(row["phase"]),
      expires_at: Number(row["expires_at"]),
      last_activity_at: Number(row["last_activity_at"]),
      created_at: Number(row["created_at"]),
    });
    if (effective > now) extend.push({ sql: "UPDATE sessions SET expires_at = ? WHERE id = ?", args: [effective, String(row["id"])] });
    else remove.push(String(row["id"]));
  }
  counts["extended"] = extend.length;
  if (extend.length > 0) await db.writeAll(extend);

  if (remove.length > 0) {
    const deletes = sessionDeletes(remove);
    const results = await db.writeAll(deletes);
    deletes.forEach((d, i) => {
      counts[d.table] = (counts[d.table] ?? 0) + (results[i]?.length ?? 0);
    });
  }

  // Expired scenarios and their codes. A kept scenario has no expiry, so it never matches.
  const scenarioRows = await db.writeAll([
    { sql: "DELETE FROM codes WHERE kind = 'scenario' AND target_id IN (SELECT code FROM scenarios WHERE expires_at <= ?) RETURNING 1", args: [now] },
    { sql: "DELETE FROM scenarios WHERE expires_at <= ? RETURNING 1", args: [now] },
    { sql: "DELETE FROM clearing_runs WHERE expires_at <= ?", args: [now] },
    { sql: "DELETE FROM failed_lookups WHERE expires_at <= ?", args: [now] },
  ]);
  counts["codes"] = (counts["codes"] ?? 0) + (scenarioRows[0]?.length ?? 0);
  counts["scenarios"] = scenarioRows[1]?.length ?? 0;

  const orphans = await countOrphans(db);
  await db.write("INSERT INTO clearing_runs (id, ran_at, counts, expires_at) VALUES (?, ?, ?, ?)", [
    crypto.randomUUID(),
    now,
    JSON.stringify({ ...counts, orphans }),
    now + CLEARING_RUN_KEEP_MS,
  ]);
  return { counts, orphans };
}

export async function handleClear(request: Request, deps: Deps): Promise<Response> {
  if (!secretMatches(bearerToken(request), deps.cronSecret)) return refusalResponse(new Refusal("cron_secret_required"));
  try {
    const { counts, orphans } = await clearExpired(deps.db, deps.now());
    if (orphans > 0) {
      console.error("Nightly clear left orphans:", orphans);
      return failureResponse();
    }
    return reply({ counts });
  } catch (error) {
    console.error("Nightly clear failed:", error instanceof Error ? error.name : "unknown");
    return failureResponse();
  }
}

export default {
  fetch(request: Request): Promise<Response> {
    return handleClear(request, liveDeps());
  },
};
