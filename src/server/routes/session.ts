/** The session route, and the end session step the admin route will call. Server only. */
import type { Scenario } from "../../core/types.js";
import { cleanInstructorName, isRoomScenario, scenarioIsValid, type SessionCreated } from "../../transport/transport.js";
import { newToken, hashToken, requireInstructor } from "../auth.js";
import { resolveCode } from "../codes.js";
import { centralMonth, effectiveExpiry, isUniqueViolation, next3amCentral, type Db } from "../db.js";
import { readBody, Refusal, reply, type Deps } from "../http.js";
import { requireRoomsOn } from "../limits.js";

export const MAX_SESSIONS_PER_MONTH = 2;

async function scenarioFrom(body: Record<string, unknown>, deps: Deps): Promise<Scenario> {
  const hasCode = typeof body["scenarioCode"] === "string";
  const hasSettings = body["settings"] !== undefined;
  if (hasCode === hasSettings) throw new Refusal("invalid_request");
  let settings = body["settings"];
  if (hasCode) {
    const found = await resolveCode(deps.db, String(body["scenarioCode"]), deps.now());
    if (found?.kind !== "scenario") throw new Refusal("code_not_active");
    settings = JSON.parse(found.settings);
  }
  if (!scenarioIsValid(settings) || !isRoomScenario(settings)) throw new Refusal("invalid_settings");
  return settings;
}

/**
 * One batch: the session row goes in only while rooms are on and this month has a slot left, and
 * the slot is spent only if the session went in. A failed create spends nothing.
 */
export async function createSession(request: Request, deps: Deps): Promise<Response> {
  requireInstructor(request, deps);
  const body = await readBody(request);
  const instructorName = cleanInstructorName(body["instructorName"]);
  if (instructorName === null) throw new Refusal("invalid_request");
  const scenario = await scenarioFrom(body, deps);
  await requireRoomsOn(deps.db);
  const now = deps.now();
  const month = centralMonth(now);
  const id = crypto.randomUUID();
  const adminToken = newToken();
  const expiresAt = next3amCentral(now);
  // Attempts count from 1, since the plant key keeps attempt 0 for hand play.
  const seeds = JSON.stringify({ "1": deps.newSeed() });
  const phase = scenario.guidedRounds > 0 ? "guided" : "decision";
  const slotFree = `EXISTS (SELECT 1 FROM settings WHERE id = 1 AND rooms_on = 1 AND (count_month <> ? OR session_count < ?))`;
  const made = "EXISTS (SELECT 1 FROM sessions WHERE id = ?)";
  for (let tries = 0; ; tries++) {
    const classCode = deps.newCode();
    try {
      const results = await deps.db.writeAll([
        {
          // last_activity_at starts at 0, since creating a session is not activity and must not earn an extra night.
          sql: `INSERT INTO sessions (id, class_code, scenario_copy, attempt_seeds, versions, admin_token_hash, guided_rounds, phase, instructor_name, last_activity_at, created_at, expires_at)
                SELECT ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, ?, ? WHERE ${slotFree}`,
          args: [id, classCode, JSON.stringify(scenario), seeds, JSON.stringify(scenario.versions), hashToken(adminToken), scenario.guidedRounds, phase, instructorName, now, expiresAt, month, MAX_SESSIONS_PER_MONTH],
        },
        { sql: `INSERT INTO codes (code, kind, target_id, expires_at) SELECT ?, 'class', ?, NULL WHERE ${made}`, args: [classCode, id, id] },
        {
          sql: `UPDATE settings SET session_count = CASE WHEN count_month = ? THEN session_count + 1 ELSE 1 END, count_month = ?
                WHERE id = 1 AND ${made}`,
          args: [month, month, id],
        },
        { sql: "SELECT 1 FROM sessions WHERE id = ?", args: [id] },
      ]);
      if ((results[3] ?? []).length === 0) {
        await requireRoomsOn(deps.db);
        throw new Refusal("session_limit_reached");
      }
      return reply({ sessionId: id, classCode, adminLink: `/#admin=${adminToken}`, expiresAt, playUntil: null } satisfies SessionCreated);
    } catch (error) {
      if (!isUniqueViolation(error) || tries >= 4) throw error;
    }
  }
}

/**
 * "End session": chat goes and names clear at once, and member rows stay till the nightly clear,
 * so each member's next poll returns the `ended` phase and not invalid_token. Every group's version
 * moves, so that poll is not a short reply. A session already past its stored expiry and living on
 * its read extension keeps that extension, since an ended session is never extended again, so it
 * still answers `ended`. Otherwise the stored expiry stands and the next nightly clear takes it.
 * For the admin/manage route, which item 32 adds.
 */
export async function endSession(db: Db, sessionId: string, now: number): Promise<void> {
  const row = (await db.read("SELECT phase, expires_at, last_activity_at, created_at FROM sessions WHERE id = ?", [sessionId]))[0];
  if (!row) return;
  const stored = Number(row["expires_at"]);
  const keep = stored > now ? stored : effectiveExpiry({
    phase: String(row["phase"]),
    expires_at: Number(row["expires_at"]),
    last_activity_at: Number(row["last_activity_at"]),
    created_at: Number(row["created_at"]),
  });
  const inSession = "group_id IN (SELECT id FROM groups WHERE session_id = ?)";
  await db.writeAll([
    { sql: `DELETE FROM chat_messages WHERE ${inSession}`, args: [sessionId] },
    { sql: `UPDATE members SET nickname = '' WHERE ${inSession}`, args: [sessionId] },
    { sql: "UPDATE groups SET version = version + 1 WHERE session_id = ?", args: [sessionId] },
    { sql: "UPDATE sessions SET phase = 'ended', version = version + 1, expires_at = ? WHERE id = ?", args: [keep, sessionId] },
  ]);
}
