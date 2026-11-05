/** Secure code generation and the one read that resolves a code. Server only. */
import { randomInt } from "node:crypto";
import { isExpired, type Db } from "./db.js";
import { CODE_ALPHABET, CODE_LENGTH, isCodeFormat, normalizeCode, type Phase } from "../transport/transport.js";

/** Six characters from the alphabet of 32, always with a letter. */
export function generateCode(): string {
  for (;;) {
    let code = "";
    for (let i = 0; i < CODE_LENGTH; i++) code += CODE_ALPHABET.charAt(randomInt(0, CODE_ALPHABET.length));
    if (isCodeFormat(code)) return code;
  }
}

export type ResolvedCode =
  | { kind: "scenario"; code: string; settings: string }
  | {
      kind: "class" | "group";
      code: string;
      sessionId: string;
      groupId: string | null;
      phase: Phase;
      scenarioCopy: string;
      versions: string;
      attempt: number;
      locked: boolean;
      createdAt: number;
      playStartedAt: number | null;
      joinsLocked: boolean;
    };

/**
 * Resolves a code, or null when no active thing holds it. Class and group codes follow their
 * session's effective expiry, and a scenario code its own. attempt_seeds is not read here.
 */
export async function resolveCode(db: Db, raw: string, now: number): Promise<ResolvedCode | null> {
  const code = normalizeCode(raw);
  const row = (
    await db.read(
      `SELECT c.kind, c.target_id, c.expires_at AS code_expires_at, sc.settings, sc.expires_at AS scenario_expires_at,
              g.id AS group_id, g.locked,
              s.id AS session_id, s.phase, s.scenario_copy, s.versions, s.attempt, s.expires_at, s.last_activity_at, s.created_at, s.play_started_at, s.joins_locked
       FROM codes c
       LEFT JOIN scenarios sc ON c.kind = 'scenario' AND sc.code = c.code
       LEFT JOIN groups g ON c.kind = 'group' AND g.id = c.target_id
       LEFT JOIN sessions s ON (c.kind = 'class' AND s.id = c.target_id) OR (c.kind = 'group' AND s.id = g.session_id)
       WHERE c.code = ?`,
      [code],
    )
  )[0];
  if (!row) return null;

  if (row["kind"] === "scenario") {
    if (row["settings"] === null) return null;
    for (const expiry of [row["code_expires_at"], row["scenario_expires_at"]]) {
      if (expiry !== null && now >= Number(expiry)) return null;
    }
    return { kind: "scenario", code, settings: String(row["settings"]) };
  }

  if (row["session_id"] === null) return null;
  const expiry = {
    phase: String(row["phase"]),
    expires_at: Number(row["expires_at"]),
    last_activity_at: Number(row["last_activity_at"]),
    created_at: Number(row["created_at"]),
  };
  if (isExpired(expiry, now)) return null;
  return {
    kind: row["kind"] as "class" | "group",
    code,
    sessionId: String(row["session_id"]),
    groupId: row["group_id"] === null ? null : String(row["group_id"]),
    phase: row["phase"] as Phase,
    scenarioCopy: String(row["scenario_copy"]),
    versions: String(row["versions"]),
    attempt: Number(row["attempt"]),
    locked: Number(row["locked"] ?? 0) === 1,
    createdAt: expiry.created_at,
    playStartedAt: row["play_started_at"] === null ? null : Number(row["play_started_at"]),
    joinsLocked: Number(row["joins_locked"] ?? 0) === 1,
  };
}
