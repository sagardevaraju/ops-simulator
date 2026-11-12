/**
 * The card post on the 3D board. Two promises: the post has a slot for every card in its loop at
 * every count the Watch screen allows, and its layout is the same as before up to eight cards and
 * one fixed footprint past that. The count over the post matching the cards standing in it, and
 * every job carrying its card, are checked in the browser, in tests/e2e/simulate.spec.ts.
 */
import { describe, expect, it } from "vitest";
import { postGrid } from "../../src/board/three/models";
import { setupOf, viewOf } from "../../src/ui/simBoard";
import { DEFAULT_SHARED, defaultChoice, paramWords, SIM, SimLine } from "../../src/ui/simModel";
import { METHODS } from "../../src/methods";

/** The highest count the Watch screen's settings allow for a method's release loop. */
function most(method: string, param: string): number {
  const spec = METHODS.find((m) => m.id === method)!.params.find((p) => p.id === param)!;
  return paramWords(method, spec).max;
}

/** A line whose release loop has the given number of cards, run a few rounds so cards are out on jobs. */
function lineWith(method: "conwip" | "kanban1" | "kanban2", cards: number): SimLine {
  const choice = defaultChoice(method);
  if (method === "conwip") choice.params = { ...choice.params, cards };
  if (method === "kanban1") choice.params = { ...choice.params, cards: [cards, ...(choice.params.cards as number[]).slice(1)] };
  if (method === "kanban2") choice.params = { ...choice.params, move: [cards, ...(choice.params.move as number[]).slice(1)] };
  const line = new SimLine(choice, DEFAULT_SHARED, SIM.seed);
  for (let r = 0; r < 12; r++) line.step();
  return line;
}

describe("the card post", () => {
  it("has a slot for every card in its loop, at every count the settings allow", () => {
    const cases: ["conwip" | "kanban1" | "kanban2", number][] = [
      ["conwip", most("conwip", "cards")],
      ["kanban1", most("kanban1", "cards")],
      ["kanban2", most("kanban2", "move")],
    ];
    expect(cases.map(([, n]) => n)).toEqual([30, 20, 20]);
    for (const [method, top] of cases) {
      for (let cards = 1; cards <= top; cards++) {
        const line = lineWith(method, cards);
        expect(line.releaseCards, `${method} ${cards}`).toBe(cards);
        expect(setupOf(line).releaseSlots, `${method} ${cards}`).toBe(cards);
        const view = viewOf(line);
        // Every free card is in the view, none held back past a fixed number of slots.
        expect(view.freeCards, `${method} ${cards}`).toBe(line.freeCards);
        expect(view.totalCards, `${method} ${cards}`).toBe(cards);
        expect(view.boxes, `${method} ${cards}`).toEqual(line.state.boxes);
      }
    }
  });

  it("lays out two rows of full size cards up to eight, as it always has", () => {
    for (let n = 1; n <= 8; n++) {
      const perRow = Math.ceil(n / 2);
      expect(postGrid(n), `${n}`).toEqual({ perRow, rows: 2, scale: 1, stepX: 1.1, stepY: 1.9, width: perRow * 1.1 + 0.4 });
    }
  });

  it("past eight keeps one footprint, five full columns wide and two full rows tall, which the rows and columns fill, so only the card size changes", () => {
    let width = 0;
    let scale = 1;
    for (let n = 1; n <= 40; n++) {
      const g = postGrid(n);
      expect(g.perRow * g.rows, `${n} fits`).toBeGreaterThanOrEqual(n);
      // A card never outgrows its cell.
      expect(g.scale * 1.1, `${n} across`).toBeLessThanOrEqual(g.stepX + 1e-9);
      expect(g.scale * 1.9, `${n} down`).toBeLessThanOrEqual(g.stepY + 1e-9);
      // The board never narrows as cards are added, and cards never grow.
      expect(g.width, `${n} width`).toBeGreaterThanOrEqual(width - 1e-9);
      expect(g.scale, `${n} card size`).toBeLessThanOrEqual(scale + 1e-9);
      width = g.width;
      scale = g.scale;
      if (n > 8) {
        // Up to eight the board keeps its two rows even for one card, as it always has. Past eight no row is empty.
        expect(g.perRow * (g.rows - 1), `${n} has no empty row`).toBeLessThan(n);
        expect(g.width, `${n} width`).toBeCloseTo(5 * 1.1 + 0.4, 9);
        expect(g.perRow * g.stepX, `${n} fills across`).toBeCloseTo(5 * 1.1, 9);
        expect(g.rows * g.stepY, `${n} fills down`).toBeCloseTo(2 * 1.9, 9);
      }
    }
    // The counts the owner checks: 12 is two rows of six, 20 three rows of seven, 30 four rows of eight at half size.
    for (const [n, perRow, rows, size] of [
      [12, 6, 2, 5 / 6],
      [20, 7, 3, 2 / 3],
      [30, 8, 4, 0.5],
    ] as const) {
      expect(postGrid(n), `${n}`).toMatchObject({ perRow, rows });
      expect(postGrid(n).scale, `${n}`).toBeCloseTo(size, 9);
    }
  });
});
