/**
 * The chat route, item 35. A member posts to their own group, and the admin to any group in their
 * session, named in the body. Nobody else can post, and the combined poll is the only way to read.
 * Text is stored as given, up to 500 characters, and every screen shows it as plain text. Each
 * player may post once a second, and the admin once a second in each group. The check and the
 * insert are one statement, so two sends at once cannot both slip under the limit.
 *
 * A message moves its group's version, so the next poll carries it, and counts as activity. It does
 * not move the session version, since no summary changes. Server only.
 */
import type { Versions } from "../../core/types.js";
import { CHAT_INTERVAL_MS, cleanChat, playIsOver, sameVersions } from "../../transport/transport.js";
import { adminCookie, bearerToken, findAdmin, requirePlayer } from "../auth.js";
import { isExpired, type Stmt } from "../db.js";
import { readBody, Refusal, reply, type Deps } from "../http.js";
import { ACTIVITY_THROTTLE_MS, requireRoomsOn, ROOMS_ON_SQL } from "../limits.js";

type Poster = { sessionId: string; groupId: string; memberId: string | null; versions: Versions };

/**
 * Who is posting. As in the poll route, the admin cookie wins when it is good for the named group,
 * so a stale player token left in the same browser cannot lock the admin out.
 */
async function poster(request: Request, body: Record<string, unknown>, deps: Deps): Promise<Poster> {
  const groupId = body["groupId"];
  const cookie = adminCookie(request);
  if (cookie && typeof groupId === "string") {
    const admin = await findAdmin(deps.db, cookie, groupId);
    if (admin && !isExpired(admin, deps.now()) && admin.group_id !== null) {
      if (admin.phase === "ended") throw new Refusal("session_ended");
      return { sessionId: admin.session_id, groupId: admin.group_id, memberId: null, versions: admin.versions };
    }
    if (!bearerToken(request)) {
      if (!admin) throw new Refusal("invalid_admin_token");
      if (isExpired(admin, deps.now())) throw new Refusal("token_expired");
      throw new Refusal("wrong_group");
    }
  }
  const player = await requirePlayer(request, deps);
  // The group comes only from the token. A body that names another group is refused, not rerouted.
  if (groupId !== undefined && groupId !== null && groupId !== player.group_id) throw new Refusal("wrong_group");
  if (player.phase === "ended" || playIsOver(player.play_started_at, deps.now())) throw new Refusal("session_ended");
  return { sessionId: player.session_id, groupId: player.group_id, memberId: player.member_id, versions: player.versions };
}

export async function chat(request: Request, deps: Deps): Promise<Response> {
  const body = await readBody(request);
  const from = await poster(request, body, deps);
  if (!sameVersions(from.versions, body["versions"])) throw new Refusal("wrong_version");
  const text = cleanChat(body["text"]);
  if (text === null) throw new Refusal("invalid_request");
  await requireRoomsOn(deps.db);

  const now = deps.now();
  const since = now - CHAT_INTERVAL_MS;
  // A player's last message, or the admin's last in this group.
  const recent =
    from.memberId === null
      ? "SELECT 1 FROM chat_messages WHERE group_id = ? AND member_id IS NULL AND created_at > ?"
      : "SELECT 1 FROM chat_messages WHERE member_id = ? AND created_at > ?";
  const live =
    from.memberId === null
      ? "EXISTS (SELECT 1 FROM sessions WHERE id = ? AND phase <> 'ended')"
      : "EXISTS (SELECT 1 FROM members m JOIN groups g ON g.id = m.group_id JOIN sessions s ON s.id = g.session_id WHERE m.id = ? AND m.left_at IS NULL AND s.phase <> 'ended')";
  const stmts: Stmt[] = [
    {
      sql: `INSERT INTO chat_messages (group_id, member_id, text, created_at)
            SELECT ?, ?, ?, ? WHERE ${live} AND ${ROOMS_ON_SQL} AND NOT EXISTS (${recent})
            RETURNING id`,
      args: [from.groupId, from.memberId, text, now, from.memberId ?? from.sessionId, from.memberId ?? from.groupId, since],
    },
  ];
  const landed = "EXISTS (SELECT 1 FROM chat_messages WHERE group_id = ? AND created_at = ? AND member_id IS ?)";
  const mine = [from.groupId, now, from.memberId];
  stmts.push(
    { sql: `UPDATE groups SET version = version + 1, last_activity_at = ? WHERE id = ? AND ${landed}`, args: [now, from.groupId, ...mine] },
    {
      sql: `UPDATE sessions SET last_activity_at = ? WHERE id = ? AND last_activity_at <= ? AND ${landed}`,
      args: [now, from.sessionId, now - ACTIVITY_THROTTLE_MS, ...mine],
    },
  );
  if (from.memberId !== null) stmts.push({ sql: `UPDATE members SET last_chat_at = ? WHERE id = ? AND ${landed}`, args: [now, from.memberId, ...mine] });

  const results = await deps.db.writeAll(stmts);
  const id = results[0]?.[0]?.["id"];
  if (id !== undefined) return reply({ messageId: Number(id) });

  // Nothing landed. Say why: the session ended, rooms went off, the player left, or the limit.
  if (from.memberId !== null) await requirePlayer(request, deps);
  await requireRoomsOn(deps.db);
  const ended = await deps.db.read("SELECT 1 FROM sessions WHERE id = ? AND phase = 'ended'", [from.sessionId]);
  if (ended.length > 0) throw new Refusal("session_ended");
  throw new Refusal("rate_limited", CHAT_INTERVAL_MS);
}
