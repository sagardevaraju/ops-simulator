/** The action route: appends one action to the group's ordered log. It never runs the engine. Server only. */
import type { Action, ActionBody } from "../../core/types.js";
import {
  actingStation, isRoundChoice, isRoundPrediction, MAX_ACTIONS_PER_GROUP, parseClientAction, phaseAllows, playIsOver, sameAction, sameVersions,
} from "../../transport/transport.js";
import { requirePlayer, type PlayerView } from "../auth.js";
import { isUniqueViolation, type Db } from "../db.js";
import { readBody, Refusal, reply, type Deps } from "../http.js";
import { ACTIVITY_THROTTLE_MS, requireRoomsOn, ROOMS_ON_SQL } from "../limits.js";
import { toAction } from "./poll.js";

async function stored(db: Db, groupId: string, actionId: string): Promise<Action | null> {
  const row = (await db.read("SELECT seq, action_id, payload, hash, summary, flagged FROM actions WHERE group_id = ? AND action_id = ?", [groupId, actionId]))[0];
  return row ? toAction(row) : null;
}

/** A retry of the same action gets its original answer. Different content under a used id is a conflict, not a silent success. */
function answerRetry(original: Action, action: Action, version: number): Response {
  if (!sameAction(original, action)) throw new Refusal("sequence_conflict");
  return reply({ seq: original.seq, version });
}

async function hasCommitted(db: Db, player: PlayerView): Promise<boolean> {
  const rows = await db.read("SELECT 1 FROM decisions WHERE group_id = ? AND attempt = ?", [player.group_id, player.attempt]);
  return rows.length > 0;
}

/** Every check that depends on who is asking and when. The order is the order a player would want to hear about them. */
async function checkAllowed(action: Action, player: PlayerView, deps: Deps): Promise<void> {
  if (player.phase === "ended" || playIsOver(player.play_started_at, deps.now())) throw new Refusal("session_ended");
  if (action.seat !== player.seat) throw new Refusal("wrong_seat");
  const station = actingStation(action);
  if (station !== null && !player.stations.includes(station)) throw new Refusal("wrong_seat");
  // A group's hold is signed by its station, so whoever runs the station can bring it back up after stations are dealt again.
  if (action.kind === "hold" && action.by !== action.station) throw new Refusal("invalid_request");
  if (action.kind === "rewind" && (await hasCommitted(deps.db, player))) throw new Refusal("rewind_after_commit");
  if (!phaseAllows(action.kind, player.phase)) throw new Refusal("not_in_this_phase");
  if (action.kind === "propose" && (await hasCommitted(deps.db, player))) throw new Refusal("already_committed");
  // A proposal must be one the round's menu offers, or nobody could commit it, nor the call before it.
  if (action.kind === "propose" && !(isRoundChoice(action.method, action.value) && isRoundPrediction(action.method, action.value, action.prediction))) {
    throw new Refusal("invalid_request");
  }
  if (action.seq > MAX_ACTIONS_PER_GROUP) throw new Refusal("action_limit_reached");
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
  const before = await stored(deps.db, player.group_id, action.actionId);
  if (before) return answerRetry(before, action, player.version);

  await checkAllowed(action, player, deps);

  const now = deps.now();
  const summary = JSON.stringify(action.summary);
  // The flag names the seat that raised it, and only that seat's clean action clears it.
  const flagged = action.flagged ? action.seat : player.flagged === action.seat ? 0 : player.flagged;
  const sessionMoves = summary !== player.summary || flagged !== player.flagged ? 1 : 0;
  const { seq, actionId, hash } = action;
  const landed = "EXISTS (SELECT 1 FROM actions WHERE group_id = ? AND seq = ? AND action_id = ?)";
  const mine = [player.group_id, seq, actionId];
  try {
    const results = await deps.db.writeAll([
      {
        // Lands only for a member still in the group, in the phase just checked, with rooms on.
        sql: `INSERT INTO actions (group_id, seq, action_id, payload, hash, summary, flagged, created_at)
              SELECT ?, ?, ?, ?, ?, ?, ?, ?
              WHERE EXISTS (SELECT 1 FROM members m JOIN groups g ON g.id = m.group_id JOIN sessions s ON s.id = g.session_id
                            WHERE m.id = ? AND m.left_at IS NULL AND s.phase = ?) AND ${ROOMS_ON_SQL}`,
        args: [player.group_id, seq, actionId, JSON.stringify(withoutEnvelope(action)), hash, summary, action.flagged ? 1 : 0, now, player.member_id, player.phase],
      },
      {
        sql: `UPDATE groups SET version = version + 1, last_seq = ?, last_hash = ?, summary = ?, flagged = ?, last_activity_at = ?
              WHERE id = ? AND ${landed} RETURNING version`,
        args: [seq, hash, summary, flagged, now, player.group_id, ...mine],
      },
      // The session version moves on every changed summary or flag, so the admin view never misses the last one.
      { sql: `UPDATE sessions SET version = version + 1 WHERE id = ? AND ? = 1 AND ${landed}`, args: [player.session_id, sessionMoves, ...mine] },
      // Only activity is throttled.
      {
        sql: `UPDATE sessions SET last_activity_at = ? WHERE id = ? AND last_activity_at <= ? AND ${landed}`,
        args: [now, player.session_id, now - ACTIVITY_THROTTLE_MS, ...mine],
      },
    ]);
    const version = results[1]?.[0]?.["version"];
    if (version !== undefined) return reply({ seq, version: Number(version) });
  } catch (error) {
    if (!isUniqueViolation(error)) throw error;
    // Lost a race. Either this same action got in first, or another took this sequence number.
    const original = await stored(deps.db, player.group_id, actionId);
    if (original) return answerRetry(original, action, player.version + 1);
    throw new Refusal("sequence_conflict");
  }
  // Nothing landed: the player left, the phase moved, the session ended or rooms went off since the checks.
  const now2 = await requirePlayer(request, deps);
  await requireRoomsOn(deps.db);
  await checkAllowed(action, now2, deps);
  throw new Refusal("sequence_conflict");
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
