/**
 * The reveal route, item 26, for the admin only. It publishes every group's decision and only this
 * attempt's secret seed. Every group's version moves, so each member's next poll carries the reveal,
 * and each browser computes the comparison itself. A retry after a lost reply gets the same answer.
 * Rooms off does not stop it, since polls still answer and the class should still see its result.
 * Server only.
 */
import type { Revealed } from "../../transport/transport.js";
import { requireAdmin } from "../auth.js";
import { readBody, Refusal, reply, type Deps } from "../http.js";
import { DECISIONS_SQL, SEEDS_SQL, toRevealed } from "./poll.js";

async function revealed(deps: Deps, sessionId: string, attempt: number): Promise<Revealed> {
  const [seeds, decisions] = await deps.db.readAll([
    { sql: SEEDS_SQL, args: [sessionId] },
    { sql: DECISIONS_SQL, args: [sessionId, attempt] },
  ]);
  return toRevealed(attempt, seeds?.[0], decisions ?? []);
}

export async function reveal(request: Request, deps: Deps): Promise<Response> {
  const admin = await requireAdmin(request, deps);
  await readBody(request);
  if (admin.phase === "ended") throw new Refusal("session_ended");
  if (admin.phase === "revealed" && admin.revealed_attempt === admin.attempt) return reply(await revealed(deps, admin.session_id, admin.attempt));
  if (admin.phase !== "decision") throw new Refusal("not_in_this_phase");

  const results = await deps.db.writeAll([
    {
      sql: "UPDATE sessions SET phase = 'revealed', revealed_attempt = attempt, version = version + 1 WHERE id = ? AND phase = 'decision' AND attempt = ? RETURNING attempt",
      args: [admin.session_id, admin.attempt],
    },
    {
      sql: "UPDATE groups SET version = version + 1 WHERE session_id = ? AND EXISTS (SELECT 1 FROM sessions WHERE id = ? AND phase = 'revealed' AND revealed_attempt = ?)",
      args: [admin.session_id, admin.session_id, admin.attempt],
    },
  ]);
  if ((results[0] ?? []).length === 0) {
    // Something moved since the check: another reveal won, or the session ended.
    const again = await requireAdmin(request, deps);
    if (again.phase === "revealed" && again.revealed_attempt === admin.attempt) return reply(await revealed(deps, admin.session_id, admin.attempt));
    throw new Refusal(again.phase === "ended" ? "session_ended" : "not_in_this_phase");
  }
  return reply(await revealed(deps, admin.session_id, admin.attempt));
}
