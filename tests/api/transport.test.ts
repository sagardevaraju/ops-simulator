/**
 * Item 21. One suite on both transports: polling.ts talking to the real dispatcher, and the
 * in memory localFake.ts. Each case runs the same steps and expects the same answers, so a screen
 * cannot tell which it holds. The poll loop's timing is tested below on a fake clock.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { endSession } from "../../src/server/routes/session";
import type { Action, Scenario } from "../../src/core/types";
import { LocalFakeWorld } from "../../src/transport/localFake";
import {
  createPollLoop, memoryTokenStore, PollingTransport, POLL_ACTIVE_MS, POLL_IDLE_LIMIT_MS, POLL_MAX_BACKOFF_MS, POLL_WAITING_MS,
  type PollEnvironment,
} from "../../src/transport/polling";
import { ERROR_MESSAGES, type ErrorCode, type Joined, type PollUpdate, type Result, type ServerErrorCode, type Since, type Transport } from "../../src/transport/transport";
import { ERROR_STATUS } from "../../src/server/http";
import { INSTRUCTOR_CODE, makeHarness, MINUTE, scenario, START_TIME, VERSIONS, type Harness } from "../helpers/api_harness";

/** What the suite needs from a world, beyond what a Transport can do by itself. */
type World = {
  client(): Transport;
  lockGroup(groupId: string): Promise<void>;
  endSession(sessionId: string): Promise<void>;
  expireSession(sessionId: string): Promise<void>;
  setPhase(sessionId: string, phase: string): Promise<void>;
  roomsOff(): Promise<void>;
  addScenario(code: string, settings: Scenario): Promise<void>;
  commit(groupId: string, sessionId: string): Promise<void>;
  /** Starts attempt 2 and reveals attempt 1. Returns the seed for each. */
  revealFirstAttempt(sessionId: string): Promise<{ first: number; second: number }>;
  advance(ms: number): void;
  close(): void;
};

async function polling(): Promise<World> {
  const h: Harness = await makeHarness();
  const fields = async (sessionId: string) =>
    JSON.parse(String((await h.db.read("SELECT attempt_seeds FROM sessions WHERE id = ?", [sessionId]))[0]?.["attempt_seeds"])) as Record<string, number>;
  return {
    client: () => new PollingTransport({ versions: VERSIONS, fetchFn: h.fetch, tokens: memoryTokenStore() }),
    lockGroup: async (id) => void (await h.db.write("UPDATE groups SET locked = 1 WHERE id = ?", [id])),
    endSession: (id) => endSession(h.db, id),
    expireSession: async (id) => void (await h.db.write("UPDATE sessions SET expires_at = ?, last_activity_at = 0 WHERE id = ?", [h.time.now, id])),
    setPhase: async (id, phase) =>
      void (await h.db.writeAll([
        { sql: "UPDATE sessions SET phase = ? WHERE id = ?", args: [phase, id] },
        { sql: "UPDATE groups SET version = version + 1 WHERE session_id = ?", args: [id] },
      ])),
    roomsOff: async () => void (await h.db.write("UPDATE settings SET rooms_on = 0")),
    addScenario: async (code, settings) =>
      void (await h.db.writeAll([
        { sql: "INSERT INTO scenarios (code, settings, versions, keep, created_at) VALUES (?, ?, '{}', 1, 0)", args: [code, JSON.stringify(settings)] },
        { sql: "INSERT INTO codes (code, kind, target_id) VALUES (?, 'scenario', ?)", args: [code, code] },
      ])),
    commit: async (groupId, sessionId) =>
      void (await h.db.write("INSERT INTO decisions (group_id, attempt, session_id, method, value, prediction, created_at) VALUES (?, 1, ?, 'conwip', 5, '[1]', 0)", [groupId, sessionId])),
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
  const world = new LocalFakeWorld({ instructorCode: INSTRUCTOR_CODE, versions: VERSIONS, now: () => time.now });
  return {
    client: () => world.client(),
    lockGroup: async (id) => world.lockGroup(id),
    endSession: async (id) => world.endSession(id),
    expireSession: async (id) => world.expireSession(id),
    setPhase: async (id, phase) => world.setPhase(id, phase as "decision"),
    roomsOff: async () => void (world.roomsOn = false),
    addScenario: async (code, settings) => void world.scenarios.set(code, settings),
    commit: async (groupId) => world.recordCommit(groupId, 1, { method: "conwip", value: 5, prediction: [1] }),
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

  it("refuses bad settings, rooms off and a third session", async () => {
    expect(await teacher.createSession(INSTRUCTOR_CODE, { settings: 7 as unknown as Scenario })).toEqual(refused("invalid_settings"));
    await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario() });
    await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario() });
    expect(await teacher.createSession(INSTRUCTOR_CODE, { settings: scenario() })).toEqual(refused("session_limit_reached"));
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
    const propose = { kind: "propose", method: "conwip", value: 4, prediction: [1] };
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

    expect(value(await ada.poll({ ...sinceStart(adaJoined), version }))).toEqual({ changed: false });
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

  it("stops polling at 90 minutes", async () => {
    const { ada, adaJoined } = await start();
    world.advance(90 * MINUTE);
    expect(await ada.poll(sinceStart(adaJoined))).toEqual(refused("session_ended"));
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

  it("the routes later items build answer not_found on both, for now", async () => {
    const client = world.client();
    const settings = scenario();
    for (const call of [
      client.status(), client.sendChat("hi"), client.commit({ method: "conwip", value: 1, prediction: [] }), client.reveal(),
      client.adminLogin("x"), client.adminSummary(0), client.adminManage({ kind: "endSession" }), client.saveResults([]),
      client.readResults("x"), client.deleteResults("x", "y"), client.saveScenario("x", settings, true), client.deleteScenario("x", "y"),
      client.setRooms("x", true),
    ]) {
      expect(await call).toEqual(refused("not_found"));
    }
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
    store.set("secret_token");
    const t = new PollingTransport({
      versions: VERSIONS,
      tokens: store,
      fetchFn: async (url, init) => {
        seen.push({ url: String(url), auth: new Headers(init?.headers).get("authorization") });
        return Response.json({ changed: false });
      },
    });
    await t.poll({ groupId: "g", version: 1, seq: 2, chatId: 3 });
    expect(seen).toEqual([{ url: "/api/poll?groupId=g&version=1&seq=2&chatId=3", auth: "Bearer secret_token" }]);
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

  function loopWith(answers: () => Result<PollUpdate>, active = { value: false }) {
    const env = fakeEnvironment();
    const seen = { polls: [] as Since[], stopped: [] as string[], updates: 0, unavailable: 0, recovered: 0 };
    const loop = createPollLoop({
      transport: { poll: async (s) => { seen.polls.push(s); return answers(); } },
      since,
      isActiveTurn: () => active.value,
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

  it("asks only for what is new", async () => {
    const action1 = { seq: 4 } as Action;
    const chat1 = { id: 8, seat: 1, nickname: "A", text: "x", createdAt: 0 };
    const answers: Result<PollUpdate>[] = [
      { ok: true, value: { changed: true, version: 6, actions: [action1], chat: [chat1], phase: "guided", attempt: 1, members: [], revealed: null } },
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
      value: { changed: true, version: 2, actions: [], chat: [], phase: "ended", attempt: 1, members: [], revealed: null },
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

  it.each(["session_ended", "token_expired", "invalid_token", "removed_from_group", "wrong_group"] as const)("stops for good on %s", async (code) => {
    const { env, loop, seen } = loopWith(() => ({ ok: false, code }));
    loop.start();
    await flush();
    expect(seen.stopped).toEqual([code]);
    expect(env.pending()).toEqual([]);
  });
});
