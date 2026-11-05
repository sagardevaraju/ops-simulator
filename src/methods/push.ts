/**
 * Fixed rate push, with release on arrival as a setting. No cards. Rows are under "Batch only
 * methods" in docs/module_contract.md, and probe/gate_model.py is the reference. params.onArrival
 * is 1 for release on arrival, which ignores the release rate.
 *
 * Hand play (added 2026-11-04, inferred, no slide gives push a hand start): the slide start is MRP's,
 * the slide 33 places with no cards, and the slide rate releases one job a round. Batch runs are
 * unchanged.
 */
import type { Emit, Mode, Module, Params, ReleaseDraw, State } from "../core/types";
import {
  addJob,
  assertConserved,
  emptyState,
  finishToNext,
  floorPpm,
  inbound,
  jobsCopy,
  machine,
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
  if (typeof rate !== "number" || !Number.isInteger(rate) || rate < 0) {
    throw moduleError("invalid_settings", "push needs a whole number releaseRatePpm");
  }
  return rate;
}

/** Jobs the plan allows in game round t, before any limit from orders waiting. */
function allowed(rate: number, round: number, value: number | null): number {
  if (value === null) return floorPpm(round * rate) - floorPpm((round - 1) * rate);
  return floorPpm(rate) + (value < rate % PPM ? 1 : 0);
}

export const push: Module = {
  id: "push",
  version: 1,
  supports: { batch: true, handPlay: true, guided: false },
  params: [
    { id: "releaseRatePpm", label: "Release rate", unit: "ppm", shape: "one", min: 0, max: 2_000_000, slide: 1_000_000, decision: true },
    { id: "onArrival", label: "Release on arrival, 1 for yes", unit: "jobs", shape: "one", min: 0, max: 1, slide: 0, decision: false },
  ],
  zones: pileZones(),
  tokens: [{ kind: "job", label: "Job", art: "generic.job" }],
  releaseBox: null,

  initialState(params: Params, lineLength: number, mode: Mode): State {
    if (params.onArrival !== undefined && params.onArrival !== 0 && params.onArrival !== 1) {
      throw moduleError("invalid_settings", "onArrival must be 0 or 1");
    }
    if (params.onArrival !== 1) ratePpm(params);
    if (mode === "batch") return emptyState(params, lineLength, pileZoneIds(lineLength), {});
    if (lineLength !== 3) throw moduleError("invalid_settings", "the slide start has three stations");
    // The same places as slide 33, with no cards, job ids in line order.
    let state = emptyState(params, 3, pileZoneIds(3), {});
    for (const zone of [machine(3), inbound(3), machine(2), machine(1), inbound(1), inbound(1), inbound(1)]) state = addJob(state, zone, null);
    return state;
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
    const ids = jobsCopy(state, from);
    if (ids.length === 0) return state;
    let next = state;
    for (const id of ids) next = shipJob(next, id, from);
    emit({ phase: "transfer", station, rule: "PU.ship", zones: [from] });
    return next;
  },

  /**
   * A chance with no order waiting is lost, not banked, as in probe/gate_model.py. Release on
   * arrival with no order stream is a bad setting, not a wrong board, so it throws.
   */
  release(state: State, ordersWaiting: number | null, draw: ReleaseDraw, emit: Emit) {
    const onArrival = state.params.onArrival === 1;
    if (onArrival && ordersWaiting === null) throw moduleError("invalid_settings", "release on arrival needs an order stream");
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
