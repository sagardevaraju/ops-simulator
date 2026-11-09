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
import { canvas, mat, texture, PALETTES, type Palette } from "./kit";
import { cardCabinet, cardTag, conveyor, crate, flowRack, outboundTable, packer, press, RACK, RACK_WIDTH, rackSlot, rawStock, robotArm, truck, type CardLook, type Machine } from "./models";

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

const RACK_FRONT = RACK.tierDepth * 1.5;
const OUT_TABLE_WIDTH = 2.9;

/** Where Station k's finished pile stands under 2 card kanban: behind the left end of the next station's rack. */
function outboundSpot(k: number): THREE.Vector3 {
  const rack = LAYOUT.rack[k + 1]!;
  return new THREE.Vector3(rack.x - RACK_WIDTH / 2 + OUT_TABLE_WIDTH / 2 - 0.2, 0, -3.05);
}
/** How far Check round's framing on a phone may take the board from its size in play, either way. */
const FRAME_ZOOM = 1.5;
/** A job moving to a new zone, in milliseconds. One move at a time, then it settles. */
const MOVE_MS = 560;
const SHIFT_MS = 320;
const FLIGHT_MS = 1700;
/** A kanban card's hop between a station's tray, or the post, and a crate. */
const CARD_MS = 760;
/** Where a card's foot stands on a crate, from the crate's own origin. Matches the clip in crate(). */
const CARD_ON_CRATE = new THREE.Vector3(0, 1.18, 0.375);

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
};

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
  /** Called with the shipped count as crates reach the truck, so the number moves when the job arrives. */
  onShippedShown?(shipped: number, arrived: boolean): void;
  /** Called as a kanban card lands back in its owner's box, so the screen can count it free again. */
  onCardHome?(box: string): void;
  board?: BoardSetup;
  /**
   * The camera. "standard" is hand play's three quarter view. "side" looks at the line almost from
   * the front and a little lower, so it runs flat from left to right and fills a short, wide board.
   */
  view?: StageView;
};

export type StageView = "standard" | "side" | "portrait";

/** The camera's turn about the vertical and its tilt down onto the floor, in radians, for each view. */
const VIEWS: Record<StageView, { yaw: number; pitch: number }> = {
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
  glowMap ??= texture(
    canvas(64, 64, (g) => {
      const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
      grad.addColorStop(0, "rgba(255,255,255,1)");
      grad.addColorStop(0.25, "rgba(255,255,255,0.75)");
      grad.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, 64, 64);
    }),
  );
  return glowMap;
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
      const half = 0.44 * ppu;
      const x0 = px(LAYOUT.slab.x0 + 1.2);
      const x1 = px(LAYOUT.truck.x - 1.2);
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
      upTo(x1 - half, 1.8);
      upTo(x0 + half, LAYOUT.cabinet.z + 0.7);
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
type Tween = { obj: THREE.Object3D; points: THREE.Vector3[]; t0: number; dur: number; hop: number; shrink?: boolean; gentle?: boolean; done?: () => void };

const ease = (u: number) => (u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2);

function along(points: THREE.Vector3[], u: number, out: THREE.Vector3): THREE.Vector3 {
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
   */
  private crates = new Map<number, { obj: THREE.Group; zone: string; card: CardLook | null; home: string | null; shown: CardLook | null; token: number }>();
  /** Kanban cards in the air on their way home to a station's own box, by box. */
  private homing = new Map<string, number>();
  private setup: BoardSetup;
  private tweens: Tween[] = [];
  private landing = 0;
  private needsRender = true;
  private shownShipped = 0;
  private truckGroup: THREE.Group | null = null;
  private shakes: { obj: THREE.Object3D; t0: number; base: number }[] = [];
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

  /** Rebuilds the floor for another mode: the card post, the card lane and the finished piles. */
  configure(setup: BoardSetup): void {
    const same = JSON.stringify(setup) === JSON.stringify(this.setup);
    this.setup = setup;
    if (same) return;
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
    this.world.clear();
    this.downGlow = {};
    this.crates.clear();
    this.tweens = [];
    this.landing = 0;
    this.homing.clear();
    this.build();
    if (this.view) this.show(this.view, false);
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
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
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

    if (this.setup.releaseSlots > 0) {
      this.cabinet = cardCabinet(p, this.setup.releaseSlots);
      this.cabinet.group.position.copy(LAYOUT.cabinet);
      this.cabinet.group.rotation.x = -0.12;
      this.world.add(this.cabinet.group);
      this.tag(this.cabinet.group, { kind: "release", station: 1 });
    } else this.cabinet = null;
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
    this.looseCards = new THREE.Group();
    this.world.add(this.jobLayer, this.flights);
    if (this.cabinet) this.cabinet.group.add(this.looseCards);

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
      const s = rackSlot(i);
      return s ? s.add(LAYOUT.rack[k]!) : null;
    }
    if (kind === "machine") return this.machines[k]!.bed.clone().add(LAYOUT.machine[k]!).add(new THREE.Vector3(0, i * 1.2, 0));
    if (kind === "outbound" && k === 3) return new THREE.Vector3(LAYOUT.conveyor.x + 1.0 - i * 1.3, 0.92, LAYOUT.conveyor.z);
    // 2 card kanban's finished piles, two crates wide on a low table, then a layer up.
    if (kind === "outbound") return outboundSpot(k).add(new THREE.Vector3(-0.65 + (i % 2) * 1.3, 0.42 + Math.floor(i / 2) * 1.2, 0));
    return null;
  }

  private tween(obj: THREE.Object3D, points: THREE.Vector3[], dur: number, hop: number, extra: Partial<Tween> = {}): void {
    this.tweens = this.tweens.filter((t) => t.obj !== obj);
    this.tweens.push({ obj, points, t0: performance.now(), dur: dur * (this.opts.slow ?? 1), hop, ...extra });
  }

  /**
   * Draws a board. With animate false the board jumps, as after a rewind or a restart. With
   * cardsFly false the jobs still move but a kanban card changes in place, for rounds that come
   * faster than a card can fly: a card still in the air when its job moved on would never reach it.
   */
  show(view: BoardView, animate = true, cardsFly = true): void {
    const before = this.view;
    this.view = view;
    const p = this.palette;
    const move = animate && !this.instant && before !== null;
    if (!move) {
      // A jump, such as a rewind: cards still riding home land at once.
      this.tweens = this.tweens.filter((t) => !this.flights.children.includes(t.obj));
      this.flights.clear();
      this.landing = 0;
      this.homing.clear();
    }
    // Under kanban a card travels: home to its owner's box when it comes off a job, and out of
    // that box onto the job when it goes on.
    const fly = move && cardsFly && this.kanban;
    const seen = new Set<number>();
    for (const [zone, jobs] of Object.entries(view.zones)) {
      jobs.forEach((job, i) => {
        const at = this.place(zone, i);
        if (!at) return;
        seen.add(job.id);
        const home = job.home ?? null;
        let entry = this.crates.get(job.id);
        if (!entry) {
          const flyOn = fly && job.card !== null;
          const obj = crate(p, flyOn ? null : job.card);
          this.jobLayer.add(obj);
          entry = { obj, zone, card: job.card, home, shown: flyOn ? null : job.card, token: 0 };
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
          if (fly) {
            // The old card leaves for home from where it stands, and the new one flies on.
            if (entry.card && entry.shown === entry.card) this.flyCardOff(this.cardSpot(entry.obj), entry.card, entry.home);
            this.clipCard(entry, null);
            entry.card = job.card;
            entry.home = home;
            if (job.card) this.flyCardOn(job.id, job.card, home, at);
          } else {
            this.clipCard(entry, job.card);
            entry.card = job.card;
          }
        } else if (!move && entry.shown !== entry.card) {
          entry.token++;
          this.clipCard(entry, entry.card);
        }
        entry.home = home;
        if (entry.obj.position.distanceTo(at) > 0.001) {
          if (move) {
            const changed = entry.zone !== zone;
            this.tween(entry.obj, [entry.obj.position.clone(), at], changed ? MOVE_MS : SHIFT_MS, changed ? 1.6 : 0);
          } else {
            this.tweens = this.tweens.filter((t) => t.obj !== entry.obj);
            entry.obj.position.copy(at);
          }
        }
        entry.zone = zone;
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
      // A shipped job rides into the truck, and its card flies home: along the card lane to the post
      // under CONWIP, or back to its owner's box under kanban.
      const rear = new THREE.Vector3(LAYOUT.truck.x - 1.6, 1.0, LAYOUT.truck.z);
      const hadCard = !!entry.card && this.setup.cardLane;
      if (hadCard) this.landing++;
      const kanbanCard = fly && entry.card !== null && entry.shown === entry.card ? { look: entry.card, home: entry.home } : null;
      // Counted as on its way home from the moment it leaves, as the engine already counts it free.
      if (kanbanCard) this.countHoming(kanbanCard.home, 1);
      this.tween(entry.obj, [entry.obj.position.clone(), rear], MOVE_MS, 1.2, {
        shrink: true,
        done: () => {
          this.jobLayer.remove(entry.obj);
          this.shownShipped++;
          this.opts.onShippedShown?.(this.shownShipped, true);
          if (this.truckGroup) this.shakes.push({ obj: this.truckGroup, t0: performance.now(), base: this.truckGroup.position.y });
          if (hadCard) this.flyCardHome(new THREE.Vector3(LAYOUT.truck.x - 2.4, 1.3, LAYOUT.truck.z + 0.6));
          if (kanbanCard) this.flyCardOff(new THREE.Vector3(LAYOUT.truck.x - 2.4, 1.3, LAYOUT.truck.z + 0.6), kanbanCard.look, kanbanCard.home, true);
        },
      });
    }
    if (!move) {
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

  /** Says on the board's element whether anything is moving, and how many cards are in the air, for tests and for screens that wait. */
  private markMotion(): void {
    this.root.dataset.animating = String(this.animating);
    this.root.dataset.cardsInAir = String(this.flights.children.length);
  }

  /** Cards waiting in the post: those the engine counts free, less any still riding home. */
  private drawCards(landed = false): void {
    if (!this.cabinet || !this.view) return;
    const shown = Math.max(0, this.view.freeCards - this.landing);
    this.looseCards.clear();
    for (let i = 0; i < shown; i++) {
      const c = cardTag(this.palette, this.setup.releaseLook);
      c.position.copy(this.cabinet.slot(i));
      this.looseCards.add(c);
    }
    this.cabinet.light(shown);
    this.opts.onCardsShown?.(shown, landed);
    this.needsRender = true;
  }

  private flyCardHome(from: THREE.Vector3): void {
    if (!this.cabinet || !this.view) return;
    const card = cardTag(this.palette);
    card.position.copy(from);
    card.scale.setScalar(1.8);
    this.flights.add(card);
    const slotIndex = Math.max(0, this.view.freeCards - this.landing);
    this.cabinet.group.updateMatrixWorld();
    const slot = this.cabinet.group.localToWorld(this.cabinet.slot(slotIndex).clone());
    const lane = LAYOUT.cardLaneZ;
    const path = [
      from.clone(),
      new THREE.Vector3(LAYOUT.truck.x - 1.6, 0.35, lane),
      new THREE.Vector3(LAYOUT.slab.x0 + 2.0, 0.35, lane),
      new THREE.Vector3(LAYOUT.slab.x0 + 2.0, 0.35, LAYOUT.cabinet.z + 1.6),
      slot,
    ];
    this.tween(card, path, FLIGHT_MS, 0, {
      gentle: true,
      done: () => {
        this.flights.remove(card);
        this.landing = Math.max(0, this.landing - 1);
        this.drawCards(true);
      },
    });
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
   * Cards the engine already counts free in a box that are still in the air on their way to it.
   * A screen takes these off its count, so the number goes up as each card lands.
   */
  cardsComing(box: string): number {
    if (box === this.postCardBox()) return this.kanban ? this.landing : 0;
    return this.homing.get(box) ?? 0;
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
    if (home && home === this.postCardBox() && this.cabinet && this.view) {
      // Either way it is the first slot past the cards standing there: the one a leaving card just
      // emptied, or the one a card coming home fills.
      const free = Math.max(0, this.view.freeCards - this.landing);
      const index = Math.min(this.setup.releaseSlots - 1, free);
      this.cabinet.group.updateMatrixWorld();
      return this.cabinet.group.localToWorld(this.cabinet.slot(Math.max(0, index)).clone());
    }
    const k = Number(home?.split(".")[2] ?? 1) || 1;
    const m = LAYOUT.machine[k] ?? LAYOUT.machine[1]!;
    return new THREE.Vector3(m.x, 0.3, m.z + 3.6);
  }

  /** A kanban card in the air, the size and lean it has in a crate's clip. */
  private flyingCard(look: CardLook, at: THREE.Vector3): THREE.Group {
    const card = cardTag(this.palette, look);
    card.scale.setScalar(1.3);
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
    this.tween(card, [from, to], CARD_MS, 1.4, {
      gentle: true,
      done: () => {
        this.flights.remove(card);
        this.countHoming(home, -1);
        if (home === this.postCardBox()) this.drawCards(true);
        this.opts.onCardHome?.(home);
        this.needsRender = true;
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
    this.tween(card, [from, at.clone().add(CARD_ON_CRATE)], CARD_MS, 1.4, {
      gentle: true,
      done: () => {
        this.flights.remove(card);
        if (this.crates.get(id) === entry && entry.token === token && entry.card === look) this.clipCard(entry, look);
      },
    });
  }

  /** A short shake of the card post: it has no card to give. */
  shakePost(): void {
    if (!this.cabinet || this.instant) return;
    this.shakes.push({ obj: this.cabinet.group, t0: performance.now(), base: this.cabinet.group.position.x });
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
        const u = Math.min(1, (now - tw.t0) / tw.dur);
        const e = tw.gentle ? (1 - Math.cos(Math.PI * u)) / 2 : ease(u);
        along(tw.points, e, at);
        at.y += Math.sin(Math.PI * e) * tw.hop;
        tw.obj.position.copy(at);
        if (tw.shrink) tw.obj.scale.setScalar(u < 0.7 ? 1 : 1 - (u - 0.7) / 0.3 * 0.8);
        if (u >= 1) finished.push(tw);
      }
      this.tweens = this.tweens.filter((tw) => !finished.includes(tw));
      for (const tw of finished) tw.done?.();
      this.markMotion();
      // Shakes: the post wobbles side to side, the truck dips as a crate lands in it.
      this.shakes = this.shakes.filter((sh) => {
        const u = (now - sh.t0) / (420 * (this.opts.slow ?? 1));
        if (u >= 1) {
          if (sh.obj === this.truckGroup) sh.obj.position.y = sh.base;
          else sh.obj.position.x = sh.base;
          return false;
        }
        if (sh.obj === this.truckGroup) sh.obj.position.y = sh.base - Math.sin(Math.PI * u) * 0.18;
        else sh.obj.position.x = sh.base + Math.sin(u * Math.PI * 6) * 0.45 * (1 - u);
        return true;
      });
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
