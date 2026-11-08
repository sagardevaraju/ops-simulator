/**
 * What a level end says about the player's own game, by mode. Every sentence is read off the
 * player's board, never assumed: a claim about why the line ran at a pace is said only when the
 * rounds show that pace. The reasons come from docs/rule_table.md, "What the literal traces show".
 */
import type { Summary } from "../core/types";
import { MODE_COPY } from "./copy";
import type { HandSession } from "./session";

function jobs(n: number): string {
  return n === 1 ? "1 job" : `${n} jobs`;
}

/** Jobs shipped in each round, from the running totals. */
export function perRound(rounds: readonly Summary[]): number[] {
  return rounds.map((r, i) => r.shipped - (i === 0 ? 0 : rounds[i - 1]!.shipped));
}

/** True when the last n rounds shipped one job every other round. */
function everyOther(per: number[], n = 4): boolean {
  const last = per.slice(-n);
  return last.length === n && last.reduce((a, b) => a + b, 0) === n / 2 && last.every((x) => x <= 1);
}

/**
 * Stations that were down for at least one round the line played, in order. A press that was
 * cancelled before the round started never took a machine down, so only the rounds count.
 */
export function stationsTakenDown(session: HandSession): number[] {
  const played = Math.min(session.round, MODE_COPY[session.mode].rounds);
  const out: number[] = [];
  for (const k of [1, 2, 3]) {
    const down = session.game.roundStarts.slice(0, played).some((start) => (start.heldBy[k] ?? 0) > 0 || (start.downLeft[k] ?? 0) > 0);
    if (down) out.push(k);
  }
  return out;
}

/** The lesson paragraphs for a mode other than CONWIP, which keeps its own level end. */
export function modeLesson(session: HandSession, rounds: readonly Summary[]): string[] {
  const per = perRound(rounds);
  const state = session.state;
  const down = stationsTakenDown(session);
  const downWords = down.length === 1 ? `Station ${down[0]}` : down.map((k) => `Station ${k}`).join(" and ");
  const lines: string[] = [];
  switch (session.mode) {
    case "push": {
      const first = rounds[0]?.wip ?? 0;
      const last = rounds[rounds.length - 1]?.wip ?? 0;
      lines.push(`Station 1 brought in a new job every round, whatever was happening down the line. The floor went from ${jobs(first)} after round 1 to ${jobs(last)} at the end.`);
      if (down.length > 0) {
        lines.push(`While ${downWords} was down, new jobs kept coming anyway and piled up in front of it. Nothing in push tells Station 1 to stop.`);
      } else {
        lines.push("Play it again and take a machine down for a few rounds. Push keeps bringing jobs in anyway, so watch the pile grow. Then try the same with CONWIP.");
      }
      break;
    }
    case "kanban1": {
      if (everyOther(per)) {
        lines.push(
          "It shipped one job every other round. Stations 1 and 3 have just one card each, and each waits a round to get it back. Station 1's card comes home when Station 2 takes the job, a round later. Station 3's card comes home when it ships, and that's after its turn to start the next job.",
          "Spread the same 7 cards as 1 raw card and 2 at each station, and this line ships a job every round.",
        );
      }
      if (down.length > 0) lines.push(`You took ${downWords} down along the way. Even so, the floor never held more than ${jobs(Math.max(...rounds.map((r) => r.wip)))} at the end of a round, because every job needs a card.`);
      break;
    }
    case "kanban2": {
      const firstSlow = per.findIndex((n, i) => i >= 2 && n === 0);
      if (everyOther(per)) {
        lines.push(
          firstSlow > 0
            ? `It started fast, living off the jobs already on the floor. From round ${firstSlow + 1} it shipped one job every other round.`
            : "By the end it shipped one job every other round.",
          "Station 1 has just one pink card. It comes back only when Station 2 fetches the finished job, a round later. So Station 1 starts a job only every other round, and the line can't beat that.",
          "Turn one of Station 1's blue cards into a pink one, and the same 12 cards ship a job every round.",
        );
      }
      if (down.length > 0) lines.push(`You took ${downWords} down along the way. Even so, the floor never held more than ${jobs(Math.max(...rounds.map((r) => r.wip)))} at the end of a round, because every job needs a card.`);
      break;
    }
    case "mrp": {
      const released = state.nextJobId - 1 - 7;
      const waiting = state.zones["inbound.1"]?.length ?? 0;
      const there = waiting + (state.zones["machine.1"]?.length ?? 0);
      lines.push(
        `The plan brought in ${jobs(released)}, but each machine finishes at most one job a round. So the jobs piled up at Station 1: ${jobs(there)} were there at the end, ${waiting} waiting and ${there - waiting} in its machine.`,
        "The plan was made in advance and never looked at the floor. That's the trouble with pushing work by a schedule.",
      );
      if (down.length > 0) lines.push(`While ${downWords} was down, the plan kept sending jobs anyway.`);
      break;
    }
    case "conwip":
      break;
  }
  return lines;
}
