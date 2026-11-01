/**
 * Applies db/schema.sql to one database, safe to run twice.
 *
 *   npm run db:apply -- file:.tmp/dev.db
 *
 * The target must be named on the command line, so it never picks up a production
 * address from the environment by accident. A remote target also reads TURSO_TOKEN
 * and needs --remote. Imports only the client, so plain node can run it.
 */
import { readFileSync } from "node:fs";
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
const client = createClient(isLocal ? { url } : { url, authToken: process.env["TURSO_TOKEN"] ?? "" });
await client.executeMultiple(sql);
const tables = await client.execute("SELECT count(*) AS n FROM sqlite_schema WHERE type = 'table' AND name NOT LIKE 'sqlite_%'");
console.log(`Applied schema to ${url}, ${String(tables.rows[0]?.["n"])} tables.`);
client.close();
