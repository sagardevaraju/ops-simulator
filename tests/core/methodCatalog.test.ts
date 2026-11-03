/** The catalog the server validates with must say what each module says. */
import { describe, expect, it } from "vitest";
import { METHOD_CATALOG } from "../../src/core/methodCatalog";
import { METHODS } from "../../src/methods";

describe("method catalog", () => {
  it("has one entry per module, in the same order", () => {
    expect(METHOD_CATALOG.map((e) => e.id)).toEqual(METHODS.map((m) => m.id));
  });
  it.each(METHODS.map((m) => [m.id, m] as const))("%s: params and support match the module", (id, module) => {
    const entry = METHOD_CATALOG.find((e) => e.id === id)!;
    expect(entry.supports).toEqual(module.supports);
    expect(entry.params.map(({ id: p, min, max, shape, slide, decision }) => ({ id: p, min, max, shape, slide, decision }))).toEqual(
      module.params.map(({ id: p, min, max, shape, slide, decision }) => ({ id: p, min, max, shape, slide, decision })),
    );
    expect(entry.slideLineLength).toBe(module.supports.handPlay ? 3 : null);
  });
});
