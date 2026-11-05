/** What every route shares: dependencies, refusals with their status, and JSON replies. Server only. */
import type { ServerErrorCode } from "../transport/transport.js";
import { randomInt } from "node:crypto";
import { openDb, type Db } from "./db.js";
import { generateCode } from "./codes.js";

export type Deps = {
  db: Db;
  instructorCode: string;
  cronSecret: string;
  now(): number;
  /** A secret attempt seed. */
  newSeed(): number;
  newCode(): string;
};

/** Reads the real settings on first use, so importing this file touches nothing. */
let live: Deps | null = null;
export function liveDeps(): Deps {
  if (live) return live;
  const url = process.env["TURSO_URL"];
  if (!url) throw new Error("TURSO_URL is not set");
  live = {
    db: openDb(url, process.env["TURSO_TOKEN"]),
    instructorCode: process.env["INSTRUCTOR_CODE"] ?? "",
    cronSecret: process.env["CRON_SECRET"] ?? "",
    now: () => Date.now(),
    newSeed: newAttemptSeed,
    newCode: generateCode,
  };
  return live;
}

export function newAttemptSeed(): number {
  return randomInt(0, 4_294_967_296);
}

/** The status table in "Error codes", docs/data_model.md. */
export const ERROR_STATUS: Record<ServerErrorCode, number> = {
  invalid_request: 400, invalid_settings: 400,
  missing_token: 401, invalid_token: 401, token_expired: 401, invalid_instructor_code: 401, invalid_admin_token: 401,
  wrong_seat: 403, wrong_group: 403, not_admin: 403, rooms_off: 403, removed_from_group: 403, group_locked: 403, cron_secret_required: 403,
  code_not_active: 404, not_found: 404,
  group_full: 409, sequence_conflict: 409, wrong_version: 409, already_committed: 409, rewind_after_commit: 409,
  session_limit_reached: 409, session_full: 409, session_ended: 409, not_in_this_phase: 409, action_limit_reached: 409,
  rate_limited: 429,
};

export class Refusal extends Error {
  constructor(readonly code: ServerErrorCode, readonly retryAfterMs?: number) {
    super(code);
  }
}

const JSON_HEADERS = { "content-type": "application/json", "cache-control": "no-store" };

export function reply(value: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(value), { status: 200, headers: { ...JSON_HEADERS, ...headers } });
}

export function refusalResponse(refusal: Refusal): Response {
  const headers: Record<string, string> = { ...JSON_HEADERS };
  if (refusal.retryAfterMs !== undefined) headers["retry-after"] = String(Math.ceil(refusal.retryAfterMs / 1000));
  return new Response(JSON.stringify({ code: refusal.code }), { status: ERROR_STATUS[refusal.code], headers });
}

/** A failure in our own code or the database. Not in the error table, and the client shows it as server_unreachable. */
export function failureResponse(): Response {
  return new Response(JSON.stringify({ code: "server_failure" }), { status: 500, headers: JSON_HEADERS });
}

/** Inferred. A scenario is far smaller, and this bounds a bad request. Counted in bytes. */
export const MAX_BODY_BYTES = 65_536;

/** Reads at most MAX_BODY_BYTES, refusing a larger body without reading the rest. */
async function readCapped(request: Request): Promise<Uint8Array> {
  const declared = Number(request.headers.get("content-length") ?? "0");
  if (declared > MAX_BODY_BYTES) throw new Refusal("invalid_request");
  if (!request.body) return new Uint8Array();
  const reader = request.body.getReader();
  const parts: Uint8Array[] = [];
  let total = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    total += value.byteLength;
    if (total > MAX_BODY_BYTES) {
      await reader.cancel();
      throw new Refusal("invalid_request");
    }
    parts.push(value);
  }
  const bytes = new Uint8Array(total);
  let at = 0;
  for (const part of parts) {
    bytes.set(part, at);
    at += part.byteLength;
  }
  return bytes;
}

/** The JSON object in the body, or invalid_request. */
export async function readBody(request: Request): Promise<Record<string, unknown>> {
  const bytes = await readCapped(request);
  let parsed: unknown;
  try {
    parsed = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(bytes));
  } catch {
    throw new Refusal("invalid_request");
  }
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new Refusal("invalid_request");
  return parsed as Record<string, unknown>;
}
