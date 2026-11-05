/**
 * Item 21, the in memory stand in. It has the same interface as polling.ts, and the suite in
 * tests/api/transport.test.ts runs on both. A world holds what the server would. Each client() is
 * one tab, and tabs given the same browser() store share a token, as tabs share local storage.
 *
 * It shares the settings check, the action check, the station deal, the expiry and its extension,
 * and every limit constant with the server, and it JSON round trips everything in and out.
 *
 * Remaining differences from the server:
 *   1. No addresses, so none of the limits by address: the failed guess limit, the 20 groups an
 *      address may start, and the 6 rows an address may make in one group.
 *   2. No admin token or cookie. The world's methods stand in for the admin routes.
 *   3. No nightly clear. Expired sessions stay in memory, unreadable, as rows do when the job fails.
 *   4. No body size limit, since nothing is sent as bytes.
 *   5. The session version and the activity throttle are not kept, as nothing reads them yet.
 *   6. Calls run one at a time, so it cannot show a race between two sends.
 *   7. A join must carry a token, which polling.ts always sends. The server also accepts none.
 *   8. adminManage answers not_found. The world's removeGroup, lockJoins, newClassCode and
 *      startDecision stand in.
 *   9. No admin reveal or summary, which need the cookie. The world's reveal stands in, and its
 *      adminChat stands in for the admin's chat, without the admin's rate limit.
 *  10. A commit or chat message moves only the group's version, as no session version is kept.
 * Routes that later items build answer not_found here too, as they do on the server for now.
 */
import type { Action, Scenario, Versions } from "../core/types.js";
import { centralMonth, effectiveExpiry, next3amCentral, type ExpiryFields } from "./expiry.js";
import type { TokenStore } from "./polling.js";
import { memoryTokenStore, withCodeToken, withoutSeat } from "./polling.js";
import {
  actingStation, cleanInstructorName, parseSince, playIsOver, playUntil, CHAT_INTERVAL_MS, CODE_ALPHABET, CODE_LENGTH, cleanChat, cleanNickname, isRoundChoice, isRoundPrediction, isCodeFormat, isRoomScenario, MAX_ACTIONS_PER_GROUP,
  MAX_GROUP_ROWS_PER_SESSION, MAX_GROUPS_PER_SESSION, newPlayerToken, normalizeCode, parseClientAction, phaseAllows,
  POLL_PAGE_ACTIONS, POLL_PAGE_CHAT, sameAction, sameVersions, scenarioIsValid, SEATS_PER_GROUP,
  stationsAfterJoin,
  type AdminManaged, type ChatMessage, type ErrorCode, type GroupDecision, type Joined, type LookupResult, type Phase, type PollUpdate,
  type Result, type RoundCommit, type ServerErrorCode, type SessionCreated, type Since, type Transport,
} from "./transport.js";

const MAX_SESSIONS = 2;

type FakeMember = { token: string; seat: number; nickname: string; stations: number[]; left: boolean; lastChatAt?: number };
type FakeGroup = {
  id: string; code: string; number: number; sessionId: string; version: number; flagged: number;
  locked: boolean; actions: Action[]; chat: (ChatMessage & { author: string })[]; members: FakeMember[]; committed: Set<number>;
};
type FakeSession = {
  id: string; classCode: string; scenario: Scenario; instructorName: string; seeds: Record<string, number>; phase: Phase; attempt: number;
  revealedAttempt: number | null; createdAt: number; expiresAt: number; lastActivityAt: number; playStartedAt: number | null; joinsLocked: boolean;
  decisions: { attempt: number; decision: GroupDecision }[];
};

/** Faults a test can ask for. A lost reply does the work and then answers as if unreachable. */
export type Fault = "lost_reply" | "server_failure" | "rate_limited";

const refuse = (code: ServerErrorCode): { ok: false; code: ServerErrorCode } => ({ ok: false, code });
const yes = <T>(value: T): Result<T> => ({ ok: true, value });
const clone = <T>(value: T): T => (value === undefined ? value : (JSON.parse(JSON.stringify(value)) as T));

function randomCode(): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
    const code = [...bytes].map((b) => CODE_ALPHABET.charAt(b % CODE_ALPHABET.length)).join("");
    if (isCodeFormat(code)) return code;
  }
}

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
}

const expiryOf = (s: FakeSession): ExpiryFields => ({ phase: s.phase, expires_at: s.expiresAt, last_activity_at: s.lastActivityAt, created_at: s.createdAt });

export type LocalFakeOptions = { instructorCode: string; now?: () => number };
export type FakeClientOptions = { versions: Versions; tokens?: TokenStore };

export class LocalFakeWorld {
  readonly sessions = new Map<string, FakeSession>();
  readonly groups = new Map<string, FakeGroup>();
  /** Saved scenarios. A null expiry means kept. */
  readonly scenarios = new Map<string, { settings: Scenario; expiresAt: number | null }>();
  roomsOn = true;
  sessionCount = 0;
  nextChatId = 1;
  countMonth = "";
  private readonly faults: Fault[] = [];

  constructor(readonly options: LocalFakeOptions) {}

  now(): number {
    return (this.options.now ?? Date.now)();
  }

  /** One tab. Pass the same browser() store to two tabs to share a token. */
  client(options: FakeClientOptions): Transport {
    return new LocalFakeClient(this, options.versions, options.tokens ?? memoryTokenStore());
  }

  browser(): TokenStore {
    return memoryTokenStore();
  }

  /** The next calls, in order, fail this way. */
  injectFault(...faults: Fault[]): void {
    this.faults.push(...faults);
  }

  /** Runs one call through the fault queue and a JSON round trip, as the network would. */
  async call<T>(work: () => Result<T>): Promise<Result<T>> {
    const fault = this.faults.shift();
    if (fault === "server_failure") return { ok: false, code: "server_unreachable" };
    if (fault === "rate_limited") return { ok: false, code: "rate_limited", retryAfterMs: 1_000 };
    const result = clone(work());
    if (fault === "lost_reply") return { ok: false, code: "server_unreachable" };
    return result;
  }

  addScenario(code: string, settings: Scenario, expiresAt: number | null = null): void {
    this.scenarios.set(code, { settings: clone(settings), expiresAt });
  }

  scenario(code: string): Scenario | null {
    const saved = this.scenarios.get(code);
    return saved && (saved.expiresAt === null || this.now() < saved.expiresAt) ? saved.settings : null;
  }

  // What the admin routes will do once they exist. Tests and demos drive these directly.

  /** Everyone in it leaves and it locks, as admin/manage removeGroup does. */
  removeGroup(groupId: string): void {
    const group = this.groups.get(groupId);
    if (!group) return;
    for (const m of group.members) if (!m.left) { m.left = true; m.stations = []; }
    group.locked = true;
    group.version++;
  }

  lockJoins(sessionId: string, locked: boolean): void {
    const session = this.sessions.get(sessionId);
    if (session) session.joinsLocked = locked;
  }

  newClassCode(sessionId: string): string | null {
    const session = this.sessions.get(sessionId);
    if (!session) return null;
    session.classCode = randomCode();
    return session.classCode;
  }

  lockGroup(groupId: string, locked = true): void {
    const group = this.groups.get(groupId);
    if (group) group.locked = locked;
  }

  reassign(groupId: string, seat: number, stations: number[]): void {
    const member = this.groups.get(groupId)?.members.find((m) => m.seat === seat && !m.left);
    if (member) member.stations = [...stations];
  }

  /** Moves the class from hand play on to the shared call, as admin/manage startDecision does. */
  startDecision(sessionId: string): Result<AdminManaged> {
    const session = this.activeSession(sessionId);
    if (!session) return refuse("token_expired");
    if (session.phase === "ended") return refuse("session_ended");
    if (session.phase !== "guided") return refuse("not_in_this_phase");
    this.setPhase(sessionId, "decision");
    return yes({ classCode: null });
  }

  /** A message from the admin, signed with the instructor's name, as the chat route posts it. */
  adminChat(groupId: string, text: string): Result<{ messageId: number }> {
    const group = this.groups.get(groupId);
    const session = group && this.activeSession(group.sessionId);
    if (!group || !session) return refuse("wrong_group");
    if (session.phase === "ended") return refuse("session_ended");
    const clean = cleanChat(text);
    if (clean === null) return refuse("invalid_request");
    const id = this.nextChatId++;
    group.chat.push({ id, seat: null, nickname: session.instructorName, text: clean, createdAt: this.now(), mine: false, author: "" });
    group.version++;
    return yes({ messageId: id });
  }

  setPhase(sessionId: string, phase: Phase): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.phase = phase;
    this.bumpAll(sessionId);
  }

  endSession(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    // As on the server: a session living on its read extension keeps it, otherwise its stored expiry stands.
    if (session.expiresAt <= this.now()) session.expiresAt = effectiveExpiry(expiryOf(session));
    for (const group of this.groupsOf(sessionId)) {
      group.chat = [];
      for (const member of group.members) member.nickname = "";
    }
    this.setPhase(sessionId, "ended");
  }

  expireSession(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.expiresAt = this.now();
    session.lastActivityAt = 0;
  }

  recordCommit(groupId: string, attempt: number, decision: Omit<GroupDecision, "groupNumber">): void {
    const group = this.groups.get(groupId);
    if (!group) return;
    group.committed.add(attempt);
    this.sessions.get(group.sessionId)?.decisions.push({ attempt, decision: { ...decision, groupNumber: group.number } });
  }

  /** Draws the next attempt's secret seed, as startNextAttempt will. */
  startAttempt(sessionId: string, attempt: number): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.seeds[String(attempt)] = randomSeed();
    session.attempt = attempt;
    this.bumpAll(sessionId);
  }

  reveal(sessionId: string, attempt: number): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.revealedAttempt = attempt;
    this.setPhase(sessionId, "revealed");
  }

  groupsOf(sessionId: string): FakeGroup[] {
    return [...this.groups.values()].filter((g) => g.sessionId === sessionId);
  }

  activeSession(id: string): FakeSession | null {
    const session = this.sessions.get(id);
    return session && this.now() < effectiveExpiry(expiryOf(session)) ? session : null;
  }

  private bumpAll(sessionId: string): void {
    for (const group of this.groupsOf(sessionId)) group.version++;
  }
}

type Found = { session: FakeSession; group: FakeGroup | null };

class LocalFakeClient implements Transport {
  constructor(
    private readonly world: LocalFakeWorld,
    private readonly versions: Versions,
    private readonly tokens: TokenStore,
  ) {}

  private me(): Result<{ member: FakeMember; group: FakeGroup; session: FakeSession }> {
    const token = this.tokens.get().seat?.token;
    if (!token) return refuse("missing_token");
    for (const group of this.world.groups.values()) {
      const member = group.members.find((m) => m.token === token);
      if (!member) continue;
      const session = this.world.sessions.get(group.sessionId);
      if (!session) return refuse("invalid_token");
      if (!this.world.activeSession(session.id)) return refuse("token_expired");
      if (member.left) return refuse("removed_from_group");
      return yes({ member, group, session });
    }
    return refuse("invalid_token");
  }

  private resolve(code: string): Found | null {
    const group = [...this.world.groups.values()].find((g) => g.code === code) ?? null;
    const classSession = [...this.world.sessions.values()].find((s) => s.classCode === code) ?? null;
    const session = this.world.activeSession(group?.sessionId ?? classSession?.id ?? "");
    return session ? { session, group } : null;
  }

  status(): Promise<Result<{ roomsOn: boolean }>> {
    return this.world.call(() => yes({ roomsOn: this.world.roomsOn }));
  }

  lookup(code: string): Promise<Result<LookupResult>> {
    const normal = normalizeCode(code);
    if (!isCodeFormat(normal)) return Promise.resolve({ ok: false, code: "wrong_format" });
    return this.world.call(() => {
      const settings = this.world.scenario(normal);
      if (settings) return yes({ kind: "scenario", settings } as LookupResult);
      const found = this.resolve(normal);
      if (!found || found.session.phase === "ended") return refuse("code_not_active");
      return yes({ kind: found.group ? "group" : "class" });
    });
  }

  createSession(instructorCode: string, from: { scenarioCode: string } | { settings: Scenario }, name?: string): Promise<Result<SessionCreated>> {
    const input = clone(from);
    return this.world.call((): Result<SessionCreated> => {
      if (!instructorCode) return refuse("missing_token");
      if (instructorCode !== this.world.options.instructorCode) return refuse("invalid_instructor_code");
      const instructorName = cleanInstructorName(name);
      if (instructorName === null) return refuse("invalid_request");
      let scenario: unknown;
      if ("scenarioCode" in input) {
        scenario = this.world.scenario(normalizeCode(input.scenarioCode));
        if (!scenario) return refuse("code_not_active");
      } else {
        scenario = input.settings;
      }
      if (!scenarioIsValid(scenario) || !isRoomScenario(scenario)) return refuse("invalid_settings");
      if (!this.world.roomsOn) return refuse("rooms_off");
      const now = this.world.now();
      const month = centralMonth(now);
      if (this.world.countMonth !== month) {
        this.world.countMonth = month;
        this.world.sessionCount = 0;
      }
      if (this.world.sessionCount >= MAX_SESSIONS) return refuse("session_limit_reached");
      this.world.sessionCount++;
      const session: FakeSession = {
        id: crypto.randomUUID(), classCode: randomCode(), scenario, instructorName, seeds: { "1": randomSeed() },
        phase: scenario.guidedRounds > 0 ? "guided" : "decision", attempt: 1, revealedAttempt: null,
        createdAt: now, expiresAt: next3amCentral(now), lastActivityAt: 0, playStartedAt: null, joinsLocked: false, decisions: [],
      };
      this.world.sessions.set(session.id, session);
      return yes({ sessionId: session.id, classCode: session.classCode, adminLink: `/#admin=${newPlayerToken()}`, expiresAt: session.expiresAt, playUntil: playUntil(session.playStartedAt) });
    });
  }

  private placed(session: FakeSession, group: FakeGroup, member: FakeMember): Joined {
    return {
      groupId: group.id, groupCode: group.code, groupNumber: group.number, seat: member.seat, stations: member.stations,
      scenario: session.scenario, versions: session.scenario.versions, handPlaySeed: session.scenario.handPlaySeed,
      phase: session.phase, attempt: session.attempt, version: group.version,
      playUntil: playUntil(session.playStartedAt ?? this.world.now()),
    };
  }

  private seatIn(group: FakeGroup, token: string, name: string): Result<FakeMember> {
    const active = group.members.filter((m) => !m.left);
    if (active.length >= SEATS_PER_GROUP) return refuse("group_full");
    let seat = 1;
    while (active.some((m) => m.seat === seat)) seat++;
    const hands = stationsAfterJoin(new Map(active.map((m) => [m.seat, m.stations])), seat);
    for (const m of active) m.stations = hands.get(m.seat) ?? [];
    const member = { token, seat, nickname: name, stations: hands.get(seat) ?? [], left: false };
    group.members.push(member);
    group.version++;
    return yes(member);
  }

  join(code: string, nickname: string): Promise<Result<Joined>> {
    const normal = normalizeCode(code);
    if (!isCodeFormat(normal)) return Promise.resolve({ ok: false, code: "wrong_format" });
    const token = this.tokens.get().byCode[normal] ?? newPlayerToken();
    this.tokens.set(withCodeToken(this.tokens.get(), normal, token));
    let heldSeat: string | null = null;
    const done = (result: Result<Joined>): Result<Joined> => {
      const seatToken = heldSeat ?? token;
      if (result.ok) this.tokens.set({ ...withCodeToken(this.tokens.get(), normal, seatToken), seat: { token: seatToken, code: normal } });
      return result;
    };
    const work = (): Result<Joined> => {
      const name = cleanNickname(nickname);
      if (name === null) return refuse("invalid_request");
      const found = this.resolve(normal);
      if (!found) return refuse("code_not_active");
      const { session } = found;
      for (const group of this.world.groupsOf(session.id)) {
        const mine = group.members.find((m) => m.token === token);
        if (!mine) continue;
        if (mine.left) return refuse("removed_from_group");
        if (found.group && found.group.id !== group.id) return refuse("wrong_group");
        return yes(this.placed(session, group, mine));
      }
      // Entering the group code of the seat this browser holds returns that seat.
      const seatToken = this.tokens.get().seat?.token;
      const inHeldSeat = found.group?.members.find((m) => m.token === seatToken && !m.left);
      if (found.group && inHeldSeat) {
        heldSeat = inHeldSeat.token;
        return yes(this.placed(session, found.group, inHeldSeat));
      }
      if (session.phase === "ended" || playIsOver(session.playStartedAt, this.world.now())) return refuse("session_ended");
      if (!this.world.roomsOn) return refuse("rooms_off");
      if (!sameVersions(session.scenario.versions, this.versions)) return refuse("wrong_version");
      if (session.joinsLocked || found.group?.locked) return refuse("group_locked");

      const groups = this.world.groupsOf(session.id);
      const activeGroups = groups.filter((g) => g.members.some((m) => !m.left)).length;
      let group = found.group;
      if (!group) {
        // A class code always starts a new group. An emptied group is never handed to strangers.
        if (activeGroups >= MAX_GROUPS_PER_SESSION || groups.length >= MAX_GROUP_ROWS_PER_SESSION) return refuse("session_full");
        group = {
          id: crypto.randomUUID(), code: randomCode(), number: groups.length + 1, sessionId: session.id, version: 0, flagged: 0,
          locked: false, actions: [], chat: [], members: [], committed: new Set(),
        };
        this.world.groups.set(group.id, group);
      } else if (!group.members.some((m) => !m.left) && activeGroups >= MAX_GROUPS_PER_SESSION) {
        // Joining an emptied group brings it back into the 30, so the limit applies here too.
        return refuse("session_full");
      }
      const seated = this.seatIn(group, token, name);
      if (!seated.ok) return seated;
      session.playStartedAt ??= this.world.now();
      return yes(this.placed(session, group, seated.value));
    };
    return this.world.call(() => done(work()));
  }

  async leave(): Promise<Result<void>> {
    const result = await this.world.call((): Result<void> => {
      const found = this.me();
      if (!found.ok) return found.code === "removed_from_group" ? yes(undefined) : found;
      const { member, group, session } = found.value;
      if (session.phase !== "ended") {
        member.left = true;
        member.stations = [];
        group.version++;
      }
      return yes(undefined);
    });
    if (result.ok) this.tokens.set(withoutSeat(this.tokens.get()));
    return result;
  }

  sendAction(raw: Action): Promise<Result<{ seq: number; version: number }>> {
    const input = clone(raw);
    return this.world.call((): Result<{ seq: number; version: number }> => {
      const found = this.me();
      if (!found.ok) return found;
      const { member, group, session } = found.value;
      const action = parseClientAction(input);
      if (!action) return refuse("invalid_request");
      if (!sameVersions(session.scenario.versions, this.versions)) return refuse("wrong_version");
      const original = group.actions.find((a) => a.actionId === action.actionId);
      if (original) return sameAction(original, action) ? yes({ seq: original.seq, version: group.version }) : refuse("sequence_conflict");
      const now = this.world.now();
      if (session.phase === "ended" || playIsOver(session.playStartedAt, now)) return refuse("session_ended");
      if (action.seat !== member.seat) return refuse("wrong_seat");
      const station = actingStation(action);
      if (station !== null && !member.stations.includes(station)) return refuse("wrong_seat");
      if (action.kind === "hold" && action.by !== action.station) return refuse("invalid_request");
      const committed = group.committed.has(session.attempt);
      if (action.kind === "rewind" && committed) return refuse("rewind_after_commit");
      if (!phaseAllows(action.kind, session.phase)) return refuse("not_in_this_phase");
      if (action.kind === "propose" && committed) return refuse("already_committed");
      if (action.kind === "propose" && !(isRoundChoice(action.method, action.value) && isRoundPrediction(action.method, action.value, action.prediction))) return refuse("invalid_request");
      if (action.seq > MAX_ACTIONS_PER_GROUP) return refuse("action_limit_reached");
      if (action.seq !== group.actions.length + 1) return refuse("sequence_conflict");
      if (!this.world.roomsOn) return refuse("rooms_off");
      group.actions.push(action);
      group.flagged = action.flagged ? action.seat : group.flagged === action.seat ? 0 : group.flagged;
      group.version++;
      session.lastActivityAt = now;
      return yes({ seq: action.seq, version: group.version });
    });
  }

  poll(raw: Since): Promise<Result<PollUpdate>> {
    const input = clone(raw);
    return this.world.call((): Result<PollUpdate> => {
      const since = parseSince(input);
      if (!since) return refuse("invalid_request");
      const found = this.me();
      if (!found.ok) return found;
      const { member, group, session } = found.value;
      if (group.id !== since.groupId) return refuse("wrong_group");
      if (group.version === since.version && since.seq >= group.actions.length) return yes({ changed: false });
      const actions = group.actions.filter((a) => a.seq > since.seq);
      const chat = group.chat.filter((c) => c.id > since.chatId).map(({ author, ...c }): ChatMessage => ({ ...c, mine: author === member.token }));
      const more = actions.length > POLL_PAGE_ACTIONS || chat.length > POLL_PAGE_CHAT;
      const reveal = session.revealedAttempt;
      return yes({
        changed: true,
        version: more ? since.version : group.version,
        more,
        actions: actions.slice(0, POLL_PAGE_ACTIONS),
        chat: chat.slice(0, POLL_PAGE_CHAT),
        phase: session.phase,
        attempt: session.attempt,
        members: group.members
          .filter((m) => !m.left)
          .sort((a, b) => a.seat - b.seat)
          .map((m) => ({ seat: m.seat, nickname: m.nickname, stations: m.stations })),
        revealed:
          reveal === null
            ? null
            : {
                attempt: reveal,
                attemptSeed: session.seeds[String(reveal)] ?? 0,
                decisions: session.decisions
                  .filter((d) => d.attempt === reveal)
                  .map((d) => d.decision)
                  .sort((a, b) => a.groupNumber - b.groupNumber),
              },
      });
    });
  }

  /** A player's chat, with the server's length and rate limits. The admin's chat needs the cookie, which the fake has not. */
  sendChat(raw: string, groupId?: string): Promise<Result<{ messageId: number }>> {
    return this.world.call((): Result<{ messageId: number }> => {
      const found = this.me();
      if (!found.ok) return found;
      const { member, group, session } = found.value;
      if (groupId !== undefined && groupId !== group.id) return refuse("wrong_group");
      const now = this.world.now();
      if (session.phase === "ended" || playIsOver(session.playStartedAt, now)) return refuse("session_ended");
      if (!sameVersions(session.scenario.versions, this.versions)) return refuse("wrong_version");
      const text = cleanChat(raw);
      if (text === null) return refuse("invalid_request");
      if (!this.world.roomsOn) return refuse("rooms_off");
      if (member.lastChatAt !== undefined && now - member.lastChatAt < CHAT_INTERVAL_MS) return { ok: false, code: "rate_limited", retryAfterMs: CHAT_INTERVAL_MS };
      const id = this.world.nextChatId++;
      group.chat.push({ id, seat: member.seat, nickname: member.nickname, text, createdAt: now, mine: false, author: member.token });
      member.lastChatAt = now;
      group.version++;
      session.lastActivityAt = now;
      return yes({ messageId: id });
    });
  }

  /** Commits the group's newest proposal, as the server does, and logs the committed marker. */
  commit(raw: RoundCommit): Promise<Result<void>> {
    const input = clone(raw);
    return this.world.call((): Result<void> => {
      const found = this.me();
      if (!found.ok) return found;
      const { member, group, session } = found.value;
      if (!sameVersions(session.scenario.versions, this.versions)) return refuse("wrong_version");
      if (!Number.isInteger(input.proposalSeq) || input.proposalSeq < 1 || !isRoundChoice(input.method, input.value) || !isRoundPrediction(input.method, input.value, input.prediction)) {
        return refuse("invalid_request");
      }
      if (session.phase === "ended" || playIsOver(session.playStartedAt, this.world.now())) return refuse("session_ended");
      if (session.phase !== "decision") return refuse("not_in_this_phase");
      if (!this.world.roomsOn) return refuse("rooms_off");
      if (group.committed.has(session.attempt)) return refuse("already_committed");
      const lastMarker = Math.max(0, ...group.actions.filter((a) => a.kind === "committed").map((a) => a.seq));
      const proposal = group.actions.find((a) => a.seq === input.proposalSeq);
      if (!proposal || proposal.kind !== "propose" || proposal.seq <= lastMarker) return refuse("invalid_request");
      if (proposal.method !== input.method || proposal.value !== input.value || JSON.stringify(proposal.prediction) !== JSON.stringify(input.prediction)) return refuse("invalid_request");
      if (group.actions.some((a) => a.kind === "propose" && a.seq > input.proposalSeq)) return refuse("sequence_conflict");
      this.world.recordCommit(group.id, session.attempt, { method: input.method, value: input.value, prediction: input.prediction });
      group.actions.push({ kind: "committed", attempt: session.attempt, seq: group.actions.length + 1, actionId: `committed ${String(session.attempt)}`, seat: member.seat, round: 0, hash: null, summary: null, flagged: false });
      group.version++;
      session.lastActivityAt = this.world.now();
      return yes(undefined);
    });
  }

  // Routes later items build.
  private notBuilt<T>(): Promise<Result<T>> {
    return this.world.call((): Result<T> => ({ ok: false, code: "not_found" as ErrorCode }));
  }
  reveal() { return this.notBuilt<never>(); }
  adminLogin() { return this.notBuilt<void>(); }
  adminSummary() { return this.notBuilt<never>(); }
  adminManage() { return this.notBuilt<AdminManaged>(); }
  saveResults() { return this.notBuilt<{ id: string }>(); }
  readResults() { return this.notBuilt<never>(); }
  deleteResults() { return this.notBuilt<void>(); }
  saveScenario() { return this.notBuilt<{ code: string }>(); }
  deleteScenario() { return this.notBuilt<void>(); }
  setRooms() { return this.notBuilt<void>(); }
}
