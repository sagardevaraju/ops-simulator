/** The plant function: spec check values, seed rules and the properties a keyed plant should have. */
import { runGame } from "../core/engine";
import { normalizeSeed, plantDraws, plantValue, STREAM } from "../core/plant";
import { conwip } from "../methods";
import { line, runOf } from "./common";
import { fmt, type CaseResult, type Check } from "./types";

/** "Check values" in docs/plant_spec.md, from a scratch Python version checked against four MurmurHash3 references. */
const SPEC_VALUES: [number[], number][] = [
  [[1, 0, 0, 0, 0, 1, 1], 264747],
  [[1, 7, 0, 0, 0, 2, 1], 344804],
  [[1, 4294967295, 3, 199, 0, 3, 5000], 889927],
  [[1, 7, 0, 0, 2, 0, 12], 158266],
  [[1, 7, 2, 0, 3, 0, 0], 159673],
];

export const seedChecks: Check = {
  id: "seeds",
  group: "Seeds and plant",
  title: "Plant values match the spec, and seeds behave as stated",
  evidence: "plant spec check values",
  tier: "fast",
  checkedBySagar: null,
  note: "Values come from the key alone, so a longer run or a longer line leaves earlier values unchanged. The success rate check allows 3.5 standard errors.",
  run(): CaseResult[] {
    const out: CaseResult[] = SPEC_VALUES.map(([key, want]) => {
      const got = plantValue(key[0]!, key[1]!, key[2]!, key[3]!, key[4]!, key[5]!, key[6]!);
      return { name: `key ${key.join(", ")}`, expected: String(want), actual: String(got), pass: got === want };
    });
    out.push({ name: "007 and 7 are one seed", expected: "7", actual: String(normalizeSeed("007")), pass: normalizeSeed("007") === 7 });

    const shipments = (horizon: number, lineLength = 3, seed = 5) => {
      const out: number[] = [];
      runGame(conwip, runOf({ seed, lineLength, stations: line(lineLength, 800_000), params: { cards: 4 } }), {
        horizon,
        warmUp: 0,
        sink: { shipped: (_job, round) => void (out[round - 1] = (out[round - 1] ?? 0) + 1), endRound() {} },
      });
      return Array.from({ length: horizon }, (_, i) => out[i] ?? 0);
    };
    const short = shipments(300).join(",");
    const longer = shipments(600).slice(0, 300).join(",");
    out.push({ name: "300 rounds are the same inside a 600 round run", expected: "equal", actual: short === longer ? "equal" : "differ", pass: short === longer });
    out.push({ name: "the same seed gives the same run", expected: "equal", actual: short === shipments(300).join(",") ? "equal" : "differ", pass: short === shipments(300).join(",") });
    const other = shipments(300, 3, 6).join(",");
    out.push({ name: "another seed gives another run", expected: "differ", actual: other === short ? "equal" : "differ", pass: other !== short });

    // Built through plantDraws, as the engine asks for them. The key has no line length, so a longer
    // line cannot move these values. This shows that the settings path keeps it that way.
    const three = runOf({ seed: 5, stations: line(3, 800_000), params: {} });
    const five = runOf({ seed: 5, lineLength: 5, stations: line(5, 800_000), params: {} });
    let same = true;
    for (let round = 1; round <= 200 && same; round++) {
      const a = plantDraws(three, round);
      const b = plantDraws(five, round);
      for (let station = 1; station <= 3; station++) same &&= a.service(station) === b.service(station) && a.breakdown(station) === b.breakdown(station);
    }
    out.push({ name: "stations 1 to 3 keep their values when the line grows to 5", expected: "equal for 200 rounds", actual: same ? "equal" : "differ", pass: same });

    const n = 100_000;
    let hits = 0;
    for (let round = 0; round < n; round++) if (plantValue(1, 11, 0, 0, STREAM.service, 1, round) < 800_000) hits++;
    const share = hits / n;
    const se = Math.sqrt((0.8 * 0.2) / n);
    out.push({ name: "success share at 800,000 ppm over 100,000 rounds", expected: `0.8000 within ${fmt(3.5 * se)}`, actual: fmt(share), pass: Math.abs(share - 0.8) <= 3.5 * se });

    let cross = 0;
    for (let round = 0; round < n; round++) {
      const a = plantValue(1, 11, 0, 0, STREAM.service, 1, round) < 500_000 ? 1 : 0;
      const b = plantValue(1, 11, 0, 0, STREAM.service, 2, round) < 500_000 ? 1 : 0;
      cross += a === b ? 1 : 0;
    }
    const agree = cross / n;
    const seHalf = Math.sqrt(0.25 / n);
    out.push({ name: "stations 1 and 2 agree half the time at 500,000 ppm, as independent draws would", expected: `0.5000 within ${fmt(3.5 * seHalf)}`, actual: fmt(agree), pass: Math.abs(agree - 0.5) <= 3.5 * seHalf });

    const det = [1, 2, 3].map((seed) => runGame(conwip, runOf({ seed, params: { cards: 5 } }), { horizon: 500, warmUp: 50 }).metrics.throughput);
    out.push({ name: "capacity 1 with no randomness: the seed does not matter", expected: "equal output", actual: det.map((x) => fmt(x)).join(", "), pass: det.every((x) => x === det[0]) });
    return out;
  },
};
