import { describe, expect, it } from "vitest";
import { hiddenCapacityPpm, hiddenPlanErrorPpm, normalizeSeed, planCapacityPpm, plantDraws, plantValue, STREAM } from "../../src/core/plant";
import { fnv1aWords, murmur3Bytes, murmur3Words } from "../../src/core/rng";

const code = (name: string) => expect.objectContaining({ code: name });

/** Five check values from docs/plant_spec.md. */
const checks: [number[], number, number][] = [
  [[1, 0, 0, 0, 0, 1, 1], 908264747, 264747],
  [[1, 7, 0, 0, 0, 2, 1], 1888344804, 344804],
  [[1, 4294967295, 3, 199, 0, 3, 5000], 1459889927, 889927],
  [[1, 7, 0, 0, 2, 0, 12], 691158266, 158266],
  [[1, 7, 2, 0, 3, 0, 0], 524159673, 159673],
];

describe("plant check values", () => {
  it.each(checks)("key %j", (key, hash, value) => {
    expect(murmur3Words(key)).toBe(hash);
    const [a, b, c, d, e, f, g] = key as [number, number, number, number, number, number, number];
    expect(plantValue(a, b, c, d, e, f, g)).toBe(value);
  });
});

describe("murmur3 against published reference values", () => {
  const text = (s: string) => new TextEncoder().encode(s);
  it.each([
    ["", 0, 0x00000000],
    ["", 1, 0x514e28b7],
    ["", 0xffffffff, 0x81f16f39],
    ["test", 0x9747b28c, 0x704b81dc],
    ["Hello, world!", 0x9747b28c, 0x24884cba],
    ["The quick brown fox jumps over the lazy dog", 0x9747b28c, 0x2fa826cd],
    ["abc", 0, 0xb3dd93fa],
  ])("%j with seed %d", (input, seed, want) => {
    expect(murmur3Bytes(text(input as string), seed as number)).toBe(want);
  });

  it("the word version equals the byte version on the little endian bytes", () => {
    for (const [key] of checks) {
      const bytes = new Uint8Array(new Uint32Array(key).buffer);
      expect(murmur3Bytes(bytes, 0)).toBe(murmur3Words(key));
    }
  });
});

describe("FNV 1a", () => {
  it("matches the published values for four byte inputs", () => {
    // Published test vector: FNV 1a 32 of the empty input is the offset basis.
    expect(fnv1aWords([])).toBe(0x811c9dc5);
    // "abcd" as a little endian word, computed with a separate Python loop.
    const abcd = 0x64636261;
    expect(fnv1aWords([abcd])).toBe(0xce3479bd);
  });
});

describe("index limits", () => {
  const good = [1, 7, 0, 0, 0, 1, 0] as const;
  it.each([
    ["plantVersion 0", [0, 7, 0, 0, 0, 1, 0]],
    ["plantVersion too big", [65536, 7, 0, 0, 0, 1, 0]],
    ["negative seed", [1, -1, 0, 0, 0, 1, 0]],
    ["seed too big", [1, 4294967296, 0, 0, 0, 1, 0]],
    ["fractional seed", [1, 0.5, 0, 0, 0, 1, 0]],
    ["attempt too big", [1, 7, 10000, 0, 0, 1, 0]],
    ["replication too big", [1, 7, 0, 10000, 0, 1, 0]],
    ["stream too big", [1, 7, 0, 0, 5, 1, 0]],
    ["station too big", [1, 7, 0, 0, 0, 11, 0]],
    ["service with no station", [1, 7, 0, 0, 0, 0, 0]],
    ["orders with a station", [1, 7, 0, 0, 2, 1, 0]],
    ["round too big", [1, 7, 0, 0, 0, 1, 1000001]],
    ["negative round", [1, 7, 0, 0, 0, 1, -1]],
    ["hidden capacity past round 0", [1, 7, 0, 0, 3, 0, 1]],
  ])("%s throws", (_name, key) => {
    const [a, b, c, d, e, f, g] = key as [number, number, number, number, number, number, number];
    expect(() => plantValue(a, b, c, d, e, f, g)).toThrow(code("plant_index_out_of_range"));
  });
  it("accepts the limits themselves", () => {
    expect(() => plantValue(...good)).not.toThrow();
    expect(() => plantValue(65535, 4294967295, 9999, 9999, 0, 10, 1000000)).not.toThrow();
  });
});

describe("seed normalization", () => {
  it("treats 007 and 7 as one seed", () => {
    expect(normalizeSeed("007")).toBe(7);
    expect(normalizeSeed("7")).toBe(7);
    expect(normalizeSeed(7)).toBe(7);
    expect(normalizeSeed("000")).toBe(0);
    expect(normalizeSeed("004294967295")).toBe(4294967295);
  });
  it.each(["4294967296", "12345678901", "-1", "1.5", "abc", ""])("refuses %j", (entry) => {
    expect(() => normalizeSeed(entry)).toThrow(code("plant_index_out_of_range"));
  });
});

describe("plant values stay put", () => {
  const key = { plantVersion: 1, seed: 7, attempt: 0, replication: 0 };
  it("do not depend on horizon or line length, since a value is a pure function of its key", () => {
    const short: number[] = [];
    for (let round = 1; round <= 100; round++) {
      const draws = plantDraws(key, round);
      for (const station of [1, 2, 3]) short.push(draws.service(station));
    }
    const long: number[] = [];
    for (let round = 1; round <= 1000; round++) {
      const draws = plantDraws(key, round);
      for (const station of [1, 2, 3, 4, 5]) {
        const value = draws.service(station);
        if (round <= 100 && station <= 3) long.push(value);
      }
    }
    expect(long).toEqual(short);
  });

  it("game round t uses key round t - 1, so a first round uses key round 0", () => {
    expect(plantDraws(key, 1).service(2)).toBe(plantValue(1, 7, 0, 0, STREAM.service, 2, 0));
    expect(plantDraws(key, 13).orders()).toBe(158266);
  });

  it("a plant at 720000 succeeds on a subset of the rounds of the plant at 800000", () => {
    let low = 0;
    let high = 0;
    for (let round = 0; round < 5000; round++) {
      const value = plantValue(1, 42, 0, 0, STREAM.service, 1, round);
      if (value < 720000) {
        low++;
        expect(value < 800000).toBe(true);
      }
      if (value < 800000) high++;
    }
    expect(low).toBeGreaterThan(0);
    expect(low).toBeLessThan(high);
  });
});

describe("plant statistics, with limits stated before the run", () => {
  const n = 200_000;
  it("success rate falls within 3.5 standard errors of the chance", () => {
    for (const ppm of [100000, 500000, 800000, 990000]) {
      const p = ppm / 1e6;
      let hits = 0;
      for (let round = 0; round < n; round++) if (plantValue(1, 3, 0, 0, STREAM.service, 2, round) < ppm) hits++;
      expect(Math.abs(hits / n - p)).toBeLessThan(3.5 * Math.sqrt((p * (1 - p)) / n));
    }
  });

  /** A correlation of independent series has standard error 1 / sqrt(n). */
  function correlation(a: number[], b: number[]): number {
    const meanA = a.reduce((s, x) => s + x, 0) / a.length;
    const meanB = b.reduce((s, x) => s + x, 0) / b.length;
    let ab = 0;
    let aa = 0;
    let bb = 0;
    for (let i = 0; i < a.length; i++) {
      const x = a[i]! - meanA;
      const y = b[i]! - meanB;
      ab += x * y;
      aa += x * x;
      bb += y * y;
    }
    return ab / Math.sqrt(aa * bb);
  }

  const series = (f: (i: number) => number, count = 100_000) => Array.from({ length: count }, (_, i) => f(i));
  const limit = 3.5 / Math.sqrt(100_000);

  it("shows no correlation across stations", () => {
    const a = series((r) => plantValue(1, 5, 0, 0, 0, 1, r));
    const b = series((r) => plantValue(1, 5, 0, 0, 0, 2, r));
    expect(Math.abs(correlation(a, b))).toBeLessThan(limit);
  });
  it("shows no correlation across rounds", () => {
    const a = series((r) => plantValue(1, 5, 0, 0, 0, 1, r));
    const b = series((r) => plantValue(1, 5, 0, 0, 0, 1, r + 1));
    expect(Math.abs(correlation(a, b))).toBeLessThan(limit);
  });
  it("shows no correlation across replications", () => {
    const a = series((r) => plantValue(1, 5, 0, 0, 0, 1, r));
    const b = series((r) => plantValue(1, 5, 0, 1, 0, 1, r));
    expect(Math.abs(correlation(a, b))).toBeLessThan(limit);
  });
  it("shows no correlation across streams", () => {
    const a = series((r) => plantValue(1, 5, 0, 0, 0, 1, r));
    const b = series((r) => plantValue(1, 5, 0, 0, 1, 1, r));
    expect(Math.abs(correlation(a, b))).toBeLessThan(limit);
  });
});

describe("hidden capacity", () => {
  it("stays inside the stated range and is uniform across seeds", () => {
    let sum = 0;
    const n = 20000;
    for (let seed = 0; seed < n; seed++) {
      const value = hiddenCapacityPpm(1, seed, 0, 600000, 800000);
      expect(value).toBeGreaterThanOrEqual(600000);
      expect(value).toBeLessThanOrEqual(800000);
      expect(Number.isInteger(value)).toBe(true);
      sum += value;
    }
    const sd = 200001 / Math.sqrt(12);
    expect(Math.abs(sum / n - 700000)).toBeLessThan((3.5 * sd) / Math.sqrt(n));
  });
  it("holds one figure across replications, since replication is forced to 0", () => {
    expect(plantValue(1, 7, 2, 9, STREAM.capacity, 0, 0)).toBe(159673);
    expect(plantValue(1, 7, 2, 0, STREAM.capacity, 0, 0)).toBe(159673);
  });
  it("uses the check value by hand: 600000 + floor(159673 x 200001 / 1,000,000)", () => {
    // 159673 x 200001 = 31,934,759,673, floor over 1,000,000 is 31,934.
    expect(hiddenCapacityPpm(1, 7, 2, 600000, 800000)).toBe(631934);
  });
  it("reaches both ends of the range: at low 0 and high 1 the value splits at 500,000", () => {
    for (let seed = 0; seed < 200; seed++) {
      const value = plantValue(1, seed, 0, 0, STREAM.capacity, 0, 0);
      expect(hiddenCapacityPpm(1, seed, 0, 0, 1)).toBe(value >= 500000 ? 1 : 0);
    }
  });
  it("a figure with low equal to high is that figure", () => {
    expect(hiddenCapacityPpm(1, 7, 2, 750000, 750000)).toBe(750000);
  });
});

describe("the planner's error, plan form", () => {
  it("uses the check value by hand: -200000 + floor(159673 x 400001 / 1,000,000)", () => {
    // 159673 x 400001 = 63,869,359,673, floor over 1,000,000 is 63,869, so the error is -136,131.
    expect(hiddenPlanErrorPpm(1, 7, 2, -200000, 200000)).toBe(-136131);
    // 159673 x 200001 = 31,934,759,673, so 31,934 above -100,000.
    expect(hiddenPlanErrorPpm(1, 7, 2, -100000, 100000)).toBe(-68066);
  });
  it("is the same draw as the success form, only over a signed range", () => {
    for (let seed = 0; seed < 300; seed++) {
      expect(hiddenPlanErrorPpm(1, seed, 1, -200000, 200000)).toBe(hiddenCapacityPpm(1, seed, 1, 600000, 1000000) - 800000);
    }
  });
  it("stays inside a signed range and is uniform across seeds", () => {
    let sum = 0;
    const n = 20000;
    for (let seed = 0; seed < n; seed++) {
      const value = hiddenPlanErrorPpm(1, seed, 0, -200000, 200000);
      expect(value).toBeGreaterThanOrEqual(-200000);
      expect(value).toBeLessThanOrEqual(200000);
      expect(Number.isInteger(value)).toBe(true);
      sum += value;
    }
    const sd = 400001 / Math.sqrt(12);
    expect(Math.abs(sum / n)).toBeLessThan((3.5 * sd) / Math.sqrt(n));
  });
  it("reaches both ends of the range: at low -1 and high 0 the value splits at 500,000", () => {
    for (let seed = 0; seed < 200; seed++) {
      const value = plantValue(1, seed, 0, 0, STREAM.capacity, 0, 0);
      expect(hiddenPlanErrorPpm(1, seed, 0, -1, 0)).toBe(value >= 500000 ? 0 : -1);
    }
  });
  it("holds one figure across replications, and attempts differ", () => {
    // Replication is not an argument, since stream 3 forces it to 0.
    const errors = new Set([0, 1, 2, 3, 4, 5].map((attempt) => hiddenPlanErrorPpm(1, 7, attempt, -200000, 200000)));
    expect(errors.size).toBeGreaterThan(1);
  });
  it("refuses an error at or below minus 1,000,000, and a range the wrong way round", () => {
    expect(() => hiddenPlanErrorPpm(1, 7, 2, -1000000, 0)).toThrow(code("invalid_settings"));
    expect(() => hiddenPlanErrorPpm(1, 7, 2, -999999, 0)).not.toThrow();
    expect(() => hiddenPlanErrorPpm(1, 7, 2, 5, 4)).toThrow(code("invalid_settings"));
    expect(() => hiddenPlanErrorPpm(1, 7, 2, 0.5, 4)).toThrow(code("invalid_settings"));
  });
});

describe("the plan figure, plan form", () => {
  const row = (successPpm: number, k = 1) => ({ successPpm, k, breakdownStartPpm: 0, breakdownLengthRounds: 0 });
  it("is floor(line capacity x 1,000,000 / (1,000,000 + error)), by hand", () => {
    // 800,000,000,000 / 863,869 = 926,066.3, so 926,066.
    expect(planCapacityPpm([row(800000), row(800000), row(800000)], -136131)).toBe(926066);
    expect(planCapacityPpm([row(800000)], 0)).toBe(800000);
    // 0.80 / 1.25 = 0.64 exactly.
    expect(planCapacityPpm([row(800000)], 250000)).toBe(640000);
  });
  it("uses the lowest successPpm / k, the bottleneck", () => {
    // 800000 / 2 = 400000 is below 700000. 800,000,000,000 / (2 x 1,250,000) = 320,000.
    expect(planCapacityPpm([row(800000, 2), row(700000)], 250000)).toBe(320000);
    expect(planCapacityPpm([row(900000), row(700000), row(850000)], 0)).toBe(700000);
  });
  it("does not floor successPpm / k first, at k above 1", () => {
    // 500,001 / 2 is 250,000.5. Unfloored: 500,001,000,000 / 1,000,000 = 500,001. Floored first it would be 500,000.
    expect(planCapacityPpm([row(500001, 2)], -500000)).toBe(500001);
  });
});
