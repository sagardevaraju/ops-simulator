/**
 * The 3D stage, item 27: renderer, fixed camera, lights, the painted floor and the line itself.
 * It draws a board and never decides a rule. Each job is one crate, keyed by job id, so when the
 * engine's board changes a crate travels from where it was to where it now is: a new job comes off
 * the raw stock, a shipped job rides into the truck, and its card flies back along the card lane to
 * the post. Every word and count sits in HTML over the canvas, placed through project() and scaled
 * with the board through unit(), so it stays sharp, readable by a screen reader and in proportion.
 */
import * as THREE from "three";
import { RoomEnvironment } from "three/addons/environments/RoomEnvironment.js";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { GTAOPass } from "three/addons/postprocessing/GTAOPass.js";
import { OutlinePass } from "three/addons/postprocessing/OutlinePass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { canvas, keep, kept, mat, texture, PALETTES, type Palette } from "./kit";
import { CRATE, cardCabinet, cardTag, conveyor, crate, flowRack, outboundTable, packer, press, RACK, RACK_WIDTH, rackRow, rackSlot, rawStock, robotArm, truck, type CardLook, type Machine } from "./models";

/** Where everything stands on the floor, in world units. The line runs along x, its front faces +z. */
export const LAYOUT = {
  raw: new THREE.Vector3(-26.4, 0, 0.6),
  cabinet: new THREE.Vector3(-26.4, 0, -2.6),
  rack: { 1: new THREE.Vector3(-19.6, 0, 0), 2: new THREE.Vector3(-6.4, 0, 0), 3: new THREE.Vector3(6.8, 0, 0) } as Record<number, THREE.Vector3>,
  machine: { 1: new THREE.Vector3(-13.0, 0, 0), 2: new THREE.Vector3(0.2, 0, 0), 3: new THREE.Vector3(13.6, 0, 0) } as Record<number, THREE.Vector3>,
  conveyor: new THREE.Vector3(17.9, 0, 0.25),
  truck: new THREE.Vector3(21.9, 0, 0.25),
  cardLaneZ: 6.0,
  walkZ: 4.2,
  /** The slab the line stands on. */
  slab: { x0: -29.6, x1: 26.2, z0: -4.0, z1: 7.4 },
};

/**
 * The painted card return lane under CONWIP: a band half wide either side of its centre line, up from
 * startZ beside the truck, along the front of the slab at LAYOUT.cardLaneZ from x1 to x0, and up to
 * endZ in front of the post. The floor paints it from these numbers and a card coming home rides it.
 */
const CARD_LANE = { x0: LAYOUT.slab.x0 + 1.2, x1: LAYOUT.truck.x - 1.2, half: 0.44, startZ: 1.8, endZ: LAYOUT.cabinet.z + 0.7 };

/** The painted card return lane's centre line on the floor, from its start beside the truck to its end in front of the post. */
export function cardLaneCentre(): THREE.Vector3[] {
  const { x0, x1, half, startZ, endZ } = CARD_LANE;
  const z = LAYOUT.cardLaneZ;
  return [new THREE.Vector3(x1 - half, 0, startZ), new THREE.Vector3(x1 - half, 0, z), new THREE.Vector3(x0 + half, 0, z), new THREE.Vector3(x0 + half, 0, endZ)];
}

/** The painted lane's centre line, and how high above the floor a card rides it. */
const LANE_CENTRE = cardLaneCentre();
const LANE_RIDE = 0.35;

/** The nearest point on a path of points to a point, on the floor, with the index of the segment it lies on. */
export function nearestOnPath(path: THREE.Vector3[], p: THREE.Vector3): { at: THREE.Vector3; segment: number; distance: number } {
  let best = { at: path[0]!.clone(), segment: 0, distance: Infinity };
  const q = new THREE.Vector3(p.x, 0, p.z);
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i]!;
    const b = path[i + 1]!;
    const ab = b.clone().sub(a);
    const t = ab.lengthSq() > 0 ? Math.min(1, Math.max(0, q.clone().sub(a).dot(ab) / ab.lengthSq())) : 0;
    const at = a.clone().addScaledVector(ab, t);
    const d = at.distanceTo(q);
    if (d < best.distance) best = { at, segment: i, distance: d };
  }
  return best;
}

/**
 * A CONWIP card's way home on the Watch board: from the job it leaves straight onto the painted lane's
 * centre line at its nearest point, along the centre line to the lane's end in front of the post,
 * around every corner, and only then up into its slot. It rides at height ride above the floor.
 */
export function laneWayHome(from: THREE.Vector3, slot: THREE.Vector3, ride = LANE_RIDE): { points: THREE.Vector3[]; joined: number; left: number } {
  const lane = cardLaneCentre();
  const join = nearestOnPath(lane, from);
  const along = [join.at, ...lane.slice(join.segment + 1)].map((v) => new THREE.Vector3(v.x, ride, v.z));
  const points = [from.clone(), ...along, slot.clone()];
  const total = pathLength(points) || 1;
  return { points, joined: from.distanceTo(along[0]!) / total, left: (total - along[along.length - 1]!.distanceTo(slot)) / total };
}

const RACK_FRONT = RACK.tierDepth * 1.5;
const OUT_TABLE_WIDTH = 2.9;

/** Where Station k's finished pile stands under 2 card kanban: behind the left end of the next station's rack. */
export function outboundSpot(k: number): THREE.Vector3 {
  const rack = LAYOUT.rack[k + 1]!;
  return new THREE.Vector3(rack.x - RACK_WIDTH / 2 + OUT_TABLE_WIDTH / 2 - 0.2, 0, -3.05);
}
/** How far Check round's framing on a phone may take the board from its size in play, either way. */
const FRAME_ZOOM = 1.5;
/** A job moving to a new zone, in milliseconds. One move at a time, then it settles. */
const MOVE_MS = 560;
const SHIFT_MS = 320;
const FLIGHT_MS = 1700;
/** A card's ride home along the return lane on Play, which has no round clock to fit: long enough to read as a trip. */
const PLAY_LANE_MS = 1600;
/** On Play, the most cards that travel for one drawing of the board. Past these, as when a group's moves arrive in a batch, cards change in place. */
const CATCH_UP_FLIGHTS = 4;
/** Half the width of a post of seven cards, which the words beside a post are set out from. */
const POST_HALF = 2.4;
/** A kanban card's hop between a station's tray, or the post, and a crate. */
const CARD_MS = 760;
/**
 * Where every card is drawn once, the share of a round a card's hop between a box and a job takes,
 * and the share a CONWIP card's flight home along the lane takes. A hop and a flight home in a row
 * still finish inside the round. Neither is ever longer than CARD_MS or FLIGHT_MS.
 */
const HOP_SHARE = 0.3;
const LANE_SHARE = 0.55;
/** Where a card's foot stands on a crate, from the crate's own origin. Matches the clip in crate(). */
const CARD_ON_CRATE = new THREE.Vector3(0, 1.18, 0.375);
/**
 * Where every card is drawn once, a job goes into a machine and comes out of it through the open
 * front, never through a column, a wall or the press's ram. This is how far in front of a machine's
 * centre it passes, clear of the machine's base, its control panel and the racks' front edge.
 */
const FRONT_Z = 2.75;
/**
 * Where every card is drawn once, how far forward a job stands in a machine, so its card stands clear
 * of the press's ram and of the packer's roof as the camera sees it.
 */
export const BED_FORWARD: Record<number, number> = { 1: 0.7, 3: 0.55 };
/** Where every card is drawn once, the share of a round a job's move may take, so no move is still going when the next round comes. */
const MOVE_SHARE = 0.85;
/**
 * A rack's queue steps up in turn, front first, where every card is drawn once: each row's step starts
 * this share of a step after the row ahead's, so a crate stepping into the next row finds its spot clear.
 * A step down a layer waits longer, since the crate below must be wholly out of the way first.
 */
const ROW_GAP = 0.32;
const LAYER_GAP = 0.7;
/** Where a crate on the top layer rises in place before the crate stepping in under it moves, the share of a step its rise takes. */
const LIFT_SHARE = 0.8;
/** How high a card in a crate's clip stands above the crate's foot, a kanban card's larger one included. */
const CARD_TOP = 2.65;

/** A job on the board: its card's look, and the box that card goes home to (as "box.K.2"), if it has one. */
export type JobView = { id: number; card: CardLook | null; home?: string | null };
export type BoardView = {
  /** Jobs in each zone, in queue order. */
  zones: Record<string, JobView[]>;
  freeCards: number;
  totalCards: number;
  shipped: number;
  active: number | null;
  status: Record<number, "working" | "idle" | "down">;
  /** Stations a player has taken down, drawn darker than a breakdown so a hold reads as switched off. */
  held?: Record<number, boolean>;
  /** Free cards in each box, as the engine counts them, so a card still in the air is never drawn twice. */
  boxes?: Record<string, number>;
};

/** True when two boards hold the same jobs in the same places with the same cards, and the same counts: nothing on them moved. */
function sameJobs(a: BoardView, b: BoardView): boolean {
  if (a.shipped !== b.shipped || a.freeCards !== b.freeCards || a.totalCards !== b.totalCards) return false;
  const zones = new Set([...Object.keys(a.zones), ...Object.keys(b.zones)]);
  for (const z of zones) {
    const x = a.zones[z] ?? [];
    const y = b.zones[z] ?? [];
    if (x.length !== y.length) return false;
    for (let i = 0; i < x.length; i++) if (x[i]!.id !== y[i]!.id || x[i]!.card !== y[i]!.card || (x[i]!.home ?? null) !== (y[i]!.home ?? null)) return false;
  }
  return JSON.stringify(a.boxes ?? {}) === JSON.stringify(b.boxes ?? {});
}

/**
 * What the floor needs for a mode, fixed for a game. CONWIP's post and card lane are the default.
 * A mode with no cards has no post, and its jobs come straight off the raw stock.
 */
export type BoardSetup = {
  /** Slots in the card post at the head of the line, the release loop's cards. 0 for no post. */
  releaseSlots: number;
  releaseLook: CardLook;
  /** The painted card return lane and a shipped job's card flying home along it, for CONWIP. */
  cardLane: boolean;
  /** A finished pile after Stations 1 and 2, for 2 card kanban. */
  outboundPiles: boolean;
};

export const CONWIP_BOARD: BoardSetup = { releaseSlots: 7, releaseLook: "C", cardLane: true, outboundPiles: false };

/** Something on the floor the player can click. */
export type TargetKind = "machine" | "pile" | "ship" | "release" | "fetch";
export type Target = { kind: TargetKind; station: number };
export const targetKey = (t: Target) => `${t.kind}.${t.station}`;

export type Anchors = Record<string, { x: number; y: number; visible: boolean }>;
export type StageOptions = {
  /**
   * No post processing and no idle motion, for automated tests on a software renderer. A phone
   * draws the lite board too, whatever this says, unless the address asks for ?quality=full.
   */
  lite?: boolean;
  /** Render only when the board changes and never tween, for still screenshots. */
  still?: boolean;
  /** Multiplies every move's duration, so a reviewer can capture frames mid move. */
  slow?: number;
  onPick?(target: Target): void;
  /** A click on the board that lands on nothing the player can pick. */
  onMiss?(): void;
  onHover?(target: Target | null): void;
  /** Called with the number of cards standing in the post, which lags the engine while a card rides home. */
  onCardsShown?(free: number, landed: boolean): void;
  /**
   * Called with the shipped count as crates reach the truck, so the number moves when the job arrives.
   * Where every card is drawn once (liveCards) it is called with the engine's count at every round
   * instead: a job counts as shipped as it leaves the line, the moment its card lifts off for home.
   */
  onShippedShown?(shipped: number, arrived: boolean): void;
  /** Called as a kanban card lands back in its owner's box, so the screen can count it free again. */
  onCardHome?(box: string): void;
  /**
   * Every card is drawn once, and travels where the rounds give it time. A CONWIP card hops from
   * the post onto each new job, as a kanban card does. A job handed a card that is still flying
   * home waits for it with an empty clip and takes it as it lands. When cards change in place, a
   * shipped job's card is home the moment the job ships. The Watch screen asks for it. Play and
   * the home page draw without it: there a CONWIP card also hops from the post onto each new job and
   * rides the return lane home from a shipped one, but cards are counted as the engine counts them.
   */
  liveCards?: boolean;
  board?: BoardSetup;
  /**
   * The camera. "standard" is hand play's three quarter view. "side" looks at the line almost from
   * the front and a little lower, so it runs flat from left to right and fills a short, wide board.
   */
  view?: StageView;
};

export type StageView = "standard" | "side" | "portrait";

/** The camera's turn about the vertical and its tilt down onto the floor, in radians, for each view. */
export const VIEWS: Record<StageView, { yaw: number; pitch: number }> = {
  standard: { yaw: -0.26, pitch: 0.84 },
  side: { yaw: -0.03, pitch: 0.7 },
  // A phone held upright: the camera swings round to the head of the line and looks further down,
  // so the line climbs the screen corner to corner and fills a tall, narrow window.
  portrait: { yaw: -0.78, pitch: 1.05 },
};

/** The site is dark only, so the stage always uses the night palette. */
function themeNow(): "day" | "night" {
  return "night";
}

/**
 * A phone: a small screen worked by a finger. Its GPU can't afford the full board's ambient
 * occlusion, two outline passes, bloom and a 4096 shadow map, so it gets the lite board, with a
 * few cheap stand ins for what the post processing showed.
 */
export function phoneDevice(): boolean {
  try {
    return matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) <= 600;
  } catch {
    return false;
  }
}

/** A soft round glow, drawn once, for a lamp that must read without bloom. */
let glowMap: THREE.CanvasTexture | null = null;
function glowTexture(): THREE.CanvasTexture {
  glowMap ??= keep(texture(
    canvas(64, 64, (g) => {
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, "rgba(255,255,255,1)");
      grad.addColorStop(0.25, "rgba(255,255,255,0.75)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    }),
  ));
  return glowMap;
}

/**
 * Frees the geometry, materials, textures and shadow maps under an object that it made for itself.
 * What the kit shares between boards stays, and so does a sprite's shape, which every sprite shares.
 */
function freeTree(root: THREE.Object3D): void {
  const textures = new Set<THREE.Texture>();
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    // A light's shadow map is the renderer's to free only when asked.
    if ((o as THREE.DirectionalLight).isDirectionalLight) (o as THREE.DirectionalLight).shadow.dispose();
    if ((o as THREE.InstancedMesh).isInstancedMesh) (o as THREE.InstancedMesh).dispose();
    if (m.geometry && !(o as THREE.Sprite).isSprite && !kept(m.geometry)) m.geometry.dispose();
    const list = m.material ? (Array.isArray(m.material) ? m.material : [m.material]) : [];
    for (const material of list) {
      if (kept(material)) continue;
      for (const value of Object.values(material)) if (value instanceof THREE.Texture && !kept(value)) textures.add(value);
      material.dispose();
    }
  });
  for (const t of textures) t.dispose();
}

/** Whether this browser can draw the 3D board at all. */
export function webglAvailable(): boolean {
  try {
    const c = document.createElement("canvas");
    return !!(c.getContext("webgl2") ?? c.getContext("webgl"));
  } catch {
    return false;
  }
}

function floorTexture(p: Palette, size: { w: number; d: number; x0: number; z0: number }, cardLane: boolean): THREE.CanvasTexture {
  const ppu = 48;
  const W = size.w * ppu;
  const H = size.d * ppu;
  const px = (x: number) => (x - size.x0) * ppu;
  const pz = (z: number) => (z - size.z0) * ppu;
  return texture(
    canvas(W, H, (g) => {
      g.fillStyle = p.floor;
      g.fillRect(0, 0, W, H);
      // Clean epoxy concrete: a few very soft, large variations and fine saw cut seams.
      let seed = 11;
      const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      for (let i = 0; i < 60; i++) {
        const x = rand() * W;
        const y = rand() * H;
        const r = 200 + rand() * 500;
        const grad = g.createRadialGradient(x, y, 0, x, y, r);
        grad.addColorStop(0, p.floorSpeck);
        grad.addColorStop(1, "rgba(0,0,0,0)");
        g.fillStyle = grad;
        g.fillRect(x - r, y - r, r * 2, r * 2);
      }
      g.strokeStyle = p.floorSeam;
      g.lineWidth = 2;
      for (let x = Math.ceil(size.x0 / 8) * 8; x < size.x0 + size.w; x += 8) {
        g.beginPath();
        g.moveTo(px(x), 0);
        g.lineTo(px(x), H);
        g.stroke();
      }
      for (let z = Math.ceil(size.z0 / 8) * 8; z < size.z0 + size.d; z += 8) {
        g.beginPath();
        g.moveTo(0, pz(z));
        g.lineTo(W, pz(z));
        g.stroke();
      }
      g.strokeStyle = p.lane;
      g.lineWidth = 8;
      g.strokeRect(0.4 * ppu, 0.4 * ppu, W - 0.8 * ppu, H - 0.8 * ppu);
      const chevron = (cx: number, cy: number, dir: 1 | -1, r: number) => {
        g.beginPath();
        g.moveTo(cx + dir * r, cy);
        g.lineTo(cx - dir * r * 0.4, cy - r);
        g.lineTo(cx - dir * r, cy - r);
        g.lineTo(cx - dir * r * 0.2 + dir * r * 0.6, cy);
        g.lineTo(cx - dir * r, cy + r);
        g.lineTo(cx - dir * r * 0.4, cy + r);
        g.closePath();
        g.fill();
      };
      // Job flow: chevrons along the walkway, pointing right, the way jobs move.
      const wz = pz(LAYOUT.walkZ);
      g.fillStyle = p.name === "night" ? p.lane : "rgba(27,34,40,0.35)";
      for (let x = LAYOUT.raw.x + 2; x < LAYOUT.truck.x; x += 1.6) chevron(px(x), wz, 1, 13);
      if (!cardLane) return;
      // The card lane: from the truck back to the card post, chevrons pointing left, a stencil mid way.
      const lz = pz(LAYOUT.cardLaneZ);
      const half = CARD_LANE.half * ppu;
      const x0 = px(CARD_LANE.x0);
      const x1 = px(CARD_LANE.x1);
      const tint = p.name === "night" ? 0.3 : 0.2;
      g.fillStyle = p.cardLane;
      g.globalAlpha = tint;
      g.fillRect(x0, lz - half, x1 - x0, half * 2);
      g.globalAlpha = 1;
      g.fillRect(x0, lz - half, x1 - x0, 4);
      g.fillRect(x0, lz + half - 4, x1 - x0, 4);
      const upTo = (x: number, z: number) => {
        g.globalAlpha = tint;
        g.fillRect(x - half, pz(z), half * 2, lz - half - pz(z));
        g.globalAlpha = 1;
        g.fillRect(x - half, pz(z), 4, lz - half - pz(z));
        g.fillRect(x + half - 4, pz(z), 4, lz - half - pz(z));
      };
      upTo(x1 - half, CARD_LANE.startZ);
      upTo(x0 + half, CARD_LANE.endZ);
      const gap = [px(-8.5), px(-0.5)];
      for (let x = x1 - 2.2 * half; x > x0 + 3 * half; x -= 2.0 * ppu) {
        if (x > gap[0]! && x < gap[1]!) continue;
        chevron(x, lz, -1, 13);
      }
      g.font = `800 ${Math.round(half * 1.15)}px Archivo, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("Card return", (gap[0]! + gap[1]!) / 2, lz + 2);
    }),
  );
}

type Dimmable = { material: THREE.MeshStandardMaterial; base: THREE.Color };
/**
 * A move along points over dur milliseconds, eased, or at an even pace but for its ends with cruise.
 * hop lifts it in one arc over the whole way, or rise, when
 * given, lifts it by its own amount at each point of the way instead. settle marks a move into or in a
 * rack, which a new round finishes at once rather than turn it mid way, to goal when the move has more legs to go.
 */
type Tween = { obj: THREE.Object3D; points: THREE.Vector3[]; t0: number; dur: number; hop: number; shrink?: boolean; gentle?: boolean; cruise?: number; size?: (e: number) => number; rise?: (e: number) => number; settle?: boolean; goal?: THREE.Vector3; aim?: () => THREE.Vector3; done?: () => void };
/** A crate on the board, as the stage keeps it. See Stage.crates. */
type CrateEntry = {
  obj: THREE.Group;
  zone: string;
  /** The job's place in its zone's queue when last drawn. */
  index: number;
  card: CardLook | null;
  home: string | null;
  shown: CardLook | null;
  token: number;
  flying: THREE.Object3D | null;
  /** A move that waits until the job's card is on it, from the zone the job was in. */
  hold: { to: THREE.Vector3; dur: number; hop: number; from?: string } | null;
  /** The old card still in the clip, counted as on its way home, which leaves as the new one lands. */
  leaving: { look: CardLook; home: string } | null;
};
/** A job's move into or within a rack, timed once every job's place in the round is known. */
type RackMove = { entry: CrateEntry; zone: string; at: THREE.Vector3; from: number; to: number; arriving: string | null; fresh: boolean };

/** The share of the way an eased move has gone at a share of its time, turned round: the time at which it has gone a share of the way. */
function easeTimeOf(share: number): number {
  const s = Math.min(1, Math.max(0, share));
  return s < 0.5 ? Math.cbrt(s / 4) : 1 - Math.cbrt(2 * (1 - s)) / 2;
}

/** A lift that rises and falls once over the stretch of a way from share e0 to e1, and is nothing elsewhere. */
const liftOver = (h: number, e0: number, e1: number) => (e: number) => (e > e0 && e < e1 ? Math.sin((Math.PI * (e - e0)) / (e1 - e0)) * h : 0);

/**
 * A shake of a board object: the truck's body dips on its springs as a crate lands in it ("dip", in
 * height), and the post wobbles when it has no card to give ("wobble", across). rest is where the object
 * stands when still, so a shake always ends there.
 */
export type Shake = { obj: THREE.Object3D; kind: "dip" | "wobble"; rest: number; t0: number };
const SHAKE_MS = 420;

/** Where a shaken object stands a share u through its shake, from its resting place. */
export function shakeAt(kind: Shake["kind"], rest: number, u: number): number {
  if (u >= 1 || u < 0) return rest;
  return kind === "dip" ? rest - Math.sin(Math.PI * u) * 0.18 : rest + Math.sin(u * Math.PI * 6) * 0.45 * (1 - u);
}

/** Starts a shake. A new shake of an object already shaking takes over from the old one, so shakes never pile up. */
export function startShake(list: Shake[], shake: Shake): Shake[] {
  return [...list.filter((s) => s.obj !== shake.obj), shake];
}

/** Moves every shaking object to where its shake has it now, and drops the shakes that have ended, their objects at rest. */
export function stepShakes(list: Shake[], now: number, slow: number): Shake[] {
  return list.filter((s) => {
    const u = (now - s.t0) / (SHAKE_MS * slow);
    const at = shakeAt(s.kind, s.rest, u);
    if (s.kind === "dip") s.obj.position.y = at;
    else s.obj.position.x = at;
    return u < 1;
  });
}

/**
 * A job's way to a new spot: the points it passes, how high it is lifted at each share of the way, the
 * share spent pulling clear of where it stood, and, for a job arriving at a rack, the point where its
 * way in from the front begins, so the board can hold it there until its spot is free.
 */
export type JobWay = { points: THREE.Vector3[]; rise: (e: number) => number; clear: number; split?: number };
/**
 * How a board draws its jobs' ways. live is the Watch board, where every card is drawn once. guided
 * boards take jobs into and out of machines through the open front: every board whose jobs carry
 * cards, and the Watch board. carded says the racks' crates carry cards, and ceiling, when known, is
 * the top of the highest crate or card in the rack the job rises over.
 */
export type WayOptions = { live?: boolean; guided?: boolean; carded?: boolean; ceiling?: number | null };

/** The length of a path of points. */
export const pathLength = (pts: THREE.Vector3[]) => pts.slice(1).reduce((sum, q, n) => sum + q.distanceTo(pts[n]!), 0);

/** How high a job lifted over a rack keeps above the crates and cards it passes, so it reads as carried over them. */
const OVER_MARGIN = 0.5;
/** The top of a machine's control panel, beside its front, which a job lifted off toward the next rack clears. */
const PANEL_TOP = 2.3;

/**
 * The way a job takes from where it stands to a new spot.
 *
 * On a guided board a job goes into a machine from its rack by pulling straight out of the rack, riding
 * along in front of the line and sliding in through the machine's open front, and leaves a machine
 * the same way out, so it and its card never pass through a column, a wall or the press's ram. Off
 * the Watch board it then hops to its spot, as jobs always have on Play.
 *
 * On the Watch board a job arriving at a rack, out of a machine's front, off the raw stock pallet or
 * from a finished pile, rises straight up until it is clear of everything in the rack and of the
 * machine's control panel, crosses high over the rack to above its slot, and comes straight down into
 * it, so it never passes through or close by another crate. A job taken to a finished pile behind
 * the next rack, on any guided board, goes out of the machine's front, along to the pile's side of that
 * rack, and over the rack the same way, never past the machine's side.
 *
 * Any other move is a straight slide, or a hop when it changes zone.
 */
export function jobWay(from: THREE.Vector3, fromZone: string, toZone: string, to: THREE.Vector3, o: WayOptions = {}): JobWay {
  const start = from.clone();
  const machineOf = (zone: string) => (zone.startsWith("machine.") ? LAYOUT.machine[Number(zone.split(".")[1])] : undefined);
  const rackOf = (zone: string) => (zone.startsWith("inbound.") ? LAYOUT.rack[Number(zone.split(".")[1])] : undefined);
  const into = machineOf(toZone);
  const outOf = machineOf(fromZone);
  const changed = fromZone !== toZone;
  const tall = o.carded ? CARD_TOP : CRATE;
  const v = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
  if ((o.live || o.guided) && changed && into && fromZone.startsWith("inbound.")) {
    const front = v(into.x, to.y, into.z + FRONT_Z);
    const pulled = start.z < front.z - 0.01 ? [v(start.x, start.y, front.z)] : [];
    const points = [start, ...pulled, front, to];
    const total = pathLength(points) || 1;
    const out = pulled.length ? start.distanceTo(pulled[0]!) / total : 0;
    const along = (total - front.distanceTo(to)) / total;
    // A low lift along the front of the line, and none as it slides in under the machine.
    return { points, rise: liftOver(1.0, out, along), clear: out };
  }
  const rack = rackOf(toZone);
  const pile = toZone.startsWith("outbound.") && toZone !== "outbound.3" ? LAYOUT.rack[Number(toZone.split(".")[1]) + 1] : undefined;
  if ((o.live || o.guided) && changed && pile && outOf) {
    // To a finished pile behind the next rack: out of the machine's open front, along the front of the line
    // to the pile's side of that rack, up clear of the rack, back over it, and down onto the pile.
    const front = v(outOf.x, start.y, outOf.z + FRONT_Z);
    const facing = v(to.x, start.y, front.z);
    const carry = Math.max(o.ceiling ?? RACK.deckHeight + 2 * RACK.tierRise + tall, PANEL_TOP, start.y, to.y) + OVER_MARGIN;
    const points = [start, front, facing, v(to.x, carry, front.z), v(to.x, carry, to.z), to];
    const total = pathLength(points) || 1;
    const out = start.distanceTo(front) / total;
    return { points, rise: liftOver(0.6, out, pathLength([start, front, facing]) / total), clear: out };
  }
  if (o.live && changed && rack && (outOf || fromZone === "raw" || fromZone.startsWith("outbound."))) {
    // Out of the machine's open front, then straight up, clear of everything in the rack it crosses and of
    // the machine's control panel, across high over the rack, and straight down into its spot.
    const head = [start];
    if (outOf) head.push(v(start.x, start.y, outOf.z + FRONT_Z));
    const carry = Math.max(o.ceiling ?? to.y, PANEL_TOP, start.y, to.y) + OVER_MARGIN;
    const last = head[head.length - 1]!;
    head.push(v(last.x, carry, last.z), v(to.x, carry, to.z));
    return { points: [...head, to], rise: () => 0, clear: 0, split: head.length - 1 };
  }
  if ((o.live || o.guided) && changed && outOf) {
    // Out through the machine's open front, then a hop to its spot.
    const front = v(outOf.x, start.y, outOf.z + FRONT_Z);
    const points = [start, front, to];
    const out = start.distanceTo(front) / (pathLength(points) || 1);
    return { points, rise: liftOver(1.6, out, 1), clear: out };
  }
  const hop = changed ? 1.6 : 0;
  return { points: [start, to], rise: (e) => Math.sin(Math.PI * e) * hop, clear: 0 };
}

/**
 * A shipped job's ride into the truck. From the packer it slides out through the packer's open
 * front, past the packer's control panel, back onto the conveyor and along it into the truck, never
 * through the packer's side wall. From anywhere else, such as the conveyor, it rides straight in.
 */
export function shipWay(from: THREE.Vector3, fromZone: string): JobWay {
  const rear = new THREE.Vector3(LAYOUT.truck.x - 1.6, 1.0, LAYOUT.truck.z);
  if (fromZone !== "machine.3") return { points: [from.clone(), rear], rise: (e) => Math.sin(Math.PI * e) * 1.2, clear: 0 };
  const m = LAYOUT.machine[3]!;
  const belt = 0.92;
  const onto = LAYOUT.conveyor.x - 0.3;
  const front = new THREE.Vector3(m.x, from.y, m.z + FRONT_Z);
  const points = [from.clone(), front, new THREE.Vector3(onto, belt, front.z), new THREE.Vector3(onto, belt, LAYOUT.conveyor.z), rear];
  const total = pathLength(points) || 1;
  const a = from.distanceTo(front) / total;
  const b = (from.distanceTo(front) + front.distanceTo(points[2]!)) / total;
  // A low lift as it passes the control panel, and none on the belt.
  return { points, rise: liftOver(0.35, a, b), clear: a };
}

/** A move into or within a rack on the Watch board, as the planner sees it. */
export type RackPlanMove = { from: THREE.Vector3; to: THREE.Vector3; fromIndex: number; toIndex: number; arriving: string | null; fresh: boolean };
/** One leg of a planned move: its way, how long it takes and when it starts, in ms from the round's start. */
export type RackLeg = { points: THREE.Vector3[]; rise: (e: number) => number; dur: number; start: number };

/**
 * Plans a round's moves into and within one rack on the Watch board, every leg of every crate with its
 * start and length, so no crate passes through another. The queue steps up in turn from the front:
 * the front row first, then the crate stepping into it from the row behind, then that row, and so on,
 * each a share of a step after the one ahead, so a crate stepping into the next row finds its spot
 * clear. A crate on the top layer that steps back and up first rises in place, before the crate
 * stepping in under it moves. All of it starts once the rack's front job has pulled clear of its
 * slot (lead). A job arriving at the back of the queue sets off at once, so it leaves its machine before
 * the next job comes in, waits on the floor in front of its slot, and goes in to land once the last
 * step has freed the spot. Everything fits in cap milliseconds.
 */
export function planRack(zone: string, moves: RackPlanMove[], o: { lead: number; cap: number; carded: boolean; ceiling: number | null }): RackLeg[][] {
  const steps = moves.filter((m) => m.arriving === null);
  const phase = (m: RackPlanMove) => (rackRow(m.fromIndex) > rackRow(m.toIndex) ? 2 * rackRow(m.toIndex) + 1 : 2 * rackRow(m.toIndex));
  // A crate on the top layer stepping back and up, which first rises in place.
  const lifts = (m: RackPlanMove) => rackRow(m.fromIndex) > rackRow(m.toIndex) && m.to.y > m.from.y + 1e-6;
  const top = steps.length ? Math.max(...steps.map(phase)) : -1;
  // Offsets in steps: the step down a layer, from the top layer's back row (row 3) to the bottom's (row 2), is phase 5.
  const offsets = [0];
  for (let q = 1; q <= Math.max(0, top); q++) offsets.push(offsets[q - 1]! + (q === 5 || q === 6 ? LAYER_GAP : ROW_GAP));
  const span = top >= 0 ? offsets[top]! + 1 : 0;
  const lifting = steps.some(lifts) ? LIFT_SHARE : 0;
  const ways = moves.map((m) => (m.arriving === null ? null : jobWay(m.from, m.arriving, zone, m.to, { live: true, carded: o.carded, ceiling: o.ceiling })));
  const durs = moves.map((m) => Math.min(m.fresh ? MOVE_MS + 120 : MOVE_MS, o.cap));
  // How long an arriving job spends on its last stretch into its spot, where it could meet the step leaving it.
  const landing = Math.max(
    0,
    ...moves.map((m, n) => {
      const w = ways[n];
      if (!w) return 0;
      const legTwo = w.split !== undefined ? w.points.slice(w.split) : w.points;
      const twoLen = pathLength(legTwo) || 1;
      const d2 = (durs[n]! * twoLen) / (pathLength(w.points) || 1);
      const last = legTwo[legTwo.length - 2]!.distanceTo(legTwo[legTwo.length - 1]!) / twoLen;
      return d2 * (1 - easeTimeOf(1 - last));
    }),
  );
  // The last step is clear of its old spot once it has gone most of the way, or all of it when it steps down a layer.
  const freed = top >= 0 ? offsets[top]! + (top === 5 ? 1 : 0.69) : 0;
  let step = span > 0 ? Math.min(SHIFT_MS, (o.cap - o.lead) / (span + lifting)) : 0;
  if (span > 0 && landing > 0) step = Math.min(step, (o.cap - o.lead - landing) / (freed + lifting));
  step = span > 0 ? Math.max(1, step) : 0;
  const base = o.lead + lifting * step;
  const end = Math.max(base + span * step, top >= 0 ? base + freed * step + landing : 0);
  return moves.map((m, n) => {
    if (m.arriving === null) {
      const at = base + offsets[phase(m)]! * step;
      if (!lifts(m)) return [{ points: [m.from.clone(), m.to.clone()], rise: () => 0, dur: step, start: at }];
      const up = new THREE.Vector3(m.from.x, m.to.y, m.from.z);
      return [
        { points: [m.from.clone(), up], rise: () => 0, dur: Math.max(1, lifting * step * 0.9), start: o.lead },
        { points: [up, m.to.clone()], rise: () => 0, dur: step, start: at },
      ];
    }
    const w = ways[n]!;
    const dur = durs[n]!;
    if (w.split === undefined) return [{ points: w.points, rise: w.rise, dur, start: Math.max(0, end - dur) }];
    const first = w.points.slice(0, w.split + 1);
    const rest = w.points.slice(w.split);
    const total = pathLength(w.points) || 1;
    const d1 = (dur * pathLength(first)) / total;
    const d2 = dur - d1;
    return [
      { points: first, rise: () => 0, dur: Math.max(1, d1), start: 0 },
      { points: rest, rise: () => 0, dur: Math.max(1, d2), start: Math.max(d1, end - d2) },
    ];
  });
}

/** A card's size along a flight, from one size to another over the part of the way between from and to. */
const resize = (a: number, b: number, from: number, to: number) => (e: number) => a + (b - a) * Math.min(1, Math.max(0, (e - from) / (to - from)));

const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

/** A card riding the lane home picks up speed over this share of its time, keeps an even pace, and slows over the same share at the end. */
const CRUISE_SHARE = 0.15;
/** The share of the way gone at a share u of the time, at an even pace but for speeding up and slowing over share a at each end. */
export function cruiseEase(u: number, a: number): number {
  const top = 1 / (1 - a);
  if (u <= 0) return 0;
  if (u >= 1) return 1;
  if (u < a) return (top * u * u) / (2 * a);
  if (u > 1 - a) return 1 - (top * (1 - u) * (1 - u)) / (2 * a);
  return top * (u - a / 2);
}

/** The point a share u of the way along a path of points, by length. */
export function along(points: THREE.Vector3[], u: number, out: THREE.Vector3): THREE.Vector3 {
  if (points.length === 1) return out.copy(points[0]!);
  const lengths: number[] = [];
  let total = 0;
  for (let i = 1; i < points.length; i++) {
    const d = points[i]!.distanceTo(points[i - 1]!);
    lengths.push(d);
    total += d;
  }
  let at = u * total;
  for (let i = 0; i < lengths.length; i++) {
    if (at <= lengths[i]! || i === lengths.length - 1) return out.lerpVectors(points[i]!, points[i + 1]!, lengths[i]! ? Math.min(1, at / lengths[i]!) : 1);
    at -= lengths[i]!;
  }
  return out.copy(points[points.length - 1]!);
}

export class Stage {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer | null = null;
  private bloom: UnrealBloomPass | null = null;
  private outline: OutlinePass | null = null;
  private hoverOutline: OutlinePass | null = null;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  private palette: Palette;
  private world = new THREE.Group();
  private jobLayer = new THREE.Group();
  private flights = new THREE.Group();
  private machines: Record<number, Machine> = {};
  private dimmable: Record<number, Dimmable[]> = {};
  private ring!: THREE.Mesh;
  private view: BoardView | null = null;
  private raf = 0;
  private start = performance.now();
  private resizeObserver: ResizeObserver;
  private margins = { top: 96, bottom: 120, left: 24, right: 24 };
  private cabinet: ReturnType<typeof cardCabinet> | null = null;
  /** The room's reflections, made once for the stage. */
  private environment: THREE.Texture | null = null;
  private looseCards = new THREE.Group();
  private targets = new Map<string, THREE.Object3D[]>();
  private pickables: THREE.Object3D[] = [];
  private actionable = new Set<string>();
  private hovered: Target | null = null;
  private focus: { zone: string; tone: "wrong" | "todo" } | null = null;
  /**
   * Each job's crate. card is the card the job holds now, home its owner's box, and shown the card
   * drawn in the crate's clip, which stays empty while a kanban card is still flying on. token
   * goes up at each change, so a card that lands after a newer change leaves the clip alone.
   * flying is the card in the air on its way to the crate, if one is.
   */
  private crates = new Map<number, CrateEntry>();
  /** Kanban cards in the air on their way home to a station's own box, by box. */
  private homing = new Map<string, number>();
  /**
   * Jobs waiting for their card, by the box it comes from, oldest first. The engine can hand a
   * freed card to a new job before that card has flown home, so the job waits with an empty clip
   * and takes the card as it lands. That way every card is drawn once: in a box, on a job or in the air.
   */
  private owed = new Map<string, number[]>();
  /** Whether cards fly in the round last drawn, or change in place because rounds come too fast. */
  private cardsFly = true;
  /** How long a card's hop and a CONWIP card's flight home take in the round being drawn, where every card is drawn once. */
  private hopMs = CARD_MS;
  private laneMs = FLIGHT_MS;
  /** The longest a job's move may take in the round being drawn, where every card is drawn once, and when that round was drawn. */
  private moveCap = Infinity;
  private roundStart = 0;
  /** One card per slot in the post, made with the post and shown or hidden as cards come and go. */
  private postCards: THREE.Object3D[] = [];
  /** Cards standing in the post when it was last drawn. */
  private inPost = 0;
  private setup: BoardSetup;
  private tweens: Tween[] = [];
  private landing = 0;
  private needsRender = true;
  private shownShipped = 0;
  private truckGroup: THREE.Group | null = null;
  private shakes: Shake[] = [];
  private lastMaxId = 0;
  private reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
  private raycaster = new THREE.Raycaster();
  private pointer = new THREE.Vector2();
  private opts: StageOptions;
  /** No post processing, as asked, or because this is a phone. */
  private lite: boolean;
  /** A phone's lite board: stand ins for the outlines and the bloom, and taps that forgive a near miss. */
  private phone = phoneDevice();
  /** Check round's marking where there is no outline pass: a ring on the floor in the finding's colour. */
  private focusRing: THREE.Mesh | null = null;
  private downGlow: Record<number, THREE.Sprite> = {};

  constructor(root: HTMLElement, opts: StageOptions = {}) {
    this.root = root;
    this.opts = opts;
    this.lite = !!opts.lite || (this.phone && new URLSearchParams(location.search).get("quality") !== "full");
    this.setup = opts.board ?? CONWIP_BOARD;
    this.renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, preserveDrawingBuffer: true });
    this.renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.canvas = this.renderer.domElement;
    this.canvas.setAttribute("aria-hidden", "true");
    root.prepend(this.canvas);
    this.palette = PALETTES[themeNow()];
    this.scene.add(this.world);

    if (!this.lite) {
      this.composer = new EffectComposer(this.renderer);
      this.composer.addPass(new RenderPass(this.scene, this.camera));
      const ao = new GTAOPass(this.scene, this.camera, 512, 512);
      ao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 16 });
      ao.blendIntensity = 0.85;
      this.composer.addPass(ao);
      this.outline = new OutlinePass(new THREE.Vector2(512, 512), this.scene, this.camera, []);
      this.outline.edgeThickness = 1.2;
      this.outline.edgeGlow = 0;
      this.composer.addPass(this.outline);
      this.hoverOutline = new OutlinePass(new THREE.Vector2(512, 512), this.scene, this.camera, []);
      this.hoverOutline.edgeThickness = 1.0;
      this.hoverOutline.edgeGlow = 0;
      this.composer.addPass(this.hoverOutline);
      this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.32, 0.6, 0.92);
      this.composer.addPass(this.bloom);
      this.composer.addPass(new OutputPass());
    }

    this.build();
    this.resizeObserver = new ResizeObserver(() => this.fit());
    this.resizeObserver.observe(root);
    this.fit();
    this.canvas.addEventListener("pointermove", this.onMove);
    this.canvas.addEventListener("pointerleave", this.onLeave);
    this.canvas.addEventListener("click", this.onClick);
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      this.frame();
    };
    this.raf = requestAnimationFrame(loop);
  }

  /** True while any crate or card is still travelling. */
  get animating(): boolean {
    return this.tweens.length > 0 || this.shakes.length > 0;
  }

  private get instant(): boolean {
    return this.reduced || !!this.opts.still;
  }

  /** Swings the camera to another view, such as a phone turned upright. */
  setView(view: StageView): void {
    if ((this.opts.view ?? "standard") === view) return;
    this.opts = { ...this.opts, view };
    this.fit();
  }

  /**
   * Of the views given, the one that draws the whole board largest in the room these margins leave,
   * so a phone can choose its camera once and keep it. A view must beat the one before it by a
   * clear margin, so a near tie keeps the first. The camera is left as it was. Null while the stage
   * has no size yet, such as before it is on the page, since nothing can be measured then.
   */
  bestView(views: readonly StageView[], margins: Stage["margins"]): StageView | null {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    if (!w || !h || views.length === 0) return null;
    const pos = this.camera.position.clone();
    const turn = this.camera.quaternion.clone();
    let best = views[0]!;
    let bestScale = this.aim(best, w, h, margins).scale;
    for (const v of views.slice(1)) {
      const scale = this.aim(v, w, h, margins).scale;
      if (scale < bestScale * 0.94) {
        best = v;
        bestScale = scale;
      }
    }
    this.camera.position.copy(pos);
    this.camera.quaternion.copy(turn);
    this.camera.updateMatrixWorld();
    return best;
  }

  /**
   * Check round on a phone: the camera moves onto the stretch of line a station and a zone stand on,
   * so the finding can be seen in the little room the coach leaves. The board keeps close to the size
   * it has in play, in the margins given as steady, so it reads as the same line moved, not a new one.
   * Null frames the whole board again. The next fit, such as setMargins, applies it.
   */
  frameOn(focus: { station: number; zone: string } | null, steady?: Stage["margins"]): void {
    if (!focus) {
      this.span = null;
      return;
    }
    this.steady = steady ?? this.margins;
    const k = focus.station;
    const xs = [LAYOUT.rack[k]!.x - RACK_WIDTH / 2 - 1, LAYOUT.machine[k]!.x + 3.2];
    const at = this.zoneSpot(focus.zone);
    if (at) xs.push(at.x - 3, at.x + 3);
    this.span = { x0: Math.min(...xs), x1: Math.max(...xs) };
  }

  /** The stretch of line, along its length, that the camera closes in on, or null for the whole board. */
  private span: { x0: number; x1: number } | null = null;
  /** The margins the board has in play, which Check round's framing keeps its size near. */
  private steady: Stage["margins"] = this.margins;

  setMargins(m: Partial<Stage["margins"]>): void {
    this.margins = { ...this.margins, ...m };
    this.fit();
  }

  /**
   * Rebuilds the floor for another mode: the card post, the card lane and the finished piles. A new
   * card count alone rebuilds only the post, so dragging a cards slider stays light.
   */
  configure(setup: BoardSetup): void {
    const was = this.setup;
    this.setup = setup;
    if (JSON.stringify(setup) === JSON.stringify(was)) return;
    if (setup.releaseLook === was.releaseLook && setup.cardLane === was.cardLane && setup.outboundPiles === was.outboundPiles) {
      this.buildPost();
      this.redrawRebuilt();
      this.needsRender = true;
      return;
    }
    this.rebuild();
  }

  /** Rebuilds the scene in the other palette when the theme changes. */
  retheme(): void {
    const next = PALETTES[themeNow()];
    if (next === this.palette) return;
    this.palette = next;
    this.rebuild();
  }

  private rebuild(): void {
    freeTree(this.world);
    this.world.clear();
    this.downGlow = {};
    this.crates.clear();
    this.tweens = [];
    this.landing = 0;
    this.homing.clear();
    this.owed.clear();
    this.build();
    this.redrawRebuilt();
  }

  /**
   * Draws the board in full after a rebuild threw away what was drawn: every crate and card, or the
   * post's cards. The board last drawn is forgotten first, so no drawing, now or next, takes the new
   * floor for one that already shows that board and skips drawing it.
   */
  private redrawRebuilt(): void {
    const view = this.view;
    this.view = null;
    if (view) this.show(view, false);
  }

  /**
   * The card post and a card for each of its slots, made once and shown or hidden as cards come and
   * go. It is built apart from the rest of the floor, so a new card count replaces only the post and
   * frees the old one.
   */
  private buildPost(): void {
    if (this.cabinet) {
      const old = this.cabinet.group;
      this.world.remove(old);
      this.pickables = this.pickables.filter((o) => o !== old);
      this.targets.set("release.1", (this.targets.get("release.1") ?? []).filter((o) => o !== old));
      this.cabinet.dispose();
      this.cabinet = null;
    }
    this.postCards = [];
    this.looseCards = new THREE.Group();
    if (this.setup.releaseSlots > 0) {
      const cabinet = cardCabinet(this.palette, this.setup.releaseSlots);
      cabinet.group.position.copy(LAYOUT.cabinet);
      cabinet.group.rotation.x = -0.12;
      this.world.add(cabinet.group);
      this.tag(cabinet.group, { kind: "release", station: 1 });
      cabinet.group.add(this.looseCards);
      for (let i = 0; i < this.setup.releaseSlots; i++) {
        const c = cardTag(this.palette, this.setup.releaseLook);
        c.position.copy(cabinet.slot(i));
        c.scale.setScalar(cabinet.scale);
        c.visible = false;
        // A card flat against the board casts no shadow worth drawing, so thirty cost no more than seven.
        c.traverse((o) => (o.castShadow = false));
        this.looseCards.add(c);
        this.postCards.push(c);
      }
      this.cabinet = cabinet;
    }
    this.inPost = 0;
    this.root.dataset.postSlots = String(this.setup.releaseSlots);
    // How far a post of many cards reaches past a post of seven on each side, so a count beside it can stand clear.
    this.root.style.setProperty("--post-over", String(this.cabinet ? Math.max(0, this.cabinet.width / 2 - POST_HALF) : 0));
  }

  /** An invisible box over a target, so a click between slats or over a crate still lands. */
  private hitBox(target: Target, size: [number, number, number], at: THREE.Vector3): void {
    const box = new THREE.Mesh(new THREE.BoxGeometry(...size), new THREE.MeshBasicMaterial({ transparent: true, opacity: 0, depthWrite: false, colorWrite: false }));
    box.position.copy(at);
    box.userData.hit = true;
    this.world.add(box);
    box.userData.target = target;
    this.pickables.push(box);
  }

  private tag(obj: THREE.Object3D, target: Target): void {
    obj.userData.target = target;
    const key = targetKey(target);
    this.targets.set(key, [...(this.targets.get(key) ?? []), obj]);
    this.pickables.push(obj);
  }

  private build(): void {
    const p = this.palette;
    this.targets.clear();
    this.pickables = [];
    // The room's reflections are the same for every floor and palette, so they are made once.
    if (!this.environment) {
      const pm = new THREE.PMREMGenerator(this.renderer);
      const room = new RoomEnvironment();
      this.environment = pm.fromScene(room, 0.04).texture;
      room.dispose();
      pm.dispose();
    }
    this.scene.environment = this.environment;
    this.scene.environmentIntensity = p.env;
    this.renderer.toneMappingExposure = p.exposure;
    if (this.bloom) this.bloom.enabled = p.name === "night";
    if (this.outline) {
      this.outline.edgeStrength = p.name === "night" ? 2.6 : 5;
      this.outline.visibleEdgeColor.set(p.signal);
      this.outline.hiddenEdgeColor.set(p.signal).multiplyScalar(0.35);
    }

    this.world.add(new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemi));
    const sun = new THREE.DirectionalLight(p.sunColor, p.sun);
    sun.position.set(-16, 34, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(this.lite ? 2048 : 4096, this.lite ? 1024 : 2048);
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.02;
    Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 22, bottom: -22, near: 1, far: 100 });
    this.world.add(sun);

    // The floor is a raised slab, like a board game piece, with its shadow on the page behind it.
    const { x0, x1, z0, z1 } = LAYOUT.slab;
    const size = { w: x1 - x0, d: z1 - z0, x0, z0 };
    const top = new THREE.MeshStandardMaterial({ map: floorTexture(p, size, this.setup.cardLane), roughness: 0.78, metalness: 0.02 });
    const side = mat(p.name === "night" ? 0x121a21 : 0x9e9a8f, { roughness: 0.9, metalness: 0 });
    const slab = new THREE.Mesh(new THREE.BoxGeometry(size.w, 1.2, size.d), [side, side, top, side, side, side]);
    slab.position.set(size.x0 + size.w / 2, -0.6, size.z0 + size.d / 2);
    slab.receiveShadow = true;
    slab.castShadow = true;
    this.world.add(slab);
    const catcher = new THREE.Mesh(new THREE.PlaneGeometry(260, 160), new THREE.ShadowMaterial({ opacity: p.name === "night" ? 0.45 : 0.18 }));
    catcher.rotation.x = -Math.PI / 2;
    catcher.position.y = -1.8;
    catcher.receiveShadow = true;
    this.world.add(catcher);

    const raw = rawStock(p);
    raw.position.copy(LAYOUT.raw);
    this.world.add(raw);
    for (const k of [1, 2, 3]) {
      const r = flowRack(p);
      r.position.copy(LAYOUT.rack[k]!);
      this.world.add(r);
      this.tag(r, { kind: "pile", station: k });
    }
    const makers = { 1: press, 2: robotArm, 3: packer } as const;
    for (const k of [1, 2, 3] as const) {
      const m = makers[k](p);
      m.group.position.copy(LAYOUT.machine[k]!);
      this.world.add(m.group);
      this.machines[k] = m;
      this.tag(m.group, { kind: "machine", station: k });
      const lampMaterials = new Set<THREE.Material>([m.lamps.run, m.lamps.amber, m.lamps.down]);
      const list: Dimmable[] = [];
      m.group.traverse((o) => {
        const meshObj = o as THREE.Mesh;
        if (!meshObj.isMesh) return;
        const material = meshObj.material as THREE.MeshStandardMaterial;
        if (lampMaterials.has(material) || !material.isMeshStandardMaterial || material.map) return;
        const own = material.clone();
        meshObj.material = own;
        list.push({ material: own, base: own.color.clone() });
      });
      this.dimmable[k] = list;
      if (this.lite && this.phone) {
        // Without bloom a red lamp is a small dull dot, so a down machine gets a glow round its lamp.
        const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: glowTexture(), color: 0xff4a3a, transparent: true, depthWrite: false, depthTest: false, blending: THREE.AdditiveBlending, toneMapped: false }));
        let lamp: THREE.Object3D | null = null;
        m.group.traverse((o) => {
          if ((o as THREE.Mesh).isMesh && (o as THREE.Mesh).material === m.lamps.down) lamp = o;
        });
        m.group.updateMatrixWorld(true);
        const at = lamp ? (lamp as THREE.Object3D).getWorldPosition(new THREE.Vector3()).sub(m.group.position) : new THREE.Vector3(0, 4, 0);
        glow.position.copy(at);
        glow.scale.setScalar(3.4);
        glow.renderOrder = 3;
        glow.visible = false;
        m.group.add(glow);
        this.downGlow[k] = glow;
      }
    }
    const belt = conveyor(p, 3.6);
    belt.position.copy(LAYOUT.conveyor);
    this.world.add(belt);
    const t = truck(p);
    t.position.copy(LAYOUT.truck);
    this.world.add(t);
    this.tag(belt, { kind: "ship", station: 3 });
    this.tag(t, { kind: "ship", station: 3 });
    this.truckGroup = t;
    for (const k of [1, 2, 3]) {
      // On a phone the machine's box also reaches forward over the floor where its name is written,
      // so a tap on the name works the machine, as a finger on a small board expects.
      if (this.phone) this.hitBox({ kind: "machine", station: k }, [5.4, k === 1 ? 7.4 : 5.2, 5.4], LAYOUT.machine[k]!.clone().add(new THREE.Vector3(0, k === 1 ? 3.7 : 2.6, 0.9)));
      else this.hitBox({ kind: "machine", station: k }, [k === 3 ? 5.0 : 4.6, k === 1 ? 7.4 : 5.2, 3.6], LAYOUT.machine[k]!.clone().add(new THREE.Vector3(0, k === 1 ? 3.7 : 2.6, 0)));
      this.hitBox({ kind: "pile", station: k }, [RACK_WIDTH, 2.6, RACK.tierDepth * 3.2], LAYOUT.rack[k]!.clone().add(new THREE.Vector3(0, 1.3, 0)));
    }
    this.hitBox({ kind: "ship", station: 3 }, [9.6, 4.4, 3.6], new THREE.Vector3((LAYOUT.conveyor.x + LAYOUT.truck.x + 2) / 2, 2.2, LAYOUT.truck.z));

    this.tag(raw, { kind: "release", station: 1 });
    if (this.setup.outboundPiles) {
      for (const k of [1, 2]) {
        const table = outboundTable(p, OUT_TABLE_WIDTH);
        table.position.copy(outboundSpot(k));
        this.world.add(table);
        this.tag(table, { kind: "fetch", station: k + 1 });
        this.hitBox({ kind: "fetch", station: k + 1 }, [OUT_TABLE_WIDTH + 0.4, 3.0, 2.2], outboundSpot(k).add(new THREE.Vector3(0, 1.3, 0)));
      }
    }
    this.hitBox({ kind: "release", station: 1 }, [5.2, 5.6, 6.6], new THREE.Vector3(LAYOUT.cabinet.x, 2.8, (LAYOUT.cabinet.z + LAYOUT.raw.z) / 2 + 0.4));

    this.jobLayer = new THREE.Group();
    this.flights = new THREE.Group();
    this.world.add(this.jobLayer, this.flights);
    // The whole floor was just cleared, the old post with it.
    this.cabinet = null;
    this.buildPost();

    const ringGeo = new THREE.RingGeometry(3.5, 3.68, 96);
    ringGeo.rotateX(-Math.PI / 2);
    this.ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: p.signal, transparent: true, depthWrite: false, toneMapped: false }));
    this.ring.renderOrder = 1;
    this.world.add(this.ring);
    if (this.lite && this.phone) {
      const focusGeo = new THREE.RingGeometry(3.7, 4.05, 96);
      focusGeo.rotateX(-Math.PI / 2);
      this.focusRing = new THREE.Mesh(focusGeo, new THREE.MeshBasicMaterial({ color: 0xff6b5e, transparent: true, depthWrite: false, toneMapped: false }));
      this.focusRing.renderOrder = 2;
      this.focusRing.visible = false;
      this.world.add(this.focusRing);
    } else this.focusRing = null;
    this.needsRender = true;
  }

  private place(zone: string, i: number): THREE.Vector3 | null {
    const [kind, kText] = zone.split(".");
    const k = Number(kText);
    if (kind === "inbound") {
      // Where every card is drawn once, a rack of carded jobs stacks a second layer rather than leave any
      // out, and the queue winds through the rack in snake order, so it steps up without crossing itself.
      const s = rackSlot(i, this.opts.liveCards && this.setup.releaseSlots > 0 ? 2 : 1, !!this.opts.liveCards);
      return s ? s.add(LAYOUT.rack[k]!) : null;
    }
    if (kind === "machine") return this.machines[k]!.bed.clone().add(LAYOUT.machine[k]!).add(new THREE.Vector3(0, i * 1.2, this.guided ? (BED_FORWARD[k] ?? 0) : 0));
    if (kind === "outbound" && k === 3) return new THREE.Vector3(LAYOUT.conveyor.x + 1.0 - i * 1.3, 0.92, LAYOUT.conveyor.z);
    // 2 card kanban's finished piles, two crates wide on a low table, then a layer up.
    if (kind === "outbound") return outboundSpot(k).add(new THREE.Vector3(-0.65 + (i % 2) * 1.3, 0.42 + Math.floor(i / 2) * 1.2, 0));
    return null;
  }

  /** A move that starts delay milliseconds from now, holding where it starts until then. */
  private tween(obj: THREE.Object3D, points: THREE.Vector3[], dur: number, hop: number, extra: Partial<Tween> = {}, delay = 0): void {
    this.tweens = this.tweens.filter((t) => t.obj !== obj);
    const slow = this.opts.slow ?? 1;
    this.tweens.push({ obj, points, t0: performance.now() + delay * slow, dur: dur * slow, hop, ...extra });
  }

  /**
   * Draws a board. With animate false the board jumps, as after a rewind or a restart. With
   * cardsFly false the jobs still move but a kanban card changes in place, for rounds that come
   * faster than a card can fly: a card still in the air when its job moved on would never reach it.
   * roundMs is the time until the next round, which a screen drawing every card once (liveCards)
   * fits its card moves inside. Play and the home page draw as they always have.
   */
  show(view: BoardView, animate = true, cardsFly = true, roundMs?: number): void {
    if (this.opts.liveCards) {
      this.showLive(view, animate, cardsFly, roundMs);
      return;
    }
    const before = this.view;
    if (!animate && before !== null && sameJobs(before, view)) {
      // Drawn again with nothing moved, such as for a click on a machine or news from the group: every
      // crate and card already on its way keeps going, so no card is cut short and jumps home. A rebuild
      // forgets the board it threw away, so this never skips drawing a rebuilt floor.
      this.view = view;
      this.drawRest(view, true);
      return;
    }
    this.view = view;
    const p = this.palette;
    const move = animate && !this.instant && before !== null;
    this.cardsFly = move && cardsFly;
    if (!move) {
      // A jump, such as a rewind: cards still riding home land at once.
      this.tweens = this.tweens.filter((t) => !this.flights.children.includes(t.obj));
      this.flights.clear();
      this.landing = 0;
      this.homing.clear();
    }
    // Under kanban a card travels: home to its owner's box when it comes off a job, and out of
    // that box onto the job when it goes on. Under CONWIP a card hops from the post onto each new job,
    // and a shipped job's card rides the return lane home, whether the job ships in the same drawing or
    // in a later one. When many moves arrive at once, such as a
    // group's moves after a reconnect, only the first few cards travel and the rest change in place,
    // so the board never plays a long queue of flights.
    let flightsLeft = CATCH_UP_FLIGHTS;
    const flying = () => flightsLeft-- > 0;
    const fly = move && cardsFly && this.kanban;
    const lane = move && cardsFly && this.setup.cardLane && !!this.cabinet;
    const seen = new Set<number>();
    for (const [zone, jobs] of Object.entries(view.zones)) {
      jobs.forEach((job, i) => {
        const at = this.place(zone, i);
        if (!at) return;
        seen.add(job.id);
        const home = job.home ?? null;
        let entry = this.crates.get(job.id);
        if (!entry) {
          const fresh = move && job.id > this.lastMaxId;
          const fromPost = lane && fresh && job.card !== null && home === this.postCardBox();
          const flyOn = (fly || fromPost) && job.card !== null && flying();
          const obj = crate(p, flyOn ? null : job.card);
          this.jobLayer.add(obj);
          entry = { obj, zone, index: i, card: job.card, home, shown: flyOn ? null : job.card, token: 0, flying: null, hold: null, leaving: null };
          this.crates.set(job.id, entry);
          if (move && job.id > this.lastMaxId) {
            // A new job comes off the raw stock.
            const from = LAYOUT.raw.clone().add(new THREE.Vector3(1.2, 1.7, 0.4));
            obj.position.copy(from);
            this.tween(obj, [from, at], MOVE_MS + 120, 2.2);
          } else obj.position.copy(at);
          if (flyOn) this.flyCardOn(job.id, job.card!, home, at);
          return;
        }
        if (entry.card !== job.card) {
          entry.token++;
          if (fly && flying()) {
            // The old card leaves for home from where it stands, and the new one flies on.
            if (entry.card && entry.shown === entry.card) this.flyCardOff(this.cardSpot(entry.obj), entry.card, entry.home);
            this.clipCard(entry, null);
            entry.card = job.card;
            entry.home = home;
            if (job.card) this.flyCardOn(job.id, job.card, home, at);
          } else if (lane && job.card === null && entry.card !== null && entry.shown === entry.card && entry.home === this.postCardBox() && flying()) {
            // A CONWIP card comes off a job that is still on the floor. A ship is logged as two moves, the
            // card to the post and then the job to the truck, and a teammate's ship can reach this screen
            // split across two updates. The card rides the return lane home from the job, as it does when
            // the job ships in the same drawing, and the job ships bare when its own move arrives.
            const from = this.cardSpot(entry.obj);
            this.clipCard(entry, null);
            entry.card = null;
            this.landing++;
            this.laneHome(from, PLAY_LANE_MS);
          } else {
            this.clipCard(entry, job.card);
            entry.card = job.card;
          }
        } else if (!move && entry.shown !== entry.card) {
          entry.token++;
          this.clipCard(entry, entry.card);
        }
        entry.home = home;
        this.moveCrate(entry, zone, at, move);
      });
    }
    for (const [id, entry] of [...this.crates]) {
      if (seen.has(id)) continue;
      this.crates.delete(id);
      const shipped = move && before !== null && view.shipped > before.shipped;
      if (!shipped) {
        this.tweens = this.tweens.filter((t) => t.obj !== entry.obj);
        this.jobLayer.remove(entry.obj);
        continue;
      }
      // A shipped job rides into the truck, and its card lifts off the job as the job ships and goes
      // home: under CONWIP along the return lane to the post, under kanban in a hop back to its
      // owner's box. A card counts as on its way home from the moment it leaves, as the engine already
      // counts it free, so the free count rises only as it lands.
      const shown = entry.card !== null && entry.shown === entry.card;
      const from = this.cardSpot(entry.obj);
      if (shown && lane && flying()) {
        this.clipCard(entry, null);
        this.landing++;
        this.laneHome(from, PLAY_LANE_MS);
      } else if (shown && this.setup.cardLane) this.clipCard(entry, null);
      else if (shown && fly && entry.home && flying()) {
        const look = entry.card!;
        this.clipCard(entry, null);
        this.flyCardOff(from, look, entry.home);
      }
      this.shipCrate(entry);
    }
    this.drawRest(view, move);
  }

  /**
   * Draws a board where every card is drawn once and a round's card moves finish inside the round,
   * the card first and then its job. A shipped job's card lifts off as the crate leaves the line. A
   * new job waits on the raw stock pallet with an empty clip until its card is on it, then rolls in.
   * A job that takes a new card holds where it is, with its old card, until the new one lands on it,
   * then the old one flies home and the job moves on. Any card still moving when the next round
   * comes lands at once, so waits never stack up.
   */
  private showLive(view: BoardView, animate: boolean, cardsFly: boolean, roundMs: number | undefined): void {
    const before = this.view;
    this.view = view;
    const p = this.palette;
    const move = animate && !this.instant && before !== null;
    this.cardsFly = move && cardsFly;
    // The round's card moves take a share of the round, never longer than they ever took.
    const round = roundMs ?? Infinity;
    this.hopMs = Math.min(CARD_MS, HOP_SHARE * round);
    this.laneMs = Math.min(FLIGHT_MS, LANE_SHARE * round);
    // A job's move takes no more than a share of the round, so it never has to turn mid way when the next round comes.
    this.moveCap = MOVE_SHARE * round;
    this.roundStart = performance.now();
    this.endCardMoves(move);
    this.settleRacks(move);
    const seen = new Set<number>();
    let onPallet = 0;
    // Moves into and within the racks, timed once every job's place is known, and how long each rack's
    // front job takes to pull clear of its slot on its way into the machine.
    const rackMoves: RackMove[] = [];
    const leads: Record<string, number> = {};
    for (const [zone, jobs] of Object.entries(view.zones)) {
      jobs.forEach((job, i) => {
        const at = this.place(zone, i);
        if (!at) return;
        seen.add(job.id);
        const home = job.home ?? null;
        let entry = this.crates.get(job.id);
        if (!entry) {
          // Only a job new to the line comes off the raw stock. One the board drew nowhere before,
          // such as a job from past a full rack's last slot, simply appears with its card.
          const fresh = move && job.id > this.lastMaxId;
          const waits = fresh && this.cardsFly && job.card !== null && home !== null;
          const obj = crate(p, waits ? null : job.card);
          this.jobLayer.add(obj);
          entry = { obj, zone, index: i, card: job.card, home, shown: waits ? null : job.card, token: 0, flying: null, hold: null, leaving: null };
          this.crates.set(job.id, entry);
          if (waits) {
            obj.position.copy(this.palletSpot(onPallet++));
            entry.hold = { to: at, dur: MOVE_MS + 120, hop: 2.2, from: "raw" };
            this.waitForCard(job.id, home);
          } else if (fresh) {
            const from = this.palletSpot(0);
            obj.position.copy(from);
            if (zone.startsWith("inbound.")) rackMoves.push({ entry, zone, at, from: i, to: i, arriving: "raw", fresh: true });
            else this.tween(obj, [from, at], Math.min(MOVE_MS + 120, this.moveCap), 2.2);
          } else obj.position.copy(at);
          return;
        }
        const was = entry.index;
        entry.index = i;
        if (entry.card !== job.card) {
          entry.token++;
          if (!this.cardsFly) {
            // Cards change in place.
            this.clipCard(entry, job.card);
            entry.card = job.card;
            entry.home = home;
          } else {
            // The old card stays in the clip, counted as on its way home, until the new one is on.
            if (entry.card && entry.home) {
              this.countHoming(entry.home, 1);
              if (job.card) entry.leaving = { look: entry.card, home: entry.home };
              else this.hopHome(this.cardSpot(entry.obj), entry.card, entry.home);
            }
            if (!job.card) this.clipCard(entry, null);
            entry.card = job.card;
            entry.home = home;
            if (job.card && home) {
              // The job holds where it is until its new card is on it.
              const changed = entry.zone !== zone;
              entry.hold = { to: at, dur: changed ? MOVE_MS : SHIFT_MS, hop: changed ? 1.6 : 0, from: entry.zone };
              entry.zone = zone;
              this.waitForCard(job.id, home);
              return;
            }
          }
        } else if (!move && entry.shown !== entry.card) {
          entry.token++;
          this.clipCard(entry, entry.card);
        }
        entry.home = home;
        if (move && zone.startsWith("inbound.") && entry.obj.position.distanceTo(at) > 0.001) {
          rackMoves.push({ entry, zone, at, from: was, to: i, arriving: entry.zone === zone ? null : entry.zone, fresh: false });
          entry.zone = zone;
          return;
        }
        if (move && zone.startsWith("machine.") && entry.zone.startsWith("inbound.") && entry.obj.position.distanceTo(at) > 0.001) {
          // The rack's front job pulls clear of its slot before the queue behind it steps up.
          const { dur, clear } = this.goTo(entry, zone, at);
          leads[entry.zone] = Math.max(leads[entry.zone] ?? 0, easeTimeOf(clear) * dur);
          entry.zone = zone;
          return;
        }
        if (move && entry.obj.position.distanceTo(at) > 0.001) {
          this.goTo(entry, zone, at);
          entry.zone = zone;
          return;
        }
        this.moveCrate(entry, zone, at, move);
      });
    }
    this.timeRacks(rackMoves, leads);
    // Cards that come off shipped jobs leave as their crates leave the line.
    const lane: THREE.Vector3[] = [];
    const off: { from: THREE.Vector3; look: CardLook; home: string }[] = [];
    for (const [id, entry] of [...this.crates]) {
      if (seen.has(id)) continue;
      this.crates.delete(id);
      const shipped = move && before !== null && view.shipped > before.shipped;
      if (!shipped) {
        this.tweens = this.tweens.filter((t) => t.obj !== entry.obj);
        this.jobLayer.remove(entry.obj);
        continue;
      }
      if (entry.card && entry.shown === entry.card) {
        const from = this.cardSpot(entry.obj);
        this.clipCard(entry, null);
        // Where cards change in place the card is home at once, and the engine already counts it there.
        if (this.cardsFly && this.setup.cardLane) {
          this.landing++;
          lane.push(from);
        } else if (this.cardsFly && entry.home) {
          this.countHoming(entry.home, 1);
          off.push({ from, look: entry.card, home: entry.home });
        }
      }
      // The job counted as shipped as it left the line, so the ride into the truck adds nothing to the count.
      this.shipCrate(entry, undefined, false);
    }
    // Waiting jobs take a card as soon as one stands in its box, from the slot it stands in. Cards
    // coming home set off after, so each aims at the slot it will fill.
    this.settleBoxes();
    for (const from of lane) this.laneHome(from);
    for (const card of off) this.hopHome(card.from, card.look, card.home);
    this.drawRest(view, move);
  }

  /** A crate goes to its spot: a short slide within its zone, a hop to another zone, or a jump. */
  private moveCrate(entry: CrateEntry, zone: string, at: THREE.Vector3, move: boolean): void {
    if (entry.obj.position.distanceTo(at) > 0.001) {
      if (move) {
        const changed = entry.zone !== zone;
        if (changed && this.guided) {
          // Into and out of a machine through its open front, so a card never cuts through the machine.
          const r = this.route(entry.obj.position, entry.zone, zone, at);
          this.tween(entry.obj, r.points, MOVE_MS, 0, { rise: r.rise });
        } else this.tween(entry.obj, [entry.obj.position.clone(), at], changed ? MOVE_MS : SHIFT_MS, changed ? 1.6 : 0);
      } else {
        this.tweens = this.tweens.filter((t) => t.obj !== entry.obj);
        entry.obj.position.copy(at);
      }
    }
    entry.zone = zone;
  }

  /**
   * Where every card is drawn once, a job moves to another zone, or along its own, by the way that
   * keeps it and its card clear of the machines: into and out of a machine through its open front.
   * Says how long the move takes and the share of its way spent pulling clear of where it stood.
   */
  private goTo(entry: CrateEntry, zone: string, at: THREE.Vector3): { dur: number; clear: number } {
    const changed = entry.zone !== zone;
    const r = this.route(entry.obj.position, entry.zone, zone, at);
    const dur = Math.min(changed ? MOVE_MS : SHIFT_MS, this.moveCap);
    this.tween(entry.obj, r.points, dur, 0, { rise: r.rise });
    return { dur, clear: r.clear };
  }

  /** The way a job takes from where it stands to a new spot, on this floor. See jobWay. */
  private route(from: THREE.Vector3, fromZone: string, toZone: string, to: THREE.Vector3): JobWay {
    const pile = toZone.startsWith("outbound.") && toZone !== "outbound.3" ? `inbound.${Number(toZone.split(".")[1]) + 1}` : toZone;
    return jobWay(from, fromZone, toZone, to, { live: !!this.opts.liveCards, guided: this.guided, carded: this.setup.releaseSlots > 0, ceiling: this.ceiling(pile) });
  }

  /**
   * Whether jobs go into and out of machines through the open front and stand forward in them, so a
   * card on a job is never cut by a machine or hidden under the press's ram: the Watch board, and every
   * board whose jobs carry cards. A push or MRP board on Play, and the decision game's still board,
   * carry no cards and keep their jobs where they always were.
   */
  private get guided(): boolean {
    return !!this.opts.liveCards || this.setup.releaseSlots > 0;
  }

  /**
   * Times the round's moves into and within each rack on the Watch board, by planRack, and starts
   * every leg of every crate at its time. A crate's later leg starts when its earlier one ends, or at
   * its own time if that is later.
   */
  private timeRacks(moves: RackMove[], leads: Record<string, number>): void {
    const t0 = performance.now();
    const slow = this.opts.slow ?? 1;
    for (const zone of new Set(moves.map((m) => m.zone))) {
      const mine = moves.filter((m) => m.zone === zone);
      const plan = planRack(
        zone,
        mine.map((m) => ({ from: m.entry.obj.position.clone(), to: m.at, fromIndex: m.from, toIndex: m.to, arriving: m.arriving, fresh: m.fresh })),
        { lead: leads[zone] ?? 0, cap: this.moveCap, carded: this.setup.releaseSlots > 0, ceiling: this.ceiling(zone) },
      );
      mine.forEach((m, n) => this.runLegs(m.entry.obj, plan[n]!, m.at, t0, slow));
    }
  }

  /** Starts a crate's planned legs in turn, each at its planned time from t0, and none before the one ahead of it ends. */
  private runLegs(obj: THREE.Object3D, legs: RackLeg[], goal: THREE.Vector3, t0: number, slow: number): void {
    const [leg, ...rest] = legs;
    if (!leg) return;
    this.tween(obj, leg.points, leg.dur, 0, {
      rise: leg.rise,
      settle: true,
      goal,
      done: rest.length ? () => this.runLegs(obj, rest, goal, t0, slow) : undefined,
    }, Math.max(0, (t0 + leg.start * slow - performance.now()) / slow));
  }

  /** The top of the highest crate, or card on a crate, standing in a rack now, or null for an empty rack. */
  private ceiling(zone: string): number | null {
    let top: number | null = null;
    for (const e of this.crates.values()) {
      if (e.zone !== zone) continue;
      const h = e.obj.position.y + (e.shown || e.card ? CARD_TOP : CRATE);
      top = top === null ? h : Math.max(top, h);
    }
    return top;
  }

  /** A new round finishes every rack step still going at once, so the queue steps up from clean slots. */
  private settleRacks(move: boolean): void {
    if (!move) return;
    for (const tw of this.tweens.filter((t) => t.settle)) {
      tw.obj.position.copy(tw.goal ?? tw.points[tw.points.length - 1]!);
      tw.obj.scale.setScalar(1);
    }
    this.tweens = this.tweens.filter((t) => !t.settle);
  }

  /** A shipped job rides into the truck, which dips as it lands. then runs once it is in. counts says whether its arrival adds one to the shipped count shown. */
  private shipCrate(entry: CrateEntry, then?: () => void, counts = true): void {
    // Out of the packer's open front and along the conveyor into the truck. Where every card is drawn
    // once, the ride fits the round, so it is out of the way of the next job into the packer.
    const way = shipWay(entry.obj.position, entry.zone);
    this.tween(entry.obj, way.points, this.opts.liveCards ? Math.min(MOVE_MS, this.moveCap) : MOVE_MS, 0, {
      rise: way.rise,
      shrink: true,
      done: () => {
        this.jobLayer.remove(entry.obj);
        if (counts) {
          this.shownShipped++;
          this.opts.onShippedShown?.(this.shownShipped, true);
        }
        // The truck settles on its springs, from its resting height every time, however fast crates land.
        const body = this.truckGroup?.getObjectByName("body");
        if (body) this.shakes = startShake(this.shakes, { obj: body, kind: "dip", rest: 0, t0: performance.now() });
        then?.();
      },
    });
  }

  /** The rest of a board's drawing once its jobs and cards are placed: the counts, the post and the machines. */
  private drawRest(view: BoardView, move: boolean): void {
    const p = this.palette;
    if (this.opts.liveCards) {
      // Where every card is drawn once, a job counts as shipped the moment it leaves the line, as its
      // card lifts off for home, so the count is the engine's at every round and at every speed.
      const rose = move && view.shipped > this.shownShipped;
      this.shownShipped = view.shipped;
      this.opts.onShippedShown?.(view.shipped, rose);
    } else if (!move) {
      this.shownShipped = view.shipped;
      this.opts.onShippedShown?.(view.shipped, false);
    } else if (view.shipped < this.shownShipped) {
      this.shownShipped = view.shipped;
      this.opts.onShippedShown?.(view.shipped, false);
    }
    const ids = [...this.crates.keys()];
    this.lastMaxId = move ? Math.max(this.lastMaxId, ...ids, 0) : Math.max(...ids, 0);
    this.drawCards();
    for (const k of [1, 2, 3]) {
      const lamps = this.machines[k]!.lamps;
      const s = view.status[k] ?? "idle";
      for (const [m, on, power] of [
        [lamps.run, s === "working", 2.2],
        [lamps.amber, s === "idle", 2.0],
        [lamps.down, s === "down", 2.4],
      ] as const) {
        m.emissiveIntensity = on ? power : 0;
        m.color.set(on ? 0xffffff : p.lampOff);
      }
      if (this.downGlow[k]) this.downGlow[k]!.visible = s === "down";
      const dim = view.active !== null && view.active !== k;
      // A machine taken down goes dark, far darker than a station that is only waiting its turn.
      const shade = view.held?.[k] ? 0.34 : dim ? 0.72 : 1;
      for (const d of this.dimmable[k] ?? []) d.material.color.copy(d.base).multiplyScalar(shade);
    }
    this.ring.visible = view.active !== null;
    this.updateFocusRing();
    if (this.outline) this.outline.selectedObjects = view.active !== null ? [this.machines[view.active]!.group] : [];
    if (view.active !== null) {
      const m = LAYOUT.machine[view.active]!;
      this.ring.position.set(m.x, 0.02, m.z + 0.3);
    }
    this.updateHoverOutline();
    this.needsRender = true;
    this.markMotion();
  }

  /**
   * The round before is over. On a jump every card is where the engine says at once: cards in the
   * air are gone, waiting jobs hold their cards and stand where they belong, and jobs still riding
   * into the truck arrive. Otherwise every card still moving lands now, in turn, and so does any card
   * a waiting job takes as one lands, so the round starts with every card in its place.
   */
  private endCardMoves(move: boolean): void {
    if (!move) {
      const live = new Set([...this.crates.values()].map((e) => e.obj));
      const riding = this.jobLayer.children.filter((o) => !live.has(o as THREE.Group));
      this.tweens = this.tweens.filter((t) => !this.flights.children.includes(t.obj) && !riding.includes(t.obj));
      for (const o of riding) this.jobLayer.remove(o);
      this.flights.clear();
      this.landing = 0;
      this.homing.clear();
      this.owed.clear();
      for (const entry of this.crates.values()) {
        entry.flying = null;
        entry.leaving = null;
        if (entry.hold) entry.obj.position.copy(entry.hold.to);
        entry.hold = null;
      }
      return;
    }
    for (let guard = 0; guard < 10_000; guard++) {
      const tw = this.tweens.find((t) => this.flights.children.includes(t.obj));
      if (!tw) break;
      this.tweens = this.tweens.filter((t) => t !== tw);
      tw.obj.position.copy(tw.points[tw.points.length - 1]!);
      tw.done?.();
    }
  }

  /** True for a crate standing on the raw stock pallet, where a new job may wait for its card. */
  private onPallet(obj: THREE.Object3D): boolean {
    return Math.abs(obj.position.x - LAYOUT.raw.x) <= 2.2 && Math.abs(obj.position.z - LAYOUT.raw.z) <= 1.6;
  }

  /** Where a new job waits on the raw stock pallet for its card, side by side when several do. */
  private palletSpot(i: number): THREE.Vector3 {
    return LAYOUT.raw.clone().add(new THREE.Vector3(1.2 - (i % 3) * 1.4, 1.7, 0.4));
  }

  /** A job waits for a card from a box, after any job waiting there before it. */
  private waitForCard(id: number, box: string): void {
    const list = this.owed.get(box) ?? [];
    list.push(id);
    list.sort((a, b) => a - b);
    this.owed.set(box, list);
  }

  /** A card hops from its box onto a job that holds still for it. */
  private hopOn(id: number, entry: CrateEntry, box: string): void {
    const look = entry.card!;
    const from = this.homeSpot(box);
    const card = this.flyingCard(look, from);
    const post = box === this.postCardBox() && this.cabinet && this.cabinet.scale < 1 ? this.cabinet.scale : null;
    entry.flying = card;
    const token = ++entry.token;
    this.tween(card, [from, this.cardSpot(entry.obj)], this.hopMs, 1.4, {
      gentle: true,
      // The job may still be finishing last round's slide, so the card follows it.
      aim: () => this.cardSpot(entry.obj),
      size: post !== null ? resize(post, card.scale.x, 0, 0.4) : undefined,
      done: () => {
        this.flights.remove(card);
        if (entry.flying === card) entry.flying = null;
        if (this.crates.get(id) === entry && entry.token === token) this.cardOn(entry);
      },
    });
  }

  /** A job's card is on it: the old card it still showed flies home, and the job moves on. */
  private cardOn(entry: CrateEntry): void {
    this.clipCard(entry, entry.card);
    if (entry.leaving) {
      const { look, home } = entry.leaving;
      entry.leaving = null;
      if (this.cardsFly) this.hopHome(this.cardSpot(entry.obj), look, home);
      else this.cardHome(home);
    }
    if (entry.hold) {
      const { to, dur, hop, from } = entry.hold;
      entry.hold = null;
      if (from) {
        // A job that waited for its card where it stood goes on by the way that keeps it clear of the
        // machines and the other crates, in what is left of the round.
        const r = this.route(entry.obj.position, from, entry.zone, to);
        const left = this.roundStart + this.moveCap - performance.now();
        this.tween(entry.obj, r.points, Math.max(1, Math.min(dur, left)), 0, { rise: r.rise, settle: entry.zone.startsWith("inbound.") });
      } else this.tween(entry.obj, [entry.obj.position.clone(), to], dur, hop);
    }
  }

  /** A card already counted as on its way home flies there in a hop, and aims at its box as it goes. */
  private hopHome(from: THREE.Vector3, look: CardLook, home: string): void {
    const card = this.flyingCard(look, from);
    const post = home === this.postCardBox() && this.cabinet && this.cabinet.scale < 1 ? this.cabinet.scale : null;
    this.tween(card, [from, this.homeSpot(home)], this.hopMs, 1.4, {
      gentle: true,
      aim: () => this.homeSpot(home),
      size: post !== null ? resize(card.scale.x, post, 0.6, 1) : undefined,
      done: () => {
        this.flights.remove(card);
        this.cardHome(home);
      },
    });
  }

  /** A CONWIP card flies home along the card lane, from the job that just left the line to the post. */
  private laneHome(from: THREE.Vector3, ms = this.laneMs): void {
    if (!this.cabinet) return;
    const card = cardTag(this.palette);
    card.position.copy(from);
    this.flights.add(card);
    // Straight onto the painted lane's centre line, along it round every corner to its end in front of
    // the post, and up into its slot. It rides at an even pace, picking up speed and slowing only at
    // the ends, so on the long lane it reads as riding the line.
    const way = laneWayHome(from, this.postSlot());
    // Large on the lane, where it travels far, and down to the post's card size as it steps into the post.
    const size = this.cabinet.scale;
    const { joined, left } = way;
    this.tween(card, way.points, ms, 0, {
      cruise: CRUISE_SHARE,
      aim: () => this.postSlot(),
      size: (e) => (e < joined ? 1 + (0.8 * e) / Math.max(joined, 1e-6) : e < left ? 1.8 : 1.8 + ((size - 1.8) * (e - left)) / Math.max(1 - left, 1e-6)),
      done: () => {
        this.flights.remove(card);
        this.landing = Math.max(0, this.landing - 1);
        this.settleBox(this.postCardBox());
        this.drawCards(true);
      },
    });
  }

  /**
   * Says on the board's element whether anything is moving, how many cards are in the air and how
   * many ride on jobs, for tests and for screens that wait.
   */
  private markMotion(): void {
    this.root.dataset.animating = String(this.animating);
    this.root.dataset.cardsInAir = String(this.flights.children.length);
    let onJobs = 0;
    for (const obj of this.jobLayer.children) if (obj.getObjectByName("card")) onJobs++;
    this.root.dataset.cardsOnJobs = String(onJobs);
    // Jobs off the raw stock pallet whose card the engine has given them but whose clip is empty.
    let bare = 0;
    for (const e of this.crates.values()) if (e.card !== null && !e.obj.getObjectByName("card") && !this.onPallet(e.obj)) bare++;
    this.root.dataset.bareJobs = String(bare);
    // Cards in the air riding the painted return lane's centre line on their way home.
    let onLane = 0;
    if (this.setup.cardLane) for (const c of this.flights.children) if (Math.abs(c.position.y - LANE_RIDE) < 0.01 && nearestOnPath(LANE_CENTRE, c.position).distance < 0.05) onLane++;
    this.root.dataset.cardsOnLane = String(onLane);
  }

  /** Cards waiting in the post: those the engine counts free, less any still riding home and not yet promised to a job. */
  private drawCards(landed = false): void {
    if (!this.cabinet || !this.view) return;
    const shown = Math.min(this.postCards.length, this.standing(this.postCardBox()));
    this.postCards.forEach((c, i) => (c.visible = i < shown));
    this.cabinet.light(shown);
    this.root.dataset.cardsInPost = String(shown);
    // A card that lands only to go straight on a waiting job adds nothing to the post, so it is not
    // called a landing. On Play no job waits for a card, so there every landing still counts, as before.
    const grew = shown > this.inPost;
    this.inPost = shown;
    this.opts.onCardsShown?.(shown, landed && grew);
    this.needsRender = true;
  }

  /** The post's slot a card leaves from or lands in, in world space: the first one past the cards standing there. */
  private postSlot(): THREE.Vector3 {
    const cabinet = this.cabinet!;
    const index = Math.max(0, Math.min(this.setup.releaseSlots - 1, this.standing(this.postCardBox())));
    cabinet.group.updateMatrixWorld();
    return cabinet.group.localToWorld(cabinet.slot(index).clone());
  }

  /** True for the kanban floors, whose cards travel between a station's box and its jobs. */
  private get kanban(): boolean {
    return !this.setup.cardLane && this.setup.releaseSlots > 0;
  }

  /** The box whose cards wait in the post: raw cards under 1 card, Station 1's move cards under 2 card. */
  postCardBox(): string {
    return this.setup.releaseLook === "K0" ? "box.K.0" : this.setup.releaseLook === "M" ? "box.M.1" : "box.C.0";
  }

  /**
   * Cards the engine already counts free in a box that are not standing in it yet: in the air on
   * their way to it, less those already promised to a job waiting for its card. A screen takes these
   * off its count, so the number is the cards standing there and goes up as each card lands.
   */
  cardsComing(box: string): number {
    return this.inAir(box) - (this.owed.get(box)?.length ?? 0);
  }

  /** Cards in the air on their way home to a box. */
  private inAir(box: string): number {
    return box === this.postCardBox() ? this.landing : (this.homing.get(box) ?? 0);
  }

  /** The engine's free cards in a box, or null when the board was not told them. */
  private boxFree(box: string): number | null {
    if (!this.view) return null;
    if (this.cabinet && box === this.postCardBox()) return this.view.freeCards;
    return this.view.boxes?.[box] ?? null;
  }

  /** Cards standing in a box now, as drawn. */
  private standing(box: string): number {
    return Math.max(0, (this.boxFree(box) ?? 0) - this.cardsComing(box));
  }

  /** Every box the board knows the count of, settled. */
  private settleBoxes(): void {
    const boxes = new Set([...this.owed.keys(), ...Object.keys(this.view?.boxes ?? {})]);
    if (this.cabinet) boxes.add(this.postCardBox());
    for (const box of boxes) this.settleBox(box);
  }

  /**
   * Keeps a box's cards drawn once each. When the engine has handed a job a card that is still in
   * the air on its way home, the newest job holding that kind of card waits for it with an empty
   * clip. When a card stands in the box while a job waits, it goes on that job, flying where cards fly.
   */
  private settleBox(box: string): void {
    const free = this.boxFree(box);
    if (free === null || !this.opts.liveCards) return;
    const waiting = (this.owed.get(box) ?? []).filter((id) => {
      const e = this.crates.get(id);
      return !!e && e.home === box && e.card !== null && e.shown !== e.card && !e.flying;
    });
    this.owed.set(box, waiting);
    let standing = free - this.inAir(box) + waiting.length;
    if (standing < 0) {
      const holders = [...this.crates.entries()]
        .filter(([id, e]) => e.home === box && e.card !== null && (e.shown === e.card || e.flying) && !waiting.includes(id))
        .sort((a, b) => b[0] - a[0]);
      for (const [id, e] of holders) {
        if (standing >= 0) break;
        this.dropFlight(e);
        e.token++;
        this.clipCard(e, null);
        waiting.push(id);
        standing++;
      }
      waiting.sort((a, b) => a - b);
    }
    while (standing > 0 && waiting.length > 0) {
      // Taken off the waiting list first, so the card leaves from the slot it stood in.
      const id = waiting.shift()!;
      const e = this.crates.get(id)!;
      if (this.cardsFly) this.hopOn(id, e, box);
      else {
        e.token++;
        this.cardOn(e);
      }
      standing--;
    }
    if (waiting.length === 0) this.owed.delete(box);
  }

  /** Takes a card out of the air that was flying to a crate, and says where it was. */
  private dropFlight(entry: CrateEntry): THREE.Vector3 {
    const card = entry.flying;
    if (!card) return this.cardSpot(entry.obj);
    entry.flying = null;
    entry.token++;
    this.tweens = this.tweens.filter((t) => t.obj !== card);
    this.flights.remove(card);
    return card.position.clone();
  }

  /** A card is home in its box, so the screen counts it free, or it goes straight on a job waiting for it. */
  private cardHome(home: string): void {
    this.countHoming(home, -1);
    this.settleBox(home);
    if (home === this.postCardBox()) this.drawCards(true);
    this.opts.onCardHome?.(home);
    this.markMotion();
    this.needsRender = true;
  }

  private countHoming(home: string | null, change: number): void {
    if (!home) return;
    if (home === this.postCardBox()) this.landing = Math.max(0, this.landing + change);
    else {
      const n = Math.max(0, (this.homing.get(home) ?? 0) + change);
      if (n === 0) this.homing.delete(home);
      else this.homing.set(home, n);
    }
  }

  /** Puts a card in a crate's clip, or empties it, keeping the crate itself so its move goes on. */
  private clipCard(entry: { obj: THREE.Group; shown: CardLook | null }, look: CardLook | null): void {
    const old = entry.obj.getObjectByName("card");
    if (old) entry.obj.remove(old);
    if (look) {
      const holder = crate(this.palette, look).getObjectByName("card");
      if (holder) entry.obj.add(holder);
    }
    entry.shown = look;
    this.needsRender = true;
  }

  /** Where the card in a crate's clip stands now. */
  private cardSpot(obj: THREE.Object3D): THREE.Vector3 {
    return obj.position.clone().add(CARD_ON_CRATE);
  }

  /** A box's place on the floor: a slot in the post, or the tray under a station's name. */
  private homeSpot(home: string | null): THREE.Vector3 {
    // Either way it is the first slot past the cards standing there: the one a leaving card just
    // emptied, or the one a card coming home fills.
    if (home && home === this.postCardBox() && this.cabinet && this.view) return this.postSlot();
    const k = Number(home?.split(".")[2] ?? 1) || 1;
    const m = LAYOUT.machine[k] ?? LAYOUT.machine[1]!;
    return new THREE.Vector3(m.x, 0.3, m.z + 3.6);
  }

  /** A card in the air, the size and lean it has in a crate's clip. A kanban card stands larger there. */
  private flyingCard(look: CardLook, at: THREE.Vector3): THREE.Group {
    const card = cardTag(this.palette, look);
    card.scale.setScalar(look === "C" ? 1 : 1.3);
    card.rotation.set(-0.42, -0.26, 0);
    card.position.copy(at);
    this.flights.add(card);
    return card;
  }

  /** A card comes off a job and flies home. counted is true when it was already counted as on its way. */
  private flyCardOff(from: THREE.Vector3, look: CardLook, home: string | null, counted = false): void {
    if (!home) return;
    if (!counted) this.countHoming(home, 1);
    const to = this.homeSpot(home);
    const card = this.flyingCard(look, from);
    const post = home === this.postCardBox() && this.cabinet && this.cabinet.scale < 1 ? this.cabinet.scale : null;
    this.tween(card, [from, to], CARD_MS, 1.4, {
      gentle: true,
      // Down to a small post's card size as it comes in to land.
      size: post !== null ? resize(card.scale.x, post, 0.6, 1) : undefined,
      done: () => {
        this.flights.remove(card);
        this.cardHome(home);
      },
    });
  }

  /** A card leaves its owner's box and flies onto a job, which holds it in its clip once it lands. */
  private flyCardOn(id: number, look: CardLook, home: string | null, at: THREE.Vector3): void {
    const entry = this.crates.get(id);
    if (!entry) return;
    const token = ++entry.token;
    const from = this.homeSpot(home);
    const card = this.flyingCard(look, from);
    const post = home === this.postCardBox() && this.cabinet && this.cabinet.scale < 1 ? this.cabinet.scale : null;
    entry.flying = card;
    this.tween(card, [from, at.clone().add(CARD_ON_CRATE)], CARD_MS, 1.4, {
      gentle: true,
      // Up from a small post's card size as it takes off.
      size: post !== null ? resize(post, card.scale.x, 0, 0.4) : undefined,
      done: () => {
        this.flights.remove(card);
        if (entry.flying === card) entry.flying = null;
        if (this.crates.get(id) === entry && entry.token === token && entry.card === look) this.clipCard(entry, look);
        this.markMotion();
      },
    });
  }

  /** A short shake of the card post: it has no card to give. */
  shakePost(): void {
    if (!this.cabinet || this.instant) return;
    this.shakes = startShake(this.shakes, { obj: this.cabinet.group, kind: "wobble", rest: LAYOUT.cabinet.x, t0: performance.now() });
    this.needsRender = true;
    this.root.dataset.animating = "true";
  }

  /** Which targets the player may click now. Hover outlines and the pointer cursor follow it. */
  setActionable(keys: string[]): void {
    this.actionable = new Set(keys);
    this.updateHoverOutline();
  }

  /** Check round's marking: an outline on the zone that went wrong, in red, or still to do, in amber. */
  setFocus(focus: { zone: string; tone: "wrong" | "todo" } | null): void {
    this.focus = focus;
    this.updateHoverOutline();
    this.updateFocusRing();
  }

  /** Where a zone stands on the floor, for the lite board's focus ring. */
  private zoneSpot(zone: string): THREE.Vector3 | null {
    const [kind, kText] = zone.split(".");
    const k = Number(kText);
    if (kind === "machine" && LAYOUT.machine[k]) return LAYOUT.machine[k]!.clone().add(new THREE.Vector3(0, 0, 0.3));
    if (kind === "inbound" && LAYOUT.rack[k]) return LAYOUT.rack[k]!.clone().add(new THREE.Vector3(0, 0, 0.6));
    if (kind === "outbound" && k < 3 && this.setup.outboundPiles) return outboundSpot(k);
    if (kind === "outbound" || zone === "shipped") return LAYOUT.conveyor.clone().add(new THREE.Vector3(1.6, 0, 0));
    if (kind === "box") {
      const own = Number(zone.split(".")[2]);
      if (this.cabinet && (own === 0 || zone === "box.M.1" || zone === "box.C.0")) return LAYOUT.cabinet.clone().add(new THREE.Vector3(0, 0, 1.4));
      return LAYOUT.machine[own]?.clone() ?? null;
    }
    return null;
  }

  private updateFocusRing(): void {
    if (!this.focusRing) return;
    const at = this.focus ? this.zoneSpot(this.focus.zone) : null;
    this.focusRing.visible = !!at;
    if (at) {
      this.focusRing.position.set(at.x, 0.03, at.z);
      (this.focusRing.material as THREE.MeshBasicMaterial).color.set(this.focus!.tone === "wrong" ? 0xff6b5e : 0xffc23a);
    }
    this.needsRender = true;
  }

  private zoneObjects(zone: string): THREE.Object3D[] {
    const [kind, kText] = zone.split(".");
    const k = Number(kText);
    if (kind === "machine") return this.targets.get(`machine.${k}`) ?? [];
    if (kind === "inbound") return this.targets.get(`pile.${k}`) ?? [];
    if (kind === "outbound" && k < 3) return this.targets.get(`fetch.${k + 1}`) ?? [];
    if (kind === "outbound" || zone === "shipped") return this.targets.get("ship.3") ?? [];
    if (kind === "box") {
      // The post holds the release loop's cards. A station's own box sits in front of its machine.
      const own = Number(zone.split(".")[2]);
      if (this.cabinet && (own === 0 || zone === "box.M.1" || zone === "box.C.0")) return [this.cabinet.group];
      return this.targets.get(`machine.${own}`) ?? [];
    }
    return [];
  }

  private updateHoverOutline(): void {
    if (!this.hoverOutline) return;
    if (this.focus) {
      const color = this.focus.tone === "wrong" ? 0xff6b5e : 0xffc23a;
      this.hoverOutline.visibleEdgeColor.set(color);
      this.hoverOutline.hiddenEdgeColor.set(color).multiplyScalar(0.4);
      this.hoverOutline.edgeStrength = 6;
      this.hoverOutline.selectedObjects = this.zoneObjects(this.focus.zone);
    } else {
      this.hoverOutline.visibleEdgeColor.set(this.palette.name === "night" ? 0xeef1ea : 0x15191d);
      this.hoverOutline.hiddenEdgeColor.set(0x000000);
      this.hoverOutline.edgeStrength = 3;
      const key = this.hovered ? targetKey(this.hovered) : null;
      this.hoverOutline.selectedObjects = key && this.actionable.has(key) && !(this.hovered?.kind === "machine" && this.hovered.station === this.view?.active) ? (this.targets.get(key) ?? []) : [];
    }
    this.needsRender = true;
  }

  private pick(event: PointerEvent | MouseEvent): Target | null {
    return this.pickAt(event.clientX, event.clientY);
  }

  /**
   * A finger is wider than a cursor, and a phone's board is small, so a tap that lands on nothing
   * takes the nearest target within about 26 pixels: the same as a 52 pixel tap target.
   */
  private pickNear(x: number, y: number): Target | null {
    const exact = this.pickAt(x, y);
    if (exact || !this.phone) return exact;
    for (const r of [10, 18, 26]) {
      for (let i = 0; i < 12; i++) {
        const a = (i / 12) * Math.PI * 2;
        const near = this.pickAt(x + Math.cos(a) * r, y + Math.sin(a) * r);
        if (near) return near;
      }
    }
    return null;
  }

  private pickAt(x: number, y: number): Target | null {
    const rect = this.canvas.getBoundingClientRect();
    this.pointer.set(((x - rect.left) / rect.width) * 2 - 1, -((y - rect.top) / rect.height) * 2 + 1);
    this.raycaster.setFromCamera(this.pointer, this.camera);
    const hits = this.raycaster.intersectObjects(this.pickables, true);
    for (const hit of hits) {
      let o: THREE.Object3D | null = hit.object;
      while (o && !o.userData.target) o = o.parent;
      if (o) return o.userData.target as Target;
    }
    return null;
  }

  private onMove = (event: PointerEvent) => {
    const t = this.pick(event);
    const same = (t && this.hovered && targetKey(t) === targetKey(this.hovered)) || (!t && !this.hovered);
    if (same) return;
    this.hovered = t;
    this.canvas.style.cursor = t && this.actionable.has(targetKey(t)) ? "pointer" : "default";
    this.updateHoverOutline();
    this.opts.onHover?.(t);
  };

  private onLeave = () => {
    this.hovered = null;
    this.canvas.style.cursor = "default";
    this.updateHoverOutline();
    this.opts.onHover?.(null);
  };

  private onClick = (event: MouseEvent) => {
    const t = this.pickNear(event.clientX, event.clientY);
    if (t) this.opts.onPick?.(t);
    else this.opts.onMiss?.();
  };

  /** Screen position of a world point, in CSS pixels within the stage. */
  project(point: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const v = point.clone().project(this.camera);
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, visible: v.z > -1 && v.z < 1 };
  }

  /** The screen box of a station's machine, so the coach can stand clear of it. */
  machineBox(k: number): { left: number; top: number; right: number; bottom: number } {
    const m = LAYOUT.machine[k]!;
    const pts = [-2.6, 2.6].flatMap((dx) => [-1.8, 2.0].flatMap((dz) => [0, k === 1 ? 7.6 : 4.8].map((y) => this.project(new THREE.Vector3(m.x + dx, y, m.z + dz)))));
    return { left: Math.min(...pts.map((q) => q.x)), right: Math.max(...pts.map((q) => q.x)), top: Math.min(...pts.map((q) => q.y)), bottom: Math.max(...pts.map((q) => q.y)) };
  }

  /** The screen box of the card post and the raw stock in front of it, which the coach must not cover. */
  postBox(): { left: number; top: number; right: number; bottom: number } {
    const c = LAYOUT.cabinet;
    const pts = [-3, 3].flatMap((dx) => [-0.6, 3.2].flatMap((dz) => [0, 6.2].map((y) => this.project(new THREE.Vector3(c.x + dx, y, c.z + dz)))));
    return { left: Math.min(...pts.map((q) => q.x)), right: Math.max(...pts.map((q) => q.x)), top: Math.min(...pts.map((q) => q.y)), bottom: Math.max(...pts.map((q) => q.y)) };
  }

  /** CSS pixels per world unit along the line, so floor words can scale with the board. */
  unit(): number {
    const a = this.project(new THREE.Vector3(0, 0, 0));
    const b = this.project(new THREE.Vector3(1, 0, 0));
    return Math.hypot(b.x - a.x, b.y - a.y);
  }

  anchors(): Anchors {
    const out: Anchors = {};
    for (const k of [1, 2, 3]) {
      const m = LAYOUT.machine[k]!;
      const r = LAYOUT.rack[k]!;
      out[`plate.${k}`] = this.project(new THREE.Vector3(m.x, 0, m.z + 2.25));
      out[`badge.${k}`] = this.project(new THREE.Vector3(r.x, 0, r.z + RACK_FRONT + 0.45));
      out[`top.${k}`] = this.project(new THREE.Vector3(m.x, k === 1 ? 7.4 : k === 3 ? 4.6 : 4.2, m.z - 0.4));
    }
    for (const k of [1, 2, 3]) {
      const m = LAYOUT.machine[k]!;
      // A row under the station's name: its own free cards under kanban, then its take down switch.
      out[`row.${k}`] = this.project(new THREE.Vector3(m.x, 0, m.z + 3.9));
      out[`down.${k}`] = this.project(new THREE.Vector3(m.x, k === 1 ? 8.2 : 5.4, m.z));
    }
    if (this.setup.outboundPiles) for (const k of [1, 2]) out[`out.${k}`] = this.project(outboundSpot(k).add(new THREE.Vector3(0, 2.9, 0)));
    out.raw = this.project(new THREE.Vector3(LAYOUT.raw.x, 0, LAYOUT.raw.z + 1.75));
    out["top.release"] = this.project(new THREE.Vector3(LAYOUT.cabinet.x, 5.4, LAYOUT.cabinet.z));
    out.cards = this.project(new THREE.Vector3(LAYOUT.cabinet.x, 6.1, LAYOUT.cabinet.z - 0.4));
    out.shipped = this.project(new THREE.Vector3(LAYOUT.truck.x + 0.4, 5.1, LAYOUT.truck.z - 0.4));
    out["top.ship"] = this.project(new THREE.Vector3(LAYOUT.truck.x, 3.8, LAYOUT.truck.z));
    return out;
  }

  private fit(): void {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.composer?.setSize(w, h);
    const view = this.opts.view ?? "standard";
    let { scale, cx, cy } = this.aim(view, w, h, this.margins);
    if (this.span) {
      // Centred on the stretch in question, at the size that fits it in the room, but within FRAME_ZOOM
      // of the board's size in play either way, so the line around it still reads as the same line.
      const play = this.aim(view, w, h, this.steady).scale;
      const near = this.aim(view, w, h, this.margins, this.span);
      ({ cx, cy } = near);
      scale = Math.min(play * FRAME_ZOOM, Math.max(play / FRAME_ZOOM, near.scale));
    }
    this.camera.left = cx - (w / 2) * scale;
    this.camera.right = cx + (w / 2) * scale;
    this.camera.top = cy + (h / 2) * scale;
    this.camera.bottom = cy - (h / 2) * scale;
    this.camera.updateProjectionMatrix();
    this.needsRender = true;
    this.root.dispatchEvent(new Event("stagefit"));
  }

  /** Points the camera for a view and works out the scale and centre that fit the board, or a stretch of it, in the margins. */
  private aim(view: StageView, w: number, h: number, margins: Stage["margins"], span: { x0: number; x1: number } | null = null): { scale: number; cx: number; cy: number } {
    const target = new THREE.Vector3(0, 1.6, 1.2);
    const { yaw, pitch } = VIEWS[view];
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    this.camera.position.copy(target).addScaledVector(dir, 120);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(target);
    this.camera.updateMatrixWorld();
    const { x0, x1, z0, z1 } = LAYOUT.slab;
    const bounds = (
      span
        ? [
            [span.x0, -1.2, z0],
            [span.x0, -1.2, z1],
            [span.x1, -1.2, z0],
            [span.x1, -1.2, z1],
            [span.x0, 7.6, -1.2],
            [span.x1, 7.6, -1.2],
          ]
        : [
            [x0, -1.2, z0],
            [x0, -1.2, z1],
            [x1, -1.2, z0],
            [x1, -1.2, z1],
            [LAYOUT.cabinet.x, 5.8, LAYOUT.cabinet.z - 0.3],
            [LAYOUT.truck.x, 4.0, -1.4],
            [LAYOUT.machine[1]!.x, 7.6, -1.2],
          ]
    ).map(([x, y, z]) => new THREE.Vector3(x, y, z).applyMatrix4(this.camera.matrixWorldInverse));
    const xs = bounds.map((v) => v.x);
    const ys = bounds.map((v) => v.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const { top, bottom, left, right } = margins;
    const scale = Math.max((maxX - minX) / (w - left - right), (maxY - minY) / (h - top - bottom));
    // A wider right margin moves the line left, so the camera centre moves right.
    const cx = (minX + maxX) / 2 + ((right - left) / 2) * scale;
    const cy = (minY + maxY) / 2 + ((top - bottom) / 2) * scale;
    return { scale, cx, cy };
  }

  private frame(): void {
    const now = performance.now();
    const idle = !this.lite && !this.instant;
    const moving = this.tweens.length > 0 || this.shakes.length > 0;
    if (!this.needsRender && !moving && !idle) return;
    const t = idle ? (now - this.start) / 1000 : 0;
    const status = this.view?.status ?? {};
    for (const k of [1, 2, 3]) this.machines[k]?.tick(t, idle && status[k] === "working", status[k] === "down");
    (this.ring.material as THREE.MeshBasicMaterial).opacity = idle ? 0.75 + Math.sin(t * 3) * 0.25 : 1;
    if (moving) {
      const finished: Tween[] = [];
      const at = new THREE.Vector3();
      for (const tw of this.tweens) {
        // A move given a later start holds where it starts until then.
        const u = Math.min(1, Math.max(0, (now - tw.t0) / tw.dur));
        const e = tw.cruise ? cruiseEase(u, tw.cruise) : tw.gentle ? (1 - Math.cos(Math.PI * u)) / 2 : ease(u);
        // A card bound for a box aims at the slot it will fill now, which can change while it flies.
        if (tw.aim) tw.points[tw.points.length - 1] = tw.aim();
        along(tw.points, e, at);
        at.y += tw.rise ? tw.rise(e) : Math.sin(Math.PI * e) * tw.hop;
        tw.obj.position.copy(at);
        if (tw.shrink) tw.obj.scale.setScalar(u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3 * 0.8);
        if (tw.size) tw.obj.scale.setScalar(tw.size(e));
        if (u >= 1) finished.push(tw);
      }
      this.tweens = this.tweens.filter((tw) => !finished.includes(tw));
      for (const tw of finished) tw.done?.();
      this.markMotion();
      // Shakes: the post wobbles side to side, the truck settles as a crate lands in it.
      this.shakes = stepShakes(this.shakes, now, this.opts.slow ?? 1);
      this.markMotion();
    }
    if (this.composer) this.composer.render();
    else this.renderer.render(this.scene, this.camera);
    this.needsRender = false;
  }

  /** Stops the loop after one more frame, for still screenshots on a software renderer. */
  freeze(): void {
    cancelAnimationFrame(this.raf);
    this.needsRender = true;
    this.frame();
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.canvas.removeEventListener("pointermove", this.onMove);
    this.canvas.removeEventListener("pointerleave", this.onLeave);
    this.canvas.removeEventListener("click", this.onClick);
    this.renderer.dispose();
    this.canvas.remove();
  }
}
