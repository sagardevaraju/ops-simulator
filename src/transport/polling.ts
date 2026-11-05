/**
 * Item 21, the real transport. Tokens stay inside this class and the screens never see them.
 * The poll loop at the bottom holds the intervals, stop rules and backoff from "Polling and free
 * limits", and asks nothing of the page except what its environment object provides.
 */
import type { Action, Scenario, Versions } from "../core/types.js";
import {
  isCodeFormat, newPlayerToken, normalizeCode,
  type AdminCommand, type AdminManaged, type AdminOverview, type AdminSince, type ErrorCode, type Joined, type JoinRequest, type JoinResponse, type LookupResult, type PollUpdate,
  type Result, type Revealed, type RoundCommit, type SavedResult, type SessionCreated, type Since, type Transport,
} from "./transport.js";

/** A seat the browser holds: its token and the code that gave it. */
export type HeldSeat = { token: string; code: string };
/**
 * The seat in use, plus one token per code tried. A join reuses its code's token, so a retry or a
 * reload finds the same seat, and the seat in use changes only after a join succeeds. A failed join
 * in another tab therefore never takes away this tab's seat.
 */
export type HeldTokens = { seat: HeldSeat | null; byCode: Record<string, string> };
export type TokenStore = { get(): HeldTokens; set(tokens: HeldTokens): void };

const EMPTY: HeldTokens = { seat: null, byCode: {} };
const MAX_CODES_HELD = 10;

export function memoryTokenStore(): TokenStore {
  let held: HeldTokens = EMPTY;
  return { get: () => held, set: (tokens) => { held = tokens; } };
}

/** Records the token for a code, keeping only the last few codes. */
export function withCodeToken(held: HeldTokens, code: string, token: string): HeldTokens {
  const entries = Object.entries(held.byCode).filter(([c]) => c !== code).slice(-(MAX_CODES_HELD - 1));
  return { seat: held.seat, byCode: Object.fromEntries([...entries, [code, token]]) };
}

/**
 * After a leave or a removal: no seat, and every code holding that seat's token forgets it, so a
 * later join starts fresh. A seat taken by class code and reloaded by group code sits under both.
 */
export function withoutSeat(held: HeldTokens): HeldTokens {
  const token = held.seat?.token;
  return { seat: null, byCode: Object.fromEntries(Object.entries(held.byCode).filter(([, t]) => t !== token)) };
}

/** "Player tokens last as long as the session, kept in the browser's local storage." Every tab shares it. */
export function browserTokenStore(key = "ops.playerSeat"): TokenStore {
  const fallback = memoryTokenStore();
  return {
    get() {
      try {
        const raw = localStorage.getItem(key);
        return raw ? (JSON.parse(raw) as HeldTokens) : EMPTY;
      } catch {
        return fallback.get();
      }
    },
    set(tokens) {
      try {
        localStorage.setItem(key, JSON.stringify(tokens));
      } catch {
        fallback.set(tokens);
      }
    },
  };
}

export type PollingOptions = {
  /** This build's versions, which the server compares with the session's pinned ones. */
  versions: Versions;
  baseUrl?: string;
  fetchFn?: typeof fetch;
  tokens?: TokenStore;
};

type Credential = { bearer?: string | null };

export class PollingTransport implements Transport {
  private readonly versions: Versions;
  private readonly baseUrl: string;
  private readonly fetchFn: typeof fetch;
  private readonly tokens: TokenStore;

  constructor(options: PollingOptions) {
    this.versions = options.versions;
    this.baseUrl = options.baseUrl ?? "";
    this.fetchFn = options.fetchFn ?? ((input, init) => fetch(input, init));
    this.tokens = options.tokens ?? browserTokenStore();
  }

  /** Any failure to reach the server or read its reply is server_unreachable, so the screens have one thing to handle. */
  private async send<T>(method: "GET" | "POST", route: string, body: unknown, credential: Credential): Promise<Result<T>> {
    const headers: Record<string, string> = {};
    if (credential.bearer) headers["authorization"] = `Bearer ${credential.bearer}`;
    const init: RequestInit = { method, headers };
    if (method === "POST") {
      headers["content-type"] = "application/json";
      init.body = JSON.stringify(body ?? {});
    }
    let response: Response;
    let parsed: unknown;
    try {
      response = await this.fetchFn(`${this.baseUrl}/api/${route}`, init);
      parsed = await response.json();
    } catch {
      return { ok: false, code: "server_unreachable" };
    }
    if (response.ok) return { ok: true, value: parsed as T };
    const code = (parsed as { code?: unknown } | null)?.code;
    if (response.status >= 500 || typeof code !== "string") return { ok: false, code: "server_unreachable" };
    const retry = Number(response.headers.get("retry-after"));
    return retry > 0 ? { ok: false, code: code as ErrorCode, retryAfterMs: retry * 1000 } : { ok: false, code: code as ErrorCode };
  }

  private player(): Credential {
    return { bearer: this.tokens.get().seat?.token ?? null };
  }

  private async done(result: Promise<Result<unknown>>): Promise<Result<void>> {
    const r = await result;
    return r.ok ? { ok: true, value: undefined } : r;
  }

  status() {
    return this.send<{ roomsOn: boolean }>("POST", "status", {}, {});
  }

  async lookup(code: string): Promise<Result<LookupResult>> {
    const normal = normalizeCode(code);
    if (!isCodeFormat(normal)) return { ok: false, code: "wrong_format" };
    return this.send<LookupResult>("POST", "lookup", { code: normal }, {});
  }

  createSession(instructorCode: string, from: { scenarioCode: string } | { settings: Scenario }, instructorName?: string) {
    return this.send<SessionCreated>("POST", "session", instructorName === undefined ? from : { ...from, instructorName }, { bearer: instructorCode });
  }

  async join(code: string, nickname: string): Promise<Result<Joined>> {
    const normal = normalizeCode(code);
    if (!isCodeFormat(normal)) return { ok: false, code: "wrong_format" };
    // The code's token is kept before sending, so a lost reply or a reload sends it again and gets
    // the same seat. The seat in use is replaced only once this join succeeds.
    // The seat already held goes along too, so entering that seat's group code returns the same seat.
    const held = this.tokens.get();
    const playerToken = held.byCode[normal] ?? newPlayerToken();
    this.tokens.set(withCodeToken(held, normal, playerToken));
    const request: JoinRequest = { code: normal, nickname, versions: this.versions, playerToken };
    if (held.seat) request.heldToken = held.seat.token;
    const result = await this.send<JoinResponse>("POST", "join", request, {});
    if (!result.ok) return result;
    const seatToken = result.value.playerToken;
    this.tokens.set({ ...withCodeToken(this.tokens.get(), normal, seatToken), seat: { token: seatToken, code: normal } });
    const joined: Partial<JoinResponse> = { ...result.value };
    delete joined.playerToken;
    return { ok: true, value: joined as Joined };
  }

  /** Lets go of a seat the server no longer honours, such as one the admin removed, so the next join starts fresh. */
  forgetSeat(): void {
    this.tokens.set(withoutSeat(this.tokens.get()));
  }

  async leave(): Promise<Result<void>> {
    const result = await this.done(this.send("POST", "leave", {}, this.player()));
    if (result.ok) this.tokens.set(withoutSeat(this.tokens.get()));
    return result;
  }

  sendAction(action: Action) {
    return this.send<{ seq: number; version: number }>("POST", "action", { action, versions: this.versions }, this.player());
  }

  /** With no player token held, or asAdmin, the browser's admin cookie is the credential. */
  poll(since: Since, asAdmin = false) {
    const query = new URLSearchParams({
      groupId: since.groupId,
      version: String(since.version),
      seq: String(since.seq),
      chatId: String(since.chatId),
    });
    return this.send<PollUpdate>("GET", `poll?${query.toString()}`, undefined, asAdmin ? {} : this.player());
  }

  /** A player posts to their own group. The admin names a group, and the browser's admin cookie is the credential. */
  sendChat(text: string, groupId?: string) {
    return this.send<{ messageId: number }>("POST", "chat", { text, groupId, versions: this.versions }, this.player());
  }
  commit(decision: RoundCommit) {
    return this.done(this.send("POST", "commit", { ...decision, versions: this.versions }, this.player()));
  }
  // The admin routes carry no token here. The browser sends the cookie admin/login set.
  reveal() {
    return this.send<Revealed>("POST", "reveal", {}, {});
  }
  adminLogin(token: string) {
    return this.done(this.send("POST", "admin/login", { token }, {}));
  }
  adminSummary(since: AdminSince) {
    return this.send<AdminOverview | null>("POST", "admin/summary", since, {});
  }
  adminManage(command: AdminCommand) {
    return this.send<AdminManaged>("POST", "admin/manage", command, {});
  }

  setRooms(instructorCode: string, on: boolean) {
    return this.done(this.send("POST", "settings", { roomsOn: on }, { bearer: instructorCode }));
  }

  // The routes below belong to later items and answer not_found until they land.

  saveResults(rows: SavedResult[]) {
    return this.send<{ id: string }>("POST", "results", { rows }, {});
  }
  readResults(instructorCode: string) {
    return this.send<SavedResult[]>("POST", "results", { read: true }, { bearer: instructorCode });
  }
  deleteResults(instructorCode: string, id: string) {
    return this.done(this.send("POST", "results", { delete: id }, { bearer: instructorCode }));
  }
  saveScenario(instructorCode: string, settings: Scenario, keep: boolean) {
    return this.send<{ code: string }>("POST", "scenario", { settings, keep }, { bearer: instructorCode });
  }
  deleteScenario(instructorCode: string, code: string) {
    return this.done(this.send("POST", "scenario", { delete: code }, { bearer: instructorCode }));
  }
}

// The poll loop.

/** Hand play, where teammates watch each other's moves one by one. */
export const POLL_HAND_MS = 1_000;
export const POLL_ACTIVE_MS = 2_000;
export const POLL_WAITING_MS = 5_000;
export const ADMIN_SUMMARY_MS = 5_000;
export const POLL_MAX_BACKOFF_MS = 30_000;
export const POLL_IDLE_LIMIT_MS = 10 * 60_000;
export const FAILURES_BEFORE_UNAVAILABLE = 3;

/**
 * Codes that mean polling cannot help, so it stops for good. session_ended is not one: a poll
 * answers until the session expires, and the ended phase itself stops the loop.
 */
const STOPPING_CODES: ReadonlySet<ErrorCode> = new Set<ErrorCode>([
  "token_expired", "invalid_token", "missing_token", "invalid_admin_token", "removed_from_group", "wrong_group",
]);

export type PollEnvironment = {
  now(): number;
  setTimer(run: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  isHidden(): boolean;
  /** Calls back when the tab is hidden or shown. Returns the unsubscribe. */
  onVisibilityChange(run: () => void): () => void;
};

export function browserPollEnvironment(): PollEnvironment {
  return {
    now: () => Date.now(),
    setTimer: (run, ms) => setTimeout(run, ms),
    clearTimer: (handle) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    isHidden: () => document.visibilityState === "hidden",
    onVisibilityChange(run) {
      document.addEventListener("visibilitychange", run);
      return () => document.removeEventListener("visibilitychange", run);
    },
  };
}

export type PollLoopOptions = {
  transport: Pick<Transport, "poll">;
  since: Since;
  /** True on the group's active turn, which polls faster. */
  isActiveTurn(): boolean;
  /** True during hand play, which polls fastest. */
  isHandPlay?(): boolean;
  /** The admin's own poll of a group, which sends no player token. */
  asAdmin?: boolean;
  onUpdate(update: Extract<PollUpdate, { changed: true }>): void;
  /** Polling has stopped for good: the session ended, or this player can no longer see it. */
  onStopped(reason: ErrorCode | "ended"): void;
  /** After 3 failed polls in a row: rooms are unavailable and the game is safe on this device. */
  onUnavailable?(): void;
  onRecovered?(): void;
  /** onUpdate threw. Polling carries on. */
  onUpdateError?(error: unknown): void;
  environment?: PollEnvironment;
};

export type PollLoop = {
  start(): void;
  stop(): void;
  /** Call on any input. Restarts a loop stopped by 10 idle minutes. */
  noteInput(): void;
};

export function createPollLoop(options: PollLoopOptions): PollLoop {
  const env = options.environment ?? browserPollEnvironment();
  const since = { ...options.since };
  let timer: unknown = null;
  let running = false;
  let inFlight = false;
  let failures = 0;
  let lastInput = env.now();
  let unsubscribe: (() => void) | null = null;

  const clear = () => {
    if (timer !== null) env.clearTimer(timer);
    timer = null;
  };
  const schedule = (ms: number) => {
    clear();
    timer = env.setTimer(() => void tick(), ms);
  };
  const interval = () => (options.isHandPlay?.() ? POLL_HAND_MS : options.isActiveTurn() ? POLL_ACTIVE_MS : POLL_WAITING_MS);
  const paused = () => env.isHidden() || env.now() - lastInput >= POLL_IDLE_LIMIT_MS;

  const stopForGood = (reason: ErrorCode | "ended") => {
    loop.stop();
    options.onStopped(reason);
  };

  async function tick(): Promise<void> {
    timer = null;
    if (!running || inFlight) return;
    // A hidden or idle tab schedules nothing. The visibility event or the next input restarts it.
    if (paused()) return;
    inFlight = true;
    const result = await options.transport.poll({ ...since }, options.asAdmin);
    inFlight = false;
    if (!running) return;
    if (result.ok) {
      if (failures >= FAILURES_BEFORE_UNAVAILABLE) options.onRecovered?.();
      failures = 0;
      if (result.value.changed) {
        since.version = result.value.version;
        since.seq = result.value.actions.at(-1)?.seq ?? since.seq;
        since.chatId = result.value.chat.at(-1)?.id ?? since.chatId;
        try {
          options.onUpdate(result.value);
        } catch (error) {
          // A screen's bug must not stop the game's sync.
          options.onUpdateError?.(error);
        }
        if (result.value.phase === "ended") return stopForGood("ended");
        if (result.value.more) return schedule(0);
      }
      schedule(interval());
      return;
    }
    if (STOPPING_CODES.has(result.code)) return stopForGood(result.code);
    failures++;
    if (failures === FAILURES_BEFORE_UNAVAILABLE) options.onUnavailable?.();
    const backoff = Math.min(POLL_MAX_BACKOFF_MS, interval() * 2 ** failures);
    schedule(Math.max(backoff, result.retryAfterMs ?? 0));
  }

  const wake = () => {
    if (running && timer === null && !inFlight && !paused()) void tick();
  };

  const loop: PollLoop = {
    start() {
      if (running) return;
      running = true;
      lastInput = env.now();
      unsubscribe = env.onVisibilityChange(wake);
      void tick();
    },
    stop() {
      running = false;
      clear();
      unsubscribe?.();
      unsubscribe = null;
    },
    noteInput() {
      lastInput = env.now();
      wake();
    },
  };
  return loop;
}
