/**
 * Item 47, synced hand play: a group plays one line together on Play's own game screen. The
 * group's shared log, which the poll delivers, is the board. Every move a player makes is played on
 * their own screen at once and sent to the log in order, and teammates' moves are played from the
 * log as they arrive, so everyone watches the same line. Each player moves only on the stations
 * dealt to their seat by player count. Any member can rewind, and the rest see a notice naming who
 * did. Check round runs on each screen from the same log. A reload joins the same seat and plays
 * the log again from the start.
 *
 * The log itself, the send queue and the rebuild after a teammate moves first are in
 * src/ui/groupLog.ts, so they can be tested without a page.
 *
 * src/ui/liveRound.ts owns the poll, the chat and leaving, and hands this screen each update while
 * the session is in guided play.
 */
import { MODE_COPY } from "../board/copy";
import { handSettings, MODE_IDS, type ModeId } from "../board/session";
import type { Joined, PollMember, PollUpdate, Result, Transport } from "../transport/transport";
import { h } from "./dom";
import { createSharedLog } from "./groupLog";
import { groupGameBoard, type GameBoard } from "./handPlay";
import { ROOM_FOOTNOTE, roomError } from "./rooms";
import type { Screen } from "./screen";
import { COPYRIGHT } from "./copyright";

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

export function groupPlayScreen(options: GroupPlayOptions): GroupPlay {
  const { joined, transport } = options;
  const mode = roomMode(joined);
  const settings = handSettings(joined.handPlaySeed, mode);
  const seat = joined.seat;
  let members: PollMember[] = [];
  let ready = false;
  let alive = true;
  let board: GameBoard | null = null;

  const nameOf = (s: number) => members.find((m) => m.seat === s)?.nickname || "A teammate";
  const ownStations = () => members.find((m) => m.seat === seat)?.stations ?? joined.stations;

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
    h("p", { class: "group-footnote" }, COPYRIGHT),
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

  // ---------- The board and its log ----------

  function outOfStep(): void {
    syncNote.replaceChildren(
      h("p", {}, "This board is out of step with your group's. Reload to catch up."),
      h("button", { class: "game-btn", type: "button", onclick: () => location.reload() }, "Reload"),
    );
    syncNote.hidden = false;
  }

  const shared = createSharedLog({
    transport,
    mode,
    settings,
    seat,
    session: () => board!.session,
    show: (session, live) => board?.show(session, live),
    notify: (text) => board?.notify(text),
    news: addNews,
    outOfStep,
    nameOf,
    refusal: roomError,
    pollNow: options.pollNow,
  });

  // ---------- Updates from liveRound's poll ----------

  function update(u: Extract<PollUpdate, { changed: true }>): void {
    members = u.members;
    const live = ready;
    // Ready before drawing, so the board drawn from the last page already takes moves.
    if (!u.more) ready = true;
    const drew = shared.take(u.actions, live);
    const moves = shared.log.length;
    if (!live && ready) addNews(moves === 0 ? "Your group's shift is ready to start." : `Caught up on your group's ${moves} moves so far.`);
    // A teammate's new message marks the panel's button where the panel is folded away. The chat
    // already on the server when this screen opened is not new.
    if (live && u.chat.some((m) => !m.mine)) board?.chatArrived?.();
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
    sent: (actions, from) => {
      shared.sent(actions, from);
      paintMembers();
    },
  });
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
      else {
        // The server answers again, so moves waiting to be sent go now.
        shared.wake();
        if (status.textContent?.startsWith("The class server")) status.hidden = true;
      }
    },
    setPaused(paused) {
      if (paused) say("Updates are paused, since nobody has touched this screen for 10 minutes. Tap anywhere to catch up.");
      else if (status.textContent?.startsWith("Updates are paused")) status.hidden = true;
    },
    destroy() {
      alive = false;
      shared.dispose();
      board?.destroy?.();
      board = null;
    },
  };
}
