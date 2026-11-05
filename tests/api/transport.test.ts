/**
 * Item 21. One suite on both transports: polling.ts talking to the real dispatcher, and the
 * in memory localFake.ts. Each case runs the same steps and expects the same answers, so a screen
 * cannot tell which it holds. The poll loop's timing is tested below on a fake clock.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { endSession } from "../../src/server/routes/session";
import type { Action, Scenario, Versions } from "../../src/core/types";
import { LocalFakeWorld } from "../../src/transport/localFake";
import {
  createPollLoop, memoryTokenStore, PollingTransport, POLL_ACTIVE_MS, POLL_HAND_MS, POLL_IDLE_LIMIT_MS, POLL_MAX_BACKOFF_MS, POLL_WAITING_MS,
  type PollEnvironment, type TokenStore,
} from "../../src/transport/polling";
import { ERROR_MESSAGES, type ErrorCode, type Joined, type PollUpdate, type Result, type ServerErrorCode, type Since, type Transport } from "../../src/transport/transport";
import { ERROR_STATUS } from "../../src/server/http";
import { INSTRUCTOR_CODE, makeHarness, MINUTE, scenario, START_TIME, VERSIONS, type Harness } from "../helpers/api_harness";

/** What the suite needs from a world, beyond what a Transport can do by itself. */
type World = {
  /** One tab. Tabs given the same browser share a token, and a client may run other versions. */
  client(options?: { browser?: TokenStore; versions?: Versions }): Transport;
  browser(): TokenStore;
  /** The next reply is lost after the server has done the work. */
  loseNextReply(): void;
  lockGroup(groupId: string): Promise<void>;
  endSession(sessionId: string): Promise<void>;
  expireSession(sessionId: string): Promise<void>;
  setPhase(sessionId: string, phase: string): Promise<void>;
  roomsOff(): Promise<void>;
  addScenario(code: string, settings: Scenario, expiresAt?: number): Promise<void>;
  commit(groupId: string, sessionId: string, attempt?: number): Promise<void>;
  /** admin/manage startDecision, by the admin token from the session's admin link. */
  startDecision(sessionId: string, adminToken: string): Promise<Result<unknown>>;
  /** The admin posts into a group's chat. */
  adminChat(adminToken: string, groupId: string, text: string): Promise<Result<unknown>>;
  /** Starts attempt 2 and reveals attempt 1. Returns the seed for each. */
  revealFirstAttempt(sessionId: string): Promise<{ first: number; second: number }>;
  advance(ms: number): void;
  close(): void;
};

async function polling(): Promise<World> {
  const h: Harness = await makeHarness();
  const fields = async (sessionId: string) =>
    JSON.parse(String((await h.db.read("SELECT attempt_seeds FROM sessions WHERE id = ?", [sessionId]))[0]?.["attempt_seeds"])) as Record<string, number>;
  let devices = 0;
  let lose = false;
  return {
    // Each client is its own device on its own address, as phones on a class network would be.
    client: (options = {}) => {
      const through = h.fetchFrom(`192.0.2.${String(devices++)}`);
      const fetchFn: typeof fetch = async (input, init) => {
        const response = await through(input, init);
        if (!lose) return response;
        lose = false;
        throw new Error("reply lost");
      };
      return new PollingTransport({ versions: options.versions ?? VERSIONS, fetchFn, tokens: options.browser ?? memoryTokenStore() });
    },
    browser: () => memoryTokenStore(),
    loseNextReply: () => void (lose = true),
    lockGroup: async (id) => void (await h.db.write("UPDATE groups SET locked = 1 WHERE id = ?", [id])),
    endSession: (id) => endSession(h.db, id, h.time.now),
    expireSession: async (id) => void (await h.db.write("UPDATE sessions SET expires_at = ?, last_activity_at = 0 WHERE id = ?", [h.time.now, id])),
    setPhase: async (id, phase) =>
      void (await h.db.writeAll([
        { sql: "UPDATE sessions SET phase = ? WHERE id = ?", args: [phase, id] },
        { sql: "UPDATE groups SET version = version + 1 WHERE session_id = ?", args: [id] },
      ])),
    roomsOff: async () => void (await h.db.write("UPDATE settings SET rooms_on = 0")),
    addScenario: async (code, settings, expiresAt) =>
      void (await h.db.writeAll([
        { sql: "INSERT INTO scenarios (code, settings, versions, keep, created_at, expires_at) VALUES (?, ?, '{}', ?, 0, ?)", args: [code, JSON.stringify(settings), expiresAt === undefined ? 1 : 0, expiresAt ?? null] },
        { sql: "INSERT INTO codes (code, kind, target_id, expires_at) VALUES (?, 'scenario', ?, ?)", args: [code, code, expiresAt ?? null] },
      ])),
    commit: async (groupId, sessionId, attempt = 1) =>
      void (await h.db.write("INSERT INTO decisions (group_id, attempt, session_id, method, value, prediction, created_at) VALUES (?, ?, ?, 'conwip', ?, '[1]', 0)", [groupId, attempt, sessionId, 4 + attempt])),
    async startDecision(_id, adminToken) {
      const reply = await h.post("admin/manage", { adminCookie: adminToken, body: { kind: "startDecision" } });
      return reply.status === 200 ? { ok: true, value: reply.body } : { ok: false, code: reply.body["code"] as ErrorCode };
    },
    async adminChat(adminToken, groupId, text) {
      const reply = await h.post("chat", { adminCookie: adminToken, body: { text, groupId, versions: VERSIONS } });
      return reply.status === 200 ? { ok: true, value: reply.body } : { ok: false, code: reply.body["code"] as ErrorCode };
    },
    async revealFirstAttempt(id) {
      const seeds = { first: 111, second: 222 };
      await h.db.writeAll([
        { sql: "UPDATE sessions SET attempt_seeds = ?, attempt = 2, revealed_attempt = 1, phase = 'revealed' WHERE id = ?", args: [JSON.stringify({ "1": seeds.first, "2": seeds.second }), id] },
        { sql: "UPDATE groups SET version = version + 1 WHERE session_id = ?", args: [id] },
      ]);
      expect((await fields(id))["2"]).toBe(seeds.second);
      return seeds;
    },
    advance: (ms) => void (h.time.now += ms),
    close: () => h.close(),
  };
}

function fake(): World {
  const time = { now: START_TIME };
  const world = new LocalFakeWorld({ instructorCode: INSTRUCTOR_CODE, now: () => time.now });
  return {
    client: (options = {}) => world.client({ versions: options.versions ?? VERSIONS, ...(options.browser ? { tokens: options.browser } : {}) }),
    browser: () => world.browser(),
    loseNextReply: () => world.injectFault("lost_reply"),
    lockGroup: async (id) => world.lockGroup(id),
    endSession: async (id) => world.endSession(id),
    expireSession: async (id) => world.expireSession(id),
    setPhase: async (id, phase) => world.setPhase(id, phase as "decision"),
    roomsOff: async () => void (world.roomsOn = false),
    addScenario: async (code, settings, expiresAt) => world.addScenario(code, settings, expiresAt ?? null),
    commit: async (groupId, _sessionId, attempt = 1) => world.recordCommit(groupId, attempt, { method: "conwip", value: 4 + attempt, prediction: [1] }),
    startDecision: async (id) => world.startDecision(id),
    adminChat: async (_token, groupId, text) => world.adminChat(groupId, text),
    async revealFirstAttempt(id) {
      world.startAttempt(id, 2);
      const session = world.sessions.get(id);
      if (!session) throw new Error("no session");
      session.seeds = { "1": 111, "2": 222 };
      world.reveal(id, 1);
      return { first: 111, second: 222 };
    },
    advance: (ms) => void (time.now += ms),
    close: () => {},
  };
}

function value<T>(result: Result<T>): T {
  if (!result.ok) throw new Error(`Refused with ${result.code}`);
  return result.value;
}
const refused = (code: ErrorCode) => ({ ok: false, code });

let actionNumber = 0;
function action(seq: number, overrides: Record<string, unknown> = {}): Action {
  return {
    kind: "endTurn", station: 3, seq, actionId: `id${String(actionNumber++)}`, seat: 1, round: 1, hash: 9, flagged: false,
    summary: { round: 1, wip: 3, shipped: seq },
    ...overrides,
  } as Action;
}
const sinceStart = (joined: Joined): Since => ({ groupId: joined.groupId, version: 0, seq: 0, chatId: 0 });

describe.each([
  ["polling.ts on the dispatcher", polling],
  ["localFake.ts", async () => fake()],
])("the Transport interface: %s", (_name, makeWorld) => {
  let world: World;
  let teacher: Transport;

  beforeEach(async () => {
    world = await makeWorld();
    teacher = world.client();
  });
  afterEach(() => world.close());

  async function start(settings = scenario()) {
    const session = value(await teacher.createSession(INSTRUCTOR_CODE, { settings }));
    const ada = world.client();
    const adaJoined = value(await ada.join(session.classCode, "Ada"));
    return { session, ada, adaJoined };
  }

  it("creates a session only with the instructor code", async () => {
    expect(await teacher.createSession("wrong", { settings: scenario() })).toEqual(refused("invalid_instructor_code"));
    const session = value(await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario() }));
    expect(session.classCode).toMatch(/^[A-Z2-9]{6}$/);
    expect(session.adminLink).toMatch(/^\/#admin=/);
  });

  it("refuses bad settings and rooms off, but not a third session", async () => {
    expect(await teacher.createSession(INSTRUCTOR_CODE, { settings: 7 as unknown as Scenario })).toEqual(refused("invalid_settings"));
    for (let i = 0; i < 3; i++) value(await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario() }));
    await world.roomsOff();
    expect(await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario() })).toEqual(refused("rooms_off"));
  });

  it("looks up each kind of code, and refuses what cannot be a code without asking", async () => {
    const { session, adaJoined } = await start();
    await world.addScenario("SCENA2", scenario({ label: "Saved" }));
    expect(value(await teacher.lookup(session.classCode))).toEqual({ kind: "class" });
    expect(value(await teacher.lookup(adaJoined.groupCode.toLowerCase()))).toEqual({ kind: "group" });
    expect(value(await teacher.lookup("SCENA2"))).toEqual({ kind: "scenario", settings: scenario({ label: "Saved" }) });
    expect(await teacher.lookup("NAPE22")).toEqual(refused("code_not_active"));
    expect(await teacher.lookup("123456")).toEqual(refused("wrong_format"));
    expect(await teacher.lookup("abc")).toEqual(refused("wrong_format"));
    expect(await teacher.join("abc", "Ada")).toEqual(refused("wrong_format"));
  });

  it("starts a session from a scenario code", async () => {
    await world.addScenario("SCENA2", scenario({ label: "Saved" }));
    const session = value(await teacher.createSession(INSTRUCTOR_CODE, { scenarioCode: "SCENA2" }));
    const joined = value(await world.client().join(session.classCode, "Ada"));
    expect(joined.scenario.label).toBe("Saved");
    expect(await teacher.createSession(INSTRUCTOR_CODE, { scenarioCode: "NAPE22" })).toEqual(refused("code_not_active"));
  });

  it("join returns everything a screen needs, and no token", async () => {
    const { adaJoined } = await start();
    expect(adaJoined).toMatchObject({ groupNumber: 1, seat: 1, stations: [1, 2, 3], versions: VERSIONS, handPlaySeed: 11, phase: "guided", attempt: 1, version: 1 });
    expect(Object.keys(adaJoined)).not.toContain("playerToken");
    expect(adaJoined.scenario).toEqual(scenario());
  });

  it("fills seats, deals stations and refuses a fourth player", async () => {
    const { adaJoined } = await start();
    const bo = value(await world.client().join(adaJoined.groupCode, "Bo"));
    const cy = value(await world.client().join(adaJoined.groupCode, "Cy"));
    expect([bo.seat, bo.stations, bo.version]).toEqual([2, [3], 2]);
    expect([cy.seat, cy.stations, cy.version]).toEqual([3, [3], 3]);
    expect(await world.client().join(adaJoined.groupCode, "Di")).toEqual(refused("group_full"));
    const blank = await world.client().join(adaJoined.groupCode, "  ");
    expect(blank).toEqual(refused("invalid_request"));
  });

  it("refuses a locked group, and an ended session", async () => {
    const { session, adaJoined, ada } = await start();
    await world.lockGroup(adaJoined.groupId);
    expect(await world.client().join(adaJoined.groupCode, "Bo")).toEqual(refused("group_locked"));
    expect((await ada.sendAction(action(1))).ok).toBe(true);
    await world.endSession(session.sessionId);
    expect(await world.client().join(session.classCode, "Bo")).toEqual(refused("session_ended"));
    expect(await ada.sendAction(action(2))).toEqual(refused("session_ended"));
    expect(await teacher.lookup(session.classCode)).toEqual(refused("code_not_active"));
  });

  it("refuses a new group past the session limit", async () => {
    const { session } = await start();
    for (let i = 1; i < 30; i++) value(await world.client().join(session.classCode, `P${String(i)}`));
    expect(await world.client().join(session.classCode, "Late")).toEqual(refused("session_full"));
  });

  it("orders actions, returns the original on a retry and refuses a conflict", async () => {
    const { ada, adaJoined } = await start();
    const first = action(1);
    expect(value(await ada.sendAction(first))).toEqual({ seq: 1, version: adaJoined.version + 1 });
    expect(value(await ada.sendAction(first))).toEqual({ seq: 1, version: adaJoined.version + 1 });
    expect(await ada.sendAction(action(1))).toEqual(refused("sequence_conflict"));
    expect(value(await ada.sendAction(action(2)))).toEqual({ seq: 2, version: adaJoined.version + 2 });
    expect(await ada.sendAction(action(3, { hash: -1 }))).toEqual(refused("invalid_request"));
    expect(await ada.sendAction(action(3, { kind: "committed", attempt: 1 }))).toEqual(refused("invalid_request"));
  });

  it("checks the seat and the station", async () => {
    const { ada, adaJoined } = await start();
    const bo = world.client();
    value(await bo.join(adaJoined.groupCode, "Bo"));
    expect(await ada.sendAction(action(1, { station: 3 }))).toEqual(refused("wrong_seat"));
    expect(await ada.sendAction(action(1, { seat: 2, station: 1 }))).toEqual(refused("wrong_seat"));
    expect(await bo.sendAction(action(1, { seat: 2, kind: "release", count: 1 }))).toEqual(refused("wrong_seat"));
    expect((await bo.sendAction(action(1, { seat: 2, station: 3 }))).ok).toBe(true);
  });

  it("checks the phase and the commit", async () => {
    const { session, ada, adaJoined } = await start();
    const propose = { kind: "propose", method: "conwip", value: 4, prediction: [90, 0, -1] };
    expect(await ada.sendAction(action(1, propose))).toEqual(refused("not_in_this_phase"));
    await world.setPhase(session.sessionId, "decision");
    expect(await ada.sendAction(action(1))).toEqual(refused("not_in_this_phase"));
    expect((await ada.sendAction(action(1, propose))).ok).toBe(true);
    await world.commit(adaJoined.groupId, session.sessionId);
    expect(await ada.sendAction(action(2, propose))).toEqual(refused("already_committed"));
    expect(await ada.sendAction(action(2, { kind: "rewind", toRound: 1 }))).toEqual(refused("rewind_after_commit"));
  });

  it("delivers a teammate's actions and membership through poll", async () => {
    const { ada, adaJoined } = await start();
    const bo = world.client();
    const boJoined = value(await bo.join(adaJoined.groupCode, "Bo"));
    const sent = action(1, { seat: 2, station: 3 });
    const { version } = value(await bo.sendAction(sent));

    const update = value(await ada.poll(sinceStart(adaJoined)));
    expect(update).toEqual({
      changed: true,
      version,
      more: false,
      actions: [sent],
      chat: [],
      phase: "guided",
      attempt: 1,
      members: [
        { seat: 1, nickname: "Ada", stations: [1, 2] },
        { seat: 2, nickname: "Bo", stations: [3] },
      ],
      revealed: null,
    } satisfies PollUpdate);

    expect(value(await ada.poll({ ...sinceStart(adaJoined), version, seq: 1 }))).toEqual({ changed: false });
    const later = value(await ada.poll({ ...sinceStart(adaJoined), seq: 1 }));
    expect(later.changed && later.actions).toEqual([]);
    expect(boJoined.groupId).toBe(adaJoined.groupId);
  });

  it("refuses another group's poll, an expired token and a stale one", async () => {
    const { session, ada, adaJoined } = await start();
    const bo = world.client();
    const boJoined = value(await bo.join(session.classCode, "Bo"));
    expect(await ada.poll(sinceStart(boJoined))).toEqual(refused("wrong_group"));
    expect(await world.client().poll(sinceStart(adaJoined))).toEqual(refused("missing_token"));
    await world.expireSession(session.sessionId);
    expect(await ada.poll(sinceStart(adaJoined))).toEqual(refused("token_expired"));
    expect(await ada.sendAction(action(1))).toEqual(refused("token_expired"));
  });

  it("stops play at 90 minutes, and keeps answering polls", async () => {
    const { session, ada, adaJoined } = await start();
    world.advance(90 * MINUTE);
    expect(await ada.sendAction(action(1))).toEqual(refused("session_ended"));
    expect(await world.client().join(session.classCode, "Late")).toEqual(refused("session_ended"));
    expect((await ada.poll(sinceStart(adaJoined))).ok).toBe(true);
  });

  it("refuses a missing decision field and bad numbers in settings", async () => {
    const noDecision: Partial<Scenario> = scenario();
    delete noDecision.decision;
    expect(await teacher.createSession(INSTRUCTOR_CODE, { settings: noDecision as Scenario })).toEqual(refused("invalid_settings"));
    expect(await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario({ horizon: 1.5 }) })).toEqual(refused("invalid_settings"));
    expect(await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario({ lineLength: 5 }) })).toEqual(refused("invalid_settings"));
  });

  it("two tabs of one browser share a token, so the second tab joins as the same player", async () => {
    const { session } = await start();
    const browser = world.browser();
    const first = value(await world.client({ browser }).join(session.classCode, "Bo"));
    const secondTab = world.client({ browser });
    const second = value(await secondTab.join(session.classCode, "Bo"));
    expect(second).toEqual(first);
    expect((await secondTab.sendAction(action(1))).ok).toBe(true);
  });

  it("a join whose reply was lost is retried into the same seat", async () => {
    const { adaJoined } = await start();
    const bo = world.client();
    world.loseNextReply();
    expect(await bo.join(adaJoined.groupCode, "Bo")).toEqual(refused("server_unreachable"));
    const retried = value(await bo.join(adaJoined.groupCode, "Bo"));
    expect(retried.seat).toBe(2);
    const cy = value(await world.client().join(adaJoined.groupCode, "Cy"));
    expect(cy.seat).toBe(3);
  });

  it("an action whose reply was lost is answered the same on retry", async () => {
    const { ada } = await start();
    const sent = action(1);
    world.loseNextReply();
    expect(await ada.sendAction(sent)).toEqual(refused("server_unreachable"));
    expect(value(await ada.sendAction(sent)).seq).toBe(1);
    expect(await ada.sendAction({ ...sent, hash: 1 })).toEqual(refused("sequence_conflict"));
  });

  it("what comes back is a copy, as over a network, so changing it changes nothing held", async () => {
    const { session, ada, adaJoined } = await start();
    adaJoined.scenario.label = "changed by a screen";
    adaJoined.stations.push(9);
    const update = value(await ada.poll(sinceStart(adaJoined)));
    expect(update.changed && update.members[0]?.stations).toEqual([1, 2, 3]);
    const again = value(await ada.join(session.classCode, "Ada")); // A reload, so the same seat.
    expect(again.scenario.label).toBe("Test scenario");
  });

  it("a failed join in a second tab leaves the first tab's seat working", async () => {
    const { session, adaJoined } = await start();
    const browser = world.browser();
    const tab1 = world.client({ browser });
    const mine = value(await tab1.join(session.classCode, "Bo"));
    const tab2 = world.client({ browser });
    expect(await tab2.join("NAPE22", "Bo")).toEqual(refused("code_not_active"));
    await world.lockGroup(adaJoined.groupId);
    expect(await tab2.join(adaJoined.groupCode, "Bo")).toEqual(refused("group_locked"));
    expect((await tab1.poll(sinceStart(mine))).ok).toBe(true);
    expect((await tab1.sendAction(action(1))).ok).toBe(true);
  });

  it("refuses bad since values", async () => {
    const { ada, adaJoined } = await start();
    expect(await ada.poll({ ...sinceStart(adaJoined), version: -1 })).toEqual(refused("invalid_request"));
    expect(await ada.poll({ ...sinceStart(adaJoined), seq: 1.5 })).toEqual(refused("invalid_request"));
    expect(await ada.poll({ ...sinceStart(adaJoined), groupId: "" })).toEqual(refused("invalid_request"));
  });

  it("an ended session still expires at its stored time", async () => {
    const { session, ada, adaJoined } = await start();
    await world.endSession(session.sessionId);
    world.advance(Date.UTC(2026, 10, 3, 9) - START_TIME);
    expect(await ada.poll(sinceStart(adaJoined))).toEqual(refused("token_expired"));
  });

  it("an expired scenario code is not active", async () => {
    await world.addScenario("AGED22", scenario(), START_TIME + 1);
    expect(value(await teacher.lookup("AGED22")).kind).toBe("scenario");
    world.advance(1);
    expect(await teacher.lookup("AGED22")).toEqual(refused("code_not_active"));
    expect(await teacher.createSession(INSTRUCTOR_CODE, { scenarioCode: "AGED22" })).toEqual(refused("code_not_active"));
  });

  it("revealed decisions come in group order", async () => {
    const { session, ada, adaJoined } = await start();
    const bo = value(await world.client().join(session.classCode, "Bo"));
    await world.commit(bo.groupId, session.sessionId, 1);
    await world.commit(adaJoined.groupId, session.sessionId, 1);
    await world.revealFirstAttempt(session.sessionId);
    const update = value(await ada.poll(sinceStart(adaJoined)));
    expect(update.changed && update.revealed?.decisions.map((d) => d.groupNumber)).toEqual([1, 2]);
  });

  it("play time starts at the first join, and the create reply has none yet", async () => {
    const session = value(await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario() }));
    expect(session.playUntil).toBeNull();
    world.advance(2 * 60 * MINUTE);
    const ada = world.client();
    value(await ada.join(session.classCode, "Ada"));
    world.advance(89 * MINUTE);
    expect((await ada.sendAction(action(1))).ok).toBe(true);
    world.advance(MINUTE);
    expect(await ada.sendAction(action(2))).toEqual(refused("session_ended"));
  });

  it("a late joiner polling with join's version still gets the history", async () => {
    const { ada, adaJoined } = await start();
    value(await ada.sendAction(action(1)));
    const bo = world.client();
    const boJoined = value(await bo.join(adaJoined.groupCode, "Bo"));
    const update = value(await bo.poll({ groupId: boJoined.groupId, version: boJoined.version, seq: 0, chatId: 0 }));
    expect(update.changed && update.actions.map((a) => a.seq)).toEqual([1]);
  });

  it("rejoining an emptied group by its code is refused when 30 groups have players", async () => {
    const { session, ada, adaJoined } = await start();
    for (let i = 1; i < 30; i++) value(await world.client().join(session.classCode, `P${String(i)}`));
    value(await ada.leave());
    value(await world.client().join(session.classCode, "Takes the place"));
    expect(await world.client().join(adaJoined.groupCode, "Back")).toEqual(refused("session_full"));
  });

  it("entering your own group's code keeps your seat, with no second one", async () => {
    const { ada, adaJoined } = await start();
    const again = value(await ada.join(adaJoined.groupCode, "Ada"));
    expect([again.groupId, again.seat]).toEqual([adaJoined.groupId, 1]);
    const bo = value(await world.client().join(adaJoined.groupCode, "Bo"));
    expect(bo.seat).toBe(2);
    expect((await ada.sendAction(action(1, { station: 1 }))).ok).toBe(true);
  });

  it("join carries playUntil, 90 minutes from the first join", async () => {
    const { adaJoined } = await start();
    expect(adaJoined.playUntil).toBe(START_TIME + 90 * MINUTE);
  });

  it("the action cap has its own code", async () => {
    const { ada } = await start();
    expect(await ada.sendAction(action(5_001))).toEqual(refused("action_limit_reached"));
  });

  it("a client on other versions is refused", async () => {
    const { session } = await start();
    const old = world.client({ versions: { ...VERSIONS, engine: 0 } });
    expect(await old.join(session.classCode, "Old")).toEqual(refused("wrong_version"));
  });

  it("a reveal shows only that attempt's decisions", async () => {
    const { session, ada, adaJoined } = await start();
    await world.commit(adaJoined.groupId, session.sessionId, 1);
    await world.commit(adaJoined.groupId, session.sessionId, 2);
    await world.revealFirstAttempt(session.sessionId);
    const update = value(await ada.poll(sinceStart(adaJoined)));
    expect(update.changed && update.revealed?.decisions).toEqual([{ groupNumber: 1, method: "conwip", value: 5, prediction: [1] }]);
  });

  it("reveals only the revealed attempt's seed", async () => {
    const { session, ada, adaJoined } = await start();
    expect(value(await ada.poll(sinceStart(adaJoined)))).toMatchObject({ revealed: null });
    await world.commit(adaJoined.groupId, session.sessionId);
    const { first, second } = await world.revealFirstAttempt(session.sessionId);
    const update = value(await ada.poll(sinceStart(adaJoined)));
    expect(update).toMatchObject({
      phase: "revealed",
      attempt: 2,
      revealed: { attempt: 1, attemptSeed: first, decisions: [{ groupNumber: 1, method: "conwip", value: 5, prediction: [1] }] },
    });
    expect(JSON.stringify(update)).not.toContain(String(second));
  });

  it("end session returns the ended phase on the next poll, with names and chat gone", async () => {
    const { session, ada, adaJoined } = await start();
    await world.endSession(session.sessionId);
    const update = value(await ada.poll({ ...sinceStart(adaJoined), version: adaJoined.version }));
    expect(update).toMatchObject({ changed: true, phase: "ended", chat: [], members: [{ seat: 1, nickname: "" }] });
  });

  it("leaving frees the seat and forgets the token, and no automatic takeover happens", async () => {
    const { ada, adaJoined } = await start();
    const bo = world.client();
    const boJoined = value(await bo.join(adaJoined.groupCode, "Bo"));
    expect(value(await bo.leave())).toBeUndefined();
    expect(await bo.poll(sinceStart(boJoined))).toEqual(refused("missing_token"));
    expect(value(await ada.poll(sinceStart(adaJoined)))).toMatchObject({ members: [{ seat: 1, nickname: "Ada", stations: [1, 2] }] });
    const cy = value(await world.client().join(adaJoined.groupCode, "Cy"));
    expect(cy.seat).toBe(2);
  });

  it("signs the admin's chat messages with the instructor's name, trimmed, and refuses one too long", async () => {
    expect(await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario() }, "x".repeat(31))).toEqual(refused("invalid_request"));
    expect(await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario() }, 7 as unknown as string)).toEqual(refused("invalid_request"));
    const session = value(await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario() }, "  Prof Watson  "));
    const ada = world.client();
    const adaJoined = value(await ada.join(session.classCode, "Ada"));
    value(await world.adminChat(session.adminLink.split("#admin=")[1] ?? "", adaJoined.groupId, "Two minutes left"));
    const update = value(await ada.poll(sinceStart(adaJoined)));
    expect(update.changed && update.chat).toMatchObject([{ seat: null, nickname: "Prof Watson", text: "Two minutes left", mine: false }]);
  });

  it("an admin message carries an empty name when none was given, which shows as Instructor", async () => {
    const session = value(await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario() }, "   "));
    const ada = world.client();
    const adaJoined = value(await ada.join(session.classCode, "Ada"));
    value(await world.adminChat(session.adminLink.split("#admin=")[1] ?? "", adaJoined.groupId, "Hello"));
    const update = value(await ada.poll(sinceStart(adaJoined)));
    expect(update.changed && update.chat.map((m) => [m.seat, m.nickname])).toEqual([[null, ""]]);
  });

  it("moves the class from hand play to the shared call once, and every member's next poll carries it", async () => {
    const { session, ada, adaJoined } = await start();
    const token = session.adminLink.split("#admin=")[1] ?? "";
    expect((await ada.sendAction(action(1))).ok).toBe(true);
    const before = value(await ada.poll(sinceStart(adaJoined)));
    expect(before.changed && before.phase).toBe("guided");
    expect((await world.startDecision(session.sessionId, token)).ok).toBe(true);
    const after = value(await ada.poll({ ...sinceStart(adaJoined), version: before.changed ? before.version : 0, seq: 1 }));
    expect(after).toMatchObject({ changed: true, phase: "decision", actions: [] });
    expect(await ada.sendAction(action(2))).toEqual(refused("not_in_this_phase"));
    expect((await ada.sendAction(action(2, { kind: "propose", method: "conwip", value: 10, prediction: [95, 1, 10] }))).ok).toBe(true);
    expect(await world.startDecision(session.sessionId, token)).toEqual(refused("not_in_this_phase"));
    await world.endSession(session.sessionId);
    expect(await world.startDecision(session.sessionId, token)).toEqual(refused("session_ended"));
  });

  it("a machine is taken down only by its station's player, and the hold is signed by the station", async () => {
    const { ada, adaJoined } = await start();
    const bo = world.client();
    value(await bo.join(adaJoined.groupCode, "Bo"));
    const hold = (seq: number, station: number, seat: number, by: number) => action(seq, { kind: "hold", station, down: true, by, seat });
    expect(await bo.sendAction(hold(1, 1, 2, 1))).toEqual(refused("wrong_seat"));
    // Signed by the seat, a hold could outlive the deal that gave the station to that seat.
    expect(await bo.sendAction(hold(1, 3, 2, 2))).toEqual(refused("invalid_request"));
    expect(await bo.sendAction(action(1, { kind: "hold", station: 3, down: "yes", by: 3, seat: 2 }))).toEqual(refused("invalid_request"));
    expect((await bo.sendAction(hold(1, 3, 2, 3))).ok).toBe(true);
    expect((await ada.sendAction(hold(2, 2, 1, 2))).ok).toBe(true);
    const log = value(await ada.poll(sinceStart(adaJoined)));
    expect(log.changed && log.actions.map((a) => [a.kind, a.seat, a.kind === "hold" ? a.by : 0])).toEqual([["hold", 2, 3], ["hold", 1, 2]]);
  });

  it("the routes later items build answer not_found on both, for now", async () => {
    const client = world.client();
    const settings = scenario();
    for (const call of [
      client.saveResults([]), client.readResults("x"), client.deleteResults("x", "y"), client.saveScenario("x", settings, true), client.deleteScenario("x", "y"),
    ]) {
      expect(await call).toEqual(refused("not_found"));
    }
  });

  it("after leaving, the class code starts a new group, even once the seat was reloaded by its group code", async () => {
    const { session, ada, adaJoined } = await start();
    expect(value(await ada.join(adaJoined.groupCode, "Ada")).seat).toBe(1);
    value(await ada.leave());
    const again = value(await ada.join(session.classCode, "Ada"));
    expect(again.groupId).not.toBe(adaJoined.groupId);
  });

  it("status, chat and commit answer the same on both", async () => {
    const { session, ada, adaJoined } = await start();
    expect(value(await world.client().status())).toEqual({ roomsOn: true });

    expect(value(await ada.sendChat("hello")).messageId).toBeGreaterThan(0);
    expect(await ada.sendChat("again")).toEqual({ ok: false, code: "rate_limited", retryAfterMs: 1_000 });
    world.advance(1_000);
    expect(await ada.sendChat("   ")).toEqual(refused("invalid_request"));
    expect(await ada.sendChat("x".repeat(501))).toEqual(refused("invalid_request"));
    expect(value(await ada.sendChat("x".repeat(500))).messageId).toBeGreaterThan(0);
    const chat = value(await ada.poll(sinceStart(adaJoined)));
    expect(chat.changed && chat.chat.map((m) => [m.seat, m.nickname, m.text.length])).toEqual([[1, "Ada", 5], [1, "Ada", 500]]);

    const prediction = [95, 1, 10];
    const commit = { proposalSeq: 1, method: "conwip", value: 10, prediction };
    expect(await ada.commit(commit)).toEqual(refused("not_in_this_phase"));
    await world.setPhase(session.sessionId, "decision");
    expect(await ada.commit(commit)).toEqual(refused("invalid_request"));
    expect((await ada.sendAction(action(1, { kind: "propose", method: "conwip", value: 10, prediction }))).ok).toBe(true);
    expect(await ada.commit({ ...commit, value: 11 })).toEqual(refused("invalid_request"));
    expect(value(await ada.commit(commit))).toBeUndefined();
    expect(await ada.commit(commit)).toEqual(refused("already_committed"));
    const after = value(await ada.poll(sinceStart(adaJoined)));
    expect(after.changed && after.actions.map((a) => [a.seq, a.kind, a.seat])).toEqual([[1, "propose", 1], [2, "committed", 1]]);
  });
});

describe("polling.ts, what only it can do", () => {
  it("anything but a clean reply from the server is server_unreachable", async () => {
    const through = (fetchFn: typeof fetch) => new PollingTransport({ versions: VERSIONS, fetchFn, tokens: memoryTokenStore() });
    const down = through(async () => { throw new Error("no network"); });
    expect(await down.lookup("ABCDE2")).toEqual(refused("server_unreachable"));
    const html = through(async () => new Response("<html>", { status: 200 }));
    expect(await html.lookup("ABCDE2")).toEqual(refused("server_unreachable"));
    const failed = through(async () => Response.json({ code: "server_failure" }, { status: 500 }));
    expect(await failed.lookup("ABCDE2")).toEqual(refused("server_unreachable"));
  });

  it("passes on a rate limit's wait", async () => {
    const limited = new PollingTransport({
      versions: VERSIONS,
      tokens: memoryTokenStore(),
      fetchFn: async () => Response.json({ code: "rate_limited" }, { status: 429, headers: { "retry-after": "20" } }),
    });
    expect(await limited.lookup("ABCDE2")).toEqual({ ok: false, code: "rate_limited", retryAfterMs: 20_000 });
  });

  it("the token goes in the Authorization header and stays out of the URL", async () => {
    const seen: { url: string; auth: string | null }[] = [];
    const store = memoryTokenStore();
    store.set({ seat: { token: "secret_token", code: "ABCDE2" }, byCode: {} });
    const t = new PollingTransport({
      versions: VERSIONS,
      tokens: store,
      fetchFn: async (url, init) => {
        seen.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
        return Response.json({ changed: false });
      },
    });
    await t.poll({ groupId: "g", version: 1, seq: 2, chatId: 3 });
    // The admin's own poll leaves the seat's token behind, so the cookie speaks for it.
    await t.poll({ groupId: "g", version: 1, seq: 2, chatId: 3 }, true);
    expect(seen).toEqual([
      { url: "/api/poll?groupId=g&version=1&seq=2&chatId=3", auth: "Bearer secret_token" },
      { url: "/api/poll?groupId=g&version=1&seq=2&chatId=3", auth: null },
    ]);
  });
});

describe("localFake.ts faults for tests", () => {
  it("can fail the next calls with a server failure or a rate limit, doing no work", async () => {
    const world = new LocalFakeWorld({ instructorCode: INSTRUCTOR_CODE, now: () => START_TIME });
    const client = world.client({ versions: VERSIONS });
    world.injectFault("server_failure", "rate_limited");
    expect(await client.createSession(INSTRUCTOR_CODE, { settings: scenario() })).toEqual(refused("server_unreachable"));
    expect(await client.createSession(INSTRUCTOR_CODE, { settings: scenario() })).toEqual({ ok: false, code: "rate_limited", retryAfterMs: 1_000 });
    expect(world.sessions.size).toBe(0);
    expect((await client.createSession(INSTRUCTOR_CODE, { settings: scenario() })).ok).toBe(true);
  });
});

describe("polling.ts keeps a token per code", () => {
  it("replaces the seat in use only after a join succeeds, and a leave forgets that code's token", async () => {
    const store = memoryTokenStore();
    let answer: Response = Response.json({ code: "group_full" }, { status: 409 });
    const t = new PollingTransport({ versions: VERSIONS, tokens: store, fetchFn: async () => answer });
    await t.join("ABCDE2", "Ada");
    expect(store.get().seat).toBeNull();
    const token = store.get().byCode["ABCDE2"];
    answer = Response.json({ playerToken: token, groupId: "g" });
    await t.join("ABCDE2", "Ada");
    expect(store.get().seat).toEqual({ token, code: "ABCDE2" });
    answer = Response.json({ code: "code_not_active" }, { status: 404 });
    await t.join("FGHJK2", "Ada");
    expect(store.get().seat).toEqual({ token, code: "ABCDE2" });
    answer = Response.json({});
    await t.leave();
    expect(store.get().seat).toBeNull();
    expect(store.get().byCode["ABCDE2"]).toBeUndefined();
  });
});

describe("polling.ts sends what the server pins", () => {
  it("sends its versions and its own player token with a join", async () => {
    const bodies: Record<string, unknown>[] = [];
    const t = new PollingTransport({
      versions: VERSIONS,
      tokens: memoryTokenStore(),
      fetchFn: async (_url, init) => {
        bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
        return Response.json({ code: "group_full" }, { status: 409 });
      },
    });
    await t.join("abcde2", "Ada");
    await t.join("ABCDE2", "Ada");
    expect(bodies[0]).toMatchObject({ code: "ABCDE2", versions: VERSIONS });
    expect(String(bodies[0]?.["playerToken"])).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(bodies[1]?.["playerToken"]).toBe(bodies[0]?.["playerToken"]);
    await t.join("FGHJK2", "Ada");
    expect(bodies[2]?.["playerToken"]).not.toBe(bodies[0]?.["playerToken"]);
  });
});

describe("every code has one message", () => {
  it("covers the server's codes and the client's", () => {
    for (const code of Object.keys(ERROR_STATUS) as ServerErrorCode[]) expect(ERROR_MESSAGES[code]).toBeTruthy();
    for (const code of ["server_unreachable", "wrong_format", "seed_out_of_range"] as const) expect(ERROR_MESSAGES[code]).toBeTruthy();
    expect(new Set(Object.values(ERROR_MESSAGES)).size).toBe(Object.keys(ERROR_MESSAGES).length);
  });
});

/** A clock and timers that only move when told. */
function fakeEnvironment() {
  let now = 0;
  let hidden = false;
  let nextId = 0;
  const timers = new Map<number, { at: number; run: () => void }>();
  let listener: (() => void) | null = null;
  const environment: PollEnvironment = {
    now: () => now,
    setTimer(run, ms) {
      const id = nextId++;
      timers.set(id, { at: now + ms, run });
      return id;
    },
    clearTimer: (handle) => void timers.delete(handle as number),
    isHidden: () => hidden,
    onVisibilityChange(run) {
      listener = run;
      return () => { listener = null; };
    },
  };
  return {
    environment,
    pending: () => [...timers.values()].map((t) => t.at - now),
    /** Moves to the next timer and runs it, letting its poll finish. */
    async fire(): Promise<number> {
      const next = [...timers.entries()].sort((a, b) => a[1].at - b[1].at)[0];
      if (!next) throw new Error("No timer is waiting");
      const waited = next[1].at - now; // Negative only if a test moved the clock past this timer.
      now = Math.max(now, next[1].at);
      timers.delete(next[0]);
      next[1].run();
      await flush();
      return waited;
    },
    moveClock: (ms: number) => void (now += ms),
    setHidden: (value: boolean) => {
      hidden = value;
      listener?.();
    },
  };
}
const flush = async () => {
  for (let i = 0; i < 5; i++) await Promise.resolve();
};

describe("the poll loop", () => {
  const since: Since = { groupId: "g", version: 1, seq: 0, chatId: 0 };
  const unchanged: Result<PollUpdate> = { ok: true, value: { changed: false } };

  function loopWith(answers: () => Result<PollUpdate>, active = { value: false }, hand = { value: false }) {
    const env = fakeEnvironment();
    const seen = { polls: [] as Since[], stopped: [] as string[], updates: 0, unavailable: 0, recovered: 0 };
    const loop = createPollLoop({
      transport: { poll: async (s) => { seen.polls.push(s); return answers(); } },
      since,
      isActiveTurn: () => active.value,
      isHandPlay: () => hand.value,
      onUpdate: () => void seen.updates++,
      onStopped: (reason) => void seen.stopped.push(reason),
      onUnavailable: () => void seen.unavailable++,
      onRecovered: () => void seen.recovered++,
      environment: env.environment,
    });
    return { env, seen, loop };
  }

  it("polls every 2 seconds on the active turn and every 5 otherwise", async () => {
    const active = { value: true };
    const { env, loop, seen } = loopWith(() => unchanged, active);
    loop.start();
    await flush();
    expect(seen.polls).toHaveLength(1);
    expect(await env.fire()).toBe(POLL_ACTIVE_MS);
    active.value = false;
    expect(await env.fire()).toBe(POLL_ACTIVE_MS); // That timer was set while still active.
    expect(await env.fire()).toBe(POLL_WAITING_MS);
    expect(POLL_ACTIVE_MS).toBe(2_000);
    expect(POLL_WAITING_MS).toBe(5_000);
    loop.stop();
  });

  it("polls every second during hand play", async () => {
    const hand = { value: true };
    const { env, loop } = loopWith(() => unchanged, { value: false }, hand);
    loop.start();
    await flush();
    expect(await env.fire()).toBe(POLL_HAND_MS);
    hand.value = false;
    expect(await env.fire()).toBe(POLL_HAND_MS);
    expect(await env.fire()).toBe(POLL_WAITING_MS);
    expect(POLL_HAND_MS).toBe(1_000);
    loop.stop();
  });

  it("asks only for what is new", async () => {
    const action1 = { seq: 4 } as Action;
    const chat1 = { id: 8, seat: 1, nickname: "A", text: "x", createdAt: 0, mine: false };
    const answers: Result<PollUpdate>[] = [
      { ok: true, value: { changed: true, version: 6, more: false, actions: [action1], chat: [chat1], phase: "guided", attempt: 1, members: [], revealed: null } },
      unchanged,
    ];
    const { env, loop, seen } = loopWith(() => answers.shift() ?? unchanged);
    loop.start();
    await flush();
    await env.fire();
    expect(seen.updates).toBe(1);
    expect(seen.polls[1]).toEqual({ groupId: "g", version: 6, seq: 4, chatId: 8 });
    loop.stop();
  });

  it("backs off after errors, up to 30 seconds, and says rooms are unavailable after 3 failures", async () => {
    let answer: Result<PollUpdate> = { ok: false, code: "server_unreachable" };
    const { env, loop, seen } = loopWith(() => answer);
    loop.start();
    await flush();
    expect(seen.unavailable).toBe(0);
    expect(await env.fire()).toBe(10_000);
    expect(seen.unavailable).toBe(0);
    expect(await env.fire()).toBe(20_000);
    expect(seen.unavailable).toBe(1);
    expect(await env.fire()).toBe(POLL_MAX_BACKOFF_MS);
    expect(await env.fire()).toBe(POLL_MAX_BACKOFF_MS);
    expect(seen.unavailable).toBe(1);

    answer = unchanged;
    expect(await env.fire()).toBe(POLL_MAX_BACKOFF_MS);
    expect(seen.recovered).toBe(1);
    expect(await env.fire()).toBe(POLL_WAITING_MS);
    loop.stop();
  });

  it("waits at least as long as a rate limit asks", async () => {
    const { env, loop } = loopWith(() => ({ ok: false, code: "rate_limited", retryAfterMs: 25_000 }));
    loop.start();
    await flush();
    expect(await env.fire()).toBe(25_000);
    loop.stop();
  });

  it("stops while the tab is hidden and picks up when shown", async () => {
    const { env, loop, seen } = loopWith(() => unchanged);
    loop.start();
    await flush();
    env.setHidden(true);
    await env.fire();
    expect(seen.polls).toHaveLength(1);
    expect(env.pending()).toEqual([]);
    env.setHidden(false);
    await flush();
    expect(seen.polls).toHaveLength(2);
    loop.stop();
  });

  it("stops after 10 minutes with no input, and any input restarts it", async () => {
    const { env, loop, seen } = loopWith(() => unchanged);
    loop.start();
    await flush();
    env.moveClock(POLL_IDLE_LIMIT_MS);
    await env.fire();
    expect(seen.polls).toHaveLength(1);
    expect(env.pending()).toEqual([]);
    loop.noteInput();
    await flush();
    expect(seen.polls).toHaveLength(2);
    loop.stop();
  });

  it("stops for good when the session ends", async () => {
    const { env, loop, seen } = loopWith(() => ({
      ok: true,
      value: { changed: true, version: 2, more: false, actions: [], chat: [], phase: "ended", attempt: 1, members: [], revealed: null },
    }));
    loop.start();
    await flush();
    expect(seen.stopped).toEqual(["ended"]);
    expect(seen.updates).toBe(1);
    expect(env.pending()).toEqual([]);
    loop.noteInput();
    await flush();
    expect(seen.polls).toHaveLength(1);
  });

  it("does not stop for good on session_ended, since a poll answers until expiry", async () => {
    const { env, loop, seen } = loopWith(() => ({ ok: false, code: "session_ended" }));
    loop.start();
    await flush();
    expect(seen.stopped).toEqual([]);
    expect(env.pending()).toHaveLength(1);
    loop.stop();
  });

  it("keeps polling when a screen's update handler throws", async () => {
    const env = fakeEnvironment();
    let polls = 0;
    const errors: unknown[] = [];
    const loop = createPollLoop({
      transport: { poll: async () => { polls++; return { ok: true, value: { changed: true, version: polls + 1, more: false, actions: [], chat: [], phase: "guided", attempt: 1, members: [], revealed: null } }; } },
      since,
      isActiveTurn: () => false,
      onUpdate: () => { throw new Error("screen bug"); },
      onStopped: () => {},
      onUpdateError: (e) => void errors.push(e),
      environment: env.environment,
    });
    loop.start();
    await flush();
    await env.fire();
    expect(polls).toBe(2);
    expect(errors).toHaveLength(2);
    loop.stop();
  });

  it("asks again at once when more wait", async () => {
    const answers: Result<PollUpdate>[] = [
      { ok: true, value: { changed: true, version: 1, more: true, actions: [{ seq: 500 } as Action], chat: [], phase: "guided", attempt: 1, members: [], revealed: null } },
    ];
    const { env, loop, seen } = loopWith(() => answers.shift() ?? unchanged);
    loop.start();
    await flush();
    expect(await env.fire()).toBe(0);
    expect(seen.polls[1]).toMatchObject({ seq: 500, version: 1 });
    loop.stop();
  });

  it.each(["token_expired", "invalid_token", "removed_from_group", "wrong_group"] as const)("stops for good on %s", async (code) => {
    const { env, loop, seen } = loopWith(() => ({ ok: false, code }));
    loop.start();
    await flush();
    expect(seen.stopped).toEqual([code]);
    expect(env.pending()).toEqual([]);
  });
});
