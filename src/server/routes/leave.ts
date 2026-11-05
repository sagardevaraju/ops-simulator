/** The leave route. The row stays, marked left, so chat stays attached until "End session". Server only. */
import { bearerToken, findPlayer } from "../auth.js";
import { isExpired } from "../db.js";
import { Refusal, reply, type Deps } from "../http.js";

export async function leave(request: Request, deps: Deps): Promise<Response> {
  const token = bearerToken(request);
  if (!token) throw new Refusal("missing_token");
  const player = await findPlayer(deps.db, token);
  if (!player) throw new Refusal("invalid_token");
  const now = deps.now();
  if (isExpired(player, now)) throw new Refusal("token_expired");
  // A retry after a lost reply is fine, and so is leaving a session that has ended.
  if (player.left_at !== null || player.phase === "ended") return reply({});
  await deps.db.writeAll([
    { sql: "UPDATE members SET left_at = ?, stations = '[]' WHERE id = ?", args: [now, player.member_id] },
    { sql: "UPDATE groups SET version = version + 1 WHERE id = ?", args: [player.group_id] },
    { sql: "UPDATE sessions SET version = version + 1 WHERE id = ?", args: [player.session_id] },
  ]);
  return reply({});
}
