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

// Expiry lives in src/transport/expiry.ts, shared with the local fake. Only `sessions` holds it,
// and child rows follow their session.
export { centralMonth, effectiveExpiry, HOUR_MS, isExpired, lifeLimit, next3amCentral, type ExpiryFields } from "../transport/expiry.js";
