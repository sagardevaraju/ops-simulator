/**
 * A class server on this machine, for trying group play and for tests/e2e/group.spec.ts. It serves
 * the built site from dist/ with the headers vercel.json sets, and sends every /api route through
 * the same dispatcher Vercel runs, compiled by npm run build into .tmp/functions. The database is a
 * throwaway libSQL file in .tmp/room, made fresh on each start. It never reads TURSO_URL or any
 * other real setting, so it cannot reach a real database.
 *
 *   npm run build
 *   npm run room:local -- --port 4190
 *
 * The instructor code is INSTRUCTOR_CODE if set, or local-instructor-code.
 */
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { dirname, extname, join, normalize, sep } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createClient } from "@libsql/client";
import type { Deps } from "../src/server/http.js";
import type { Db } from "../src/server/db.js";

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..");
const DIST = join(ROOT, "dist");
const FUNCTIONS = join(ROOT, ".tmp", "functions");
const args = process.argv.slice(2);
const port = Number(args[args.indexOf("--port") + 1] ?? 0) || 4190;
const instructorCode = process.env["INSTRUCTOR_CODE"] || "local-instructor-code";

// The compiled server, loaded by path so this script runs under plain node.
type Dispatch = (request: Request, deps: Deps) => Promise<Response>;
const load = async <T>(path: string): Promise<T> => (await import(pathToFileURL(join(FUNCTIONS, path)).href)) as T;
const { dispatch } = await load<{ dispatch: Dispatch }>("api/index.js");
const { openDb } = await load<{ openDb(url: string): Db }>("src/server/db.js");
const { generateCode } = await load<{ generateCode(): string }>("src/server/codes.js");
const { newAttemptSeed } = await load<{ newAttemptSeed(): number }>("src/server/http.js");

const dbDir = join(ROOT, ".tmp", "room");
mkdirSync(dbDir, { recursive: true });
const dbPath = join(dbDir, `local_${String(port)}.db`);
for (const suffix of ["", "-wal", "-shm", "-journal"]) rmSync(dbPath + suffix, { force: true });
const setup = createClient({ url: `file:${dbPath}` });
await setup.executeMultiple(readFileSync(join(ROOT, "db", "schema.sql"), "utf8"));
setup.close();

const deps: Deps = {
  db: openDb(`file:${dbPath}`),
  instructorCode,
  cronSecret: "",
  now: () => Date.now(),
  newSeed: newAttemptSeed,
  newCode: generateCode,
};

// The same headers the site gets on Vercel, so a page that breaks its policy breaks here too.
const vercel = JSON.parse(readFileSync(join(ROOT, "vercel.json"), "utf8")) as { headers: { headers: { key: string; value: string }[] }[] };
const SITE_HEADERS = Object.fromEntries(vercel.headers.flatMap((h) => h.headers).map((h) => [h.key, h.value]));

const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
  ".woff2": "font/woff2",
  ".json": "application/json",
  ".wasm": "application/wasm",
};

async function body(req: IncomingMessage): Promise<Buffer> {
  const parts: Buffer[] = [];
  for await (const part of req) parts.push(part as Buffer);
  return Buffer.concat(parts);
}

async function api(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const headers = new Headers();
  for (const [key, value] of Object.entries(req.headers)) if (typeof value === "string") headers.set(key, value);
  headers.set("x-real-ip", req.socket.remoteAddress ?? "127.0.0.1");
  const init: RequestInit = { method: req.method ?? "GET", headers };
  if (req.method === "POST") init.body = await body(req);
  const response = await dispatch(new Request(`http://localhost:${String(port)}${req.url ?? "/"}`, init), deps);
  const out: Record<string, string | string[]> = { ...SITE_HEADERS };
  response.headers.forEach((value, key) => {
    if (key !== "set-cookie") out[key] = value;
  });
  const cookies = response.headers.getSetCookie();
  if (cookies.length) out["set-cookie"] = cookies;
  res.writeHead(response.status, out);
  res.end(Buffer.from(await response.arrayBuffer()));
}

async function file(req: IncomingMessage, res: ServerResponse): Promise<void> {
  const path = decodeURIComponent(new URL(req.url ?? "/", "http://localhost").pathname);
  const target = normalize(join(DIST, path === "/" ? "index.html" : path));
  if (!target.startsWith(DIST + sep)) {
    res.writeHead(404).end();
    return;
  }
  try {
    const data = await readFile(target);
    res.writeHead(200, { ...SITE_HEADERS, "content-type": TYPES[extname(target)] ?? "application/octet-stream" });
    res.end(data);
  } catch {
    res.writeHead(404, SITE_HEADERS).end();
  }
}

createServer((req, res) => {
  const run = req.url?.startsWith("/api/") ? api : file;
  run(req, res).catch(() => {
    if (!res.headersSent) res.writeHead(500);
    res.end();
  });
}).listen(port, "127.0.0.1", () => {
  console.log(`Local class server at http://localhost:${String(port)}, instructor code ${instructorCode}`);
});
