/** The session route, and the end session step the admin route will call. Server only. */
import type { Scenario } from "../../core/types";
import { newToken, hashToken, requireInstructor } from "../auth";
import { resolveCode } from "../codes";
import { isUniqueViolation, next3amCentral, type Db } from "../db";
import { readBody, Refusal, reply, type Deps } from "../http";
import { requireRoomsOn, takeSessionSlot } from "../limits";

const isWhole = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const PPM = 1_000_000;
const SEED_MAX = 4_294_967_295;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Shape and limits from "Scenario fields" in docs/data_model.md. A stand in until item 11's
 * src/core/validator.ts lands on this branch, which should replace it. Method ids and ParamSpec
 * ranges are not checked, since the server does not load modules.
 */
export function scenarioIsValid(s: unknown): s is Scenario {
  if (!isObject(s)) return false;
  const versions = s["versions"];
  if (!isObject(versions)) return false;
  if (!["app", "engine", "plant", "methods"].every((k) => isWhole(versions[k], 0, SEED_MAX))) return false;
  if (!isWhole(s["schema"], 0, SEED_MAX)) return false;
  if (typeof s["label"] !== "string" || s["label"].length > 60) return false;
  if (typeof s["method"] !== "string" || s["method"].length < 1 || s["method"].length > 40) return false;
  if (!isObject(s["params"])) return false;
  for (const value of Object.values(s["params"])) {
    const list = Array.isArray(value) ? (value as unknown[]) : [value];
    if (!list.every((n) => isWhole(n, 0, PPM))) return false;
  }
  const line = s["lineLength"];
  if (!isWhole(line, 1, 10)) return false;
  if (s["mode"] !== "slide" && s["mode"] !== "batch") return false;
  if (s["handOff"] !== "literal" && s["handOff"] !== "none") return false;
  if (!isWhole(s["handPlaySeed"], 0, SEED_MAX) || !isWhole(s["decisionSeed"], 0, SEED_MAX)) return false;

  const stations = s["stations"];
  if (!Array.isArray(stations) || stations.length !== line) return false;
  for (const st of stations as unknown[]) {
    if (!isObject(st)) return false;
    if (!isWhole(st["successPpm"], 0, PPM) || !isWhole(st["k"], 1, 20)) return false;
    if (!isWhole(st["breakdownStartPpm"], 0, PPM) || !isWhole(st["breakdownLengthRounds"], 0, 100_000)) return false;
  }
  const windows = s["breakdownWindows"];
  if (!Array.isArray(windows)) return false;
  for (const w of windows as unknown[]) {
    if (!isObject(w) || !isWhole(w["station"], 1, line) || !isWhole(w["fromRound"], 1, 100_000) || !isWhole(w["rounds"], 0, 100_000)) return false;
  }
  const err = s["capacityError"];
  if (err !== null) {
    if (!isObject(err) || !isWhole(err["lowPpm"], 0, PPM) || !isWhole(err["highPpm"], 0, PPM)) return false;
    if (err["lowPpm"] > err["highPpm"]) return false;
  }
  if (!isWhole(s["planCapacityPpm"], 0, PPM)) return false;
  const orders = s["orders"];
  if (!isObject(orders) || !["none", "steady", "random"].includes(String(orders["pattern"])) || !isWhole(orders["ratePpm"], 0, PPM)) return false;
  if (s["releasePacing"] !== "even" && s["releasePacing"] !== "random") return false;
  const horizon = s["horizon"];
  if (!isWhole(horizon, 1, 100_000) || !isWhole(s["warmUp"], 0, horizon - 1)) return false;
  if (!isWhole(s["replications"], 1, 10_000) || !isWhole(s["guidedRounds"], 0, 20)) return false;
  return s["decision"] === null || isObject(s["decision"]);
}

async function scenarioFrom(body: Record<string, unknown>, deps: Deps): Promise<Scenario> {
  const hasCode = typeof body["scenarioCode"] === "string";
  const hasSettings = body["settings"] !== undefined;
  if (hasCode === hasSettings) throw new Refusal("invalid_request");
  let settings = body["settings"];
  if (hasCode) {
    const found = await resolveCode(deps.db, String(body["scenarioCode"]), deps.now());
    if (found?.kind !== "scenario") throw new Refusal("code_not_active");
    settings = JSON.parse(found.settings);
  }
  if (!scenarioIsValid(settings)) throw new Refusal("invalid_settings");
  return settings;
}

export async function createSession(request: Request, deps: Deps): Promise<Response> {
  requireInstructor(request, deps);
  const scenario = await scenarioFrom(await readBody(request), deps);
  await requireRoomsOn(deps.db);
  const now = deps.now();
  await takeSessionSlot(deps.db, now);

  const id = crypto.randomUUID();
  const adminToken = newToken();
  const expiresAt = next3amCentral(now);
  // Attempts count from 1, since the plant key keeps attempt 0 for hand play.
  const seeds = JSON.stringify({ "1": deps.newSeed() });
  const phase = scenario.guidedRounds > 0 ? "guided" : "decision";
  // last_activity_at starts at 0, since creating a session is not activity and must not earn an extra night.
  for (let tries = 0; ; tries++) {
    const classCode = deps.newCode();
    try {
      await deps.db.writeAll([
        {
          sql: `INSERT INTO sessions (id, class_code, scenario_copy, attempt_seeds, versions, admin_token_hash, guided_rounds, phase, last_activity_at, created_at, expires_at)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          args: [id, classCode, JSON.stringify(scenario), seeds, JSON.stringify(scenario.versions), hashToken(adminToken), scenario.guidedRounds, phase, 0, now, expiresAt],
        },
        { sql: "INSERT INTO codes (code, kind, target_id, expires_at) VALUES (?, 'class', ?, NULL)", args: [classCode, id] },
      ]);
      return reply({ sessionId: id, classCode, adminLink: `/#admin=${adminToken}`, expiresAt });
    } catch (error) {
      if (!isUniqueViolation(error) || tries >= 4) throw error;
    }
  }
}

/**
 * "End session": chat goes and names clear at once, and member rows stay till the nightly clear,
 * so each member's next poll returns the `ended` phase and not invalid_token. Every group's version
 * moves, so that poll is not a short reply. For the admin/manage route, which item 32 adds.
 */
export async function endSession(db: Db, sessionId: string): Promise<void> {
  const inSession = "group_id IN (SELECT id FROM groups WHERE session_id = ?)";
  await db.writeAll([
    { sql: `DELETE FROM chat_messages WHERE ${inSession}`, args: [sessionId] },
    { sql: `UPDATE members SET nickname = '' WHERE ${inSession}`, args: [sessionId] },
    { sql: "UPDATE groups SET version = version + 1 WHERE session_id = ?", args: [sessionId] },
    { sql: "UPDATE sessions SET phase = 'ended', version = version + 1 WHERE id = ?", args: [sessionId] },
  ]);
}
