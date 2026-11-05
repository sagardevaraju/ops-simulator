/**
 * Every word the hand play screen shows. Plain and second person, like an instructor at the table.
 * Rule wording is a plain retelling of each module's rules in src/methods (Class 02, slides 22 to 37,
 * and Week 04, slide 52 for push). Nothing here decides a rule: the engine does.
 */
import type { CheckResult, Difference } from "./checkRound";
import type { ModeId, Outcome } from "./session";

/** What a player reads about one way to run the line, before and after playing it. */
export type ModeCopy = {
  /** The name in the picker and the top plate. */
  name: string;
  /** One line under the name in the picker. */
  pick: string;
  /** The level's title on the top plate. */
  title: string;
  /** The goal on the top plate. */
  goal: string;
  /** The intro, a few short paragraphs. */
  intro: string[];
  /** The rules in plain words, one line per step, in the order a station takes them. */
  rules: string[];
  /** Rounds in the level. */
  rounds: number;
  /** Where the slide start comes from, said plainly. */
  start: string;
};

export const MODE_COPY: Record<ModeId, ModeCopy> = {
  push: {
    name: "Push",
    pick: "New jobs go in at a steady pace, whatever is on the floor.",
    title: "Push at a steady pace",
    goal: "Goal: run 8 rounds, then try taking a machine down",
    intro: [
      "Station 1 brings in one new job every round, no matter what. Nobody checks whether the line can keep up.",
      "That's push: the plan sets the pace, and the floor takes whatever comes.",
    ],
    rules: [
      "Finish the job in your machine. It moves to the next station's pile.",
      "If your machine is empty, start the next waiting job.",
      "Station 3 ships every job it finished.",
      "Station 1 brings in one new job every round.",
    ],
    rounds: 8,
    start: "You start with 7 jobs on the floor, placed as in class.",
  },
  conwip: {
    name: "CONWIP",
    pick: "A fixed number of cards caps how many jobs are on the floor.",
    title: "Learn the line",
    goal: "Goal: keep jobs flowing for 8 rounds",
    intro: [
      "This line runs on CONWIP: every job on the floor carries one of 7 cards, so a new job comes in only when a job ships and frees up its card.",
      "Stations take turns from the end of the line back to the start: 3, then 2, then 1. Click a station's machine and piles to work its turn.",
    ],
    rules: [
      "Finish the job in your machine. It moves on with its card.",
      "If your machine is empty, start the next waiting job. It already has its card.",
      "Station 3 ships every job it finished, and each card goes back to the front of the line.",
      "Station 1 brings in one new job for each free card, and no more.",
    ],
    rounds: 8,
    start: "You start with all 7 cards on jobs, placed as on slide 33.",
  },
  kanban1: {
    name: "1 card Kanban",
    pick: "Each station has its own cards, and starts a job only with one of them.",
    title: "1 card Kanban",
    goal: "Goal: keep jobs flowing for 8 rounds",
    intro: [
      "Every station keeps its own cards. To start a job, a station puts one of its own cards on it. That card comes home when the next station takes the job.",
      "Station 1 also has raw cards. Each free raw card brings one new job in from raw stock.",
      "The cards are spread as in class: 3 raw cards, then 1 at Station 1, 2 at Station 2 and 1 at Station 3. Each card shows the number of the station that owns it.",
    ],
    rules: [
      "Finish the job in your machine. It moves on to the next station's pile with its card.",
      "If your machine is empty and one of your own cards is free, start the next waiting job. Its old card goes home, and yours goes on.",
      "Station 3 ships every job it finished and keeps the card.",
      "Station 1 brings in one new job for each free raw card.",
    ],
    rounds: 8,
    start: "You start from the class setup on slide 30.",
  },
  kanban2: {
    name: "2 card Kanban",
    pick: "Production cards let a station make a job. Move cards let it fetch one.",
    title: "2 card Kanban",
    goal: "Goal: keep jobs flowing for 12 rounds",
    intro: [
      "Each station has two kinds of cards. A pink production card lets it start a job. A blue move card lets it fetch a finished job from the station before it.",
      "A finished job waits on its station's finished pile until the next station fetches it. Station 1's move cards fetch new jobs from raw stock.",
      "The cards are spread as in class: 1, 2 and 2 production cards, and 4, 1 and 2 move cards, at Stations 1, 2 and 3.",
    ],
    rules: [
      "Finish the job in your machine and put it on your finished pile. It keeps its pink card.",
      "If your machine is empty and a pink card is free, start the next waiting job. Its blue card goes back in your box, and a pink one goes on.",
      "For each free blue card, fetch a finished job from the station before. Its pink card stays behind there.",
      "Station 3 ships its finished jobs and gets their pink cards back. Station 1 brings in one new job for each free blue card.",
    ],
    rounds: 12,
    start: "You start from the class setup on slide 26, with all 12 cards on jobs.",
  },
  mrp: {
    name: "MRP",
    pick: "A plan made in advance says how many jobs to start each round.",
    title: "Follow the plan",
    goal: "Goal: follow the plan for 8 rounds",
    intro: [
      "There are no cards here. A plan made in advance tells Station 1 how many new jobs to bring in each round: 4, 2, 2, 1, 4, 4, 4 and 4.",
      "The plan doesn't look at the floor. It assumes every machine keeps up. Watch where the jobs end up.",
    ],
    rules: [
      "Finish the job in your machine. It moves to the next station's pile.",
      "If your machine is empty, start the next waiting job.",
      "Station 3 ships every job it finished.",
      "Station 1 brings in exactly what the plan says for this round.",
    ],
    rounds: 8,
    start: "You start with 7 jobs on the floor, placed as in class.",
  },
};

export const STATION_NAMES: Record<number, string> = { 1: "press", 2: "robot arm", 3: "packer" };

export const COPY = {
  nameplate: "Hand play, CONWIP",
  title: "Run the line by hand",
  lede: "This line runs on CONWIP: every job on the floor carries one of 7 cards, so a new job comes in only when a job ships and frees up its card.",
  howTurns:
    "Stations take turns from the end of the line back to the start: 3, then 2, then 1. On its turn a station finishes its job, starts the next one and passes work on. Station 1 then brings in new jobs.",
  boardTitle: "The line, three stations and a dock",
  statRound: "Round",
  statShipped: "Shipped",
  statFloor: "Jobs on the floor",
  statCards: "Free cards",
  turnHeading: (station: number) => `Station ${station}'s turn`,
  turnSub: (round: number) => `Round ${round}`,
  stepFinish: "Finish the job",
  stepFinishHint: "Try to finish the job in the machine.",
  finishTried: "Done for this round. Each machine gets one try a round.",
  finishEmpty: "The machine is empty, so there's nothing to finish.",
  stepStart: "Start the next job",
  startBusy: "The machine already holds a job.",
  startAfterFinish: "Once the machine is empty, load the next waiting job.",
  startNothing: "No job is waiting for this machine.",
  shipNothing: "Nothing is finished yet.",
  passSomething: "Hand finished work to the next station.",
  releaseNone: "No card is free, so the rules bring in nothing.",
  stepStartHint: "Load a waiting job into the empty machine.",
  stepShip: "Ship finished jobs",
  stepShipHint: "Send them out the door and free their cards.",
  stepPass: "Pass work on",
  stepPassHint: "Nothing to pass here. A finished job already slid to the next pile.",
  stepRelease: "Bring in a job",
  stepReleaseHint: (free: number) => (free === 1 ? "1 card is free." : `${free} cards are free.`),
  done: (station: number) => (station > 1 ? `Done, over to Station ${station - 1}` : "Done, end the round"),
  playTurn: "Play this turn for me",
  playRound: "Play the round for me",
  playing: "Playing the round",
  check: "Check round",
  rewind: "Rewind a round",
  rewindNothing: "Nothing to rewind yet",
  checkHeading: "Check your work",
  checkIntro: "Check round plays the same game by the rules beside yours and tells you the first place they part ways.",
  breakHeading: "Break a machine",
  breakIntro: "Real machines break down. Pick one and it stops for a round or two, starting next round.",
  breakStation: "Machine",
  breakRounds: "For",
  breakButton: "Break it",
  tallyHeading: "Shipped by the end of each round",
  tallyEmpty: "Finish round 1 to start the tally.",
  restart: "Start over",
};

/** A card box in words: the free card tray in CONWIP, a station's own box under kanban. */
export function boxWords(box: string): string {
  const [, type, owner] = box.split(".");
  if (type === "C") return "the free card tray";
  if (type === "K") return owner === "0" ? "the raw card box" : `Station ${owner}'s card box`;
  if (type === "P") return `Station ${owner}'s pink card box`;
  if (type === "M") return owner === "1" ? "Station 1's blue card box at the front" : `Station ${owner}'s blue card box`;
  return "the card box";
}

export function zoneWords(zone: string): string {
  if (zone === "shipped") return "the shipped count";
  if (zone.startsWith("box.")) return boxWords(zone);
  const [kind, k] = zone.split(".");
  if (kind === "machine") return `Station ${k}'s machine`;
  if (kind === "inbound") return `the pile waiting for Station ${k}`;
  if (kind === "outbound") return Number(k) === 3 ? "the finished pile at the dock" : `Station ${k}'s finished pile`;
  return zone;
}

function jobs(n: number): string {
  return n === 0 ? "no jobs" : n === 1 ? "1 job" : `${n} jobs`;
}

function cards(n: number): string {
  return n === 0 ? "no cards" : n === 1 ? "1 card" : `${n} cards`;
}

/** What the rule says, retold plainly. */
export const RULE_WORDS: Record<string, string> = {
  "CW.finish": "When a machine finishes, the job moves on to the next pile with its card.",
  "CW.start": "If the machine is empty and a job is waiting, start it. The job already has its card.",
  "CW.ship": "Station 3 ships every finished job, and each card goes back to the front of the line.",
  "CW.release": "Station 1 brings in one new job for each free card, and no more.",
  "PU.finish": "When a machine finishes, the job moves on to the next pile.",
  "PU.start": "If the machine is empty and a job is waiting, start it.",
  "PU.ship": "Station 3 ships every finished job.",
  "PU.release": "Station 1 brings in one new job every round, no more and no fewer.",
  "PU.arrival": "Station 1 brings in every waiting order.",
  "MRP.finish": "When a machine finishes, the job moves on to the next pile.",
  "MRP.start": "If the machine is empty and a job is waiting, start it.",
  "MRP.ship": "Station 3 ships every finished job.",
  "MRP.release": "Station 1 brings in exactly what the plan says for this round, no more and no fewer.",
  "K1.finish": "When a machine finishes, the job moves on to the next pile with its card.",
  "K1.start": "A station starts a waiting job only with one of its own free cards. The job's old card goes home, and the station's card goes on.",
  "K1.ship": "Station 3 ships every finished job and keeps the card.",
  "K1.release": "Station 1 brings in one new job for each free raw card, and no more.",
  "K2.finish": "When a machine finishes, the job goes on the station's own finished pile with its pink card.",
  "K2.start": "A station starts a waiting job only with a free pink card. The job's blue card goes back in the box, and the pink one goes on.",
  "K2.move": "For each free blue card, a station fetches a finished job from the station before. The pink card stays behind there.",
  "K2.ship": "Station 3 ships every finished job, and its pink card goes back in Station 3's box.",
  "K2.release": "Station 1 brings in one new job for each free blue card, and no more.",
  "S.extra_move": "Nothing in the rules calls for this move.",
};

/** The step a rule belongs to, said as something a station does. */
export const STEP_FOR_RULE: Record<string, string> = {
  "CW.finish": "finish",
  "CW.start": "start the next job",
  "CW.ship": "ship",
  "CW.release": "bring in new jobs",
  "PU.finish": "finish",
  "PU.start": "start the next job",
  "PU.ship": "ship",
  "PU.release": "bring in a new job",
  "MRP.finish": "finish",
  "MRP.start": "start the next job",
  "MRP.ship": "ship",
  "MRP.release": "bring in the planned jobs",
  "K1.finish": "finish",
  "K1.start": "start the next job",
  "K1.ship": "ship",
  "K1.release": "bring in new jobs",
  "K2.finish": "finish",
  "K2.start": "start the next job",
  "K2.move": "fetch finished work",
  "K2.ship": "ship",
  "K2.release": "bring in new jobs",
};

export function differenceWords(d: Difference): string {
  const where = zoneWords(d.zone);
  const cap = where.charAt(0).toUpperCase() + where.slice(1);
  if (d.zone === "shipped") return `By now ${jobs(d.expected)} should have shipped, and ${jobs(d.actual)} did.`;
  if (d.zone.startsWith("box.")) return `${cap} should hold ${cards(d.expected)}, and it holds ${cards(d.actual)}.`;
  if (d.expectedCarded !== undefined && d.actualCarded !== undefined) {
    return `${cap} has the right number of jobs, but ${d.actualCarded} of them carry a card and ${d.expectedCarded} should.`;
  }
  return `${cap} should hold ${jobs(d.expected)}, and it holds ${jobs(d.actual)}.`;
}

export type CheckWords = { tone: "good" | "todo" | "wrong"; heading: string; body: string; rule: string | null };

export function checkWords(result: CheckResult): CheckWords {
  if (result.kind === "allRight") {
    return { tone: "good", heading: "All good so far", body: `Everything matches the rules through round ${result.round}, Station ${result.station}.`, rule: null };
  }
  if (result.kind === "stillToDo") {
    const steps = [...new Set(result.turnRules.map((r) => STEP_FOR_RULE[r]).filter(Boolean))];
    const plan = steps.length > 0 ? `This turn, the rules have Station ${result.station} ${listWords(steps as string[])}. ` : "";
    return { tone: "todo", heading: `Station ${result.station} still has work to do`, body: `Nothing is wrong yet. ${plan}${laterWords(result.first)}`, rule: null };
  }
  const body = differenceWords(result.first);
  return {
    tone: "wrong",
    heading: `Round ${result.round}, Station ${result.station} went off track`,
    body,
    rule: RULE_WORDS[result.rule] ?? null,
  };
}

/** A difference on the active turn, said as where the turn should end up. */
function laterWords(d: Difference): string {
  const where = zoneWords(d.zone);
  if (d.zone === "shipped") return `By the end of this turn ${jobs(d.expected)} should have shipped. So far ${jobs(d.actual)} have.`;
  if (d.expectedCarded !== undefined && d.actualCarded !== undefined) return `By the end of this turn ${d.expectedCarded} of the jobs in ${where} should carry a card. Right now ${d.actualCarded} do.`;
  const what = d.zone.startsWith("box.") ? cards : jobs;
  return `By the end of this turn ${where} should hold ${what(d.expected)}. Right now it holds ${what(d.actual)}.`;
}

function listWords(items: string[]): string {
  if (items.length <= 1) return items.join("");
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1]}`;
}

/** The sentence the screen says after each step, in the words of the mode being played. */
export function outcomeWords(o: Outcome, mode: ModeId = "conwip"): string {
  const cardWord = mode === "conwip" ? " card and all" : mode === "kanban1" ? " with its card" : "";
  switch (o.kind) {
    case "finished":
      if (mode === "kanban2") return o.station === 3 ? "The packer finished. The job is on the finished pile, ready to ship." : `Station ${o.station} finished. The job is on its finished pile, waiting for Station ${o.station + 1} to fetch it.`;
      return o.station === 3
        ? "The packer finished. The job is on the finished pile, ready to ship."
        : `Station ${o.station} finished. The job slid over to the pile waiting for Station ${o.station + 1},${cardWord}.`.replace(",.", ".");
    case "missed":
      return `Station ${o.station} didn't finish this round. The job stays in the machine for another try next round.`;
    case "down":
      return `Station ${o.station} is down, so its job can't finish this round.`;
    case "empty":
      return `Station ${o.station}'s machine is empty, so there was nothing to finish.`;
    case "alreadyTried":
      return `Station ${o.station} already had its try this round. Each machine gets one try a round.`;
    case "started":
      if (mode === "kanban1") return `Station ${o.station} put one of its cards on the next job and loaded it. The job's old card went home.`;
      if (mode === "kanban2") return `Station ${o.station} put a pink card on the next job and loaded it. Its blue card went back in the box.`;
      return `Station ${o.station} loaded the next job. It gets its first try next round.`;
    case "busy":
      return `Station ${o.station}'s machine already holds a job, so nothing new can start.`;
    case "nothingWaiting":
      if (mode === "kanban1") return `Station ${o.station} has no free card of its own, or no job is waiting, so its machine stays empty.`;
      if (mode === "kanban2") return `Station ${o.station} has no free pink card, or no job is waiting, so its machine stays empty.`;
      return `No job is waiting for Station ${o.station}, so its machine stays empty.`;
    case "shipped": {
      const what = o.count === 1 ? "One job shipped." : `${o.count} jobs shipped.`;
      const fetched = o.collected > 0 ? ` First the packer fetched ${o.collected === 1 ? "1 job" : `${o.collected} jobs`} from Station 2.` : "";
      if (mode === "conwip") return o.count === 1 ? "One job shipped. Its card rides back to the front of the line." : `${o.count} jobs shipped. Their cards ride back to the front of the line.`;
      if (mode === "kanban1") return `${what} ${o.count === 1 ? "Its card goes" : "Their cards go"} back in Station 3's box.`;
      if (mode === "kanban2") return `${fetched.trim()} ${what} ${o.count === 1 ? "Its pink card goes" : "Their pink cards go"} back in Station 3's box.`.trim();
      return what;
    }
    case "collected":
      return `Station ${o.station} fetched ${o.count === 1 ? "1 finished job" : `${o.count} finished jobs`} from Station ${o.station - 1} with its blue cards. The pink cards stayed behind.`;
    case "nothingToPass":
      if (mode === "kanban2" && o.station > 1) return o.station === 3 ? "Nothing to fetch or ship right now." : "Nothing to fetch right now. You need a free blue card and a finished job at the station before.";
      return o.station === 3 ? "Nothing is finished yet, so there's nothing to ship." : "Nothing to pass on here.";
    case "released":
      if (mode === "push" || mode === "mrp") return "A new job came in from raw stock.";
      if (mode === "kanban1") return o.withCard ? `A new job came in with a raw card. ${o.freeLeft === 0 ? "That was the last free raw card." : `${cards(o.freeLeft)} still free.`}` : "A new job came in, but no raw card was free, so it has none.";
      if (mode === "kanban2") return o.withCard ? `A new job came in with a blue card. ${o.freeLeft === 0 ? "That was the last free one." : `${cards(o.freeLeft)} still free.`}` : "A new job came in, but no blue card was free, so it has none.";
      return o.withCard
        ? `A new job came in with a card. ${o.freeLeft === 0 ? "That was the last free card." : `${cards(o.freeLeft)} still free.`}`
        : "A new job came in, but no card was free, so it has none.";
    case "turnOver":
      return `Over to Station ${o.next}.`;
    case "roundOver":
      return `Round ${o.round} is done. ${o.shippedThisRound === 1 ? "1 job" : jobs(o.shippedThisRound).replace(/^no jobs/, "No jobs")} shipped this round.`;
    case "breakdownSet":
      return `Station ${o.station} will break down at the start of next round, for ${o.rounds === 1 ? "1 round" : `${o.rounds} rounds`}.`;
    case "holdSet":
      return `Station ${o.station} goes down at the start of next round and stays down until you bring it back up.`;
    case "holdReleased":
      return o.cancelled ? `Station ${o.station} won't go down after all.` : `Station ${o.station} will be back up at the start of next round.`;
    case "rewound":
      return `Back to the start of round ${o.toRound}.`;
  }
}

/** The words for a machine's hold status, on its tag and its button. */
export const HOLD_WORDS = {
  takeDown: "Take down",
  bringUp: "Bring up",
  cancel: "Cancel the take down",
  keepDown: "Keep it down",
  tagDown: "Down",
  tagGoingDown: "Goes down next round",
  tagComingUp: "Back up next round",
  comingUp: "Coming back up",
  heading: "Take machines down",
  intro: "Real machines go down. Take one down and it stops at the start of next round. It stays down until you bring it back up.",
  label: (station: number, status: "up" | "goingDown" | "held" | "comingUp") =>
    status === "up" ? `Take Station ${station} down` : status === "goingDown" ? `Keep Station ${station} up` : status === "held" ? `Bring Station ${station} back up` : `Keep Station ${station} down`,
};
