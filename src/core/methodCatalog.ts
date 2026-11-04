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
  /**
   * For a list: its length is the line length plus stationsPlus, or anything from 1 to most.
   * A byLoop param always gives stationsPlus, and a byRound param always gives most.
   */
  length?: { stationsPlus: number } | { most: number };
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
    supports: { batch: true, handPlay: true, guided: false },
    slideLineLength: 3,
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
  {
    id: "kanban1",
    supports: { batch: true, handPlay: true, guided: true },
    slideLineLength: 3,
    params: [{ id: "cards", min: 1, max: 50, shape: "byLoop", slide: [3, 1, 2, 1], decision: true, required: true, length: { stationsPlus: 1 } }],
  },
  {
    id: "kanban2",
    supports: { batch: true, handPlay: true, guided: true },
    slideLineLength: 3,
    params: [
      { id: "production", min: 1, max: 50, shape: "byLoop", slide: [1, 2, 2], decision: true, required: true, length: { stationsPlus: 0 } },
      { id: "move", min: 1, max: 50, shape: "byLoop", slide: [4, 1, 2], decision: false, required: true, length: { stationsPlus: 0 } },
    ],
  },
  {
    id: "mrp",
    supports: { batch: true, handPlay: true, guided: true },
    slideLineLength: 3,
    // most is MRP_SCHEDULE_MAX in src/methods/mrp.ts, which core may not import.
    params: [{ id: "schedule", min: 0, max: 100, shape: "byRound", slide: [4, 2, 2, 1, 4, 4, 4, 4], decision: true, required: true, length: { most: 200 } }],
  },
];

export function catalogEntry(id: string): CatalogEntry | undefined {
  return METHOD_CATALOG.find((entry) => entry.id === id);
}

/** Push's release rate limit, which a rate given as a share of plan may not pass. */
export const PUSH_RATE_MAX_PPM = METHOD_CATALOG[0]!.params[0]!.max;
