/**
 * The poll route. It never writes. An unchanged poll costs one statement of 3 indexed rows, and
 * the rest reads only when the group's version moved. Attempt seeds are read only after a reveal,
 * and only the revealed attempt's seed leaves this file. Server only.
 */
import type { Action, ActionBody } from "../../core/types";
import type { ChatMessage, GroupDecision, Phase, PollUpdate, Revealed, Since } from "../../transport/transport";
import { adminCookie, bearerToken, findAdmin, requirePlayer } from "../auth";
import { isExpired, type Db, type Row, type Stmt } from "../db";
import { Refusal, reply, type Deps } from "../http";
import { POLL_LIMIT_MS } from "../limits";

function readSince(url: URL): Since {
  const groupId = url.searchParams.get("groupId");
  const whole = (name: string): number => {
    const value = url.searchParams.get(name);
    if (value === null || !/^\d{1,15}$/.test(value)) throw new Refusal("invalid_request");
    return Number(value);
  };
  if (!groupId) throw new Refusal("invalid_request");
  return { groupId, version: whole("version"), seq: whole("seq"), chatId: whole("chatId") };
}

/** Exported so the test can show these statements use their indexes. */
export const ACTIONS_SQL = "SELECT seq, action_id, payload, hash, summary, flagged FROM actions WHERE group_id = ? AND seq > ? ORDER BY seq";
export const CHAT_SQL = `SELECT c.id, c.text, c.created_at, m.seat, m.nickname
  FROM chat_messages c LEFT JOIN members m ON m.id = c.member_id
  WHERE c.group_id = ? AND c.id > ? ORDER BY c.id`;
export const MEMBERS_SQL = "SELECT seat, nickname, stations FROM members WHERE group_id = ? AND left_at IS NULL ORDER BY seat";
const SEEDS_SQL = "SELECT attempt_seeds FROM sessions WHERE id = ?";
const DECISIONS_SQL = `SELECT g.number, d.method, d.value, d.prediction
  FROM decisions d JOIN groups g ON g.id = d.group_id
  WHERE d.session_id = ? AND d.attempt = ? ORDER BY g.number`;

function toAction(row: Row): Action {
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
  };
}

function toRevealed(attempt: number, seedRow: Row | undefined, decisions: Row[]): Revealed {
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
};

async function fullUpdate(db: Db, viewed: Viewed, since: Since): Promise<PollUpdate> {
  const reveal = viewed.revealed_attempt;
  const stmts: Stmt[] = [
    { sql: ACTIONS_SQL, args: [since.groupId, since.seq] },
    { sql: CHAT_SQL, args: [since.groupId, since.chatId] },
    { sql: MEMBERS_SQL, args: [since.groupId] },
  ];
  if (reveal !== null) {
    stmts.push({ sql: SEEDS_SQL, args: [viewed.session_id] }, { sql: DECISIONS_SQL, args: [viewed.session_id, reveal] });
  }
  const [actions, chat, members, seedRows, decisions] = await db.readAll(stmts);
  return {
    changed: true,
    version: viewed.version,
    actions: (actions ?? []).map(toAction),
    chat: (chat ?? []).map(toChat),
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

/** Sessions are limited to 90 minutes of polling. An ended session still answers, so the client learns it ended. */
function checkPollWindow(viewed: Viewed, now: number): void {
  if (viewed.phase !== "ended" && now >= viewed.created_at + POLL_LIMIT_MS) throw new Refusal("session_ended");
}

export async function poll(request: Request, deps: Deps): Promise<Response> {
  const since = readSince(new URL(request.url));
  const now = deps.now();
  const cookie = adminCookie(request);
  let viewed: Viewed;
  if (!bearerToken(request) && cookie) {
    const admin = await findAdmin(deps.db, cookie, since.groupId);
    if (!admin) throw new Refusal("invalid_admin_token");
    if (isExpired(admin, now)) throw new Refusal("token_expired");
    if (admin.group_id === null) throw new Refusal("wrong_group");
    viewed = { ...admin, version: Number(admin.version) };
  } else {
    const player = await requirePlayer(request, deps);
    if (player.group_id !== since.groupId) throw new Refusal("wrong_group");
    viewed = player;
  }
  checkPollWindow(viewed, now);
  if (viewed.version === since.version) return reply({ changed: false } satisfies PollUpdate);
  return reply(await fullUpdate(deps.db, viewed, since));
}
