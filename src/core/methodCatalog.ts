/**
 * Each method's parameters as plain data, for the shared validator. The server may not reach
 * src/methods, and src/methods may take only types from src/core, so this copy lives here.
 * tests/core/methodCatalog.test.ts fails if it drifts from a module, so a new method adds its entry
 * here as well as its line in src/methods/index.ts.
 */
import type { Module, ParamSpec } from "./types";

export type CatalogParam = Pick<ParamSpec, "id" | "min" | "max" | "shape" | "slide" | "decision"> & {
  /** Must be present, unless another param has the given value. */
  required: boolean | { unless: { param: string; value: number } };
};

export type CatalogEntry = {
  id: string;
  supports: Module["supports"];
  /** The slide start's line length, for a method with hand play. */
  slideLineLength: number | null;
  params: CatalogParam[];
};

export const METHOD_CATALOG: readonly CatalogEntry[] = [
  {
    id: "push",
    supports: { batch: true, handPlay: false, guided: false },
    slideLineLength: null,
    params: [
      { id: "releaseRatePpm", min: 0, max: 2_000_000, shape: "one", slide: 1_000_000, decision: true, required: { unless: { param: "onArrival", value: 1 } } },
      { id: "onArrival", min: 0, max: 1, shape: "one", slide: 0, decision: false, required: false },
    ],
  },
  {
    id: "conwip",
    supports: { batch: true, handPlay: true, guided: true },
    slideLineLength: 3,
    params: [{ id: "cards", min: 1, max: 100, shape: "one", slide: 7, decision: true, required: true }],
  },
];

export function catalogEntry(id: string): CatalogEntry | undefined {
  return METHOD_CATALOG.find((entry) => entry.id === id);
}

/** Push's release rate limit, which a rate given as a share of plan may not pass. */
export const PUSH_RATE_MAX_PPM = METHOD_CATALOG[0]!.params[0]!.max;
