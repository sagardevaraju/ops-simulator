/**
 * Hand play, item 30: the player picks one of five ways to run the line and runs it on three
 * stations, round by round, in the literal order. Every outcome comes from the engine through src/board/session.ts, and Check round compares
 * the board with a clean copy played by the rules (src/board/checkRound.ts). This screen only shows
 * what the engine decided.
 *
 * Given a GroupLink (item 47, see src/ui/handPlay.ts), it plays a group's shared line, as the 3D
 * board does: moves only on the player's own stations, and every move to the shared log.
 */
import "../board/board.css";
import { checkRound, type CheckResult } from "../board/checkRound";
import { checkWords, COPY, HOLD_WORDS, MODE_COPY, outcomeWords } from "../board/copy";
import { createFloor } from "../board/floor";
import { releaseStep } from "../board/modeView";
import { HandSession, MODE_IDS, type ModeId, type Outcome, type StepKind } from "../board/session";
import { modeLesson } from "../board/summary";
import { h, svg } from "./dom";
import type { GameBoard, GroupLink } from "./handPlay";
import { tapWords } from "./phone";

type Step = { kind: StepKind; label: string; hint: string; disabled: boolean; pressed: boolean; needed: boolean };

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function crateIcon(card: boolean): SVGElement {
  const icon = svg("svg", { width: 22, height: 20, viewBox: "0 0 36 32", "aria-hidden": "true" }, svg("use", { href: "#hp-crate" }));
  if (card) icon.append(svg("use", { href: "#hp-tag", x: 16, y: 13, width: 9, height: 15 }));
  return icon;
}

export function handPlayFlatScreen(link?: GroupLink): GameBoard {
  const group = link ?? null;
  const asked = new URLSearchParams(location.search).get("mode");
  let mode: ModeId = group?.mode ?? MODE_IDS.find((m) => m === asked) ?? "conwip";
  let session = group ? new HandSession(mode, group.settings) : new HandSession(mode);
  let selected: number | null = null;
  const floor = createFloor((k) => {
    selected = selected === k ? null : k;
    draw(false);
  });
  let check: CheckResult | null = null;
  let message = "";
  let busy = false;
  let alive = true;

  // ---------- Static frame ----------

  const statRound = h("dd", { "data-stat": "round" });
  const statShipped = h("dd", { "data-stat": "shipped" });
  const statFloor = h("dd", { "data-stat": "floor" });
  const statCards = h("dd", { "data-stat": "cards" });
  const statCardsLabel = h("dt", {}, COPY.statCards);
  const checkButton = h("button", { class: "btn", type: "button", onclick: () => runCheck() }, COPY.check);
  const rewindButton = h("button", { class: "btn", type: "button", onclick: () => doRewind() }, COPY.rewind);
  const restartButton = h("button", { class: "btn btn-quiet", type: "button", hidden: group !== null, onclick: () => restart() }, COPY.restart);

  // ---------- A group's turns ----------

  /** In a group, only the active station's player moves, and only once the board has caught up. */
  const mineNow = () => !group || (group.ready() && group.stations().includes(session.active));
  const ownStation = (k: number) => !group || (group.ready() && group.stations().includes(k));

  /** Runs a move. In a group, what the engine applied goes to the shared log too. */
  function played<T>(run: () => T): T {
    if (!group) return run();
    const from = session.game;
    session.recorder = [];
    try {
      return run();
    } finally {
      const sent = session.recorder;
      session.recorder = null;
      if (sent.length > 0) group.sent(sent, from);
    }
  }

  const turnPlate = h("section", { class: "plate stack", "aria-labelledby": "hp-turn-h" });
  const messageLine = h("p", { class: "hp-message", role: "status", "aria-live": "polite" });
  const checkResult = h("div", { "aria-live": "polite" });
  const tally = h("div", { class: "stack-tight" });
  const nameplate = h("span", { class: "nameplate" });
  const lede = h("div", { class: "stack-tight" });
  const rules = h("ol", { class: "hp-rules muted" });
  const plan = h("div", { class: "hp-plan", "data-plan": "", hidden: true });
  const key = h("div", { class: "hp-key" });
  const more = h("div", { class: "stack-tight" });
  // The one place a machine is taken down: this panel, for the machine picked on the floor.
  const holdText = h("p", { class: "small muted", "data-machine-panel": "" });
  const holdButton = h("button", { class: "btn", type: "button", "data-hold-toggle": "", hidden: true, onclick: () => selected !== null && toggleHold(selected) });

  function seg(name: string, label: string, options: number[], current: number, words: (n: number) => string, set: (n: number) => void): HTMLElement {
    return h(
      "fieldset",
      {},
      h("legend", {}, label),
      h(
        "div",
        { class: "seg seg-sm", role: "radiogroup", "aria-label": label },
        options.map((n) => h("label", {}, h("input", { type: "radio", name, value: n, checked: n === current, onchange: () => set(n) }), words(n))),
      ),
    );
  }

  const root = h(
    "div",
    { class: "stack-loose hand-play" },
    h(
      "header",
      { class: "stack-tight page-head" },
      nameplate,
      h("h1", { tabindex: "-1" }, COPY.title),
      // A group's way to run the line is the instructor's pick, so the picker stays out of it.
      group ? null : h("div", { class: "hp-modes hp-break-row" }, seg("hp-mode", "Pick how to run the line", MODE_IDS.map((_, i) => i), MODE_IDS.indexOf(mode), (i) => MODE_COPY[MODE_IDS[i]!].name, (i) => switchMode(MODE_IDS[i]!))),
      lede,
      h("details", {}, h("summary", {}, "How this way works, and the rules for each turn"), more, h("p", { class: "muted" }, COPY.howTurns), rules),
    ),
    h(
      "section",
      { class: "plate hp-floor-plate", "aria-label": COPY.boardTitle },
      h(
        "div",
        { class: "hp-bar" },
        h(
          "dl",
          { class: "hp-stats" },
          h("div", {}, h("dt", {}, COPY.statRound), statRound),
          h("div", {}, h("dt", {}, COPY.statShipped), statShipped),
          h("div", {}, h("dt", {}, COPY.statFloor), statFloor),
          h("div", {}, statCardsLabel, statCards),
        ),
        h("div", { class: "btn-group" }, checkButton, rewindButton, restartButton),
      ),
      plan,
      h("div", { class: "floor-scroll" }, floor.root),
      key,
    ),
    h(
      "div",
      { class: "hp-grid" },
      turnPlate,
      h(
        "div",
        { class: "hp-side" },
        group?.side ?? null,
        h("section", { class: "plate-sunken stack-tight", "aria-labelledby": "hp-check-h" }, h("h2", { id: "hp-check-h" }, COPY.checkHeading), h("p", { class: "small muted" }, COPY.checkIntro), checkResult),
        h("section", { class: "plate-sunken stack-tight", "aria-labelledby": "hp-break-h", "aria-live": "polite" }, h("h2", { id: "hp-break-h" }, HOLD_WORDS.heading), holdText, holdButton),
        h("section", { class: "plate-sunken stack-tight", "aria-labelledby": "hp-tally-h" }, h("h2", { id: "hp-tally-h" }, COPY.tallyHeading), tally),
      ),
    ),
  );

  // ---------- Drawing ----------

  function steps(): Step[] {
    const k = session.active;
    const pressed = session.pressed;
    const machineFull = (session.state.zones[`machine.${k}`]?.length ?? 0) > 0;
    const transfer = session.hasTransfer();
    const releases = k === 1 ? session.ruleReleaseCount() : 0;
    // "needed" comes from the engine: each is asked what the rule would do from this board.
    const list: Step[] = [
      {
        kind: "finish",
        label: COPY.stepFinish,
        hint: session.tried(k) ? COPY.finishTried : !machineFull ? COPY.finishEmpty : session.isDown(k) ? `Station ${k} is down, so it can't finish anything this round.` : COPY.stepFinishHint,
        disabled: false,
        pressed: pressed.has("finish"),
        needed: session.finishDue(),
      },
      {
        kind: "start",
        label: COPY.stepStart,
        hint: !session.stepOpen("start")
          ? "That step has passed this turn. The rules don't go back to it."
          : session.startWouldMove()
            ? COPY.stepStartHint
            : machineFull
              ? session.canFinish() && !session.isDown(k)
                ? COPY.startAfterFinish
                : COPY.startBusy
              : (session.state.zones[`inbound.${k}`]?.length ?? 0) > 0 && session.hasCards
                ? mode === "kanban2"
                  ? "A job is waiting, but no pink card is free, so it can't start."
                  : mode === "kanban1"
                    ? `A job is waiting, but none of Station ${k}'s own cards is free, so it can't start.`
                    : COPY.startNothing
                : COPY.startNothing,
        disabled: false,
        pressed: pressed.has("start"),
        needed: session.startWouldMove() && session.stepOpen("start"),
      },
      mode === "kanban2" && k > 1
        ? { kind: "transfer", label: k === 3 ? "Fetch and ship" : "Fetch finished work", hint: transfer ? (k === 3 ? "Fetch from Station 2 with your blue cards, and ship what's finished." : "Fetch finished jobs from Station 1 with your blue cards.") : "Nothing to fetch or ship right now.", disabled: !transfer, pressed: pressed.has("transfer"), needed: transfer && session.stepOpen("transfer") }
        : k === 3
          ? { kind: "transfer", label: COPY.stepShip, hint: transfer ? (mode === "conwip" ? COPY.stepShipHint : "Send them out the door.") : COPY.shipNothing, disabled: !transfer, pressed: pressed.has("transfer"), needed: transfer && session.stepOpen("transfer") }
          : { kind: "transfer", label: COPY.stepPass, hint: transfer ? COPY.passSomething : mode === "kanban2" ? "Station 2 fetches your finished jobs on its own turn." : COPY.stepPassHint, disabled: !transfer, pressed: pressed.has("transfer"), needed: transfer && session.stepOpen("transfer") },
    ];
    if (k === 1) {
      const r = releaseStep(session);
      const hint =
        r.wrong
          ? "More came in than the rules allow. Check round will say where."
          : releases > 0
            ? session.hasCards
              ? COPY.stepReleaseHint(session.freeCards)
              : `The plan says ${releases === 1 ? "1 more job" : `${releases} more jobs`} this round.`
            : session.hasCards
              ? COPY.releaseNone
              : "The plan brings in nothing more this round.";
      list.push({ kind: "release", label: COPY.stepRelease, hint, disabled: false, pressed: pressed.has("release"), needed: releases > 0 });
    }
    return list;
  }

  function drawTurn(): void {
    const k = session.active;
    if (group && !mineNow()) {
      // A teammate's turn: who is playing. The steps are theirs to follow.
      const who = group.runner(k);
      turnPlate.replaceChildren(
        h("div", { class: "hp-turn-head" }, h("h2", { id: "hp-turn-h" }, COPY.turnHeading(k)), h("span", { class: "nameplate" }, COPY.turnSub(session.round))),
        h("p", { class: "lede", "data-turn-who": "" }, !group.ready() ? "Loading your group's moves so far." : who ? `${who} is playing Station ${k}. Watch the floor.` : `Nobody runs Station ${k} right now. A teammate can join with your group code, or ask your instructor.`),
        // Empty, the line would say it is this player's move, so it shows only with news in it.
        ...(message ? [messageLine] : []),
      );
      return;
    }
    const list = steps();
    // The next step in the literal order is the first one the rules still call for. Every step stays
    // pressable, as at the table, so a player can still go wrong and find it with Check round.
    const next = list.findIndex((s) => s.needed);
    const items = list.map((s, i) =>
      h(
        "li",
        { class: `hp-step${i === next ? " is-next" : ""}${s.pressed ? " is-pressed" : ""}` },
        h("span", { class: "hp-step-num", "aria-hidden": "true" }, String(i + 1)),
        h(
          "button",
          { class: i === next ? "btn btn-primary" : "btn", type: "button", disabled: s.disabled || busy, "data-step": s.kind, onclick: () => act(() => stepAction(s.kind)) },
          s.label,
        ),
        h("span", { class: "hp-step-hint" }, s.hint),
      ),
    );
    const done = h("button", { class: next < 0 ? "btn btn-primary btn-lg" : "btn btn-lg", type: "button", "data-step": "done", disabled: busy, onclick: () => act(() => session.endTurn()) }, COPY.done(k));
    turnPlate.replaceChildren(
      h("div", { class: "hp-turn-head" }, h("h2", { id: "hp-turn-h" }, COPY.turnHeading(k)), h("span", { class: "nameplate" }, COPY.turnSub(session.round))),
      h("ol", { class: "hp-steps", "aria-label": `Steps for Station ${k}, in order` }, items),
      messageLine,
      h(
        "div",
        { class: "hp-turn-foot" },
        done,
        h(
          "div",
          { class: "btn-group" },
          // In a group only a player who runs every station has the game play for them.
          group && group.stations().length < 3 ? null : h("button", { class: "btn btn-quiet", type: "button", disabled: busy, onclick: () => autoPlay("turn") }, COPY.playTurn),
          group && group.stations().length < 3 ? null : h("button", { class: "btn", type: "button", disabled: busy, "data-auto": "round", onclick: () => autoPlay("round") }, busy ? COPY.playing : COPY.playRound),
        ),
      ),
    );
  }

  function drawCheck(): void {
    if (!check) {
      checkResult.replaceChildren();
      return;
    }
    const words = checkWords(check);
    const lamp = words.tone === "good" ? "andon-run" : words.tone === "todo" ? "andon-amber" : "andon-down";
    checkResult.replaceChildren(
      h(
        "div",
        { class: `hp-check-result is-${words.tone}`, "data-check": words.tone },
        h("h3", {}, h("span", { class: `andon ${lamp}`, "aria-hidden": "true" }), words.heading),
        h("p", {}, words.body),
        words.rule ? h("p", { class: "hp-rule" }, h("strong", {}, "The rule: "), words.rule) : null,
        check.kind === "mistake" ? h("p", { class: "hp-rule" }, `It's ringed on the board. Rewind to fix it, or play on and see what happens.`) : null,
      ),
    );
  }

  function drawTally(): void {
    const rounds = session.rounds;
    if (rounds.length === 0) {
      tally.replaceChildren(h("p", { class: "small muted" }, COPY.tallyEmpty));
      return;
    }
    const shown = rounds.slice(-14);
    const top = Math.max(8, ...shown.map((r) => r.shipped));
    const bars = h(
      "ol",
      { class: "hp-tally", "aria-label": "Jobs shipped by the end of each round" },
      shown.map((r) => h("li", { "aria-label": `Round ${r.round}: ${r.shipped} shipped` }, h("span", { class: "val" }, String(r.shipped)), h("span", { class: "bar", style: `height: ${(r.shipped / top) * 82}%` }))),
    );
    const axis = h("ol", { class: "hp-tally-axis", "aria-hidden": "true" }, shown.map((r) => h("li", {}, String(r.round))));
    tally.replaceChildren(...[bars, axis, h("p", { class: "small muted" }, "Round"), observation()].filter((n): n is HTMLElement => n !== null));
  }

  /** A plain observation about the player's own game so far, never a claim beyond it. */
  function observation(): HTMLElement | null {
    const rounds = session.rounds;
    if (rounds.length < 5) return null;
    const perRound = rounds.map((r, i) => r.shipped - (i === 0 ? 0 : rounds[i - 1]!.shipped));
    const last = perRound.slice(-4);
    const steady = last.every((n) => n === last[0]);
    const most = Math.max(...rounds.map((r) => r.wip));
    const lines: string[] = [];
    if (steady) lines.push(`For the last 4 rounds your line shipped ${last[0] === 1 ? "1 job" : `${last[0]} jobs`} every round.`);
    lines.push(`The floor has never held more than ${most} jobs at the end of a round.`);
    if (mode === "conwip" && most <= session.totalCards) lines.push(`That's the cards at work. With ${session.totalCards} cards and a card on every job, the floor can't hold more.`);
    // The mode's own lesson once the level's rounds are played, read off this game's board.
    if (rounds.length >= MODE_COPY[mode].rounds) lines.push(...modeLesson(session, rounds.slice(0, MODE_COPY[mode].rounds)));
    return h("p", { class: "hp-observe" }, lines.join(" "));
  }

  function draw(animate = true): void {
    const s = session.state;
    statRound.textContent = String(session.round);
    statShipped.replaceChildren(String(s.shipped), h("span", { class: "unit" }, s.shipped === 1 ? " job" : " jobs"));
    statFloor.replaceChildren(String(s.nextJobId - 1 - s.shipped), h("span", { class: "unit" }, " jobs"));
    statCards.replaceChildren(...(session.hasCards ? [String(session.freeCards), h("span", { class: "unit" }, ` of ${session.releaseCards}`)] : [mode === "mrp" ? String(session.planFor(session.round)) : "1", h("span", { class: "unit" }, " planned")]));
    statCardsLabel.textContent = mode === "kanban1" ? "Free raw cards" : mode === "kanban2" ? "Free blue cards" : session.hasCards ? COPY.statCards : "New jobs this round";
    rewindButton.disabled = busy || !session.canRewind() || (group !== null && !group.ready());
    rewindButton.textContent = session.canRewind() ? COPY.rewind : COPY.rewindNothing;
    checkButton.disabled = busy;
    restartButton.disabled = busy;
    holdButton.hidden = selected === null;
    if (selected === null) holdText.textContent = tapWords(`${HOLD_WORDS.intro} Click a machine on the floor to pick it.`);
    else {
      const k = selected;
      const status = session.holdStatus(k);
      holdText.textContent = `Station ${k}: ${status === "held" ? "down until you bring it back up." : status === "goingDown" ? "goes down at the start of next round." : status === "comingUp" ? "down now, back up at the start of next round." : "running."}`;
      holdButton.textContent = status === "up" ? HOLD_WORDS.takeDown : status === "goingDown" ? HOLD_WORDS.cancel : status === "held" ? HOLD_WORDS.bringUp : HOLD_WORDS.comingUp;
      holdButton.dataset.status = status;
      holdButton.disabled = busy || status === "comingUp" || !ownStation(k);
      if (group && !ownStation(k)) holdText.textContent += ` Only ${group.runner(k) ?? "its player"} can take it down or bring it up.`;
    }
    nameplate.textContent = group ? `Group hand play, ${MODE_COPY[mode].name}` : `Hand play, ${MODE_COPY[mode].name}`;
    // One line up top, so the turn panel stays near the floor. The rest waits behind the disclosure.
    lede.replaceChildren(h("p", { class: "lede" }, MODE_COPY[mode].intro[0]!));
    more.replaceChildren(...MODE_COPY[mode].intro.slice(1).map((line) => h("p", {}, tapWords(line))));
    const kanban = (look: string, color: string, words: string) => {
      const mark = svg("text", { x: 6, y: 12.5, "text-anchor": "middle", fill: "#fff", "font-size": 10, "font-weight": 900 });
      mark.textContent = look;
      return h("span", {}, svg("svg", { width: 12, height: 17, viewBox: "0 0 12 17", "aria-hidden": "true" }, svg("rect", { x: 0.6, y: 0.6, width: 10.8, height: 15.8, rx: 2, fill: color, stroke: "#fff" }), mark), words);
    };
    key.replaceChildren(
      ...(mode === "conwip" ? [h("span", {}, crateIcon(true), "a job with its card"), h("span", {}, crateIcon(false), "a job with no card")] : [h("span", {}, crateIcon(false), "a job")]),
      ...(mode === "kanban1" ? [kanban("2", "var(--card-stock)", "a card, with the station that owns it"), kanban("R", "var(--card-stock)", "a raw card")] : []),
      ...(mode === "kanban2" ? [kanban("P", "#e86fb8", "a production card"), kanban("M", "var(--card-stock)", "a move card")] : []),
      h("span", { class: "andon andon-run" }, "working"),
      h("span", { class: "andon andon-amber" }, "waiting for work"),
      h("span", { class: "andon andon-down" }, "down"),
    );
    rules.replaceChildren(...MODE_COPY[mode].rules.map((line) => h("li", {}, line)));
    plan.hidden = mode !== "mrp";
    if (mode === "mrp") plan.replaceChildren(h("span", { class: "small muted" }, "Plan, jobs by round:"), ...Array.from({ length: 8 }, (_, i) => h("span", { class: i + 1 === session.round ? "is-now" : "" }, String(session.planFor(i + 1)))));
    const params = session.settings.params;
    const focus = check && (check.kind === "mistake" || check.kind === "stillToDo") ? { zone: check.first.zone, tone: check.kind === "mistake" ? ("wrong" as const) : ("todo" as const) } : null;
    floor.render({
      state: s,
      active: session.active,
      down: (k) => session.isDown(k),
      downLeft: (k) => session.downLeft(k),
      pending: (k) => session.pendingDown(k),
      hold: (k) => session.holdStatus(k),
      totalCards: session.totalCards,
      releaseBox: session.module.releaseBox,
      releaseCards: session.releaseCards,
      cardLane: mode === "conwip",
      plan: mode === "mrp" ? `The plan brings in ${session.planFor(session.round)} this round` : mode === "push" ? "One new job comes in every round" : undefined,
      stationBoxes: (k) => {
        if (mode === "kanban1" && Array.isArray(params.cards)) return [{ look: "K", free: session.boxCards(`box.K.${k}`), of: params.cards[k]! }];
        if (mode === "kanban2" && Array.isArray(params.production) && Array.isArray(params.move)) {
          const out: { look: "K" | "P" | "M"; free: number; of: number }[] = [{ look: "P", free: session.boxCards(`box.P.${k}`), of: params.production[k - 1]! }];
          if (k > 1) out.push({ look: "M", free: session.boxCards(`box.M.${k}`), of: params.move[k - 1]! });
          return out;
        }
        return [];
      },
      focus,
      selected,
      animate,
    });
    followActive();
    root.dataset.round = String(session.round);
    root.dataset.active = String(session.active);
    root.dataset.mode = mode;
    messageLine.textContent = message;
    drawTurn();
    drawCheck();
    drawTally();
  }

  /** On a phone the floor scrolls sideways, so it brings the station whose turn it is into view. */
  let shownActive = 0;
  function followActive(): void {
    // The first draw comes before the page is on screen, so it waits a frame to measure.
    requestAnimationFrame(() => {
      if (alive) centreActive();
    });
  }
  function centreActive(): void {
    const scroller = root.querySelector<HTMLElement>(".floor-scroll");
    const station = floor.root.querySelector<SVGGElement>(`[data-station="${session.active}"]`);
    if (!scroller || !station || !scroller.isConnected || scroller.scrollWidth <= scroller.clientWidth + 1 || shownActive === session.active) return;
    shownActive = session.active;
    const box = station.getBoundingClientRect();
    const view = scroller.getBoundingClientRect();
    scroller.scrollTo({ left: scroller.scrollLeft + box.left + box.width / 2 - (view.left + view.width / 2), behavior: reduced() ? "auto" : "smooth" });
  }

  // ---------- Actions ----------

  function stepAction(kind: StepKind): Outcome {
    if (kind === "finish") return session.finish();
    if (kind === "start") return session.start();
    if (kind === "transfer") return session.transfer();
    return session.releaseOne();
  }

  function act(run: () => Outcome, animate = true): void {
    if (busy) return;
    if (!mineNow()) return;
    perform(run, animate);
  }

  function perform(run: () => Outcome, animate = true): void {
    try {
      message = outcomeWords(played(run), mode);
    } catch (error) {
      message = "That move didn't go through. The board is as it was before you pressed it.";
      console.warn(error);
    }
    check = null;
    draw(animate);
  }

  function runCheck(): void {
    check = checkRound(session.module, session.settings, session.turnEnds, session.presses, session.state, session.active);
    draw(false);
  }

  function doRewind(): void {
    if (busy || !session.canRewind() || (group && !group.ready())) return;
    perform(() => session.rewind(), false);
  }

  function restart(): void {
    if (busy) return;
    session = new HandSession(mode);
    message = "Fresh start. Round 1, Station 3 goes first.";
    check = null;
    draw(false);
  }

  function switchMode(next: ModeId): void {
    if (busy || next === mode) return;
    mode = next;
    session = new HandSession(mode);
    message = `${MODE_COPY[mode].name}. ${MODE_COPY[mode].start} Round 1, Station 3 goes first.`;
    check = null;
    draw(false);
  }

  function toggleHold(k: number): void {
    const status = session.holdStatus(k);
    if (status === "comingUp" || !ownStation(k) || busy) return;
    // A machine is its station's to take down, on any turn. In a group the hold is signed by the station, as on the 3D board.
    if (group) session.holder = k;
    perform(() => (status === "up" ? session.hold(k) : session.release(k)), false);
  }

  async function autoPlay(scope: "turn" | "round"): Promise<void> {
    if (busy || (group && group.stations().length < 3) || !mineNow()) return;
    busy = true;
    check = null;
    const round = session.round;
    const station = session.active;
    const pause = reduced() ? 160 : 460;
    draw(false);
    try {
      // In a group the loop stops when the board is rebuilt from the log, or the turn is no longer this player's.
      const playing = session;
      for (let guard = 0; guard < 60 && alive && session === playing && mineNow(); guard++) {
        const outcome = played(() => session.autoStep());
        message = outcomeWords(outcome, mode);
        draw(true);
        const over = scope === "turn" ? session.active !== station || session.round !== round : session.round !== round;
        if (over) break;
        await sleep(pause);
      }
    } catch (error) {
      message = "The line stopped partway. Everything up to here still stands.";
      console.warn(error);
    }
    busy = false;
    if (alive) draw(false);
  }

  draw(false);
  return {
    title: "Hand play",
    nav: null,
    root,
    get session() {
      return session;
    },
    show(next, animate) {
      session = next;
      check = null;
      draw(animate);
    },
    notify(text) {
      message = text;
      messageLine.textContent = text;
    },
    refresh() {
      draw(false);
    },
    destroy() {
      alive = false;
      floor.destroy();
    },
  };
}
