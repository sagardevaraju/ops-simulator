/**
 * Item 21, the in memory stand in. It has the same interface as polling.ts, and the suite in
 * tests/api/transport.test.ts runs on both. A world holds what the server would, and each
 * client() is one browser with its own token.
 *
 * Known differences from the server, none reachable by the shared suite: no rate limits, a plain
 * clock in place of the 3 AM expiry and its extension, and a much thinner settings check.
 * Routes that later items build answer not_found here too, as they do on the server for now.
 */
import type { Action, Scenario, Versions } from "../core/types";
import {
  actingStation, CODE_ALPHABET, CODE_LENGTH, cleanNickname, dealStations, isCodeFormat, MAX_GROUPS_PER_SESSION, normalizeCode,
  parseClientAction, phaseAllows, sameVersions, SEATS_PER_GROUP,
  type ChatMessage, type GroupDecision, type Joined, type LookupResult, type Phase, type PollUpdate, type Result,
  type ServerErrorCode, type SessionCreated, type Since, type Transport,
} from "./transport";

const FAKE_SESSION_MS = 24 * 3_600_000;
const POLL_LIMIT_MS = 90 * 60_000;
const MAX_SESSIONS = 2;

type FakeMember = { token: string; seat: number; nickname: string; stations: number[]; left: boolean };
type FakeGroup = {
  id: string; code: string; number: number; sessionId: string; version: number;
  locked: boolean; actions: Action[]; chat: ChatMessage[]; members: FakeMember[]; committed: Set<number>;
};
type FakeSession = {
  id: string; classCode: string; scenario: Scenario; seeds: Record<string, number>; phase: Phase; attempt: number;
  revealedAttempt: number | null; createdAt: number; expiresAt: number; decisions: { attempt: number; decision: GroupDecision }[];
};

const refuse = (code: ServerErrorCode): { ok: false; code: ServerErrorCode } => ({ ok: false, code });
const yes = <T>(value: T): Result<T> => ({ ok: true, value });

function randomCode(): string {
  for (;;) {
    const bytes = crypto.getRandomValues(new Uint8Array(CODE_LENGTH));
    const code = [...bytes].map((b) => CODE_ALPHABET.charAt(b % CODE_ALPHABET.length)).join("");
    if (isCodeFormat(code)) return code;
  }
}

export type LocalFakeOptions = { instructorCode: string; versions: Versions; now?: () => number };

export class LocalFakeWorld {
  readonly sessions = new Map<string, FakeSession>();
  readonly groups = new Map<string, FakeGroup>();
  readonly scenarios = new Map<string, Scenario>();
  roomsOn = true;
  sessionCount = 0;

  constructor(readonly options: LocalFakeOptions) {}

  now(): number {
    return (this.options.now ?? Date.now)();
  }

  client(): Transport {
    return new LocalFakeClient(this);
  }

  // What the admin routes will do once they exist. Tests and demos drive these directly.

  lockGroup(groupId: string, locked = true): void {
    const group = this.groups.get(groupId);
    if (group) group.locked = locked;
  }

  setPhase(sessionId: string, phase: Phase): void {
    const session = this.sessions.get(sessionId);
    if (!session) return;
    session.phase = phase;
    this.bumpAll(sessionId);
  }

  endSession(sessionId: string): void {
    for (const group of this.groupsOf(sessionId)) {
      group.chat = [];
      for (const member of group.members) member.nickname = "";
    }
    this.setPhase(sessionId, "ended");
  }

  expireSession(sessionId: string): void {
    const session = this.sessions.get(sessionId);
    if (session) session.expiresAt = this.now();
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

  private bumpAll(sessionId: string): void {
    for (const group of this.groupsOf(sessionId)) group.version++;
  }
}

function randomSeed(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0] ?? 0;
}

class LocalFakeClient implements Transport {
  private token: string | null = null;

  constructor(private readonly world: LocalFakeWorld) {}

  private findPlayer(): Result<{ member: FakeMember; group: FakeGroup; session: FakeSession }> {
    if (!this.token) return refuse("missing_token");
    for (const group of this.world.groups.values()) {
      const member = group.members.find((m) => m.token === this.token);
      if (!member) continue;
      const session = this.world.sessions.get(group.sessionId);
      if (!session) return refuse("invalid_token");
      if (this.world.now() >= session.expiresAt) return refuse("token_expired");
      if (member.left) return refuse("removed_from_group");
      return yes({ member, group, session });
    }
    return refuse("invalid_token");
  }

  private activeSession(id: string): FakeSession | null {
    const session = this.world.sessions.get(id);
    return session && this.world.now() < session.expiresAt ? session : null;
  }

  async status(): Promise<Result<{ roomsOn: boolean }>> {
    return refuse("not_found");
  }

  async lookup(code: string): Promise<Result<LookupResult>> {
    const normal = normalizeCode(code);
    if (!isCodeFormat(normal)) return { ok: false, code: "wrong_format" };
    const settings = this.world.scenarios.get(normal);
    if (settings) return yes({ kind: "scenario", settings });
    for (const session of this.world.sessions.values()) {
      if (session.classCode === normal && this.activeSession(session.id) && session.phase !== "ended") return yes({ kind: "class" });
    }
    for (const group of this.world.groups.values()) {
      const session = this.activeSession(group.sessionId);
      if (group.code === normal && session && session.phase !== "ended") return yes({ kind: "group" });
    }
    return refuse("code_not_active");
  }

  async createSession(instructorCode: string, from: { scenarioCode: string } | { settings: Scenario }): Promise<Result<SessionCreated>> {
    if (!instructorCode) return refuse("missing_token");
    if (instructorCode !== this.world.options.instructorCode) return refuse("invalid_instructor_code");
    let scenario: Scenario | undefined;
    if ("scenarioCode" in from) {
      scenario = this.world.scenarios.get(normalizeCode(from.scenarioCode));
      if (!scenario) return refuse("code_not_active");
    } else {
      scenario = from.settings;
    }
    if (typeof scenario !== "object" || !scenario.versions) return refuse("invalid_settings");
    if (!this.world.roomsOn) return refuse("rooms_off");
    if (this.world.sessionCount >= MAX_SESSIONS) return refuse("session_limit_reached");
    this.world.sessionCount++;
    const now = this.world.now();
    const session: FakeSession = {
      id: crypto.randomUUID(),
      classCode: randomCode(),
      scenario,
      seeds: { "1": randomSeed() },
      phase: scenario.guidedRounds > 0 ? "guided" : "decision",
      attempt: 1,
      revealedAttempt: null,
      createdAt: now,
      expiresAt: now + FAKE_SESSION_MS,
      decisions: [],
    };
    this.world.sessions.set(session.id, session);
    return yes({ sessionId: session.id, classCode: session.classCode, adminLink: `/#admin=${crypto.randomUUID()}`, expiresAt: session.expiresAt });
  }

  async join(code: string, nickname: string): Promise<Result<Joined>> {
    const normal = normalizeCode(code);
    if (!isCodeFormat(normal)) return { ok: false, code: "wrong_format" };
    const name = cleanNickname(nickname);
    if (name === null) return refuse("invalid_request");
    const existing = [...this.world.groups.values()].find((g) => g.code === normal) ?? null;
    const classSession = [...this.world.sessions.values()].find((s) => s.classCode === normal) ?? null;
    const session = this.activeSession(existing?.sessionId ?? classSession?.id ?? "");
    if (!session) return refuse("code_not_active");
    if (session.phase === "ended") return refuse("session_ended");
    if (!sameVersions(session.scenario.versions, this.world.options.versions)) return refuse("wrong_version");
    if (existing?.locked) return refuse("group_locked");

    let group = existing;
    if (!group) {
      const count = this.world.groupsOf(session.id).length;
      if (count >= MAX_GROUPS_PER_SESSION) return refuse("session_full");
      group = {
        id: crypto.randomUUID(), code: randomCode(), number: count + 1, sessionId: session.id, version: 1,
        locked: false, actions: [], chat: [], members: [], committed: new Set(),
      };
      this.world.groups.set(group.id, group);
    } else {
      group.version++;
    }
    const active = group.members.filter((m) => !m.left);
    if (active.length >= SEATS_PER_GROUP) {
      group.version--;
      return refuse("group_full");
    }
    let seat = 1;
    while (active.some((m) => m.seat === seat)) seat++;
    const hands = dealStations([...active.map((m) => m.seat), seat]);
    for (const member of active) member.stations = hands.get(member.seat) ?? [];
    const token = crypto.randomUUID();
    group.members.push({ token, seat, nickname: name, stations: hands.get(seat) ?? [], left: false });
    this.token = token;
    return yes({
      groupId: group.id,
      groupCode: group.code,
      groupNumber: group.number,
      seat,
      stations: hands.get(seat) ?? [],
      scenario: session.scenario,
      versions: session.scenario.versions,
      handPlaySeed: session.scenario.handPlaySeed,
      phase: session.phase,
      attempt: session.attempt,
      version: group.version,
    });
  }

  async leave(): Promise<Result<void>> {
    const found = this.findPlayer();
    if (!found.ok) return found;
    const { member, group, session } = found.value;
    if (session.phase !== "ended") {
      member.left = true;
      member.stations = [];
      group.version++;
    }
    this.token = null;
    return yes(undefined);
  }

  async sendAction(raw: Action): Promise<Result<{ seq: number; version: number }>> {
    const found = this.findPlayer();
    if (!found.ok) return found;
    const { member, group, session } = found.value;
    const action = parseClientAction(raw);
    if (!action) return refuse("invalid_request");
    if (!sameVersions(session.scenario.versions, this.world.options.versions)) return refuse("wrong_version");
    const original = group.actions.find((a) => a.actionId === action.actionId);
    if (original) return yes({ seq: original.seq, version: group.version });
    if (session.phase === "ended") return refuse("session_ended");
    if (action.seat !== member.seat) return refuse("wrong_seat");
    const station = actingStation(action);
    if (station !== null && !member.stations.includes(station)) return refuse("wrong_seat");
    const committed = group.committed.has(session.attempt);
    if (action.kind === "rewind" && committed) return refuse("rewind_after_commit");
    if (!phaseAllows(action.kind, session.phase)) return refuse("not_in_this_phase");
    if (action.kind === "propose" && committed) return refuse("already_committed");
    if (action.seq !== group.actions.length + 1) return refuse("sequence_conflict");
    group.actions.push(action);
    group.version++;
    return yes({ seq: action.seq, version: group.version });
  }

  async poll(since: Since): Promise<Result<PollUpdate>> {
    const found = this.findPlayer();
    if (!found.ok) return found;
    const { group, session } = found.value;
    if (group.id !== since.groupId) return refuse("wrong_group");
    if (session.phase !== "ended" && this.world.now() >= session.createdAt + POLL_LIMIT_MS) return refuse("session_ended");
    if (group.version === since.version) return yes({ changed: false });
    const reveal = session.revealedAttempt;
    return yes({
      changed: true,
      version: group.version,
      actions: group.actions.filter((a) => a.seq > since.seq),
      chat: group.chat.filter((c) => c.id > since.chatId),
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
              decisions: session.decisions.filter((d) => d.attempt === reveal).map((d) => d.decision),
            },
    });
  }

  // Routes later items build.
  async sendChat(): Promise<Result<{ messageId: number }>> { return refuse("not_found"); }
  async commit(): Promise<Result<void>> { return refuse("not_found"); }
  async reveal(): Promise<Result<never>> { return refuse("not_found"); }
  async adminLogin(): Promise<Result<void>> { return refuse("not_found"); }
  async adminSummary(): Promise<Result<never>> { return refuse("not_found"); }
  async adminManage(): Promise<Result<void>> { return refuse("not_found"); }
  async saveResults(): Promise<Result<{ id: string }>> { return refuse("not_found"); }
  async readResults(): Promise<Result<never>> { return refuse("not_found"); }
  async deleteResults(): Promise<Result<void>> { return refuse("not_found"); }
  async saveScenario(): Promise<Result<{ code: string }>> { return refuse("not_found"); }
  async deleteScenario(): Promise<Result<void>> { return refuse("not_found"); }
  async setRooms(): Promise<Result<void>> { return refuse("not_found"); }
}
