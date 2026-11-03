/** Hand traces from the Python references, and round by round agreement with the live gate model. */
import { createInitialState, noEmit, runGame, runRound } from "../core/engine";
import { plantDraws } from "../core/plant";
import type { HandOff, Orders, Params, ReleasePacing, RunSettings, State } from "../core/types";
import { conwip, push } from "../methods";
import gateFile from "./fixtures/gate_cells.json";
import handFile from "./fixtures/traces/conwip.json";
import longFile from "./fixtures/traces/conwip_long.json";
import { line, runOf } from "./common";
import type { CaseResult, Check } from "./types";

type HandRow = { round: number; shipped: number; stations: Record<string, { inbound: number; machine: number }>; free: number };
type HandTrace = { name: string; cards: number; handOff: HandOff; start: string; checkedBySagar: boolean; rows: HandRow[] };
type LongTrace = { name: string; cards: number; handOff: HandOff; checkedBySagar: boolean; rows: number[][] };

const hand = handFile as { checkedBySagar: boolean; traces: HandTrace[] };
const long = longFile as { checkedBySagar: boolean; traces: LongTrace[] };

function rowOf(state: State): number[] {
  const z = (id: string) => state.zones[id]!.length;
  return [state.shipped, z("inbound.1"), z("machine.1"), z("inbound.2"), z("machine.2"), z("inbound.3"), z("machine.3"), state.boxes["box.C.0"]!];
}

function firstDifference(handOff: HandOff, cards: number, rows: number[][]): string | null {
  const run = runOf({ mode: "slide", handOff, params: { cards } });
  let state = createInitialState(conwip, run);
  for (let i = 0; i < rows.length; i++) {
    state = runRound(state, conwip, plantDraws(run, i + 1), run, [], noEmit);
    const got = rowOf(state);
    if (got.join(",") !== rows[i]!.join(",")) return `round ${i + 1}: ${got.join(" ")} against ${rows[i]!.join(" ")}`;
  }
  return null;
}

const LEGEND = "Each row is shipped, then inbound and machine at Stations 1, 2 and 3, then free cards.";

export const handTraces: Check = {
  id: "hand-traces",
  group: "Hand traces",
  title: "CONWIP matches the 8 round traces from probe/slide_rules.py",
  evidence: "trace from the Python references, not yet checked by Sagar",
  tier: "fast",
  checkedBySagar: false,
  note: `Capacity 1, no randomness, from the slide start at 7 cards or more, and below 7 with every card holding a job in Station 1's pile, as the probes do. ${LEGEND} Sagar has not checked these by hand.`,
  run(): CaseResult[] {
    const cases = hand.traces.map((trace) => {
      const rows = trace.rows.map((r) => [r.shipped, r.stations["1"]!.inbound, r.stations["1"]!.machine, r.stations["2"]!.inbound, r.stations["2"]!.machine, r.stations["3"]!.inbound, r.stations["3"]!.machine, r.free]);
      const diff = firstDifference(trace.handOff, trace.cards, rows);
      return { name: trace.name, expected: `shipped ${rows.map((r) => r[0]).join(", ")}`, actual: diff ?? "every board matches", pass: diff === null };
    });
    cases.push({ name: "no trace claims Sagar's check", expected: "checkedBySagar false", actual: String(hand.checkedBySagar || hand.traces.some((t) => t.checkedBySagar)), pass: !hand.checkedBySagar && hand.traces.every((t) => !t.checkedBySagar) });
    return cases;
  },
};

export const longTraces: Check = {
  id: "long-traces",
  group: "Hand traces",
  title: "CONWIP matches probe/round_contract.py for 300 rounds under both hand off values",
  evidence: "trace from the Python references, not yet checked by Sagar",
  tier: "fast",
  checkedBySagar: false,
  note: `The full board each round, 1 to 9 cards. ${LEGEND}`,
  run(): CaseResult[] {
    const cases: CaseResult[] = long.traces.map((trace) => {
      const diff = firstDifference(trace.handOff, trace.cards, trace.rows);
      return { name: trace.name, expected: "300 boards equal", actual: diff ?? "every board matches", pass: diff === null };
    });
    const claimed = long.checkedBySagar || long.traces.some((t) => t.checkedBySagar);
    cases.push({ name: "no trace claims Sagar's check, in the file or any trace", expected: "checkedBySagar false", actual: String(claimed), pass: !claimed });
    return cases;
  },
};

type GateCell = {
  name: string; seed: number; attempt: number; replication: number; method: string; stations: number; handOff: HandOff;
  successPpm: number[]; k: number[]; cards: number | null; orders: Orders; releaseRatePpm: number | null; releasePacing: ReleasePacing;
  windows: { station: number; fromRound: number; rounds: number }[]; horizon: number; warmUp: number;
  arrivals: number[]; releases: number[]; shipments: number[];
};
const gate = gateFile as unknown as { checkedBySagar: boolean; cells: GateCell[] };

function gateSettings(cell: GateCell): RunSettings {
  const params: Params =
    cell.method === "conwip" ? { cards: cell.cards! } : cell.method === "arrival" ? { onArrival: 1, releaseRatePpm: 0 } : { onArrival: 0, releaseRatePpm: cell.releaseRatePpm! };
  return runOf({
    seed: cell.seed,
    attempt: cell.attempt,
    replication: cell.replication,
    lineLength: cell.stations,
    stations: cell.successPpm.map((ppm, i) => line(1, ppm, cell.k[i]!)[0]!),
    breakdownWindows: cell.windows,
    orders: cell.orders,
    releasePacing: cell.releasePacing,
    handOff: cell.handOff,
    params,
  });
}

export const liveGate: Check = {
  id: "live-gate",
  group: "Python gate model",
  title: "Round by round, the same arrivals, releases and shipments as probe/gate_model.py",
  evidence: "Python gate model, which the TypeScript was built to match, so shared errors cannot show",
  tier: "fast",
  checkedBySagar: false,
  note: "Twelve cells run on the live Python model with the same keyed plant values. None is a recorded test cell. A difference between the two shows here exactly, but the TypeScript was written to match this model, so an error both share cannot show. The independent checks are the chains derived by hand, in the course figures and the Geo/Geo/1 oracle tests.",
  run(): CaseResult[] {
    return gate.cells.map((cell) => {
      const counts = { arrivals: new Array<number>(cell.horizon).fill(0), releases: new Array<number>(cell.horizon).fill(0), shipments: new Array<number>(cell.horizon).fill(0) };
      let made = 0;
      let waiting = 0;
      runGame(cell.method === "conwip" ? conwip : push, gateSettings(cell), {
        horizon: cell.horizon,
        warmUp: cell.warmUp,
        sink: {
          shipped(_job, round) {
            counts.shipments[round - 1]!++;
          },
          endRound(state) {
            const i = state.round - 1;
            counts.releases[i] = state.nextJobId - 1 - made;
            made = state.nextJobId - 1;
            const backlog = state.backlog ? state.backlog.length : 0;
            counts.arrivals[i] = state.backlog ? backlog - waiting + counts.releases[i]! : counts.releases[i]!;
            waiting = backlog;
          },
        },
      });
      const keys = ["arrivals", "releases", "shipments"] as const;
      const bad = keys.find((key) => counts[key].join(",") !== cell[key].join(","));
      return { name: cell.name, expected: `${cell.horizon} rounds equal`, actual: bad ? `${bad} differ` : "every round matches", pass: bad === undefined };
    });
  },
};
