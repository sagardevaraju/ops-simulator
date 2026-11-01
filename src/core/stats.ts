/** Statistics over replications. Metrics stay out of the hash, so ordinary numbers are fine. */

export type MeanSe = { mean: number; se: number; n: number };

/** Null values are left out, as gate_model.py leaves out NaN. With one value, se is NaN. */
export function meanSe(values: readonly (number | null)[]): MeanSe {
  let n = 0;
  let sum = 0;
  for (const value of values) {
    if (value === null) continue;
    n++;
    sum += value;
  }
  if (n === 0) return { mean: Number.NaN, se: Number.NaN, n: 0 };
  const mean = sum / n;
  if (n === 1) return { mean, se: Number.NaN, n };
  let squares = 0;
  for (const value of values) if (value !== null) squares += (value - mean) * (value - mean);
  return { mean, se: Math.sqrt(squares / (n - 1) / n), n };
}

/** Jobs per round. Below this a queue is not called growing, as in probe/gate_model.py. */
export const GROWTH_FLOOR = 1e-3;

/**
 * The across replication growth test of Result.flags in probe/gate_model.py: mean growth above two
 * standard errors and above 0.001 jobs a round. A single replication has no standard error, so it
 * uses 0.001 alone. This replaces the per run flag in Metrics wherever replications exist.
 */
export function isGrowing(growth: MeanSe): boolean {
  if (growth.n === 0) return false;
  const bar = Number.isNaN(growth.se) ? GROWTH_FLOOR : Math.max(2 * growth.se, GROWTH_FLOOR);
  return growth.mean > bar;
}
