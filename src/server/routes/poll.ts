/**
 * The poll route. It never writes. An unchanged poll costs one statement of 3 indexed rows, and
 * the rest reads only when the group's version moved. It answers until the session expires, past
 * the 90 minutes of play, so a late reveal still arrives. Attempt seeds are read only after a
 * reveal, and only the revealed attempt's seed leaves this file. Server only.
 */
import type { Action, ActionBody } from "../../core/types.js";
import { parseSince, POLL_PAGE_ACTIONS, POLL_PAGE_CHAT, type ChatMessage, type GroupDecision, type Phase, type PollUpdate, type Revealed, type Since } from "../../transport/transport.js";
import { adminCookie, bearerToken, findAdmin, playerIn, requirePlayer } from "../auth.js";
import { isExpired, type Db, type Row, type Stmt } from "../db.js";
import { Refusal, reply, type Deps } from "../http.js";

function readSince(url: URL): Since {
  const q = url.searchParams;
  const since = parseSince({ groupId: q.get("groupId"), version: q.get("version"), seq: q.get("seq"), chatId: q.get("chatId") });
  if (!since) throw new Refusal("invalid_request");
  return since;
}

/** Exported so the test can show these statements use their indexes. */
export const ACTIONS_SQL = "SELECT seq, action_id, payload, hash, summary, flagged FROM actions WHERE group_id = ? AND seq > ? ORDER BY seq LIMIT ?";
/**
 * The first argument is the asker's member id, or null for the admin, whose own messages have no
 * member. An admin message carries the instructor's name, read through its group's session by key.
 */
export const CHAT_SQL = `SELECT c.id, c.text, c.created_at, m.seat, COALESCE(m.nickname, s.instructor_name) AS nickname, c.member_id IS ? AS mine
  FROM chat_messages c LEFT JOIN members m ON m.id = c.member_id JOIN groups g ON g.id = c.group_id JOIN sessions s ON s.id = g.session_id
  WHERE c.group_id = ? AND c.id > ? ORDER BY c.id LIMIT ?`;
export const MEMBERS_SQL = "SELECT seat, nickname, stations FROM members WHERE group_id = ? AND left_at IS NULL ORDER BY seat";
export const SEEDS_SQL = "SELECT attempt_seeds FROM sessions WHERE id = ?";
export const DECISIONS_SQL = `SELECT g.number, d.method, d.value, d.prediction
  FROM decisions d JOIN groups g ON g.id = d.group_id
  WHERE d.session_id = ? AND d.attempt = ? ORDER BY g.number`;

export function toAction(row: Row): Action {
  const payload = JSON.parse(String(row["payload"])) as ActionBody & { seat: number; round: number };
  return {
    ...payload,
    seq: Number(row["seq"]),
    actionId: String(row["action_id"]),
    hash: row["hash"] === null ? null : Number(row["hash"]),
    summary: row["summary"] === null ? null : (JSON.parse(String(row["summary"])) as Action["summary"]),
    flagged: Number(row["flagged"]) === 1,
  };
}

function toChat(row: Row): ChatMessage {
  return {
    id: Number(row["id"]),
    seat: row["seat"] === null ? null : Number(row["seat"]),
    nickname: row["nickname"] === null ? "" : String(row["nickname"]),
    text: String(row["text"]),
    createdAt: Number(row["created_at"]),
    mine: Number(row["mine"]) === 1,
  };
}

export function toRevealed(attempt: number, seedRow: Row | undefined, decisions: Row[]): Revealed {
  const seeds = JSON.parse(String(seedRow?.["attempt_seeds"])) as Record<string, number>;
  return {
    attempt,
    attemptSeed: Number(seeds[String(attempt)]),
    decisions: decisions.map(
      (d): GroupDecision => ({
        groupNumber: Number(d["number"]),
        method: String(d["method"]),
        value: Number(d["value"]),
        prediction: JSON.parse(String(d["prediction"])) as number[],
      }),
    ),
  };
}

type Viewed = {
  session_id: string;
  phase: Phase;
  attempt: number;
  revealed_attempt: number | null;
  created_at: number;
  version: number;
  last_seq: number;
  /** The asker's member row, or null for the admin. */
  member_id: string | null;
};

async function fullUpdate(db: Db, viewed: Viewed, since: Since): Promise<PollUpdate> {
  const reveal = viewed.revealed_attempt;
  const stmts: Stmt[] = [
    // One row past the page says whether more wait.
    { sql: ACTIONS_SQL, args: [since.groupId, since.seq, POLL_PAGE_ACTIONS + 1] },
    { sql: CHAT_SQL, args: [viewed.member_id, since.groupId, since.chatId, POLL_PAGE_CHAT + 1] },
    { sql: MEMBERS_SQL, args: [since.groupId] },
  ];
  if (reveal !== null) {
    stmts.push({ sql: SEEDS_SQL, args: [viewed.session_id] }, { sql: DECISIONS_SQL, args: [viewed.session_id, reveal] });
  }
  const [actions = [], chat = [], members, seedRows, decisions] = await db.readAll(stmts);
  const more = actions.length > POLL_PAGE_ACTIONS || chat.length > POLL_PAGE_CHAT;
  return {
    changed: true,
    // With more to come, answer with the version asked about, so the next poll is not a short reply.
    version: more ? since.version : viewed.version,
    more,
    actions: actions.slice(0, POLL_PAGE_ACTIONS).map(toAction),
    chat: chat.slice(0, POLL_PAGE_CHAT).map(toChat),
    phase: viewed.phase,
    attempt: viewed.attempt,
    members: (members ?? []).map((m) => ({
      seat: Number(m["seat"]),
      nickname: String(m["nickname"]),
      stations: JSON.parse(String(m["stations"])) as number[],
    })),
    revealed: reveal === null ? null : toRevealed(reveal, seedRows?.[0], decisions ?? []),
  };
}

/**
 * The admin cookie wins when it is good for this group, so a stale player token left in the same
 * browser cannot lock the admin out. Otherwise the player token decides.
 */
export async function poll(request: Request, deps: Deps): Promise<Response> {
  const since = readSince(new URL(request.url));
  const now = deps.now();
  const cookie = adminCookie(request);
  // A live seat in this group wins, and a stale one falls back to the cookie, so neither locks out the other.
  let viewed: Viewed | null = cookie ? await playerIn(request, deps, since.groupId) : null;
  if (cookie && !viewed) {
    const admin = await findAdmin(deps.db, cookie, since.groupId);
    const usable = admin && !isExpired(admin, now) && admin.group_id !== null;
    if (usable) viewed = { ...admin, version: Number(admin.version), last_seq: Number(admin.last_seq), member_id: null };
    else if (!bearerToken(request)) {
      if (!admin) throw new Refusal("invalid_admin_token");
      if (isExpired(admin, now)) throw new Refusal("token_expired");
      throw new Refusal("wrong_group");
    }
  }
  if (!viewed) {
    const player = await requirePlayer(request, deps);
    if (player.group_id !== since.groupId) throw new Refusal("wrong_group");
    viewed = player;
  }
  // A client behind the log, such as a late joiner holding join's version, is sent the history.
  if (viewed.version === since.version && since.seq >= viewed.last_seq) return reply({ changed: false } satisfies PollUpdate);
  return reply(await fullUpdate(deps.db, viewed, since));
}
