/** Validator cases and share link round trips, item 40. Expected values come from docs/data_model.md. */
import { describe, expect, it } from "vitest";
import { baseScenario, CURRENT_VERSIONS, plainStation } from "../../src/core/scenario";
import { plannedLoad, scenarioIsValid, scenarioWarnings, validateScenario } from "../../src/core/validator";
import type { Scenario } from "../../src/core/types";
import { conwip, METHODS, push } from "../../src/methods";
import { decodeReplay, decodeScenario, encodeReplay, encodeScenario, shareLinksSupported } from "../../src/ui/shareLink";

const cap = (over: Partial<Scenario> = {}) => baseScenario({ method: "conwip", params: { cards: 12 }, ...over });
const rate = (over: Partial<Scenario> = {}) => baseScenario({ method: "push", params: { onArrival: 0, releaseRatePpm: 700_000 }, ...over });
const errorsOf = (raw: unknown) => {
  const result = validateScenario(raw, { methods: METHODS });
  return result.ok ? [] : result.errors;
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
    ["the old customer wait target", { decision: { menu: 0, objective: { floorWipLimit: 15, customerWaitTarget: 9 } as never, predicted: 0, baselines: 0, timeBudget: 0 } }],
  ])("%s", (_name, over) => {
    expect(errorsOf(cap(over)).length).toBeGreaterThan(0);
  });
  it("accepts the design's objective and steady orders of 1.1 a round, which the decision game needs at a plan of 1.0", () => {
    const decision = { menu: 0, objective: { floorWipLimit: 15, outputShareMinPpm: 900_000 }, predicted: 0, baselines: 0, timeBudget: 0 };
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
    expect(errorsOf(rate({ mode: "slide" }))).toContain("push has no hand play");
  });
  it.each([null, 7, "x", [], {}])("non scenarios do not throw: %j", (raw) => {
    expect(validateScenario(raw).ok).toBe(false);
  });
  it("wrong types inside do not throw", () => {
    for (const key of Object.keys(cap())) expect(validateScenario({ ...cap(), [key]: 3.5 }).ok).toBe(false);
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
  it("the dry run is seeded, and it ignores a hidden capacity figure", () => {
    const scenario = cap({ params: { cards: 3 }, decisionSeed: 42 });
    expect(scenarioWarnings(scenario, conwip)).toEqual(scenarioWarnings(scenario, conwip));
    expect(scenarioWarnings({ ...scenario, capacityError: { lowPpm: 100_000, highPpm: 100_000 } }, conwip)).toEqual(scenarioWarnings(scenario, conwip));
  });
});

describe("share links", () => {
  it("are supported where the tests run", () => expect(shareLinksSupported()).toBe(true));
  it("round trip a scenario through URL safe text", async () => {
    const scenario = cap({ label: "Tight caps, é" });
    const link = await encodeScenario(scenario);
    expect(link).toMatch(/^#s=[A-Za-z0-9_-]+$/);
    expect(await decodeScenario(link, { methods: METHODS })).toEqual({ ok: true, value: scenario });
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
  it("refuse a link that expands past the limit", async () => {
    const link = await encodeReplay({ scenario: cap(), log: new Array(3_000_000).fill(0) as never[] });
    expect(await decodeReplay(link)).toEqual({ ok: false, errors: ["the link holds too much data"] });
  });
});
