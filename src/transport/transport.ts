/**
 * Item 21. The Transport interface from docs/data_model.md, the types that cross the wire,
 * and the few pure rules both the server and the local fake must apply the same way.
 * The server imports from here. Nothing here imports the server, and nothing touches the DOM.
 */
import type { Action, ActionBody, Scenario, Summary, Versions } from "../core/types";

export type ServerErrorCode =
  | "invalid_request" | "invalid_settings"
  | "missing_token" | "invalid_token" | "token_expired" | "invalid_instructor_code" | "invalid_admin_token"
  | "wrong_seat" | "wrong_group" | "not_admin" | "rooms_off" | "removed_from_group" | "group_locked" | "cron_secret_required"
  | "code_not_active" | "not_found"
  | "group_full" | "sequence_conflict" | "wrong_version" | "already_committed" | "rewind_after_commit"
  | "session_limit_reached" | "session_full" | "session_ended" | "not_in_this_phase"
  | "rate_limited";
export type ClientErrorCode = "server_unreachable" | "wrong_format" | "seed_out_of_range";
export type ErrorCode = ServerErrorCode | ClientErrorCode;

export type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; retryAfterMs?: number };

export type Phase = "guided" | "decision" | "revealed" | "ended";

export type LookupResult = { kind: "scenario"; settings: Scenario } | { kind: "class" } | { kind: "group" };
export type SessionCreated = { sessionId: string; classCode: string; adminLink: string; expiresAt: number };
export type Joined = {
  groupId: string;
  groupCode: string;
  groupNumber: number;
  seat: number;
  stations: number[];
  scenario: Scenario;
  versions: Versions;
  handPlaySeed: number;
  phase: Phase;
  attempt: number;
  version: number;
};
/** What the join route sends. The transport keeps the token and hands the screens a Joined. */
export type JoinResponse = Joined & { playerToken: string };

export type ChatMessage = { id: number; seat: number | null; nickname: string; text: string; createdAt: number };
export type GroupDecision = { groupNumber: number; method: string; value: number; prediction: number[] };
/** Only this attempt's seed. */
export type Revealed = { attempt: number; attemptSeed: number; decisions: GroupDecision[] };
export type PollMember = { seat: number; nickname: string; stations: number[] };
export type PollUpdate =
  | { changed: false }
  | {
      changed: true;
      version: number;
      actions: Action[];
      chat: ChatMessage[];
      phase: Phase;
      attempt: number;
      members: PollMember[];
      revealed: Revealed | null;
    };
export type Since = { groupId: string; version: number; seq: number; chatId: number };

export type AdminCommand =
  | { kind: "removePlayer"; groupId: string; seat: number }
  | { kind: "reassign"; groupId: string; station: number; seat: number }
  | { kind: "lock"; groupId: string; locked: boolean }
  | { kind: "startDecision" }
  | { kind: "startNextAttempt" }
  | { kind: "endSession" };

/** Owned by items 26 and 32, which build these routes. */
export type GroupSummary = { groupId: string; number: number; summary: Summary | null; hash: number | null; flagged: boolean };
export type SavedResult = { label: string; decision: unknown; prediction: unknown; outcome: unknown; versions: Versions };

export interface Transport {
  status(): Promise<Result<{ roomsOn: boolean }>>;
  lookup(code: string): Promise<Result<LookupResult>>;
  createSession(instructorCode: string, from: { scenarioCode: string } | { settings: Scenario }): Promise<Result<SessionCreated>>;
  join(code: string, nickname: string): Promise<Result<Joined>>;
  leave(): Promise<Result<void>>;
  sendAction(action: Action): Promise<Result<{ seq: number; version: number }>>;
  poll(since: Since): Promise<Result<PollUpdate>>;
  sendChat(text: string, groupId?: string): Promise<Result<{ messageId: number }>>;
  commit(decision: { method: string; value: number; prediction: number[] }): Promise<Result<void>>;
  reveal(): Promise<Result<Revealed>>;
  adminLogin(token: string): Promise<Result<void>>;
  adminSummary(sessionVersion: number): Promise<Result<GroupSummary[] | null>>;
  adminManage(command: AdminCommand): Promise<Result<void>>;
  saveResults(rows: SavedResult[]): Promise<Result<{ id: string }>>;
  readResults(instructorCode: string): Promise<Result<SavedResult[]>>;
  deleteResults(instructorCode: string, id: string): Promise<Result<void>>;
  saveScenario(instructorCode: string, settings: Scenario, keep: boolean): Promise<Result<{ code: string }>>;
  deleteScenario(instructorCode: string, code: string): Promise<Result<void>>;
  setRooms(instructorCode: string, on: boolean): Promise<Result<void>>;
}

/** One message per code, as "Error codes" in docs/data_model.md asks. */
export const ERROR_MESSAGES: Record<ErrorCode, string> = {
  invalid_request: "That request could not be read.",
  invalid_settings: "These settings are not valid.",
  missing_token: "Please join the session again.",
  invalid_token: "This device is no longer part of the session. Please join again.",
  token_expired: "This session has expired.",
  invalid_instructor_code: "That instructor code is not right.",
  invalid_admin_token: "That admin link is not valid.",
  wrong_seat: "That station belongs to another player.",
  wrong_group: "That group is not yours.",
  not_admin: "Only the session admin can do that.",
  rooms_off: "Rooms are switched off right now. Solo play still works.",
  removed_from_group: "You are no longer in this group.",
  group_locked: "This group is locked and is not taking new players.",
  cron_secret_required: "This route needs its secret.",
  code_not_active: "This code is not active, it may have expired.",
  not_found: "That was not found.",
  group_full: "This group is full.",
  sequence_conflict: "Your teammates moved first. Reloading the board.",
  wrong_version: "This page is out of date for the session. Please reload.",
  already_committed: "Your group has already committed.",
  rewind_after_commit: "A rewind is not allowed after a commit.",
  session_limit_reached: "The monthly limit on sessions has been reached.",
  session_full: "This session has reached its limit of groups.",
  session_ended: "This session has ended.",
  not_in_this_phase: "That is not available in this part of the session.",
  rate_limited: "Too many tries. Please wait a moment.",
  server_unreachable: "The server cannot be reached. Your game is safe on this device.",
  wrong_format: "That does not look like a code.",
  seed_out_of_range: "That seed is out of range.",
};

// Limits from "Polling and free limits" and "Codes and access".
export const MAX_GROUPS_PER_SESSION = 30;
export const SEATS_PER_GROUP = 3;
export const MAX_NICKNAME_LENGTH = 24; // Inferred, the specs give no limit.
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Six characters from the alphabet, with at least one letter. An all digit entry is a numeric seed. */
export function isCodeFormat(code: string): boolean {
  return new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`).test(code) && /[A-Z]/.test(code);
}

/** Trimmed nickname, or null when empty or too long. */
export function cleanNickname(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  return name.length >= 1 && name.length <= MAX_NICKNAME_LENGTH ? name : null;
}

/** "Stations are assigned by player count": 1 player has all three, 2 split 1 and 2 from 3, 3 take one each. */
export function dealStations(seats: readonly number[]): Map<number, number[]> {
  const sorted = [...seats].sort((a, b) => a - b);
  const hands = sorted.length === 1 ? [[1, 2, 3]] : sorted.length === 2 ? [[1, 2], [3]] : [[1], [2], [3]];
  return new Map(sorted.map((seat, i) => [seat, hands[i] ?? []]));
}

export function sameVersions(a: Versions, b: unknown): boolean {
  if (typeof b !== "object" || b === null) return false;
  const v = b as Record<string, unknown>;
  return a.app === v["app"] && a.engine === v["engine"] && a.plant === v["plant"] && a.methods === v["methods"];
}

const isCount = (v: unknown, max = 4_294_967_295): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= 0 && v <= max;
const isShortText = (v: unknown, max = 64): v is string => typeof v === "string" && v.length >= 1 && v.length <= max;

/**
 * The action a client may send, with unknown fields dropped, or null when malformed. A `committed`
 * marker is written only by the server, so a client cannot send one. Shape only, since the server
 * does not run the engine and takes turn order and rules on trust.
 */
export function parseClientAction(raw: unknown): Action | null {
  if (typeof raw !== "object" || raw === null) return null;
  const a = raw as Record<string, unknown>;
  if (!isCount(a["seq"]) || a["seq"] < 1 || !isShortText(a["actionId"]) || !isCount(a["seat"], 3) || !isCount(a["round"])) return null;
  if (!isCount(a["hash"]) || typeof a["flagged"] !== "boolean") return null;
  const s = a["summary"] as Record<string, unknown> | null | undefined;
  if (typeof s !== "object" || s === null || !isCount(s["round"]) || !isCount(s["wip"]) || !isCount(s["shipped"])) return null;
  const station = a["station"];
  let body: ActionBody;
  switch (a["kind"]) {
    case "finish":
    case "start":
    case "endTurn":
      if (!isCount(station, 10)) return null;
      body = { kind: a["kind"], station };
      break;
    case "breakdown":
      if (!isCount(station, 10) || !isCount(a["rounds"])) return null;
      body = { kind: "breakdown", station, rounds: a["rounds"] };
      break;
    case "move": {
      if (!isCount(station, 10) || !isShortText(a["fromZone"]) || !isShortText(a["toZone"])) return null;
      if (a["token"] !== "job" && a["token"] !== "card") return null;
      body = { kind: "move", station, fromZone: a["fromZone"], toZone: a["toZone"], token: a["token"] };
      const cardType = a["cardType"];
      if (cardType !== undefined) {
        if (cardType !== "K" && cardType !== "P" && cardType !== "M" && cardType !== "C") return null;
        body.cardType = cardType;
      }
      if (a["owner"] !== undefined) {
        if (!isCount(a["owner"], 10)) return null;
        body.owner = a["owner"];
      }
      break;
    }
    case "release":
      if (!isCount(a["count"], 1000)) return null;
      body = { kind: "release", count: a["count"] };
      break;
    case "rewind":
      if (!isCount(a["toRound"])) return null;
      body = { kind: "rewind", toRound: a["toRound"] };
      break;
    case "propose": {
      const p = a["prediction"];
      if (!isShortText(a["method"], 40) || !isCount(a["value"]) || !Array.isArray(p) || p.length > 16) return null;
      if (!p.every((n) => typeof n === "number" && Number.isFinite(n))) return null;
      body = { kind: "propose", method: a["method"], value: a["value"], prediction: p as number[] };
      break;
    }
    case "checkRound":
      body = { kind: "checkRound" };
      break;
    default:
      return null;
  }
  return {
    ...body,
    seq: a["seq"],
    actionId: a["actionId"],
    seat: a["seat"],
    round: a["round"],
    hash: a["hash"],
    summary: { round: s["round"], wip: s["wip"], shipped: s["shipped"] },
    flagged: a["flagged"],
  };
}

/** The station an action acts for, so the seat check can apply. Release belongs to Station 1. Null means any member may send it. */
export function actingStation(action: ActionBody): number | null {
  switch (action.kind) {
    case "finish":
    case "start":
    case "endTurn":
    case "breakdown":
    case "move":
      return action.station;
    case "release":
      return 1;
    default:
      return null;
  }
}

/** Inferred. Hand play belongs to guided play and `propose` to the decision. Rewind and checkRound work in both. */
export function phaseAllows(kind: ActionBody["kind"], phase: Phase): boolean {
  if (kind === "rewind" || kind === "checkRound") return phase === "guided" || phase === "decision";
  if (kind === "propose") return phase === "decision";
  return phase === "guided";
}
