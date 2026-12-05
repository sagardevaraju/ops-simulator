/**
 * The deck's load sweep: MRP against CONWIP on the same plant, the same breakdowns and the same luck,
 * at order rates from well below the line's capacity to well above it. Experiment 1 (deck/mrp_vs_cards.ts)
 * runs at 0.95 orders a round, 139% of capacity, where no line can keep up. This asks where along the
 * load axis cards cut floor time without costing output or customer time, and where they don't.
 *
 * Everything runs through the Watch screen's model, SimLine in src/ui/simModel.ts. Each seed is shared by
 * every line and every load, so the lines meet the same breakdowns and the same success draws, and the
 * differences between lines are paired by seed.
 *
 * MRP past round 200: the app's MRP plan ends at round 200 (MRP_SCHEDULE_MAX in src/methods/mrp.ts). The
 * Watch plan 4/2/2/1/4/4/4/4 lets in at least one job every round, and at most one order arrives a round,
 * so every order is let in the round it arrives. That is the app's push rule with release on arrival.
 * The long runs use that rule, and the script first checks, on every load and on EQUIV_SEEDS seeds, that
 * the two give the very same rounds over the first 200 rounds. It stops if any round differs.
 *
 * Each run warms up for WARM rounds, then measures MEASURE rounds: jobs shipped a round, average jobs on
 * the floor, rounds on the floor and rounds from order to ship for the jobs shipped in the window. Growth
 * is the change in the average count between the first and the last GROWTH_SLICE rounds of the window,
 * divided by the rounds between them. A line whose total (floor plus orders waiting) grows by more than
 * GROWTH_FLAG jobs a round, with the whole 95% interval above it, is reported as still growing.
 *
 * From the repository root:
 *
 *   npx --yes tsx@4.23.11 deck/load_sweep.ts
 *
 * That writes deck/load_sweep.json, which deck/build_deck.py reads. Add --quick for a fast check.
 */
import { writeFileSync } from "node:fs";
import { breakdownPpmEvery, lineCapacity, SimLine, type LineChoice, type RoundRecord, type Shared } from "../src/ui/simModel";

const quick = process.argv.includes("--quick");
const SEEDS = quick ? 8 : 100;
const BASE_SEED = 20_261_205 + 300_000;
const WARM = 1_000;
const MEASURE = quick ? 1_500 : 4_000;
const GROWTH_SLICE = quick ? 300 : 1_000;
const GROWTH_FLAG = 0.002;
const EQUIV_SEEDS = quick ? 5 : 30;
const EQUIV_ROUNDS = 200;

const LOADS = [0.4, 0.5, 0.55, 0.6, 0.65, 0.68, 0.75, 0.95];
const shared = (load: number): Shared => ({ ordersPpm: Math.round(load * 1_000_000), breakdownPpm: breakdownPpmEvery(30), breakdownRounds: 5 });

const MRP_PLAN: LineChoice = { method: "mrp", params: { schedule: [4, 2, 2, 1, 4, 4, 4, 4] } };
const LINES: { id: string; name: string; choice: LineChoice }[] = [
  { id: "mrp", name: "MRP, plan 4/2/2/1/4/4/4/4, run long as release on arrival", choice: { method: "push", params: { releaseRatePpm: 1_000_000, onArrival: 1 } } },
  { id: "conwip12", name: "CONWIP, 12 cards", choice: { method: "conwip", params: { cards: 12 } } },
  { id: "conwip24", name: "CONWIP, 24 cards", choice: { method: "conwip", params: { cards: 24 } } },
];

type Interval = { mean: number; lo: number; hi: number; n: number };
function interval(values: number[]): Interval {
  const n = values.length;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const variance = n > 1 ? values.reduce((s, v) => s + (v - mean) ** 2, 0) / (n - 1) : 0;
  const half = 1.96 * Math.sqrt(variance / n);
  return { mean, lo: mean - half, hi: mean + half, n };
}

/** MRP's plan and release on arrival must give the same rounds while the plan lasts. */
function checkEquivalence() {
  let runs = 0;
  for (const load of LOADS) {
    for (let k = 0; k < EQUIV_SEEDS; k++) {
      const seed = BASE_SEED + k;
      const a = new SimLine(MRP_PLAN, shared(load), seed);
      const b = new SimLine(LINES[0]!.choice, shared(load), seed);
      for (let r = 0; r < EQUIV_ROUNDS; r++) {
        const ra: RoundRecord = a.step();
        const rb: RoundRecord = b.step();
        if (JSON.stringify(ra) !== JSON.stringify(rb)) throw new Error(`MRP and release on arrival differ at load ${load}, seed ${seed}, round ${r + 1}`);
      }
      runs++;
    }
  }
  return { loads: LOADS, seedsPerLoad: EQUIV_SEEDS, rounds: EQUIV_ROUNDS, runs, identical: true };
}

type Run = { throughput: number; floorAvg: number; floorTime: number; orderTime: number; floorGrowth: number; waitingGrowth: number; totalGrowth: number };

function run(choice: LineChoice, load: number, seed: number): Run {
  const line = new SimLine(choice, shared(load), seed);
  while (line.rounds < WARM) line.step();
  let shipped = 0;
  let floorSum = 0;
  let cycleSum = 0;
  let waitSum = 0;
  let firstFloor = 0;
  let firstWaiting = 0;
  let lastFloor = 0;
  let lastWaiting = 0;
  for (let i = 0; i < MEASURE; i++) {
    const rec = line.step();
    shipped += rec.shipped;
    floorSum += rec.floor;
    cycleSum += rec.cycleSum;
    waitSum += rec.waitSum;
    if (i < GROWTH_SLICE) {
      firstFloor += rec.floor;
      firstWaiting += rec.waiting;
    }
    if (i >= MEASURE - GROWTH_SLICE) {
      lastFloor += rec.floor;
      lastWaiting += rec.waiting;
    }
  }
  const gap = MEASURE - GROWTH_SLICE;
  const floorGrowth = (lastFloor - firstFloor) / GROWTH_SLICE / gap;
  const waitingGrowth = (lastWaiting - firstWaiting) / GROWTH_SLICE / gap;
  return {
    throughput: shipped / MEASURE,
    floorAvg: floorSum / MEASURE,
    floorTime: cycleSum / shipped,
    orderTime: waitSum / shipped,
    floorGrowth,
    waitingGrowth,
    totalGrowth: floorGrowth + waitingGrowth,
  };
}

const KEYS = ["throughput", "floorAvg", "floorTime", "orderTime", "floorGrowth", "waitingGrowth", "totalGrowth"] as const;

const started = Date.now();
const equivalence = checkEquivalence();
const capacity = lineCapacity(shared(0.5));
const rows = LOADS.map((load) => {
  const runs: Record<string, Run[]> = Object.fromEntries(LINES.map((l) => [l.id, [] as Run[]]));
  for (let k = 0; k < SEEDS; k++) {
    const seed = BASE_SEED + k;
    for (const l of LINES) runs[l.id]!.push(run(l.choice, load, seed));
  }
  const lines = LINES.map((l) => {
    const rs = runs[l.id]!;
    const summary = Object.fromEntries(KEYS.map((key) => [key, interval(rs.map((r) => r[key]))])) as Record<(typeof KEYS)[number], Interval>;
    const growing = summary.totalGrowth.lo > GROWTH_FLAG;
    return { id: l.id, ...summary, growing };
  });
  // Card line minus MRP, paired by seed.
  const minusMrp = Object.fromEntries(
    LINES.filter((l) => l.id !== "mrp").map((l) => [
      l.id,
      Object.fromEntries(KEYS.map((key) => [key, interval(runs[l.id]!.map((r, i) => r[key] - runs.mrp![i]![key]))])),
    ]),
  );
  return { load, share: load / capacity, lines, cardsMinusMrp: minusMrp };
});

const out = {
  generatedBy: "deck/load_sweep.ts, run with npx --yes tsx@4.23.11 as its header says",
  quick,
  seeds: SEEDS,
  baseSeed: BASE_SEED,
  warmRounds: WARM,
  measureRounds: MEASURE,
  growthSlice: GROWTH_SLICE,
  growthFlag: GROWTH_FLAG,
  capacity,
  plant: "3 stations at 0.80, breakdowns once every 30 rounds for 5 rounds, random orders, literal hand off, as Watch",
  lines: LINES.map((l) => ({ id: l.id, name: l.name })),
  equivalence,
  rows,
};
writeFileSync(`deck/load_sweep${quick ? ".quick" : ""}.json`, JSON.stringify(out, null, 1) + "\n");
console.log(`wrote deck/load_sweep${quick ? ".quick" : ""}.json in ${((Date.now() - started) / 1000).toFixed(0)} s, capacity ${capacity.toFixed(3)}, equivalence ${JSON.stringify(equivalence)}`);
const f = (i: Interval, d = 3) => `${i.mean.toFixed(d)} [${i.lo.toFixed(d)}, ${i.hi.toFixed(d)}]`;
for (const r of rows) {
  console.log(`\nload ${r.load} (${(r.share * 100).toFixed(0)}% of capacity)`);
  for (const l of r.lines) {
    console.log(`  ${l.id.padEnd(9)} tp ${f(l.throughput)} floor ${f(l.floorAvg, 1)} floorTime ${f(l.floorTime, 1)} orderTime ${f(l.orderTime, 1)} growth floor ${f(l.floorGrowth, 4)} waiting ${f(l.waitingGrowth, 4)}${l.growing ? " GROWING" : ""}`);
  }
  for (const [id, d] of Object.entries(r.cardsMinusMrp)) {
    console.log(`  ${id} minus mrp: tp ${f(d.throughput!)} floorTime ${f(d.floorTime!, 1)} orderTime ${f(d.orderTime!, 1)}`);
  }
}
