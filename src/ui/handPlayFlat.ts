/**
 * Hand play, item 30: the player runs CONWIP on three stations, round by round, in the literal
 * order. Every outcome comes from the engine through src/board/session.ts, and Check round compares
 * the board with a clean copy played by the rules (src/board/checkRound.ts). This screen only shows
 * what the engine decided.
 */
import "../board/board.css";
import { checkRound, type CheckResult } from "../board/checkRound";
import { checkWords, COPY, outcomeWords } from "../board/copy";
import { createFloor } from "../board/floor";
import { HandSession, type Outcome, type StepKind } from "../board/session";
import { h, svg } from "./dom";
import type { Screen } from "./screen";

type Step = { kind: StepKind; label: string; hint: string; disabled: boolean; pressed: boolean; needed: boolean };

const sleep = (ms: number) => new Promise<void>((resolve) => window.setTimeout(resolve, ms));
const reduced = () => window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function crateIcon(card: boolean): SVGElement {
  const icon = svg("svg", { width: 22, height: 20, viewBox: "0 0 36 32", "aria-hidden": "true" }, svg("use", { href: "#hp-crate" }));
  if (card) icon.append(svg("use", { href: "#hp-tag", x: 16, y: 13, width: 9, height: 15 }));
  return icon;
}

export function handPlayFlatScreen(): Screen {
  let session = new HandSession();
  const floor = createFloor();
  let check: CheckResult | null = null;
  let message = "";
  let busy = false;
  let alive = true;
  let breakStation = 2;
  let breakRounds = 1;

  // ---------- Static frame ----------

  const statRound = h("dd", { "data-stat": "round" });
  const statShipped = h("dd", { "data-stat": "shipped" });
  const statFloor = h("dd", { "data-stat": "floor" });
  const statCards = h("dd", { "data-stat": "cards" });
  const checkButton = h("button", { class: "btn", type: "button", onclick: () => runCheck() }, COPY.check);
  const rewindButton = h("button", { class: "btn", type: "button", onclick: () => doRewind() }, COPY.rewind);
  const restartButton = h("button", { class: "btn btn-quiet", type: "button", onclick: () => restart() }, COPY.restart);

  const turnPlate = h("section", { class: "plate stack", "aria-labelledby": "hp-turn-h" });
  const messageLine = h("p", { class: "hp-message", role: "status", "aria-live": "polite" });
  const checkResult = h("div", { "aria-live": "polite" });
  const tally = h("div", { class: "stack-tight" });
  const breakButton = h("button", { class: "btn", type: "button", onclick: () => doBreak() }, COPY.breakButton);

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
      h("span", { class: "nameplate" }, COPY.nameplate),
      h("h1", { tabindex: "-1" }, COPY.title),
      h("p", { class: "lede" }, COPY.lede),
      h("p", { class: "muted" }, COPY.howTurns),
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
          h("div", {}, h("dt", {}, COPY.statCards), statCards),
        ),
        h("div", { class: "btn-group" }, checkButton, rewindButton, restartButton),
      ),
      h("div", { class: "floor-scroll" }, floor.root),
      h(
        "div",
        { class: "hp-key" },
        h("span", {}, crateIcon(true), "a job with its card"),
        h("span", {}, crateIcon(false), "a job with no card"),
        h("span", { class: "andon andon-run" }, "working"),
        h("span", { class: "andon andon-amber" }, "waiting for work"),
        h("span", { class: "andon andon-down" }, "broken down"),
      ),
    ),
    h(
      "div",
      { class: "hp-grid" },
      turnPlate,
      h(
        "div",
        { class: "hp-side" },
        h("section", { class: "plate-sunken stack-tight", "aria-labelledby": "hp-check-h" }, h("h2", { id: "hp-check-h" }, COPY.checkHeading), h("p", { class: "small muted" }, COPY.checkIntro), checkResult),
        h(
          "section",
          { class: "plate-sunken stack-tight", "aria-labelledby": "hp-break-h" },
          h("h2", { id: "hp-break-h" }, COPY.breakHeading),
          h("p", { class: "small muted" }, COPY.breakIntro),
          h(
            "div",
            { class: "hp-break-row" },
            seg("hp-break-station", COPY.breakStation, [1, 2, 3], breakStation, (n) => `Station ${n}`, (n) => (breakStation = n)),
            seg("hp-break-rounds", COPY.breakRounds, [1, 2], breakRounds, (n) => (n === 1 ? "1 round" : `${n} rounds`), (n) => (breakRounds = n)),
            breakButton,
          ),
        ),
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
        hint: session.tried(k) ? COPY.finishTried : machineFull ? COPY.stepFinishHint : COPY.finishEmpty,
        disabled: false,
        pressed: pressed.has("finish"),
        needed: session.canFinish(),
      },
      {
        kind: "start",
        label: COPY.stepStart,
        hint: session.startWouldMove() ? COPY.stepStartHint : machineFull ? (session.canFinish() ? COPY.startAfterFinish : COPY.startBusy) : COPY.startNothing,
        disabled: false,
        pressed: pressed.has("start"),
        needed: session.startWouldMove(),
      },
      k === 3
        ? { kind: "transfer", label: COPY.stepShip, hint: transfer ? COPY.stepShipHint : COPY.shipNothing, disabled: !transfer, pressed: pressed.has("transfer"), needed: transfer }
        : { kind: "transfer", label: COPY.stepPass, hint: transfer ? COPY.passSomething : COPY.stepPassHint, disabled: !transfer, pressed: pressed.has("transfer"), needed: transfer },
    ];
    if (k === 1) list.push({ kind: "release", label: COPY.stepRelease, hint: releases > 0 ? COPY.stepReleaseHint(session.freeCards) : COPY.releaseNone, disabled: false, pressed: pressed.has("release"), needed: releases > 0 });
    return list;
  }

  function drawTurn(): void {
    const k = session.active;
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
          h("button", { class: "btn btn-quiet", type: "button", disabled: busy, onclick: () => autoPlay("turn") }, COPY.playTurn),
          h("button", { class: "btn", type: "button", disabled: busy, "data-auto": "round", onclick: () => autoPlay("round") }, busy ? COPY.playing : COPY.playRound),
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
    if (most <= session.totalCards) lines.push(`That's the cards at work. With ${session.totalCards} cards and a card on every job, the floor can't hold more.`);
    return h("p", { class: "hp-observe" }, lines.join(" "));
  }

  function draw(animate = true): void {
    const s = session.state;
    statRound.textContent = String(session.round);
    statShipped.replaceChildren(String(s.shipped), h("span", { class: "unit" }, s.shipped === 1 ? " job" : " jobs"));
    statFloor.replaceChildren(String(s.nextJobId - 1 - s.shipped), h("span", { class: "unit" }, " jobs"));
    statCards.replaceChildren(String(session.freeCards), h("span", { class: "unit" }, ` of ${session.totalCards}`));
    rewindButton.disabled = busy || !session.canRewind();
    rewindButton.textContent = session.canRewind() ? COPY.rewind : COPY.rewindNothing;
    checkButton.disabled = busy;
    restartButton.disabled = busy;
    breakButton.disabled = busy;
    const focus = check && (check.kind === "mistake" || check.kind === "stillToDo") ? { zone: check.first.zone, tone: check.kind === "mistake" ? ("wrong" as const) : ("todo" as const) } : null;
    floor.render({
      state: s,
      active: session.active,
      down: (k) => session.isDown(k),
      downLeft: (k) => session.downLeft(k),
      pending: (k) => session.pendingDown(k),
      totalCards: session.totalCards,
      focus,
      animate,
    });
    root.dataset.round = String(session.round);
    root.dataset.active = String(session.active);
    messageLine.textContent = message;
    drawTurn();
    drawCheck();
    drawTally();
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
    perform(run, animate);
  }

  function perform(run: () => Outcome, animate = true): void {
    try {
      message = outcomeWords(run());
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
    if (busy || !session.canRewind()) return;
    perform(() => session.rewind(), false);
  }

  function restart(): void {
    if (busy) return;
    session = new HandSession();
    message = "Fresh start. Round 1, Station 3 goes first.";
    check = null;
    draw(false);
  }

  function doBreak(): void {
    act(() => session.breakdown(breakStation, breakRounds), false);
  }

  async function autoPlay(scope: "turn" | "round"): Promise<void> {
    if (busy) return;
    busy = true;
    check = null;
    const round = session.round;
    const station = session.active;
    const pause = reduced() ? 160 : 460;
    draw(false);
    try {
      for (let guard = 0; guard < 60 && alive; guard++) {
        const outcome = session.autoStep();
        message = outcomeWords(outcome);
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
    destroy() {
      alive = false;
      floor.destroy();
    },
  };
}
