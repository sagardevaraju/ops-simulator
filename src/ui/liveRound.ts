/**
 * Group play, item 26, at #/join. A student enters the class code to start a group, or a teammate's
 * group code to join it, with a name the group will see. In the room, any member suggests a call,
 * the same two levers as Plan with the same guesses, and everyone sees it through the poll. Any
 * member commits the newest suggestion, with a notice to the rest. A group of one commits alone.
 * Calls stay hidden from other groups until the instructor reveals, and then this browser runs the
 * comparison from the published seed, so every screen shows the same numbers.
 *
 * Before the call, while the session is in guided play, the group plays the line by hand on Play's
 * own game screen, synced through the same poll (src/ui/groupPlay.ts, item 47). The instructor
 * moves the class on to the call, and this screen takes over again.
 *
 * Only this screen and the admin's call the server. The poll carries the log, chat and phase.
 */
import type { Action } from "../core/types";
import { createPollLoop, POLL_IDLE_LIMIT_MS, type PollLoop } from "../transport/polling";
import { instructorLabel, isCodeFormat, normalizeCode, type ChatMessage, type Joined, type PollMember, type PollUpdate, type Result, type Revealed } from "../transport/transport";
import { chatPanel, type ChatPanel } from "./chat";
import { goalBox, leverPicker, resultLines, type LeverDraft } from "./decisionParts";
import { gear, h } from "./dom";
import { groupPlayScreen, type GroupPlay } from "./groupPlay";
import { GAME, leverShort, leverWords, outcomeOf, leverId, planHeadline, scoreOf, type Lever, type Prediction } from "./gameModel";
import { decisionOf, leverOf, predictionOf, roundOf, type Proposal } from "./roundModel";
import { revealTable, runReveal, type RevealRun } from "./roundReveal";
import { playerTransport, ROOM_FOOTNOTE, roomError, saveRoom, savedRoom } from "./rooms";
import type { Screen } from "./screen";

type Room = {
  joined: Joined;
  nickname: string;
  actions: Map<number, Action>;
  members: PollMember[];
  phase: Joined["phase"];
  attempt: number;
  revealed: Revealed | null;
  /** The first poll has landed, so later news is announced and old news is not. */
  loaded: boolean;
  agreed: boolean;
};

type Guess = { shipped: string; settles: "yes" | "no" | ""; floor: string };

/** The plan's facts, as Plan's first step says them. */
function briefPlate(): HTMLElement {
  return h(
    "section",
    { class: "plate stack-tight room-brief", "aria-labelledby": "room-brief-h" },
    h("h2", { id: "room-brief-h" }, "Your line"),
    h("p", {}, "Three machines in a row. Every job goes through all three, then ships."),
    h("p", {}, "Your planner says how many jobs the line can make each round. We'll call that 100%. The planner can be off by up to 20%, too high or too low, and nobody finds out which until the reveal."),
    h("p", {}, `Customers order 110% of the plan. A round is one tick of the clock, and each run lasts ${GAME.horizon.toLocaleString("en-US")} rounds.`),
    h("p", { class: "room-goal" }, h("strong", {}, "Your goal: "), "ship at least 90% of what the line could really ship, and keep 12 jobs or fewer waiting on the floor."),
  );
}

function guessWords(p: Prediction): string {
  const floor = p.settles ? `the floor levels off${p.floorJobs !== null ? ` at about ${p.floorJobs}` : ""}` : "the floor keeps climbing";
  return `Guesses ${Math.round(p.shippedPct)}% of the plan shipped, and ${floor}.`;
}

export function liveRoundScreen(): Screen {
  const transport = playerTransport();
  const host = h("div", { class: "room-host" });
  const root = h("div", { class: "decide room" }, host);
  let room: Room | null = null;
  let loop: PollLoop | null = null;
  let chat: ChatPanel | null = null;
  /** The group's hand play board, while the session is in guided play. */
  let game: GroupPlay | null = null;
  /** Set when this device can't draw the board, so the waiting page says why. */
  let noBoard = false;
  /** The comparison for one attempt and seed, so a later reveal or another group never shows a stale one. */
  let reveal: { key: string; controller: AbortController; run: RevealRun | null; failed: string | null } | null = null;
  const dropReveal = () => {
    reveal?.controller.abort();
    reveal = null;
  };
  let leaving = false;
  const draft: LeverDraft = { kind: "pace", pct: 100, cards: 10 };
  const guess: Guess = { shipped: "", settles: "", floor: "" };

  const focusHeading = () => host.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });

  // ---------- Before the room ----------

  const plainPage = (title: string, body: string, retry = false): void => {
    host.replaceChildren(
      h(
        "section",
        { class: "plate stack page-head room-entry" },
        h("h1", { tabindex: "-1", class: "step-title" }, title),
        h("p", {}, body),
        h(
          "div",
          { class: "btn-group" },
          retry ? h("button", { class: "btn btn-primary", type: "button", onclick: () => void open() }, "Try again") : null,
          h("a", { class: retry ? "btn" : "btn btn-primary", href: "#/decide" }, "Plan on your own"),
          h("a", { class: "btn", href: "#/" }, "Go to the start"),
        ),
      ),
    );
  };

  const joinForm = (message = ""): void => {
    let mode: "start" | "join" = "start";
    const error = h("p", { class: "error-text", role: "alert" }, message);
    const code = h("input", { type: "text", id: "room-code", maxlength: 6, autocomplete: "off", autocapitalize: "characters", spellcheck: "false", inputmode: "text", "aria-describedby": "room-code-hint" });
    const name = h("input", { type: "text", id: "room-name", maxlength: 24, autocomplete: "nickname", value: savedRoom()?.nickname ?? "" });
    const codeLabel = h("label", { for: "room-code" }, "Class code");
    const codeHint = h("span", { class: "hint", id: "room-code-hint" }, "The six letters and numbers on your instructor's screen.");
    const submit = h("button", { class: "btn btn-primary btn-lg", type: "submit" }, "Join");
    const choice = (value: "start" | "join", label: string) => {
      const input = h("input", { type: "radio", name: "room-mode", value, checked: value === mode });
      input.addEventListener("change", () => {
        mode = value;
        codeLabel.textContent = value === "start" ? "Class code" : "Group code";
        codeHint.textContent = value === "start" ? "The six letters and numbers on your instructor's screen." : "Your teammate sees it at the top of their screen.";
        error.textContent = "";
      });
      return h("label", {}, input, label);
    };
    const form = h(
      "form",
      { class: "plate stack room-entry", novalidate: true },
      h("h1", { tabindex: "-1", class: "step-title" }, "Join your class"),
      h("p", { class: "lede" }, "Start a new group with your class code, or join a teammate's group with their group code. Up to three people can share a group."),
      h("fieldset", { class: "field" }, h("legend", { class: "field-label" }, "What would you like to do?"), h("div", { class: "seg", role: "radiogroup" }, choice("start", "Start a new group"), choice("join", "Join a teammate's group"))),
      h("div", { class: "field" }, codeLabel, h("div", { class: "input-short room-code-input" }, code), codeHint),
      h("div", { class: "field" }, h("label", { for: "room-name" }, "Your name, as your group will see it"), name),
      error,
      h("div", { class: "row" }, submit),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void (async () => {
        const entered = normalizeCode(code.value);
        const nickname = name.value.trim();
        if (!isCodeFormat(entered)) {
          error.textContent = "Codes are six letters and numbers, like the one on the screen.";
          code.focus();
          return;
        }
        if (nickname === "") {
          error.textContent = "Add a name so your group knows who's who.";
          name.focus();
          return;
        }
        submit.disabled = true;
        error.textContent = "";
        const kind = await transport.lookup(entered);
        if (leaving) return;
        if (!kind.ok) {
          submit.disabled = false;
          error.textContent = roomError(kind.code);
          return;
        }
        if (kind.value.kind === "scenario") {
          submit.disabled = false;
          error.textContent = "That code opens a game on your own, not a class. Ask your instructor for the class code.";
          return;
        }
        if (mode === "join" && kind.value.kind === "class") {
          submit.disabled = false;
          error.textContent = "That's the class code, which starts a new group. To join a teammate, use the group code on their screen.";
          return;
        }
        if (mode === "start" && kind.value.kind === "group") {
          submit.disabled = false;
          error.textContent = "That's a group code. Choose Join a teammate's group to join it.";
          return;
        }
        const joined = await transport.join(entered, nickname);
        if (leaving) return;
        submit.disabled = false;
        if (!joined.ok) {
          error.textContent = roomError(joined.code);
          return;
        }
        saveRoom({ code: joined.value.groupCode, nickname });
        enter(joined.value, nickname);
      })();
    });
    host.replaceChildren(form);
    focusHeading();
  };

  /** Back to the seat this browser holds, or the form. Asks the switch first only when there's no seat to return to. */
  async function open(): Promise<void> {
    host.replaceChildren(h("div", { class: "loading-note", role: "status" }, gear(), h("span", {}, "Checking in with the class server.")));
    const saved = savedRoom();
    if (saved) {
      const joined = await transport.join(saved.code, saved.nickname);
      if (leaving) return;
      if (joined.ok) return enter(joined.value, saved.nickname);
      if (joined.code === "server_unreachable") return plainPage("The class server can't be reached", "Check your connection and try again. You can still play on your own.", true);
      saveRoom(null);
      if (joined.code !== "rooms_off") return joinForm(`${roomError(joined.code)} You can join again below.`);
    }
    const status = await transport.status();
    if (leaving) return;
    if (!status.ok) return plainPage("The class server can't be reached", "Check your connection and try again. You can still play on your own.", true);
    if (!status.value.roomsOn) return plainPage("Group play is off right now", "Your instructor can turn it back on. In the meantime you can play on your own.");
    joinForm();
  }

  // ---------- In the room ----------

  const head = h("div", { class: "room-head" });
  const status = h("p", { class: "notice room-status", role: "status", hidden: true });
  const offline = h("p", { class: "notice", role: "status", hidden: true }, "The class server can't be reached. We'll keep trying, and nothing on this screen is lost.");
  const paused = h("p", { class: "notice", role: "status", hidden: true }, "Updates are paused, since nobody has touched this screen for 10 minutes. Tap anywhere to catch up.");
  const groupCard = h("div", { class: "room-group" });
  const main = h("div", { class: "room-main stack" });
  const tableHost = h("div", { class: "room-table-host" });
  const aside = h("div", { class: "room-aside" });

  const nameOf = (seat: number) => room?.members.find((m) => m.seat === seat)?.nickname ?? "A teammate";
  const isMe = (seat: number) => seat === room?.joined.seat;
  const who = (seat: number) => (isMe(seat) ? "You" : nameOf(seat));
  const announce = (text: string) => {
    status.textContent = text;
    status.hidden = false;
  };

  /** Asks the server now, by restarting the loop, which polls at once. */
  const pollNow = () => {
    lastInput = Date.now();
    loop?.stop();
    loop?.start();
  };

  // The poll loop rests after 10 minutes with no input, as "Polling and free limits" asks. A group
  // waiting for the reveal may sit that long, so the screen says it has paused, and any touch, key
  // or return to the tab wakes it.
  let lastInput = Date.now();
  const onInput = () => {
    lastInput = Date.now();
    paused.hidden = true;
    game?.setPaused(false);
    loop?.noteInput();
  };
  const onVisible = () => {
    if (!document.hidden) onInput();
  };
  root.addEventListener("pointerdown", onInput);
  root.addEventListener("keydown", onInput);
  document.addEventListener("visibilitychange", onVisible);
  const idleCheck = window.setInterval(() => {
    if (loop && Date.now() - lastInput >= POLL_IDLE_LIMIT_MS) {
      paused.hidden = false;
      game?.setPaused(true);
    }
  }, 15_000);

  /** Leaves the group, from the room page or the board's panel, and shows the join form. */
  async function leaveGroup(): Promise<Result<void>> {
    const result = await transport.leave();
    if (!result.ok && result.code !== "removed_from_group") return result;
    loop?.stop();
    loop = null;
    unmountGame();
    room = null;
    dropReveal();
    saveRoom(null);
    joinForm();
    return { ok: true, value: undefined };
  }

  /** Puts the group's board over the room page, with the chat in its panel, while hand play lasts. */
  function mountGame(): void {
    if (game || !room || !chat || noBoard) return;
    const r = room;
    try {
      game = groupPlayScreen({ transport, joined: r.joined, chat: chat.root, leave: leaveGroup, pollNow });
    } catch (error) {
      console.warn("The group's board could not start", error);
      noBoard = true;
      aside.replaceChildren(chat.root);
      return;
    }
    // Beside the room page, not in it, so the board takes none of the room's styles and looks as Play does.
    if (root.parentElement) root.after(game.root);
    else root.append(game.root);
    game.root.addEventListener("pointerdown", onInput);
    game.root.addEventListener("keydown", onInput);
    // The room page under the board is hidden, so a screen reader meets one screen, not two.
    host.hidden = true;
    // Moves already polled, as after a reload that landed partway through.
    if (r.loaded) {
      game.update({ changed: true, version: 0, more: false, actions: [...r.actions.values()].sort((a, b) => a.seq - b.seq), chat: [], phase: r.phase, attempt: r.attempt, members: r.members, revealed: r.revealed });
    }
  }

  function unmountGame(): void {
    if (!game) return;
    game.destroy?.();
    game.root.remove();
    game = null;
    host.hidden = false;
    if (chat) aside.replaceChildren(chat.root);
  }

  function enter(joined: Joined, nickname: string): void {
    room = { joined, nickname, actions: new Map(), members: [], phase: joined.phase, attempt: joined.attempt, revealed: null, loaded: false, agreed: false };
    chat = chatPanel({
      heading: "Group chat",
      notice: "Only your group and your instructor can read this chat.",
      send: (text) => transport.sendChat(text),
      author: (m: ChatMessage) => (m.mine ? "You" : m.seat === null ? instructorLabel(m.nickname) : m.nickname || "A teammate"),
      sent: pollNow,
    });
    aside.replaceChildren(chat.root);
    status.hidden = true;
    offline.hidden = true;
    paused.hidden = true;
    lastInput = Date.now();
    dropReveal();
    host.replaceChildren(head, offline, paused, status, h("div", { class: "room-layout" }, h("div", { class: "room-col stack" }, groupCard, main), aside));
    paint();
    focusHeading();
    loop = createPollLoop({
      transport,
      // From the start of the log, so a reload or a late join sees every proposal and message.
      since: { groupId: joined.groupId, version: 0, seq: 0, chatId: 0 },
      // Hand play polls each second, so a teammate's move shows up about as soon as it lands.
      isHandPlay: () => room?.phase === "guided",
      isActiveTurn: () => room?.phase === "decision" && !roundOf([...(room?.actions.values() ?? [])], room?.attempt ?? 1).commit,
      onUpdate: update,
      onStopped: stopped,
      onUnavailable: () => {
        offline.hidden = false;
        game?.setOffline(true);
      },
      onRecovered: () => {
        offline.hidden = true;
        game?.setOffline(false);
      },
    });
    if (joined.phase === "guided") mountGame();
    loop.start();
  }

  function update(u: Extract<PollUpdate, { changed: true }>): void {
    if (!room) return;
    const before = roundOf([...room.actions.values()], room.attempt);
    const phaseBefore = room.phase;
    const revealedBefore = room.revealed ? `${room.revealed.attempt}|${room.revealed.attemptSeed}` : null;
    const aloneBefore = room.members.length <= 1;
    for (const a of u.actions) room.actions.set(a.seq, a);
    room.members = u.members;
    room.phase = u.phase;
    room.attempt = u.attempt;
    room.revealed = u.revealed;
    chat?.add(u.chat);
    if (room.phase === "guided") {
      mountGame();
      game?.update(u);
    } else if (game) {
      unmountGame();
      if (phaseBefore === "guided") announce("Your instructor moved the class on to the shared call, so hand play is over.");
    }
    const after = roundOf([...room.actions.values()], room.attempt);
    if (room.loaded) {
      const news = after.latest && after.latest.seq !== before.latest?.seq && !isMe(after.latest.seat) ? after.latest : null;
      if (after.commit && !before.commit) announce(`${who(after.commit.seat)} committed your group's call${after.latest ? `: ${leverWords(after.latest.lever)}` : ""}.`);
      else if (news) announce(`${nameOf(news.seat)} suggested ${leverWords(news.lever)}.`);
    }
    room.loaded = true;
    paintGroup();
    // A teammate arriving or leaving changes the words for a group of one, so that redraws too.
    const revealedNow = room.revealed ? `${room.revealed.attempt}|${room.revealed.attemptSeed}` : null;
    if (phaseBefore !== room.phase || revealedBefore !== revealedNow || Boolean(after.commit) !== Boolean(before.commit) || aloneBefore !== room.members.length <= 1) return paint();
    // A new suggestion redraws only the table, so nobody typing a guess loses their place.
    if (after.latest?.seq !== before.latest?.seq) {
      room.agreed = false;
      paintTable();
    }
  }

  function stopped(reason: string): void {
    loop = null;
    unmountGame();
    if (reason === "ended") {
      saveRoom(null);
      if (room) room.phase = "ended";
      chat?.setClosed("The session has ended, so the chat is closed.");
      paint();
      return;
    }
    saveRoom(null);
    // The server no longer honours this seat, so the next join must not send its token again.
    transport.forgetSeat();
    room = null;
    dropReveal();
    joinForm(`${roomError(reason as Parameters<typeof roomError>[0])} You can join again below.`);
  }

  function paintGroup(): void {
    if (!room) return;
    const r = room;
    let confirmLeave = false;
    const leave = h("button", { class: "btn btn-quiet btn-sm", type: "button" }, "Leave this group");
    leave.addEventListener("click", () => {
      if (!confirmLeave) {
        confirmLeave = true;
        leave.textContent = "Tap again to leave";
        return;
      }
      void (async () => {
        leave.disabled = true;
        const result = await leaveGroup();
        if (!result.ok) {
          leave.disabled = false;
          announce(roomError(result.code));
        }
      })();
    });
    groupCard.replaceChildren(
      h(
        "section",
        { class: "plate stack-tight", "aria-label": `Group ${r.joined.groupNumber}` },
        h(
          "div",
          { class: "row row-between room-group-head" },
          h("p", { class: "room-group-name" }, `Group ${r.joined.groupNumber}`),
          r.phase === "ended" ? null : leave,
        ),
        h("p", { class: "small" }, "Teammates join with group code ", h("strong", { class: "room-code" }, r.joined.groupCode), "."),
        h(
          "ul",
          { class: "room-members", "aria-label": "Who's in your group" },
          (r.members.length ? r.members : [{ seat: r.joined.seat, nickname: r.nickname, stations: [] }]).map((m) => h("li", { class: "chip chip-neutral" }, isMe(m.seat) ? `${m.nickname} (you)` : m.nickname)),
        ),
      ),
    );
  }

  /** The suggestion on the table, and the commit under it. */
  function tablePlate(latest: Proposal | null, alone: boolean): HTMLElement {
    const r = room!;
    const error = h("p", { class: "error-text", role: "alert" });
    if (!latest) {
      return h(
        "section",
        { class: "plate stack-tight room-table", "aria-labelledby": "room-table-h" },
        h("h2", { id: "room-table-h" }, "On the table"),
        h("p", { class: "muted" }, alone ? "Nothing yet. Pick a call below and put it on the table, then commit it." : "Nobody has suggested a call yet. Pick one below and suggest it to your group."),
      );
    }
    const agree = h("input", { type: "checkbox", id: "room-agree", checked: r.agreed });
    const commitButton = h("button", { class: "btn btn-primary btn-lg", type: "button", disabled: !r.agreed }, `Commit ${leverShort(latest.lever)}`);
    agree.addEventListener("change", () => {
      r.agreed = agree.checked;
      commitButton.disabled = !agree.checked;
    });
    commitButton.addEventListener("click", () => {
      void (async () => {
        commitButton.disabled = true;
        error.textContent = "";
        const result = await transport.commit({ proposalSeq: latest.seq, ...latest.decision });
        if (result.ok || result.code === "already_committed") return pollNow();
        commitButton.disabled = false;
        error.textContent = result.code === "sequence_conflict" ? "A teammate just suggested something new. Look at it, then commit again." : roomError(result.code);
        if (result.code === "sequence_conflict") pollNow();
      })();
    });
    return h(
      "section",
      { class: "plate stack-tight room-table", "aria-labelledby": "room-table-h" },
      h("h2", { id: "room-table-h" }, "On the table"),
      h("p", { class: "room-proposal" }, h("strong", {}, isMe(latest.seat) ? "You suggested " : `${nameOf(latest.seat)} suggested `), h("strong", {}, leverWords(latest.lever)), "."),
      h("p", { class: "small muted" }, guessWords(latest.prediction)),
      h(
        "div",
        { class: "room-why stack-tight" },
        h("p", {}, alone ? "Before you commit, say to yourself in one line why this is your call." : "Before you commit, agree on why. One line in the chat is enough."),
        h("label", { class: "choice", for: "room-agree" }, agree, h("span", {}, alone ? "I know why this is my call" : "We agree on why this is our call")),
      ),
      h("p", { class: "small muted" }, alone ? "You're on your own, so the call is yours to commit." : "Anyone in the group can commit. Your teammates see who did."),
      h("div", { class: "row" }, commitButton),
      error,
    );
  }

  /** Your own suggestion: the same picker and guesses as Plan. */
  function suggestPlate(latest: Proposal | null): HTMLElement {
    const r = room!;
    const errors = h("p", { class: "error-text", role: "alert" });
    const shipped = h("input", { type: "number", id: "room-shipped", inputmode: "decimal", min: 0, max: 200, step: 1, value: guess.shipped });
    const floor = h("input", { type: "number", id: "room-floor", inputmode: "decimal", min: 0, max: 500, step: 0.5, value: guess.floor });
    const floorHint = h("span", { class: "hint", id: "room-floor-hint" });
    const floorField = h("div", { class: "field" }, h("label", { for: "room-floor" }, "About how many jobs will be waiting on the floor?"), h("div", { class: "input-unit input-short" }, floor, h("span", { class: "unit" }, "jobs")), floorHint);
    floor.setAttribute("aria-describedby", "room-floor-hint");
    const syncFloor = () => {
      floorField.hidden = guess.settles !== "yes";
      floorHint.textContent = draft.kind === "cards" ? `With ${draft.cards} cards it can't be more than ${draft.cards}.` : "";
      floor.max = draft.kind === "cards" ? String(draft.cards) : "500";
    };
    shipped.addEventListener("input", () => {
      guess.shipped = shipped.value;
      errors.textContent = "";
    });
    floor.addEventListener("input", () => {
      guess.floor = floor.value;
      errors.textContent = "";
    });
    const settle = (value: "yes" | "no", label: string) => {
      const input = h("input", { type: "radio", name: "room-settles", value, checked: guess.settles === value });
      input.addEventListener("change", () => {
        guess.settles = value;
        syncFloor();
      });
      return h("label", {}, input, label);
    };
    const picker = leverPicker(draft, null, syncFloor);
    syncFloor();
    const send = h("button", { class: "btn btn-lg", type: "submit" }, latest ? "Suggest this instead" : "Suggest this");
    const form = h(
      "form",
      { class: "plate stack room-suggest", novalidate: true, "aria-labelledby": "room-suggest-h" },
      h("h2", { id: "room-suggest-h" }, latest ? "Have a different idea?" : "Make a suggestion"),
      picker,
      h("p", { class: "muted" }, "Guess what will happen. The guesses go with the suggestion, and they don't change the run."),
      h("div", { class: "field" }, h("label", { for: "room-shipped" }, "How much will you ship each round, as a share of the plan?"), h("div", { class: "input-unit input-short" }, shipped, h("span", { class: "unit" }, "%"))),
      h("fieldset", { class: "field" }, h("legend", { class: "field-label" }, "Will the pile of jobs on the floor level off, or keep climbing?"), h("div", { class: "seg", role: "radiogroup" }, settle("yes", "Levels off"), settle("no", "Keeps climbing"))),
      floorField,
      errors,
      h("div", { class: "row" }, send),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      const problems: string[] = [];
      const shippedValue = Number(guess.shipped);
      if (guess.shipped.trim() === "" || !Number.isFinite(shippedValue) || shippedValue < 0 || shippedValue > 200) problems.push("Guess how much you'll ship, from 0% to 200% of the plan.");
      if (guess.settles === "") problems.push("Say whether the pile will level off or keep climbing.");
      const floorValue = Number(guess.floor);
      const cap = draft.kind === "cards" ? draft.cards : 500;
      if (guess.settles === "yes" && (guess.floor.trim() === "" || !Number.isFinite(floorValue) || floorValue < 0 || floorValue > cap)) {
        problems.push(draft.kind === "cards" ? `Guess how many jobs will wait, from 0 to ${draft.cards}.` : "Guess how many jobs will wait on the floor.");
      }
      errors.textContent = problems.join(" ");
      if (problems.length) return;
      const lever: Lever = draft.kind === "pace" ? { kind: "pace", pct: draft.pct } : { kind: "cards", cards: draft.cards };
      const prediction: Prediction = { shippedPct: shippedValue, settles: guess.settles === "yes", floorJobs: guess.settles === "yes" ? floorValue : null };
      const d = decisionOf(lever, prediction);
      const seq = Math.max(0, ...r.actions.keys()) + 1;
      const action: Action = {
        kind: "propose", method: d.method, value: d.value, prediction: d.prediction,
        // The round has no hand play, so the board's hash and summary are fixed at zero.
        seq, actionId: crypto.randomUUID(), seat: r.joined.seat, round: 0, hash: 0, summary: { round: 0, wip: 0, shipped: 0 }, flagged: false,
      };
      send.disabled = true;
      void transport.sendAction(action).then((result) => {
        send.disabled = false;
        if (result.ok) {
          r.actions.set(result.value.seq, { ...action, seq: result.value.seq });
          r.agreed = false;
          paintTable();
          send.textContent = "Suggest this instead";
          pollNow();
          return;
        }
        errors.textContent = result.code === "sequence_conflict" ? "A teammate moved at the same moment. Look at the newest suggestion, then try again." : roomError(result.code);
        pollNow();
      });
    });
    return form;
  }

  function revealView(revealed: Revealed): Node[] {
    const r = room!;
    const key = `${revealed.attempt}|${revealed.attemptSeed}`;
    if (reveal && reveal.key !== key) dropReveal();
    if (!reveal) {
      reveal = { key, controller: new AbortController(), run: null, failed: null };
      const mine = reveal;
      void runReveal(revealed, {
        signal: mine.controller.signal,
        onProgress: (done, total) => {
          const bar = host.querySelector<HTMLProgressElement>(".room-reveal-progress");
          const words = host.querySelector<HTMLElement>(".room-reveal-words");
          if (bar) {
            bar.max = total;
            bar.value = done;
          }
          if (words) words.textContent = `Running every group's call on the same line. ${done} of ${total} done.`;
        },
      })
        .then((run) => {
          mine.run = run;
          if (!leaving && reveal === mine) paint();
        })
        .catch((error: unknown) => {
          if (leaving || reveal !== mine) return;
          mine.failed = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
          paint();
        });
    }
    if (reveal.failed !== null) {
      return [
        h(
          "div",
          { class: "failure", role: "alert" },
          h("h3", {}, "The comparison stopped before it finished"),
          h("p", {}, "Nothing is lost. Run it again, and if it keeps happening, reload the page."),
          h("div", { class: "btn-group" }, h("button", { class: "btn btn-primary", type: "button", onclick: () => (dropReveal(), paint()) }, "Run it again")),
          h("details", {}, h("summary", {}, "What the browser reported"), h("pre", {}, reveal.failed)),
        ),
      ];
    }
    if (!reveal.run) {
      return [
        h(
          "section",
          { class: "plate stack-tight", "aria-label": "Running the comparison" },
          h("div", { class: "loading-note", role: "status" }, gear(), h("span", { class: "room-reveal-words" }, "Running every group's call on the same line.")),
          h("progress", { class: "room-reveal-progress", max: 1, value: 0, "aria-label": "Progress" }),
          h("p", { class: "small muted" }, `Each run is ${GAME.horizon.toLocaleString("en-US")} rounds, repeated ${GAME.replications} times with different luck. It runs here in your browser.`),
        ),
      ];
    }
    const run = reveal.run;
    const own = revealed.decisions.find((d) => d.groupNumber === r.joined.groupNumber) ?? null;
    const lever = own ? leverOf(own.method, own.value) : null;
    const prediction = own ? predictionOf(own.prediction) : null;
    const result = lever ? run.results.get(leverId(lever)) : undefined;
    const parts: Node[] = [h("p", { class: "lede" }, planHeadline(run.plan).under)];
    if (lever && result) {
      const outcome = outcomeOf(run.plan, lever, result);
      parts.push(
        h(
          "section",
          { class: "plate stack", "aria-labelledby": "room-yours-h" },
          h("h2", { id: "room-yours-h" }, `Your group chose ${leverWords(lever)}`),
          resultLines(lever, outcome, prediction),
          goalBox(outcome),
          prediction ? h("p", { class: "score" }, "Your group's guesses scored ", h("strong", { class: "num" }, String(scoreOf(prediction, outcome).score)), " out of 100.") : null,
          h("p", { class: "small muted" }, "Only your group sees whether you hit the goal."),
        ),
      );
    } else {
      parts.push(h("p", { class: "notice" }, "Your group didn't commit a call in time, so here's how everyone else did."));
    }
    parts.push(revealTable(run, revealed, r.joined.groupNumber));
    return parts;
  }

  function paintTable(): void {
    if (!room) return;
    tableHost.replaceChildren(tablePlate(roundOf([...room.actions.values()], room.attempt).latest, room.members.length <= 1));
  }

  function paint(): void {
    if (!room) return;
    const r = room;
    const round = roundOf([...r.actions.values()], r.attempt);
    const alone = r.members.length <= 1;
    let kicker = `Group ${r.joined.groupNumber}`;
    let title = "Make your group's call";
    let body: Node[];
    if (r.phase === "ended") {
      title = "This session has ended";
      body = [h("p", { class: "lede" }, "Thanks for playing. Your instructor has closed the room, and your name and chat are gone from the server."), h("div", { class: "btn-group" }, h("a", { class: "btn btn-primary", href: "#/decide" }, "Plan on your own"), h("a", { class: "btn", href: "#/" }, "Go to the start"))];
    } else if (r.phase === "revealed" && r.revealed) {
      body = revealView(r.revealed);
      title = reveal?.run ? planHeadline(reveal.run.plan).big : "The reveal is in";
    } else if (r.phase === "revealed") {
      // Joined or reloaded after the reveal: the first poll brings it, so no form shows meanwhile.
      title = "The reveal is in";
      body = [h("div", { class: "loading-note", role: "status" }, gear(), h("span", {}, "Fetching every group's call."))];
    } else if (r.phase === "guided") {
      title = "Your group is in";
      body = noBoard
        ? [h("p", { class: "lede" }, "Your group is playing the line by hand, but this device can't draw the board. Watch a teammate's screen and talk it over in the chat. Your instructor will open the shared call next."), briefPlate()]
        : [h("p", { class: "lede" }, "Your group's board is loading. Your instructor will open the shared call after hand play."), briefPlate()];
    } else if (round.commit) {
      const committed = round.latest;
      title = "Your group has committed";
      kicker = `Group ${r.joined.groupNumber}, committed by ${isMe(round.commit.seat) ? "you" : nameOf(round.commit.seat)}`;
      body = [
        h("section", { class: "plate stack-tight" }, h("p", { class: "room-proposal" }, h("strong", {}, committed ? leverWords(committed.lever) : "Your call"), " is locked in."), committed ? h("p", { class: "small muted" }, guessWords(committed.prediction)) : null),
        h("p", { class: "lede" }, "Waiting for your instructor to reveal every group's call. Until then no other group can see yours, and you can't see theirs."),
        briefPlate(),
      ];
    } else {
      tableHost.replaceChildren(tablePlate(round.latest, alone));
      body = [h("p", { class: "lede" }, alone ? "Pick how to feed the line, put it on the table, then commit it. Teammates who join later see it too." : "Anyone can suggest a call. Talk it over in the chat, then anyone can commit the newest suggestion."), briefPlate(), tableHost, suggestPlate(round.latest)];
    }
    head.replaceChildren(h("p", { class: "step-kicker" }, kicker), h("h1", { tabindex: "-1", class: "step-title" }, title));
    main.replaceChildren(...body);
    paintGroup();
  }

  void open();

  return {
    title: "Group play",
    nav: null,
    root,
    footnote: ROOM_FOOTNOTE,
    destroy() {
      leaving = true;
      loop?.stop();
      unmountGame();
      dropReveal();
      window.clearInterval(idleCheck);
      root.removeEventListener("pointerdown", onInput);
      root.removeEventListener("keydown", onInput);
      document.removeEventListener("visibilitychange", onVisible);
    },
  };
}
