/**
 * The simulation mode's model. Independent checks: a line run here must match the engine's own
 * runGame on the same settings round for round, a press between rounds must give the very state the
 * engine's runRound actions list gives, and the limiting cases must read as they must: with no
 * breakdowns and no orders above capacity nothing is held, CONWIP never holds more jobs than cards,
 * and push at a pace above what the line can finish fills the floor.
 */
import { describe, expect, it } from "vitest";
import { noEmit, runGame, runRound } from "../../src/core/engine";
import { plantDraws, PPM } from "../../src/core/plant";
import { hashState } from "../../src/core/replay";
import { conwip, METHODS } from "../../src/methods";
import {
  choiceSummary,
  DEFAULT_SHARED,
  defaultChoice,
  defaultParams,
  describeLine,
  lineCapacity,
  paramInPlay,
  paramWords,
  runningSeries,
  sameChoice,
  SIM,
  SimLine,
  simMethods,
  simSettings,
  type Shared,
} from "../../src/ui/simModel";

const calm: Shared = { ordersPpm: 500_000, breakdownPpm: 0, breakdownRounds: 5 };

describe("the method list", () => {
  it("offers every method that can run a whole line, from METHODS, with no list of its own", () => {
    expect(simMethods().map((m) => m.id)).toEqual(METHODS.filter((m) => m.supports.batch).map((m) => m.id));
  });

  it("starts each method on the slide's own values", () => {
    for (const m of simMethods()) {
      const params = defaultParams(m);
      for (const spec of m.params) expect(params[spec.id]).toEqual(spec.slide);
    }
    expect(defaultChoice("conwip").params).toEqual({ cards: 7 });
  });

  it("takes push's pace out of play while every order goes straight in, from the catalog", () => {
    expect(paramInPlay("push", "releaseRatePpm", { releaseRatePpm: PPM, onArrival: 0 })).toBe(true);
    expect(paramInPlay("push", "releaseRatePpm", { releaseRatePpm: PPM, onArrival: 1 })).toBe(false);
    expect(paramInPlay("conwip", "cards", { cards: 7 })).toBe(true);
  });

  it("names each setup in plain words", () => {
    expect(choiceSummary(defaultChoice("push"))).toBe("Push, pace 1.00");
    expect(choiceSummary({ method: "conwip", params: { cards: 12 } })).toBe("CONWIP, 12 cards");
    expect(choiceSummary({ method: "conwip", params: { cards: 1 } })).toBe("CONWIP, 1 card");
    expect(choiceSummary({ method: "push", params: { releaseRatePpm: PPM, onArrival: 1 } })).toBe("Push, every order straight in");
    expect(sameChoice({ method: "conwip", params: { cards: 7 } }, defaultChoice("conwip"))).toBe(true);
    expect(sameChoice({ method: "conwip", params: { cards: 8 } }, defaultChoice("conwip"))).toBe(false);
  });

  it("shows a param with no words of its own under its own label and range", () => {
    const spec = { id: "loops", label: "Loop cards", unit: "cards" as const, shape: "one" as const, min: 1, max: 12, slide: 3, decision: true };
    const words = paramWords("someNewMethod", spec);
    expect(words.label).toBe("Loop cards");
    expect([words.min, words.max, words.step, words.toggle]).toEqual([1, 12, 1, false]);
  });
});

describe("a line", () => {
  it("runs round for round as the engine's runGame does on the same settings", () => {
    for (const choice of [defaultChoice("push"), defaultChoice("conwip"), { method: "conwip", params: { cards: 3 } }]) {
      const shared: Shared = { ordersPpm: 750_000, breakdownPpm: 20_000, breakdownRounds: 4 };
      const line = new SimLine(choice, shared, 99);
      for (let i = 0; i < 300; i++) line.step();
      const module = METHODS.find((m) => m.id === choice.method)!;
      const batch = runGame(module, simSettings(choice, shared, 99), { horizon: 300, warmUp: 0 });
      expect(hashState(line.state)).toBe(hashState(batch.state));
      expect(line.state.shipped).toBe(batch.state.shipped);
      expect(line.history.reduce((s, r) => s + r.shipped, 0)).toBe(batch.state.shipped);
      // runGame's own start to finish over all 300 rounds, against the sum kept here.
      const cycle = line.history.reduce((s, r) => s + r.cycleSum, 0) / batch.state.shipped;
      expect(cycle).toBeCloseTo(batch.metrics.floorCycleTime!, 10);
    }
  });

  it("gives two lines on the same luck the same orders and the same breakdowns", () => {
    const shared: Shared = { ordersPpm: 900_000, breakdownPpm: 50_000, breakdownRounds: 3 };
    const a = new SimLine(defaultChoice("push"), shared, 7);
    const b = new SimLine(defaultChoice("conwip"), shared, 7);
    for (let i = 0; i < 200; i++) {
      a.step();
      b.step();
      expect(a.state.ordersIn).toBe(b.state.ordersIn);
      for (const k of [1, 2, 3]) expect(a.wasDown(k)).toBe(b.wasDown(k));
    }
  });

  it("never holds more jobs on the floor than CONWIP has cards", () => {
    const line = new SimLine({ method: "conwip", params: { cards: 5 } }, { ordersPpm: PPM, breakdownPpm: 50_000, breakdownRounds: 6 }, 3);
    for (let i = 0; i < 500; i++) {
      line.step();
      expect(line.floor).toBeLessThanOrEqual(5);
      expect(line.floor).toBeGreaterThanOrEqual(0);
      expect(line.totalCards).toBe(5);
      expect(line.freeCards! + line.floor).toBe(5);
    }
  });

  it("fills the floor under push when orders come faster than the line can finish them", () => {
    const shared: Shared = { ordersPpm: 950_000, breakdownPpm: 0, breakdownRounds: 1 };
    expect(lineCapacity(shared)).toBeCloseTo(SIM.successPpm / PPM, 12);
    const line = new SimLine(defaultChoice("push"), shared, 11);
    for (let i = 0; i < 1000; i++) line.step();
    // About (0.95 - 0.8) x 1000 = 150 jobs. A wide band, since this is one run's luck.
    expect(line.floor).toBeGreaterThan(80);
    expect(describeLine(line)).toBe("The floor keeps filling up because jobs come in faster than the line can ship them.");
  });

  it("says the orders wait outside when every CONWIP card is on a job", () => {
    const line = new SimLine(defaultChoice("conwip"), { ordersPpm: 950_000, breakdownPpm: 0, breakdownRounds: 1 }, 11);
    for (let i = 0; i < 400; i++) line.step();
    expect(line.freeCards).toBe(0);
    expect(describeLine(line)).toBe("All 7 cards are on jobs, so no new job starts until one ships. The extra orders wait outside the line.");
    expect(line.waiting).toBeGreaterThan(20);
  });

  it("says the line keeps up when orders are light and nothing breaks", () => {
    const line = new SimLine(defaultChoice("push"), calm, 5);
    for (let i = 0; i < 300; i++) line.step();
    expect(describeLine(line)).toMatch(/^The line is keeping up with orders, and the floor holds steady at about \d+ jobs?\.$/);
  });

  it("starts with an invitation to press Play", () => {
    expect(describeLine(new SimLine(defaultChoice("push"), DEFAULT_SHARED, 1))).toBe("Press Play and the line runs itself, one round at a time.");
  });

  it("applies orders and breakdowns from the next round, with the method kept", () => {
    const line = new SimLine(defaultChoice("conwip"), calm, 2);
    for (let i = 0; i < 10; i++) line.step();
    line.setShared({ ...calm, ordersPpm: PPM });
    expect(line.settings.orders.ratePpm).toBe(PPM);
    expect(line.settings.params).toEqual({ cards: 7 });
    const before = line.state.ordersIn;
    line.step();
    // At a rate of 1 an order arrives every round.
    expect(line.state.ordersIn).toBe(before + 1);
  });
});

describe("taking a machine down", () => {
  it("gives the same state as the engine's runRound actions list in the round just played", () => {
    const shared = DEFAULT_SHARED;
    const line = new SimLine(defaultChoice("conwip"), shared, 4);
    for (let i = 0; i < 12; i++) line.step();
    const before = new SimLine(defaultChoice("conwip"), shared, 4);
    for (let i = 0; i < 11; i++) before.step();
    const viaList = runRound(before.state, conwip, plantDraws(before.settings, before.state.round), before.settings, [{ kind: "hold", station: 2, down: true, by: 1 }], noEmit);
    expect(line.hold(2, true)).toBeNull();
    expect(hashState(line.state)).toBe(hashState(viaList));
  });

  it("goes down next round, stays down until brought up, and comes back the round after", () => {
    const line = new SimLine(defaultChoice("push"), calm, 8);
    for (let i = 0; i < 5; i++) line.step();
    expect(line.holdStatus(2)).toBe("up");
    line.hold(2, true);
    expect(line.holdStatus(2)).toBe("goingDown");
    expect(line.wasDown(2)).toBe(false);
    line.step();
    expect(line.holdStatus(2)).toBe("held");
    expect(line.wasDown(2)).toBe(true);
    for (let i = 0; i < 30; i++) line.step();
    expect(line.wasDown(2)).toBe(true);
    expect(describeLine(line)).toMatch(/^Station 2 is down until you bring it back up\./);
    line.hold(2, false);
    expect(line.holdStatus(2)).toBe("comingUp");
    expect(describeLine(line)).toMatch(/^Station 2 is down and comes back up next round\./);
    line.step();
    expect(line.holdStatus(2)).toBe("up");
    expect(line.wasDown(2)).toBe(false);
  });

  it("cancels a hold brought up before it takes effect, and returns the engine's refusals", () => {
    const line = new SimLine(defaultChoice("push"), calm, 8);
    line.hold(1, true);
    expect(line.hold(1, false)).toBeNull();
    expect(line.holdStatus(1)).toBe("up");
    expect(line.hold(1, false)).toMatch(/not held down/);
    line.hold(3, true);
    expect(line.hold(3, true)).toMatch(/already goes down next round/);
  });
});

describe("the running averages", () => {
  it("average shipped and start to finish over the last rounds, with a gap before anything ships", () => {
    const history = [
      { round: 1, shipped: 0, released: 1, floor: 1, waiting: 0, cycleSum: 0, totalShipped: 0 },
      { round: 2, shipped: 1, released: 0, floor: 0, waiting: 0, cycleSum: 4, totalShipped: 1 },
      { round: 3, shipped: 2, released: 2, floor: 2, waiting: 0, cycleSum: 10, totalShipped: 3 },
    ];
    const run = runningSeries(history, 2);
    expect(run.shipped).toEqual([0, 0.5, 1.5]);
    expect(run.cycle).toEqual([null, 4, 14 / 3]);
    expect(run.floor).toEqual([1, 0, 2]);
  });
});
