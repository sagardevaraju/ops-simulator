/**
 * Session expiry, shared by the server and the local fake so both cut off at the same moment.
 * Pure, with no server or DOM imports.
 */

export const HOUR_MS = 3_600_000;
/**
 * A session lives at most this many 3 AM boundaries after it was made: its first night, plus up
 * to two read extensions for activity. One action a night cannot keep it alive past that (inferred).
 */
export const MAX_NIGHTS = 3;

const CENTRAL = new Intl.DateTimeFormat("en-US", {
  timeZone: "America/Chicago",
  hourCycle: "h23",
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  second: "numeric",
});

function centralParts(ms: number): { y: number; mo: number; d: number; h: number; mi: number; s: number } {
  const p: Record<string, number> = {};
  for (const part of CENTRAL.formatToParts(ms)) p[part.type] = Number(part.value);
  return { y: p["year"] ?? 0, mo: p["month"] ?? 0, d: p["day"] ?? 0, h: p["hour"] ?? 0, mi: p["minute"] ?? 0, s: p["second"] ?? 0 };
}

/** The Central calendar month, as YYYY-MM. */
export function centralMonth(ms: number): string {
  const { y, mo } = centralParts(ms);
  return `${String(y)}-${String(mo).padStart(2, "0")}`;
}

/** The UTC instant of 3 AM Central on the given Central calendar date. 3 AM is never skipped or repeated by daylight time. */
function threeAm(y: number, mo: number, d: number): number {
  const guess = Date.UTC(y, mo - 1, d, 3);
  const later = guess + 6 * HOUR_MS; // Later that same morning, past any clock change.
  const seen = centralParts(later);
  const offset = Date.UTC(seen.y, seen.mo - 1, seen.d, seen.h, seen.mi, seen.s) - later;
  return guess - offset;
}

/** The first 3 AM Central strictly after this instant. */
export function next3amCentral(ms: number): number {
  const { y, mo, d } = centralParts(ms);
  const today = threeAm(y, mo, d);
  if (today > ms) return today;
  const tomorrow = new Date(Date.UTC(y, mo - 1, d + 1));
  return threeAm(tomorrow.getUTCFullYear(), tomorrow.getUTCMonth() + 1, tomorrow.getUTCDate());
}

/** The latest expiry a session made at this time can ever have. */
export function lifeLimit(createdAt: number): number {
  let limit = createdAt;
  for (let i = 0; i < MAX_NIGHTS; i++) limit = next3amCentral(limit);
  return limit;
}

export type ExpiryFields = { phase: string; expires_at: number; last_activity_at: number; created_at: number };

/**
 * The expiry a read must use. A session with an action or chat in the hour before its expiry gets
 * one more night, repeating only while real activity continues and never past lifeLimit, so an
 * active session is not cut off before the nightly job runs. An ended session is never extended.
 */
export function effectiveExpiry(session: ExpiryFields): number {
  let expiry = Number(session.expires_at);
  if (session.phase === "ended") return expiry;
  const last = Number(session.last_activity_at);
  const limit = lifeLimit(Number(session.created_at));
  while (last >= expiry - HOUR_MS && expiry < limit) expiry = next3amCentral(expiry);
  return expiry;
}

export function isExpired(session: ExpiryFields, now: number): boolean {
  return now >= effectiveExpiry(session);
}
