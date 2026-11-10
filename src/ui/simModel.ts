/**
 * The simulation mode's model, with no DOM, so it can be tested on its own. A line runs whole rounds
 * through the engine's runRound, and this file only keeps what the screen shows: each round's
 * shipped count, jobs on the floor, orders waiting and start to finish times. It never decides a
 * rule. The method list comes from METHODS, and each method's controls from its own params and its
 * catalog entry, so a method added later shows up here with no change to this file.
 *
 * The plant (inferred, not on the slides): three stations like hand play, each finishing its job in
 * a round 8 times in 10 as on the decision game's base plant, orders arriving at random at the rate
 * the instructor picks, and the literal hand off that hand play uses.
 */
import { createInitialState, holdStation, HOLD_RELEASE, isDown, noEmit, runRound } from "../core/engine";
import { EngineError } from "../core/errors";
import { catalogEntry } from "../core/methodCatalog";
import { stationCapacity, type MetricsSink } from "../core/metrics";
import { MAX_SEED, plantDraws, PLANT_VERSION, PPM } from "../core/plant";
import type { Module, ParamSpec, Params, RunSettings, State, StationSettings } from "../core/types";
import { METHODS } from "../methods";

export const SIM = {
  lineLength: 3,
  successPpm: 800_000,
  /** The luck a class sees first, so the same demo plays the same way every time. */
  seed: 20_261_104,
  /** Rounds behind each running average on screen. */
  window: 50,
  /** Rounds behind each trend the sentence reads. */
  trendWindow: 100,
  /** Rounds the Summary charts show when set to the recent rounds rather than the whole run. */
  recentRounds: 200,
  ordersMinPpm: 300_000,
  ordersMaxPpm: 1_000_000,
  ordersStepPpm: 50_000,
  breakdownRoundsMin: 1,
  breakdownRoundsMax: 20,
  /** A custom breakdown chance, as once every so many rounds a machine, in whole rounds. */
  breakdownEveryMin: 2,
  breakdownEveryMax: 1_000,
} as const;

/** Chances a machine breaks down at a round's start, per machine, in plain words. */
export const BREAKDOWN_OPTIONS = [
  { id: "never", ppm: 0, label: "Never", words: "never" },
  { id: "rarely", ppm: 5_000, label: "Rarely", words: "about once every 200 rounds" },
  { id: "often", ppm: 50_000, label: "Often", words: "about once every 20 rounds" },
] as const;

/** A custom chance from once every so many rounds, as the engine's parts per million. */
export function breakdownPpmEvery(rounds: number): number {
  return Math.round(PPM / rounds);
}

/** The rounds between breakdowns that a chance works out to, the custom box's number. */
export function breakdownEvery(ppm: number): number {
  return Math.round(PPM / ppm);
}

export type Shared = { ordersPpm: number; breakdownPpm: number; breakdownRounds: number };
export type LineChoice = { method: string; params: Params };

/** A normal day: orders at about 83% of what the line can finish, so both methods can keep up. */
export const DEFAULT_SHARED: Shared = { ordersPpm: 600_000, breakdownPpm: 20_000, breakdownRounds: 5 };

/**
 * The home page's two boards, docs/design_home.md section 5: orders at 0.85 a round, faster than the
 * line can finish with these breakdowns, so push keeps filling its floor while CONWIP holds at its 12
 * cards. Both start warmed up, loop back at the loop round, and a still page shows the still round.
 * Breakdowns come often enough to watch: each machine about once every 25 rounds for 3 rounds, so the
 * line has one about every 11 rounds on the class's luck. Shorter breakdowns keep pull shipping about
 * as much as push, within 5% over the loop, as the page says.
 */
export const HERO_SHARED: Shared = { ordersPpm: 850_000, breakdownPpm: 40_000, breakdownRounds: 3 };
export const HERO = { warmRounds: 120, stillRound: 240, loopRound: 360, tickMs: 850 } as const;

/** One of the home page's lines, on the class's luck, played to a round. */
export function heroLine(method: "push" | "conwip", rounds: number): SimLine {
  const line = new SimLine(defaultChoice(method), HERO_SHARED, SIM.seed);
  while (line.rounds < rounds) line.step();
  return line;
}

/** Methods that can run a whole line by themselves, in METHODS order. */
export function simMethods(): readonly Module[] {
  return METHODS.filter((m) => m.supports.batch);
}

export function moduleFor(id: string): Module {
  const found = simMethods().find((m) => m.id === id);
  if (!found) throw new EngineError("invalid_settings", `no method called ${id}`);
  return found;
}

/**
 * A method's starting values: the slide's own, from its params, except where this plant needs
 * another. The slide's cards suit its tutorial line at capacity 1. On this plant, with breakdowns,
 * they finish well below the default orders of 0.60 a round, measured over 4,000 rounds and 6
 * lucks: CONWIP's 7 cards about 0.58, 1 card's 3, 1, 2, 1 about 0.35 and 2 card's slide cards about
 * 0.39. So the simulation starts each where it keeps up: CONWIP at 12, 1 card at 3 raw and 5 at
 * each station, and 2 card at 2, 3 and 3 of each kind. MRP keeps the slide's plan.
 */
export function defaultParams(module: Module): Params {
  const params: Record<string, number | number[]> = {};
  for (const spec of module.params) {
    const start = PARAM_WORDS[module.id]?.[spec.id]?.start;
    const value = start ?? spec.slide;
    params[spec.id] = Array.isArray(value) ? value.slice() : value;
  }
  return params;
}

export function defaultChoice(id: string): LineChoice {
  return { method: id, params: defaultParams(moduleFor(id)) };
}

/**
 * Whether a param is in play, from the catalog: a param that is required "unless" another param
 * has a given value is not in play while it has that value. Push's pace is out of play when every
 * order goes straight in. A method missing from the catalog keeps every param in play.
 */
export function paramInPlay(method: string, paramId: string, params: Params): boolean {
  const entry = catalogEntry(method)?.params.find((p) => p.id === paramId);
  if (!entry || typeof entry.required !== "object") return true;
  const { param, value } = entry.required.unless;
  return params[param] !== value;
}

/** How many values a list param takes on screen: the slide's list, else one per station. */
export function loopCount(spec: ParamSpec): number {
  return Array.isArray(spec.slide) ? spec.slide.length : SIM.lineLength;
}

/**
 * How long a plan given round by round runs in the engine: the longest list its catalog entry
 * allows. The screen keeps the short plan the instructor edits, the slide's 8 rounds for MRP, and
 * the engine gets it repeated to this length. After that the engine's own rule lets nothing new in.
 */
export function planRounds(method: string, paramId: string): number {
  const length = catalogEntry(method)?.params.find((p) => p.id === paramId)?.length;
  return length && "most" in length ? length.most : SIM.lineLength;
}

/** The params the engine gets for a line: a round by round plan repeated to its full length, the rest as chosen. */
export function engineParams(choice: LineChoice): Params {
  const module = moduleFor(choice.method);
  const out: Record<string, number | number[]> = { ...choice.params };
  for (const spec of module.params) {
    const value = choice.params[spec.id];
    if (spec.shape !== "byRound" || !Array.isArray(value) || value.length === 0) continue;
    const rounds = planRounds(choice.method, spec.id);
    out[spec.id] = Array.from({ length: rounds }, (_, i) => value[i % value.length]!);
  }
  return out;
}

/** The rounds a line's plan covers, or null for a method with no plan given round by round. */
export function planLength(line: SimLine): number | null {
  let least: number | null = null;
  for (const spec of line.module.params) {
    const value = line.state.params[spec.id];
    if (spec.shape === "byRound" && Array.isArray(value)) least = least === null ? value.length : Math.min(least, value.length);
  }
  return least;
}

/** A card box's id, as the methods name it: box, then the card's type, then its owner. */
const BOX = /^box\.([A-Z])\.(\d+)$/;

/** Every card in a loop: those free in its box, and those on jobs that go home to it. */
export function loopCards(state: State, box: string): number {
  let total = state.boxes[box] ?? 0;
  for (const id in state.jobs) {
    const card = state.jobs[id]!.card;
    if (card && `box.${card.type}.${card.owner}` === box) total++;
  }
  return total;
}

export type StationBox = { look: "K" | "P" | "M"; box: string; free: number; of: number };

/** A station's own card boxes under kanban, with free and total cards, in the engine's box order. Empty for other methods. */
export function stationBoxes(line: SimLine, station: number): StationBox[] {
  const out: StationBox[] = [];
  for (const box of Object.keys(line.state.boxes)) {
    const match = BOX.exec(box);
    if (!match || box === line.module.releaseBox || Number(match[2]) !== station) continue;
    const type = match[1];
    if (type !== "K" && type !== "P" && type !== "M") continue;
    out.push({ look: type, box, free: line.state.boxes[box] ?? 0, of: loopCards(line.state, box) });
  }
  return out;
}

export function sameChoice(a: LineChoice, b: LineChoice): boolean {
  return a.method === b.method && JSON.stringify(sortedParams(a.params)) === JSON.stringify(sortedParams(b.params));
}

function sortedParams(params: Params): [string, number | number[]][] {
  return Object.entries(params).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0));
}

export function stationRow(shared: Shared): StationSettings {
  return { successPpm: SIM.successPpm, k: 1, breakdownStartPpm: shared.breakdownPpm, breakdownLengthRounds: shared.breakdownPpm > 0 ? shared.breakdownRounds : 0 };
}

/** The engine settings for one line. Every line in a comparison gets the same plant and seed. */
export function simSettings(choice: LineChoice, shared: Shared, seed: number): RunSettings {
  return {
    plantVersion: PLANT_VERSION,
    seed,
    attempt: 0,
    replication: 0,
    stations: Array.from({ length: SIM.lineLength }, () => stationRow(shared)),
    breakdownWindows: [],
    orders: { pattern: "random", ratePpm: shared.ordersPpm },
    releasePacing: "even",
    lineLength: SIM.lineLength,
    handOff: "literal",
    mode: "batch",
    params: engineParams(choice),
    planCapacityPpm: SIM.successPpm,
    planErrorPpm: null,
  };
}

/** What the line can finish in a round over the long run, with random breakdowns, by the engine's own formula. */
export function lineCapacity(shared: Shared): number {
  return stationCapacity(stationRow(shared));
}

export function newSeed(): number {
  return 1 + Math.floor(Math.random() * (MAX_SEED - 1));
}

/** One finished round, as the screen shows it. */
export type RoundRecord = {
  round: number;
  shipped: number;
  released: number;
  /** Jobs on the floor at the end of the round. */
  floor: number;
  /** Orders waiting to start at the end of the round. */
  waiting: number;
  /** Rounds from start to shipping, summed over the jobs shipped this round. */
  cycleSum: number;
  /** Rounds from the order arriving to shipping, summed over the jobs shipped this round. */
  waitSum: number;
  totalShipped: number;
};

export type HoldStatus = "up" | "goingDown" | "held" | "comingUp";

/** The one holder in this mode: the instructor. */
export const INSTRUCTOR = 1;

export class SimLine {
  readonly module: Module;
  readonly choice: LineChoice;
  readonly seed: number;
  settings: RunSettings;
  state: State;
  history: RoundRecord[] = [];

  constructor(choice: LineChoice, shared: Shared, seed: number) {
    this.module = moduleFor(choice.method);
    this.choice = choice;
    this.seed = seed;
    this.settings = simSettings(choice, shared, seed);
    this.state = createInitialState(this.module, this.settings);
  }

  /** Rounds played so far. */
  get rounds(): number {
    return this.state.round - 1;
  }

  /**
   * Orders and breakdowns for the rounds still to come. The engine reads these at each round's
   * start, so a change takes effect from the next round. The method and its params live in the
   * state from the first round, so changing those needs a restart.
   */
  setShared(shared: Shared): void {
    this.settings = simSettings(this.choice, shared, this.seed);
  }

  /** Plays one whole round under the rules. */
  step(): RoundRecord {
    const before = this.state;
    let shipped = 0;
    let cycleSum = 0;
    let waitSum = 0;
    const sink: MetricsSink = {
      shipped(job, round) {
        shipped++;
        cycleSum += round - job.released;
        waitSum += round - job.arrival;
      },
      endRound() {},
    };
    const after = runRound(before, this.module, plantDraws(this.settings, before.round), this.settings, [], noEmit, sink);
    this.state = after;
    const record: RoundRecord = {
      round: before.round,
      shipped,
      released: after.nextJobId - before.nextJobId,
      floor: floorJobs(after),
      waiting: after.backlog?.length ?? 0,
      cycleSum,
      waitSum,
      totalShipped: after.shipped,
    };
    this.history.push(record);
    return record;
  }

  /**
   * Takes a machine down or brings it back up, with the engine's hold action. runRound applies its
   * actions list with this same holdStation once a round's work is done, so a press between rounds
   * gives the very state it would have given in the last round's list, and it takes effect at the
   * next round's start. The engine refuses a press that makes no sense, and that refusal is returned.
   */
  hold(station: number, down: boolean): string | null {
    try {
      this.state = holdStation(this.state, station, down, INSTRUCTOR);
      return null;
    } catch (error) {
      if (error instanceof EngineError) return error.message;
      throw error;
    }
  }

  holdStatus(station: number): HoldStatus {
    const pending = this.state.pendingHold[station] ?? 0;
    if (pending > 0) return "goingDown";
    if (pending === HOLD_RELEASE) return "comingUp";
    return (this.state.heldBy[station] ?? 0) > 0 ? "held" : "up";
  }

  /** Down in the round just played, by a breakdown or a hold, as the engine sees it. */
  wasDown(station: number): boolean {
    const last = { ...this.state, round: this.state.round - 1 };
    return this.rounds > 0 && isDown(last, this.settings, station);
  }

  /** Rounds a random breakdown still runs after the round just played. */
  breakdownLeft(station: number): number {
    return Math.max(0, (this.state.downLeft[station] ?? 0) - 1);
  }

  get floor(): number {
    return floorJobs(this.state);
  }

  get waiting(): number {
    return this.state.backlog?.length ?? 0;
  }

  /** Free cards in the box new jobs take their card from, or null for a method with no cards. */
  get freeCards(): number | null {
    const box = this.module.releaseBox;
    return box ? (this.state.boxes[box] ?? 0) : null;
  }

  /** Every card in the loop that lets new jobs in: CONWIP's cards, 1 card's raw cards or Station 1's move cards. Null for no cards. */
  get releaseCards(): number | null {
    const box = this.module.releaseBox;
    return box ? loopCards(this.state, box) : null;
  }

  /** Every card in the line, free or on a job. Null for a method with no cards. */
  get totalCards(): number | null {
    if (this.module.releaseBox === null) return null;
    let total = 0;
    for (const n of Object.values(this.state.boxes)) total += n;
    for (const id in this.state.jobs) if (this.state.jobs[id]!.card) total++;
    return total;
  }

  /** Jobs shipped a round, over the last few rounds. */
  shippedRate(window: number = SIM.window): number | null {
    const recent = this.history.slice(-window);
    if (recent.length === 0) return null;
    return recent.reduce((sum, r) => sum + r.shipped, 0) / recent.length;
  }

  /** Average rounds from the order arriving to shipping, for jobs shipped over the last few rounds. */
  orderToShip(window: number = SIM.window): number | null {
    const recent = this.history.slice(-window);
    const count = recent.reduce((sum, r) => sum + r.shipped, 0);
    if (count === 0) return null;
    return recent.reduce((sum, r) => sum + r.waitSum, 0) / count;
  }

  /** Average rounds from start to shipping, for jobs shipped over the last few rounds. */
  startToFinish(window: number = SIM.window): number | null {
    const recent = this.history.slice(-window);
    const count = recent.reduce((sum, r) => sum + r.shipped, 0);
    if (count === 0) return null;
    return recent.reduce((sum, r) => sum + r.cycleSum, 0) / count;
  }
}

export function floorJobs(state: State): number {
  return state.nextJobId - 1 - state.shipped;
}

/**
 * Running averages for a chart: the value at each round over the rounds before it, null where nothing
 * applies. cycle is start to finish and order is order to shipping, each over the jobs shipped in the
 * window, so their last values are startToFinish and orderToShip.
 */
export function runningSeries(
  history: readonly RoundRecord[],
  window: number = SIM.window,
): { shipped: (number | null)[]; floor: number[]; cycle: (number | null)[]; order: (number | null)[] } {
  const shipped: (number | null)[] = [];
  const cycle: (number | null)[] = [];
  const order: (number | null)[] = [];
  const floor: number[] = [];
  let sumShipped = 0;
  let sumCycle = 0;
  let sumWait = 0;
  for (let i = 0; i < history.length; i++) {
    const r = history[i]!;
    sumShipped += r.shipped;
    sumCycle += r.cycleSum;
    sumWait += r.waitSum;
    const old = history[i - window];
    if (old) {
      sumShipped -= old.shipped;
      sumCycle -= old.cycleSum;
      sumWait -= old.waitSum;
    }
    const n = Math.min(i + 1, window);
    shipped.push(sumShipped / n);
    cycle.push(sumShipped > 0 ? sumCycle / sumShipped : null);
    order.push(sumShipped > 0 ? sumWait / sumShipped : null);
    floor.push(r.floor);
  }
  return { shipped, floor, cycle, order };
}

// ---------- The plain sentence ----------

function list(stations: number[]): string {
  if (stations.length === 1) return `Station ${stations[0]}`;
  return `Stations ${stations.slice(0, -1).join(", ")} and ${stations[stations.length - 1]}`;
}

const jobsWord = (n: number) => (n === 1 ? "1 job" : `${n} jobs`);

export type ReadingKind = "start" | "down" | "planOver" | "early" | "warming" | "capped" | "filling" | "piling" | "steady";
export type Reading = { kind: ReadingKind; text: string };

/** Readings that follow a trend, so a little luck can flip them. The others follow an event. */
const TREND_KINDS: readonly ReadingKind[] = ["capped", "filling", "piling", "steady", "warming"];

/** What the slowest machine can finish in a round over the long run, by the engine's own formula. */
export function capacityOf(line: SimLine): number {
  return Math.min(...line.settings.stations.map(stationCapacity));
}

/**
 * One plain sentence on what the line is doing, read from what the engine did. Each sentence says
 * only what its condition shows. The floor is said to keep filling only when jobs went onto the
 * floor over the last 100 rounds at least as fast as the line can finish them, by the engine's
 * capacity formula. Below that a floor wanders with luck but does not grow without end, so a rise
 * seen over a few rounds is not called filling. Orders piling up outside says fewer jobs went on
 * than orders came in, by a clear margin. A line with cards is never said to fill past them. It may
 * only be taking on jobs until every card is in use.
 */
export function readLine(line: SimLine): Reading {
  const n = line.rounds;
  if (n === 0) return { kind: "start", text: "Press Play and the line runs itself, one round at a time." };
  const stations = Array.from({ length: SIM.lineLength }, (_, i) => i + 1);
  const down = stations.filter((k) => line.wasDown(k));
  if (down.length > 0) {
    const one = down.length === 1;
    const it = one ? "it" : "them";
    const held = down.filter((k) => (line.state.heldBy[k] ?? 0) > 0);
    const why =
      held.length === down.length
        ? down.every((k) => line.holdStatus(k) === "comingUp")
          ? `${one ? "is" : "are"} down and ${one ? "comes" : "come"} back up next round.`
          : `${one ? "is" : "are"} down until you bring ${it} back up.`
        : held.length === 0
          ? `broke down and ${one ? "is" : "are"} out for a few rounds.`
          : "are down.";
    const queued = down.some((k) => (line.state.zones[`inbound.${k}`]?.length ?? 0) > 0);
    const wait = queued ? ` Jobs wait in front of ${it}.` : "";
    const after = one && down[0]! < SIM.lineLength ? " The machines after it get no new work from it." : "";
    return { kind: "down", text: `${list(down)} ${why}${wait}${after}` };
  }
  const plan = planLength(line);
  if (plan !== null && n > plan) {
    return { kind: "planOver", text: `The plan ran out after round ${plan}, so no new jobs come in. Orders wait outside the line.` };
  }
  if (n < 15) return { kind: "early", text: "The first jobs are making their way down the line." };
  const capped = line.totalCards !== null;
  if (capped && line.freeCards === 0 && line.waiting >= 3) {
    const boxed = Object.values(line.state.boxes).reduce((s, v) => s + v, 0);
    // Only CONWIP's one loop gets its card back when a job ships. Under kanban a card comes home sooner, from the next station.
    const oneLoop = line.releaseCards === line.totalCards;
    return {
      kind: "capped",
      text:
        boxed === 0 && oneLoop
          ? `All ${line.totalCards} cards are on jobs, so no new job starts until one ships. The extra orders wait outside the line.`
          : "No card is free at the start of the line, so no new job starts until one comes back. The extra orders wait outside the line.",
    };
  }
  const recent = line.history.slice(-SIM.trendWindow);
  const first = line.history[line.history.length - recent.length - 1];
  const floorBefore = first?.floor ?? 0;
  const waitingBefore = first?.waiting ?? 0;
  const released = recent.reduce((s, r) => s + r.released, 0);
  const rise = (by: number) => by >= Math.max(5, 0.05 * recent.length);
  // Both must hold: jobs went on as fast as the line finishes them, and the floor really rose. After
  // orders are lowered the window still holds the old pace, and the floor drains instead.
  if (!capped && recent.length >= 30 && released / recent.length >= capacityOf(line) && rise(line.floor - floorBefore)) {
    return { kind: "filling", text: "Jobs go onto the floor at least as fast as the line can finish them, so the floor keeps filling up." };
  }
  if (capped && (line.freeCards ?? 0) > 0 && rise(line.floor - floorBefore)) {
    // CONWIP fills until every card is on a job. Kanban's cards are spread over loops, so no one count caps the floor that way.
    const text = line.releaseCards === line.totalCards ? `The line is taking on jobs until all ${line.totalCards} cards are in use.` : "The line is taking on more jobs, as far as its cards allow.";
    return { kind: "filling", text };
  }
  // A line starting empty always fills a little at first, so a trend waits for a full window.
  if (first === undefined) return { kind: "warming", text: "The line is still warming up. Give it a few more rounds before reading a trend." };
  if (line.waiting >= 10 && line.waiting - waitingBefore >= Math.max(10, 0.1 * recent.length)) {
    return { kind: "piling", text: "Orders are piling up outside the line, because jobs are let in slower than orders arrive." };
  }
  const average = Math.round(recent.reduce((s, r) => s + r.floor, 0) / recent.length);
  return { kind: "steady", text: `The line is keeping up with orders, with about ${jobsWord(average)} on the floor lately.` };
}

export function describeLine(line: SimLine): string {
  return readLine(line).text;
}

/**
 * Keeps the sentence steady on screen. An event, such as a machine going down, shows at once. A
 * change from one trend to another shows only once the new trend has held for a few rounds, so a
 * little luck never makes the sentence flicker.
 */
export class SentenceKeeper {
  private shown: Reading | null = null;
  private candidate: ReadingKind | null = null;
  private held = 0;
  private round = -1;
  static readonly HOLD_ROUNDS = 10;

  /** Call as often as the screen redraws. Only a new round counts toward a change of trend. */
  next(line: SimLine): string {
    const fresh = line.rounds !== this.round;
    this.round = line.rounds;
    const now = readLine(line);
    const shown = this.shown;
    if (!shown || shown.kind === now.kind || !TREND_KINDS.includes(now.kind) || !TREND_KINDS.includes(shown.kind)) {
      this.shown = now;
      this.candidate = null;
      this.held = 0;
      return now.text;
    }
    if (this.candidate === now.kind) {
      if (fresh) this.held++;
    } else {
      this.candidate = now.kind;
      this.held = 1;
    }
    if (this.held >= SentenceKeeper.HOLD_ROUNDS) {
      this.shown = now;
      this.candidate = null;
      this.held = 0;
    }
    return this.shown!.text;
  }
}

// ---------- Plain words for methods and their params ----------

/**
 * Names and one line on how each method runs. A method added later with no entry here still shows,
 * under its own id, with its params' own labels, until someone writes its words.
 */
const METHOD_WORDS: Record<string, { name: string; how: string }> = {
  push: { name: "Push", how: "New jobs go onto the floor at a set pace, however full the floor already is." },
  conwip: { name: "CONWIP", how: "A fixed number of cards. A job needs a card to start and frees it when it ships." },
  kanban1: { name: "1 card Kanban", how: "Each station starts a job only with one of its own cards, which comes home when the next station takes the job. Raw cards let new jobs in." },
  kanban2: { name: "2 card Kanban", how: "A pink production card lets a station start a job. A blue move card lets it fetch a finished job from the station before." },
  mrp: { name: "MRP", how: "A plan made in advance says how many jobs come in each round. It never looks at the floor." },
};

export function methodName(id: string): string {
  return METHOD_WORDS[id]?.name ?? id.charAt(0).toUpperCase() + id.slice(1);
}

export function methodHow(id: string): string | null {
  return METHOD_WORDS[id]?.how ?? null;
}

/** The design system's hue, line and marker for a method, by its id. */
export function methodStyle(id: string): { hue: string; dash: number[]; marker: "triangle" | "square" | "circle" | "triangle-down" } {
  if (id === "push") return { hue: "push", dash: [], marker: "triangle" };
  if (id === "conwip") return { hue: "conwip", dash: [8, 6], marker: "square" };
  if (id.startsWith("kanban")) return { hue: "kanban", dash: [10, 4, 2, 4], marker: "circle" };
  if (id.startsWith("mrp")) return { hue: "mrp", dash: [2, 4], marker: "triangle-down" };
  return { hue: "ink", dash: [4, 4], marker: "circle" };
}

type ParamWords = {
  label: string;
  hint?: string;
  toggle?: boolean;
  uiMax?: number;
  start?: number | number[];
  /** A word or two for the value in a line's short name, such as "plan" in "MRP, plan 4/2/2/1". */
  short?: string;
  /** Names for a list's entries, one each, such as "Raw" and "Station 1". */
  cells?: string[];
  /** The card a list counts, drawn as its mark beside the row. */
  look?: "K" | "P" | "M";
};

const PARAM_WORDS: Record<string, Record<string, ParamWords>> = {
  push: {
    releaseRatePpm: { label: "Release pace", hint: "Jobs go on only while orders are waiting." },
    onArrival: { label: "Let every order straight onto the floor", hint: "Then the pace doesn't matter.", toggle: true },
  },
  conwip: {
    cards: { label: "Cards", hint: "The floor never holds more jobs than this. Too few cards and the line runs short of work.", uiMax: 30, start: 12 },
  },
  kanban1: {
    cards: {
      label: "Cards in each loop",
      short: "cards",
      hint: "Raw cards let new jobs in. A station with too few cards waits for one to come home, and the line runs short of work.",
      cells: ["Raw", "Station 1", "Station 2", "Station 3"],
      uiMax: 20,
      start: [3, 5, 5, 5],
    },
  },
  kanban2: {
    production: { label: "Production cards", short: "production", cells: ["Station 1", "Station 2", "Station 3"], look: "P", uiMax: 20, start: [2, 3, 3] },
    move: {
      label: "Move cards",
      short: "move",
      hint: "Station 1's move cards let new jobs in from raw stock. Too few cards and the line runs short of work.",
      cells: ["Station 1", "Station 2", "Station 3"],
      look: "M",
      uiMax: 20,
      start: [2, 3, 3],
    },
  },
  mrp: {
    schedule: { label: "Jobs to let in, by round", short: "plan", hint: "The plan repeats every 8 rounds, up to round 200. Jobs come in only while orders are waiting.", uiMax: 9 },
  },
};

/** Names for a list param's entries: its own words, else Round 1, 2 and on for a plan, or Loop 1, 2 and on. */
export function cellNames(method: string, spec: ParamSpec): string[] {
  const named = PARAM_WORDS[method]?.[spec.id]?.cells;
  const count = loopCount(spec);
  if (named && named.length === count) return named;
  return Array.from({ length: count }, (_, i) => `${spec.shape === "byRound" ? "Round" : "Loop"} ${i + 1}`);
}

/** The card mark a list param counts, or null. */
export function cellLook(method: string, spec: ParamSpec): "K" | "P" | "M" | null {
  return PARAM_WORDS[method]?.[spec.id]?.look ?? null;
}

/** How a param shows: its label, hint, whether it is an on and off switch, and the slider's range. */
export function paramWords(method: string, spec: ParamSpec): { label: string; hint: string | null; toggle: boolean; min: number; max: number; step: number } {
  const words = PARAM_WORDS[method]?.[spec.id];
  const toggle = words?.toggle ?? (spec.unit !== "ppm" && spec.min === 0 && spec.max === 1);
  const cap = spec.unit === "ppm" ? spec.max : Math.min(spec.max, words?.uiMax ?? Math.max(spec.min + 1, 30));
  return {
    label: words?.label ?? spec.label,
    hint: words?.hint ?? null,
    toggle,
    min: spec.min,
    max: cap,
    step: spec.unit === "ppm" ? SIM.ordersStepPpm : 1,
  };
}

/** A param's value in words, such as "1.00 jobs a round" or "7 cards". */
export function valueWords(spec: ParamSpec, value: number): string {
  if (spec.unit === "ppm") return `${(value / PPM).toFixed(2)} jobs a round`;
  if (spec.unit === "cards") return value === 1 ? "1 card" : `${value} cards`;
  return value === 1 ? "1 job" : `${value} jobs`;
}

/** A short name for a line's setup, such as "Push, pace 1.00" or "CONWIP, 7 cards". */
export function choiceSummary(choice: LineChoice): string {
  const module = moduleFor(choice.method);
  const parts: string[] = [];
  for (const spec of module.params) {
    if (!paramInPlay(choice.method, spec.id, choice.params)) continue;
    const value = choice.params[spec.id];
    const words = paramWords(choice.method, spec);
    if (words.toggle) {
      if (value === 1) parts.push(choice.method === "push" && spec.id === "onArrival" ? "every order straight in" : words.label.toLowerCase());
      continue;
    }
    if (choice.method === "push" && spec.id === "releaseRatePpm" && typeof value === "number") {
      parts.push(`pace ${(value / PPM).toFixed(2)}`);
      continue;
    }
    if (typeof value === "number") parts.push(spec.unit === "cards" || spec.unit === "jobs" ? valueWords(spec, value) : `${words.label.toLowerCase()} ${valueWords(spec, value)}`);
    else if (Array.isArray(value)) parts.push(`${PARAM_WORDS[choice.method]?.[spec.id]?.short ?? words.label.toLowerCase()} ${value.join("/")}`);
  }
  return parts.length ? `${methodName(choice.method)}, ${parts.join(", ")}` : methodName(choice.method);
}
