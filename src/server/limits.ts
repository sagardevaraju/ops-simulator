/** Rate limits, the session counter and the rooms switch. Server only. */
import { hashAddress } from "./auth";
import { centralMonth, HOUR_MS, type Db } from "./db";
import { Refusal, type Deps } from "./http";

export const MAX_SESSIONS_PER_MONTH = 2;
export const MAX_FAILURES_PER_WINDOW = 10;
const WINDOW_MS = 60_000;
export const POLL_LIMIT_MS = 90 * 60_000;
/** sessions.last_activity_at and the summary driven session version move at most this often. */
export const ACTIVITY_THROTTLE_MS = 5_000;

export type LimitKind = "lookup" | "join";

/** Vercel's address headers, which the hosting spike must confirm cannot be set by a caller. */
export function clientAddress(request: Request): string {
  const real = request.headers.get("x-real-ip");
  if (real) return real;
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

function windowStart(now: number): number {
  return now - (now % WINDOW_MS);
}

/** Refuses with rate_limited once this address has used up this minute's failures. */
export async function checkRateLimit(request: Request, deps: Deps, kind: LimitKind): Promise<void> {
  const now = deps.now();
  const start = windowStart(now);
  const row = (
    await deps.db.read(
      "SELECT count FROM failed_lookups WHERE address_hash = ? AND kind = ? AND window_start = ? AND expires_at > ?",
      [hashAddress(clientAddress(request), deps), kind, start, now],
    )
  )[0];
  if (row && Number(row["count"]) >= MAX_FAILURES_PER_WINDOW) {
    throw new Refusal("rate_limited", start + WINDOW_MS - now);
  }
}

/** Counts one failed guess, and clears any rows past their hour, so they go within the hour and not only at night. */
export async function recordFailure(request: Request, deps: Deps, kind: LimitKind): Promise<void> {
  const now = deps.now();
  await deps.db.writeAll([
    {
      sql: `INSERT INTO failed_lookups (address_hash, kind, window_start, count, expires_at) VALUES (?, ?, ?, 1, ?)
            ON CONFLICT (address_hash, kind, window_start) DO UPDATE SET count = count + 1`,
      args: [hashAddress(clientAddress(request), deps), kind, windowStart(now), now + HOUR_MS],
    },
    { sql: "DELETE FROM failed_lookups WHERE expires_at <= ?", args: [now] },
  ]);
}

export async function requireRoomsOn(db: Db): Promise<void> {
  const row = (await db.read("SELECT rooms_on FROM settings WHERE id = 1"))[0];
  if (!row || Number(row["rooms_on"]) !== 1) throw new Refusal("rooms_off");
}

/** Takes one of this month's sessions in one statement, so two creators cannot both take the last. */
export async function takeSessionSlot(db: Db, now: number): Promise<void> {
  const month = centralMonth(now);
  const taken = await db.write(
    `UPDATE settings
     SET session_count = CASE WHEN count_month = ? THEN session_count + 1 ELSE 1 END, count_month = ?
     WHERE id = 1 AND (count_month <> ? OR session_count < ?)
     RETURNING session_count`,
    [month, month, month, MAX_SESSIONS_PER_MONTH],
  );
  if (taken.length === 0) throw new Refusal("session_limit_reached");
}
