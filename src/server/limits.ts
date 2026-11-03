/** Rate limits, per address counters and the rooms switch. Server only. */
import { createHmac } from "node:crypto";
import { HOUR_MS, type Db } from "./db.js";
import { Refusal, type Deps } from "./http.js";

export const MAX_FAILURES_PER_WINDOW = 10;
/**
 * Class code joins one address may make in one session. A class behind one campus address, 40
 * students in groups of 2, needs 20, and this still leaves 10 of the 30 groups to other addresses
 * (inferred).
 */
export const MAX_CLASS_JOINS_PER_ADDRESS = 20;
const WINDOW_MS = 60_000;
/** sessions.last_activity_at moves at most this often. The session version is not throttled. */
export const ACTIVITY_THROTTLE_MS = 5_000;

export type LimitKind = "lookup" | "join";

/** Vercel's address headers, which the hosting spike must confirm cannot be set by a caller. */
export function clientAddress(request: Request): string {
  const real = request.headers.get("x-real-ip");
  if (real) return real;
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "unknown";
}

/** Keyed, since a plain hash of a 32 bit address can be reversed. */
function addressKey(request: Request, deps: Deps, scope = ""): string {
  return createHmac("sha256", deps.instructorCode).update(`${clientAddress(request)}|${scope}`).digest("hex");
}

async function counter(db: Db, key: string, kind: string, windowStart: number, now: number): Promise<number> {
  const row = (
    await db.read("SELECT count FROM failed_lookups WHERE address_hash = ? AND kind = ? AND window_start = ? AND expires_at > ?", [key, kind, windowStart, now])
  )[0];
  return row ? Number(row["count"]) : 0;
}

/** Adds one. A row past its expiry starts again from 1, so an expired count never carries on. */
async function bump(db: Db, key: string, kind: string, windowStart: number, expiresAt: number, now: number): Promise<void> {
  await db.writeAll([
    {
      sql: `INSERT INTO failed_lookups (address_hash, kind, window_start, count, expires_at) VALUES (?, ?, ?, 1, ?)
            ON CONFLICT (address_hash, kind, window_start) DO UPDATE SET
              count = CASE WHEN failed_lookups.expires_at <= ? THEN 1 ELSE failed_lookups.count + 1 END,
              expires_at = CASE WHEN failed_lookups.expires_at <= ? THEN excluded.expires_at ELSE failed_lookups.expires_at END`,
      args: [key, kind, windowStart, expiresAt, now, now],
    },
    { sql: "DELETE FROM failed_lookups WHERE expires_at <= ?", args: [now] },
  ]);
}

/**
 * A code that resolved to nothing. Counts the failure, or refuses with rate_limited once this
 * address has used up this minute's failures. Called only after the code was checked, so a
 * correct code is never refused by a limit that counts failures.
 */
export async function failedGuess(request: Request, deps: Deps, kind: LimitKind): Promise<never> {
  const now = deps.now();
  const start = now - (now % WINDOW_MS);
  const key = addressKey(request, deps);
  if ((await counter(deps.db, key, kind, start, now)) >= MAX_FAILURES_PER_WINDOW) {
    throw new Refusal("rate_limited", start + WINDOW_MS - now);
  }
  await bump(deps.db, key, kind, start, now + HOUR_MS, now);
  throw new Refusal("code_not_active");
}

export async function checkClassJoins(request: Request, deps: Deps, sessionId: string): Promise<void> {
  const used = await counter(deps.db, addressKey(request, deps, sessionId), "class_join", 0, deps.now());
  if (used >= MAX_CLASS_JOINS_PER_ADDRESS) throw new Refusal("rate_limited");
}

export async function recordClassJoin(request: Request, deps: Deps, sessionId: string, expiresAt: number): Promise<void> {
  await bump(deps.db, addressKey(request, deps, sessionId), "class_join", 0, expiresAt, deps.now());
}

export async function requireRoomsOn(db: Db): Promise<void> {
  const row = (await db.read("SELECT rooms_on FROM settings WHERE id = 1"))[0];
  if (!row || Number(row["rooms_on"]) !== 1) throw new Refusal("rooms_off");
}

/** SQL true while rooms are on, for the guards on writes. */
export const ROOMS_ON_SQL = "(SELECT rooms_on FROM settings WHERE id = 1) = 1";
