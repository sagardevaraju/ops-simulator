/** Jobs and cards are never lost and counts are never negative, checked at the end of every round. */
import { runGame } from "../core/engine";
import type { Module, RunSettings, State } from "../core/types";
import { conwip, push } from "../methods";
import { line, runOf } from "./common";
import type { CaseResult, Check } from "./types";

type Case = { name: string; module: Module; run: RunSettings; cards: number | null };

const CASES: Case[] = [
  { name: "CONWIP 5 cards, literal, random orders 0.6, an outage", module: conwip, cards: 5,
    run: runOf({ params: { cards: 5 }, stations: line(3, 800_000), orders: { pattern: "random", ratePpm: 600_000 }, breakdownWindows: [{ station: 2, fromRound: 100, rounds: 30 }] }) },
  { name: "CONWIP 9 cards, none, five stations, random breakdowns", module: conwip, cards: 9,
    run: runOf({ params: { cards: 9 }, lineLength: 5, handOff: "none", stations: line(5, 700_000).map((s) => ({ ...s, breakdownStartPpm: 20_000, breakdownLengthRounds: 5 })) }) },
  { name: "push 0.7, random pacing, steady orders 0.65", module: push, cards: null,
    run: runOf({ params: { onArrival: 0, releaseRatePpm: 700_000 }, stations: line(3, 750_000), releasePacing: "random", orders: { pattern: "steady", ratePpm: 650_000 } }) },
  { name: "push 0.9 over capacity 0.6, the floor grows", module: push, cards: null,
    run: runOf({ params: { onArrival: 0, releaseRatePpm: 900_000 }, stations: line(3, 600_000), handOff: "none" }) },
  { name: "release on arrival, random orders 0.5, k = 2", module: push, cards: null,
    run: runOf({ params: { onArrival: 1, releaseRatePpm: 0 }, stations: line(3, 800_000, 2), orders: { pattern: "random", ratePpm: 300_000 } }) },
];

function problems(state: State, cards: number | null): string | null {
  const made = state.nextJobId - 1;
  const floor = made - state.shipped;
  let inZones = 0;
  for (const id in state.zones) inZones += state.zones[id]!.length;
  if (floor < 0) return `negative floor WIP ${floor} in round ${state.round}`;
  if (inZones !== floor) return `${inZones} jobs in zones and ${floor} on the floor in round ${state.round}`;
  if (state.backlog) {
    if (state.backlog.length < 0) return `negative backlog in round ${state.round}`;
    if (state.ordersIn !== state.backlog.length + made) return `orders in ${state.ordersIn}, waiting ${state.backlog.length}, released ${made}`;
  }
  if (cards !== null) {
    let onJobs = 0;
    for (const id in state.jobs) if (state.jobs[id]!.card) onJobs++;
    let free = 0;
    for (const box in state.boxes) free += state.boxes[box]!;
    if (onJobs + free !== cards) return `${onJobs} cards on jobs and ${free} free, of ${cards}, in round ${state.round}`;
  }
  return null;
}

export const conservation: Check = {
  id: "conservation",
  group: "Conservation",
  title: "Jobs and cards are conserved and no count goes negative",
  evidence: "conservation",
  tier: "fast",
  checkedBySagar: null,
  note: "Every round of each run is checked: released equals shipped plus the floor, orders in equals waiting plus released, and cards on jobs plus free cards equals the cap.",
  run(): CaseResult[] {
    return CASES.map(({ name, module, run, cards }) => {
      let first: string | null = null;
      let rounds = 0;
      runGame(module, run, {
        horizon: 2_000,
        warmUp: 200,
        sink: {
          shipped() {},
          endRound(state) {
            rounds++;
            first ??= problems(state, cards);
          },
        },
      });
      return { name, expected: "no problem in 2,000 rounds", actual: first ?? `${rounds} rounds, no problem`, pass: first === null && rounds === 2_000 };
    });
  },
};
