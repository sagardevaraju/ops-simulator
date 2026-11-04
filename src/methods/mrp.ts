/**
 * MRP, Class 02 slides 36 and 37. Rows are in "The four methods" in docs/module_contract.md, and
 * probe/slide_rules.py mrp and probe/round_contract.py Mrp are the references. There are no cards.
 * Station 1 releases new jobs by a schedule fixed in advance, whatever is on the floor.
 *
 * Schedule reading (inferred, docs/rule_table.md): the list on slide 37 is one release amount per
 * round, 4, 2, 2, 1, 4, 4, 4, 4, and nothing says it repeats, so releases stop after it ends.
 */
import type { Emit, Mode, Module, Params, ReleaseDraw, State } from "../core/types";
import { addJob, assertConserved, emptyState, finishToNext, inbound, jobsCopy, machine, moduleError, outbound, pileZoneIds, pileZones, shipJob, startNext } from "./shared";

/** The longest schedule a scenario may give, one amount per round. */
export const MRP_SCHEDULE_MAX = 200;

function schedule(params: Params): number[] {
  const plan = params.schedule;
  if (!Array.isArray(plan) || plan.length < 1 || plan.length > MRP_SCHEDULE_MAX || !plan.every((n) => Number.isInteger(n) && n >= 0)) {
    throw moduleError("invalid_settings", `MRP needs a schedule of 1 to ${MRP_SCHEDULE_MAX} whole release amounts`);
  }
  return plan;
}

/** Jobs the plan releases in game round t, which is 0 once the schedule has run out. */
export function planned(params: Params, round: number): number {
  return schedule(params)[round - 1] ?? 0;
}

/** Slide 36: the same places as CONWIP's slide 33 start, with no cards. Job ids in line order. */
function slideStart(params: Params): State {
  let state = emptyState(params, 3, pileZoneIds(3), {});
  for (const zone of [machine(3), inbound(3), machine(2), machine(1), inbound(1), inbound(1), inbound(1)]) state = addJob(state, zone, null);
  return state;
}

export const mrp: Module = {
  id: "mrp",
  version: 1,
  supports: { batch: true, handPlay: true, guided: true },
  params: [{ id: "schedule", label: "Jobs released each round", unit: "jobs", shape: "byRound", min: 0, max: 100, slide: [4, 2, 2, 1, 4, 4, 4, 4], decision: true }],
  zones: pileZones(),
  tokens: [{ kind: "job", label: "Job", art: "generic.job" }],
  releaseBox: null,

  initialState(params: Params, lineLength: number, mode: Mode): State {
    schedule(params);
    if (mode === "batch") return emptyState(params, lineLength, pileZoneIds(lineLength), {});
    if (lineLength !== 3) throw moduleError("invalid_settings", "the slide start has three stations");
    return slideStart(params);
  },

  finish(state, station, draw, emit) {
    return finishToNext(state, station, draw.done, emit, "MRP.finish");
  },

  start(state, station, emit) {
    return startNext(state, station, emit, "MRP.start");
  },

  transfer(state: State, station: number, emit: Emit) {
    if (station !== state.lineLength) return state;
    const from = outbound(station);
    const ids = jobsCopy(state, from);
    if (ids.length === 0) return state;
    let next = state;
    for (const id of ids) next = shipJob(next, id, from);
    emit({ phase: "transfer", station, rule: "MRP.ship", zones: [from] });
    return next;
  },

  /** Slide 37, step 3. With an order stream it releases at most the orders waiting (inferred), since the engine never releases more. */
  release(state: State, ordersWaiting: number | null, _draw: ReleaseDraw, emit: Emit) {
    const plan = planned(state.params, state.round);
    const count = ordersWaiting === null ? plan : Math.min(plan, ordersWaiting);
    if (count <= 0) return state;
    let next = state;
    for (let i = 0; i < count; i++) next = addJob(next, inbound(1), null);
    emit({ phase: "release", station: 1, rule: "MRP.release", zones: [inbound(1)] });
    return next;
  },

  invariant(state) {
    assertConserved(state, 0);
  },

  rules: [
    { id: "MRP.finish", text: "Finish the job in process and move it to the next station's inbound pile.", source: "Class 02, slide 37, step 1" },
    { id: "MRP.start", text: "If the machine is empty and the inbound pile has a job, start the job.", source: "Class 02, slide 37, step 2" },
    { id: "MRP.ship", text: "Station 3 ships each finished job. There is no card to return.", source: "inferred, the last step of Class 02, slide 37 step 1, since Station 3 has no next station" },
    {
      id: "MRP.release",
      text: "Station 1 releases the number of new jobs the schedule gives for this round, whatever is on the floor. After the last round of the schedule it releases none (inferred).",
      source: "Class 02, slide 37, step 3. Schedule reading inferred in docs/rule_table.md",
    },
  ],
};
