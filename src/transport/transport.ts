/**
 * Item 21. The Transport interface from docs/data_model.md, the types that cross the wire,
 * and the few pure rules both the server and the local fake must apply the same way.
 * The server imports from here. Nothing here imports the server, and nothing touches the DOM.
 */
import type { Action, ActionBody, Scenario, Summary, Versions } from "../core/types.js";

export type ServerErrorCode =
  | "invalid_request" | "invalid_settings"
  | "missing_token" | "invalid_token" | "token_expired" | "invalid_instructor_code" | "invalid_admin_token"
  | "wrong_seat" | "wrong_group" | "not_admin" | "rooms_off" | "removed_from_group" | "group_locked" | "cron_secret_required"
  | "code_not_active" | "not_found"
  | "group_full" | "sequence_conflict" | "wrong_version" | "already_committed" | "rewind_after_commit"
  | "session_full" | "session_ended" | "not_in_this_phase" | "action_limit_reached"
  | "rate_limited";
export type ClientErrorCode = "server_unreachable" | "wrong_format" | "seed_out_of_range";
export type ErrorCode = ServerErrorCode | ClientErrorCode;

export type Result<T> = { ok: true; value: T } | { ok: false; code: ErrorCode; retryAfterMs?: number };

export type Phase = "guided" | "decision" | "revealed" | "ended";

export type LookupResult = { kind: "scenario"; settings: Scenario } | { kind: "class" } | { kind: "group" };
/** playUntil is null until the first join starts play time. */
export type SessionCreated = { sessionId: string; classCode: string; adminLink: string; expiresAt: number; playUntil: number | null };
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
  /** The end of play time. Set once play has started, which a join always has. */
  playUntil: number | null;
};
/** What the join route sends. The transport keeps the token and hands the screens a Joined. */
export type JoinResponse = Joined & { playerToken: string };
/** The join request. playerToken is made by the client, so a retry or a reload finds the same seat. */
export type JoinRequest = {
  code: string;
  nickname: string;
  versions: Versions;
  playerToken: string;
  /** The seat this browser already holds, so rejoining that seat's group by its group code returns the same seat. */
  heldToken?: string;
};

/**
 * mine is true for the asker's own messages, so a seat freed and taken again never claims the last
 * holder's words. seat is null for the admin's, and nickname is then the instructor's name, empty
 * when none was given.
 */
export type ChatMessage = { id: number; seat: number | null; nickname: string; text: string; createdAt: number; mine: boolean };
export type GroupDecision = { groupNumber: number; method: string; value: number; prediction: number[] };
/** Only this attempt's seed. */
export type Revealed = { attempt: number; attemptSeed: number; decisions: GroupDecision[] };
export type PollMember = { seat: number; nickname: string; stations: number[] };
export type PollUpdate =
  | { changed: false }
  | {
      changed: true;
      /** When more is true, this is the version asked about, so the next poll fetches the rest. */
      version: number;
      /** True when more actions or chat wait beyond this page. */
      more: boolean;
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
  /** Moves the class from hand play on to the shared call. Guided play only. */
  | { kind: "startDecision" }
  | { kind: "startNextAttempt" }
  | { kind: "endSession" }
  // Recovery controls, built on the server first.
  | { kind: "removeGroup"; groupId: string }
  | { kind: "lockJoins"; locked: boolean }
  | { kind: "newClassCode" };
/** newClassCode answers with the new code. Other commands answer with null. */
export type AdminManaged = { classCode: string | null };

/**
 * One row of the admin overview, items 24 and 26. Only groups with a player in them are listed. No
 * group code is sent, so the overview can be projected. lastActivityAt is the group's last action
 * or chat message. flagged is the out of sync flag a teammate's hash check raises.
 */
export type GroupSummary = {
  groupId: string;
  number: number;
  members: string[];
  committed: boolean;
  lastActivityAt: number;
  lastSeq: number;
  version: number;
  locked: boolean;
  flagged: boolean;
  summary: Summary | null;
  hash: number | null;
};
/** What the admin view shows. stamp is the latest activity of any group, so a new chat or proposal refreshes the ages. */
export type AdminOverview = {
  version: number;
  stamp: number;
  classCode: string;
  /** How the admin's chat messages are signed, empty for Instructor. */
  instructorName: string;
  phase: Phase;
  attempt: number;
  revealedAttempt: number | null;
  joinsLocked: boolean;
  playUntil: number | null;
  versions: Versions;
  groups: GroupSummary[];
};
/** The admin's last overview, so an unchanged one gets a short reply. Zeros ask for a full one. */
export type AdminSince = { version: number; stamp: number };
/** A commit names the proposal it commits, by its sequence number, and repeats its content. */
export type RoundCommit = { proposalSeq: number; method: string; value: number; prediction: number[] };
export type SavedResult = { label: string; decision: unknown; prediction: unknown; outcome: unknown; versions: Versions };

export interface Transport {
  status(): Promise<Result<{ roomsOn: boolean }>>;
  lookup(code: string): Promise<Result<LookupResult>>;
  /** instructorName is how the admin's chat messages are signed. Blank or left out signs them Instructor. */
  createSession(instructorCode: string, from: { scenarioCode: string } | { settings: Scenario }, instructorName?: string): Promise<Result<SessionCreated>>;
  join(code: string, nickname: string): Promise<Result<Joined>>;
  leave(): Promise<Result<void>>;
  sendAction(action: Action): Promise<Result<{ seq: number; version: number }>>;
  /** asAdmin sends no player token, so the admin's screen reads as the admin even in a browser that holds a seat. */
  poll(since: Since, asAdmin?: boolean): Promise<Result<PollUpdate>>;
  sendChat(text: string, groupId?: string): Promise<Result<{ messageId: number }>>;
  commit(decision: RoundCommit): Promise<Result<void>>;
  reveal(): Promise<Result<Revealed>>;
  adminLogin(token: string): Promise<Result<void>>;
  /** null when nothing changed since. */
  adminSummary(since: AdminSince): Promise<Result<AdminOverview | null>>;
  adminManage(command: AdminCommand): Promise<Result<AdminManaged>>;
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
  group_locked: "This group or session is not taking new players.",
  cron_secret_required: "This route needs its secret.",
  code_not_active: "This code is not active, it may have expired.",
  not_found: "That was not found.",
  group_full: "This group is full.",
  sequence_conflict: "Your teammates moved first. Reloading the board.",
  wrong_version: "This page is out of date for the session. Please reload.",
  already_committed: "Your group has already committed.",
  rewind_after_commit: "A rewind is not allowed after a commit.",
  session_full: "This session has reached its limit of groups.",
  session_ended: "This session has ended.",
  not_in_this_phase: "That is not available in this part of the session.",
  action_limit_reached: "This group has reached the most moves one game can hold.",
  rate_limited: "Too many tries. Please wait a moment.",
  server_unreachable: "The server cannot be reached. Your game is safe on this device.",
  wrong_format: "That does not look like a code.",
  seed_out_of_range: "That seed is out of range.",
};

const isWhole = (v: unknown, lo: number, hi: number): v is number =>
  typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;
const PPM = 1_000_000;
const SEED_MAX = 4_294_967_295;
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/**
 * Shape and limits from "Scenario fields" in docs/data_model.md, run by the server and the local
 * fake alike. A stand in until item 11's src/core/validator.ts lands, which should replace it.
 * Method ids and ParamSpec ranges are not checked, since the server does not load modules.
 */
export function scenarioIsValid(s: unknown): s is Scenario {
  if (!isObject(s)) return false;
  const versions = s["versions"];
  if (!isObject(versions)) return false;
  if (!["app", "engine", "plant", "methods"].every((k) => isWhole(versions[k], 0, SEED_MAX))) return false;
  if (!isWhole(s["schema"], 0, SEED_MAX)) return false;
  if (typeof s["label"] !== "string" || s["label"].length > 60) return false;
  if (typeof s["method"] !== "string" || s["method"].length < 1 || s["method"].length > 40) return false;
  if (!isObject(s["params"])) return false;
  for (const value of Object.values(s["params"])) {
    const list = Array.isArray(value) ? (value as unknown[]) : [value];
    if (!list.every((n) => isWhole(n, 0, PPM))) return false;
  }
  const line = s["lineLength"];
  if (!isWhole(line, 1, 10)) return false;
  if (s["mode"] !== "slide" && s["mode"] !== "batch") return false;
  if (s["handOff"] !== "literal" && s["handOff"] !== "none") return false;
  if (!isWhole(s["handPlaySeed"], 0, SEED_MAX) || !isWhole(s["decisionSeed"], 0, SEED_MAX)) return false;

  const stations = s["stations"];
  if (!Array.isArray(stations) || stations.length !== line) return false;
  for (const st of stations as unknown[]) {
    if (!isObject(st)) return false;
    if (!isWhole(st["successPpm"], 0, PPM) || !isWhole(st["k"], 1, 20)) return false;
    if (!isWhole(st["breakdownStartPpm"], 0, PPM) || !isWhole(st["breakdownLengthRounds"], 0, 100_000)) return false;
  }
  const windows = s["breakdownWindows"];
  if (!Array.isArray(windows)) return false;
  for (const w of windows as unknown[]) {
    if (!isObject(w) || !isWhole(w["station"], 1, line) || !isWhole(w["fromRound"], 1, 100_000) || !isWhole(w["rounds"], 0, 100_000)) return false;
  }
  const err = s["capacityError"];
  if (err !== null) {
    if (!isObject(err) || !isWhole(err["lowPpm"], 0, PPM) || !isWhole(err["highPpm"], 0, PPM)) return false;
    if (err["lowPpm"] > err["highPpm"]) return false;
  }
  if (!isWhole(s["planCapacityPpm"], 0, PPM)) return false;
  const orders = s["orders"];
  if (!isObject(orders) || !["none", "steady", "random"].includes(String(orders["pattern"])) || !isWhole(orders["ratePpm"], 0, PPM)) return false;
  if (s["releasePacing"] !== "even" && s["releasePacing"] !== "random") return false;
  const horizon = s["horizon"];
  if (!isWhole(horizon, 1, 100_000) || !isWhole(s["warmUp"], 0, horizon - 1)) return false;
  if (!isWhole(s["replications"], 1, 10_000) || !isWhole(s["guidedRounds"], 0, 20)) return false;
  return s["decision"] === null || isObject(s["decision"]);
}

/** A room plays by hand, so it has exactly 3 stations, as "Scenario fields" says of hand play. */
export function isRoomScenario(s: Scenario): boolean {
  return s.lineLength === 3 && s.stations.length === 3;
}

// Limits from "Polling and free limits" and "Codes and access".
export const MAX_GROUPS_PER_SESSION = 30;
export const SEATS_PER_GROUP = 3;
export const MAX_NICKNAME_LENGTH = 24; // Inferred, the specs give no limit.
export const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export const CODE_LENGTH = 6;
/**
 * Play, meaning joins and actions, is limited to 90 minutes from the session's first join, so a
 * session made before class is not cut short. Polls keep answering until the session expires.
 */
export const PLAY_LIMIT_MS = 90 * 60_000;
/**
 * Inferred. A guided round is about 6 actions per station, so about 20 for 3 stations. 90 minutes
 * at one round every 30 seconds is 180 rounds, or about 3,600 actions. 5,000 leaves room.
 */
export const MAX_ACTIONS_PER_GROUP = 5_000;
/** Group rows a session may store, active or not, so starting and leaving groups cannot fill the database (inferred). */
export const MAX_GROUP_ROWS_PER_SESSION = 500;
/** One poll returns at most this many actions or chat messages, and says when more wait. */
export const POLL_PAGE_ACTIONS = 500;
export const POLL_PAGE_CHAT = 200;

/** Chat, from "Server routes": up to 500 characters, and 1 message a second for each player. */
export const MAX_CHAT_LENGTH = 500;
export const CHAT_INTERVAL_MS = 1_000;

/** Trimmed chat text, or null when empty or too long. JavaScript counts UTF-16 units, never fewer than SQLite's characters, so the schema's own check can't fail after this one passes. */
export function cleanChat(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const text = raw.trim();
  return text.length >= 1 && text.length <= MAX_CHAT_LENGTH ? text : null;
}

/**
 * The live round's menu, the same two levers as Plan (GAME in src/ui/gameModel.ts, which a test
 * holds equal): push at a pace from 60% to 120% of the plan in steps of 5, stored as a share of the
 * plan in parts per million, or CONWIP with 1 to 20 cards.
 */
export const ROUND_MENU = { paceMinPct: 60, paceMaxPct: 120, paceStepPct: 5, cardsMin: 1, cardsMax: 20 } as const;
export const PACE_PPM_PER_PCT = 10_000;

export function isRoundChoice(method: unknown, value: unknown): boolean {
  if (typeof value !== "number" || !Number.isInteger(value)) return false;
  if (method === "conwip") return value >= ROUND_MENU.cardsMin && value <= ROUND_MENU.cardsMax;
  if (method !== "push" || value % (ROUND_MENU.paceStepPct * PACE_PPM_PER_PCT) !== 0) return false;
  const pct = value / PACE_PPM_PER_PCT;
  return pct >= ROUND_MENU.paceMinPct && pct <= ROUND_MENU.paceMaxPct;
}

/**
 * A round's prediction: shipped as a percent of the plan (0 to 200), then 1 if the floor levels off
 * or 0 if it keeps climbing, then the jobs waiting, or -1 when the group said it keeps climbing.
 * With cards, the floor can't be more than the cards. The same limits as Plan's guess form.
 */
export function isRoundPrediction(method: string, value: number, p: unknown): p is number[] {
  if (!Array.isArray(p) || p.length !== 3 || !p.every((n) => typeof n === "number" && Number.isFinite(n))) return false;
  const [shipped, settles, floor] = p as [number, number, number];
  if (shipped < 0 || shipped > 200) return false;
  if (settles === 0) return floor === -1;
  if (settles !== 1) return false;
  return floor >= 0 && floor <= (method === "conwip" ? value : 500);
}

export function normalizeCode(code: string): string {
  return code.trim().toUpperCase();
}

/** Six characters from the alphabet, with at least one letter. An all digit entry is a numeric seed. */
export function isCodeFormat(code: string): boolean {
  return new RegExp(`^[${CODE_ALPHABET}]{${CODE_LENGTH}}$`).test(code) && /[A-Z]/.test(code);
}

/** The instructor's chat name, from the admin's start screen. Inferred, the specs give no limit. */
export const MAX_INSTRUCTOR_NAME_LENGTH = 30;
/** What an admin message is signed with when no name was given. */
export const INSTRUCTOR_LABEL = "Instructor";

/**
 * The instructor's trimmed name, checked as a nickname is, or "" when left out or blank, which
 * signs messages Instructor. null when it is not text or is too long.
 */
export function cleanInstructorName(raw: unknown): string | null {
  if (raw === undefined || raw === null) return "";
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  return name.length <= MAX_INSTRUCTOR_NAME_LENGTH ? name : null;
}

/** The name an admin message shows under. */
export function instructorLabel(name: string): string {
  return name.trim() === "" ? INSTRUCTOR_LABEL : name;
}

/** Trimmed nickname, or null when empty or too long. */
export function cleanNickname(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const name = raw.trim();
  return name.length >= 1 && name.length <= MAX_NICKNAME_LENGTH ? name : null;
}

/**
 * A client made player token, at least 128 random bits in base64url. The client sends it with a
 * join so a retry after a lost reply, or a reload, finds the same seat.
 */
export function newPlayerToken(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(32));
  let text = "";
  for (const b of bytes) text += String.fromCharCode(b);
  return btoa(text).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * At least 22 base64url characters, which is 132 bits, and not obviously weak. A real random token
 * of 22 or more characters almost surely has 10 or more different characters, so fewer is refused,
 * which also catches one character repeated or a short pattern.
 */
export function isPlayerToken(raw: unknown): raw is string {
  return typeof raw === "string" && /^[A-Za-z0-9_-]{22,128}$/.test(raw) && new Set(raw).size >= 10;
}

/** The end of play time, or null before the first join. */
export function playUntil(playStartedAt: number | null): number | null {
  return playStartedAt === null ? null : playStartedAt + PLAY_LIMIT_MS;
}

export function playIsOver(playStartedAt: number | null, now: number): boolean {
  const until = playUntil(playStartedAt);
  return until !== null && now >= until;
}

/** The since values a poll may carry, or null when malformed. Shared so the fake refuses what the server refuses. */
export function parseSince(raw: { groupId: unknown; version: unknown; seq: unknown; chatId: unknown }): Since | null {
  const whole = (v: unknown) => (typeof v === "number" && Number.isInteger(v) && v >= 0 && v < 1e15 ? v : typeof v === "string" && /^\d{1,15}$/.test(v) ? Number(v) : null);
  const version = whole(raw.version);
  const seq = whole(raw.seq);
  const chatId = whole(raw.chatId);
  if (typeof raw.groupId !== "string" || raw.groupId === "" || version === null || seq === null || chatId === null) return null;
  return { groupId: raw.groupId, version, seq, chatId };
}

/** "Stations are assigned by player count": 1 player has all three, 2 split 1 and 2 from 3, 3 take one each. */
export function dealStations(seats: readonly number[]): Map<number, number[]> {
  const sorted = [...seats].sort((a, b) => a - b);
  const hands = sorted.length === 1 ? [[1, 2, 3]] : sorted.length === 2 ? [[1, 2], [3]] : [[1], [2], [3]];
  return new Map(sorted.map((seat, i) => [seat, hands[i] ?? []]));
}

/**
 * The newcomer's stations, and everyone's after they join. Stations are dealt again by player
 * count only while the current hands are still the default deal. Once the admin has reassigned,
 * everyone keeps their stations and the newcomer gets only stations nobody holds.
 */
export function stationsAfterJoin(current: ReadonlyMap<number, readonly number[]>, seat: number): Map<number, number[]> {
  const seats = [...current.keys()];
  const deal = dealStations(seats);
  const untouched = seats.every((s) => JSON.stringify(current.get(s)) === JSON.stringify(deal.get(s)));
  if (untouched) return dealStations([...seats, seat]);
  const held = new Set([...current.values()].flat());
  const next = new Map([...current].map(([s, st]) => [s, [...st]]));
  next.set(seat, [1, 2, 3].filter((st) => !held.has(st)));
  return next;
}

/** True when two sends of one action id carry the same action. */
export function sameAction(a: Action, b: Action): boolean {
  const canonical = (x: Action) => JSON.stringify(Object.keys(x).sort().map((k) => [k, (x as Record<string, unknown>)[k]]));
  return canonical(a) === canonical(b);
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
    case "hold":
      if (!isCount(station, 10) || typeof a["down"] !== "boolean" || !isCount(a["by"], 3)) return null;
      body = { kind: "hold", station, down: a["down"], by: a["by"] };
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

/**
 * The station an action acts for, so the seat check can apply. Release belongs to Station 1, and
 * taking a machine down or bringing it back up belongs to its station. Null means any member may send it.
 */
export function actingStation(action: ActionBody): number | null {
  switch (action.kind) {
    case "finish":
    case "start":
    case "endTurn":
    case "breakdown":
    case "hold":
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
