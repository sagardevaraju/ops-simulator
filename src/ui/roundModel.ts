/**
 * The live round's rules as plain data, item 26: how a choice travels as a decision, which proposal
 * is the group's latest, who committed, and which levers the reveal runs. No DOM, so the rules can
 * be tested on their own. The plant, the menu and the objective are Plan's, from gameModel.ts.
 */
import type { Action } from "../core/types";
import { PACE_PPM_PER_PCT, type GroupDecision } from "../transport/transport";
import { BASELINES, leverId, type Lever, type Prediction } from "./gameModel";

/** What a commit and a proposal carry. Pace goes as a share of the plan in parts per million. */
export type Decision = { method: "push" | "conwip"; value: number; prediction: number[] };

export function decisionOf(lever: Lever, prediction: Prediction): Decision {
  if (lever.kind === "arrival") throw new Error("Letting every order straight in is a baseline, not a choice on the menu.");
  const raw = [prediction.shippedPct, prediction.settles ? 1 : 0, prediction.settles && prediction.floorJobs !== null ? prediction.floorJobs : -1];
  return lever.kind === "pace" ? { method: "push", value: lever.pct * PACE_PPM_PER_PCT, prediction: raw } : { method: "conwip", value: lever.cards, prediction: raw };
}

export function leverOf(method: string, value: number): Lever | null {
  if (method === "conwip") return { kind: "cards", cards: value };
  if (method === "push") return { kind: "pace", pct: Math.round(value / PACE_PPM_PER_PCT) };
  return null;
}

export function predictionOf(raw: readonly number[]): Prediction | null {
  const [shipped, settles, floor] = raw;
  if (shipped === undefined || (settles !== 0 && settles !== 1)) return null;
  return { shippedPct: shipped, settles: settles === 1, floorJobs: settles === 1 && floor !== undefined && floor >= 0 ? floor : null };
}

export type Proposal = { seq: number; seat: number; lever: Lever; prediction: Prediction; decision: Decision };
export type Commit = { seq: number; seat: number; attempt: number };

/**
 * The group's state for one attempt, read from its log. Proposals count from the last earlier
 * attempt's marker, so a new attempt starts clean. The committed proposal is the newest one before
 * this attempt's marker, which the server checks when it takes a commit.
 */
export function roundOf(actions: readonly Action[], attempt: number): { proposals: Proposal[]; latest: Proposal | null; commit: Commit | null } {
  const sorted = [...actions].sort((a, b) => a.seq - b.seq);
  let from = 0;
  let commit: Commit | null = null;
  for (const a of sorted) {
    if (a.kind !== "committed") continue;
    if (a.attempt < attempt) from = a.seq;
    else if (a.attempt === attempt && !commit) commit = { seq: a.seq, seat: a.seat, attempt };
  }
  const proposals: Proposal[] = [];
  for (const a of sorted) {
    if (a.kind !== "propose" || a.seq <= from || (commit && a.seq > commit.seq)) continue;
    const lever = leverOf(a.method, a.value);
    const prediction = predictionOf(a.prediction);
    if (!lever || !prediction || (a.method !== "push" && a.method !== "conwip")) continue;
    proposals.push({ seq: a.seq, seat: a.seat, lever, prediction, decision: { method: a.method, value: a.value, prediction: [...a.prediction] } });
  }
  return { proposals, latest: proposals.at(-1) ?? null, commit };
}

/**
 * Every lever the reveal runs: each group's call and Plan's four baselines, once each, in one fixed
 * order. Each cell's runs depend only on the cell, the seed and the attempt, so every browser gets
 * the same numbers whatever it runs alongside. The fixed order keeps the work the same too.
 */
export function revealLevers(decisions: readonly GroupDecision[]): Lever[] {
  const all = new Map<string, Lever>();
  for (const d of decisions) {
    const lever = leverOf(d.method, d.value);
    if (lever) all.set(leverId(lever), lever);
  }
  for (const b of BASELINES) all.set(leverId(b), b);
  return [...all.entries()].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)).map(([, lever]) => lever);
}

/** "12 s ago", "3 min ago", for the admin's last activity column. */
export function ageWords(ms: number): string {
  if (ms < 0 || ms < 5_000) return "just now";
  if (ms < 60_000) return `${Math.floor(ms / 1000)} s ago`;
  if (ms < 3_600_000) return `${Math.floor(ms / 60_000)} min ago`;
  return "over an hour ago";
}
