/**
 * The local harness for `npm run test:api`. It calls the dispatcher directly with a real Request,
 * on a throwaway libSQL file in .tmp/. No server, no account and no network. Nothing here can
 * reach Vercel or Turso, since the only address it opens is a local file.
 */
import { mkdirSync, readFileSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { dispatch } from "../../api/index";
import { openDb, type Db } from "../../src/server/db";
import { generateCode } from "../../src/server/codes";
import { newAttemptSeed, type Deps } from "../../src/server/http";
import { createClient } from "@libsql/client";
import type { Scenario, Versions } from "../../src/core/types";

export const INSTRUCTOR_CODE = "test_instructor_code";
export const CRON_SECRET = "test_cron_secret";
/** 2026 Nov 2, 16:00 UTC, which is 10 AM Central on an ordinary Monday. */
export const START_TIME = Date.UTC(2026, 10, 2, 16);
export const MINUTE = 60_000;
export const HOUR = 60 * MINUTE;

const ROOT = join(dirname(fileURLToPath(import.meta.url)), "..", "..");
const SCHEMA = readFileSync(join(ROOT, "db", "schema.sql"), "utf8");
let nextFile = 0;

export const VERSIONS: Versions = { app: 1, engine: 1, plant: 1, methods: 1 };

export function scenario(overrides: Partial<Scenario> = {}): Scenario {
  return {
    schema: 1,
    label: "Test scenario",
    versions: VERSIONS,
    method: "conwip",
    params: { cards: 7 },
    lineLength: 3,
    mode: "slide",
    handOff: "literal",
    handPlaySeed: 11,
    decisionSeed: 22,
    stations: [1, 2, 3].map(() => ({ successPpm: 800_000, k: 1, breakdownStartPpm: 0, breakdownLengthRounds: 0 })),
    breakdownWindows: [],
    capacityError: null,
    planCapacityPpm: 800_000,
    orders: { pattern: "none", ratePpm: 0 },
    releasePacing: "even",
    horizon: 200,
    warmUp: 50,
    replications: 10,
    guidedRounds: 2,
    decision: null,
    ...overrides,
  };
}

export type CallOptions = { body?: unknown; token?: string; adminCookie?: string; address?: string; query?: Record<string, string | number>; rawBody?: string };
export type ApiReply = { status: number; body: Record<string, unknown>; headers: Headers };

export type Harness = {
  db: Db;
  deps: Deps;
  /** Rows each batched read returned, to show what the database was asked for. */
  reads: { sql: string; rows: number }[];
  /** Every statement the routes ran, oldest first. */
  statements: { kind: "read" | "write"; sql: string }[];
  time: { now: number };
  post(route: string, options?: CallOptions): Promise<ApiReply>;
  get(route: string, options?: CallOptions): Promise<ApiReply>;
  /** Lets polling.ts talk to the dispatcher as if over the network, from one address. */
  fetch: typeof fetch;
  fetchFrom(address: string): typeof fetch;
  /** Runs this just before the next batch write, to stage a race between a route's checks and its write. */
  beforeNextBatch(run: () => Promise<void>): void;
  close(): void;
};

/** Seeds handed to sessions, so a test can look for them by value. */
const SECRET_SEEDS = [3_141_592_653, 2_718_281_828, 1_618_033_988];

export async function makeHarness(overrides: Partial<Deps> = {}): Promise<Harness> {
  const dir = join(ROOT, ".tmp", "api");
  mkdirSync(dir, { recursive: true });
  const path = join(dir, `t${String(process.pid)}_${String(nextFile++)}.db`);
  const url = `file:${path}`;
  const setup = createClient({ url });
  await setup.executeMultiple(SCHEMA);
  setup.close();

  const statements: Harness["statements"] = [];
  const inner = openDb(url, undefined, (kind, sql) => statements.push({ kind, sql }));
  const hooks: (() => Promise<void>)[] = [];
  const reads: Harness["reads"] = [];
  const db: Db = {
    ...inner,
    async readAll(stmts) {
      const results = await inner.readAll(stmts);
      stmts.forEach((st, i) => reads.push({ sql: st.sql, rows: results[i]?.length ?? 0 }));
      return results;
    },
    async writeAll(stmts) {
      const hook = hooks.shift();
      if (hook) await hook();
      return inner.writeAll(stmts);
    },
  };
  const time = { now: START_TIME };
  let seedIndex = 0;
  const deps: Deps = {
    db,
    instructorCode: INSTRUCTOR_CODE,
    cronSecret: CRON_SECRET,
    now: () => time.now,
    newSeed: () => SECRET_SEEDS[seedIndex++ % SECRET_SEEDS.length] ?? newAttemptSeed(),
    newCode: generateCode,
    ...overrides,
  };

  const call = async (method: string, route: string, options: CallOptions = {}): Promise<ApiReply> => {
    const headers = new Headers({ "x-real-ip": options.address ?? "198.51.100.7" });
    if (options.token) headers.set("authorization", `Bearer ${options.token}`);
    if (options.adminCookie) headers.set("cookie", `admin_token=${options.adminCookie}`);
    const query = new URLSearchParams(Object.entries(options.query ?? {}).map(([k, v]) => [k, String(v)]));
    const init: RequestInit = { method, headers };
    if (method === "POST") init.body = options.rawBody ?? JSON.stringify(options.body ?? {});
    const response = await dispatch(new Request(`http://local.test/api/${route}?${query.toString()}`, init), deps);
    return { status: response.status, body: (await response.json()) as Record<string, unknown>, headers: response.headers };
  };

  const fetchFrom = (address: string): typeof fetch => async (input, init) => {
    const request = new Request(new URL(String(input), "http://local.test"), init);
    request.headers.set("x-real-ip", address);
    return dispatch(request, deps);
  };

  return {
    db,
    deps,
    statements,
    reads,
    time,
    post: (route, options) => call("POST", route, options),
    get: (route, options) => call("GET", route, options),
    fetch: fetchFrom("198.51.100.7"),
    fetchFrom,
    beforeNextBatch: (run) => void hooks.push(run),
    close() {
      db.close();
      for (const suffix of ["", "-wal", "-shm", "-journal"]) rmSync(path + suffix, { force: true });
    },
  };
}
