/**
 * The admin routes. admin/manage holds the controls that recover a class from trouble: remove a
 * group, stop all new joins, and issue a fresh class code that cancels the old one, plus End
 * session. admin/summary is the overview the admin view polls. The other manage commands come with
 * hand play in rooms. Server only.
 */
import type { Versions } from "../../core/types.js";
import { playUntil, type AdminManaged, type AdminOverview, type GroupSummary, type Phase } from "../../transport/transport.js";
import { requireAdmin } from "../auth.js";
import { isUniqueViolation } from "../db.js";
import { readBody, Refusal, reply, type Deps } from "../http.js";
import { endSession } from "./session.js";

const STAMP_SQL = "SELECT s.version, (SELECT COALESCE(MAX(last_activity_at), 0) FROM groups WHERE session_id = s.id) AS stamp FROM sessions s WHERE s.id = ?";
/** Only groups with a player in them, at most 30. */
const GROUPS_SQL = `SELECT g.id, g.number, g.version, g.last_seq, g.last_activity_at, g.locked, g.flagged, g.summary, g.last_hash
  FROM groups g WHERE g.session_id = ? AND EXISTS (SELECT 1 FROM members m WHERE m.group_id = g.id AND m.left_at IS NULL) ORDER BY g.number`;
const MEMBERS_SQL = `SELECT m.group_id, m.nickname FROM members m JOIN groups g ON g.id = m.group_id
  WHERE g.session_id = ? AND m.left_at IS NULL ORDER BY m.seat`;
const SESSION_SQL = "SELECT class_code, instructor_name, phase, attempt, revealed_attempt, joins_locked, play_started_at, versions FROM sessions WHERE id = ?";

const whole = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 ? v : null);

/**
 * The overview, or null when nothing changed since the admin's last one. The check is one read of
 * the session row and its groups' activity, by index. A changed one then reads the session, its groups with a
 * player, their members and this attempt's commits. It never writes, and it never reads a seed or
 * a decision's content, so the overview cannot leak a group's call before the reveal.
 */
export async function adminSummary(request: Request, deps: Deps): Promise<Response> {
  const admin = await requireAdmin(request, deps);
  const body = await readBody(request);
  const since = { version: whole(body["version"]), stamp: whole(body["stamp"]) };
  if (since.version === null || since.stamp === null) throw new Refusal("invalid_request");
  const id = admin.session_id;
  const stampRow = (await deps.db.read(STAMP_SQL, [id]))[0];
  if (Number(stampRow?.["version"]) === since.version && Number(stampRow?.["stamp"]) === since.stamp) return reply(null);
  // One snapshot, so the version and stamp sent back match the rows sent with them.
  const [stampRows, sessionRows, groupRows, memberRows, commitRows] = await deps.db.readAll([
    { sql: STAMP_SQL, args: [id] },
    { sql: SESSION_SQL, args: [id] },
    { sql: GROUPS_SQL, args: [id] },
    { sql: MEMBERS_SQL, args: [id] },
    { sql: "SELECT group_id FROM decisions WHERE session_id = ? AND attempt = ?", args: [id, admin.attempt] },
  ]);
  const version = Number(stampRows?.[0]?.["version"] ?? 0);
  const stamp = Number(stampRows?.[0]?.["stamp"] ?? 0);
  const session = sessionRows?.[0];
  if (!session) throw new Refusal("invalid_admin_token");

  const names = new Map<string, string[]>();
  for (const m of memberRows ?? []) {
    const group = String(m["group_id"]);
    names.set(group, [...(names.get(group) ?? []), String(m["nickname"])]);
  }
  const committed = new Set((commitRows ?? []).map((r) => String(r["group_id"])));
  const groups = (groupRows ?? []).map(
    (g): GroupSummary => ({
      groupId: String(g["id"]),
      number: Number(g["number"]),
      members: names.get(String(g["id"])) ?? [],
      committed: committed.has(String(g["id"])),
      lastActivityAt: Number(g["last_activity_at"]),
      lastSeq: Number(g["last_seq"]),
      version: Number(g["version"]),
      locked: Number(g["locked"]) === 1,
      flagged: Number(g["flagged"]) !== 0,
      summary: g["summary"] === null ? null : (JSON.parse(String(g["summary"])) as GroupSummary["summary"]),
      hash: g["last_hash"] === null ? null : Number(g["last_hash"]),
    }),
  );
  const overview: AdminOverview = {
    version,
    stamp,
    classCode: String(session["class_code"]),
    instructorName: String(session["instructor_name"]),
    phase: session["phase"] as Phase,
    attempt: Number(session["attempt"]),
    revealedAttempt: session["revealed_attempt"] === null ? null : Number(session["revealed_attempt"]),
    joinsLocked: Number(session["joins_locked"]) === 1,
    playUntil: playUntil(session["play_started_at"] === null ? null : Number(session["play_started_at"])),
    versions: JSON.parse(String(session["versions"])) as Versions,
    groups,
  };
  return reply(overview);
}

const answer = (classCode: string | null = null) => reply({ classCode } satisfies AdminManaged);

export async function adminManage(request: Request, deps: Deps): Promise<Response> {
  const admin = await requireAdmin(request, deps);
  const body = await readBody(request);
  const sessionId = admin.session_id;
  const now = deps.now();
  if (body["kind"] === "endSession") {
    await endSession(deps.db, sessionId, now);
    return answer();
  }
  if (admin.phase === "ended") throw new Refusal("session_ended");

  switch (body["kind"]) {
    case "removeGroup": {
      // Everyone in it leaves at once and it locks, so it stops counting toward the 30 and nobody rejoins by its code.
      const groupId = body["groupId"];
      if (typeof groupId !== "string") throw new Refusal("invalid_request");
      const found = await deps.db.read("SELECT 1 FROM groups WHERE id = ? AND session_id = ?", [groupId, sessionId]);
      if (found.length === 0) throw new Refusal("wrong_group");
      await deps.db.writeAll([
        { sql: "UPDATE members SET left_at = ?, stations = '[]' WHERE group_id = ? AND left_at IS NULL", args: [now, groupId] },
        { sql: "UPDATE groups SET locked = 1, version = version + 1 WHERE id = ?", args: [groupId] },
        { sql: "UPDATE sessions SET version = version + 1 WHERE id = ?", args: [sessionId] },
      ]);
      return answer();
    }
    case "lockJoins": {
      // Players already in keep playing, and a reload of a held seat still gets through.
      if (typeof body["locked"] !== "boolean") throw new Refusal("invalid_request");
      await deps.db.write("UPDATE sessions SET joins_locked = ?, version = version + 1 WHERE id = ?", [body["locked"] ? 1 : 0, sessionId]);
      return answer();
    }
    case "startDecision": {
      // Hand play ends for every group at once, and the shared call opens. Every group's version
      // moves, so each member's next poll carries the new phase. Only from guided play, so a repeat
      // after a lost reply, or a press after the reveal, changes nothing.
      if (admin.phase !== "guided") throw new Refusal("not_in_this_phase");
      const results = await deps.db.writeAll([
        { sql: "UPDATE sessions SET phase = 'decision', version = version + 1 WHERE id = ? AND phase = 'guided' RETURNING id", args: [sessionId] },
        { sql: "UPDATE groups SET version = version + 1 WHERE session_id = ? AND EXISTS (SELECT 1 FROM sessions WHERE id = ? AND phase = 'decision')", args: [sessionId, sessionId] },
      ]);
      if ((results[0] ?? []).length === 0) throw new Refusal("not_in_this_phase");
      return answer();
    }
    case "newClassCode": {
      // The old code stops working at once. Group codes and seats are untouched.
      for (let tries = 0; ; tries++) {
        const code = deps.newCode();
        try {
          await deps.db.writeAll([
            { sql: "DELETE FROM codes WHERE kind = 'class' AND target_id = ?", args: [sessionId] },
            { sql: "INSERT INTO codes (code, kind, target_id, expires_at) VALUES (?, 'class', ?, NULL)", args: [code, sessionId] },
            { sql: "UPDATE sessions SET class_code = ?, version = version + 1 WHERE id = ?", args: [code, sessionId] },
          ]);
          return answer(code);
        } catch (error) {
          if (!isUniqueViolation(error) || tries >= 4) throw error;
        }
      }
    }
    default:
      throw new Refusal("invalid_request");
  }
}
