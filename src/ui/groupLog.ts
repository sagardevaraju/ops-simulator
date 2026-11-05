/**
 * Item 47. A group's shared hand play log on one player's screen, with no page in it, so the sync
 * can be tested on the local fake (tests/ui/groupLog.test.ts). src/ui/groupPlay.ts draws what it
 * decides.
 *
 * The log the server holds is the board. Every move this player makes is played on their own board
 * at once and queued, and the queue is sent one move at a time at the next place in the log. A
 * teammate's move that arrives while this player's own moves still wait means those will be
 * refused, so they are dropped and the board is played again from the log. A move whose reply was
 * lost is sent again under the same id, so it lands once.
 *
 * A press that changes nothing, such as a second Finish, records nothing, so it never reaches a
 * teammate. It only moves the pressing player's own coach, which reads the next step from it, and a
 * rebuild forgets it. Check round never reads it.
 */
import { HandSession } from "../board/session";
import { summarize } from "../core/engine";
import { applyAction, hashState, type HandGame } from "../core/replay";
import type { Action, ActionBody, RunSettings } from "../core/types";
import type { ModeId } from "../board/session";
import type { ErrorCode, Transport } from "../transport/transport";

type Pending = { body: ActionBody; actionId: string; hash: number; summary: Action["summary"]; round: number };

export type SharedLogOptions = {
  transport: Pick<Transport, "sendAction">;
  mode: ModeId;
  settings: RunSettings;
  seat: number;
  /** The board's session now. */
  session(): HandSession;
  /** Shows a session that moved on, or was rebuilt. live is false while the log so far loads. */
  show(session: HandSession, live: boolean): void;
  /** A line said on the board. */
  notify(text: string): void;
  /** A line for the panel's news. */
  news(text: string): void;
  /** This board no longer matches the log. */
  outOfStep(): void;
  /** A teammate's name by seat. */
  nameOf(seat: number): string;
  /** Words for a refusal. */
  refusal(code: ErrorCode): string;
  pollNow(): void;
  /** The first wait before resending to an unreachable server, doubling up to 30 seconds. 1 second unless a test says. */
  retryMs?: number;
};

export type SharedLog = {
  /** The engine's actions one move recorded, and the game it started from. */
  sent(actions: ActionBody[], from: HandGame): void;
  /** Plays the log's new entries, and says whether it drew. */
  take(actions: readonly Action[], live: boolean): boolean;
  /** Stops any wait before resending, as when the server answers again. */
  wake(): void;
  /** Resolves once nothing is being sent. */
  idle(): Promise<void>;
  readonly log: readonly Action[];
  readonly pending: number;
  readonly flagged: boolean;
  dispose(): void;
};

const MAX_RETRY_MS = 30_000;

export function createSharedLog(options: SharedLogOptions): SharedLog {
  const { transport, seat, settings } = options;
  const retryMs = options.retryMs ?? 1_000;
  const log: Action[] = [];
  let pending: Pending[] = [];
  let sending: Promise<void> | null = null;
  let flagged = false;
  let alive = true;
  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  let wakeUp: (() => void) | null = null;
  const lastSeq = () => log[log.length - 1]?.seq ?? 0;
  const who = (s: number) => (s === seat ? "You" : options.nameOf(s));

  function outOfStep(): void {
    flagged = true;
    options.outOfStep();
  }

  function fresh(): HandSession {
    return new HandSession(options.mode, settings);
  }

  /** Plays the whole log again on a new board, checking each entry's hash as it goes. */
  function rebuild(live: boolean): void {
    const session = fresh();
    try {
      for (const action of log) {
        session.applyLogged(action);
        if (action.hash !== null && hashState(session.state) !== action.hash) outOfStep();
      }
    } catch (error) {
      console.warn("The group's log did not play back", error);
      outOfStep();
    }
    options.show(session, live);
  }

  /** Drops this player's unsent moves and any wait before resending them. */
  function dropPending(): void {
    pending = [];
    wake();
  }

  function wake(): void {
    clearTimeout(retryTimer);
    wakeUp?.();
    wakeUp = null;
  }

  const sleep = (ms: number) =>
    new Promise<void>((resolve) => {
      wakeUp = resolve;
      retryTimer = setTimeout(resolve, ms);
    });

  /** Sends this player's moves one at a time, each at the next place in the log. */
  async function pump(): Promise<void> {
    let failures = 0;
    while (alive && pending.length > 0) {
      const move = pending[0]!;
      const action = { ...move.body, seq: lastSeq() + 1, actionId: move.actionId, seat, round: move.round, hash: move.hash, summary: move.summary, flagged } as Action;
      const result = await transport.sendAction(action);
      if (!alive) return;
      // The poll may have brought this move back first, or a rebuild may have dropped it.
      if (pending[0] !== move) continue;
      if (result.ok) {
        failures = 0;
        pending.shift();
        if (result.value.seq > lastSeq()) confirmed({ ...action, seq: result.value.seq });
        if (action.flagged) flagged = false;
        continue;
      }
      if (result.code === "server_unreachable" || result.code === "rate_limited") {
        // The same id again, so a move whose reply was lost lands once.
        failures++;
        await sleep(Math.max(result.retryAfterMs ?? 0, Math.min(MAX_RETRY_MS, retryMs * 2 ** failures)));
        continue;
      }
      dropPending();
      rebuild(true);
      options.notify(result.code === "sequence_conflict" ? "A teammate moved first, so your board caught up with theirs." : options.refusal(result.code));
      options.pollNow();
    }
  }

  /** One of this player's own moves is in the log. A rewind is news only once it has landed. */
  function confirmed(action: Action): void {
    log.push(action);
    if (action.kind === "rewind") options.news(`You rewound to the start of round ${action.toRound}.`);
  }

  function start(): void {
    if (sending) return;
    sending = pump().finally(() => {
      sending = null;
    });
  }

  /** A move from the log, said in the news, and for a rewind on the board too. Returns the words said on the board. */
  function tell(action: Action): string | null {
    const name = who(action.seat);
    if (action.kind === "rewind") {
      const words = `${name} rewound to the start of round ${action.toRound}.`;
      options.news(words);
      return words;
    }
    if (action.kind === "endTurn") options.news(action.station > 1 ? `${name} ended Station ${action.station}'s turn.` : `${name} ended round ${action.round - 1}.`);
    else if (action.kind === "hold") options.news(action.down ? `${name} took Station ${action.station}'s machine down.` : `${name} is bringing Station ${action.station}'s machine back up.`);
    return null;
  }

  return {
    sent(actions, from) {
      let game = from;
      for (const body of actions) {
        game = applyAction(game, body, options.session().module, settings);
        pending.push({ body, actionId: crypto.randomUUID(), hash: hashState(game.state), summary: summarize(game.state), round: game.state.round });
      }
      start();
    },
    take(actions, live) {
      let moved = false;
      let rebuildNeeded = false;
      let said: string | null = null;
      const session = options.session();
      for (const action of actions) {
        if (action.seq <= lastSeq()) continue;
        if (pending[0]?.actionId === action.actionId) {
          pending.shift();
          confirmed(action);
          continue;
        }
        log.push(action);
        if (live) said = tell(action) ?? said;
        if (pending.length > 0 || rebuildNeeded) {
          rebuildNeeded = true;
          continue;
        }
        try {
          session.applyLogged(action);
        } catch (error) {
          console.warn("A move from the log did not play", error);
          rebuildNeeded = true;
          continue;
        }
        moved = true;
        if (action.hash !== null && hashState(session.state) !== action.hash) outOfStep();
      }
      if (rebuildNeeded) {
        const own = pending.length > 0;
        dropPending();
        rebuild(live);
        // A rewind that forced it is the news to keep, with who did it.
        if (live && said) options.notify(own ? `${said.slice(0, -1)}, so your board caught up.` : said);
        else if (live && own) options.notify("A teammate moved first, so your board caught up with theirs.");
        return true;
      }
      if (moved) {
        options.show(session, live);
        if (live && said) options.notify(said);
      }
      return moved;
    },
    wake,
    idle: () => sending ?? Promise.resolve(),
    get log() {
      return log;
    },
    get pending() {
      return pending.length;
    },
    get flagged() {
      return flagged;
    },
    dispose() {
      alive = false;
      wake();
    },
  };
}
