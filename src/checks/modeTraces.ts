/**
 * 1 card kanban, 2 card kanban and MRP against the traces recorded from probe/slide_rules.py and
 * probe/round_contract.py by src/checks/fixtures/generate_mode_traces.py. The same comparison runs in
 * tests/methods/modes.test.ts. Sagar has not checked these traces by hand.
 */
import { createInitialState, noEmit, runRound } from "../core/engine";
import { plantDraws } from "../core/plant";
import type { HandOff, Module, Params, State } from "../core/types";
import { kanban1, kanban2, mrp } from "../methods";
import kanban1File from "./fixtures/traces/kanban1.json";
import kanban2File from "./fixtures/traces/kanban2.json";
import mrpFile from "./fixtures/traces/mrp.json";
import { runOf } from "./common";
import type { CaseResult, Check } from "./types";

type Trace = { name: string; handOff: HandOff; start: string; checkedBySagar: boolean; rows: number[][]; cards?: number[]; production?: number[]; move?: number[]; schedule?: number[] };
type TraceFile = { checkedBySagar: boolean; columns: string[]; traces: Trace[] };

const FILES: [Module, TraceFile][] = [
  [kanban1, kanban1File as unknown as TraceFile],
  [kanban2, kanban2File as unknown as TraceFile],
  [mrp, mrpFile as unknown as TraceFile],
];

function paramsOf(trace: Trace): Params {
  if (trace.cards) return { cards: trace.cards };
  if (trace.production && trace.move) return { production: trace.production, move: trace.move };
  return { schedule: trace.schedule ?? [] };
}

function rowOf(state: State, columns: string[]): number[] {
  return columns.map((c) => (c === "shipped" ? state.shipped : c === "released" ? state.nextJobId - 1 : c.startsWith("box.") ? state.boxes[c]! : state.zones[c]!.length));
}

function firstDifference(module: Module, trace: Trace, columns: string[]): string | null {
  const run = runOf({ mode: trace.start === "batch" ? "batch" : "slide", handOff: trace.handOff, params: paramsOf(trace) });
  let state = createInitialState(module, run);
  for (let i = 0; i < trace.rows.length; i++) {
    state = runRound(state, module, plantDraws(run, i + 1), run, [], noEmit);
    const got = rowOf(state, columns);
    if (got.join(",") !== trace.rows[i]!.join(",")) return `round ${i + 1}: ${got.join(" ")} against ${trace.rows[i]!.join(" ")}`;
  }
  return null;
}

export const modeTraces: Check = {
  id: "mode-traces",
  group: "Hand traces",
  title: "1 card kanban, 2 card kanban and MRP match the traces from probe/slide_rules.py and probe/round_contract.py",
  evidence: "trace from the Python references, not yet checked by Sagar",
  tier: "fast",
  checkedBySagar: false,
  note: "Capacity 1, no randomness, from the slide start or an empty line, under both hand off values. Each trace file lists its columns. Sagar has not checked these by hand.",
  run(): CaseResult[] {
    const cases: CaseResult[] = [];
    for (const [module, file] of FILES) {
      for (const trace of file.traces) {
        const diff = firstDifference(module, trace, file.columns);
        cases.push({ name: `${module.id}, ${trace.name}`, expected: `${trace.rows.length} boards equal`, actual: diff ?? "every board matches", pass: diff === null });
      }
      const claimed = file.checkedBySagar || file.traces.some((t) => t.checkedBySagar);
      cases.push({ name: `no ${module.id} trace claims Sagar's check`, expected: "checkedBySagar false", actual: String(claimed), pass: !claimed });
    }
    return cases;
  },
};
