/**
 * One hand played game in any of the five modes, item 30. Every outcome comes from the engine:
 * finish, start and release go through applyAction in src/core/replay.ts, and the hand off step runs
 * the module's own transfer hook through the engine, then records the result as the free moves the
 * log allows. This file never decides a rule. It only keeps the player's board at the end of each
 * turn, so Check round (src/board/checkRound.ts) can compare it with a clean copy.
 */
import { HOLD_RELEASE, holdPress, isDown, noEmit, summarize, transferStation } from "../core/engine";
import { EngineError } from "../core/errors";
import { PLANT_VERSION, PPM } from "../core/plant";
import { applyAction, hashState, startHandGame, type HandGame } from "../core/replay";
import { plainStation } from "../core/scenario";
import type { ActionBody, CardRef, Module, MoveAction, Params, RuleEvent, RunSettings, State, Summary } from "../core/types";
import { conwip, kanban1, kanban2, mrp, push } from "../methods";

/** The five ways to run the line in hand play, by module id. */
export type ModeId = "push" | "conwip" | "kanban1" | "kanban2" | "mrp";
export const MODE_IDS: readonly ModeId[] = ["push", "conwip", "kanban1", "kanban2", "mrp"];

const MODULES: Record<ModeId, Module> = { push, conwip, kanban1, kanban2, mrp };

/** Each module's slide values, which the validator requires for hand play. */
function slideParams(module: Module): Params {
  const params: Record<string, number | number[]> = {};
  for (const spec of module.params) params[spec.id] = spec.slide;
  return params;
}

export function modeModule(mode: ModeId): Module {
  return MODULES[mode];
}

export type StepKind = "finish" | "start" | "transfer" | "release";

/** A station's steps in the literal order of slides 28, 31, 34 and 37. */
const STEP_ORDER: readonly StepKind[] = ["finish", "start", "transfer", "release"];

export type Outcome =
  | { kind: "finished"; station: number; to: string }
  | { kind: "missed"; station: number }
  | { kind: "down"; station: number }
  | { kind: "empty"; station: number }
  | { kind: "alreadyTried"; station: number }
  | { kind: "started"; station: number }
  | { kind: "busy"; station: number }
  | { kind: "nothingWaiting"; station: number }
  | { kind: "shipped"; station: number; count: number; cards: number; collected: number }
  | { kind: "collected"; station: number; count: number }
  | { kind: "nothingToPass"; station: number }
  | { kind: "released"; withCard: boolean; freeLeft: number }
  | { kind: "turnOver"; from: number; next: number; round: number }
  | { kind: "roundOver"; round: number; shippedThisRound: number }
  | { kind: "breakdownSet"; station: number; rounds: number }
  | { kind: "holdSet"; station: number }
  | { kind: "holdReleased"; station: number; cancelled: boolean }
  | { kind: "rewound"; toRound: number };

/**
 * A breakdown press or a hold, by the turn it was made in. Check round makes the same ones on its
 * clean copy, since a chosen breakdown is not a mistake.
 */
export type Press = { turn: number; station: number; rounds: number } | { turn: number; station: number; down: boolean; by: number };

/** Where a station's hold stands: up, going down next round, held, or coming back up next round. */
export type HoldStatus = "up" | "goingDown" | "held" | "comingUp";

/** The holder in a solo game. A group game uses the seat number. */
export const SOLO_HOLDER = 1;

/** The tutorial plant: three stations at capacity 1, no random breakdowns, the slide start at the slide's settings. */
export function handSettings(seed = 1, mode: ModeId = "conwip"): RunSettings {
  return {
    plantVersion: PLANT_VERSION,
    seed,
    attempt: 0,
    replication: 0,
    stations: [plainStation(PPM), plainStation(PPM), plainStation(PPM)],
    breakdownWindows: [],
    orders: { pattern: "none", ratePpm: 0 },
    releasePacing: "even",
    lineLength: 3,
    handOff: "literal",
    mode: "slide",
    params: slideParams(MODULES[mode]),
    planCapacityPpm: PPM,
    planErrorPpm: null,
  };
}

/** The index of a turn: round 1 Station 3 is 0, then Station 2, Station 1, round 2 Station 3, and so on. */
export function turnIndex(round: number, station: number): number {
  return (round - 1) * 3 + (3 - station);
}

export function turnOf(index: number): { round: number; station: number } {
  return { round: Math.floor(index / 3) + 1, station: 3 - (index % 3) };
}

export class HandSession {
  readonly mode: ModeId;
  readonly module: Module;
  readonly settings: RunSettings;
  game: HandGame;
  /** The player's board at the end of each finished turn, by turn index. */
  turnEnds: State[] = [];
  presses: Press[] = [];
  /** Steps pressed in the active turn. Used only to point at the next step in the literal order. */
  pressed = new Set<StepKind>();
  /** Rule events from the last action, for the board's words. */
  lastEvents: RuleEvent[] = [];
  /** Who signs a hold: SOLO_HOLDER alone, the player's seat in a group game. */
  holder = SOLO_HOLDER;
  /** When set, every action the engine applies is added here too, so a group game can send it. */
  recorder: ActionBody[] | null = null;

  constructor(mode: ModeId = "conwip", settings: RunSettings = handSettings(1, mode)) {
    this.mode = mode;
    this.module = MODULES[mode];
    this.settings = settings;
    this.game = startHandGame(this.module, settings);
  }

  get state(): State {
    return this.game.state;
  }

  get round(): number {
    return this.game.state.round;
  }

  get active(): number {
    return this.game.active;
  }

  get turn(): number {
    return turnIndex(this.round, this.active);
  }

  /** Every card in the game, 0 for a mode with no cards. */
  get totalCards(): number {
    let total = 0;
    for (const spec of this.module.params) {
      if (spec.unit !== "cards") continue;
      const value = this.settings.params[spec.id];
      total += Array.isArray(value) ? value.reduce((sum, n) => sum + n, 0) : (value ?? 0);
    }
    return total;
  }

  /** The cards in the loop that brings new jobs in: CONWIP's cards, the raw cards, or Station 1's move cards. */
  get releaseCards(): number {
    if (this.mode === "conwip") return this.totalCards;
    const loop = this.mode === "kanban1" ? this.settings.params.cards : this.mode === "kanban2" ? this.settings.params.move : null;
    return Array.isArray(loop) ? loop[0]! : 0;
  }

  /** Free cards in the release box, the cards Station 1 brings new jobs in with. */
  get freeCards(): number {
    return this.module.releaseBox ? this.state.boxes[this.module.releaseBox] ?? 0 : 0;
  }

  /** Free cards in a box, 0 when the mode has no such box. */
  boxCards(box: string): number {
    return this.state.boxes[box] ?? 0;
  }

  /** MRP's planned release for a round, 0 after the plan ends and in every other mode. */
  planFor(round: number): number {
    if (this.mode !== "mrp") return 0;
    const plan = this.settings.params.schedule;
    return Array.isArray(plan) ? (plan[round - 1] ?? 0) : 0;
  }

  /** Shipped and jobs on the floor at the end of each finished round. */
  get rounds(): Summary[] {
    const out: Summary[] = [];
    for (let i = 2; i < this.turnEnds.length; i += 3) out.push(summarize(this.turnEnds[i]!));
    return out;
  }

  /**
   * Whether a step is still open this turn in the literal order finish, start, hand off, release.
   * Once the player has taken a later step, an earlier one has passed: the rules do not go back to
   * it, even if the board now allows it (a card freed by shipping cannot start a job this turn).
   */
  stepOpen(kind: StepKind): boolean {
    let furthest = -1;
    for (const k of this.pressed) furthest = Math.max(furthest, STEP_ORDER.indexOf(k));
    return STEP_ORDER.indexOf(kind) >= furthest || this.missed.get(kind) === true;
  }

  /**
   * Earlier steps skipped when the player moved on, and whether the rules called for them then. A step
   * the rules could take at that moment stays due, as a skipped CONWIP start does. A step they could
   * not take has passed for good, as a 1 card start whose card only came free by shipping.
   */
  private missed = new Map<StepKind, boolean>();

  /** Whether the rules would take a step from the board as it stands, ignoring the order. */
  private dueNow(kind: StepKind): boolean {
    if (kind === "finish") return this.canFinish() && !this.isDown(this.active);
    if (kind === "start") return this.startWouldMove();
    if (kind === "transfer") return this.hasTransfer();
    return this.active === 1 && this.ruleReleaseCount() > 0;
  }

  /** The rules ask this station to try to finish: its machine holds a job, it has not tried, and it is not down. */
  finishDue(): boolean {
    return this.canFinish() && !this.isDown(this.active) && this.stepOpen("finish");
  }

  tried(station: number): boolean {
    return this.game.tried.includes(station);
  }

  isDown(station: number): boolean {
    return isDown(this.state, this.settings, station);
  }

  /** Rounds of a press still waiting for the next round's start. */
  pendingDown(station: number): number {
    return this.state.pendingDown[station] ?? 0;
  }

  downLeft(station: number): number {
    return this.state.downLeft[station] ?? 0;
  }

  /** Who holds the station down, 0 when nobody does. */
  heldBy(station: number): number {
    return this.state.heldBy[station] ?? 0;
  }

  /** A hold waiting for the next round's start: 0 for none, the holder for down, HOLD_RELEASE for up. */
  pendingHold(station: number): number {
    return this.state.pendingHold[station] ?? 0;
  }

  holdStatus(station: number): HoldStatus {
    const pending = this.pendingHold(station);
    if (pending > 0) return "goingDown";
    if (pending === HOLD_RELEASE) return "comingUp";
    return this.heldBy(station) > 0 ? "held" : "up";
  }

  private apply(action: ActionBody): void {
    const events: RuleEvent[] = [];
    this.game = applyAction(this.game, action, this.module, this.settings, (event) => events.push(event));
    this.lastEvents.push(...events);
    this.recorder?.push(action);
  }

  private begin(step: StepKind | null): void {
    this.lastEvents = [];
    if (!step) return;
    for (const earlier of STEP_ORDER.slice(0, STEP_ORDER.indexOf(step))) {
      if (!this.pressed.has(earlier) && !this.missed.has(earlier)) this.missed.set(earlier, this.dueNow(earlier));
    }
    this.pressed.add(step);
  }

  finish(): Outcome {
    const station = this.active;
    this.begin("finish");
    if (this.tried(station)) return { kind: "alreadyTried", station };
    const before = this.state;
    const machine = `machine.${station}`;
    const loaded = (before.zones[machine]?.length ?? 0) > 0;
    const down = this.isDown(station);
    this.apply({ kind: "finish", station });
    const left = this.state.zones[machine]?.length ?? 0;
    if (!loaded) return { kind: "empty", station };
    if (left === 0) {
      const event = this.lastEvents.find((e) => e.phase === "finish");
      return { kind: "finished", station, to: event?.zones[1] ?? (station === 3 ? "outbound.3" : `inbound.${station + 1}`) };
    }
    return down ? { kind: "down", station } : { kind: "missed", station };
  }

  start(): Outcome {
    const station = this.active;
    this.begin("start");
    const before = this.state;
    const machine = `machine.${station}`;
    this.apply({ kind: "start", station });
    const was = before.zones[machine]?.length ?? 0;
    const now = this.state.zones[machine]?.length ?? 0;
    if (was === 0 && now > 0) return { kind: "started", station };
    if (was > 0) return { kind: "busy", station };
    return { kind: "nothingWaiting", station };
  }

  /** Whether the method's start rule would load a job from this board, asked of the engine without changing anything. */
  startWouldMove(): boolean {
    const started = applyAction(this.game, { kind: "start", station: this.active }, this.module, this.settings);
    return hashState(started.state) !== hashState(this.state);
  }

  /** Whether this station can still try to finish a job this round. */
  canFinish(): boolean {
    return !this.tried(this.active) && (this.state.zones[`machine.${this.active}`]?.length ?? 0) > 0;
  }

  /** What the engine's hand off would do from the board as it stands, without doing it. */
  previewTransfer(): State {
    return transferStation(this.state, this.module, this.active, noEmit);
  }

  hasTransfer(): boolean {
    return hashState(this.previewTransfer()) !== hashState(this.state);
  }

  /**
   * The hand off step. The module's transfer hook decides the result. Shipping a job is recorded as
   * the free moves the contract defines: its card to the box that gained one, then the job to
   * shipped. The result must hash equal to the engine's, or this throws.
   */
  transfer(): Outcome {
    const station = this.active;
    this.begin("transfer");
    const before = this.state;
    const events: RuleEvent[] = [];
    const target = transferStation(before, this.module, station, (event) => events.push(event));
    if (hashState(target) === hashState(before)) return { kind: "nothingToPass", station };
    const moves = handOffMoves(before, target, station);
    for (const move of moves) this.apply(move);
    if (hashState(this.state) !== hashState(target)) {
      throw new EngineError("invariant_broken", `hand off at station ${station} did not reach the engine's board`);
    }
    this.lastEvents = events;
    const count = target.shipped - before.shipped;
    const collected = (target.zones[`inbound.${station}`]?.length ?? 0) - (before.zones[`inbound.${station}`]?.length ?? 0);
    if (count === 0) return { kind: "collected", station, count: collected };
    const cards = moves.filter((m) => m.token === "card" && m.toZone.startsWith("box.") && m.fromZone === `outbound.${station}`).length;
    return { kind: "shipped", station, count, cards, collected };
  }

  /** One new job into Station 1's pile, taking a free card if there is one. */
  releaseOne(): Outcome {
    this.begin("release");
    const free = this.freeCards;
    if (this.releaseBase === null) this.releaseBase = this.state;
    this.apply({ kind: "release", count: 1 });
    this.releasedThisTurn++;
    return { kind: "released", withCard: free > 0, freeLeft: this.freeCards };
  }

  /**
   * How many more jobs the method's own release rule brings in this turn. It asks the module about
   * the board as it was before this turn's first release, less the jobs already brought in, so a
   * release rule that counts rounds, as push and MRP do, is not asked again after each job.
   */
  ruleReleaseCount(): number {
    return Math.max(0, this.ruleReleaseTotal() - this.releasedThisTurn);
  }

  /** How many jobs the release rule brings in this turn in all, from the board before this turn's first release. */
  ruleReleaseTotal(): number {
    const base = this.releaseBase ?? this.state;
    const next = this.module.release(base, null, { value: null }, noEmit);
    return next.nextJobId - base.nextJobId;
  }

  /** Jobs brought in by hand so far this turn. */
  get releasedSoFar(): number {
    return this.releasedThisTurn;
  }

  /** True for a mode whose jobs carry cards. */
  get hasCards(): boolean {
    return this.module.releaseBox !== null;
  }

  /** Jobs on the floor with no card, which only a mistake makes in a mode with cards. */
  bareJobs(): number {
    return this.hasCards ? Object.values(this.state.jobs).filter((job) => job.card === null).length : 0;
  }

  /** Jobs on the floor. */
  floorJobs(): number {
    return this.state.nextJobId - 1 - this.state.shipped;
  }

  /** Jobs brought in by hand this turn, and the board before the first of them. */
  private releasedThisTurn = 0;
  private releaseBase: State | null = null;

  endTurn(): Outcome {
    const from = this.active;
    const round = this.round;
    this.begin(null);
    this.turnEnds[this.turn] = this.state;
    this.apply({ kind: "endTurn", station: from });
    this.pressed.clear();
    this.missed.clear();
    this.autoCursor = 0;
    this.releasedThisTurn = 0;
    this.releaseBase = null;
    if (from > 1) return { kind: "turnOver", from, next: this.active, round };
    const lastRoundEnd = round >= 2 ? this.turnEnds[turnIndex(round - 1, 1)]!.shipped : 0;
    return { kind: "roundOver", round, shippedThisRound: this.state.shipped - lastRoundEnd };
  }

  /**
   * One step of the active turn played by the rules, in the literal order: finish, start, hand off,
   * then for Station 1 one release at a time while the method's own release rule allows, then Done.
   * It plays on from the board as it stands, so it never repairs an earlier mistake. A step that
   * would change nothing is skipped, so each call does something visible.
   */
  autoStep(): Outcome {
    const station = this.active;
    if (this.autoCursor === 0) {
      this.autoCursor = 1;
      if (this.canFinish()) return this.finish();
    }
    if (this.autoCursor === 1) {
      this.autoCursor = 2;
      if (this.startWouldMove()) return this.start();
    }
    if (this.autoCursor === 2) {
      this.autoCursor = 3;
      if (this.hasTransfer()) return this.transfer();
    }
    if (station === 1 && this.ruleReleaseCount() > 0) return this.releaseOne();
    return this.endTurn();
  }

  private autoCursor = 0;

  breakdown(station: number, rounds: number): Outcome {
    this.begin(null);
    this.presses.push({ turn: this.turn, station, rounds });
    this.game = { ...this.game, state: holdPressThroughEngine(this.game, station, rounds, this) };
    this.recorder?.push({ kind: "breakdown", station, rounds });
    return { kind: "breakdownSet", station, rounds };
  }

  /**
   * Takes a station down from the next round's start until release brings it back up. Throws the
   * engine's refusal, for example when the station is already held.
   */
  hold(station: number): Outcome {
    this.setHold(station, true);
    return { kind: "holdSet", station };
  }

  /** Brings a held station back up at the next round's start, or cancels a hold still waiting. */
  release(station: number): Outcome {
    const cancelled = this.pendingHold(station) > 0;
    this.setHold(station, false);
    return { kind: "holdReleased", station, cancelled };
  }

  private setHold(station: number, down: boolean): void {
    this.begin(null);
    // applyAction throws a refusal before anything is recorded.
    this.apply({ kind: "hold", station, down, by: this.holder });
    this.presses.push({ turn: this.turn, station, down, by: this.holder });
  }

  /**
   * Item 47. Plays one action from a group's shared log, keeping the turn records the move that
   * made it kept, so Check round and the coach read a teammate's turn as they read the player's
   * own. A hand off arrives as its free moves, one at a time. Throws the engine's refusal, as replay
   * does, and an entry for the decision changes nothing.
   */
  applyLogged(action: ActionBody): void {
    const mine = (station: number) => {
      if (station !== this.active) throw new EngineError("not_your_turn", `station ${station}, active ${this.active}`);
    };
    // The steps already taken move autoStep's place in the turn on, as they did on the board that took them.
    switch (action.kind) {
      case "finish":
      case "start":
        mine(action.station);
        this.begin(action.kind);
        this.apply(action);
        this.autoCursor = Math.max(this.autoCursor, action.kind === "finish" ? 1 : 2);
        return;
      case "move":
        mine(action.station);
        this.begin("transfer");
        this.apply(action);
        this.autoCursor = 3;
        return;
      case "release":
        this.begin("release");
        if (this.releaseBase === null) this.releaseBase = this.state;
        this.apply(action);
        this.releasedThisTurn += action.count;
        return;
      case "endTurn":
        mine(action.station);
        this.endTurn();
        return;
      case "breakdown":
        this.breakdown(action.station, action.rounds);
        return;
      case "hold":
        this.begin(null);
        this.apply(action);
        this.presses.push({ turn: this.turn, station: action.station, down: action.down, by: action.by });
        return;
      case "rewind":
        this.rewindTo(action.toRound);
        return;
      case "propose":
      case "committed":
      case "checkRound":
        return;
    }
  }

  /** True when nothing has happened yet this round. */
  roundUntouched(): boolean {
    const start = this.game.roundStarts[this.round - 1];
    return this.active === 3 && !!start && hashState(start) === hashState(this.state) && !this.presses.some((p) => p.turn >= turnIndex(this.round, 3));
  }

  canRewind(): boolean {
    return this.round > 1 || !this.roundUntouched();
  }

  /** Back to the start of this round, or of the one before when this round has not begun. */
  rewind(): Outcome {
    return this.rewindTo(this.roundUntouched() ? Math.max(1, this.round - 1) : this.round);
  }

  /** Back to the start of a round, in one step. Throws the engine's refusal for a round not yet reached. */
  rewindTo(toRound: number): Outcome {
    this.begin(null);
    this.apply({ kind: "rewind", toRound });
    const first = turnIndex(toRound, 3);
    this.turnEnds = this.turnEnds.slice(0, first);
    this.presses = this.presses.filter((p) => p.turn < first);
    this.pressed.clear();
    this.missed.clear();
    this.autoCursor = 0;
    this.releasedThisTurn = 0;
    this.releaseBase = null;
    return { kind: "rewound", toRound };
  }
}

/** A press goes through applyAction too, so it is held until the next round's start as the engine says. */
function holdPressThroughEngine(game: HandGame, station: number, rounds: number, session: HandSession): State {
  const next = applyAction(game, { kind: "breakdown", station, rounds }, session.module, session.settings);
  // applyAction's breakdown is holdPress, so both agree. Checked here so a change to either is caught.
  if (hashState(next.state) !== hashState(holdPress(game.state, station, rounds))) {
    throw new EngineError("invariant_broken", "a breakdown press did not match the engine");
  }
  return next.state;
}

/**
 * The free moves that turn the board before a hand off into the board after it. A shipped job gives
 * up its card to the card's own box, then ships. A collected job, under 2 card, leaves its card in
 * the card's own box, takes its new card from the new card's box while still on the pile, then moves
 * on with it. Jobs go lowest id first in each pile, as the engine takes them, so each free move picks
 * the same job the engine did. The caller checks the result against the engine's board.
 */
function handOffMoves(before: State, after: State, station: number): MoveAction[] {
  const moves: MoveAction[] = [];
  const cardMove = (fromZone: string, toZone: string, card: CardRef): MoveAction => ({ kind: "move", station, fromZone, toZone, token: "card", cardType: card.type, owner: card.owner });
  for (const [zone, ids] of Object.entries(before.zones)) {
    for (const id of ids) {
      const was = before.jobs[id]!.card;
      if (!after.jobs[id]) {
        if (was) moves.push(cardMove(zone, `box.${was.type}.${was.owner}`, was));
        moves.push({ kind: "move", station, fromZone: zone, toZone: "shipped", token: "job" });
        continue;
      }
      const to = Object.keys(after.zones).find((z) => after.zones[z]!.includes(id));
      if (to === zone) continue;
      if (!to) throw new EngineError("invariant_broken", `job ${id} is not on the board after the hand off`);
      const now = after.jobs[id]!.card;
      const same = was && now && was.type === now.type && was.owner === now.owner;
      if (!same) {
        if (was) moves.push(cardMove(zone, `box.${was.type}.${was.owner}`, was));
        if (now) moves.push(cardMove(`box.${now.type}.${now.owner}`, zone, now));
      }
      moves.push({ kind: "move", station, fromZone: zone, toZone: to, token: "job" });
    }
  }
  return moves;
}
