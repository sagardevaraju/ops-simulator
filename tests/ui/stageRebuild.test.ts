/**
 * The 3D board after a rebuild. A rebuild throws away what was drawn: the whole floor, when the
 * method's look changes, or only the card post, when only the card count does. Drawing the same
 * board again without animation must then draw it in full, every job's crate and every card, exactly
 * as a new board drawing it for the first time does. A drawing with nothing moved, as for a click on
 * a machine, may skip redrawing the jobs, so it must never take a rebuilt floor for the one it threw
 * away. Checked on Play's board and on the Watch board, which draws every card once.
 *
 * Node has no WebGL, so the board here draws into a renderer that paints nothing, and the checks
 * read the scene it builds: the crates on the floor, the card in each crate's clip, and the cards
 * standing in the post.
 */
import * as THREE from "three";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { Stage, type BoardSetup, type BoardView } from "../../src/board/three/stage";
import { setupOf, viewOf } from "../../src/ui/simBoard";
import { DEFAULT_SHARED, defaultChoice, SIM, SimLine } from "../../src/ui/simModel";

vi.mock("three", async (importOriginal) => {
  const three = await importOriginal<typeof import("three")>();
  /** A renderer that paints nothing, with a canvas that takes any call. */
  class PaintsNothing {
    domElement = { setAttribute() {}, addEventListener() {}, removeEventListener() {}, remove() {}, style: {}, getBoundingClientRect: () => ({ left: 0, top: 0, width: 0, height: 0 }) };
    shadowMap = { enabled: false, type: 0 };
    toneMapping = 0;
    outputColorSpace = "";
    setPixelRatio() {}
    setSize() {}
    render() {}
    dispose() {}
  }
  /** The room light the board bakes once, which needs a real renderer: a blank map stands in. */
  class BakesNothing {
    fromScene() {
      return { texture: new three.Texture() };
    }
    dispose() {}
  }
  return { ...three, WebGLRenderer: PaintsNothing, PMREMGenerator: BakesNothing };
});

// What a page gives the board, as far as it asks: a canvas that takes any drawing and keeps nothing,
// a desk sized screen with no motion preference, and no frames, so nothing moves unless a test says.
beforeAll(() => {
  const g = globalThis as Record<string, unknown>;
  const ink: object = new Proxy(function () {}, { get: () => ink, apply: () => ink, set: () => true });
  g.document ??= { createElement: () => ({ width: 0, height: 0, getContext: () => ink }) };
  g.matchMedia ??= () => ({ matches: false });
  g.screen ??= { width: 1440, height: 900 };
  g.devicePixelRatio ??= 1;
  g.location ??= { search: "" };
  g.ResizeObserver ??= class {
    observe() {}
    disconnect() {}
  };
  g.requestAnimationFrame ??= () => 0;
  g.cancelAnimationFrame ??= () => {};
});

type Entry = { obj: THREE.Object3D; shown: string | null };
type Inside = { crates: Map<number, Entry>; jobLayer: THREE.Group; postCards: THREE.Object3D[]; flights: THREE.Group };

/** The element the board draws in. The board only writes to it. */
function hostElement(): HTMLElement {
  return { prepend() {}, clientWidth: 0, clientHeight: 0, dataset: {}, style: { setProperty() {} }, dispatchEvent: () => true } as unknown as HTMLElement;
}

/** A line on the Watch screen's settings, run some rounds so its jobs and cards are spread over the floor. */
function line(method: "conwip" | "kanban2", cards?: number): SimLine {
  const choice = defaultChoice(method);
  if (cards !== undefined) choice.params = { ...choice.params, cards };
  const l = new SimLine(choice, DEFAULT_SHARED, SIM.seed);
  for (let r = 0; r < 12; r++) l.step();
  return l;
}

/** Everything the board shows of a view: each job's crate on the floor and the card in its clip, the cards in the post and in the air. */
function drawn(stage: Stage, root: HTMLElement) {
  const inside = stage as unknown as Inside;
  const jobs = [...inside.crates]
    .filter(([, e]) => e.obj.parent === inside.jobLayer)
    .map(([id, e]) => [id, e.shown, e.obj.getObjectByName("card") ? "clipped" : "bare"] as const)
    .sort((a, b) => a[0] - b[0]);
  return {
    jobs,
    floor: inside.jobLayer.children.length,
    post: inside.postCards.filter((c) => c.visible).length,
    air: inside.flights.children.length,
    marks: { onJobs: root.dataset.cardsOnJobs, inPost: root.dataset.cardsInPost, inAir: root.dataset.cardsInAir },
  };
}

/** A new board that draws the view once, as it would when a page opens. */
function firstDrawing(setup: BoardSetup, view: BoardView, liveCards: boolean) {
  const root = hostElement();
  const stage = new Stage(root, { lite: true, board: setup, liveCards });
  stage.show(view, false);
  return drawn(stage, root);
}

const jobsIn = (view: BoardView) => Object.values(view.zones).flat().length;

describe.each([
  ["Play's board", false],
  ["the Watch board", true],
])("%s, rebuilt and drawn again with nothing moved", (_name, liveCards) => {
  const pull = line("conwip");
  const kanban = line("kanban2");

  it("draws every job's crate and every card, as a new board does", () => {
    const view = viewOf(pull);
    const fresh = firstDrawing(setupOf(pull), view, liveCards);
    // The new board itself draws every job, and every card once: on a job or standing in the post.
    expect(fresh.jobs.length).toBe(jobsIn(view));
    expect(fresh.jobs.every(([, look, clip]) => (look === null) === (clip === "bare"))).toBe(true);
    expect(fresh.post + Number(fresh.marks.onJobs)).toBe(view.totalCards);
    expect(fresh.air).toBe(0);

    const root = hostElement();
    const stage = new Stage(root, { lite: true, board: setupOf(pull), liveCards });
    stage.show(view, false);
    expect(drawn(stage, root)).toEqual(fresh);
    // Another method's floor and back: the whole floor is rebuilt twice, then the same board is drawn again.
    stage.configure(setupOf(kanban));
    stage.configure(setupOf(pull));
    stage.show(view, false);
    expect(drawn(stage, root)).toEqual(fresh);
    // And again, as for a click on a machine.
    stage.show(view, false);
    expect(drawn(stage, root)).toEqual(fresh);
  });

  it("after a new card count rebuilds only the post, draws the post's cards and every job's crate", () => {
    const view = viewOf(pull);
    const wider: BoardSetup = { ...setupOf(pull), releaseSlots: 12 };
    const fresh = firstDrawing(wider, view, liveCards);
    expect(fresh.post).toBe(view.freeCards);

    const root = hostElement();
    const stage = new Stage(root, { lite: true, board: setupOf(pull), liveCards });
    stage.show(view, false);
    stage.configure(wider);
    stage.show(view, false);
    expect(drawn(stage, root)).toEqual(fresh);
  });

  it("draws a board the rebuild threw away even when the next drawing is the same board", () => {
    // The first drawing after a rebuild is the same board the page drew before it, as when Play's
    // settings rebuild the floor and the page then draws its unchanged game.
    const view = viewOf(kanban);
    const fresh = firstDrawing(setupOf(kanban), view, liveCards);
    expect(fresh.jobs.length).toBe(jobsIn(view));

    const root = hostElement();
    const stage = new Stage(root, { lite: true, board: setupOf(kanban), liveCards });
    stage.show(view, false);
    stage.configure({ ...setupOf(kanban), outboundPiles: false });
    stage.configure(setupOf(kanban));
    stage.show(view, false);
    expect(drawn(stage, root)).toEqual(fresh);
  });
});
