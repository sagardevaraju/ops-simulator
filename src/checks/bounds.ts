/** Best case as a bound, and Little's Law from measured job times. */
import { runGame } from "../core/engine";
import { conwip, push } from "../methods";
import { line, over, replicate, runOf, SE_LIMIT, t0 } from "./common";
import { fmt, type CaseResult, type Check } from "./types";

/**
 * The same replications and run lengths as tests/oracle/conwip_push.test.ts. A first version used 10
 * replications of 3,000 rounds, and its one card case failed at 4 standard errors because 10
 * replications estimate the standard error poorly. At 200 replications the same case reads within 1.
 */
const BOUND = { reps: 10, run: { horizon: 10_000, warmUp: 1_000 } };
const ONE_CARD = { reps: 30, run: { horizon: 20_000, warmUp: 2_000 } };

export const bestCase: Check = {
  id: "best-case",
  group: "Course laws",
  title: "Output never beats the best case min(W / T0, p / k)",
  evidence: "course law",
  tier: "slow",
  checkedBySagar: null,
  note: "T0 is k / p per station plus, under literal, one round per station. At capacity 1 the bound is met exactly, W / 6 literal and W / 3 none. Under randomness a mean may pass the bound only by sampling noise, at most 3.5 standard errors.",
  run(): CaseResult[] {
    const out: CaseResult[] = [];
    for (const handOff of ["literal", "none"] as const) {
      for (const w of [1, 2, 3, 4, 6, 8]) {
        const { metrics } = runGame(conwip, runOf({ handOff, params: { cards: w } }), { horizon: 2_000, warmUp: 200 });
        const want = Math.min(w / t0(handOff, 3, 1, 1), 1);
        out.push({ name: `${handOff}, capacity 1, ${w} cards`, expected: fmt(want, 6), actual: fmt(metrics.throughput, 6), pass: Math.abs(metrics.throughput - want) < 1e-12 });
      }
      for (const [p, k] of [[800_000, 1], [500_000, 1], [800_000, 2]] as const) {
        const rate = p / 1e6 / k;
        const time = t0(handOff, 3, p / 1e6, k);
        for (const w of [1, 3, 6, 12]) {
          const run = runOf({ handOff, stations: line(3, p, k), params: { cards: w } });
          const { mean, se } = over(replicate(conwip, run, BOUND.reps, BOUND.run), (m) => m.throughput);
          const bound = Math.min(w / time, rate);
          const name = `${handOff}, p ${p / 1e6}, k ${k}, ${w} cards`;
          out.push({ name, expected: `at most ${fmt(bound)}`, actual: `${fmt(mean)} (se ${fmt(se, 5)})`, pass: mean <= bound + SE_LIMIT * se });
          if (w === 1) {
            const one = over(replicate(conwip, run, ONE_CARD.reps, ONE_CARD.run), (m) => m.throughput);
            out.push({ name: `${name}: one card runs at exactly 1 / T0`, expected: fmt(1 / time), actual: `${fmt(one.mean)} (se ${fmt(one.se, 5)})`, pass: Math.abs(one.mean - 1 / time) <= SE_LIMIT * one.se });
          }
        }
      }
    }
    return out;
  },
};

export const littlesLaw: Check = {
  id: "littles-law",
  group: "Course laws",
  title: "Little's Law holds on measured job times, within 1%",
  evidence: "course law",
  tier: "fast",
  checkedBySagar: null,
  note: "Throughput times measured floor cycle time against floor WIP sampled each round, and with an order stream, throughput times customer wait against open orders, the outside backlog plus the floor. On runs where both settle. A check, never used to compute either side.",
  run(): CaseResult[] {
    const cases = [
      { name: "CONWIP 4 cards, literal, p 0.8", module: conwip, run: runOf({ stations: line(3, 800_000), params: { cards: 4 } }) },
      { name: "CONWIP 9 cards, none, k 2", module: conwip, run: runOf({ handOff: "none", stations: line(3, 900_000, 2), params: { cards: 9 } }) },
      { name: "push 0.6, even, p 0.8, none", module: push, run: runOf({ handOff: "none", stations: line(3, 800_000), params: { onArrival: 0, releaseRatePpm: 600_000 } }) },
      { name: "release on arrival, random orders 0.6, literal", module: push, run: runOf({ stations: line(3, 800_000), orders: { pattern: "random", ratePpm: 600_000 }, params: { onArrival: 1, releaseRatePpm: 0 } }) },
      // A cap of 3 ships at most 3 / 6.75 = 0.444 a round under literal at 0.8, so orders of 0.35 build a settled outside backlog.
      { name: "CONWIP 3 cards, literal, random orders 0.35, with an outside backlog", module: conwip, run: runOf({ stations: line(3, 800_000), orders: { pattern: "random", ratePpm: 350_000 }, params: { cards: 3 } }) },
    ];
    const out: CaseResult[] = [];
    for (const { name, module, run } of cases) {
      const { metrics } = runGame(module, run, { horizon: 20_000, warmUp: 2_000 });
      const gap = Math.abs((metrics.littleWip ?? Number.NaN) - metrics.floorWip) / metrics.floorWip;
      out.push({ name: `${name}: floor`, expected: `${fmt(metrics.floorWip)} within 1%`, actual: `${fmt(metrics.throughput)} x ${fmt(metrics.floorCycleTime)} = ${fmt(metrics.littleWip)}`, pass: gap < 0.01 });
      if (run.orders.pattern !== "none") {
        const total = Math.abs((metrics.littleTotal ?? Number.NaN) - metrics.openOrders) / metrics.openOrders;
        out.push({ name: `${name}: open orders, backlog ${fmt(metrics.backlog, 2)}`, expected: `${fmt(metrics.openOrders)} within 1%`, actual: `${fmt(metrics.throughput)} x ${fmt(metrics.customerWait)} = ${fmt(metrics.littleTotal)}`, pass: total < 0.01 && metrics.littleTotal !== null });
      }
    }
    return out;
  },
};
