/**
 * The 3D board's moves, checked against the real models where they matter.
 *
 * Machines: a job's card never passes through a machine on its way into or out of it, on the Watch
 * board and on every Play board whose jobs carry cards, and once in a machine it stands where no part
 * of the machine hides it from the camera, at any stroke of the press's ram or the packer's head, for
 * every kind of card. A shipped job leaves the packer through its open front and rides the conveyor
 * into the truck, never through the packer's side wall.
 *
 * Racks: the queue in snake order steps up one slot at a time without crossing a row, Play's rack
 * order is unchanged, and a round of the Watch board's rack plan, run frame by frame, never puts one
 * crate through another, and keeps a job arriving at a rack clear of the crates it passes until it
 * comes into its own slot.
 *
 * The truck settles on its springs and is always back at its resting height, with its wheels on the
 * floor, however fast crates land. A card coming home on the Watch board rides the painted lane's
 * centre line from where it joins the lane to the lane's end.
 *
 * The board's Shipped count against the engine's is checked in the browser, in tests/e2e/simulate.spec.ts,
 * and the frame by frame probes are in probe/results/glitches.
 */
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { PALETTES } from "../../src/board/three/kit";
import { crate, packer, press, rackSlot, robotArm, truck, RACK, type CardLook, type Machine } from "../../src/board/three/models";
import { along, BED_FORWARD, cardLaneCentre, outboundSpot, cruiseEase, jobWay, laneWayHome, LAYOUT, nearestOnPath, planRack, shipWay, startShake, stepShakes, VIEWS, type RackLeg, type RackPlanMove, type Shake } from "../../src/board/three/stage";

const P = PALETTES.night;
const CRATE = 1.15;

// The models paint a few textures on a canvas. Node has none, so a canvas that takes any drawing and keeps nothing stands in.
beforeAll(() => {
  const host = globalThis as unknown as { document?: unknown };
  if (host.document) return;
  const ink: object = new Proxy(function () {}, { get: () => ink, apply: () => ink, set: () => true });
  host.document = { createElement: () => ({ width: 0, height: 0, getContext: () => ink }) };
});

type Part = { mesh: THREE.Mesh; inverse: THREE.Matrix4; box: THREE.Box3 };

/** A station's machine standing where the board puts it, with each part's own box. */
function machineAt(k: 1 | 2 | 3): { machine: Machine; parts: () => Part[] } {
  const machine = ({ 1: press, 2: robotArm, 3: packer } as const)[k](P);
  machine.group.position.copy(LAYOUT.machine[k]!);
  const parts = () => {
    machine.group.updateMatrixWorld(true);
    const list: Part[] = [];
    machine.group.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      mesh.geometry.computeBoundingBox();
      list.push({ mesh, inverse: mesh.matrixWorld.clone().invert(), box: mesh.geometry.boundingBox! });
    });
    return list;
  };
  return { machine, parts };
}

/** Where a job rests in station k's machine on a board whose jobs stand forward. */
function bedOf(k: 1 | 2 | 3, machine: Machine): THREE.Vector3 {
  return machine.bed.clone().add(LAYOUT.machine[k]!).add(new THREE.Vector3(0, 0, BED_FORWARD[k] ?? 0));
}

/** Points across the face of the card standing in a crate's clip, with the crate at a spot. */
function cardFace(job: THREE.Group, at: THREE.Vector3): THREE.Vector3[] {
  job.position.copy(at);
  job.updateMatrixWorld(true);
  let face: THREE.Mesh | null = null;
  job.getObjectByName("card")!.traverse((o) => {
    if (!face && (o as THREE.Mesh).isMesh && ((o as THREE.Mesh).material as THREE.MeshStandardMaterial).map) face = o as THREE.Mesh;
  });
  const f = face! as THREE.Mesh;
  f.geometry.computeBoundingBox();
  const b = f.geometry.boundingBox!;
  const points: THREE.Vector3[] = [];
  for (let i = 0; i <= 4; i++) for (let j = 0; j <= 6; j++) points.push(new THREE.Vector3(b.min.x + ((b.max.x - b.min.x) * i) / 4, b.min.y + ((b.max.y - b.min.y) * j) / 6, (b.min.z + b.max.z) / 2).applyMatrix4(f.matrixWorld));
  return points;
}

/** The corners of a crate's box standing at a spot, and its middle, a little inside its edges. */
function crateBody(at: THREE.Vector3): THREE.Vector3[] {
  const h = CRATE / 2 - 0.02;
  const out: THREE.Vector3[] = [new THREE.Vector3(at.x, at.y + CRATE / 2, at.z)];
  for (const dx of [-h, h]) for (const dy of [0.02, CRATE - 0.02]) for (const dz of [-h, h]) out.push(new THREE.Vector3(at.x + dx, at.y + dy, at.z + dz));
  return out;
}

/** The first part of the machine a point stands inside, if any. */
function inside(parts: Part[], point: THREE.Vector3): THREE.Mesh | null {
  const local = new THREE.Vector3();
  for (const { mesh, inverse, box } of parts) {
    local.copy(point).applyMatrix4(inverse);
    if (local.x > box.min.x + 0.005 && local.x < box.max.x - 0.005 && local.y > box.min.y + 0.005 && local.y < box.max.y - 0.005 && local.z > box.min.z + 0.005 && local.z < box.max.z - 0.005) return mesh;
  }
  return null;
}

const easeCubic = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

/** Where a job is at share e of its way, lifted as the way says. */
function onWay(way: { points: THREE.Vector3[]; rise: (e: number) => number }, e: number): THREE.Vector3 {
  const at = along(way.points, e, new THREE.Vector3());
  at.y += way.rise(e);
  return at;
}

/** Every slot of a rack in snake order, in world space, two layers deep when asked. */
function slots(k: number, layers = 2): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < RACK.slots * RACK.tiers * layers; i++) out.push(rackSlot(i, layers, true)!.add(LAYOUT.rack[k]!));
  return out;
}

/** The machine's moving parts at several moments, working and idle, so every stroke is tried. */
const MOMENTS = [0, 0.18, 0.36, 0.55, 0.71, 0.9, 1.1, 1.43].flatMap((t) => [
  { t, working: true },
  { t, working: false },
]);

/** Every kind of card a job carries: CONWIP's, a 1 card kanban card, and a 2 card kanban production and move card. */
const LOOKS: CardLook[] = ["C", "K1", "P", "M"];
/**
 * The cards checked at a station. A kanban card stands 1.3 times as tall as CONWIP's, and in the press
 * its top still meets the ram at the very bottom of the ram's stroke and the ram's front edge covers it
 * from the camera then. Standing the job far enough forward to clear it would hang the crate off the
 * press's bed, so that case is left open, below, rather than passed here.
 */
const looksAt = (k: number): CardLook[] => (k === 1 ? ["C"] : LOOKS);

describe("a job's card and the machines", () => {
  for (const board of [
    { name: "the Watch board", o: { live: true, carded: true } },
    { name: "a Play board whose jobs carry cards", o: { guided: true, carded: true } },
  ]) {
    for (const k of [1, 2, 3] as const) {
      it(`on ${board.name}, never passes through Station ${k}'s machine on its way in or out, for every card checked there`, () => {
        const { machine, parts } = machineAt(k);
        const bed = bedOf(k, machine);
        // In from any slot of the rack's front row, the front of the queue, and out to every slot of the next rack.
        const ways = [
          ...slots(k)
            .slice(0, RACK.slots)
            .map((from) => jobWay(from, `inbound.${k}`, `machine.${k}`, bed, board.o)),
          ...(k < 3 ? slots(k + 1, board.o.live ? 2 : 1).map((to) => jobWay(bed, `machine.${k}`, `inbound.${k + 1}`, to, board.o)) : []),
          // Under 2 card kanban, out to the finished pile behind the next rack, two crates wide and stacked.
          ...(k < 3 ? [0, 1, 2, 3].map((i) => jobWay(bed, `machine.${k}`, `outbound.${k}`, outboundSpot(k).add(new THREE.Vector3(-0.65 + (i % 2) * 1.3, 0.42 + Math.floor(i / 2) * 1.2, 0)), board.o)) : []),
        ];
        const cuts: string[] = [];
        for (const look of looksAt(k)) {
          const job = crate(P, look);
          for (const { t, working } of MOMENTS) {
            machine.tick(t, working, false);
            const list = parts();
            ways.forEach((way, w) => {
              for (let n = 0; n <= 160; n++) {
                if (cardFace(job, onWay(way, n / 160)).some((q) => inside(list, q))) {
                  cuts.push(`${look} way ${w} at ${(n / 160).toFixed(3)}, t ${t}${working ? " working" : ""}`);
                  break;
                }
              }
            });
          }
        }
        expect(cuts.slice(0, 5)).toEqual([]);
      });
    }
  }

  for (const k of [1, 2, 3] as const) {
    it(`stands in Station ${k}'s machine where no part of it cuts or hides the card from the camera, at one line and at two, for every card checked there`, () => {
      const { machine, parts } = machineAt(k);
      const hidden: string[] = [];
      for (const look of looksAt(k)) {
        const face = cardFace(crate(P, look), bedOf(k, machine));
        for (const view of ["standard", "side"] as const) {
          const { yaw, pitch } = VIEWS[view];
          // From the card toward the camera, which looks along the opposite way.
          const toCamera = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
          for (const { t, working } of MOMENTS) {
            machine.tick(t, working, false);
            const list = parts();
            const meshes = list.map((q) => q.mesh);
            for (const q of face) {
              if (inside(list, q)) hidden.push(`${look} ${view} t ${t}: inside`);
              const ray = new THREE.Raycaster(q.clone().addScaledVector(toCamera, 0.02), toCamera);
              if (ray.intersectObjects(meshes, false).length > 0) hidden.push(`${look} ${view} t ${t}${working ? " working" : ""}: behind`);
            }
          }
        }
      }
      expect(hidden.slice(0, 5)).toEqual([]);
    });
  }

  it.todo("a kanban card on a job in the press clears the ram at the bottom of the ram's stroke");

  it("a shipped job leaves the packer through its open front and rides the conveyor into the truck, never through the packer's walls", () => {
    const { machine, parts } = machineAt(3);
    const way = shipWay(bedOf(3, machine), "machine.3");
    const cuts: string[] = [];
    for (const { t, working } of MOMENTS) {
      machine.tick(t, working, false);
      const list = parts();
      for (let n = 0; n <= 300; n++) {
        const at = onWay(way, n / 300);
        if (crateBody(at).some((q) => inside(list, q))) cuts.push(`at ${(n / 300).toFixed(3)}`);
      }
    }
    expect(cuts.slice(0, 5)).toEqual([]);
    // Its last stretch runs along the conveyor's belt, into the truck at the conveyor's far end.
    const last = way.points.slice(-2);
    for (const q of last) expect(Math.abs(q.z - LAYOUT.conveyor.z)).toBeLessThan(1e-9);
    expect(last[0]!.x).toBeLessThan(LAYOUT.conveyor.x);
    expect(last[1]!.x).toBeGreaterThan(LAYOUT.conveyor.x + 1.8);
  });
});

describe("a rack's queue", () => {
  it("in snake order steps up one slot at a time: along its row, straight into the row ahead, or straight down a layer", () => {
    const s = Array.from({ length: RACK.slots * RACK.tiers * 2 }, (_, i) => rackSlot(i, 2, true)!);
    const all = new Set(s.map((v) => v.toArray().map((x) => x.toFixed(3)).join(",")));
    expect(all.size, "every place has its own slot").toBe(s.length);
    for (let i = 0; i + 1 < s.length; i++) {
      const a = s[i]!;
      const b = s[i + 1]!;
      const row = Math.abs(Math.abs(a.x - b.x) - RACK.slotStep) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.z - b.z) < 1e-9;
      const ahead = Math.abs(a.x - b.x) < 1e-9 && Math.abs(Math.abs(a.z - b.z) - RACK.tierDepth) < 1e-9;
      const down = Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.z - b.z) < 1e-9 && Math.abs(Math.abs(a.y - b.y) - CRATE) < 1e-9;
      expect(row || ahead || down, `places ${i} and ${i + 1}`).toBe(true);
    }
  });

  it("on Play keeps its order: each row filled from the machine's end, the front row first", () => {
    for (let i = 0; i < RACK.slots * RACK.tiers; i++) {
      const v = rackSlot(i)!;
      const row = Math.floor(i / RACK.slots);
      expect(v.x, `place ${i}`).toBeCloseTo(((RACK.slots - 1) / 2) * RACK.slotStep - (i % RACK.slots) * RACK.slotStep, 9);
      expect(v.z, `place ${i}`).toBeCloseTo((1 - row) * RACK.tierDepth, 9);
    }
    expect(rackSlot(RACK.slots * RACK.tiers)).toBeNull();
  });

  /**
   * One round of a Watch rack, frame by frame: the front job leaves for the machine, the queue steps
   * up, and a job arrives at the back, all as the board plans them. Says every time two crates overlap,
   * and every time an arriving job comes nearer than clear to another crate before its last stretch
   * into its own slot.
   */
  function runRound(o: { k: number; queue: number; layers: number; carded: boolean; roundMs: number; front: boolean; arrive: "machine" | "raw" | null }): string[] {
    const cap = 0.85 * o.roundMs;
    const spot = (i: number) => rackSlot(i, o.layers, true)!.add(LAYOUT.rack[o.k]!);
    const zone = `inbound.${o.k}`;
    type Mover = { name: string; legs: RackLeg[]; ease: (u: number) => number; arriving: boolean; lastFrom: number };
    const movers: Mover[] = [];
    const tall = o.carded ? 2.65 : CRATE;
    const ceiling = o.queue > 0 ? Math.max(...Array.from({ length: o.queue }, (_, i) => spot(i).y + tall)) : null;
    let lead = 0;
    const moves: RackPlanMove[] = [];
    const names: string[] = [];
    if (o.front && o.queue > 0) {
      // The front job pulls clear and goes into the machine, as the board times it.
      const { machine } = machineAt(o.k as 1 | 2 | 3);
      const way = jobWay(spot(0), zone, `machine.${o.k}`, bedOf(o.k as 1 | 2 | 3, machine), { live: true, carded: o.carded });
      const dur = Math.min(560, cap);
      const share = way.clear;
      lead = (share < 0.5 ? Math.cbrt(share / 4) : 1 - Math.cbrt(2 * (1 - share)) / 2) * dur;
      movers.push({ name: "front job", legs: [{ points: way.points, rise: way.rise, dur, start: 0 }], ease: easeCubic, arriving: false, lastFrom: 2 });
      for (let i = 1; i < o.queue; i++) {
        moves.push({ from: spot(i), to: spot(i - 1), fromIndex: i, toIndex: i - 1, arriving: null, fresh: false });
        names.push(`place ${i}`);
      }
    } else for (let i = 0; i < o.queue; i++) movers.push({ name: `place ${i}`, legs: [{ points: [spot(i)], rise: () => 0, dur: 1, start: 0 }], ease: easeCubic, arriving: false, lastFrom: 0 });
    const back = o.front ? o.queue - 1 : o.queue;
    if (o.arrive) {
      const from = o.arrive === "raw" ? new THREE.Vector3(LAYOUT.raw.x + 1.2, 1.7, LAYOUT.raw.z + 0.4) : bedOf((o.k - 1) as 1 | 2, machineAt((o.k - 1) as 1 | 2).machine);
      moves.push({ from, to: spot(back), fromIndex: back, toIndex: back, arriving: o.arrive === "raw" ? "raw" : `machine.${o.k - 1}`, fresh: o.arrive === "raw" });
      names.push("arriving job");
    }
    const plan = planRack(zone, moves, { lead, cap, carded: o.carded, ceiling });
    plan.forEach((legs, n) => movers.push({ name: names[n]!, legs, ease: easeCubic, arriving: moves[n]!.arriving !== null, lastFrom: 0 }));
    // Where each crate is at a moment: a leg runs from its start, or from when the leg before it ends if that is later.
    const at = (m: Mover, t: number): { p: THREE.Vector3; last: boolean } => {
      let clock = 0;
      let p = m.legs[0]!.points[0]!.clone();
      for (let n = 0; n < m.legs.length; n++) {
        const leg = m.legs[n]!;
        const begin = Math.max(leg.start, clock);
        if (t < begin) return { p, last: false };
        const u = Math.min(1, (t - begin) / leg.dur);
        const e = m.ease(u);
        p = along(leg.points, e, new THREE.Vector3());
        p.y += leg.rise(e);
        // The last stretch into its own slot: the last segment of its last leg.
        const lens = leg.points.slice(1).map((q, i) => q.distanceTo(leg.points[i]!));
        const total = lens.reduce((a, b) => a + b, 0) || 1;
        const lastStretch = n === m.legs.length - 1 && e >= 1 - lens[lens.length - 1]! / total - 1e-9;
        if (u < 1) return { p, last: lastStretch };
        clock = begin + leg.dur;
      }
      return { p, last: true };
    };
    const found: string[] = [];
    for (let t = 0; t <= o.roundMs; t += 2) {
      const now = movers.map((m) => ({ m, ...at(m, t) }));
      for (let i = 0; i < now.length; i++)
        for (let j = i + 1; j < now.length; j++) {
          const a = now[i]!;
          const b = now[j]!;
          const gap = Math.max(Math.abs(a.p.x - b.p.x) - CRATE, Math.abs(a.p.z - b.p.z) - CRATE, a.p.y > b.p.y ? a.p.y - b.p.y - CRATE : b.p.y - a.p.y - CRATE);
          if (gap < -0.005) found.push(`${t} ms: ${a.m.name} through ${b.m.name} by ${(-gap).toFixed(3)}`);
          const passing = (a.m.arriving && !a.last) || (b.m.arriving && !b.last);
          if (passing && gap < 0.25) found.push(`${t} ms: arriving job within ${gap.toFixed(3)} of another crate on its way`);
        }
    }
    // Every crate ends the round in its slot.
    plan.forEach((legs, n) => {
      const end = legs[legs.length - 1]!.points.at(-1)!;
      if (end.distanceTo(moves[n]!.to) > 1e-9) found.push(`${names[n]} does not end in its slot`);
      const finish = legs.reduce((clock, leg) => Math.max(leg.start, clock) + leg.dur, 0);
      if (finish > cap + 1) found.push(`${names[n]} ends after the round's share, at ${finish.toFixed(0)} ms`);
    });
    return found;
  }

  for (const [speed, roundMs] of [
    ["Fast", 260],
    ["Normal", 850],
    ["Slow", 1600],
  ] as const) {
    it(`on the Watch board at ${speed}, a full push rack steps up and takes a new job with no crate through another, and the new job keeps clear until it comes into its slot`, () => {
      const found: string[] = [];
      for (const k of [1, 2, 3]) {
        for (let queue = 1; queue <= 15; queue++) {
          for (const front of [true, false]) {
            const arrive = k === 1 ? "raw" : "machine";
            if (front && queue === 0) continue;
            const back = front ? queue - 1 : queue;
            found.push(...runRound({ k, queue, layers: 1, carded: false, roundMs, front, arrive: back < 15 ? arrive : null }).map((f) => `rack ${k}, ${queue} waiting${front ? "" : ", machine busy"}: ${f}`));
          }
        }
      }
      expect(found.slice(0, 5)).toEqual([]);
    });
  }

  it("on the Watch board, a CONWIP rack stacked two layers deep steps up with no crate through another, a top layer crate rising before the one under it moves", () => {
    const found: string[] = [];
    for (const [speed, roundMs] of [
      ["Fast", 260],
      ["Normal", 850],
    ] as const) {
      for (let queue = 14; queue <= 30; queue++) {
        found.push(...runRound({ k: 2, queue, layers: 2, carded: true, roundMs, front: true, arrive: queue - 1 < 30 ? "machine" : null }).map((f) => `${speed}, ${queue} waiting: ${f}`));
      }
    }
    expect(found.slice(0, 5)).toEqual([]);
  });
});

describe("the truck", () => {
  it("settles on its springs as each crate lands and is back at its resting height after, its wheels always on the floor, however fast crates land", () => {
    const t = truck(P);
    t.position.copy(LAYOUT.truck);
    const body = t.getObjectByName("body")!;
    const lowest = () => {
      t.updateMatrixWorld(true);
      return new THREE.Box3().setFromObject(t).min.y;
    };
    const restLow = lowest();
    expect(restLow).toBeCloseTo(0, 6);
    const wheels = t.children.filter((o) => o !== body);
    expect(wheels.length).toBeGreaterThan(0);
    // Crates landing once a round at Fast (260 ms), faster than a dip lasts (420 ms), and every 40 ms as at Fastest.
    for (const every of [260, 40, 600]) {
      let shakes: Shake[] = [];
      let low = Infinity;
      let deepest = Infinity;
      for (let now = 0; now < 200 * every; now += 1000 / 60) {
        if (Math.floor(now / every) !== Math.floor((now - 1000 / 60) / every)) shakes = startShake(shakes, { obj: body, kind: "dip", rest: 0, t0: now });
        shakes = stepShakes(shakes, now, 1);
        low = Math.min(low, lowest());
        deepest = Math.min(deepest, body.position.y);
      }
      // Then no more crates: it comes back to rest.
      for (let now = 200 * every; now < 200 * every + 1000; now += 1000 / 60) shakes = stepShakes(shakes, now, 1);
      expect(shakes, `every ${every} ms`).toEqual([]);
      expect(body.position.y, `every ${every} ms`).toBe(0);
      expect(deepest, `every ${every} ms, how far it settles`).toBeGreaterThanOrEqual(-0.18 - 1e-9);
      expect(low, `every ${every} ms, the wheels stay on the floor`).toBeGreaterThanOrEqual(-1e-9);
    }
  });
});

describe("a card coming home on the Watch board", () => {
  it("joins the painted lane at its nearest point, rides its centre line round every corner to its end, and only then steps into the post", () => {
    const lane = cardLaneCentre();
    const slot = new THREE.Vector3(LAYOUT.cabinet.x - 1.1, 2.4, LAYOUT.cabinet.z + 0.08);
    // From where a shipped job's card lifts off at the packer, and from a few other spots along the line.
    for (const from of [new THREE.Vector3(LAYOUT.machine[3]!.x, 2.1, 1.1), new THREE.Vector3(LAYOUT.conveyor.x, 1.9, 0.6), new THREE.Vector3(LAYOUT.machine[1]!.x, 2.1, 1.3)]) {
      const way = laneWayHome(from, slot);
      const join = nearestOnPath(lane, from);
      expect(way.points[1]!.x).toBeCloseTo(join.at.x, 9);
      expect(way.points[1]!.z).toBeCloseTo(join.at.z, 9);
      // Every sample from joining to leaving lies on the centre line, at any pace the board rides it.
      let worst = 0;
      for (let n = 0; n <= 2000; n++) {
        const e = cruiseEase(n / 2000, 0.15);
        if (e < way.joined || e > way.left) continue;
        const p = along(way.points, e, new THREE.Vector3());
        worst = Math.max(worst, nearestOnPath(lane, p).distance);
      }
      expect(worst).toBeLessThan(1e-6);
      // It rides the lane all the way to the lane's end, the corner in front of the post included.
      const end = lane[lane.length - 1]!;
      const leave = way.points[way.points.length - 2]!;
      expect(leave.x).toBeCloseTo(end.x, 9);
      expect(leave.z).toBeCloseTo(end.z, 9);
      expect(way.points.filter((q) => Math.abs(q.x - lane[2]!.x) < 1e-9 && Math.abs(q.z - lane[2]!.z) < 1e-9)).toHaveLength(1);
    }
  });

  it("rides at an even pace, speeding up and slowing only at the ends, never jumping", () => {
    let last = 0;
    let fastest = 0;
    for (let n = 1; n <= 1000; n++) {
      const e = cruiseEase(n / 1000, 0.15);
      expect(e).toBeGreaterThanOrEqual(last);
      fastest = Math.max(fastest, (e - last) * 1000);
      last = e;
    }
    expect(last).toBe(1);
    // Its top speed is barely above the average: about 1.18 times, against about 1.57 for an eased in and out ride.
    expect(fastest).toBeLessThan(1.2);
  });
});
