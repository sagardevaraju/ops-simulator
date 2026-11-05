/** Validator cases and share link round trips, item 40. Expected values come from docs/data_model.md. */
import { describe, expect, it } from "vitest";
import { baseScenario, CURRENT_VERSIONS, plainStation } from "../../src/core/scenario";
import { plannedLoad, scenarioWarnings } from "../../src/core/scenarioWarnings";
import { roomScenarioIsValid, scenarioIsValid, validateScenario } from "../../src/core/validator";
import type { Scenario } from "../../src/core/types";
import { conwip, getMethod, push } from "../../src/methods";
import { runGame } from "../../src/core/engine";
import { runSettings } from "../../src/core/plant";
import { startHandGame } from "../../src/core/replay";
import { shareOfPlanProblems } from "../../src/core/validator";
import { decodeReplay, decodeScenario, encodeReplay, encodeScenario, shareLinksSupported } from "../../src/ui/shareLink";

const cap = (over: Partial<Scenario> = {}) => baseScenario({ method: "conwip", params: { cards: 12 }, ...over });
const rate = (over: Partial<Scenario> = {}) => baseScenario({ method: "push", params: { onArrival: 0, releaseRatePpm: 700_000 }, ...over });
const errorsOf = (raw: unknown) => {
  const result = validateScenario(raw);
  return result.ok ? [] : result.errors;
};
const decision = {
  menu: 0,
  objective: { floorWipLimit: 12, outputShareMin: 0.9, backlogGrowthMax: 0.005 },
  settleGrowthMax: 0.005,
  predicted: 0,
  baselines: 0,
  timeBudget: 0,
};
const codes = (scenario: Scenario, module = conwip) => scenarioWarnings(scenario, module).map((w) => w.code);

describe("the shared part refuses", () => {
  it("accepts good scenarios, with and without the method list", () => {
    expect(errorsOf(cap())).toEqual([]);
    expect(errorsOf(rate())).toEqual([]);
    expect(scenarioIsValid(cap())).toBe(true);
  });
  it("release on arrival with no order stream, on the server's path too", () => {
    const bad = rate({ params: { onArrival: 1, releaseRatePpm: 0 } });
    expect(errorsOf(bad)).toContain("release on arrival needs an order stream");
    expect(scenarioIsValid(bad)).toBe(false);
    expect(errorsOf({ ...bad, orders: { pattern: "steady", ratePpm: 720_000 } })).toEqual([]);
  });
  it.each([[5000, 5000], [5000, 5001]])("warm up at or above horizon: horizon %d, warm up %d", (horizon, warmUp) => {
    expect(errorsOf(cap({ horizon, warmUp }))).toContain("warmUp must be below horizon");
  });
  it("accepts warm up one below horizon", () => {
    expect(errorsOf(cap({ horizon: 5000, warmUp: 4999 }))).toEqual([]);
  });
  it.each<[string, Partial<Scenario>]>([
    ["horizon above 100,000", { horizon: 100_001 }],
    ["11 stations", { lineLength: 11, stations: Array.from({ length: 11 }, () => plainStation(800_000)) }],
    ["101 cards", { params: { cards: 101 } }],
    ["0 cards", { params: { cards: 0 } }],
    ["fractional cards", { params: { cards: 2.5 } }],
    ["a success chance above 1", { stations: [plainStation(1_000_001), plainStation(800_000), plainStation(800_000)] }],
    ["a row count that differs from the line", { stations: [plainStation(800_000)] }],
    ["k of 21", { stations: [plainStation(800_000, 21), plainStation(800_000), plainStation(800_000)] }],
    ["a window on a missing station", { breakdownWindows: [{ station: 4, fromRound: 1, rounds: 1 }] }],
    ["a random order chance above 1", { orders: { pattern: "random", ratePpm: 1_000_001 } }],
    ["0 replications", { replications: 0 }],
    ["guided rounds of 21", { guidedRounds: 21 }],
    ["a seed above 2^32 - 1", { decisionSeed: 4_294_967_296 }],
    ["a long label", { label: "x".repeat(61) }],
    ["an unknown method", { method: "mystery" }],
    ["low capacity error above high", { capacityError: { lowPpm: 900_000, highPpm: 800_000 } }],
    ["the old customer wait target", { decision: { ...decision, objective: { floorWipLimit: 12, customerWaitTarget: 9 } as never } }],
    ["an output share above 1", { decision: { ...decision, objective: { ...decision.objective, outputShareMin: 90 } } }],
    ["no settle bound", { decision: { ...decision, settleGrowthMax: undefined as never } }],
  ])("%s", (_name, over) => {
    expect(errorsOf(cap(over)).length).toBeGreaterThan(0);
  });
  it("accepts the design's objective and steady orders of 1.1 a round, which the decision game needs at a plan of 1.0", () => {
    expect(errorsOf(cap({ decision, orders: { pattern: "steady", ratePpm: 1_100_000 } }))).toEqual([]);
  });
  it("a version mismatch, a wrong schema and unknown fields", () => {
    expect(errorsOf(cap({ versions: { ...CURRENT_VERSIONS, plant: 99 } }))).toContain(`versions.plant must be ${CURRENT_VERSIONS.plant}`);
    expect(errorsOf(cap({ schema: 99 })).length).toBeGreaterThan(0);
    expect(errorsOf({ ...cap(), extra: 1 })).toContain("scenario has an unknown field extra");
  });
  it("hand play rules: three stations, literal, the slide's cards", () => {
    expect(errorsOf(cap({ mode: "slide", params: { cards: 7 } }))).toEqual([]);
    expect(errorsOf(cap({ mode: "slide", params: { cards: 8 } }))).toContain("hand play uses the slide's value for params.cards");
    expect(errorsOf(cap({ mode: "slide", params: { cards: 7 }, handOff: "none" }))).toContain("hand play is always literal");
    // Push plays by hand since 2026-11-04, at the slide's rate of one job a round.
    expect(errorsOf(rate({ mode: "slide" }))).toEqual(["hand play uses the slide's value for params.releaseRatePpm"]);
    expect(errorsOf(rate({ mode: "slide", params: { onArrival: 0, releaseRatePpm: 1_000_000 } }))).toEqual([]);
    const batchOnly = [{ id: "push", supports: { batch: true, handPlay: false, guided: false }, slideLineLength: null, params: [] }];
    const result = validateScenario(rate({ mode: "slide", params: {} }), { methods: batchOnly });
    expect(result.ok ? [] : result.errors).toContain("push has no hand play");
  });
  it("list params: kanban cards by loop and the MRP schedule, at the right length", () => {
    const k1 = (cards: number[], over: Partial<Scenario> = {}) => baseScenario({ method: "kanban1", params: { cards }, ...over });
    expect(errorsOf(k1([3, 1, 2, 1]))).toEqual([]);
    expect(errorsOf(k1([3, 1, 2]))).toContain("params.cards needs 4 values");
    expect(errorsOf(k1([3, 1, 0, 1]))).toContain("params.cards must be 1 to 50");
    expect(errorsOf(k1([3, 1, 2, 1], { mode: "slide" }))).toEqual([]);
    expect(errorsOf(k1([1, 2, 2, 2], { mode: "slide" }))).toContain("hand play uses the slide's value for params.cards");
    expect(errorsOf(baseScenario({ method: "kanban1", params: { cards: 7 } }))).toContain("params.cards has the wrong shape");
    const k2 = baseScenario({ method: "kanban2", params: { production: [1, 2, 2], move: [4, 1, 2] }, mode: "slide" });
    expect(errorsOf(k2)).toEqual([]);
    expect(errorsOf({ ...k2, params: { production: [1, 2, 2] } })).toContain("params.move is required");
    const plan = (schedule: unknown) => baseScenario({ method: "mrp", params: { schedule } as Scenario["params"] });
    expect(errorsOf(plan([4, 2, 2, 1, 4, 4, 4, 4]))).toEqual([]);
    expect(errorsOf(plan([]))).toContain("params.schedule needs 1 to 200 values");
    expect(errorsOf(plan(new Array(201).fill(1)))).toContain("params.schedule needs 1 to 200 values");
    expect(errorsOf(plan(4))).toContain("params.schedule has the wrong shape");
  });
  it.each([null, 7, "x", [], {}])("non scenarios do not throw: %j", (raw) => {
    expect(validateScenario(raw).ok).toBe(false);
  });
  it("wrong types inside do not throw", () => {
    for (const key of Object.keys(cap())) expect(validateScenario({ ...cap(), [key]: 3.5 }).ok).toBe(false);
  });
});

describe("hidden capacity, plan form by default", () => {
  const game = (over: Partial<Scenario> = {}) =>
    cap({ capacityError: { lowPpm: -200_000, highPpm: 200_000 }, orders: { pattern: "steady", ratePpm: 0, loadAtPlanPpm: 1_100_000 }, ...over });
  it("accepts the decision game's range, minus 20% to plus 20%, and refuses the range turned round", () => {
    expect(errorsOf(game())).toEqual([]);
    expect(errorsOf(game({ capacityError: { lowPpm: 200_000, highPpm: -200_000 } }))).toEqual(["capacityError.lowPpm must not be above highPpm"]);
  });
  it("allows minus 999,999 and refuses minus 1,000,000, which leaves no plan figure", () => {
    expect(errorsOf(game({ capacityError: { lowPpm: -999_999, highPpm: 0 }, orders: { pattern: "steady", ratePpm: 0, loadAtPlanPpm: 1 } }))).toEqual([]);
    expect(errorsOf(game({ capacityError: { lowPpm: -1_000_000, highPpm: 0 } }))).toContain("capacityError.lowPpm must be -999999 to 1000000");
  });
  it("requires loadAtPlanPpm with an order stream, and not without one", () => {
    expect(errorsOf(game({ orders: { pattern: "steady", ratePpm: 0 } }))).toEqual(["orders.loadAtPlanPpm is required with a capacity error and an order stream"]);
    expect(errorsOf(game({ orders: { pattern: "none", ratePpm: 0 } }))).toEqual([]);
  });
  it("refuses a random order chance above 1,000,000 anywhere in the range. By hand: at minus 25%, plan is 800,000 / 0.75 = 1,066,666", () => {
    const random = (lowPpm: number) => game({ capacityError: { lowPpm, highPpm: 0 }, orders: { pattern: "random", ratePpm: 0, loadAtPlanPpm: 1_000_000 } });
    expect(errorsOf(random(-200_000))).toEqual([]);
    expect(errorsOf(random(-250_000))).toEqual(["at capacityError's low end the order rate is 1066666, above 1000000"]);
  });
  it("refuses a product past 2^53. By hand: at minus 999,999 the plan figure is 800,000,000,000, and 2,000,000 times that is 1.6e18", () => {
    const huge = game({ capacityError: { lowPpm: -999_999, highPpm: 0 }, orders: { pattern: "steady", ratePpm: 0, loadAtPlanPpm: 2_000_000 } });
    expect(errorsOf(huge)).toEqual(["capacityError's low end makes the order rate pass exact whole numbers"]);
  });
  it("the success form keeps its old limits: 0 to 1,000,000, and times k at most 1,000,000", () => {
    expect(errorsOf(game({ capacityForm: "success", capacityError: { lowPpm: 640_000, highPpm: 960_000 } }))).toEqual([]);
    expect(errorsOf(game({ capacityForm: "success", capacityError: { lowPpm: -1, highPpm: 960_000 } })).length).toBe(1);
    const k2 = [plainStation(800_000, 2), plainStation(800_000), plainStation(800_000)];
    expect(errorsOf(game({ capacityForm: "success", stations: k2, capacityError: { lowPpm: 400_000, highPpm: 600_000 } }))).toEqual([
      "capacityError.highPpm x k must not pass 1000000",
    ]);
  });
  it("refuses an unknown form", () => {
    expect(errorsOf(game({ capacityForm: "other" as never }))).toContain("capacityForm must be plan or success, or left out");
  });
});

/** The engine's verdict on a scenario: runs, or the error it throws. Hand play for a room. */
function engineRuns(s: Scenario, room = false): boolean {
  try {
    const module = getMethod(s.method);
    if (!module) return false;
    for (let attempt = 0; attempt < 10; attempt++) {
      const settings = runSettings(s, { seed: s.decisionSeed, attempt, replication: 0 });
      if (room) startHandGame(module, settings);
      else runGame(module, settings, { horizon: Math.min(s.horizon, 50), warmUp: Math.min(s.warmUp, 10) });
    }
    return true;
  } catch {
    return false;
  }
}

/** Cases from the independent review's probes, where the server path accepted what the engine refused. */
const PROBES: [string, Scenario][] = [
  ["push with onArrival 2", rate({ params: { onArrival: 2, releaseRatePpm: 0 } })],
  ["an unknown method", baseScenario({ method: "nosuch", params: { x: 5 } })],
  ["push with no rate", rate({ params: { onArrival: 0 } })],
  ["push with no params, steady orders", rate({ params: {}, orders: { pattern: "steady", ratePpm: 500_000 } })],
  ["push by hand", rate({ mode: "slide" })],
  ["CONWIP with no cards", cap({ params: {} })],
  ["CONWIP slide start on 4 stations", cap({ mode: "slide", params: { cards: 7 }, lineLength: 4, stations: [1, 2, 3, 4].map(() => plainStation(800_000)) })],
  ["onArrival as a list", rate({ params: { onArrival: [1], releaseRatePpm: 0 } })],
  ["release on arrival with no orders", rate({ params: { onArrival: 1, releaseRatePpm: 0 } })],
  ["random orders past 1 at the low end", cap({ capacityError: { lowPpm: -210_000, highPpm: 200_000 }, orders: { pattern: "random", ratePpm: 0, loadAtPlanPpm: 1_000_000 } })],
  ["k 20 at minus 999,999", cap({ stations: [1, 2, 3].map(() => plainStation(1_000_000, 20)), capacityError: { lowPpm: -999_999, highPpm: 0 }, orders: { pattern: "steady", ratePpm: 0, loadAtPlanPpm: 1 } })],
  ["the good push", rate()],
  ["the good cap", cap()],
  ["steady orders at 2,000,001", cap({ orders: { pattern: "steady", ratePpm: 2_000_001 } })],
];

describe("the shared check refuses what the engine refuses, with no method list passed", () => {
  it.each(PROBES)("%s", (_name, scenario) => {
    if (scenarioIsValid(scenario)) expect(engineRuns(scenario)).toBe(true);
  });
  it("refuses the review's server side cases", () => {
    const refused = PROBES.filter(([, s]) => !scenarioIsValid(s)).map(([name]) => name);
    expect(refused).toEqual(PROBES.slice(0, 10).map(([name]) => name));
    // k 20 at minus 999,999 is accepted, and the engine runs it: the plan figure is 50,000,000,000, exact.
    expect(engineRuns(PROBES[10]![1])).toBe(true);
  });
  it("bounds orders over a run, so a steady rate cannot exhaust memory. By hand: 9,007,199,254 ppm for 5,000 rounds is about 45 million orders", () => {
    expect(errorsOf(cap({ orders: { pattern: "steady", ratePpm: 9_007_199_254 } }))).toEqual(["orders over the run could reach 45035996.3, above 2000000"]);
    const atLimit = cap({ orders: { pattern: "steady", ratePpm: 20_000_000 }, horizon: 100_000, warmUp: 1_000 });
    expect(errorsOf(atLimit)).toEqual([]);
    expect(errorsOf({ ...atLimit, orders: { pattern: "steady", ratePpm: 20_000_001 } })).toEqual(["orders over the run could reach 2000000.1, above 2000000"]);
  });
  it("accepts steady orders above 2,000,000 a round, since the engine runs them", () => {
    expect(engineRuns(cap({ orders: { pattern: "steady", ratePpm: 2_000_001 } }))).toBe(true);
    expect(errorsOf(cap({ orders: { pattern: "steady", ratePpm: 2_000_001 } }))).toEqual([]);
  });
  it("refuses capacityForm null, and accepts it left out", () => {
    const withNull = { ...cap(), capacityForm: null };
    expect(errorsOf(withNull)).toContain("capacityForm must be plan or success, or left out");
    expect(errorsOf(cap())).toEqual([]);
  });
});

describe("a rate given as a share of plan", () => {
  const game = (lowPpm: number) => rate({ capacityError: { lowPpm, highPpm: 0 }, orders: { pattern: "none", ratePpm: 0 } });
  it("is refused when it passes push's limit. By hand: at minus 90%, plan is 8,000,000, so a share of 1 releases 8,000,000", () => {
    expect(shareOfPlanProblems(game(-900_000), 1_000_000)).toEqual(["a share of 1000000 gives a release rate of 8000000, above push's 2000000"]);
    expect(shareOfPlanProblems(game(-200_000), 1_200_000)).toEqual([]);
  });
  it("is checked for the decision game's top share of 1.20, over the whole error range", () => {
    const withDecision = (lowPpm: number) => ({ ...game(lowPpm), decision });
    expect(errorsOf(withDecision(-200_000))).toEqual([]);
    expect(errorsOf(withDecision(-600_000))).toEqual(["decision: a share of 1200000 gives a release rate of 2400000, above push's 2000000"]);
  });
});

describe("rooms", () => {
  const room = (over: Partial<Scenario> = {}) => cap({ mode: "slide", params: { cards: 7 }, stations: [1, 2, 3].map(() => plainStation(1_000_000)), ...over });
  it("accept hand play only: refuse batch mode, hand off none and k other than 1", () => {
    expect(roomScenarioIsValid(room())).toBe(true);
    expect(validateScenario(room({ mode: "batch" }), { room: true })).toEqual({ ok: false, errors: ["a room plays by hand, so mode must be slide"] });
    expect(roomScenarioIsValid(room({ handOff: "none" }))).toBe(false);
    expect(roomScenarioIsValid(room({ stations: [plainStation(1_000_000, 5), plainStation(800_000), plainStation(800_000)] }))).toBe(false);
  });
  it("accept nothing the engine's hand play refuses, across the probes and their room versions", () => {
    for (const [name, s] of [...PROBES, ["room", room()] as [string, Scenario], ["room with none", room({ handOff: "none" })] as [string, Scenario]]) {
      for (const candidate of [s, { ...s, mode: "slide" as const }]) {
        if (roomScenarioIsValid(candidate)) expect(engineRuns(candidate, true), name).toBe(true);
      }
    }
  });
  it("refuse anything but exactly 3 stations, and the server's guard agrees", () => {
    const five = cap({ lineLength: 5, stations: Array.from({ length: 5 }, () => plainStation(800_000)) });
    expect(validateScenario(five, { room: true })).toEqual({ ok: false, errors: ["a room has exactly 3 stations", "a room plays by hand, so mode must be slide"] });
    expect(roomScenarioIsValid(five)).toBe(false);
    expect(scenarioIsValid(five)).toBe(true);
  });
});

describe("the browser part warns", () => {
  it("load exactly at 100% warns, and just below does not", () => {
    const at = cap({ orders: { pattern: "steady", ratePpm: 800_000 } });
    expect(plannedLoad(at)).toBe(1);
    expect(codes(at)).toContain("utilization_at_or_above_100");
    expect(codes(cap({ orders: { pattern: "steady", ratePpm: 799_999 } }))).not.toContain("utilization_at_or_above_100");
  });
  it("downtime counts: by hand, 0.8 x 0.9 / (0.9 + 0.1 x 10) = 0.3789, so orders of 0.5 are load 1.32", () => {
    const down = { successPpm: 800_000, k: 1, breakdownStartPpm: 100_000, breakdownLengthRounds: 10 };
    const scenario = cap({ orders: { pattern: "steady", ratePpm: 500_000 }, stations: [down, plainStation(800_000), plainStation(800_000)] });
    expect(plannedLoad(scenario)).toBeCloseTo(0.5 / (0.72 / 1.9), 10);
    expect(codes(scenario)).toContain("utilization_at_or_above_100");
  });
  it("push with no orders uses its release rate, and capacity 0 is flagged", () => {
    expect(plannedLoad(rate({ params: { onArrival: 0, releaseRatePpm: 900_000 } }))).toBeCloseTo(1.125, 10);
    const dead = rate({ stations: [plainStation(0), plainStation(800_000), plainStation(800_000)] });
    expect(plannedLoad(dead)).toBe(Infinity);
    expect(codes(dead, push)).toEqual(["utilization_at_or_above_100"]);
  });
  it("a one card cap on 3 stations warns, since 1 / (3 / 0.8 + 3) is about 0.148 against 0.8", () => {
    const warning = scenarioWarnings(cap({ params: { cards: 1 } }), conwip).find((w) => w.code === "tight_cap_output");
    expect(warning?.value).toBeCloseTo(0.148 / 0.8, 1);
  });
  it("a cap that holds orders back below 100% warns about the backlog", () => {
    expect(codes(cap({ params: { cards: 2 }, orders: { pattern: "steady", ratePpm: 700_000 } }))).toContain("tight_cap_backlog");
  });
  it("a roomy cap with slack gets no warning, and push gets no dry run", () => {
    expect(codes(cap({ params: { cards: 40 }, orders: { pattern: "steady", ratePpm: 400_000 } }))).toEqual([]);
    expect(codes(rate(), push)).toEqual([]);
  });
  it("the dry run is seeded, and with a capacity error it runs the planner exactly right, never a hidden draw", () => {
    const scenario = cap({ params: { cards: 3 }, decisionSeed: 42 });
    expect(scenarioWarnings(scenario, conwip)).toEqual(scenarioWarnings(scenario, conwip));
    const hidden = (lowPpm: number, highPpm: number) =>
      scenarioWarnings({ ...scenario, capacityError: { lowPpm, highPpm }, orders: { pattern: "steady", ratePpm: 0, loadAtPlanPpm: 500_000 } }, conwip).filter((w) => w.code !== "utilization_at_or_above_100");
    const stated = scenarioWarnings({ ...scenario, orders: { pattern: "steady", ratePpm: 400_000 } }, conwip);
    expect(hidden(-100_000, 100_000)).toEqual(stated);
    expect(hidden(150_000, 150_000)).toEqual(stated);
  });
  it("under the plan form, load is judged at the low end of the error range. By hand: 1.1 x 0.8 / 0.8 / 0.8 = 1.375", () => {
    const scenario = cap({ capacityError: { lowPpm: -200_000, highPpm: 200_000 }, orders: { pattern: "steady", ratePpm: 0, loadAtPlanPpm: 1_100_000 } });
    expect(plannedLoad(scenario)).toBeCloseTo(1.375, 10);
  });
});

describe("share links", () => {
  it("are supported where the tests run", () => expect(shareLinksSupported()).toBe(true));
  it("round trip a scenario through URL safe text", async () => {
    const scenario = cap({ label: "Tight caps, é" });
    const link = await encodeScenario(scenario);
    expect(link).toMatch(/^#s=[A-Za-z0-9_-]+$/);
    expect(await decodeScenario(link)).toEqual({ ok: true, value: scenario });
  });
  it("round trip a replay with its log", async () => {
    const log = [{ seq: 1, actionId: "a", seat: 1, round: 1, hash: 5, summary: null, flagged: false, kind: "endTurn", station: 3 }] as never[];
    const link = await encodeReplay({ scenario: cap(), log });
    expect(link.startsWith("#r=")).toBe(true);
    expect(await decodeReplay(link)).toEqual({ ok: true, value: { scenario: cap(), log } });
  });
  it("refuse a link whose scenario the validator refuses", async () => {
    const result = await decodeScenario(await encodeScenario(cap({ warmUp: 9_999, horizon: 100 })));
    expect(result).toEqual({ ok: false, errors: ["warmUp must be below horizon"] });
  });
  it.each(["", "#", "#s=", "#s=!!!", "#s=AAAA", "#x=abc"])("refuse junk without throwing: %s", async (junk) => {
    expect((await decodeScenario(junk)).ok).toBe(false);
  });
  it("refuse anything after the compressed stream, which the review found was accepted", async () => {
    const link = await encodeScenario(cap());
    expect((await decodeScenario(link)).ok).toBe(true);
    expect(await decodeScenario(`${link}AAAA`)).toEqual({ ok: false, errors: ["the link is not readable"] });
    expect(await decodeScenario(link.slice(0, -2))).toEqual({ ok: false, errors: ["the link is not readable"] });
  });
  it("always check params, with no options passed", async () => {
    const pushTwo = await encodeScenario(rate({ params: { onArrival: 2, releaseRatePpm: 0 } }));
    expect(await decodeScenario(pushTwo)).toEqual({ ok: false, errors: ["params.onArrival must be 0 to 1"] });
    const unknown = await encodeReplay({ scenario: baseScenario({ method: "nosuch", params: {} }), log: [] });
    expect(await decodeReplay(unknown)).toEqual({ ok: false, errors: ["method nosuch is not in the method list"] });
  });
  it("refuse a link with one edited character, by its checksum", async () => {
    const link = await encodeScenario(cap({ label: "a label long enough to edit in the middle" }));
    const at = Math.floor(link.length / 2);
    const swap = link[at] === "A" ? "B" : "A";
    expect(await decodeScenario(link.slice(0, at) + swap + link.slice(at + 1))).toEqual({ ok: false, errors: ["the link was changed or damaged"] });
  });
  it("refuse a deeply nested decision cleanly, in a link and on the server path", async () => {
    let deep: unknown = 0;
    for (let i = 0; i < 100_000; i++) deep = [deep];
    const nested = { ...cap(), decision: { ...decision, menu: deep } };
    expect(() => validateScenario(nested)).not.toThrow();
    expect(validateScenario(nested)).toEqual({ ok: false, errors: ["a scenario may nest at most 8 levels deep"] });
    expect(scenarioIsValid(nested)).toBe(false);
    const shallow = { ...cap(), decision: { ...decision, menu: [[[1]]] } };
    expect(errorsOf(shallow)).toEqual([]);
  });
  it("refuse a link that expands past the limit", async () => {
    const link = await encodeReplay({ scenario: cap(), log: new Array(3_000_000).fill(0) as never[] });
    expect(await decodeReplay(link)).toEqual({ ok: false, errors: ["the link holds too much data"] });
  });
});
