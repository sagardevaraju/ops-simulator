import { describe, expect, it } from "vitest";
import { beginRound, createInitialState, noEmit, runRound } from "../../src/core/engine";
import { plantDraws } from "../../src/core/plant";
import { applyAction, canonicalList, hashState, replay, startHandGame, type HandGame } from "../../src/core/replay";
import type { Action, ActionBody, BreakdownAction, Module, RunSettings, State } from "../../src/core/types";
import { conwip, push } from "../../src/methods";
import { errorCode, fixture, settings, station } from "../helpers/settings";

const hand = (over: Partial<RunSettings> = {}) => settings({ mode: "slide", handOff: "literal", params: { cards: 7 }, ...over });

/** Turns action bodies into a log with hashes, as a client would send them. */
function logOf(run: RunSettings, bodies: ActionBody[]): Action[] {
  let game = startHandGame(conwip, run);
  return bodies.map((body, i) => {
    game = applyAction(game, body, conwip, run);
    return { seq: i + 1, actionId: `a${i + 1}`, seat: 1, round: game.state.round, hash: hashState(game.state), summary: null, flagged: false, ...body };
  });
}

/** A correct round of CONWIP by hand: the moves stand in for the transfer and release hooks. */
function correctRound(state: State): { bodies: ActionBody[] } {
  // Only the count of finished jobs matters, and capacity 1 means Station 3 finishes one if busy.
  const shipping = state.zones["machine.3"]!.length + state.zones["outbound.3"]!.length;
  const bodies: ActionBody[] = [
    { kind: "finish", station: 3 },
    { kind: "start", station: 3 },
  ];
  for (let i = 0; i < shipping; i++) {
    bodies.push(
      { kind: "move", station: 3, fromZone: "outbound.3", toZone: "box.C.0", token: "card" },
      { kind: "move", station: 3, fromZone: "outbound.3", toZone: "shipped", token: "job" },
    );
  }
  bodies.push({ kind: "endTurn", station: 3 }, { kind: "finish", station: 2 }, { kind: "start", station: 2 }, { kind: "endTurn", station: 2 });
  bodies.push({ kind: "finish", station: 1 }, { kind: "start", station: 1 });
  bodies.push({ kind: "release", count: (state.boxes["box.C.0"] ?? 0) + shipping });
  bodies.push({ kind: "endTurn", station: 1 });
  return { bodies };
}

function play2(game: HandGame, bodies: ActionBody[], module: Module, run: RunSettings): HandGame {
  let next = game;
  for (const body of bodies) next = applyAction(next, body, module, run);
  return next;
}

function play(game: HandGame, bodies: ActionBody[], run: RunSettings): HandGame {
  let next = game;
  for (const body of bodies) next = applyAction(next, body, conwip, run);
  return next;
}

describe("state hash", () => {
  const hashes = fixture<{
    checkedBySagar: boolean;
    conwipSlideStart: { list: number[]; hash: number };
    conwipAfterLiteralRoundOne: { list: number[]; hash: number };
  }>("hashes.json");

  it("matches lists written by hand from the contract, hashed by a separate Python FNV 1a", () => {
    expect(hashes.checkedBySagar).toBe(false);
    const run = hand();
    const start = createInitialState(conwip, run);
    expect(canonicalList(start)).toEqual(hashes.conwipSlideStart.list);
    expect(hashState(start)).toBe(hashes.conwipSlideStart.hash);
    const after = runRound(start, conwip, plantDraws(run, 1), run, [], noEmit);
    expect(canonicalList(after)).toEqual(hashes.conwipAfterLiteralRoundOne.list);
    expect(hashState(after)).toBe(hashes.conwipAfterLiteralRoundOne.hash);
  });

  it("params hash in ascending id order, with arrays as count then values", () => {
    const base = createInitialState(conwip, hand());
    const list = canonicalList({ ...base, params: { z: 5, a: [8, 9] } });
    expect(list.slice(0, 5)).toEqual([1, 2, 8, 9, 5]);
  });

  it("a backlog hashes as count then contents, and null as 4294967295", () => {
    const base = createInitialState(conwip, hand());
    expect(canonicalList(base).at(-1)).toBe(4294967295);
    expect(canonicalList({ ...base, backlog: [3, 4] }).slice(-3)).toEqual([2, 3, 4]);
  });

  it("refuses anything that is not a whole 32 bit number", () => {
    const base = createInitialState(conwip, hand());
    expect(() => hashState({ ...base, params: { cards: 0.5 } })).toThrow(errorCode("invariant_broken"));
    expect(() => hashState({ ...base, shipped: -1 })).toThrow(errorCode("invariant_broken"));
    expect(() => hashState({ ...base, shipped: 4294967296 })).toThrow(errorCode("invariant_broken"));
  });

  it("leaves out shippedNow", () => {
    const base = createInitialState(conwip, hand());
    const job = base.jobs[1]!;
    expect(hashState({ ...base, shippedNow: [job] })).toBe(hashState(base));
  });

  it("does not depend on the order keys were added", () => {
    const base = createInitialState(conwip, hand());
    const reversed = Object.fromEntries(Object.entries(base.zones).reverse());
    expect(hashState({ ...base, zones: reversed })).toBe(hashState(base));
  });
});

describe("hand play reaches the same board as the literal rules", () => {
  it("for 40 rounds at capacity 1, hash for hash", () => {
    const run = hand();
    let game = startHandGame(conwip, run);
    let auto = createInitialState(conwip, run);
    for (let t = 1; t <= 40; t++) {
      game = play(game, correctRound(game.state).bodies, run);
      auto = runRound(auto, conwip, plantDraws(run, t), run, [], noEmit);
      expect(hashState(game.state), `round ${t}`).toBe(hashState(auto));
    }
    expect(game.state.shipped).toBe(auto.shipped);
  });

  /** Plays each turn correctly from what is on the board, so it works at any capacity. */
  function playRound(start: HandGame, run: RunSettings, presses: BreakdownAction[]): HandGame {
    let game = play(start, presses, run);
    for (const k of [3, 2, 1]) {
      game = play(game, [{ kind: "finish", station: k }, { kind: "start", station: k }], run);
      if (k === 3) {
        while (game.state.zones["outbound.3"]!.length > 0) {
          game = play(game, [
            { kind: "move", station: 3, fromZone: "outbound.3", toZone: "box.C.0", token: "card" },
            { kind: "move", station: 3, fromZone: "outbound.3", toZone: "shipped", token: "job" },
          ], run);
        }
      }
      if (k === 1) {
        const free = game.state.boxes["box.C.0"]!;
        const count = game.state.backlog ? Math.min(free, game.state.backlog.length) : free;
        game = applyAction(game, { kind: "release", count }, conwip, run);
      }
      game = applyAction(game, { kind: "endTurn", station: k }, conwip, run);
    }
    return game;
  }

  it.each([
    ["random plant", {}],
    ["random orders", { orders: { pattern: "random", ratePpm: 600000 } }],
    ["steady orders", { orders: { pattern: "steady", ratePpm: 700000 } }],
  ] as [string, Partial<RunSettings>][])("on random plants with breakdowns and presses: %s", (_name, over) => {
    const breakdown = { breakdownStartPpm: 30000, breakdownLengthRounds: 3 };
    for (const seed of [1, 2, 3, 4, 5]) {
      const run = hand({
        seed,
        stations: [station(800000, 1, breakdown), station(700000, 1, breakdown), station(900000, 1, breakdown)],
        breakdownWindows: [{ station: 2, fromRound: 20, rounds: 6 }],
        ...over,
      });
      let game = startHandGame(conwip, run);
      let auto = createInitialState(conwip, run);
      let downRounds = 0;
      for (let t = 1; t <= 150; t++) {
        const presses: BreakdownAction[] = t % 17 === 0 ? [{ kind: "breakdown", station: 1 + (t % 3), rounds: 1 + (t % 4) }] : [];
        game = playRound(game, run, presses);
        auto = runRound(auto, conwip, plantDraws(run, t), run, presses, noEmit);
        // Hand play has already begun the next round, so begin it on the batch state too.
        const begun = beginRound(auto, plantDraws(run, t + 1), run);
        expect(hashState(game.state), `seed ${seed}, round ${t}`).toBe(hashState(begun));
        if (begun.downLeft.some((left) => left > 0)) downRounds++;
      }
      expect(downRounds).toBeGreaterThan(10);
      expect(auto.shipped).toBeGreaterThan(20);
    }
  });

  it("player move order does not change the hash", () => {
    const run = hand();
    const moveFirst = play(startHandGame(conwip, run), [
      { kind: "move", station: 3, fromZone: "inbound.3", toZone: "outbound.3", token: "job" },
      { kind: "move", station: 3, fromZone: "outbound.3", toZone: "inbound.3", token: "job" },
    ], run);
    expect(hashState(moveFirst.state)).toBe(hashState(startHandGame(conwip, run).state));
  });
});

describe("physical limits", () => {
  const run = hand();
  const start = () => startHandGame(conwip, run);
  const move = (over: Partial<Extract<ActionBody, { kind: "move" }>>): ActionBody => ({
    kind: "move",
    station: 3,
    fromZone: "inbound.3",
    toZone: "outbound.3",
    token: "job",
    ...over,
  });
  const atStation1 = () => play(start(), [{ kind: "endTurn", station: 3 }, { kind: "endTurn", station: 2 }], run);

  it.each<[string, ActionBody, string]>([
    ["only the active station acts", { kind: "finish", station: 2 }, "not_your_turn"],
    ["start out of turn", { kind: "start", station: 1 }, "not_your_turn"],
    ["move out of turn", move({ station: 1 }), "not_your_turn"],
    ["end turn out of turn", { kind: "endTurn", station: 1 }, "not_your_turn"],
    ["release before Station 1's turn", { kind: "release", count: 1 }, "not_your_turn"],
    ["empty source", move({ fromZone: "inbound.2" }), "zone_empty"],
    ["no free card", move({ fromZone: "box.C.0", toZone: "inbound.1", token: "card" }), "zone_empty"],
    ["no card on any job in the zone", move({ fromZone: "outbound.3", toZone: "box.C.0", token: "card" }), "zone_empty"],
    ["no card of that type", move({ fromZone: "inbound.3", toZone: "box.C.0", token: "card", cardType: "K" }), "zone_empty"],
    ["no card of that owner", move({ fromZone: "inbound.3", toZone: "box.C.0", token: "card", owner: 3 }), "zone_empty"],
    ["a machine holds one job", move({ toZone: "machine.3" }), "machine_full"],
    ["a job leaves a machine only through finish", move({ fromZone: "machine.3", toZone: "outbound.3" }), "job_stuck_in_machine"],
    ["a job cannot go to a box", move({ toZone: "box.C.0" }), "bad_target"],
    ["a job cannot go to an unknown zone", move({ toZone: "nowhere" }), "bad_target"],
    ["a job cannot come from a box", move({ fromZone: "box.C.0" }), "bad_target"],
    ["a card cannot come from an unknown zone", move({ fromZone: "nowhere", toZone: "box.C.0", token: "card" }), "bad_target"],
    ["a card cannot go to shipped", move({ toZone: "shipped", token: "card" }), "bad_target"],
    ["a job holds one card", move({ toZone: "inbound.1", token: "card" }), "bad_target"],
    ["a shipped job must have no card", move({ toZone: "shipped" }), "card_would_be_lost"],
    ["a press needs a real station", { kind: "breakdown", station: 9, rounds: 1 }, "bad_target"],
    ["a press needs a whole number of rounds", { kind: "breakdown", station: 1, rounds: 0 }, "bad_target"],
    ["rewind past the start", { kind: "rewind", toRound: 0 }, "rewind_out_of_range"],
    ["rewind to the future", { kind: "rewind", toRound: 2 }, "rewind_out_of_range"],
    ["rewind to a fraction", { kind: "rewind", toRound: 1.5 }, "rewind_out_of_range"],
  ])("%s", (_name, body, want) => {
    expect(() => applyAction(start(), body, conwip, run)).toThrow(errorCode(want));
  });

  it("one finish try per station per round", () => {
    const game = applyAction(start(), { kind: "finish", station: 3 }, conwip, run);
    expect(() => applyAction(game, { kind: "finish", station: 3 }, conwip, run)).toThrow(errorCode("already_tried"));
  });

  describe("a job started this round first tries next round", () => {
    /** CONWIP slide start, a correct round 1, and Station 3's correct turn in round 2. */
    const atStation2InRound2 = () => {
      const first = play(start(), correctRound(start().state).bodies, run);
      return play(first, [
        { kind: "finish", station: 3 },
        { kind: "start", station: 3 },
        { kind: "move", station: 3, fromZone: "outbound.3", toZone: "box.C.0", token: "card" },
        { kind: "move", station: 3, fromZone: "outbound.3", toZone: "shipped", token: "job" },
        { kind: "endTurn", station: 3 },
      ], run);
    };

    it("start then finish at Station 2 in round 2 is refused, and job 4 moves on in round 3", () => {
      let game = atStation2InRound2();
      expect(game.state.zones["inbound.2"]).toEqual([4]);
      game = applyAction(game, { kind: "start", station: 2 }, conwip, run);
      expect(game.state.zones["machine.2"]).toEqual([4]);
      expect(() => applyAction(game, { kind: "finish", station: 2 }, conwip, run)).toThrow(errorCode("already_tried"));
      game = play(game, [{ kind: "endTurn", station: 2 }, { kind: "endTurn", station: 1 }, { kind: "endTurn", station: 3 }], run);
      expect(game.state.round).toBe(3);
      game = applyAction(game, { kind: "finish", station: 2 }, conwip, run);
      expect(game.state.zones["machine.2"]).toEqual([]);
      expect(game.state.zones["inbound.3"]).toContain(4);
    });

    it("a job moved into the machine by hand gets the same refusal", () => {
      let game = atStation2InRound2();
      game = applyAction(game, { kind: "move", station: 2, fromZone: "inbound.2", toZone: "machine.2", token: "job" }, conwip, run);
      expect(() => applyAction(game, { kind: "finish", station: 2 }, conwip, run)).toThrow(errorCode("already_tried"));
    });

    it("so does a job loaded by another station's move earlier in the round", () => {
      // In round 2, Station 3 moves job 4 into Station 2's empty machine, a wrong but allowed move.
      const first = play(start(), correctRound(start().state).bodies, run);
      let game = applyAction(first, { kind: "move", station: 3, fromZone: "inbound.2", toZone: "machine.2", token: "job" }, conwip, run);
      game = applyAction(game, { kind: "endTurn", station: 3 }, conwip, run);
      expect(() => applyAction(game, { kind: "finish", station: 2 }, conwip, run)).toThrow(errorCode("already_tried"));
    });

    it("a start that loads nothing does not use the try", () => {
      let game = start();
      game = applyAction(game, { kind: "start", station: 3 }, conwip, run);
      game = applyAction(game, { kind: "finish", station: 3 }, conwip, run);
      expect(game.state.zones["outbound.3"]).toEqual([1]);
    });

    it("finish then start is the correct order, and a second job does not finish", () => {
      let game = start();
      game = play(game, [{ kind: "finish", station: 3 }, { kind: "start", station: 3 }], run);
      expect(game.state.zones["machine.3"]).toEqual([2]);
      expect(() => applyAction(game, { kind: "finish", station: 3 }, conwip, run)).toThrow(errorCode("already_tried"));
    });

    it("a refused finish changes nothing and rewind clears the record", () => {
      let game = applyAction(atStation2InRound2(), { kind: "start", station: 2 }, conwip, run);
      game = applyAction(game, { kind: "rewind", toRound: 2 }, conwip, run);
      expect(game.tried).toEqual([]);
    });
  });

  it("hand play refuses k above 1", () => {
    expect(() => startHandGame(conwip, hand({ stations: [station(), station(1000000, 2), station()] }))).toThrow(errorCode("invalid_settings"));
  });

  it("a release count must be a whole number", () => {
    expect(() => applyAction(atStation1(), { kind: "release", count: -1 }, conwip, run)).toThrow(errorCode("bad_target"));
    expect(() => applyAction(atStation1(), { kind: "release", count: 0.5 }, conwip, run)).toThrow(errorCode("bad_target"));
  });

  it("a release beyond the orders waiting throws", () => {
    const orders = hand({ orders: { pattern: "steady", ratePpm: 1000000 } });
    const game = play(startHandGame(conwip, orders), [{ kind: "endTurn", station: 3 }, { kind: "endTurn", station: 2 }], orders);
    expect(() => applyAction(game, { kind: "release", count: 2 }, conwip, orders)).toThrow(errorCode("release_exceeds_orders"));
    const after = applyAction(game, { kind: "release", count: 1 }, conwip, orders);
    expect(after.state.backlog).toEqual([]);
  });

  it("hand play needs literal, three stations, the slide start and a module that supports it", () => {
    expect(() => startHandGame(conwip, hand({ handOff: "none" }))).toThrow(errorCode("invalid_settings"));
    expect(() => startHandGame(conwip, hand({ mode: "batch" }))).toThrow(errorCode("invalid_settings"));
    expect(() => startHandGame(conwip, hand({ lineLength: 4, stations: [station(), station(), station(), station()] }))).toThrow(errorCode("invalid_settings"));
    expect(() => startHandGame(push, hand())).toThrow(errorCode("invalid_settings"));
  });
});

describe("wrong states are allowed, and stay conserved", () => {
  const run = hand();

  it("a job with no card, a card in the wrong place, and a job that skips a station", () => {
    let game = startHandGame(conwip, run);
    // Take a card off a job and put it back on: the card goes to the box, then to the bare job.
    game = applyAction(game, { kind: "move", station: 3, fromZone: "inbound.3", toZone: "box.C.0", token: "card" }, conwip, run);
    expect(game.state.boxes["box.C.0"]).toBe(1);
    expect(game.state.jobs[2]!.card).toBeNull();
    // A bare job ships early.
    game = applyAction(game, { kind: "move", station: 3, fromZone: "inbound.3", toZone: "shipped", token: "job" }, conwip, run);
    expect(game.state.shipped).toBe(1);
    expect(game.state.jobs[2]).toBeUndefined();
    // A job skips a station, jumping from Station 1's pile to Station 3's.
    game = applyAction(game, { kind: "move", station: 3, fromZone: "inbound.1", toZone: "inbound.3", token: "job" }, conwip, run);
    expect(game.state.zones["inbound.3"]).toEqual([5]);
    conwip.invariant(game.state);
  });

  it("a card moved to an unknown box is refused, and a box name that is not a card cannot supply one", () => {
    const game = startHandGame(conwip, run);
    expect(() => applyAction(game, { kind: "move", station: 3, fromZone: "inbound.3", toZone: "box.K.1", token: "card" }, conwip, run)).toThrow(errorCode("bad_target"));
    const odd: HandGame = { ...game, state: { ...game.state, boxes: { ...game.state.boxes, oddbox: 1 } } };
    expect(() => applyAction(odd, { kind: "move", station: 3, fromZone: "oddbox", toZone: "box.C.0", token: "card" }, conwip, { ...run })).toThrow(errorCode("bad_target"));
  });

  it("a card goes to the lowest id job with no card, and comes from the lowest id job holding one", () => {
    let game = startHandGame(conwip, run);
    game = play(game, [{ kind: "endTurn", station: 3 }, { kind: "endTurn", station: 2 }], run);
    const off: ActionBody = { kind: "move", station: 1, fromZone: "inbound.1", toZone: "box.C.0", token: "card" };
    game = applyAction(game, off, conwip, run);
    expect(game.state.jobs[5]!.card).toBeNull();
    game = applyAction(game, off, conwip, run);
    expect(game.state.jobs[6]!.card).toBeNull();
    game = applyAction(game, { kind: "move", station: 1, fromZone: "box.C.0", toZone: "inbound.1", token: "card" }, conwip, run);
    expect(game.state.jobs[5]!.card).toEqual({ type: "C", owner: 0 });
    expect(game.state.jobs[6]!.card).toBeNull();
  });

  describe("a card keeps its own type and owner in a wrong box", () => {
    /** CONWIP's board with a second box, so a card can land in a box that is not its owner's. */
    const twoBoxes: Module = {
      ...conwip,
      initialState: (params, lineLength, mode) => ({
        ...conwip.initialState(params, lineLength, mode),
        boxes: { "box.C.0": 0, "box.K.1": 1 },
      }),
    };
    const eight = hand({ params: { cards: 8 } });
    const toWrongBox: ActionBody = { kind: "move", station: 3, fromZone: "inbound.3", toZone: "box.K.1", token: "card" };
    const stray = { type: "C", owner: 0 };

    it("is pulled out with its own card, not the box's", () => {
      let game = startHandGame(twoBoxes, eight);
      game = applyAction(game, toWrongBox, twoBoxes, eight);
      expect(game.state.boxes["box.K.1"]).toBe(2);
      expect(game.state.strayCards["box.K.1"]).toEqual([stray]);
      twoBoxes.invariant(game.state);
      // The box's own card comes first, then the stray.
      const pull: ActionBody = { kind: "move", station: 3, fromZone: "box.K.1", toZone: "inbound.3", token: "card" };
      game = applyAction(game, pull, twoBoxes, eight);
      expect(game.state.jobs[2]!.card).toEqual({ type: "K", owner: 1 });
      expect(game.state.strayCards["box.K.1"]).toEqual([stray]);
      game = applyAction(game, { kind: "move", station: 3, fromZone: "inbound.3", toZone: "box.C.0", token: "card", cardType: "K" }, twoBoxes, eight);
      expect(game.state.strayCards["box.C.0"]).toEqual([{ type: "K", owner: 1 }]);
    });

    it("a filter can ask for the stray, and a filter that matches nothing is refused", () => {
      let game = startHandGame(twoBoxes, eight);
      game = applyAction(game, toWrongBox, twoBoxes, eight);
      const pull = (over: object): ActionBody => ({ kind: "move", station: 3, fromZone: "box.K.1", toZone: "inbound.3", token: "card", ...over });
      expect(() => applyAction(game, pull({ cardType: "P" }), twoBoxes, eight)).toThrow(errorCode("zone_empty"));
      game = applyAction(game, pull({ cardType: "C" }), twoBoxes, eight);
      expect(game.state.jobs[2]!.card).toEqual(stray);
      expect(game.state.strayCards).toEqual({});
      expect(game.state.boxes["box.K.1"]).toBe(1);
    });

    it("a hand release takes the stray once the box's own cards are gone", () => {
      const fromK: Module = { ...twoBoxes, releaseBox: "box.K.1" };
      let game = startHandGame(fromK, eight);
      game = applyAction(game, toWrongBox, fromK, eight);
      game = play2(game, [{ kind: "endTurn", station: 3 }, { kind: "endTurn", station: 2 }, { kind: "release", count: 2 }], fromK, eight);
      expect(game.state.jobs[8]!.card).toEqual({ type: "K", owner: 1 });
      expect(game.state.jobs[9]!.card).toEqual(stray);
    });

    it("a stray changes the hash, and putting it back restores it", () => {
      const before = startHandGame(twoBoxes, eight);
      const moved = applyAction(before, toWrongBox, twoBoxes, eight);
      const inRightBox = applyAction(before, { kind: "move", station: 3, fromZone: "inbound.3", toZone: "box.C.0", token: "card" }, twoBoxes, eight);
      expect(hashState(moved.state)).not.toBe(hashState(inRightBox.state));
      const back = applyAction(moved, { kind: "move", station: 3, fromZone: "box.K.1", toZone: "inbound.3", token: "card", cardType: "C" }, twoBoxes, eight);
      expect(hashState(back.state)).toBe(hashState(before.state));
    });

    it("strays are in the hash on their own: same counts, different stray, different hash", () => {
      const base = startHandGame(twoBoxes, eight).state;
      const c = { type: "C", owner: 0 } as const;
      const k = { type: "K", owner: 2 } as const;
      const tail = (strayCards: State["strayCards"]) => canonicalList({ ...base, strayCards }).slice(canonicalList(base).length);
      // box.C.0 sorts before box.K.1, so box.K.1 is index 1.
      expect(tail({ "box.K.1": [c] })).toEqual([1, 1, 4, 0]);
      expect(tail({ "box.C.0": [k] })).toEqual([0, 1, 1, 2]);
      expect(hashState({ ...base, strayCards: { "box.K.1": [c] } })).not.toBe(hashState({ ...base, strayCards: { "box.K.1": [k] } }));
      expect(tail({})).toEqual([]);
    });

    it("strays keep a set order, whichever went in first", () => {
      const eleven = hand({ params: { cards: 9 } });
      const mixed: Module = {
        ...conwip,
        initialState: (params, lineLength, mode) => ({
          ...conwip.initialState(params, lineLength, mode),
          boxes: { "box.C.0": 0, "box.K.1": 1, "box.K.2": 1 },
        }),
      };
      let game = startHandGame(mixed, eleven);
      const a: ActionBody = { kind: "move", station: 3, fromZone: "inbound.3", toZone: "box.K.1", token: "card" };
      const fromK2: ActionBody = { kind: "move", station: 3, fromZone: "box.K.2", toZone: "inbound.3", token: "card" };
      // A C card goes in, job 2 takes box.K.2's card, and that K card goes in after the C card.
      game = play2(game, [a, fromK2, a], mixed, eleven);
      // K sorts before C by card code, so the later K card still comes first.
      expect(game.state.strayCards["box.K.1"]).toEqual([{ type: "K", owner: 2 }, stray]);
    });
  });

  it("a job moved out of a zone and back lands in the same place", () => {
    let game = startHandGame(conwip, run);
    game = play(game, [
      { kind: "move", station: 3, fromZone: "inbound.3", toZone: "inbound.1", token: "job" },
    ], run);
    expect(game.state.zones["inbound.1"]).toEqual([2, 5, 6, 7]);
    game = applyAction(game, { kind: "move", station: 3, fromZone: "inbound.1", toZone: "inbound.3", token: "job" }, conwip, run);
    expect(game.state.zones["inbound.3"]).toEqual([2]);
    expect(hashState(game.state)).toBe(hashState(startHandGame(conwip, run).state));
  });

  it("release takes cards while any remain, then jobs enter bare", () => {
    let game = startHandGame(conwip, run);
    game = play(game, [
      { kind: "move", station: 3, fromZone: "inbound.3", toZone: "box.C.0", token: "card" },
      { kind: "endTurn", station: 3 },
      { kind: "endTurn", station: 2 },
      { kind: "release", count: 3 },
    ], run);
    expect(game.state.jobs[8]).toMatchObject({ card: { type: "C", owner: 0 }, arrival: 1, released: 1 });
    expect(game.state.jobs[9]!.card).toBeNull();
    expect(game.state.jobs[10]!.card).toBeNull();
    expect(game.state.boxes["box.C.0"]).toBe(0);
    conwip.invariant(game.state);
  });

  it("a finish that does not succeed leaves the job in place, and an empty machine uses the try", () => {
    const low = hand({ stations: [station(0), station(0), station(0)] });
    let game = startHandGame(conwip, low);
    game = applyAction(game, { kind: "finish", station: 3 }, conwip, low);
    expect(game.state.zones["machine.3"]).toEqual([1]);
    const down = hand({ breakdownWindows: [{ station: 3, fromRound: 1, rounds: 1 }] });
    let broken = startHandGame(conwip, down);
    broken = applyAction(broken, { kind: "finish", station: 3 }, conwip, down);
    expect(broken.state.zones["machine.3"]).toEqual([1]);
  });

  it("a start that the rules do not allow changes nothing", () => {
    const game = startHandGame(conwip, run);
    const after = applyAction(game, { kind: "start", station: 3 }, conwip, run);
    expect(hashState(after.state)).toBe(hashState(game.state));
  });

  it("a press is held to the next round, from any turn", () => {
    let game = startHandGame(conwip, run);
    game = applyAction(game, { kind: "breakdown", station: 2, rounds: 3 }, conwip, run);
    expect(game.state.pendingDown[2]).toBe(3);
    expect(game.state.downLeft[2]).toBe(0);
    game = play(game, [{ kind: "endTurn", station: 3 }, { kind: "endTurn", station: 2 }, { kind: "endTurn", station: 1 }], run);
    expect(game.state.pendingDown[2]).toBe(0);
    expect(game.state.downLeft[2]).toBe(3);
    expect(game.state.round).toBe(2);
    expect(game.active).toBe(3);
  });

  it("markers and proposals change nothing", () => {
    const game = startHandGame(conwip, run);
    for (const body of [
      { kind: "propose", method: "conwip", value: 3, prediction: [1] },
      { kind: "committed", attempt: 0 },
      { kind: "checkRound" },
    ] as ActionBody[]) {
      expect(applyAction(game, body, conwip, run)).toBe(game);
    }
  });
});

describe("rewind", () => {
  const run = hand();
  it("goes back to the start of that round, and everything undone is gone", () => {
    let game = startHandGame(conwip, run);
    const hashesAtStart = [hashState(game.state)];
    for (let t = 1; t <= 5; t++) {
      game = play(game, correctRound(game.state).bodies, run);
      hashesAtStart.push(hashState(game.state));
    }
    expect(game.state.round).toBe(6);
    const back = applyAction(game, { kind: "rewind", toRound: 3 }, conwip, run);
    expect(back.state.round).toBe(3);
    expect(hashState(back.state)).toBe(hashesAtStart[2]);
    expect(back.active).toBe(3);
    expect(back.roundStarts).toHaveLength(3);
    // Playing on gives the same rounds again.
    const forward = play(back, correctRound(back.state).bodies, run);
    expect(hashState(forward.state)).toBe(hashesAtStart[3]);
  });
  it("to the current round undoes moves in it, and a finish can be tried again", () => {
    let game = startHandGame(conwip, run);
    game = applyAction(game, { kind: "finish", station: 3 }, conwip, run);
    game = applyAction(game, { kind: "rewind", toRound: 1 }, conwip, run);
    expect(hashState(game.state)).toBe(hashState(startHandGame(conwip, run).state));
    expect(() => applyAction(game, { kind: "finish", station: 3 }, conwip, run)).not.toThrow();
  });
  it("from mid turn, resets the active station and the tries", () => {
    let game = startHandGame(conwip, run);
    game = play(game, [
      { kind: "finish", station: 3 },
      { kind: "endTurn", station: 3 },
      { kind: "finish", station: 2 },
    ], run);
    expect(game.active).toBe(2);
    game = applyAction(game, { kind: "rewind", toRound: 1 }, conwip, run);
    expect(game.active).toBe(3);
    expect(game.tried).toEqual([]);
    expect(() => applyAction(game, { kind: "finish", station: 2 }, conwip, run)).toThrow(errorCode("not_your_turn"));
    expect(() => applyAction(game, { kind: "finish", station: 3 }, conwip, run)).not.toThrow();
  });
  it("undoes a press too", () => {
    let game = startHandGame(conwip, run);
    game = applyAction(game, { kind: "breakdown", station: 2, rounds: 3 }, conwip, run);
    game = applyAction(game, { kind: "rewind", toRound: 1 }, conwip, run);
    expect(game.state.pendingDown[2]).toBe(0);
  });
});

describe("replay", () => {
  const run = hand({ stations: [station(800000), station(800000), station(800000)] });
  const bodies: ActionBody[] = [
    { kind: "finish", station: 3 },
    { kind: "start", station: 3 },
    { kind: "checkRound" },
    { kind: "endTurn", station: 3 },
    { kind: "breakdown", station: 1, rounds: 2 },
    { kind: "finish", station: 2 },
    { kind: "start", station: 2 },
    { kind: "endTurn", station: 2 },
    { kind: "finish", station: 1 },
    { kind: "start", station: 1 },
    { kind: "endTurn", station: 1 },
    { kind: "finish", station: 3 },
    { kind: "rewind", toRound: 1 },
    { kind: "finish", station: 3 },
  ];

  it("gives the same state and hash as the live game, with an empty log at the start", () => {
    const log = logOf(run, bodies);
    const { state, hash } = replay(run, log, conwip);
    expect(hash).toBe(log.at(-1)!.hash);
    expect(hashState(state)).toBe(hash);
    const empty = replay(run, [], conwip);
    expect(empty.hash).toBe(hashState(startHandGame(conwip, run).state));
  });

  it("two replays of one log agree, and a null hash skips the check", () => {
    const log = logOf(run, bodies);
    expect(replay(run, log, conwip).hash).toBe(replay(run, log, conwip).hash);
    const marker: Action = { seq: 99, actionId: "m", seat: 0, round: 1, hash: null, summary: null, flagged: false, kind: "committed", attempt: 0 };
    expect(replay(run, [...log, marker], conwip).hash).toBe(log.at(-1)!.hash);
  });

  it("a hash that differs throws replay_failed", () => {
    const log = logOf(run, bodies);
    const bad = log.map((action, i) => (i === 3 ? { ...action, hash: (action.hash! + 1) >>> 0 } : action));
    expect(() => replay(run, bad, conwip)).toThrow(errorCode("replay_failed"));
  });

  it("an entry that breaks a limit throws replay_failed, keeping the cause", () => {
    const bad: Action = { seq: 1, actionId: "x", seat: 1, round: 1, hash: null, summary: null, flagged: false, kind: "finish", station: 2 };
    expect(() => replay(run, [bad], conwip)).toThrow(errorCode("replay_failed"));
    try {
      replay(run, [bad], conwip);
    } catch (error) {
      expect((error as Error).cause).toEqual(errorCode("not_your_turn"));
    }
  });

  it("another seed gives another hash after a finish, since the plant differs", () => {
    const log = logOf(run, bodies.slice(0, 11));
    expect(() => replay({ ...run, seed: 2 }, log, conwip)).toThrow(errorCode("replay_failed"));
  });

  it("uses the emit it is given", () => {
    const rules: string[] = [];
    replay(run, logOf(run, bodies), conwip, (event) => rules.push(event.rule));
    expect(rules.length).toBeGreaterThan(0);
  });
});
