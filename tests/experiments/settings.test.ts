/** Every named cell against its recorded twin's settings. Reads settings only, never recorded results. */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { validateScenario } from "../../src/core/validator";
import { cellScenario, findCell, namedSetting, NAMED_SETTINGS, RECORD_SEED, type ExperimentCell } from "../../src/experiments/settings";
import { METHODS } from "../../src/methods";

type Recorded = {
  cell: string;
  seed: number;
  replications: number;
  settings: {
    method: string; stations: number; capacity: number[]; k: number[]; hand_off: string; cap: number | null;
    order_rate: number | null; order_pattern: string; release_rate: number | null; release_pattern: string; horizon: number; warmup: number;
  };
};
// Python wrote NaN and Infinity, which are not JSON. Those fields are results, and this test reads settings only.
const recordText = readFileSync(new URL("../../probe/results/gate_model.json", import.meta.url), "utf8").replace(/: -?(NaN|Infinity)/g, ": null");
const record = JSON.parse(recordText) as { cells: Recorded[] };
const byName = new Map<string, Recorded[]>();
for (const cell of record.cells) byName.set(cell.cell, [...(byName.get(cell.cell) ?? []), cell]);

const ppm = (x: number) => Math.round(x * 1_000_000);

function expectSameSettings(cell: ExperimentCell, twin: Recorded): void {
  const s = twin.settings;
  expect(cell.lineLength).toBe(s.stations);
  expect(cell.stations.map((row) => row.successPpm)).toEqual(s.capacity.map((c, i) => ppm(c * s.k[i]!)));
  expect(cell.handOff).toBe(s.hand_off);
  expect(cell.horizon).toBe(s.horizon);
  expect(cell.warmUp).toBe(s.warmup);
  expect(cell.orders).toEqual(s.order_rate === null ? { pattern: "none", ratePpm: 0 } : { pattern: s.order_pattern, ratePpm: ppm(s.order_rate) });
  expect(cell.releasePacing).toBe(s.release_pattern);
  if (s.method === "conwip") expect(cell.params).toEqual({ cards: s.cap });
  else if (s.method === "arrival") expect(cell.params).toEqual({ onArrival: 1, releaseRatePpm: 0 });
  else expect(cell.params).toEqual({ onArrival: 0, releaseRatePpm: ppm(s.release_rate!) });
  expect(cell.method).toBe(s.method === "conwip" ? "conwip" : "push");
}

describe("named settings", () => {
  it("has the settings the brief lists, with the sizes of the recorded sweeps", () => {
    expect(NAMED_SETTINGS.map((s) => [s.id, s.cells.length])).toEqual([
      ["E1", 40], ["E2a.course", 30], ["E2a.rt5", 10], ["E2b", 378], ["E2b.successForm", 378], ["E3", 120], ["GuardRail", 90],
    ]);
  });
  it.each(NAMED_SETTINGS.map((s) => [s.id, s] as const))("%s: every cell matches its recorded twin", (_id, setting) => {
    for (const cell of setting.cells) {
      const twins = byName.get(cell.id);
      expect(twins, cell.id).toBeDefined();
      expect(twins).toHaveLength(1);
      expectSameSettings(cell, twins![0]!);
      expect(twins![0]!.seed).toBe(setting.seed);
    }
  });
  it("ids are unique inside a setting, and a cell can be found alone", () => {
    for (const setting of NAMED_SETTINGS) expect(new Set(setting.cells.map((c) => c.id)).size).toBe(setting.cells.length);
    expect(findCell("e3_tight_caps|conwip_10|load_at_plan=1|error=0|stations=3|hand_off=literal")?.setting.id).toBe("E3");
    expect(namedSetting("nope")).toBeUndefined();
  });
  it("every setting passes the validator, except the course check, which is refused only for its 200,000 rounds", () => {
    for (const setting of NAMED_SETTINGS) {
      for (const cell of setting.cells) {
        const result = validateScenario(cellScenario(setting, cell), { methods: METHODS });
        if (setting.skipsValidator) expect(result).toEqual({ ok: false, errors: ["horizon must be 1 to 100000"] });
        else expect(result, cell.id).toEqual({ ok: true, warnings: [] });
      }
    }
  });
  it("does not use the seed reserved for the guard rail tests", () => {
    for (const setting of NAMED_SETTINGS) {
      expect(setting.seed).toBe(RECORD_SEED);
      expect(setting.seed).not.toBe(731904265);
    }
  });
});
