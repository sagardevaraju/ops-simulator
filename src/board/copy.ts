/**
 * Every word the hand play screen shows. Plain and second person, like an instructor at the table.
 * Rule wording is a plain retelling of the CONWIP rules in src/methods/conwip.ts (Class 02, slide 34).
 */
import type { CheckResult, Difference } from "./checkRound";
import type { Outcome } from "./session";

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

export function zoneWords(zone: string): string {
  if (zone === "shipped") return "the shipped count";
  if (zone.startsWith("box.")) return "the free card tray";
  const [kind, k] = zone.split(".");
  if (kind === "machine") return `Station ${k}'s machine`;
  if (kind === "inbound") return `the pile waiting for Station ${k}`;
  if (kind === "outbound") return Number(k) === 3 ? "the finished pile at the dock" : `the finished pile after Station ${k}`;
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
  "S.extra_move": "Nothing in the rules calls for this move.",
};

export const STEP_FOR_RULE: Record<string, string> = {
  "CW.finish": "finish",
  "CW.start": "start the next job",
  "CW.ship": "ship",
  "CW.release": "bring in new jobs",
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

/** The sentence the screen says after each step. */
export function outcomeWords(o: Outcome): string {
  switch (o.kind) {
    case "finished":
      return o.station === 3
        ? "The packer finished. The job is on the finished pile, ready to ship."
        : `Station ${o.station} finished. The job slid over to the pile waiting for Station ${o.station + 1}, card and all.`;
    case "missed":
      return `Station ${o.station} didn't finish this round. The job stays in the machine for another try next round.`;
    case "down":
      return `Station ${o.station} is broken down, so its job can't finish this round.`;
    case "empty":
      return `Station ${o.station}'s machine is empty, so there was nothing to finish.`;
    case "alreadyTried":
      return `Station ${o.station} already had its try this round. Each machine gets one try a round.`;
    case "started":
      return `Station ${o.station} loaded the next job. It gets its first try next round.`;
    case "busy":
      return `Station ${o.station}'s machine already holds a job, so nothing new can start.`;
    case "nothingWaiting":
      return `No job is waiting for Station ${o.station}, so its machine stays empty.`;
    case "shipped":
      return o.count === 1 ? "One job shipped. Its card rides back to the front of the line." : `${o.count} jobs shipped. Their cards ride back to the front of the line.`;
    case "nothingToPass":
      return o.station === 3 ? "Nothing is finished yet, so there's nothing to ship." : "Nothing to pass on here.";
    case "released":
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
      return `Station ${o.station} will go down at the start of next round and stay down until you bring it back up.`;
    case "holdReleased":
      return o.cancelled
        ? `Station ${o.station} won't go down after all.`
        : `Station ${o.station} will be back up at the start of next round.`;
    case "rewound":
      return `Back to the start of round ${o.toRound}.`;
  }
}
