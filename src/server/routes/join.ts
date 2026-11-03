/**
 * The join route. A class code always starts a new group, and a group code joins an existing one.
 * A group is never handed to strangers, so an emptied group is not reused. It simply stops counting
 * toward the 30. The client sends its own player token, so a retry after a lost reply, or a reload,
 * finds the same seat. Every limit is checked inside the same batch as the insert, so parallel
 * joins cannot slip past one. Never returns an attempt seed. Server only.
 */
import type { Scenario, Versions } from "../../core/types.js";
import {
  cleanNickname, isPlayerToken, MAX_GROUPS_PER_SESSION, MAX_MEMBER_ROWS_PER_GROUP, playIsOver, sameVersions,
  SEATS_PER_GROUP, stationsAfterJoin,
  type JoinResponse,
} from "../../transport/transport.js";
import { findPlayer, hashToken, newToken, type PlayerView } from "../auth.js";
import { resolveCode, type ResolvedCode } from "../codes.js";
import { isUniqueViolation, type Stmt } from "../db.js";
import { readBody, Refusal, reply, type Deps } from "../http.js";
import { addressKey, failedGuess, MAX_CLASS_JOINS_PER_ADDRESS, MAX_MEMBER_ROWS_PER_ADDRESS, requireRoomsOn, ROOMS_ON_SQL } from "../limits.js";

type SessionCode = Extract<ResolvedCode, { kind: "class" | "group" }>;
type NewMember = { id: string; token: string; tokenHash: string; nickname: string; from: string };
type Placed = { groupId: string; groupCode: string; groupNumber: number; seat: number; stations: number[]; version: number };

/** Stored rows may hold no more groups than this per session, so churn stays bounded (inferred). */
export const MAX_GROUP_ROWS_PER_SESSION = 3 * MAX_GROUPS_PER_SESSION;
const TRIES = 5;

/** SQL true while the session can take a player. Every insert below carries it, so nothing lands after End session or the nightly clear. */
const SESSION_LIVE = `EXISTS (SELECT 1 FROM sessions WHERE id = ? AND phase <> 'ended') AND ${ROOMS_ON_SQL}`;
const ACTIVE_IN = (group: string) => `(SELECT COUNT(*) FROM members WHERE group_id = ${group} AND left_at IS NULL)`;
const ROWS_IN = (group: string) => `(SELECT COUNT(*) FROM members WHERE group_id = ${group})`;
/** Groups in a session with a player in them. Only these count toward the 30. */
const ACTIVE_GROUPS = `(SELECT COUNT(DISTINCT m.group_id) FROM members m JOIN groups g ON g.id = m.group_id WHERE g.session_id = ? AND m.left_at IS NULL)`;
/** Groups one address started in a session that still have a player. */
const STARTED_BY = `(SELECT COUNT(*) FROM groups g WHERE g.session_id = ? AND g.started_by = ?
  AND EXISTS (SELECT 1 FROM members m WHERE m.group_id = g.id AND m.left_at IS NULL))`;

const MEMBER_INSERT = "INSERT INTO members (id, group_id, nickname, token_hash, seat, stations, joined_from) SELECT ?, ?, ?, ?, ?, ?, ?";
const memberValues = (m: NewMember, groupId: string, seat: number, stations: number[]) => [m.id, groupId, m.nickname, m.tokenHash, seat, JSON.stringify(stations), m.from];
const PLACED_SQL = "SELECT g.id, g.group_code, g.number, g.version, m.seat, m.stations FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?";
const JOINED = "EXISTS (SELECT 1 FROM members WHERE id = ?)";

function toPlaced(row: Record<string, unknown>): Placed {
  return {
    groupId: String(row["id"]),
    groupCode: String(row["group_code"]),
    groupNumber: Number(row["number"]),
    seat: Number(row["seat"]),
    stations: JSON.parse(String(row["stations"])) as number[],
    version: Number(row["version"]),
  };
}

/** The session bumps that follow any join, each only if the member went in. The first join starts play time. */
function afterJoin(found: SessionCode, member: NewMember, now: number): Stmt[] {
  return [
    { sql: `UPDATE sessions SET version = version + 1 WHERE id = ? AND ${JOINED}`, args: [found.sessionId, member.id] },
    { sql: `UPDATE sessions SET play_started_at = ? WHERE id = ? AND play_started_at IS NULL AND ${JOINED}`, args: [now, found.sessionId, member.id] },
    { sql: PLACED_SQL, args: [member.id] },
  ];
}

/** After a write that did nothing, says why: the session ended, rooms went off, or the group locked. */
async function recheck(found: SessionCode, deps: Deps): Promise<void> {
  const again = await resolveCode(deps.db, found.code, deps.now());
  if (!again || again.kind === "scenario") throw new Refusal("code_not_active");
  if (again.phase === "ended" || playIsOver(again.playStartedAt, deps.now())) throw new Refusal("session_ended");
  await requireRoomsOn(deps.db);
  if (again.kind === "group" && again.locked) throw new Refusal("group_locked");
}

async function startGroup(found: SessionCode, member: NewMember, deps: Deps): Promise<Placed> {
  for (let tries = 0; tries < TRIES; tries++) {
    const groupId = crypto.randomUUID();
    const groupCode = deps.newCode();
    const made = "EXISTS (SELECT 1 FROM groups WHERE id = ?)";
    let results: Awaited<ReturnType<Deps["db"]["writeAll"]>>;
    try {
      results = await deps.db.writeAll([
        {
          sql: `INSERT INTO groups (id, session_id, group_code, number, started_by, last_activity_at)
                SELECT ?, ?, ?, (SELECT COALESCE(MAX(number), 0) + 1 FROM groups WHERE session_id = ?), ?, ?
                WHERE ${SESSION_LIVE} AND ${ACTIVE_GROUPS} < ? AND (SELECT COUNT(*) FROM groups WHERE session_id = ?) < ?
                  AND ${STARTED_BY} < ?`,
          args: [
            groupId, found.sessionId, groupCode, found.sessionId, member.from, deps.now(),
            found.sessionId, found.sessionId, MAX_GROUPS_PER_SESSION, found.sessionId, MAX_GROUP_ROWS_PER_SESSION,
            found.sessionId, member.from, MAX_CLASS_JOINS_PER_ADDRESS,
          ],
        },
        { sql: `INSERT INTO codes (code, kind, target_id, expires_at) SELECT ?, 'group', ?, NULL WHERE ${made}`, args: [groupCode, groupId, groupId] },
        { sql: `${MEMBER_INSERT} WHERE ${made}`, args: [...memberValues(member, groupId, 1, [1, 2, 3]), groupId] },
        ...afterJoin(found, member, deps.now()),
      ]);
    } catch (error) {
      // A group code collided, or a second send of this join got in first. The caller sorts out the second.
      if (!isUniqueViolation(error) || (await findPlayer(deps.db, member.token))) throw error;
      continue;
    }
    const row = results[results.length - 1]?.[0];
    if (row) return toPlaced(row);
    await recheck(found, deps);
    const used = await deps.db.read(`SELECT ${STARTED_BY} AS n`, [found.sessionId, member.from]);
    if (Number(used[0]?.["n"] ?? 0) >= MAX_CLASS_JOINS_PER_ADDRESS) throw new Refusal("rate_limited");
    throw new Refusal("session_full");
  }
  throw new Refusal("session_full");
}

/**
 * Takes the lowest free seat. The insert holds only if the group's active and total row counts are
 * still those read, so every limit on the group's own rows, including the 6 per address, was
 * checked on current rows, and a lost race reads again. A group nobody is in counts toward the 30
 * again once someone joins it, and other groups can change that count, so it is checked in the insert.
 */
async function joinGroup(found: SessionCode, member: NewMember, deps: Deps): Promise<Placed> {
  const groupId = String(found.groupId);
  for (let tries = 0; tries < TRIES; tries++) {
    const [groupRows, memberRows, activeGroupRows] = await deps.db.readAll([
      { sql: "SELECT locked FROM groups WHERE id = ?", args: [groupId] },
      { sql: "SELECT id, seat, stations, left_at, joined_from FROM members WHERE group_id = ?", args: [groupId] },
      { sql: `SELECT ${ACTIVE_GROUPS} AS n`, args: [found.sessionId] },
    ]);
    const group = groupRows?.[0];
    if (!group) throw new Refusal("code_not_active");
    if (Number(group["locked"]) === 1) throw new Refusal("group_locked");
    const all = memberRows ?? [];
    const active = all.filter((m) => m["left_at"] === null);
    const fromHere = all.filter((m) => m["joined_from"] === member.from).length;
    if (active.length >= SEATS_PER_GROUP || all.length >= MAX_MEMBER_ROWS_PER_GROUP || fromHere >= MAX_MEMBER_ROWS_PER_ADDRESS) {
      throw new Refusal("group_full");
    }
    if (active.length === 0 && Number(activeGroupRows?.[0]?.["n"]) >= MAX_GROUPS_PER_SESSION) throw new Refusal("session_full");
    const current = new Map(active.map((m) => [Number(m["seat"]), JSON.parse(String(m["stations"])) as number[]]));
    let seat = 1;
    while (current.has(seat)) seat++;
    const hands = stationsAfterJoin(current, seat);
    try {
      const results = await deps.db.writeAll([
        {
          sql: `${MEMBER_INSERT} WHERE ${SESSION_LIVE} AND EXISTS (SELECT 1 FROM groups WHERE id = ? AND locked = 0)
                AND ${ACTIVE_IN("?")} = ? AND ${ROWS_IN("?")} = ?
                AND (${ACTIVE_IN("?")} > 0 OR ${ACTIVE_GROUPS} < ?)`,
          args: [
            ...memberValues(member, groupId, seat, hands.get(seat) ?? []), found.sessionId, groupId,
            groupId, active.length, groupId, all.length,
            groupId, found.sessionId, MAX_GROUPS_PER_SESSION,
          ],
        },
        ...active.map((m) => ({
          sql: `UPDATE members SET stations = ? WHERE id = ? AND ${JOINED}`,
          args: [JSON.stringify(hands.get(Number(m["seat"])) ?? []), String(m["id"]), member.id],
        })),
        { sql: `UPDATE groups SET version = version + 1 WHERE id = ? AND ${JOINED}`, args: [groupId, member.id] },
        ...afterJoin(found, member, deps.now()),
      ]);
      const row = results[results.length - 1]?.[0];
      if (row) return toPlaced(row);
    } catch (error) {
      if (!isUniqueViolation(error)) throw error;
    }
    await recheck(found, deps);
  }
  throw new Refusal("group_full");
}

/** The token already holds a seat: a retry or a reload. Hands back that same seat if it belongs to this code. */
async function rejoin(held: PlayerView, found: SessionCode, deps: Deps): Promise<Placed> {
  if (held.left_at !== null) throw new Refusal("removed_from_group");
  const mine = found.kind === "group" ? held.group_id === found.groupId : held.session_id === found.sessionId;
  if (!mine) throw new Refusal("wrong_group");
  const row = (await deps.db.read(PLACED_SQL, [held.member_id]))[0];
  if (!row) throw new Refusal("invalid_token");
  return toPlaced(row);
}

export async function join(request: Request, deps: Deps): Promise<Response> {
  const body = await readBody(request);
  if (typeof body["code"] !== "string") throw new Refusal("invalid_request");
  const nickname = cleanNickname(body["nickname"]);
  if (nickname === null) throw new Refusal("invalid_request");
  // polling.ts always sends a token. Without one the server makes one, and the join cannot be retried safely.
  if (body["playerToken"] !== undefined && !isPlayerToken(body["playerToken"])) throw new Refusal("invalid_request");
  const token = isPlayerToken(body["playerToken"]) ? body["playerToken"] : newToken();

  // The code is checked first, so the failure limit never refuses a correct code.
  const found = await resolveCode(deps.db, body["code"], deps.now());
  // A scenario code "never joins a group".
  if (!found || found.kind === "scenario") return failedGuess(request, deps, "join");

  const finish = (placed: Placed): Response => {
    const scenario = JSON.parse(found.scenarioCopy) as Scenario;
    const response: JoinResponse = {
      ...placed,
      scenario,
      versions: JSON.parse(found.versions) as Versions,
      handPlaySeed: scenario.handPlaySeed,
      phase: found.phase,
      attempt: found.attempt,
      playerToken: token,
    };
    return reply(response);
  };

  const held = await findPlayer(deps.db, token);
  if (held) return finish(await rejoin(held, found, deps));

  if (found.phase === "ended" || playIsOver(found.playStartedAt, deps.now())) throw new Refusal("session_ended");
  await requireRoomsOn(deps.db);
  const versions = JSON.parse(found.versions) as Versions;
  if (body["versions"] !== undefined && !sameVersions(versions, body["versions"])) throw new Refusal("wrong_version");
  if (found.kind === "group" && found.locked) throw new Refusal("group_locked");

  const member: NewMember = { id: crypto.randomUUID(), token, tokenHash: hashToken(token), nickname, from: addressKey(request, deps) };
  try {
    return finish(found.kind === "class" ? await startGroup(found, member, deps) : await joinGroup(found, member, deps));
  } catch (error) {
    // Two sends of one join raced, and the other got in first. Answer with its seat.
    const winner = await findPlayer(deps.db, token);
    if (winner) return finish(await rejoin(winner, found, deps));
    throw error;
  }
}
