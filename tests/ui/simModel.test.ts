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
  HERO,
  HERO_SHARED,
  heroLine,
  defaultParams,
  describeLine,
  engineParams,
  lineCapacity,
  planLength,
  paramInPlay,
  paramWords,
  runningSeries,
  sameChoice,
  SentenceKeeper,
  SIM,
  SimLine,
  simMethods,
  simSettings,
  stationBoxes,
  type Shared,
} from "../../src/ui/simModel";

const calm: Shared = { ordersPpm: 500_000, breakdownPpm: 0, breakdownRounds: 5 };

describe("the method list", () => {
  it("offers every method that can run a whole line, from METHODS, with no list of its own", () => {
    expect(simMethods().map((m) => m.id)).toEqual(METHODS.filter((m) => m.supports.batch).map((m) => m.id));
  });

  it("starts each method on the slide's own values, except the cards, which this plant needs more of", () => {
    const moved = ["conwip.cards", "kanban1.cards", "kanban2.production", "kanban2.move"];
    for (const m of simMethods()) {
      const params = defaultParams(m);
      for (const spec of m.params) if (!moved.includes(`${m.id}.${spec.id}`)) expect(params[spec.id]).toEqual(spec.slide);
    }
    expect(defaultChoice("conwip").params).toEqual({ cards: 12 });
    expect(defaultChoice("kanban1").params).toEqual({ cards: [3, 5, 5, 5] });
    expect(defaultChoice("kanban2").params).toEqual({ production: [2, 3, 3], move: [2, 3, 3] });
    expect(defaultChoice("mrp").params).toEqual({ schedule: [4, 2, 2, 1, 4, 4, 4, 4] });
    // 12 cards keep up with the default orders over a long run, where the slide's 7 do not.
    const run = (cards: number) => {
      const line = new SimLine({ method: "conwip", params: { cards } }, DEFAULT_SHARED, 1);
      for (let i = 0; i < 4000; i++) line.step();
      return line.waiting;
    };
    expect(run(12)).toBeLessThan(15);
    expect(run(7)).toBeGreaterThan(40);
  });

  it("starts both kanbans where they keep up with the default orders, where the slide's cards fall far behind", () => {
    const waiting = (method: string, params: Record<string, number[]>) => {
      const line = new SimLine({ method, params }, DEFAULT_SHARED, 1);
      for (let i = 0; i < 4000; i++) line.step();
      return line.waiting;
    };
    expect(waiting("kanban1", { cards: [3, 5, 5, 5] })).toBeLessThan(15);
    expect(waiting("kanban1", { cards: [3, 1, 2, 1] })).toBeGreaterThan(400);
    expect(waiting("kanban2", { production: [2, 3, 3], move: [2, 3, 3] })).toBeLessThan(15);
    expect(waiting("kanban2", { production: [1, 2, 2], move: [4, 1, 2] })).toBeGreaterThan(400);
  });

  it("gives the engine MRP's 8 round plan repeated to the 200 rounds the catalog allows, and keeps the short plan on screen", () => {
    const choice = defaultChoice("mrp");
    const plan = engineParams(choice).schedule as number[];
    expect(plan).toHaveLength(200);
    for (let i = 0; i < 200; i++) expect(plan[i]).toBe([4, 2, 2, 1, 4, 4, 4, 4][i % 8]);
    expect(choice.params.schedule).toEqual([4, 2, 2, 1, 4, 4, 4, 4]);
    expect(engineParams(defaultChoice("kanban2"))).toEqual(defaultChoice("kanban2").params);
    expect(choiceSummary(choice)).toBe("MRP, plan 4/2/2/1/4/4/4/4");
    expect(choiceSummary(defaultChoice("kanban1"))).toBe("1 card Kanban, cards 3/5/5/5");
    expect(choiceSummary(defaultChoice("kanban2"))).toBe("2 card Kanban, production 2/3/3, move 2/3/3");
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
    expect(sameChoice({ method: "conwip", params: { cards: 12 } }, defaultChoice("conwip"))).toBe(true);
    expect(sameChoice({ method: "conwip", params: { cards: 7 } }, defaultChoice("conwip"))).toBe(false);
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
    for (const choice of [defaultChoice("push"), defaultChoice("conwip"), { method: "conwip", params: { cards: 3 } }, defaultChoice("kanban1"), defaultChoice("kanban2"), defaultChoice("mrp")]) {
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
    expect(describeLine(line)).toBe("Jobs go onto the floor at least as fast as the line can finish them, so the floor keeps filling up.");
  });

  it("says the orders wait outside when every CONWIP card is on a job", () => {
    const line = new SimLine({ method: "conwip", params: { cards: 7 } }, { ordersPpm: 950_000, breakdownPpm: 0, breakdownRounds: 1 }, 11);
    for (let i = 0; i < 400; i++) line.step();
    expect(line.freeCards).toBe(0);
    expect(describeLine(line)).toBe("All 7 cards are on jobs, so no new job starts until one ships. The extra orders wait outside the line.");
    expect(line.waiting).toBeGreaterThan(20);
  });

  it("says the line keeps up when orders are light and nothing breaks", () => {
    const line = new SimLine(defaultChoice("push"), calm, 5);
    for (let i = 0; i < 300; i++) line.step();
    expect(describeLine(line)).toMatch(/^The line is keeping up with orders, with about \d+ jobs? on the floor lately\.$/);
  });

  it("starts with an invitation to press Play", () => {
    expect(describeLine(new SimLine(defaultChoice("push"), DEFAULT_SHARED, 1))).toBe("Press Play and the line runs itself, one round at a time.");
  });

  it("applies orders and breakdowns from the next round, with the method kept", () => {
    const line = new SimLine(defaultChoice("conwip"), calm, 2);
    for (let i = 0; i < 10; i++) line.step();
    line.setShared({ ...calm, ordersPpm: PPM });
    expect(line.settings.orders.ratePpm).toBe(PPM);
    expect(line.settings.params).toEqual({ cards: 12 });
    const before = line.state.ordersIn;
    line.step();
    // At a rate of 1 an order arrives every round.
    expect(line.state.ordersIn).toBe(before + 1);
  });
});

describe("the sentence", () => {
  it("says orders pile up outside, not that the floor fills, when push's pace is below the orders", () => {
    const line = new SimLine({ method: "push", params: { releaseRatePpm: 500_000, onArrival: 0 } }, { ordersPpm: 900_000, breakdownPpm: 0, breakdownRounds: 1 }, 4);
    for (let i = 0; i < 300; i++) {
      line.step();
      if (i >= 30) expect(describeLine(line)).not.toMatch(/floor keeps filling/);
    }
    expect(describeLine(line)).toBe("Orders are piling up outside the line, because jobs are let in slower than orders arrive.");
  });

  it("stops saying the floor fills once orders drop and the floor drains", () => {
    const line = new SimLine(defaultChoice("push"), { ordersPpm: 900_000, breakdownPpm: 20_000, breakdownRounds: 5 }, 1);
    for (let i = 0; i < 300; i++) line.step();
    expect(describeLine(line)).toMatch(/floor keeps filling up/);
    line.setShared({ ordersPpm: 500_000, breakdownPpm: 20_000, breakdownRounds: 5 });
    const peak = line.floor;
    for (let i = 0; i < 300; i++) {
      line.step();
      if (line.floor < peak - 5) expect(describeLine(line)).not.toMatch(/floor keeps filling up/);
    }
  });

  it("never says a line with cards is filling its floor, even as it fills to its cap", () => {
    for (const seed of [1, 2, 3]) {
      const line = new SimLine(defaultChoice("conwip"), { ...DEFAULT_SHARED, ordersPpm: 700_000 }, seed);
      for (let i = 0; i < 600; i++) {
        line.step();
        expect(describeLine(line)).not.toMatch(/floor keeps filling/);
      }
    }
  });

  it("holds a trend for a few rounds before it changes, so a little luck never makes it flicker", () => {
    const line = new SimLine(defaultChoice("push"), { ...DEFAULT_SHARED, ordersPpm: 700_000 }, 1);
    const keeper = new SentenceKeeper();
    let changes = 0;
    let last = "";
    for (let i = 0; i < 1500; i++) {
      line.step();
      const text = keeper.next(line);
      const kind = text.replace(/\d+/g, "#");
      if (i > 200 && kind !== last && !/down|broke/.test(text) && !/down|broke/.test(last)) changes++;
      last = kind;
    }
    // A plain reading may flip many times on this run, the kept one only a handful.
    expect(changes).toBeLessThan(40);
  });

  it("shows a machine going down at once", () => {
    const line = new SimLine(defaultChoice("push"), calm, 3);
    const keeper = new SentenceKeeper();
    for (let i = 0; i < 100; i++) keeper.next((line.step(), line));
    line.hold(1, true);
    line.step();
    expect(keeper.next(line)).toMatch(/^Station 1 is down until you bring it back up\./);
  });
});

describe("order to ship", () => {
  it("counts the wait outside the line on top of the time on the floor", () => {
    const line = new SimLine({ method: "conwip", params: { cards: 5 } }, { ordersPpm: 900_000, breakdownPpm: 0, breakdownRounds: 1 }, 2);
    for (let i = 0; i < 600; i++) line.step();
    expect(line.orderToShip(600)!).toBeGreaterThan(line.startToFinish(600)! + 50);
    const push = new SimLine(defaultChoice("push"), calm, 2);
    for (let i = 0; i < 600; i++) push.step();
    // Push at a pace of 1 lets every waiting order in at once, so the two match.
    expect(push.orderToShip(600)).toBeCloseTo(push.startToFinish(600)!, 10);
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
      { round: 1, shipped: 0, released: 1, floor: 1, waiting: 0, cycleSum: 0, waitSum: 0, totalShipped: 0 },
      { round: 2, shipped: 1, released: 0, floor: 0, waiting: 0, cycleSum: 4, waitSum: 4, totalShipped: 1 },
      { round: 3, shipped: 2, released: 2, floor: 2, waiting: 0, cycleSum: 10, waitSum: 10, totalShipped: 3 },
    ];
    const run = runningSeries(history, 2);
    expect(run.shipped).toEqual([0, 0.5, 1.5]);
    expect(run.cycle).toEqual([null, 4, 14 / 3]);
    expect(run.floor).toEqual([1, 0, 2]);
  });

  it("average order to shipping over the same jobs, by hand, with a gap before anything ships", () => {
    // Round 2 ships one job that waited 3 rounds outside: 4 on the floor, 7 from its order.
    // Round 3 ships two that took 10 rounds on the floor between them and 16 from their orders.
    // Round 4 ships nothing, so over the last 2 rounds only round 3's two jobs count.
    const history = [
      { round: 1, shipped: 0, released: 1, floor: 1, waiting: 2, cycleSum: 0, waitSum: 0, totalShipped: 0 },
      { round: 2, shipped: 1, released: 0, floor: 0, waiting: 2, cycleSum: 4, waitSum: 7, totalShipped: 1 },
      { round: 3, shipped: 2, released: 2, floor: 2, waiting: 1, cycleSum: 10, waitSum: 16, totalShipped: 3 },
      { round: 4, shipped: 0, released: 0, floor: 2, waiting: 1, cycleSum: 0, waitSum: 0, totalShipped: 3 },
      { round: 5, shipped: 0, released: 0, floor: 2, waiting: 1, cycleSum: 0, waitSum: 0, totalShipped: 3 },
    ];
    const run = runningSeries(history, 2);
    expect(run.order).toEqual([null, 7, 23 / 3, 8, null]);
    expect(run.cycle).toEqual([null, 4, 14 / 3, 5, null]);
  });

  it("end on the line's own figures, and never put the time from order under the time on the floor", () => {
    // Few cards and busy orders, so orders queue outside and the two times part.
    const line = new SimLine({ method: "conwip", params: { cards: 5 } }, { ordersPpm: 700_000, breakdownPpm: 20_000, breakdownRounds: 5 }, 3);
    let parted = 0;
    for (let i = 0; i < 400; i++) {
      line.step();
      const run = runningSeries(line.history);
      const last = run.order.length - 1;
      expect(run.order[last]).toBe(line.orderToShip());
      expect(run.cycle[last]).toBe(line.startToFinish());
      const order = run.order[last] ?? null;
      const cycle = run.cycle[last] ?? null;
      expect(order === null).toBe(cycle === null);
      if (order !== null && cycle !== null) {
        expect(order).toBeGreaterThanOrEqual(cycle);
        if (order > cycle + 1) parted++;
      }
    }
    expect(line.waiting, "orders queue outside this line").toBeGreaterThan(0);
    expect(parted, "rounds where the two times differ by more than a round").toBeGreaterThan(100);
  });

  it("keep the two times equal when every order goes straight onto the floor", () => {
    const line = new SimLine({ method: "push", params: { ...defaultChoice("push").params, onArrival: 1 } }, calm, 5);
    for (let i = 0; i < 200; i++) line.step();
    const run = runningSeries(line.history);
    expect(run.order).toEqual(run.cycle);
  });
});

describe("kanban and MRP lines", () => {
  it("count the release loop's cards for the post and each station's own cards, conserved every round", () => {
    const one = new SimLine(defaultChoice("kanban1"), DEFAULT_SHARED, 4);
    const two = new SimLine(defaultChoice("kanban2"), DEFAULT_SHARED, 4);
    for (let i = 0; i < 300; i++) {
      one.step();
      two.step();
      expect(one.releaseCards).toBe(3);
      expect(one.totalCards).toBe(18);
      expect([1, 2, 3].map((k) => stationBoxes(one, k).map((b) => `${b.look}${b.of}`))).toEqual([["K5"], ["K5"], ["K5"]]);
      // 2 card: Station 1's move cards are the post, so its own box shows only production cards.
      expect(two.releaseCards).toBe(2);
      expect([1, 2, 3].map((k) => stationBoxes(two, k).map((b) => `${b.look}${b.of}`))).toEqual([["P2"], ["P3", "M3"], ["P3", "M3"]]);
      // Every job on the floor carries one card, so the floor never passes the cards.
      expect(one.floor).toBeLessThanOrEqual(18);
      expect(two.floor).toBeLessThanOrEqual(16);
    }
    expect(stationBoxes(new SimLine(defaultChoice("conwip"), DEFAULT_SHARED, 4), 1)).toEqual([]);
  });

  it("says MRP's plan ran out once the engine stops letting jobs in after round 200", () => {
    const line = new SimLine(defaultChoice("mrp"), calm, 8);
    expect(planLength(line)).toBe(200);
    for (let i = 0; i < 200; i++) line.step();
    expect(describeLine(line)).not.toContain("plan ran out");
    const started = line.state.nextJobId;
    for (let i = 0; i < 30; i++) line.step();
    expect(line.state.nextJobId, "no job starts after the plan").toBe(started);
    expect(line.waiting).toBeGreaterThan(5);
    expect(describeLine(line)).toBe("The plan ran out after round 200, so no new jobs come in. Orders wait outside the line.");
  });

  it("never says a kanban line waits for a job to ship, since its cards come home from the next station", () => {
    const line = new SimLine({ method: "kanban1", params: { cards: [2, 1, 1, 1] } }, { ordersPpm: 950_000, breakdownPpm: 0, breakdownRounds: 1 }, 11);
    for (let i = 0; i < 400; i++) {
      line.step();
      expect(describeLine(line)).not.toContain("until one ships");
      expect(describeLine(line)).not.toContain("cards are in use");
    }
  });
});

describe("the home page's two lines", () => {
  it("get more orders than the line can finish, so push has work to pile up", () => {
    expect(lineCapacity(HERO_SHARED)).toBeLessThan(0.85);
    expect(lineCapacity(HERO_SHARED)).toBeLessThan(HERO_SHARED.ordersPpm / PPM);
  });

  it("show push's floor above CONWIP's from the first frame to the loop's end, with CONWIP never past its 12 cards", () => {
    const push = heroLine("push", HERO.warmRounds);
    const capped = heroLine("conwip", HERO.warmRounds);
    expect(capped.totalCards).toBe(12);
    while (push.rounds < HERO.loopRound) {
      expect(push.floor, `round ${push.rounds}`).toBeGreaterThan(capped.floor);
      expect(capped.floor).toBeLessThanOrEqual(12);
      push.step();
      capped.step();
    }
    // Both ship about the same: within a tenth of each other over the whole loop.
    expect(Math.abs(push.state.shipped - capped.state.shipped) / capped.state.shipped).toBeLessThan(0.1);
  });

  it("break down often enough to watch: somewhere on the line about once every 10 rounds", () => {
    const line = heroLine("push", HERO.warmRounds);
    const was = [false, false, false];
    let starts = 0;
    while (line.rounds < HERO.loopRound) {
      line.step();
      [1, 2, 3].forEach((k, i) => {
        const down = line.wasDown(k);
        if (down && !was[i]) starts++;
        was[i] = down;
      });
    }
    const every = (HERO.loopRound - HERO.warmRounds) / starts;
    expect(every).toBeGreaterThan(8);
    expect(every).toBeLessThan(14);
  });

  it("play the same rounds every time, so the loop and the still frame are the engine's own", () => {
    const a = heroLine("push", HERO.stillRound);
    const b = new SimLine(defaultChoice("push"), HERO_SHARED, SIM.seed);
    for (let i = 0; i < HERO.stillRound; i++) b.step();
    expect(hashState(a.state)).toBe(hashState(b.state));
    expect(a.rounds).toBe(240);
  });
});
