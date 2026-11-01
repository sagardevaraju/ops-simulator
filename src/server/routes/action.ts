/** The action route: appends one action to the group's ordered log. It never runs the engine. Server only. */
import type { Action, ActionBody } from "../../core/types";
import { actingStation, parseClientAction, phaseAllows, sameVersions } from "../../transport/transport";
import { requirePlayer, type PlayerView } from "../auth";
import { isUniqueViolation, type Db } from "../db";
import { readBody, Refusal, reply, type Deps } from "../http";
import { ACTIVITY_THROTTLE_MS } from "../limits";

async function originalSeq(db: Db, groupId: string, actionId: string): Promise<number | null> {
  const row = (await db.read("SELECT seq FROM actions WHERE group_id = ? AND action_id = ?", [groupId, actionId]))[0];
  return row ? Number(row["seq"]) : null;
}

async function hasCommitted(db: Db, player: PlayerView): Promise<boolean> {
  const rows = await db.read("SELECT 1 FROM decisions WHERE group_id = ? AND attempt = ?", [player.group_id, player.attempt]);
  return rows.length > 0;
}

/** Every check that depends on who is asking and when. The order is the order a player would want to hear about them. */
async function checkAllowed(action: Action, player: PlayerView, db: Db): Promise<void> {
  if (player.phase === "ended") throw new Refusal("session_ended");
  if (action.seat !== player.seat) throw new Refusal("wrong_seat");
  const station = actingStation(action);
  if (station !== null && !player.stations.includes(station)) throw new Refusal("wrong_seat");
  if (action.kind === "rewind" && (await hasCommitted(db, player))) throw new Refusal("rewind_after_commit");
  if (!phaseAllows(action.kind, player.phase)) throw new Refusal("not_in_this_phase");
  if (action.kind === "propose" && (await hasCommitted(db, player))) throw new Refusal("already_committed");
  if (action.seq !== player.last_seq + 1) throw new Refusal("sequence_conflict");
}

export async function sendAction(request: Request, deps: Deps): Promise<Response> {
  const player = await requirePlayer(request, deps);
  const body = await readBody(request);
  const action = parseClientAction(body["action"]);
  if (!action) throw new Refusal("invalid_request");
  if (!sameVersions(player.versions, body["versions"])) throw new Refusal("wrong_version");
  // The group comes only from the token. A body that names another group is refused, not rerouted.
  if (body["groupId"] !== undefined && body["groupId"] !== player.group_id) throw new Refusal("wrong_group");

  // A retry after a lost reply does nothing twice, even if the session has moved on since.
  const before = await originalSeq(deps.db, player.group_id, action.actionId);
  if (before !== null) return reply({ seq: before, version: player.version });

  await checkAllowed(action, player, deps.db);

  const now = deps.now();
  const summary = JSON.stringify(action.summary);
  const summaryChanged = summary !== player.summary ? 1 : 0;
  const { seq, actionId, hash, flagged } = action;
  const payload: ActionBody & { seat: number; round: number } = withoutEnvelope(action);
  try {
    const results = await deps.db.writeAll([
      {
        sql: "INSERT INTO actions (group_id, seq, action_id, payload, hash, summary, flagged, created_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?)",
        args: [player.group_id, seq, actionId, JSON.stringify(payload), hash, summary, flagged ? 1 : 0, now],
      },
      {
        sql: `UPDATE groups SET version = version + 1, last_seq = ?, last_hash = ?, summary = ?, flagged = ?, last_activity_at = ?
              WHERE id = ? RETURNING version`,
        args: [seq, hash, summary, flagged ? 1 : 0, now, player.group_id],
      },
      {
        sql: `UPDATE sessions SET last_activity_at = ?, version = version + ?
              WHERE id = ? AND last_activity_at <= ?`,
        args: [now, summaryChanged, player.session_id, now - ACTIVITY_THROTTLE_MS],
      },
    ]);
    return reply({ seq, version: Number(results[1]?.[0]?.["version"]) });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Lost a race. Either this same action got in first, or another took this sequence number.
    const original = await originalSeq(deps.db, player.group_id, actionId);
    if (original === null) throw new Refusal("sequence_conflict");
    return reply({ seq: original, version: player.version + 1 });
  }
}

/** What goes in the payload column: the action's body and its seat and round, and none of the columns stored apart. */
function withoutEnvelope(action: Action): ActionBody & { seat: number; round: number } {
  const copy: Partial<Action> = { ...action };
  delete copy.seq;
  delete copy.actionId;
  delete copy.hash;
  delete copy.summary;
  delete copy.flagged;
  return copy as ActionBody & { seat: number; round: number };
}
