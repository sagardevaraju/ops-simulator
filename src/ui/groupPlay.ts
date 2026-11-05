/**
 * Item 47, synced hand play: a group plays one line together on Play's own game screen. The
 * group's shared log, which the poll delivers, is the board. Every move a player makes is played on
 * their own screen at once and sent to the log in order, and teammates' moves are played from the
 * log as they arrive, so everyone watches the same line. Each player moves only on the stations
 * dealt to their seat by player count. Any member can rewind, and the rest see a notice naming who
 * did. Check round runs on each screen from the same log. A reload joins the same seat and plays
 * the log again from the start.
 *
 * When a teammate's move lands first, the server refuses the move sent after it, and this screen
 * drops its own unsent moves and plays the log again, so nobody's board runs ahead of the group's.
 *
 * src/ui/liveRound.ts owns the poll, the chat and leaving, and hands this screen each update while
 * the session is in guided play.
 */
import { MODE_COPY, STATION_NAMES } from "../board/copy";
import { HandSession, handSettings, MODE_IDS, type ModeId } from "../board/session";
import { summarize } from "../core/engine";
import { applyAction, hashState, type HandGame } from "../core/replay";
import type { Action, ActionBody } from "../core/types";
import type { Joined, PollMember, PollUpdate, Result, Transport } from "../transport/transport";
import { h } from "./dom";
import { groupGameBoard, type GameBoard } from "./handPlay";
import { ROOM_FOOTNOTE, roomError } from "./rooms";
import type { Screen } from "./screen";

type Pending = { body: ActionBody; actionId: string; hash: number; summary: Action["summary"]; round: number };

export type GroupPlayOptions = {
  transport: Pick<Transport, "sendAction">;
  joined: Joined;
  /** The group chat, which liveRound owns, shown beside the board. */
  chat: HTMLElement;
  /** Leaves the group. liveRound shows the join form after. */
  leave(): Promise<Result<void>>;
  /** Asks the server for news now. */
  pollNow(): void;
};

export type GroupPlay = Screen & {
  update(update: Extract<PollUpdate, { changed: true }>): void;
  /** The class server can't be reached, or answers again. */
  setOffline(offline: boolean): void;
  /** Updates have paused after 10 idle minutes, or picked up again. */
  setPaused(paused: boolean): void;
};

/** The way a room plays by hand, from the session's scenario. CONWIP when it names none of the five. */
export function roomMode(joined: Joined): ModeId {
  return MODE_IDS.find((m) => m === joined.scenario.method) ?? "conwip";
}

/** Retries after an unreachable server back off up to this long, as polling does. */
const MAX_RETRY_MS = 30_000;

export function groupPlayScreen(options: GroupPlayOptions): GroupPlay {
  const { joined, transport } = options;
  const mode = roomMode(joined);
  const settings = handSettings(joined.handPlaySeed, mode);
  const seat = joined.seat;
  let members: PollMember[] = [];
  /** The shared log as the server holds it, in order. */
  const log: Action[] = [];
  /** This player's moves already on their board and not yet in the log, oldest first. */
  let pending: Pending[] = [];
  let sending = false;
  let ready = false;
  /** Set when this board stopped matching the log, so the next move tells the admin. */
  let flagged = false;
  let alive = true;
  let retryTimer = 0;
  let board: GameBoard | null = null;

  const nameOf = (s: number) => members.find((m) => m.seat === s)?.nickname || "A teammate";
  const ownStations = () => members.find((m) => m.seat === seat)?.stations ?? joined.stations;
  const lastSeq = () => log[log.length - 1]?.seq ?? 0;

  // ---------- The panel beside the board ----------

  const membersList = h("ul", { class: "group-members", "aria-label": "Who's in your group" });
  const news = h("ol", { class: "group-news", "aria-label": "What your group did", "aria-live": "polite" });
  const status = h("p", { class: "group-status", role: "status", hidden: true });
  const syncNote = h("div", { class: "group-sync", role: "alert", hidden: true });
  let confirmLeave = false;
  const leaveBtn = h("button", { class: "game-btn group-leave", type: "button" }, "Leave this group");
  leaveBtn.addEventListener("click", () => {
    if (!confirmLeave) {
      confirmLeave = true;
      leaveBtn.textContent = "Tap again to leave";
      return;
    }
    leaveBtn.disabled = true;
    void options.leave().then((result) => {
      if (!alive) return;
      leaveBtn.disabled = false;
      if (!result.ok) say(roomError(result.code));
    });
  });
  const side = h(
    "aside",
    { class: "group-side", "aria-label": `Group ${joined.groupNumber}` },
    h(
      "section",
      { class: "group-card" },
      h("div", { class: "group-head" }, h("h2", { class: "group-name" }, `Group ${joined.groupNumber}`), leaveBtn),
      h("p", { class: "group-code-line" }, "Teammates join with group code ", h("strong", { class: "room-code" }, joined.groupCode), "."),
      membersList,
    ),
    status,
    syncNote,
    h("section", { class: "group-news-card", "aria-labelledby": "group-news-h" }, h("h2", { id: "group-news-h", class: "hud-eyebrow" }, "Latest moves"), news),
    options.chat,
    h("p", { class: "group-footnote" }, ROOM_FOOTNOTE),
  );

  function say(text: string): void {
    status.textContent = text;
    status.hidden = false;
  }

  function stationWords(stations: readonly number[]): string {
    if (stations.length === 0) return "No station";
    if (stations.length === 3) return "All three stations";
    return stations.length === 1 ? `Station ${stations[0]}` : `Stations ${stations.join(" and ")}`;
  }

  function paintMembers(): void {
    const active = board?.session.active ?? 3;
    const list = members.length > 0 ? members : [{ seat, nickname: "You", stations: joined.stations }];
    membersList.replaceChildren(
      ...list.map((m) => {
        const playing = ready && m.stations.includes(active) && (board?.session.round ?? 1) <= MODE_COPY[mode].rounds;
        return h(
          "li",
          { class: playing ? "group-member is-playing" : "group-member", "data-seat": String(m.seat) },
          h("span", { class: "group-member-name" }, m.seat === seat ? `${m.nickname} (you)` : m.nickname),
          h("span", { class: "group-member-hands" }, stationWords([...m.stations].sort((a, b) => a - b))),
          playing ? h("span", { class: "group-member-now" }, "Playing now") : null,
        );
      }),
    );
  }

  /** One line in the panel's news, newest first, and only the last few. */
  function addNews(text: string): void {
    news.prepend(h("li", {}, text));
    while (news.children.length > 6) news.lastElementChild?.remove();
  }

  // ---------- The board ----------

  function freshSession(): HandSession {
    const session = new HandSession(mode, settings);
    session.holder = seat;
    return session;
  }

  /** Plays the whole log again on a new board, after a refused move or a board out of step. */
  function rebuild(animate: boolean): void {
    const session = freshSession();
    try {
      for (const action of log) session.applyLogged(action);
    } catch (error) {
      console.warn("The group's log did not play back", error);
      outOfStep();
    }
    board?.show(session, animate);
  }

  function outOfStep(): void {
    flagged = true;
    syncNote.replaceChildren(
      h("p", {}, "This board is out of step with your group's. Reload to catch up."),
      h("button", { class: "game-btn", type: "button", onclick: () => location.reload() }, "Reload"),
    );
    syncNote.hidden = false;
  }

  /** What each move this player made did, with its hash and summary, from the game it started on. */
  function sent(actions: ActionBody[], from: HandGame): void {
    let game = from;
    for (const body of actions) {
      game = applyAction(game, body, board!.session.module, settings);
      pending.push({ body, actionId: crypto.randomUUID(), hash: hashState(game.state), summary: summarize(game.state), round: game.state.round });
    }
    const rewound = actions.find((a) => a.kind === "rewind");
    if (rewound?.kind === "rewind") addNews(`You rewound to the start of round ${rewound.toRound}.`);
    paintMembers();
    void pump();
  }

  /** Sends this player's moves one at a time, each at the next place in the log. */
  async function pump(): Promise<void> {
    if (sending) return;
    sending = true;
    let failures = 0;
    try {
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
          if (result.value.seq > lastSeq()) log.push({ ...action, seq: result.value.seq });
          if (action.flagged) flagged = false;
          continue;
        }
        if (result.code === "server_unreachable" || result.code === "rate_limited") {
          // The same id again, so a move whose reply was lost lands once.
          failures++;
          await new Promise<void>((resolve) => (retryTimer = window.setTimeout(resolve, Math.max(result.retryAfterMs ?? 0, Math.min(MAX_RETRY_MS, 1_000 * 2 ** failures)))));
          continue;
        }
        pending = [];
        rebuild(false);
        board?.notify(result.code === "sequence_conflict" ? "A teammate moved first, so your board caught up with theirs." : roomError(result.code));
        options.pollNow();
      }
    } finally {
      sending = false;
    }
  }

  /** A teammate's move, said in the panel and, for a rewind, out loud on the board. */
  function tell(action: Action): void {
    const who = nameOf(action.seat);
    if (action.kind === "rewind") {
      const words = `${who} rewound to the start of round ${action.toRound}.`;
      addNews(words);
      board?.notify(words);
    } else if (action.kind === "endTurn") {
      addNews(action.station > 1 ? `${who} ended Station ${action.station}'s turn.` : `${who} ended round ${action.round - 1}.`);
    } else if (action.kind === "hold") {
      addNews(action.down ? `${who} took the ${STATION_NAMES[action.station]} down.` : `${who} is bringing the ${STATION_NAMES[action.station]} back up.`);
    }
  }

  /**
   * Plays the log's new entries, and says whether it drew. A teammate's move that lands while this
   * player's own moves wait to be sent means those were refused, so the board is built again.
   * live is false while the log so far is still loading, which plays without notices or motion.
   */
  function take(actions: readonly Action[], live: boolean): boolean {
    if (!board) return false;
    let moved = false;
    let rebuildNeeded = false;
    for (const action of actions) {
      if (action.seq <= lastSeq()) continue;
      log.push(action);
      if (pending[0]?.actionId === action.actionId) {
        pending.shift();
        continue;
      }
      if (live) tell(action);
      if (pending.length > 0 || rebuildNeeded) {
        rebuildNeeded = true;
        continue;
      }
      try {
        board.session.applyLogged(action);
      } catch (error) {
        console.warn("A move from the log did not play", error);
        rebuildNeeded = true;
        continue;
      }
      moved = true;
      if (action.hash !== null && hashState(board.session.state) !== action.hash) outOfStep();
    }
    if (rebuildNeeded) {
      const own = pending.length > 0;
      pending = [];
      rebuild(live);
      if (live && own) board.notify("A teammate moved first, so your board caught up with theirs.");
      return true;
    }
    if (moved) board.show(board.session, live);
    return moved;
  }

  // ---------- Updates from liveRound's poll ----------

  function update(u: Extract<PollUpdate, { changed: true }>): void {
    members = u.members;
    const live = ready;
    // Ready before drawing, so the board drawn from the last page already takes moves.
    if (!u.more) ready = true;
    const drew = take(u.actions, live);
    if (!live && ready) addNews(log.length === 0 ? "Your group's shift is ready to start." : `Caught up on your group's ${log.length} moves so far.`);
    paintMembers();
    if (!drew) board?.refresh();
  }

  board = groupGameBoard({
    mode,
    settings,
    side,
    ready: () => ready,
    stations: ownStations,
    runner: (k) => {
      const m = members.find((x) => x.stations.includes(k));
      return m ? (m.seat === seat ? "You" : m.nickname || "A teammate") : null;
    },
    sent,
  });
  board.session.holder = seat;
  paintMembers();
  const boardRoot = board.root;
  boardRoot.dataset.seat = String(seat);

  return {
    title: "Group play",
    nav: null,
    root: boardRoot,
    footnote: ROOM_FOOTNOTE,
    update,
    setOffline(offline) {
      if (offline) say("The class server can't be reached. Your moves wait here and go through once it answers.");
      else if (status.textContent?.startsWith("The class server")) status.hidden = true;
    },
    setPaused(paused) {
      if (paused) say("Updates are paused, since nobody has touched this screen for 10 minutes. Tap anywhere to catch up.");
      else if (status.textContent?.startsWith("Updates are paused")) status.hidden = true;
    },
    destroy() {
      alive = false;
      window.clearTimeout(retryTimer);
      board?.destroy?.();
      board = null;
    },
  };
}
