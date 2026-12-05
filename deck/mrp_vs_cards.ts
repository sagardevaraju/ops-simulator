/**
 * The deck's MRP against cards comparison, replicated. The README's table is one Watch run of about
 * 156 rounds. This file plays the same comparison many times, each time on fresh luck, through the
 * very model the Watch screen uses (SimLine in src/ui/simModel.ts, which runs whole rounds through the
 * engine's runRound). Every line in one replication gets the same seed, so they share orders and
 * breakdowns exactly, as two lines on the Watch screen do. Nothing here decides a rule.
 *
 * Figures at a round are read the way the Watch Summary reads them: jobs shipped a round, time on the
 * floor and time from order to shipment are averages over the last SIM.window (50) rounds, and jobs on
 * the floor and orders waiting are counts at that round. Each figure is reported as a mean over the
 * replications with a 95% interval for the mean (mean plus or minus 1.96 standard errors). Differences
 * between two lines are paired by replication, since both ran on the same luck.
 *
 * From the repository root:
 *
 *   npx --yes tsx@4.23.11 deck/mrp_vs_cards.ts
 *
 * That writes deck/mrp_vs_cards.json, which deck/build_deck.py reads. Add --quick for 50 replications.
 */
import { writeFileSync } from "node:fs";
import { breakdownPpmEvery, floorJobs, lineCapacity, SIM, SimLine, type LineChoice, type Shared } from "../src/ui/simModel";

const quick = process.argv.includes("--quick");
const REPLICATIONS = quick ? 50 : 2_000;
/** Fresh luck for each replication: BASE_SEED + r. Not the Watch screen's own first seed, which is reported on its own. */
const BASE_SEED = 20_261_205;
/** The README's single run stopped at about this round. */
const README_ROUND = 156;
/** The longest MRP's plan runs on the Watch screen: 8 rounds repeated up to round 200. */
const HORIZON = 200;
/** Rounds the trajectory chart samples. */
const SAMPLE_EVERY = 5;
/** The long run for the Little's Law check on the card line: rounds after a warm up. */
const LONG_WARM = 500;
const LONG_ROUNDS = 20_000;
const LONG_SEEDS = quick ? 3 : 20;

type Scenario = { id: string; words: string; shared: Shared };

/** The README's settings: orders 0.95 a round, each machine down about once every 30 rounds for 5 rounds. */
const BUSY: Scenario = { id: "busy", words: "orders 0.95 a round, breakdowns once every 30 rounds for 5 rounds", shared: { ordersPpm: 950_000, breakdownPpm: breakdownPpmEvery(30), breakdownRounds: 5 } };
/** The same line with orders below what it can finish, for contrast. */
const SLACK: Scenario = { id: "slack", words: "orders 0.50 a round, same breakdowns", shared: { ordersPpm: 500_000, breakdownPpm: breakdownPpmEvery(30), breakdownRounds: 5 } };

const LINES: { id: string; name: string; choice: LineChoice }[] = [
  { id: "mrp", name: "MRP, plan 4/2/2/1/4/4/4/4", choice: { method: "mrp", params: { schedule: [4, 2, 2, 1, 4, 4, 4, 4] } } },
  { id: "conwip", name: "CONWIP, 12 cards", choice: { method: "conwip", params: { cards: 12 } } },
  { id: "kanban1", name: "1 card kanban, cards 3/5/5/5", choice: { method: "kanban1", params: { cards: [3, 5, 5, 5] } } },
  { id: "kanban2", name: "2 card kanban, production 2/3/3, move 2/3/3", choice: { method: "kanban2", params: { production: [2, 3, 3], move: [2, 3, 3] } } },
];

/** What the Watch Summary shows at a round, plus whole run counts. */
type Reading = {
  shipped: number;
  floor: number;
  waiting: number;
  rate: number;
  floorTime: number | null;
  orderTime: number | null;
  /** Average jobs on the floor over the last 50 rounds, end of round counts, for Little's Law. */
  floorAvg: number;
};

function read(line: SimLine): Reading {
  const w = SIM.window;
  const recent = line.history.slice(-w);
  return {
    shipped: line.state.shipped,
    floor: line.floor,
    waiting: line.waiting,
    rate: line.shippedRate(w) ?? 0,
    floorTime: line.startToFinish(w),
    orderTime: line.orderToShip(w),
    floorAvg: recent.reduce((s, r) => s + r.floor, 0) / recent.length,
  };
}

type Interval = { mean: number; lo: number; hi: number; n: number };

function interval(values: number[]): Interval {
  const n = values.length;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const variance = n > 1 ? values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1) : 0;
  const half = 1.96 * Math.sqrt(variance / n);
  return { mean, lo: mean - half, hi: mean + half, n };
}

function percentiles(values: number[]): { p10: number; p50: number; p90: number } {
  const sorted = values.slice().sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
  return { p10: at(0.1), p50: at(0.5), p90: at(0.9) };
}

const KEYS = ["shipped", "floor", "waiting", "rate", "floorTime", "orderTime", "floorAvg"] as const;

function summarize(readings: Reading[]) {
  const out: Record<string, Interval & { p10: number; p50: number; p90: number }> = {};
  for (const key of KEYS) {
    const values = readings.map((r) => r[key]).filter((v): v is number => v !== null);
    out[key] = { ...interval(values), ...percentiles(values) };
  }
  return out;
}

function runScenario(scenario: Scenario) {
  const atReadme: Record<string, Reading[]> = {};
  const atEnd: Record<string, Reading[]> = {};
  const littles: Record<string, number[]> = {};
  const samples = Math.floor(HORIZON / SAMPLE_EVERY);
  const traj: Record<string, { floor: number[]; waiting: number[] }> = {};
  for (const l of LINES) {
    atReadme[l.id] = [];
    atEnd[l.id] = [];
    littles[l.id] = [];
    traj[l.id] = { floor: new Array(samples).fill(0), waiting: new Array(samples).fill(0) };
  }
  for (let r = 0; r < REPLICATIONS; r++) {
    const seed = BASE_SEED + r;
    for (const l of LINES) {
      const line = new SimLine(l.choice, scenario.shared, seed);
      while (line.rounds < HORIZON) {
        line.step();
        if (line.rounds % SAMPLE_EVERY === 0) {
          const i = line.rounds / SAMPLE_EVERY - 1;
          traj[l.id]!.floor[i]! += line.floor;
          traj[l.id]!.waiting[i]! += line.waiting;
        }
        if (line.rounds === README_ROUND) {
          const reading = read(line);
          atReadme[l.id]!.push(reading);
          // Little's Law over the last 50 rounds: throughput times time on the floor, over the average floor.
          if (reading.floorTime !== null && reading.floorAvg > 0) littles[l.id]!.push((reading.rate * reading.floorTime) / reading.floorAvg);
        }
      }
      atEnd[l.id]!.push(read(line));
    }
  }
  const paired = (a: string, b: string, key: (typeof KEYS)[number], at: Record<string, Reading[]>) => {
    const diffs: number[] = [];
    at[a]!.forEach((ra, i) => {
      const va = ra[key];
      const vb = at[b]![i]![key];
      if (va !== null && vb !== null) diffs.push(va - vb);
    });
    return interval(diffs);
  };
  const pairs = (at: Record<string, Reading[]>) =>
    Object.fromEntries(
      LINES.filter((l) => l.id !== "mrp").map((l) => [
        l.id,
        Object.fromEntries(KEYS.map((k) => [k, paired("mrp", l.id, k, at)])),
      ]),
    );
  // Share of replications where MRP's order to ship time came out below the card line's.
  const mrpFaster = (at: Record<string, Reading[]>, other: string) => {
    let n = 0;
    let wins = 0;
    at.mrp!.forEach((ra, i) => {
      const rb = at[other]![i]!;
      if (ra.orderTime === null || rb.orderTime === null) return;
      n++;
      if (ra.orderTime < rb.orderTime) wins++;
    });
    return n ? wins / n : null;
  };
  return {
    id: scenario.id,
    words: scenario.words,
    shared: scenario.shared,
    ordersPerRound: scenario.shared.ordersPpm / 1_000_000,
    capacityPerRound: lineCapacity(scenario.shared),
    lines: LINES.map((l) => ({
      id: l.id,
      name: l.name,
      atReadmeRound: summarize(atReadme[l.id]!),
      atHorizon: summarize(atEnd[l.id]!),
      littleRatio: littles[l.id]!.length ? interval(littles[l.id]!) : null,
      trajectory: {
        round: Array.from({ length: samples }, (_, i) => (i + 1) * SAMPLE_EVERY),
        floor: traj[l.id]!.floor.map((v) => v / REPLICATIONS),
        waiting: traj[l.id]!.waiting.map((v) => v / REPLICATIONS),
      },
    })),
    mrpMinusOther: { atReadmeRound: pairs(atReadme), atHorizon: pairs(atEnd) },
    mrpOrderTimeBelow: Object.fromEntries(LINES.filter((l) => l.id !== "mrp").map((l) => [l.id, { atReadmeRound: mrpFaster(atReadme, l.id), atHorizon: mrpFaster(atEnd, l.id) }])),
  };
}

/** The card line run long, on the busy settings, so Little's Law is read on a line that has settled. */
function longCardRun() {
  const ratios: number[] = [];
  const rows: { seed: number; throughput: number; floorTime: number; floorAvg: number }[] = [];
  for (let k = 0; k < LONG_SEEDS; k++) {
    const seed = BASE_SEED + 100_000 + k;
    const line = new SimLine(LINES[1]!.choice, BUSY.shared, seed);
    while (line.rounds < LONG_WARM) line.step();
    const before = line.state.shipped;
    let floorSum = 0;
    let timeSum = 0;
    let count = 0;
    for (let i = 0; i < LONG_ROUNDS; i++) {
      const rec = line.step();
      floorSum += rec.floor;
      timeSum += rec.cycleSum;
      count += rec.shipped;
    }
    const throughput = (line.state.shipped - before) / LONG_ROUNDS;
    const floorTime = timeSum / count;
    const floorAvg = floorSum / LONG_ROUNDS;
    rows.push({ seed, throughput, floorTime, floorAvg });
    ratios.push((throughput * floorTime) / floorAvg);
  }
  return {
    warmRounds: LONG_WARM,
    rounds: LONG_ROUNDS,
    seeds: LONG_SEEDS,
    throughput: interval(rows.map((r) => r.throughput)),
    floorTime: interval(rows.map((r) => r.floorTime)),
    floorAvg: interval(rows.map((r) => r.floorAvg)),
    ratio: interval(ratios),
  };
}

/** CONWIP's long run on the busy settings at several card counts: what each card count ships and holds. */
const SWEEP_CARDS = [4, 6, 8, 10, 12, 16, 20, 24, 32, 48];
const SWEEP_ROUNDS = quick ? 2_000 : 10_000;
function cardSweep() {
  return SWEEP_CARDS.map((cards) => {
    const throughputs: number[] = [];
    const times: number[] = [];
    for (let k = 0; k < LONG_SEEDS; k++) {
      const line = new SimLine({ method: "conwip", params: { cards } }, BUSY.shared, BASE_SEED + 200_000 + k);
      while (line.rounds < LONG_WARM) line.step();
      const before = line.state.shipped;
      let timeSum = 0;
      let count = 0;
      for (let i = 0; i < SWEEP_ROUNDS; i++) {
        const rec = line.step();
        timeSum += rec.cycleSum;
        count += rec.shipped;
      }
      throughputs.push((line.state.shipped - before) / SWEEP_ROUNDS);
      times.push(timeSum / count);
    }
    return { cards, throughput: interval(throughputs), floorTime: interval(times) };
  });
}

/** The Watch screen's own first luck, SIM.seed, played to the README's round, for comparison with its single run. */
function watchFirstLuck() {
  return LINES.map((l) => {
    const line = new SimLine(l.choice, BUSY.shared, SIM.seed);
    while (line.rounds < README_ROUND) line.step();
    return { id: l.id, seed: SIM.seed, round: README_ROUND, ...read(line), floorCheck: floorJobs(line.state) };
  });
}

const started = Date.now();
const out = {
  generatedBy: "deck/mrp_vs_cards.ts, run with npx --yes tsx@4.23.11 as its header says",
  quick,
  replications: REPLICATIONS,
  baseSeed: BASE_SEED,
  readmeRound: README_ROUND,
  horizon: HORIZON,
  window: SIM.window,
  readmeSingleRun: {
    source: "README.md on main, one Watch run of about 156 rounds",
    mrp: { shipped: 103, floor: 46, floorTime: 38.2, orderTime: 38.2 },
    conwip: { shipped: 101, floor: 12, floorTime: 18.0, orderTime: 38.7, rate: 0.68 },
  },
  scenarios: [runScenario(BUSY), runScenario(SLACK)],
  longCardRun: longCardRun(),
  cardSweep: { warmRounds: LONG_WARM, rounds: SWEEP_ROUNDS, seeds: LONG_SEEDS, capacity: lineCapacity(BUSY.shared), rows: cardSweep() },
  watchFirstLuck: watchFirstLuck(),
};
writeFileSync(`deck/mrp_vs_cards${quick ? ".quick" : ""}.json`, JSON.stringify(out, null, 1) + "\n");
console.log(`wrote deck/mrp_vs_cards${quick ? ".quick" : ""}.json in ${((Date.now() - started) / 1000).toFixed(0)} s`);
for (const s of out.scenarios) {
  console.log(`\n${s.id}: orders ${s.ordersPerRound}, capacity ${s.capacityPerRound.toFixed(3)}`);
  for (const l of s.lines) {
    const a = l.atReadmeRound;
    const f = (i: Interval) => `${i.mean.toFixed(2)} [${i.lo.toFixed(2)}, ${i.hi.toFixed(2)}]`;
    console.log(`${l.id.padEnd(8)} shipped ${f(a.shipped!)} floor ${f(a.floor!)} waiting ${f(a.waiting!)} rate ${f(a.rate!)} floorTime ${f(a.floorTime!)} orderTime ${f(a.orderTime!)} little ${l.littleRatio ? f(l.littleRatio) : "none"}`);
  }
  console.log("mrp minus", JSON.stringify(Object.fromEntries(Object.entries(s.mrpMinusOther.atReadmeRound).map(([k, v]) => [k, { orderTime: v.orderTime!.mean.toFixed(2) + " ±" + (v.orderTime!.hi - v.orderTime!.mean).toFixed(2), shipped: v.shipped!.mean.toFixed(2) }]))));
  console.log("mrp order time below", JSON.stringify(s.mrpOrderTimeBelow));
}
console.log("\nlong card run", JSON.stringify(out.longCardRun));
console.log("card sweep", out.cardSweep.rows.map((r) => `${r.cards}: ${r.throughput.mean.toFixed(3)} ${r.floorTime.mean.toFixed(1)}`).join(" | "));
for (const s of out.scenarios) for (const l of s.lines) console.log(s.id, l.id, "at 200", l.atHorizon.shipped!.mean.toFixed(1), l.atHorizon.floor!.mean.toFixed(1), l.atHorizon.waiting!.mean.toFixed(1), l.atHorizon.rate!.mean.toFixed(3), l.atHorizon.floorTime!.mean.toFixed(1), l.atHorizon.orderTime!.mean.toFixed(1));
console.log("watch first luck", JSON.stringify(out.watchFirstLuck));
