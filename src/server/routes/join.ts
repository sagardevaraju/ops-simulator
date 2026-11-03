/**
 * The join route. A class code always starts a group, reusing an abandoned empty one first, and a
 * group code joins an existing one. The client sends its own player token, so a retry after a lost
 * reply, or a reload, finds the same seat. Never returns an attempt seed. Server only.
 */
import type { Scenario, Versions } from "../../core/types.js";
import {
  cleanNickname, isPlayerToken, MAX_GROUPS_PER_SESSION, MAX_MEMBER_ROWS_PER_GROUP, PLAY_LIMIT_MS, sameVersions,
  SEATS_PER_GROUP, stationsAfterJoin,
  type JoinResponse,
} from "../../transport/transport.js";
import { findPlayer, hashToken, newToken, type PlayerView } from "../auth.js";
import { resolveCode, type ResolvedCode } from "../codes.js";
import { isUniqueViolation, lifeLimit, type Stmt } from "../db.js";
import { readBody, Refusal, reply, type Deps } from "../http.js";
import { checkClassJoins, failedGuess, recordClassJoin, requireRoomsOn, ROOMS_ON_SQL } from "../limits.js";

type SessionCode = Extract<ResolvedCode, { kind: "class" | "group" }>;
type NewMember = { id: string; token: string; tokenHash: string; nickname: string };
type Placed = { groupId: string; groupCode: string; groupNumber: number; seat: number; stations: number[]; version: number };

/** Stored rows may hold no more groups than this per session, so reuse and churn stay bounded (inferred). */
const MAX_GROUP_ROWS_PER_SESSION = 3 * MAX_GROUPS_PER_SESSION;
const TRIES = 5;

/** SQL true while the session can take a player. Every insert below carries it, so nothing lands after End session or the nightly clear. */
const SESSION_LIVE = `EXISTS (SELECT 1 FROM sessions WHERE id = ? AND phase <> 'ended') AND ${ROOMS_ON_SQL}`;
const ACTIVE_IN = (group: string) => `(SELECT COUNT(*) FROM members WHERE group_id = ${group} AND left_at IS NULL)`;
const ROWS_IN = (group: string) => `(SELECT COUNT(*) FROM members WHERE group_id = ${group})`;

function memberValues(member: NewMember, groupId: string, seat: number, stations: number[]) {
  return [member.id, groupId, member.nickname, member.tokenHash, seat, JSON.stringify(stations)];
}
const MEMBER_INSERT = "INSERT INTO members (id, group_id, nickname, token_hash, seat, stations) SELECT ?, ?, ?, ?, ?, ?";
const PLACED_SQL = "SELECT g.id, g.group_code, g.number, g.version, m.seat, m.stations FROM members m JOIN groups g ON g.id = m.group_id WHERE m.id = ?";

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

/** After a write that did nothing, says why: the session ended, rooms went off, or the group locked. */
async function recheck(found: SessionCode, deps: Deps): Promise<void> {
  const again = await resolveCode(deps.db, found.code, deps.now());
  if (!again || again.kind === "scenario") throw new Refusal("code_not_active");
  if (again.phase === "ended") throw new Refusal("session_ended");
  await requireRoomsOn(deps.db);
  if (again.kind === "group" && again.locked) throw new Refusal("group_locked");
}

/** An empty group nobody has played in yet, which a class code takes before making a new one. */
async function abandonedGroup(found: SessionCode, deps: Deps): Promise<string | null> {
  const row = (
    await deps.db.read(
      `SELECT g.id FROM groups g WHERE g.session_id = ? AND g.locked = 0 AND g.last_seq = 0
         AND ${ACTIVE_IN("g.id")} = 0 AND ${ROWS_IN("g.id")} < ?
       ORDER BY g.number LIMIT 1`,
      [found.sessionId, MAX_MEMBER_ROWS_PER_GROUP],
    )
  )[0];
  return row ? String(row["id"]) : null;
}

/** Takes over an abandoned group as its only player. Loses cleanly if someone else took it first. */
async function reuseGroup(found: SessionCode, groupId: string, member: NewMember, deps: Deps): Promise<Placed | null> {
  const results = await deps.db.writeAll([
    {
      sql: `${MEMBER_INSERT} WHERE ${SESSION_LIVE} AND ${ACTIVE_IN("?")} = 0 AND ${ROWS_IN("?")} < ?`,
      args: [...memberValues(member, groupId, 1, [1, 2, 3]), found.sessionId, groupId, groupId, MAX_MEMBER_ROWS_PER_GROUP],
    },
    { sql: "UPDATE groups SET version = version + 1 WHERE id = ? AND EXISTS (SELECT 1 FROM members WHERE id = ?)", args: [groupId, member.id] },
    { sql: "UPDATE sessions SET version = version + 1 WHERE id = ? AND EXISTS (SELECT 1 FROM members WHERE id = ?)", args: [found.sessionId, member.id] },
    { sql: PLACED_SQL, args: [member.id] },
  ]);
  const row = results[3]?.[0];
  return row ? toPlaced(row) : null;
}

/** Only groups with an active member count toward the 30. */
async function newGroup(found: SessionCode, member: NewMember, deps: Deps): Promise<Placed | null> {
  const groupId = crypto.randomUUID();
  const groupCode = deps.newCode();
  const activeGroups = `(SELECT COUNT(DISTINCT m.group_id) FROM members m JOIN groups g ON g.id = m.group_id WHERE g.session_id = ? AND m.left_at IS NULL)`;
  const groupMade = "EXISTS (SELECT 1 FROM groups WHERE id = ?)";
  const results = await deps.db.writeAll([
    {
      sql: `INSERT INTO groups (id, session_id, group_code, number, last_activity_at)
            SELECT ?, ?, ?, (SELECT COALESCE(MAX(number), 0) + 1 FROM groups WHERE session_id = ?), ?
            WHERE ${SESSION_LIVE} AND ${activeGroups} < ? AND (SELECT COUNT(*) FROM groups WHERE session_id = ?) < ?`,
      args: [groupId, found.sessionId, groupCode, found.sessionId, deps.now(), found.sessionId, found.sessionId, MAX_GROUPS_PER_SESSION, found.sessionId, MAX_GROUP_ROWS_PER_SESSION],
    },
    { sql: `INSERT INTO codes (code, kind, target_id, expires_at) SELECT ?, 'group', ?, NULL WHERE ${groupMade}`, args: [groupCode, groupId, groupId] },
    { sql: `${MEMBER_INSERT} WHERE ${groupMade}`, args: [...memberValues(member, groupId, 1, [1, 2, 3]), groupId] },
    { sql: `UPDATE sessions SET version = version + 1 WHERE id = ? AND ${groupMade}`, args: [found.sessionId, groupId] },
    { sql: PLACED_SQL, args: [member.id] },
  ]);
  const row = results[4]?.[0];
  return row ? toPlaced(row) : null;
}

async function startGroup(found: SessionCode, member: NewMember, deps: Deps): Promise<Placed> {
  for (let tries = 0; tries < TRIES; tries++) {
    const empty = await abandonedGroup(found, deps);
    let placed: Placed | null;
    try {
      placed = empty ? await reuseGroup(found, empty, member, deps) : await newGroup(found, member, deps);
    } catch (error) {
      // A group code collided, or a second send of this join got in first. The caller sorts out the second.
      if (!isUniqueViolation(error) || (await findPlayer(deps.db, member.token))) throw error;
      continue;
    }
    if (placed) return placed;
    await recheck(found, deps);
    if (!empty) throw new Refusal("session_full");
  }
  throw new Refusal("session_full");
}

/** Takes the lowest free seat. The insert holds only if the group still looks as it was read, so a lost race reads again. */
async function joinGroup(found: SessionCode, member: NewMember, deps: Deps): Promise<Placed> {
  const groupId = String(found.groupId);
  for (let tries = 0; tries < TRIES; tries++) {
    const [groupRows, memberRows] = await deps.db.readAll([
      { sql: "SELECT locked FROM groups WHERE id = ?", args: [groupId] },
      { sql: "SELECT id, seat, stations, left_at FROM members WHERE group_id = ?", args: [groupId] },
    ]);
    const group = groupRows?.[0];
    if (!group) throw new Refusal("code_not_active");
    if (Number(group["locked"]) === 1) throw new Refusal("group_locked");
    const all = memberRows ?? [];
    const active = all.filter((m) => m["left_at"] === null);
    if (active.length >= SEATS_PER_GROUP || all.length >= MAX_MEMBER_ROWS_PER_GROUP) throw new Refusal("group_full");
    const current = new Map(active.map((m) => [Number(m["seat"]), JSON.parse(String(m["stations"])) as number[]]));
    let seat = 1;
    while (current.has(seat)) seat++;
    const hands = stationsAfterJoin(current, seat);
    const joined = "EXISTS (SELECT 1 FROM members WHERE id = ?)";
    try {
      const results = await deps.db.writeAll([
        {
          sql: `${MEMBER_INSERT} WHERE ${SESSION_LIVE} AND EXISTS (SELECT 1 FROM groups WHERE id = ? AND locked = 0)
                AND ${ACTIVE_IN("?")} = ? AND ${ROWS_IN("?")} = ?`,
          args: [...memberValues(member, groupId, seat, hands.get(seat) ?? []), found.sessionId, groupId, groupId, active.length, groupId, all.length],
        },
        ...active.map((m) => ({
          sql: `UPDATE members SET stations = ? WHERE id = ? AND ${joined}`,
          args: [JSON.stringify(hands.get(Number(m["seat"])) ?? []), String(m["id"]), member.id],
        })),
        { sql: `UPDATE groups SET version = version + 1 WHERE id = ? AND ${joined}`, args: [groupId, member.id] },
        { sql: `UPDATE sessions SET version = version + 1 WHERE id = ? AND ${joined}`, args: [found.sessionId, member.id] },
        { sql: PLACED_SQL, args: [member.id] },
      ] satisfies Stmt[]);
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

  if (found.phase === "ended" || deps.now() >= found.createdAt + PLAY_LIMIT_MS) throw new Refusal("session_ended");
  await requireRoomsOn(deps.db);
  const versions = JSON.parse(found.versions) as Versions;
  if (body["versions"] !== undefined && !sameVersions(versions, body["versions"])) throw new Refusal("wrong_version");
  if (found.kind === "group" && found.locked) throw new Refusal("group_locked");
  if (found.kind === "class") await checkClassJoins(request, deps, found.sessionId);

  const member: NewMember = { id: crypto.randomUUID(), token, tokenHash: hashToken(token), nickname };
  let placed: Placed;
  try {
    placed = found.kind === "class" ? await startGroup(found, member, deps) : await joinGroup(found, member, deps);
  } catch (error) {
    // Two sends of one join raced, and the other got in first. Answer with its seat.
    const winner = await findPlayer(deps.db, token);
    if (winner) return finish(await rejoin(winner, found, deps));
    throw error;
  }
  if (found.kind === "class") await recordClassJoin(request, deps, found.sessionId, lifeLimit(found.createdAt));
  return finish(placed);
}
