/**
 * The commit route, item 26. Any member commits the group's latest proposal for this attempt. The
 * decision goes into `decisions`, which only a poll after the reveal reads, and the server writes a
 * `committed` marker into the group's log, so every teammate sees who committed and a rewind is
 * blocked. The marker has no hash or summary, since the server never runs the engine.
 *
 * A commit names the proposal it commits by sequence number and repeats its content. It is refused
 * if a teammate has proposed something newer, so nobody commits over an idea they haven't seen.
 * Server only.
 */
import type { Action } from "../../core/types.js";
import { isRoundChoice, isRoundPrediction, playIsOver, sameVersions } from "../../transport/transport.js";
import { requirePlayer, type PlayerView } from "../auth.js";
import { isUniqueViolation } from "../db.js";
import { readBody, Refusal, reply, type Deps } from "../http.js";
import { ACTIVITY_THROTTLE_MS, requireRoomsOn, ROOMS_ON_SQL } from "../limits.js";
import { toAction } from "./poll.js";

const KIND = "json_extract(payload, '$.kind')";
/** The newest marker of any attempt. A proposal counts for this attempt only if it came after it. */
const LAST_MARKER_SQL = `SELECT COALESCE(MAX(seq), 0) AS seq FROM actions WHERE group_id = ? AND ${KIND} = 'committed'`;
const PROPOSAL_SQL = "SELECT seq, action_id, payload, hash, summary, flagged FROM actions WHERE group_id = ? AND seq = ?";
const NEWER_SQL = `SELECT 1 FROM actions WHERE group_id = ? AND seq > ? AND ${KIND} = 'propose'`;
const COMMITTED_SQL = "SELECT 1 FROM decisions WHERE group_id = ? AND attempt = ?";

type Body = { proposalSeq: number; method: string; value: number; prediction: number[] };

function parse(body: Record<string, unknown>): Body {
  const { proposalSeq, method, value, prediction } = body;
  if (typeof proposalSeq !== "number" || !Number.isInteger(proposalSeq) || proposalSeq < 1) throw new Refusal("invalid_request");
  if (!isRoundChoice(method, value)) throw new Refusal("invalid_request");
  if (!isRoundPrediction(method as string, value as number, prediction)) throw new Refusal("invalid_request");
  return { proposalSeq, method: method as string, value: value as number, prediction };
}

/** The proposal must be this attempt's, carry what the body says, and be the newest one. */
async function checkProposal(player: PlayerView, body: Body, deps: Deps): Promise<void> {
  const [marker, proposal, newer, committed] = await deps.db.readAll([
    { sql: LAST_MARKER_SQL, args: [player.group_id] },
    { sql: PROPOSAL_SQL, args: [player.group_id, body.proposalSeq] },
    { sql: NEWER_SQL, args: [player.group_id, body.proposalSeq] },
    { sql: COMMITTED_SQL, args: [player.group_id, player.attempt] },
  ]);
  if ((committed ?? []).length > 0) throw new Refusal("already_committed");
  const row = proposal?.[0];
  const action: Action | null = row ? toAction(row) : null;
  if (!action || action.kind !== "propose" || action.seq <= Number(marker?.[0]?.["seq"] ?? 0)) throw new Refusal("invalid_request");
  if (action.method !== body.method || action.value !== body.value || JSON.stringify(action.prediction) !== JSON.stringify(body.prediction)) {
    throw new Refusal("invalid_request");
  }
  if ((newer ?? []).length > 0) throw new Refusal("sequence_conflict");
}

/** After a write that did nothing, says why. */
async function recheck(request: Request, body: Body, deps: Deps): Promise<never> {
  const player = await requirePlayer(request, deps);
  await requireRoomsOn(deps.db);
  if (player.phase === "ended" || playIsOver(player.play_started_at, deps.now())) throw new Refusal("session_ended");
  if (player.phase !== "decision") throw new Refusal("not_in_this_phase");
  await checkProposal(player, body, deps);
  throw new Refusal("sequence_conflict");
}

export async function commit(request: Request, deps: Deps): Promise<Response> {
  const player = await requirePlayer(request, deps);
  const raw = await readBody(request);
  if (!sameVersions(player.versions, raw["versions"])) throw new Refusal("wrong_version");
  // The group comes only from the token, as in the action route.
  if (raw["groupId"] !== undefined && raw["groupId"] !== player.group_id) throw new Refusal("wrong_group");
  const body = parse(raw);
  if (player.phase === "ended" || playIsOver(player.play_started_at, deps.now())) throw new Refusal("session_ended");
  if (player.phase !== "decision") throw new Refusal("not_in_this_phase");
  await requireRoomsOn(deps.db);
  await checkProposal(player, body, deps);

  const now = deps.now();
  const markerId = `committed ${String(player.attempt)}`;
  const marker = JSON.stringify({ kind: "committed", attempt: player.attempt, seat: player.seat, round: 0 });
  const landed = "EXISTS (SELECT 1 FROM actions WHERE group_id = ? AND action_id = ?)";
  const mine = [player.group_id, markerId];
  try {
    const results = await deps.db.writeAll([
      {
        // Lands only for a member still in the group, in the decision phase, with rooms on, and with no newer proposal.
        sql: `INSERT INTO decisions (group_id, attempt, session_id, method, value, prediction, created_at)
              SELECT ?, ?, ?, ?, ?, ?, ?
              WHERE EXISTS (SELECT 1 FROM members m JOIN groups g ON g.id = m.group_id JOIN sessions s ON s.id = g.session_id
                            WHERE m.id = ? AND m.left_at IS NULL AND s.phase = 'decision' AND s.attempt = ?)
                AND ${ROOMS_ON_SQL}
                AND NOT EXISTS (${NEWER_SQL})`,
        args: [
          player.group_id, player.attempt, player.session_id, body.method, body.value, JSON.stringify(body.prediction), now,
          player.member_id, player.attempt, player.group_id, body.proposalSeq,
        ],
      },
      {
        // The marker takes the next sequence number inside the statement, so a racing action cannot share it.
        sql: `INSERT INTO actions (group_id, seq, action_id, payload, hash, summary, flagged, created_at)
              SELECT g.id, g.last_seq + 1, ?, ?, NULL, NULL, 0, ? FROM groups g
              WHERE g.id = ? AND EXISTS (${COMMITTED_SQL})`,
        args: [markerId, marker, now, player.group_id, player.group_id, player.attempt],
      },
      {
        sql: `UPDATE groups SET version = version + 1, last_seq = last_seq + 1, last_activity_at = ? WHERE id = ? AND ${landed}`,
        args: [now, player.group_id, ...mine],
      },
      // A commit always moves the session version, so the admin's overview shows it.
      { sql: `UPDATE sessions SET version = version + 1 WHERE id = ? AND ${landed}`, args: [player.session_id, ...mine] },
      {
        sql: `UPDATE sessions SET last_activity_at = ? WHERE id = ? AND last_activity_at <= ? AND ${landed}`,
        args: [now, player.session_id, now - ACTIVITY_THROTTLE_MS, ...mine],
      },
      { sql: COMMITTED_SQL, args: [player.group_id, player.attempt] },
    ]);
    if ((results[5] ?? []).length > 0) return reply({});
  } catch (error) {
    // A teammate committed first: the decision's key or the marker's id was already taken.
    if (!isUniqueViolation(error)) throw error;
    throw new Refusal("already_committed");
  }
  return recheck(request, body, deps);
}
