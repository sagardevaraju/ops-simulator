/**
 * One hand played CONWIP game, item 30. Every outcome comes from the engine: finish, start and
 * release go through applyAction in src/core/replay.ts, and the hand off step runs the module's own
 * transfer hook through the engine, then records the result as the free moves the log allows. This
 * file never decides a rule. It only keeps the player's board at the end of each turn, so Check
 * round (src/board/checkRound.ts) can compare it with a clean copy.
 */
import { HOLD_RELEASE, holdPress, isDown, noEmit, summarize, transferStation } from "../core/engine";
import { EngineError } from "../core/errors";
import { PLANT_VERSION, PPM } from "../core/plant";
import { applyAction, hashState, startHandGame, type HandGame } from "../core/replay";
import { plainStation } from "../core/scenario";
import type { ActionBody, Module, MoveAction, RuleEvent, RunSettings, State, Summary } from "../core/types";
import { conwip } from "../methods";

export type StepKind = "finish" | "start" | "transfer" | "release";

export type Outcome =
  | { kind: "finished"; station: number; to: string }
  | { kind: "missed"; station: number }
  | { kind: "down"; station: number }
  | { kind: "empty"; station: number }
  | { kind: "alreadyTried"; station: number }
  | { kind: "started"; station: number }
  | { kind: "busy"; station: number }
  | { kind: "nothingWaiting"; station: number }
  | { kind: "shipped"; station: number; count: number; cards: number }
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

/** The tutorial plant: three stations at capacity 1, no random breakdowns, the slide start with 7 cards. */
export function handSettings(seed = 1, cards = 7): RunSettings {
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
    params: { cards },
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
  readonly module: Module = conwip;
  readonly settings: RunSettings;
  game: HandGame;
  /** The player's board at the end of each finished turn, by turn index. */
  turnEnds: State[] = [];
  presses: Press[] = [];
  /** Steps pressed in the active turn. Used only to point at the next step in the literal order. */
  pressed = new Set<StepKind>();
  /** Rule events from the last action, for the board's words. */
  lastEvents: RuleEvent[] = [];

  constructor(settings: RunSettings = handSettings()) {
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

  get totalCards(): number {
    const cards = this.settings.params.cards;
    return typeof cards === "number" ? cards : 0;
  }

  get freeCards(): number {
    return this.module.releaseBox ? this.state.boxes[this.module.releaseBox] ?? 0 : 0;
  }

  /** Shipped and jobs on the floor at the end of each finished round. */
  get rounds(): Summary[] {
    const out: Summary[] = [];
    for (let i = 2; i < this.turnEnds.length; i += 3) out.push(summarize(this.turnEnds[i]!));
    return out;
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
  }

  private begin(step: StepKind | null): void {
    this.lastEvents = [];
    if (step) this.pressed.add(step);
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
    const moves = shippingMoves(before, target, station);
    for (const move of moves) this.apply(move);
    if (hashState(this.state) !== hashState(target)) {
      throw new EngineError("invariant_broken", `hand off at station ${station} did not reach the engine's board`);
    }
    this.lastEvents = events;
    const cards = moves.filter((m) => m.token === "card").length;
    return { kind: "shipped", station, count: target.shipped - before.shipped, cards };
  }

  /** One new job into Station 1's pile, taking a free card if there is one. */
  releaseOne(): Outcome {
    this.begin("release");
    const free = this.freeCards;
    this.apply({ kind: "release", count: 1 });
    return { kind: "released", withCard: free > 0, freeLeft: this.freeCards };
  }

  /** How many jobs the method's own release rule brings in from this board. */
  ruleReleaseCount(): number {
    const next = this.module.release(this.state, null, { value: null }, noEmit);
    return next.nextJobId - this.state.nextJobId;
  }

  endTurn(): Outcome {
    const from = this.active;
    const round = this.round;
    this.begin(null);
    this.turnEnds[this.turn] = this.state;
    this.apply({ kind: "endTurn", station: from });
    this.pressed.clear();
    this.autoCursor = 0;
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
    this.apply({ kind: "hold", station, down, by: SOLO_HOLDER });
    this.presses.push({ turn: this.turn, station, down, by: SOLO_HOLDER });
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
    this.begin(null);
    const toRound = this.roundUntouched() ? Math.max(1, this.round - 1) : this.round;
    this.apply({ kind: "rewind", toRound });
    const first = turnIndex(toRound, 3);
    this.turnEnds = this.turnEnds.slice(0, first);
    this.presses = this.presses.filter((p) => p.turn < first);
    this.pressed.clear();
    this.autoCursor = 0;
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
 * The free moves that turn the board before a hand off into the board after it, for a hand off
 * that only ships. Each shipped job gives up its card to the box that gained one, then ships.
 */
function shippingMoves(before: State, after: State, station: number): MoveAction[] {
  const moves: MoveAction[] = [];
  const gained = Object.keys(after.boxes).filter((box) => (after.boxes[box] ?? 0) > (before.boxes[box] ?? 0));
  for (const [zone, ids] of Object.entries(before.zones)) {
    for (const id of ids) {
      if (after.jobs[id]) {
        if (!after.zones[zone]?.includes(id)) throw new EngineError("invalid_settings", "this hand off moves jobs between piles, which hand play does not record yet");
        continue;
      }
      const card = before.jobs[id]!.card;
      if (card) {
        const box = gained.find((b) => b === `box.${card.type}.${card.owner}`) ?? gained[0];
        if (!box) throw new EngineError("invariant_broken", "a card left a shipped job but no box gained one");
        moves.push({ kind: "move", station, fromZone: zone, toZone: box, token: "card", cardType: card.type, owner: card.owner });
      }
      moves.push({ kind: "move", station, fromZone: zone, toZone: "shipped", token: "job" });
    }
  }
  return moves;
}
