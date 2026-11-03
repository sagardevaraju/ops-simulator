/**
 * The two function files must load as plain ESM under Node, with no TypeScript loader, since
 * that is how a function runs once compiled. This compiles them with tsconfig.functions.json, then
 * runs the output in a separate node process that imports it and serves one request.
 * Whether Vercel's own build accepts these files is still unverified until the hosting spike.
 */
import { execFileSync } from "node:child_process";
import { rmSync, writeFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const OUT = ".tmp/functions";

describe("the functions run as plain ESM under Node", () => {
  it("compiles, loads with no loader, and the dispatcher and the clear both answer", () => {
    rmSync(OUT, { recursive: true, force: true });
    execFileSync(process.execPath, ["node_modules/typescript/bin/tsc", "-p", "tsconfig.functions.json"], { stdio: "pipe" });

    const probe = `${OUT}/probe.mjs`;
    writeFileSync(
      probe,
      `
      import { readFileSync, rmSync } from "node:fs";
      import { createClient } from "@libsql/client";
      const api = await import("./api/index.js");
      const cron = await import("./api/cron/clear.js");
      const { openDb } = await import("./src/server/db.js");
      const file = "${OUT}/probe.db";
      rmSync(file, { force: true });
      const setup = createClient({ url: "file:" + file });
      await setup.executeMultiple(readFileSync("db/schema.sql", "utf8"));
      setup.close();
      const deps = { db: openDb("file:" + file), instructorCode: "x", cronSecret: "s", now: () => 0, newSeed: () => 1, newCode: () => "ABCDE2" };
      const lookup = await api.dispatch(new Request("http://local.test/api/lookup", { method: "POST", body: JSON.stringify({ code: "ABCDE2" }) }), deps);
      const clear = await cron.handleClear(new Request("http://local.test/api/cron/clear", { headers: { authorization: "Bearer s" } }), deps);
      console.log(JSON.stringify({ lookup: [lookup.status, await lookup.json()], clear: clear.status, fetch: typeof api.default.fetch, cronFetch: typeof cron.default.fetch }));
      deps.db.close();
      rmSync(file, { force: true });
      `,
    );
    const out = execFileSync(process.execPath, [probe], { encoding: "utf8", env: { ...process.env, NODE_OPTIONS: "" } });
    expect(JSON.parse(out.trim().split("\n").at(-1) ?? "{}")).toEqual({
      lookup: [404, { code: "code_not_active" }],
      clear: 200,
      fetch: "function",
      cronFetch: "function",
    });
  }, 60_000);
});
