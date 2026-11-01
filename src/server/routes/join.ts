/**
 * The join route. A class code always starts a new group, and a group code joins an existing one.
 * Never returns an attempt seed. Server only.
 */
import type { Scenario, Versions } from "../../core/types";
import {
  cleanNickname, dealStations, MAX_GROUPS_PER_SESSION, sameVersions, SEATS_PER_GROUP,
  type JoinResponse,
} from "../../transport/transport";
import { hashToken, newToken } from "../auth";
import { resolveCode, type ResolvedCode } from "../codes";
import { isUniqueViolation, type Stmt } from "../db";
import { readBody, Refusal, reply, type Deps } from "../http";
import { checkRateLimit, recordFailure } from "../limits";

type SessionCode = Extract<ResolvedCode, { kind: "class" | "group" }>;
type NewMember = { id: string; token: string; tokenHash: string; nickname: string };

function memberInsert(member: NewMember, groupId: string, seat: number, stations: number[], onlyIfGroupExists: boolean): Stmt {
  const values = [member.id, groupId, member.nickname, member.tokenHash, seat, JSON.stringify(stations)];
  return onlyIfGroupExists
    ? {
        sql: `INSERT INTO members (id, group_id, nickname, token_hash, seat, stations)
              SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM groups WHERE id = ?)`,
        args: [...values, groupId],
      }
    : { sql: "INSERT INTO members (id, group_id, nickname, token_hash, seat, stations) VALUES (?, ?, ?, ?, ?, ?)", args: values };
}

/** One atomic batch. The first statement refuses at the group limit, and the rest do nothing if it did. */
async function startGroup(found: SessionCode, member: NewMember, deps: Deps) {
  const now = deps.now();
  for (let tries = 0; ; tries++) {
    const groupId = crypto.randomUUID();
    const groupCode = deps.newCode();
    try {
      const results = await deps.db.writeAll([
        {
          sql: `INSERT INTO groups (id, session_id, group_code, number, last_activity_at)
                SELECT ?, ?, ?, (SELECT COALESCE(MAX(number), 0) + 1 FROM groups WHERE session_id = ?), ?
                WHERE (SELECT COUNT(*) FROM groups WHERE session_id = ?) < ?`,
          args: [groupId, found.sessionId, groupCode, found.sessionId, now, found.sessionId, MAX_GROUPS_PER_SESSION],
        },
        {
          sql: "INSERT INTO codes (code, kind, target_id, expires_at) SELECT ?, 'group', ?, NULL WHERE EXISTS (SELECT 1 FROM groups WHERE id = ?)",
          args: [groupCode, groupId, groupId],
        },
        memberInsert(member, groupId, 1, [1, 2, 3], true),
        { sql: "UPDATE sessions SET version = version + 1 WHERE id = ? AND EXISTS (SELECT 1 FROM groups WHERE id = ?)", args: [found.sessionId, groupId] },
        { sql: "SELECT number, version FROM groups WHERE id = ?", args: [groupId] },
      ]);
      const row = results[4]?.[0];
      if (!row) throw new Refusal("session_full");
      return { groupId, groupCode, groupNumber: Number(row["number"]), seat: 1, stations: [1, 2, 3], version: Number(row["version"]) };
    } catch (error) {
      if (!isUniqueViolation(error) || tries >= 4) throw error;
    }
  }
}

/** Takes the lowest free seat and deals stations again by the new player count. A lost race for a seat tries again. */
async function joinGroup(found: SessionCode, member: NewMember, deps: Deps) {
  const groupId = String(found.groupId);
  for (let tries = 0; ; tries++) {
    const [groupRows, memberRows] = await deps.db.readAll([
      { sql: "SELECT group_code, number FROM groups WHERE id = ?", args: [groupId] },
      { sql: "SELECT id, seat FROM members WHERE group_id = ? AND left_at IS NULL", args: [groupId] },
    ]);
    const group = groupRows?.[0];
    const current = memberRows ?? [];
    if (!group) throw new Refusal("code_not_active");
    if (current.length >= SEATS_PER_GROUP) throw new Refusal("group_full");
    const taken = new Set(current.map((m) => Number(m["seat"])));
    let seat = 1;
    while (taken.has(seat)) seat++;
    const hands = dealStations([...taken, seat]);
    try {
      const results = await deps.db.writeAll([
        memberInsert(member, groupId, seat, hands.get(seat) ?? [], false),
        ...current.map((m) => ({
          sql: "UPDATE members SET stations = ? WHERE id = ?",
          args: [JSON.stringify(hands.get(Number(m["seat"])) ?? []), String(m["id"])],
        })),
        { sql: "UPDATE groups SET version = version + 1 WHERE id = ? RETURNING version", args: [groupId] },
        { sql: "UPDATE sessions SET version = version + 1 WHERE id = ?", args: [found.sessionId] },
      ]);
      return {
        groupId,
        groupCode: String(group["group_code"]),
        groupNumber: Number(group["number"]),
        seat,
        stations: hands.get(seat) ?? [],
        version: Number(results[results.length - 2]?.[0]?.["version"]),
      };
    } catch (error) {
      if (!isUniqueViolation(error) || tries >= 4) throw error;
    }
  }
}

export async function join(request: Request, deps: Deps): Promise<Response> {
  await checkRateLimit(request, deps, "join");
  const body = await readBody(request);
  if (typeof body["code"] !== "string") throw new Refusal("invalid_request");
  const nickname = cleanNickname(body["nickname"]);
  if (nickname === null) throw new Refusal("invalid_request");

  const found = await resolveCode(deps.db, body["code"], deps.now());
  // A scenario code "never joins a group".
  if (!found || found.kind === "scenario") {
    await recordFailure(request, deps, "join");
    throw new Refusal("code_not_active");
  }
  if (found.phase === "ended") throw new Refusal("session_ended");
  const versions = JSON.parse(found.versions) as Versions;
  if (body["versions"] !== undefined && !sameVersions(versions, body["versions"])) throw new Refusal("wrong_version");
  if (found.kind === "group" && found.locked) throw new Refusal("group_locked");

  const token = newToken();
  const member: NewMember = { id: crypto.randomUUID(), token, tokenHash: hashToken(token), nickname };
  const placed = found.kind === "class" ? await startGroup(found, member, deps) : await joinGroup(found, member, deps);
  const scenario = JSON.parse(found.scenarioCopy) as Scenario;
  const response: JoinResponse = {
    ...placed,
    scenario,
    versions,
    handPlaySeed: scenario.handPlaySeed,
    phase: found.phase,
    attempt: found.attempt,
    playerToken: token,
  };
  return reply(response);
}
