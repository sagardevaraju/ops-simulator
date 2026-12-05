/**
 * Every app number in the deck, computed by the project's own runner (runBatch in
 * src/experiments/runner.ts) from a named setting in src/experiments/settings.ts, or, for the home
 * page's two boards, from HERO_SHARED in src/ui/simModel.ts. Nothing here decides a rule or changes
 * a setting. It only picks cells, at each setting's own seed and replication count.
 *
 * Each cell's result depends only on its own settings, its seed and its replication keys, so the
 * cells can be split across processes and give the same numbers as one batch. From the repository root:
 *
 *   for k in 0 1 2 3; do npx --yes tsx@4.23.11 deck/numbers.ts --shard $k/4 & done; wait
 *   npx --yes tsx@4.23.11 deck/numbers.ts --merge 4
 *
 * That writes deck/numbers.json, which deck/build_deck.py reads. Add --quick to run 20 replications
 * instead, as a smoke run. A quick run writes only part files with "quick" in the name.
 */
import { readFileSync, writeFileSync } from "node:fs";
import { runBatch, type Interval } from "../src/experiments/runner";
import { namedSetting, type ExperimentCell, type NamedSetting } from "../src/experiments/settings";
import { HERO, heroLine } from "../src/ui/simModel";

const args = process.argv.slice(2);
const quick = args.includes("--quick");
const valueOf = (flag: string) => {
  const i = args.indexOf(flag);
  return i >= 0 ? args[i + 1] : undefined;
};

type Row = {
  setting: string;
  cellId: string;
  label: string;
  factors: Record<string, string | number>;
  ordersPerRound: number;
  capacityPerRound: number;
  seed: number;
  replications: number;
  seconds: number;
  throughput: Interval;
  floorWip: Interval | null;
  floorState: string;
  floorGrowth: Interval;
  backlogState: string;
  backlogGrowth: Interval;
  customerWait: Interval | null;
  reasons: string[];
};

const pick = (id: string, keep: (cell: ExperimentCell) => boolean) => {
  const setting = namedSetting(id);
  if (!setting) throw new Error(`no named setting ${id}`);
  return setting.cells.filter(keep).map((cell) => ({ setting, cell }));
};

/** The cells the deck uses, in a fixed order. */
const JOBS: { setting: NamedSetting; cell: ExperimentCell }[] = [
  // 1. The guard rail comparison, every cell: push at plan, push at 0.9 of plan, release on arrival, caps 7 and 12.
  ...pick("GuardRail", () => true),
  // 2. The cap curve on the base plant with orders equal to capacity (load 1.0): caps 8, 10 and 12.
  ...pick("E3", (c) => c.factors.load === 1 && ["conwip_8", "conwip_10", "conwip_12"].includes(c.label)),
  // 3. Slack: orders at half of capacity, every method in E1.
  ...pick("E1", (c) => c.factors.load === 0.5),
  // 4. The robustness row: the error applied to the success chance, literal, push at plan and cap 12.
  ...pick("E2b.successForm", (c) => c.factors.load === 1.1 && c.handOff === "literal" && ["push_plan", "conwip_12"].includes(c.label)),
];

function runOne({ setting, cell }: { setting: NamedSetting; cell: ExperimentCell }): Row {
  const replications = quick ? Math.min(20, setting.replications) : setting.replications;
  const started = Date.now();
  const [r] = runBatch({ cells: [cell], seed: setting.seed, replications });
  const seconds = (Date.now() - started) / 1000;
  return {
    setting: setting.id,
    cellId: r!.cellId,
    label: cell.label,
    factors: cell.factors,
    ordersPerRound: cell.orders.ratePpm / 1_000_000,
    capacityPerRound: Math.min(...cell.stations.map((s) => s.successPpm / s.k)) / 1_000_000,
    seed: r!.seed,
    replications: r!.replications,
    seconds,
    throughput: r!.metrics.throughput!,
    floorWip: r!.metrics.floorWip,
    floorState: r!.levels.floor,
    floorGrowth: r!.growth.floor,
    backlogState: r!.levels.backlog,
    backlogGrowth: r!.growth.backlog,
    customerWait: r!.metrics.customerWait,
    reasons: r!.reasons,
  };
}

const suffix = quick ? ".quick" : "";
const shard = valueOf("--shard");
const merge = valueOf("--merge");

if (shard) {
  const [k, n] = shard.split("/").map(Number) as [number, number];
  const rows: Row[] = [];
  JOBS.forEach((job, i) => {
    if (i % n !== k) return;
    const row = runOne(job);
    rows.push(row);
    console.log(`[${k}/${n}] ${i + 1}/${JOBS.length} ${row.seconds.toFixed(0)} s ${row.cellId}`);
  });
  writeFileSync(`deck/numbers.part${k}${suffix}.json`, JSON.stringify(rows) + "\n");
} else if (merge) {
  const n = Number(merge);
  const byId = new Map<string, Row>();
  for (let k = 0; k < n; k++) for (const row of JSON.parse(readFileSync(`deck/numbers.part${k}${suffix}.json`, "utf8")) as Row[]) byId.set(`${row.setting} ${row.cellId}`, row);
  const rows = JOBS.map(({ setting, cell }) => byId.get(`${setting.id} ${cell.id}`));
  if (rows.some((r) => !r)) throw new Error("a cell is missing from the part files");
  const hero = (["push", "conwip"] as const).map((method) => {
    const line = heroLine(method, HERO.stillRound);
    return { method, round: line.rounds, floor: line.floor, shipped: line.state.shipped, totalCards: line.totalCards };
  });
  const out = {
    generatedBy: "deck/numbers.ts, run with npx --yes tsx@4.23.11 as its header says",
    quick,
    hero: { source: "src/ui/simModel.ts HERO_SHARED and SIM.seed, played by heroLine to HERO.stillRound", boards: hero },
    rows,
  };
  writeFileSync(`deck/numbers${suffix}.json`, JSON.stringify(out, null, 1) + "\n");
  console.log(`wrote deck/numbers${suffix}.json, ${rows.length} cells`);
  console.log(JSON.stringify(hero));
} else {
  console.error("Give --shard k/n or --merge n. See the header.");
  process.exit(1);
}
