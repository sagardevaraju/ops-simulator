/**
 * Fixed rate push, with release on arrival as a setting. Batch only, no cards and no hand play.
 * Rows are under "Batch only methods" in docs/module_contract.md, and probe/gate_model.py is the
 * reference. params.onArrival is 1 for release on arrival, which ignores the release rate.
 */
import type { Emit, Mode, Module, Params, ReleaseDraw, State } from "../core/types";
import {
  addJob,
  assertConserved,
  emptyState,
  finishToNext,
  floorPpm,
  inbound,
  jobsIn,
  moduleError,
  outbound,
  pileZones,
  pileZoneIds,
  PPM,
  shipJob,
  startNext,
} from "./shared";

function ratePpm(params: Params): number {
  const rate = params.releaseRatePpm;
  return typeof rate === "number" ? rate : 0;
}

/** Jobs the plan allows in game round t, before any limit from orders waiting. */
function allowed(rate: number, round: number, value: number | null): number {
  if (value === null) return floorPpm(round * rate) - floorPpm((round - 1) * rate);
  return floorPpm(rate) + (value < rate % PPM ? 1 : 0);
}

export const push: Module = {
  id: "push",
  version: 1,
  supports: { batch: true, handPlay: false, guided: false },
  params: [
    { id: "releaseRatePpm", label: "Release rate", unit: "ppm", shape: "one", min: 0, max: 2_000_000, slide: 1_000_000, decision: true },
    { id: "onArrival", label: "Release on arrival, 1 for yes", unit: "jobs", shape: "one", min: 0, max: 1, slide: 0, decision: false },
  ],
  zones: pileZones(),
  tokens: [{ kind: "job", label: "Job", art: "generic.job" }],
  releaseBox: null,

  initialState(params: Params, lineLength: number, mode: Mode): State {
    if (mode !== "batch") throw moduleError("invalid_settings", "push is batch only");
    return emptyState(params, lineLength, pileZoneIds(lineLength), {});
  },

  finish(state, station, draw, emit) {
    return finishToNext(state, station, draw.done, emit, "PU.finish");
  },

  start(state, station, emit) {
    return startNext(state, station, emit, "PU.start");
  },

  transfer(state: State, station: number, emit: Emit) {
    if (station !== state.lineLength) return state;
    const from = outbound(station);
    const ids = jobsIn(state, from);
    if (ids.length === 0) return state;
    let next = state;
    for (const id of ids) next = shipJob(next, id, from);
    emit({ phase: "transfer", station, rule: "PU.ship", zones: [from] });
    return next;
  },

  /** A chance with no order waiting is lost, not banked, as in probe/gate_model.py. */
  release(state: State, ordersWaiting: number | null, draw: ReleaseDraw, emit: Emit) {
    const onArrival = state.params.onArrival === 1;
    const planned = onArrival ? (ordersWaiting ?? 0) : allowed(ratePpm(state.params), state.round, draw.value);
    const count = ordersWaiting === null ? planned : Math.min(planned, ordersWaiting);
    if (count <= 0) return state;
    let next = state;
    for (let i = 0; i < count; i++) next = addJob(next, inbound(1), null);
    emit({ phase: "release", station: 1, rule: onArrival ? "PU.arrival" : "PU.release", zones: [inbound(1)] });
    return next;
  },

  invariant(state) {
    assertConserved(state, 0);
  },

  rules: [
    { id: "PU.finish", text: "Finish the job in process and move it to the next station's inbound pile.", source: "Class 02, slide 37, step 1" },
    { id: "PU.start", text: "If the machine is empty and the inbound pile has a job, start the job.", source: "Class 02, slide 37, step 2" },
    { id: "PU.ship", text: "Station 3 ships each finished job. There is no card to return.", source: "inferred, the last step of Class 02, slide 37 step 1, since Station 3 has no next station" },
    { id: "PU.release", text: "Release at the planned rate, whatever is on the floor. With an order stream, release only when an order waits (inferred), and a chance with no order waiting is lost.", source: "Week 04, slide 52: control release rate, observe WIP. Order rule inferred" },
    { id: "PU.arrival", text: "Release every waiting order as soon as it arrives.", source: "inferred, from probe/probe3.py" },
  ],
};
