/**
 * Applies db/schema.sql to one database.
 *
 *   npm run db:apply -- file:.tmp/dev.db
 *
 * There are no migrations yet, because no real database exists. So a local file is deleted and
 * built again from scratch, which also clears a file left by an older schema. A remote database
 * needs --remote, and must be empty. Turso refuses to set PRAGMA user_version, so a remote database
 * can't record which schema built it, and adding to one in place could break it. The target must be
 * named on the command line, so it never picks up a
 * production address from the environment by accident. Imports only the client, so plain node can run it.
 */
import { readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";

const args = process.argv.slice(2);
const url = args.find((a) => !a.startsWith("--"));
if (!url) {
  console.error("Usage: apply_schema <database url> [--remote]");
  process.exit(1);
}
const isLocal = url.startsWith("file:") || url === ":memory:";
if (!isLocal && !args.includes("--remote")) {
  console.error(`Refusing ${url}: a remote database needs --remote. Never point this at production by accident.`);
  process.exit(1);
}

const here = dirname(fileURLToPath(import.meta.url));
const sql = readFileSync(join(here, "..", "db", "schema.sql"), "utf8");
const wanted = Number(sql.match(/PRAGMA user_version = (\d+);/)?.[1] ?? 0);

if (url.startsWith("file:")) {
  const path = url.slice("file:".length);
  for (const suffix of ["", "-wal", "-shm", "-journal"]) rmSync(path + suffix, { force: true });
}
const client = createClient(isLocal ? { url } : { url, authToken: process.env["TURSO_TOKEN"] ?? "" });
if (!isLocal) {
  const tables = Number((await client.execute("SELECT count(*) AS n FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")).rows[0]?.["n"] ?? 0);
  if (tables > 0) {
    console.error(`Refusing ${url}: it already holds ${String(tables)} tables, and a remote database can't record its schema version. There are no migrations yet, so start from an empty database.`);
    process.exit(1);
  }
}
await client.executeMultiple(isLocal ? sql : sql.replace(/^PRAGMA user_version = \d+;\s*$/m, ""));
const tables = await client.execute("SELECT count(*) AS n FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
console.log(`Applied schema version ${String(wanted)} to ${url}, ${String(tables.rows[0]?.["n"])} tables.`);
client.close();
