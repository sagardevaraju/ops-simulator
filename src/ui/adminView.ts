/**
 * The admin view, items 24 and 26, at #/admin. The instructor code starts a class session, and the
 * admin token from the session route is swapped for a cookie at once, so it never sits in the page.
 * A link with #admin=<token> does the same on another device. The overview lists each group with a
 * player in it: who is in, whether it has committed, how long since its last action or message, and
 * whether its members' boards agree. Under it are the reveal, the recovery controls (remove a group,
 * lock joins, a fresh class code), End session, each group's chat, and projector mode, which hides
 * the chat and the controls and makes the type big. After the reveal this browser runs the same
 * comparison every group sees, with no verdicts, since those belong to each group's own screen.
 *
 * A class opens with hand play (item 47): the admin picks the way the groups run the line, CONWIP
 * by default, the overview shows each group's round, and one button moves every group on to the
 * shared call. The admin's name on the start screen signs their chat messages.
 */
import { MODE_COPY } from "../board/copy";
import { handSettings, MODE_IDS, type ModeId } from "../board/session";
import { baseScenario, CURRENT_VERSIONS } from "../core/scenario";
import type { Scenario } from "../core/types";
import { ADMIN_SUMMARY_MS, createPollLoop, type PollLoop } from "../transport/polling";
import { instructorLabel, MAX_INSTRUCTOR_NAME_LENGTH, sameVersions, type AdminOverview, type GroupSummary, type Revealed } from "../transport/transport";
import { chatPanel } from "./chat";
import { gear, h } from "./dom";
import { GAME, planHeadline } from "./gameModel";
import { ageWords } from "./roundModel";
import { revealTable, runReveal, type RevealRun } from "./roundReveal";
import { adminTransport, ROOM_FOOTNOTE, roomError } from "./rooms";
import type { Screen } from "./screen";

/**
 * The session's scenario. Hand play comes first, on the slide setup and tutorial plant, so the
 * method and its slide card counts are the hand play's, and guided rounds open the session in
 * guided play. The round after it plays Plan's game, whose plant and menu live in gameModel, so for
 * the call the copy only pins the versions.
 */
export function roundScenario(mode: ModeId = "conwip"): Scenario {
  return baseScenario({
    method: mode, params: handSettings(0, mode).params, mode: "slide", label: "Hand play, then plan a shift as a class",
    guidedRounds: 2, horizon: GAME.horizon, warmUp: GAME.warmUp, replications: GAME.replications,
  });
}

/**
 * The hand play each class this browser started runs, by class code. The overview never names a
 * method, so no group's call can leak through it, and another device simply shows rounds without
 * the total. Only the last few classes are kept.
 */
const MODE_KEY = "ops.adminHandPlay";
const MODES_KEPT = 6;
function savedModes(): Record<string, ModeId> {
  try {
    const raw = JSON.parse(localStorage.getItem(MODE_KEY) ?? "{}") as unknown;
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return {};
    return Object.fromEntries(Object.entries(raw).filter((entry): entry is [string, ModeId] => MODE_IDS.some((m) => m === entry[1])));
  } catch {
    return {};
  }
}
function savedMode(classCode: string): ModeId | null {
  return savedModes()[classCode] ?? null;
}
function saveMode(classCode: string, mode: ModeId | null, was?: string): void {
  const modes = savedModes();
  if (was !== undefined) delete modes[was];
  if (mode) modes[classCode] = mode;
  try {
    localStorage.setItem(MODE_KEY, JSON.stringify(Object.fromEntries(Object.entries(modes).slice(-MODES_KEPT))));
  } catch {
    // Without storage the overview shows rounds without the total, which is all that is lost.
  }
}

/** A button that asks once more before it acts. The second press must come within 5 seconds. */
function confirmButton(label: string, again: string, cls: string, run: () => Promise<void>): HTMLButtonElement {
  const button = h("button", { class: cls, type: "button" }, label);
  let armed = 0;
  button.addEventListener("click", () => {
    if (!armed) {
      button.textContent = again;
      armed = window.setTimeout(() => {
        armed = 0;
        button.textContent = label;
      }, 5_000);
      return;
    }
    window.clearTimeout(armed);
    armed = 0;
    button.disabled = true;
    void run().finally(() => {
      button.disabled = false;
      button.textContent = label;
    });
  });
  return button;
}

export function adminViewScreen(loginToken?: string): Screen {
  const transport = adminTransport();
  const host = h("div", { class: "admin-host" });
  const root = h("div", { class: "decide admin" }, host);
  let overview: AdminOverview | null = null;
  let timer = 0;
  let leaving = false;
  let projector = false;
  let chatLoop: PollLoop | null = null;
  let chatGroup: string | null = null;
  /** The admin link from a class just started here, shown once so it can be kept. */
  let freshLink: string | null = null;
  /** The comparison for one attempt, so a later reveal or a new class never shows an old one. */
  let reveal: { attempt: number; controller: AbortController; data: Revealed | null; run: RevealRun | null; failed: string | null } | null = null;
  const dropReveal = () => {
    reveal?.controller.abort();
    reveal = null;
  };
  const setReveal = (data: Revealed) => {
    dropReveal();
    reveal = { attempt: data.attempt, controller: new AbortController(), data, run: null, failed: null };
  };

  const message = h("p", { class: "notice", role: "status", hidden: true });
  const say = (text: string) => {
    message.textContent = text;
    message.hidden = false;
  };

  // ---------- Before the overview ----------

  const plainPage = (title: string, body: string): void => {
    host.replaceChildren(
      h(
        "section",
        { class: "plate stack page-head room-entry" },
        h("h1", { tabindex: "-1", class: "step-title" }, title),
        h("p", {}, body),
        h("div", { class: "btn-group" }, h("button", { class: "btn btn-primary", type: "button", onclick: () => void open() }, "Try again"), h("a", { class: "btn", href: "#/" }, "Go to the start")),
      ),
    );
  };

  async function startForm(note = ""): Promise<void> {
    stopLoops();
    const error = h("p", { class: "error-text", role: "alert" }, note);
    const code = h("input", { type: "password", id: "admin-code", autocomplete: "off", spellcheck: "false" });
    const name = h("input", { type: "text", id: "admin-name", maxlength: MAX_INSTRUCTOR_NAME_LENGTH, autocomplete: "name", "aria-describedby": "admin-name-hint" });
    // CONWIP comes first and is picked, since it is the hand play every class plays.
    const methods = (["conwip", ...MODE_IDS.filter((m) => m !== "conwip")] as ModeId[]).map((m) =>
      h("label", { class: "choice" }, h("input", { type: "radio", name: "admin-method", value: m, checked: m === "conwip" }), h("span", {}, MODE_COPY[m].name)),
    );
    const start = h("button", { class: "btn btn-primary btn-lg", type: "submit" }, "Start a class");
    const switchLine = h("p", { class: "small muted" }, "Checking whether group play is on.");
    const switchButton = h("button", { class: "btn btn-sm", type: "button", hidden: true });
    let roomsOn: boolean | null = null;
    const showSwitch = () => {
      if (roomsOn === null) return;
      switchLine.textContent = roomsOn ? "Group play is on." : "Group play is off, so students can't join or post. Solo play still works.";
      switchButton.textContent = roomsOn ? "Turn group play off" : "Turn group play on";
      switchButton.hidden = false;
    };
    switchButton.addEventListener("click", () => {
      void (async () => {
        if (roomsOn === null) return;
        if (code.value === "") {
          error.textContent = "Enter the instructor code first.";
          code.focus();
          return;
        }
        switchButton.disabled = true;
        const result = await transport.setRooms(code.value, !roomsOn);
        switchButton.disabled = false;
        if (!result.ok) {
          error.textContent = roomError(result.code);
          return;
        }
        roomsOn = !roomsOn;
        error.textContent = "";
        showSwitch();
      })();
    });
    const form = h(
      "form",
      { class: "plate stack room-entry", novalidate: true },
      h("h1", { tabindex: "-1", class: "step-title" }, "Run a class"),
      h("p", { class: "lede" }, "Start a class session, put its code on the projector, and groups join from their devices. Each group first runs the line by hand together. Then you move everyone on to one call per group, and you reveal them all at once."),
      h("div", { class: "field" }, h("label", { for: "admin-code" }, "Instructor code"), code),
      h("fieldset", { class: "field" }, h("legend", { class: "field-label" }, "How groups run the line in hand play"), h("div", { class: "stack-tight admin-methods" }, methods)),
      h("div", { class: "field" }, h("label", { for: "admin-name" }, "Your name, as your class will see it in chat"), name, h("span", { class: "hint", id: "admin-name-hint" }, "Leave it blank to show as Instructor.")),
      h("p", { class: "small muted" }, "Each class you start counts toward a limit of 2 a month, so start one only when you're about to teach. Already started one on another device? Open the admin link you kept from it."),
      error,
      h("div", { class: "row" }, start),
      h("div", { class: "row row-between room-switch" }, switchLine, switchButton),
    );
    form.addEventListener("submit", (event) => {
      event.preventDefault();
      void (async () => {
        if (code.value === "") {
          error.textContent = "Enter the instructor code.";
          code.focus();
          return;
        }
        start.disabled = true;
        error.textContent = "";
        const method = (form.querySelector<HTMLInputElement>('input[name="admin-method"]:checked')?.value ?? "conwip") as ModeId;
        const made = await transport.createSession(code.value, { settings: roundScenario(method) }, name.value.trim());
        if (made.ok) saveMode(made.value.classCode, method);
        if (!made.ok) {
          start.disabled = false;
          error.textContent = roomError(made.code);
          return;
        }
        const token = made.value.adminLink.split("#admin=")[1] ?? "";
        const login = await transport.adminLogin(token);
        start.disabled = false;
        if (!login.ok) {
          error.textContent = roomError(login.code);
          return;
        }
        freshLink = `${location.origin}${location.pathname}#admin=${token}`;
        await refresh(true);
      })();
    });
    host.replaceChildren(form);
    host.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
    const status = await transport.status();
    if (leaving) return;
    if (status.ok) {
      roomsOn = status.value.roomsOn;
      showSwitch();
    } else switchLine.textContent = roomError(status.code);
  }

  async function open(): Promise<void> {
    host.replaceChildren(h("div", { class: "loading-note", role: "status" }, gear(), h("span", {}, "Checking in with the class server.")));
    if (loginToken) {
      const token = loginToken;
      loginToken = undefined;
      // The token leaves the address bar at once, so it is not left in history or on the projector.
      history.replaceState(null, "", "#/admin");
      const login = await transport.adminLogin(token);
      if (leaving) return;
      if (!login.ok) return startForm(login.code === "server_unreachable" ? roomError(login.code) : "That admin link didn't work. It may be for a class that has ended.");
    }
    await refresh(true);
  }

  // ---------- The overview ----------

  async function refresh(full = false): Promise<void> {
    window.clearTimeout(timer);
    timer = 0;
    const since = full || !overview ? { version: 0, stamp: 0 } : { version: overview.version, stamp: overview.stamp };
    const result = await transport.adminSummary(since);
    if (leaving) return;
    if (!result.ok) {
      if (result.code === "server_unreachable" && overview) {
        say("The class server can't be reached. We'll keep trying.");
        schedule();
        return;
      }
      if (result.code === "server_unreachable") return plainPage("The class server can't be reached", "Check your connection and try again.");
      overview = null;
      return startForm(result.code === "missing_token" ? "" : roomError(result.code));
    }
    if (overview && message.textContent?.startsWith("The class server")) message.hidden = true;
    if (result.value) {
      const first = !overview;
      overview = result.value;
      paint(first);
    } else ages();
    if (overview?.phase !== "ended") schedule();
  }

  const schedule = () => {
    window.clearTimeout(timer);
    timer = window.setTimeout(() => {
      if (document.hidden) return schedule();
      void refresh();
    }, ADMIN_SUMMARY_MS);
  };

  /** Each row's age, kept fresh between summaries. */
  function ages(): void {
    for (const cell of host.querySelectorAll<HTMLElement>("[data-since]")) cell.textContent = ageWords(Date.now() - Number(cell.dataset["since"]));
  }

  async function manage(command: Parameters<typeof transport.adminManage>[0], done: string): Promise<void> {
    const before = overview?.classCode;
    const result = await transport.adminManage(command);
    // A new class code keeps the hand play this browser knows the class by.
    if (result.ok && result.value.classCode && before) saveMode(result.value.classCode, savedMode(before), before);
    if (result.ok) say(done);
    // A move on whose reply was lost is refused when pressed again, though it already worked.
    else if (command.kind === "startDecision" && result.code === "not_in_this_phase") say(done);
    else say(roomError(result.code));
    await refresh(true);
  }

  /** Where a group's hand play stands: its round, and the jobs it has shipped. */
  function handPlayWords(g: GroupSummary): string {
    const mode = overview ? savedMode(overview.classCode) : null;
    const s = g.summary;
    if (!s || g.lastSeq === 0) return "Not started";
    const shipped = s.shipped === 1 ? "1 shipped" : `${s.shipped} shipped`;
    if (!mode) return `Round ${s.round}, ${shipped}`;
    const rounds = MODE_COPY[mode].rounds;
    return s.round > rounds ? `Shift over, ${shipped}` : `Round ${s.round} of ${rounds}, ${shipped}`;
  }

  function groupRow(g: GroupSummary): HTMLElement {
    const chatButton = h("button", { class: "btn btn-sm", type: "button", "aria-pressed": String(chatGroup === g.groupId) }, chatGroup === g.groupId ? "Close chat" : "Chat");
    chatButton.addEventListener("click", () => {
      if (chatGroup !== g.groupId) return openChat(g);
      closeChat();
      paint(false);
    });
    return h(
      "tr",
      {},
      h("th", { scope: "row" }, `Group ${g.number}`),
      h("td", {}, g.members.join(", ")),
      overview?.phase === "guided"
        ? h("td", { class: "num" }, handPlayWords(g))
        : h("td", { class: g.committed ? "admin-yes" : "muted" }, g.committed ? "Committed" : "Not yet"),
      h("td", { class: "num", "data-since": g.lastActivityAt }, ageWords(Date.now() - g.lastActivityAt)),
      h("td", { class: g.flagged ? "climbing" : null }, g.flagged ? "Out of step" : "Yes"),
      h(
        "td",
        { class: "admin-private admin-row-actions" },
        chatButton,
        overview?.phase === "ended" ? null : confirmButton("Remove", "Press again to remove", "btn btn-sm btn-quiet", () => manage({ kind: "removeGroup", groupId: g.groupId }, `Group ${g.number} was removed. Its players are out and its code no longer works.`)),
      ),
    );
  }

  // The overview's frame is built once. Each part redraws only when what it shows changed, so a
  // summary every 5 seconds never takes focus from the chat box, closes the link, or disarms a
  // button waiting for its second press. Ages tick in place.
  const headHost = h("header", { class: "stack-tight admin-head" });
  const codeHost = h("section", { class: "plate stack-tight admin-code-plate", "aria-label": "Class code" });
  const versionHost = h("div", {});
  const controlsHost = h("div", { class: "btn-group admin-controls" });
  const linkHost = h("div", { class: "admin-private" });
  const groupsHost = h("section", { class: "stack-tight", "aria-labelledby": "admin-groups-h" });
  const frame = h("div", { class: "stack admin-body" }, headHost, codeHost, message, versionHost, controlsHost, linkHost, groupsHost);
  const drawn = { code: "", controls: "", link: "", groups: "" };

  function controls(o: AdminOverview): Node[] {
    if (o.phase === "ended") return [h("button", { class: "btn btn-primary", type: "button", onclick: () => void startForm() }, "Start another class")];
    const projectorButton = h("button", { class: "btn", type: "button", "aria-pressed": String(projector) }, projector ? "Leave projector mode" : "Projector mode");
    projectorButton.addEventListener("click", () => {
      projector = !projector;
      root.classList.toggle("is-projector", projector);
      paint(false);
      controlsHost.querySelector<HTMLElement>('[aria-pressed]')?.focus();
    });
    return [
      o.phase === "guided"
        ? confirmButton("Move on to the shared call", "Press again to end hand play", "btn btn-primary", () => manage({ kind: "startDecision" }, "Hand play is over. Every group now makes its call."))
        : null,
      o.phase === "decision"
        ? confirmButton("Reveal every group's call", "Press again to reveal now", "btn btn-primary", async () => {
            const result = await transport.reveal();
            if (!result.ok) say(roomError(result.code));
            else setReveal(result.value);
            await refresh(true);
          })
        : null,
      projectorButton,
      h(
        "span",
        { class: "admin-private btn-group" },
        h("button", { class: "btn", type: "button", onclick: () => void manage({ kind: "lockJoins", locked: !o.joinsLocked }, o.joinsLocked ? "Joining is open again." : "Joining is locked. Players already in keep playing.") }, o.joinsLocked ? "Open joining" : "Lock joining"),
        confirmButton("New class code", "Press again for a new code", "btn", () => manage({ kind: "newClassCode" }, "The old class code no longer works. Groups already in are not affected.")),
        confirmButton("End session", "Press again to end it", "btn btn-danger", () => manage({ kind: "endSession" }, "The session has ended. Names and chat were deleted.")),
      ),
    ].filter((n): n is HTMLElement => n !== null);
  }

  function groupsTable(o: AdminOverview): Node[] {
    return [
      h("h2", { id: "admin-groups-h" }, "Groups"),
      o.groups.length === 0
        ? h("p", { class: "muted" }, "No groups yet. They appear here as students join.")
        : h(
            "div",
            { class: "table-scroll" },
            h(
              "table",
              { class: "results admin-table" },
              h("caption", { class: "visually-hidden" }, o.phase === "guided" ? "Each group, who is in it, where its hand play stands, and how long since it last did something" : "Each group, who is in it, whether it has committed, and how long since it last did something"),
              h(
                "thead",
                {},
                h("tr", {}, h("th", { scope: "col" }, "Group"), h("th", { scope: "col" }, "Who's in"), o.phase === "guided" ? h("th", { scope: "col", class: "num" }, "Hand play") : h("th", { scope: "col" }, "Call"), h("th", { scope: "col", class: "num" }, "Last active"), h("th", { scope: "col" }, "In step"), h("th", { scope: "col", class: "admin-private" }, h("span", { class: "visually-hidden" }, "Actions"))),
              ),
              h("tbody", {}, o.groups.map(groupRow)),
            ),
          ),
      h("p", { class: "small muted admin-private" }, `In step turns to Out of step when a member's screen reports it no longer matches the group's shared log.${o.phase === "decision" ? " No group's call is shown here until you reveal." : ""}${o.phase === "guided" ? " A group whose last move was a while ago may be stuck on a turn, so check its chat." : ""}`),
    ];
  }

  function paint(first: boolean): void {
    const o = overview;
    if (!o) return;
    if (!host.contains(frame)) {
      for (const key of Object.keys(drawn) as (keyof typeof drawn)[]) drawn[key] = "";
      frame.append(chatHost, revealHost);
      host.replaceChildren(frame);
    }
    const committed = o.groups.filter((g) => g.committed).length;
    const phaseWords = o.phase === "decision" ? "Groups are deciding" : o.phase === "revealed" ? "Revealed" : o.phase === "ended" ? "Ended" : (savedMode(o.classCode) ? `Hand play, ${MODE_COPY[savedMode(o.classCode)!].name}` : "Hand play");
    const groupsIn = `${o.groups.length} ${o.groups.length === 1 ? "group" : "groups"} in`;
    const kicker = o.phase === "guided" ? `${phaseWords}. ${groupsIn}.` : `${phaseWords}. ${groupsIn}, ${committed} committed.`;
    if (!headHost.firstChild) headHost.append(h("p", { class: "step-kicker" }), h("h1", { tabindex: "-1", class: "step-title" }, "Your class"));
    headHost.firstElementChild!.textContent = kicker;

    const redraw = (part: keyof typeof drawn, key: string, run: () => void) => {
      if (drawn[part] === key) return;
      drawn[part] = key;
      run();
    };
    redraw("code", `${o.classCode}|${String(o.joinsLocked)}`, () =>
      codeHost.replaceChildren(
        h("p", { class: "field-label" }, "Class code"),
        h("p", { class: "admin-code" }, o.classCode),
        h("p", { class: "admin-join" }, "Students open ", h("strong", {}, `${location.origin}${location.pathname}#/join`), " and enter this code."),
        o.joinsLocked ? h("p", { class: "small climbing" }, "Joining is locked right now.") : "",
      ),
    );
    versionHost.replaceChildren(
      sameVersions(o.versions, CURRENT_VERSIONS)
        ? ""
        : h("p", { class: "notice", role: "alert" }, "This page is a different app version from the class session, so its numbers could differ from your students'. Reload the page. If that doesn't help, start a new class."),
    );
    redraw("controls", `${o.phase}|${String(o.joinsLocked)}|${String(projector)}`, () => controlsHost.replaceChildren(...controls(o)));
    redraw("link", freshLink ?? "", () =>
      linkHost.replaceChildren(
        freshLink
          ? h(
              "details",
              { class: "admin-link" },
              h("summary", {}, "Open this class on another device"),
              h("p", { class: "small" }, "Keep this link private. Anyone with it can run your class."),
              h("input", { type: "text", readonly: true, value: freshLink, "aria-label": "Admin link", onclick: (e: Event) => (e.target as HTMLInputElement).select() }),
            )
          : "",
      ),
    );
    const rows = o.groups.map((g) => [g.groupId, g.number, g.members.join(","), g.committed, g.flagged, o.phase === "guided" ? handPlayWords(g) : ""]);
    redraw("groups", JSON.stringify([rows, o.phase, chatGroup]), () => groupsHost.replaceChildren(...groupsTable(o)));
    ages();
    if (chatGroup && !o.groups.some((g) => g.groupId === chatGroup)) closeChat();
    paintReveal();
    if (first) headHost.querySelector<HTMLElement>("h1")?.focus({ preventScroll: true });
  }

  // ---------- A group's chat ----------

  const chatHost = h("div", { class: "admin-private admin-chat" });

  function openChat(g: GroupSummary): void {
    closeChat();
    chatGroup = g.groupId;
    const panel = chatPanel({
      heading: `Group ${g.number} chat`,
      notice: `Only Group ${g.number} and you can read this chat. They see your messages as ${instructorLabel(overview?.instructorName ?? "")}.`,
      send: (text) => transport.sendChat(text, g.groupId),
      // Your own messages read as a student's own do. Another message with no seat is still the instructor's.
      author: (m) => (m.mine ? "You" : m.seat === null ? instructorLabel(m.nickname) : m.nickname || "A player"),
      sent: () => {
        chatLoop?.stop();
        chatLoop?.start();
      },
    });
    chatHost.replaceChildren(panel.root);
    chatLoop = createPollLoop({
      transport,
      since: { groupId: g.groupId, version: 0, seq: 0, chatId: 0 },
      isActiveTurn: () => true,
      asAdmin: true,
      onUpdate: (u) => panel.add(u.chat),
      onStopped: () => panel.setClosed("This chat has closed."),
    });
    chatLoop.start();
    paint(false);
    panel.root.querySelector<HTMLInputElement>("input")?.focus();
  }

  function closeChat(): void {
    chatLoop?.stop();
    chatLoop = null;
    chatGroup = null;
    chatHost.replaceChildren();
  }

  // ---------- The reveal ----------

  const revealHost = h("div", { class: "admin-reveal" });

  function paintReveal(): void {
    const o = overview;
    if (!o || o.phase !== "revealed") {
      dropReveal();
      return void revealHost.replaceChildren();
    }
    if (reveal && reveal.attempt !== o.revealedAttempt) dropReveal();
    if (!reveal) {
      // After a reload: the reveal route answers again with the same decisions and seed.
      reveal = { attempt: o.revealedAttempt ?? o.attempt, controller: new AbortController(), data: null, run: null, failed: null };
      const mine = reveal;
      void transport.reveal().then((result) => {
        if (leaving || reveal !== mine) return;
        if (result.ok) mine.data = result.value;
        else mine.failed = roomError(result.code);
        paintReveal();
      });
    }
    const r = reveal;
    if (r.failed !== null) {
      return void revealHost.replaceChildren(
        h("div", { class: "failure", role: "alert" }, h("h3", {}, "The comparison stopped before it finished"), h("p", {}, "Run it again, and if it keeps happening, reload the page."), h("div", { class: "btn-group" }, h("button", { class: "btn btn-primary", type: "button", onclick: () => (dropReveal(), paintReveal()) }, "Run it again")), h("details", {}, h("summary", {}, "What the browser reported"), h("pre", {}, r.failed))),
      );
    }
    if (r.data && !r.run && !r.controller.signal.aborted && !revealHost.querySelector("progress")) {
      const data = r.data;
      const bar = h("progress", { max: 1, value: 0, "aria-label": "Progress" });
      const words = h("span", {}, "Running every group's call on the same line.");
      revealHost.replaceChildren(h("section", { class: "plate stack-tight" }, h("div", { class: "loading-note", role: "status" }, gear(), words), bar));
      void runReveal(data, {
        signal: r.controller.signal,
        onProgress: (done, total) => {
          bar.max = total;
          bar.value = done;
          words.textContent = `Running every group's call on the same line. ${done} of ${total} done.`;
        },
      })
        .then((run) => {
          r.run = run;
          if (!leaving && reveal === r) paintReveal();
        })
        .catch((error: unknown) => {
          if (leaving || reveal !== r) return;
          r.failed = error instanceof Error ? `${error.name}: ${error.message}` : String(error);
          paintReveal();
        });
      return;
    }
    if (r.data && r.run) {
      const headline = planHeadline(r.run.plan);
      revealHost.replaceChildren(h("section", { class: "stack admin-result", "aria-labelledby": "admin-result-h" }, h("h2", { id: "admin-result-h", class: "reveal-big" }, headline.big), h("p", { class: "lede" }, headline.under), revealTable(r.run, r.data, null)));
    }
  }

  function stopLoops(): void {
    window.clearTimeout(timer);
    timer = 0;
    closeChat();
    dropReveal();
  }

  void open();

  return {
    title: "Run a class",
    nav: null,
    root,
    footnote: ROOM_FOOTNOTE,
    destroy() {
      leaving = true;
      stopLoops();
    },
  };
}
