/**
 * The catalog the server validates with must say what each module says and does. Each claim is
 * checked against the module's own initialState, so a refusal inside a module that the catalog
 * misses fails here.
 */
import { describe, expect, it } from "vitest";
import { METHOD_CATALOG, type CatalogEntry, type CatalogParam } from "../../src/core/methodCatalog";
import type { Module, Params } from "../../src/core/types";
import { validateScenario } from "../../src/core/validator";
import { baseScenario, plainStation } from "../../src/core/scenario";
import { METHODS } from "../../src/methods";

const runs = (module: Module, params: Params, lineLength = 3, mode: "batch" | "slide" = "batch") => {
  try {
    module.initialState(params, lineLength, mode);
    return true;
  } catch {
    return false;
  }
};

/** Every param at a value the catalog allows: its slide value, its min and its max. */
function examples(entry: CatalogEntry): Params[] {
  const base: Record<string, number | number[]> = {};
  for (const p of entry.params) base[p.id] = p.slide;
  const out: Params[] = [base];
  // A list param takes the limit in every place, at the slide's length.
  for (const p of entry.params) for (const value of [p.min, p.max]) out.push({ ...base, [p.id]: Array.isArray(p.slide) ? p.slide.map(() => value) : value });
  return out;
}

const required = (p: CatalogParam, params: Params) =>
  p.required === true || (typeof p.required === "object" && params[p.required.unless.param] !== p.required.unless.value);

describe("method catalog", () => {
  it("has one entry per module, in the same order", () => {
    expect(METHOD_CATALOG.map((e) => e.id)).toEqual(METHODS.map((m) => m.id));
  });
  it.each(METHODS.map((m) => [m.id, m] as const))("%s: declared params and support match the module", (id, module) => {
    const entry = METHOD_CATALOG.find((e) => e.id === id)!;
    expect(entry.supports).toEqual(module.supports);
    expect(entry.params.map(({ id: p, min, max, shape, slide, decision }) => ({ id: p, min, max, shape, slide, decision }))).toEqual(
      module.params.map(({ id: p, min, max, shape, slide, decision }) => ({ id: p, min, max, shape, slide, decision })),
    );
  });
  it.each(METHODS.map((m) => [m.id, m] as const))("%s: the slide line length is the one the module's slide start accepts", (id, module) => {
    const entry = METHOD_CATALOG.find((e) => e.id === id)!;
    const slideParams = examples(entry)[0]!;
    const accepted = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10].filter((n) => runs(module, slideParams, n, "slide"));
    expect(accepted).toEqual(entry.slideLineLength === null ? [] : [entry.slideLineLength]);
  });
  it.each(METHODS.map((m) => [m.id, m] as const))("%s: required matches what initialState refuses", (id, module) => {
    const entry = METHOD_CATALOG.find((e) => e.id === id)!;
    for (const params of examples(entry)) {
      for (const p of entry.params) {
        const without: Record<string, number | number[]> = { ...params };
        delete without[p.id];
        expect(runs(module, without), `${id} without ${p.id}, from ${JSON.stringify(params)}`).toBe(!required(p, without));
      }
    }
  });
  it.each(METHODS.map((m) => [m.id, m] as const))("%s: every value the catalog allows runs in initialState, and the validator agrees", (id, module) => {
    const entry = METHOD_CATALOG.find((e) => e.id === id)!;
    for (const params of examples(entry)) {
      const orders = params.onArrival === 1 ? { pattern: "steady" as const, ratePpm: 500_000 } : { pattern: "none" as const, ratePpm: 0 };
      const scenario = baseScenario({ method: id, params, orders, stations: [1, 2, 3].map(() => plainStation(800_000)) });
      expect(validateScenario(scenario), JSON.stringify(params)).toEqual({ ok: true, warnings: [] });
      expect(runs(module, params), JSON.stringify(params)).toBe(true);
      if (entry.supports.handPlay) expect(runs(module, examples(entry)[0]!, 3, "slide")).toBe(true);
    }
  });
});
