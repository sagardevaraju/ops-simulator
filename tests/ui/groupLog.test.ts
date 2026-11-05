/**
 * Item 47. The group's shared hand play log, played on two teammates' screens through the local
 * fake transport, the stand in tests/api/transport.test.ts holds to the server's answers. The
 * independent check is that both boards reach the same state hash as the server's ordered log,
 * whatever order the moves, replies and polls arrive in, and that no move lands twice or is lost
 * without a rebuild.
 */
import { describe, expect, it } from "vitest";
import { HandSession, handSettings } from "../../src/board/session";
import { hashState } from "../../src/core/replay";
import { baseScenario, CURRENT_VERSIONS } from "../../src/core/scenario";
import type { Action } from "../../src/core/types";
import { LocalFakeWorld } from "../../src/transport/localFake";
import type { Joined, Transport } from "../../src/transport/transport";
import { createSharedLog, type SharedLog } from "../../src/ui/groupLog";

const CODE = "group-log-test-code";
const settings = handSettings(0, "conwip");

type Player = { name: string; client: Transport; joined: Joined; session: HandSession; log: SharedLog; notes: string[]; news: string[]; outOfStep: number; seen: number };

/** Ada and Bo in one group. Bo's sends may go through a wrapper that holds them or their replies. */
async function room(boTransport?: (t: Transport) => Pick<Transport, "sendAction">): Promise<{ world: LocalFakeWorld; ada: Player; bo: Player }> {
  const world = new LocalFakeWorld({ instructorCode: CODE });
  const teacher = world.client({ versions: CURRENT_VERSIONS });
  const scenario = baseScenario({ method: "conwip", params: settings.params, mode: "slide", guidedRounds: 2 });
  const made = await teacher.createSession(CODE, { settings: scenario });
  if (!made.ok) throw new Error(made.code);
  const ada = await player(world, made.value.classCode, "Ada");
  const bo = await player(world, ada.joined.groupCode, "Bo", boTransport);
  return { world, ada, bo };
}

async function player(world: LocalFakeWorld, code: string, name: string, transport?: (t: Transport) => Pick<Transport, "sendAction">): Promise<Player> {
  const client = world.client({ versions: CURRENT_VERSIONS });
  const joined = await client.join(code, name);
  if (!joined.ok) throw new Error(joined.code);
  const p = { name, client, joined: joined.value, session: new HandSession("conwip", settings), notes: [], news: [], outOfStep: 0, seen: 0 } as unknown as Player;
  p.log = shared(p, transport ? transport(client) : client);
  return p;
}

function shared(p: Player, transport: Pick<Transport, "sendAction">): SharedLog {
  return createSharedLog({
    transport,
    mode: "conwip",
    settings,
    seat: p.joined.seat,
    session: () => p.session,
    show: (session) => (p.session = session),
    notify: (text) => p.notes.push(text),
    news: (text) => p.news.push(text),
    outOfStep: () => p.outOfStep++,
    nameOf: (seat) => (seat === 1 ? "Ada" : "Bo"),
    refusal: (code) => code,
    pollNow: () => {},
    retryMs: 0,
  });
}

/** One move on the player's own board, sent to the log as the screen sends it. */
function move(p: Player, run: (s: HandSession) => unknown): void {
  const from = p.session.game;
  p.session.recorder = [];
  run(p.session);
  const sent = p.session.recorder;
  p.session.recorder = null;
  if (sent.length > 0) p.log.sent(sent, from);
}

/** The active station's whole turn, by the rules. */
function playTurn(p: Player): void {
  const { active, round } = p.session;
  while (p.session.active === active && p.session.round === round) move(p, (s) => s.autoStep());
}

async function poll(p: Player): Promise<Action[]> {
  const u = await p.client.poll({ groupId: p.joined.groupId, version: 0, seq: p.seen, chatId: 0 });
  if (!u.ok || !u.value.changed) return [];
  p.seen = u.value.actions.at(-1)?.seq ?? p.seen;
  p.log.take(u.value.actions, true);
  return u.value.actions;
}

/** The server's log, and the board it plays to. */
async function serverLog(p: Player): Promise<Action[]> {
  const u = await p.client.poll({ groupId: p.joined.groupId, version: 0, seq: 0, chatId: 0 });
  return u.ok && u.value.changed ? u.value.actions : [];
}

async function serverHash(p: Player): Promise<number> {
  const s = new HandSession("conwip", settings);
  for (const a of await serverLog(p)) s.applyLogged(a);
  return hashState(s.state);
}

/** Ada runs Stations 1 and 2, Bo runs Station 3, and both boards catch up after each turn. */
async function playRound(ada: Player, bo: Player): Promise<void> {
  playTurn(bo);
  await bo.log.idle();
  await poll(ada);
  playTurn(ada);
  playTurn(ada);
  await ada.log.idle();
  await poll(bo);
}

describe("a group's shared hand play log", () => {
  it("deals the stations by player count, and each teammate's turn lands on the other's board, hash for hash", async () => {
    const { ada, bo } = await room();
    expect([ada.joined.stations, bo.joined.stations]).toEqual([[1, 2, 3], [3]]);
    await playRound(ada, bo);
    await playRound(ada, bo);
    expect(hashState(ada.session.state)).toBe(hashState(bo.session.state));
    expect(hashState(bo.session.state)).toBe(await serverHash(bo));
    // The course table's first numbers, on the teammate's copy.
    expect(bo.session.rounds.map((r) => r.shipped)).toEqual([1, 2]);
    expect(ada.news).toContain("Bo ended Station 3's turn.");
    expect(bo.news).toContain("Ada ended round 2.");
  });

  it("a teammate who moved first wins: the late move is refused, dropped, and the board plays the log again", async () => {
    const { ada, bo } = await room();
    playTurn(bo);
    await bo.log.idle();
    // Ada has not heard of Bo's turn, and takes her own machine down on her old board.
    move(ada, (s) => {
      s.holder = 1;
      s.hold(1);
    });
    await ada.log.idle();
    expect(ada.notes).toContain("A teammate moved first, so your board caught up with theirs.");
    expect(ada.log.pending).toBe(0);
    await poll(ada);
    expect(hashState(ada.session.state)).toBe(await serverHash(ada));
    expect(ada.session.holdStatus(1)).toBe("up");
    expect((await serverLog(ada)).every((a) => a.seat === bo.joined.seat)).toBe(true);
  });

  it("a move whose reply was lost is sent again under the same id and lands once", async () => {
    const { world, ada, bo } = await room();
    world.injectFault("lost_reply");
    playTurn(bo);
    await bo.log.idle();
    const log = await serverLog(bo);
    expect(new Set(log.map((a) => a.actionId)).size).toBe(log.length);
    expect(log.length).toBe(bo.log.log.length);
    await poll(ada);
    expect(hashState(ada.session.state)).toBe(hashState(bo.session.state));
  });

  it("the poll may bring a move back before its own reply, and it still lands once", async () => {
    let open: () => void = () => {};
    const late = (t: Transport): Pick<Transport, "sendAction"> => ({
      // The server does the work at once, and the reply waits.
      sendAction: async (a) => {
        const reply = await t.sendAction(a);
        await new Promise<void>((resolve) => (open = resolve));
        return reply;
      },
    });
    const { bo } = await room(late);
    move(bo, (s) => s.finish());
    await Promise.resolve();
    await poll(bo);
    expect(bo.log.pending).toBe(0);
    open();
    await bo.log.idle();
    expect(bo.log.log.map((a) => a.seq)).toEqual([1]);
    expect(hashState(bo.session.state)).toBe(await serverHash(bo));
  });

  it("a teammate's rewind while this player's move waits names who rewound, and both boards go back", async () => {
    let open: () => void = () => {};
    const held = (t: Transport): Pick<Transport, "sendAction"> => ({
      // Nothing reaches the server until the test lets it.
      sendAction: async (a) => {
        await new Promise<void>((resolve) => (open = resolve));
        return t.sendAction(a);
      },
    });
    const { ada, bo } = await room(held);
    const release = async () => {
      for (let i = 0; i < 40 && bo.log.pending > 0; i++) {
        open();
        await new Promise((r) => setTimeout(r, 0));
      }
      await bo.log.idle();
    };
    playTurn(bo);
    await release();
    await poll(ada);
    playTurn(ada);
    playTurn(ada);
    await ada.log.idle();
    await poll(bo);
    expect(bo.session.round).toBe(2);
    // Round 2: Bo starts his turn, but his first move has not reached the server when Ada rewinds.
    move(bo, (s) => s.finish());
    move(ada, (s) => s.rewind());
    await ada.log.idle();
    await poll(bo);
    expect(bo.notes.at(-1)).toBe("Ada rewound to the start of round 1, so your board caught up.");
    expect(bo.news).toContain("Ada rewound to the start of round 1.");
    expect(ada.news).toContain("You rewound to the start of round 1.");
    open();
    await bo.log.idle();
    expect(bo.log.pending).toBe(0);
    expect([bo.session.round, bo.session.active]).toEqual([1, 3]);
    expect(hashState(bo.session.state)).toBe(await serverHash(bo));
  });

  it("a log loaded page by page, as after a reload, plays to the same board, quietly until the last page", async () => {
    const { ada, bo } = await room();
    await playRound(ada, bo);
    await playRound(ada, bo);
    const log = await serverLog(ada);
    const again = { ...ada, session: new HandSession("conwip", settings), notes: [], news: [], outOfStep: 0 } as Player;
    again.log = shared(again, ada.client);
    again.log.take(log.slice(0, 7), false);
    again.log.take(log.slice(7, 20), false);
    again.log.take(log.slice(20), false);
    expect(again.news).toEqual([]);
    expect(hashState(again.session.state)).toBe(hashState(ada.session.state));
    expect(again.session.turnEnds.map(hashState)).toEqual(ada.session.turnEnds.map(hashState));
  });

  it("a move from the log that doesn't match this board flags it, and the next move carries the flag", async () => {
    const { ada, bo } = await room();
    playTurn(bo);
    await bo.log.idle();
    const u = await ada.client.poll({ groupId: ada.joined.groupId, version: 0, seq: 0, chatId: 0 });
    if (!u.ok || !u.value.changed) throw new Error("no log");
    const actions = u.value.actions.map((a, i) => (i === 0 ? { ...a, hash: (a.hash ?? 0) + 1 } : a));
    ada.log.take(actions, true);
    ada.seen = actions.at(-1)!.seq;
    expect([ada.outOfStep, ada.log.flagged]).toEqual([1, true]);
    move(ada, (s) => {
      s.holder = 1;
      s.hold(1);
    });
    await ada.log.idle();
    expect((await serverLog(ada)).at(-1)).toMatchObject({ kind: "hold", flagged: true });
    expect(ada.log.flagged).toBe(false);
  });
});
