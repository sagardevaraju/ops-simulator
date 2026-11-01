/**
 * Database access and expiry. Server only.
 *
 * Two local findings shape this file, and neither is checked on Turso yet:
 * 1. Write results use RETURNING rows, never rowsAffected, since the local client reports
 *    rowsAffected 0 for a statement with RETURNING.
 * 2. Nothing here uses the client's interactive transaction(). Locally it swaps the connection,
 *    which would lose a connection level setting or an in memory database. batch() is atomic
 *    and costs one round trip.
 */
import { createClient, type Client, type InValue, type Row } from "@libsql/client";

export type SqlValue = InValue;
export type { Row };
export type Stmt = { sql: string; args?: SqlValue[] };

export type Db = {
  /** One read. */
  read(sql: string, args?: SqlValue[]): Promise<Row[]>;
  /** Several reads in one round trip, from one snapshot. */
  readAll(stmts: Stmt[]): Promise<Row[][]>;
  /** One write. Returns its RETURNING rows, if any. */
  write(sql: string, args?: SqlValue[]): Promise<Row[]>;
  /** Several writes in one round trip, all or none. Returns each statement's rows. */
  writeAll(stmts: Stmt[]): Promise<Row[][]>;
  close(): void;
};

export type StatementLog = (kind: "read" | "write", sql: string) => void;

const plain = (s: Stmt) => ({ sql: s.sql, args: s.args ?? [] });
const rowsOf = (r: { rows: Row[] }) => r.rows;

export function wrapClient(client: Client, log: StatementLog = () => {}): Db {
  return {
    async read(sql, args = []) {
      log("read", sql);
      return (await client.execute({ sql, args })).rows;
    },
    async readAll(stmts) {
      for (const s of stmts) log("read", s.sql);
      return (await client.batch(stmts.map(plain), "read")).map(rowsOf);
    },
    async write(sql, args = []) {
      log("write", sql);
      return (await client.execute({ sql, args })).rows;
    },
    async writeAll(stmts) {
      for (const s of stmts) log("write", s.sql);
      return (await client.batch(stmts.map(plain), "write")).map(rowsOf);
    },
    close: () => client.close(),
  };
}

export function openDb(url: string, authToken?: string, log?: StatementLog): Db {
  return wrapClient(createClient(authToken ? { url, authToken } : { url }), log);
}

/** True for a unique or primary key failure, which the routes treat as a lost race. */
export function isUniqueViolation(error: unknown): boolean {
  return error instanceof Error && /UNIQUE constraint failed/.test(error.message);
}

/**
 * For the hosting spike: is a foreign key enforced on this connection? Tries to insert a child with
 * no parent, and removes it again if that worked.
 */
export async function foreignKeysEnforced(db: Db): Promise<boolean> {
  try {
    await db.write("INSERT INTO groups (id, session_id, group_code, number, last_activity_at) VALUES (?, ?, ?, 0, 0)", [
      "fk_probe", "fk_probe_missing_session", "fk_probe",
    ]);
  } catch {
    return true;
  }
  await db.write("DELETE FROM groups WHERE id = 'fk_probe'");
  return false;
}

// Expiry. Only `sessions` holds it, and child rows follow their session.

export const HOUR_MS = 3_600_000;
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
  const seen = centralParts(guess + 6 * HOUR_MS); // Later that same morning, past any clock change.
  const offset = Date.UTC(seen.y, seen.mo - 1, seen.d, seen.h, seen.mi, seen.s) - (guess + 6 * HOUR_MS);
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

export type ExpiryFields = { phase: string; expires_at: number; last_activity_at: number };

/**
 * The expiry a read must use. A session with an action or chat in the hour before its expiry gets
 * one more night, repeating only while real activity continues, so an active session is not cut
 * off before the nightly job runs. An ended session is never extended.
 */
export function effectiveExpiry(session: ExpiryFields): number {
  let expiry = Number(session.expires_at);
  if (session.phase === "ended") return expiry;
  const last = Number(session.last_activity_at);
  while (last >= expiry - HOUR_MS) expiry = next3amCentral(expiry);
  return expiry;
}

export function isExpired(session: ExpiryFields, now: number): boolean {
  return now >= effectiveExpiry(session);
}
