/**
 * The Watch board's moves, where every card is drawn once, checked against the real machine models.
 * A job's card never passes through a machine on its way into or out of it, and once in a machine it
 * stands where no part of the machine hides it from the camera, at any stroke of the press's ram or the
 * packer's head. A rack's queue in snake order steps up one slot at a time without crossing a row, and
 * Play's rack order is unchanged. The board's Shipped count against the engine's is checked in the
 * browser, in tests/e2e/simulate.spec.ts, and how the cards and crates move frame by frame was measured
 * with the probes in probe/results/glitches.
 */
import * as THREE from "three";
import { beforeAll, describe, expect, it } from "vitest";
import { PALETTES } from "../../src/board/three/kit";
import { crate, packer, press, rackSlot, robotArm, RACK, type Machine } from "../../src/board/three/models";
import { along, BED_FORWARD, jobWay, LAYOUT, VIEWS } from "../../src/board/three/stage";

const P = PALETTES.night;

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

/** Where a job rests in station k's machine on the Watch board. */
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

/** The first part of the machine a point stands inside, if any. */
function inside(parts: Part[], point: THREE.Vector3): THREE.Mesh | null {
  const local = new THREE.Vector3();
  for (const { mesh, inverse, box } of parts) {
    local.copy(point).applyMatrix4(inverse);
    if (local.x > box.min.x + 0.005 && local.x < box.max.x - 0.005 && local.y > box.min.y + 0.005 && local.y < box.max.y - 0.005 && local.z > box.min.z + 0.005 && local.z < box.max.z - 0.005) return mesh;
  }
  return null;
}

/** Where a job is at share e of its way, lifted as the way says. */
function onWay(way: ReturnType<typeof jobWay>, e: number): THREE.Vector3 {
  const at = along(way.points, e, new THREE.Vector3());
  at.y += way.rise(e);
  return at;
}

/** Every slot of a rack stacked two layers deep, in snake order, in world space. */
function slots(k: number): THREE.Vector3[] {
  const out: THREE.Vector3[] = [];
  for (let i = 0; i < RACK.slots * RACK.tiers * 2; i++) out.push(rackSlot(i, 2, true)!.add(LAYOUT.rack[k]!));
  return out;
}

/** The machine's moving parts at several moments, working and idle, so every stroke is tried. */
const MOMENTS = [0, 0.18, 0.36, 0.55, 0.71, 0.9, 1.1, 1.43].flatMap((t) => [
  { t, working: true },
  { t, working: false },
]);

describe("a job's card on the Watch board and the machines", () => {
  for (const k of [1, 2, 3] as const) {
    it(`never passes through Station ${k}'s machine on its way in or out`, () => {
      const { machine, parts } = machineAt(k);
      const job = crate(P, "C");
      const bed = bedOf(k, machine);
      // In from any slot of the rack's front row, the front of the queue, and out to every slot of the next rack.
      const ways = [
        ...slots(k)
          .slice(0, RACK.slots)
          .map((from) => jobWay(from, `inbound.${k}`, `machine.${k}`, bed, true)),
        ...(k < 3 ? slots(k + 1).map((to) => jobWay(bed, `machine.${k}`, `inbound.${k + 1}`, to, true)) : []),
      ];
      const cuts: string[] = [];
      for (const { t, working } of MOMENTS) {
        machine.tick(t, working, false);
        const list = parts();
        ways.forEach((way, w) => {
          for (let n = 0; n <= 200; n++) {
            const hit = cardFace(job, onWay(way, n / 200)).find((q) => inside(list, q));
            if (hit) {
              cuts.push(`way ${w} at ${(n / 200).toFixed(3)}, t ${t}${working ? " working" : ""}`);
              break;
            }
          }
        });
      }
      expect(cuts).toEqual([]);
    });

    it(`stands in Station ${k}'s machine where no part of it hides the card from the camera, at one line and at two`, () => {
      const { machine, parts } = machineAt(k);
      const job = crate(P, "C");
      const face = cardFace(job, bedOf(k, machine));
      const hidden: string[] = [];
      for (const view of ["standard", "side"] as const) {
        const { yaw, pitch } = VIEWS[view];
        // From the card toward the camera, which looks along the opposite way.
        const toCamera = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
        for (const { t, working } of MOMENTS) {
          machine.tick(t, working, false);
          const list = parts();
          const meshes = list.map((q) => q.mesh);
          for (const q of face) {
            if (inside(list, q)) hidden.push(`${view} t ${t}: inside`);
            const ray = new THREE.Raycaster(q.clone().addScaledVector(toCamera, 0.02), toCamera);
            if (ray.intersectObjects(meshes, false).length > 0) hidden.push(`${view} t ${t}${working ? " working" : ""}: behind`);
          }
        }
      }
      expect(hidden).toEqual([]);
    });
  }
});

describe("a rack's queue", () => {
  it("in snake order steps up one slot at a time: along its row, straight into the row ahead, or straight down a layer", () => {
    const s = Array.from({ length: RACK.slots * RACK.tiers * 2 }, (_, i) => rackSlot(i, 2, true)!);
    const all = new Set(s.map((v) => v.toArray().map((x) => x.toFixed(3)).join(",")));
    expect(all.size, "every place has its own slot").toBe(s.length);
    for (let i = 0; i + 1 < s.length; i++) {
      const a = s[i]!;
      const b = s[i + 1]!;
      const along = Math.abs(Math.abs(a.x - b.x) - RACK.slotStep) < 1e-9 && Math.abs(a.y - b.y) < 1e-9 && Math.abs(a.z - b.z) < 1e-9;
      const ahead = Math.abs(a.x - b.x) < 1e-9 && Math.abs(Math.abs(a.z - b.z) - RACK.tierDepth) < 1e-9;
      const down = Math.abs(a.x - b.x) < 1e-9 && Math.abs(a.z - b.z) < 1e-9 && Math.abs(Math.abs(a.y - b.y) - 1.15) < 1e-9;
      expect(along || ahead || down, `places ${i} and ${i + 1}`).toBe(true);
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
});
