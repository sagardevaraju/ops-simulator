/** Token hashing and credential checks. The server takes group and role only from a token. Server only. */
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { isExpired, type Db } from "./db.js";
import { Refusal, type Deps } from "./http.js";
import type { Versions } from "../core/types.js";
import type { Phase } from "../transport/transport.js";

export const ADMIN_COOKIE = "admin_token";

/** 256 random bits, above the design's floor of 128. Clients make their own with newPlayerToken. */
export function newToken(): string {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string): string {
  return createHash("sha256").update(token).digest("hex");
}

export function bearerToken(request: Request): string | null {
  const header = request.headers.get("authorization");
  const match = header?.match(/^Bearer\s+(.+)$/);
  return match?.[1] ?? null;
}

export function adminCookie(request: Request): string | null {
  for (const part of (request.headers.get("cookie") ?? "").split(";")) {
    const [name, value] = part.trim().split("=");
    if (name === ADMIN_COOKIE && value) return value;
  }
  return null;
}

/** Compares through hashes, so the time taken says nothing about the secret. An empty secret never matches. */
export function secretMatches(given: string | null, secret: string): boolean {
  if (!given || !secret) return false;
  return timingSafeEqual(createHash("sha256").update(given).digest(), createHash("sha256").update(secret).digest());
}

export function requireInstructor(request: Request, deps: Deps): void {
  const given = bearerToken(request);
  if (!given) throw new Refusal("missing_token");
  if (!secretMatches(given, deps.instructorCode)) throw new Refusal("invalid_instructor_code");
}

/** Every session field a player route may see. attempt_seeds is left out on purpose, and only reveal in poll reads it. */
export type SessionView = {
  session_id: string;
  phase: Phase;
  attempt: number;
  revealed_attempt: number | null;
  expires_at: number;
  last_activity_at: number;
  created_at: number;
  play_started_at: number | null;
  versions: Versions;
};
export type PlayerView = SessionView & {
  member_id: string;
  seat: number;
  stations: number[];
  left_at: number | null;
  group_id: string;
  version: number;
  last_seq: number;
  summary: string | null;
  last_hash: number | null;
  flagged: number;
};

const SESSION_COLUMNS =
  "s.id AS session_id, s.phase, s.attempt, s.revealed_attempt, s.expires_at, s.last_activity_at, s.created_at, s.play_started_at, s.versions";

function toSessionView(row: Record<string, unknown>): SessionView {
  return {
    session_id: String(row["session_id"]),
    phase: row["phase"] as Phase,
    attempt: Number(row["attempt"]),
    revealed_attempt: row["revealed_attempt"] === null ? null : Number(row["revealed_attempt"]),
    expires_at: Number(row["expires_at"]),
    last_activity_at: Number(row["last_activity_at"]),
    created_at: Number(row["created_at"]),
    play_started_at: row["play_started_at"] === null ? null : Number(row["play_started_at"]),
    versions: JSON.parse(String(row["versions"])) as Versions,
  };
}

/** The one statement a poll reads: 3 indexed rows, by token hash then by key. */
const PLAYER_SQL = `
  SELECT m.id AS member_id, m.seat, m.stations, m.left_at,
         g.id AS group_id, g.version, g.last_seq, g.summary, g.last_hash, g.flagged, ${SESSION_COLUMNS}
  FROM members m
  JOIN groups g ON g.id = m.group_id
  JOIN sessions s ON s.id = g.session_id
  WHERE m.token_hash = ?`;

export async function findPlayer(db: Db, token: string): Promise<PlayerView | null> {
  const row = (await db.read(PLAYER_SQL, [hashToken(token)]))[0];
  if (!row) return null;
  return {
    ...toSessionView(row),
    member_id: String(row["member_id"]),
    seat: Number(row["seat"]),
    stations: JSON.parse(String(row["stations"])) as number[],
    left_at: row["left_at"] === null ? null : Number(row["left_at"]),
    group_id: String(row["group_id"]),
    version: Number(row["version"]),
    last_seq: Number(row["last_seq"]),
    summary: row["summary"] === null ? null : String(row["summary"]),
    last_hash: row["last_hash"] === null ? null : Number(row["last_hash"]),
    flagged: Number(row["flagged"]),
  };
}

/** A token holder still in a live session, or the refusal that says why not. Expiry comes first, as every read must check it. */
export async function requirePlayer(request: Request, deps: Deps): Promise<PlayerView> {
  const token = bearerToken(request);
  if (!token) throw new Refusal("missing_token");
  const player = await findPlayer(deps.db, token);
  if (!player) throw new Refusal("invalid_token");
  if (isExpired(player, deps.now())) throw new Refusal("token_expired");
  if (player.left_at !== null) throw new Refusal("removed_from_group");
  return player;
}

/**
 * The asker as a live player of this group, or null. Poll asks this before the admin cookie, so a
 * student tab in the instructor's own browser still reads the chat as that student.
 */
export async function playerIn(request: Request, deps: Deps, groupId: string): Promise<PlayerView | null> {
  const token = bearerToken(request);
  if (!token) return null;
  const player = await findPlayer(deps.db, token);
  if (!player || isExpired(player, deps.now()) || player.left_at !== null || player.group_id !== groupId) return null;
  return player;
}

export type AdminView = SessionView & { group_id: string | null; version: number | null; last_seq: number | null };

/** The admin's session from the cookie, with the named group only if that group is in this session. */
export async function findAdmin(db: Db, token: string, groupId: string): Promise<AdminView | null> {
  const row = (
    await db.read(
      `SELECT ${SESSION_COLUMNS}, g.id AS group_id, g.version, g.last_seq
       FROM sessions s LEFT JOIN groups g ON g.id = ? AND g.session_id = s.id
       WHERE s.admin_token_hash = ?`,
      [groupId, hashToken(token)],
    )
  )[0];
  if (!row) return null;
  return {
    ...toSessionView(row),
    group_id: row["group_id"] === null ? null : String(row["group_id"]),
    version: row["version"] === null ? null : Number(row["version"]),
    last_seq: row["last_seq"] === null ? null : Number(row["last_seq"]),
  };
}

/**
 * For the admin routes, which items 26 and 32 add. A player token gets not_admin, a bad or stale
 * cookie gets invalid_admin_token, and no credential at all gets missing_token.
 */
export async function requireAdmin(request: Request, deps: Deps): Promise<AdminView> {
  const cookie = adminCookie(request);
  if (!cookie) {
    if (bearerToken(request)) throw new Refusal("not_admin");
    throw new Refusal("missing_token");
  }
  const admin = await findAdmin(deps.db, cookie, "");
  if (!admin) throw new Refusal("invalid_admin_token");
  if (isExpired(admin, deps.now())) throw new Refusal("token_expired");
  return admin;
}
