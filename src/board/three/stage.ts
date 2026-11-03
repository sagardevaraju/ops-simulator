/**
 * The 3D stage, item 27: renderer, fixed camera, lights, the painted floor and the line itself.
 * It draws a board and never decides a rule. The HUD and every word sit in HTML over the canvas,
 * placed through project(), so text stays sharp and readable by a screen reader.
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
import { cardCabinet, cardTag, conveyor, crate, flowRack, packer, press, RACK, rackSlot, rawStock, robotArm, truck, type Machine } from "./models";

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

export type BoardView = {
  /** Jobs in each zone, in order, each with whether it carries a card. */
  zones: Record<string, boolean[]>;
  freeCards: number;
  totalCards: number;
  shipped: number;
  active: number | null;
  status: Record<number, "working" | "idle" | "down">;
};

export type Anchors = Record<string, { x: number; y: number; visible: boolean }>;

function themeNow(): "day" | "night" {
  const forced = document.documentElement.dataset.theme;
  if (forced === "dark") return "night";
  if (forced === "light") return "day";
  return matchMedia("(prefers-color-scheme: dark)").matches ? "night" : "day";
}

function floorTexture(p: Palette, size: { w: number; d: number; x0: number; z0: number }): THREE.CanvasTexture {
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
      // The border round the slab, in warm grey.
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
      // Job flow: warm grey chevrons along the walkway, pointing right, the way jobs move.
      const wz = pz(LAYOUT.walkZ);
      g.fillStyle = p.name === "night" ? p.lane : "rgba(27,34,40,0.35)";
      for (let x = LAYOUT.raw.x + 2; x < LAYOUT.truck.x; x += 1.6) chevron(px(x), wz, 1, 13);
      // The card lane: a band from the truck back to the card post, chevrons pointing left, a stencil mid way.
      const lz = pz(LAYOUT.cardLaneZ);
      const half = 0.44 * ppu;
      const x0 = px(LAYOUT.slab.x0 + 1.2);
      const x1 = px(LAYOUT.truck.x - 1.2);
      const band = (x: number, y: number, w: number, h: number) => {
        g.globalAlpha = p.name === "night" ? 0.3 : 0.2;
        g.fillStyle = p.cardLane;
        g.fillRect(x, y, w, h);
        g.globalAlpha = 1;
        g.fillRect(x, y, w, 4);
        g.fillRect(x, y + h - 4, w, 4);
      };
      band(x0, lz - half, x1 - x0, half * 2);
      const upTo = (x: number, z: number) => {
        g.globalAlpha = p.name === "night" ? 0.3 : 0.2;
        g.fillStyle = p.cardLane;
        g.fillRect(x - half, pz(z), half * 2, lz - half - pz(z));
        g.globalAlpha = 1;
        g.fillRect(x - half, pz(z), 4, lz - half - pz(z));
        g.fillRect(x + half - 4, pz(z), 4, lz - half - pz(z));
      };
      upTo(x1 - half, 1.8);
      upTo(x0 + half, LAYOUT.cabinet.z + 0.7);
      g.fillStyle = p.cardLane;
      const gap = [px(-8.5), px(-0.5)];
      for (let x = x1 - 2.2 * half; x > x0 + 3 * half; x -= 2.0 * ppu) {
        if (x > gap[0]! && x < gap[1]!) continue;
        chevron(x, lz, -1, 13);
      }
      g.font = `800 ${Math.round(half * 1.15)}px Archivo, sans-serif`;
      g.textAlign = "center";
      g.textBaseline = "middle";
      g.fillText("card return", (gap[0]! + gap[1]!) / 2, lz + 2);
    }),
  );
}

type Dimmable = { material: THREE.MeshStandardMaterial; base: THREE.Color };

export class Stage {
  readonly root: HTMLElement;
  readonly canvas: HTMLCanvasElement;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloom: UnrealBloomPass;
  private ao: GTAOPass;
  private outline: OutlinePass;
  private scene = new THREE.Scene();
  private camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 400);
  private palette: Palette;
  private world = new THREE.Group();
  private jobs = new THREE.Group();
  private machines: Record<number, Machine> = {};
  private dimmable: Record<number, Dimmable[]> = {};
  private disc!: THREE.Mesh;
  private marker = new THREE.Group();
  private view: BoardView | null = null;
  private raf = 0;
  private start = performance.now();
  private resizeObserver: ResizeObserver;
  /** Screen space margins kept clear for the HUD, in CSS pixels. */
  private margins = { top: 96, bottom: 120, left: 24, right: 24 };
  private cabinet: ReturnType<typeof cardCabinet> | null = null;
  private looseCards = new THREE.Group();
  private reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;

  constructor(root: HTMLElement) {
    this.root = root;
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
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.ao = new GTAOPass(this.scene, this.camera, 512, 512);
    this.ao.updateGtaoMaterial({ radius: 0.9, distanceExponent: 1.4, thickness: 1.2, scale: 1.1, samples: 16 });
    this.ao.blendIntensity = 0.85;
    this.composer.addPass(this.ao);
    this.outline = new OutlinePass(new THREE.Vector2(512, 512), this.scene, this.camera, []);
    this.outline.edgeStrength = 5;
    this.outline.edgeThickness = 1.2;
    this.outline.edgeGlow = 0;
    this.composer.addPass(this.outline);
    this.bloom = new UnrealBloomPass(new THREE.Vector2(256, 256), 0.5, 0.6, 0.86);
    this.composer.addPass(this.bloom);
    this.composer.addPass(new OutputPass());

    this.build();
    this.resizeObserver = new ResizeObserver(() => this.fit());
    this.resizeObserver.observe(root);
    this.fit();
    const loop = () => {
      this.raf = requestAnimationFrame(loop);
      this.frame();
    };
    this.raf = requestAnimationFrame(loop);
  }

  setMargins(m: Partial<Stage["margins"]>): void {
    this.margins = { ...this.margins, ...m };
    this.fit();
  }

  /** Rebuilds the scene in the other palette when the theme changes. */
  retheme(): void {
    const next = PALETTES[themeNow()];
    if (next === this.palette) return;
    this.palette = next;
    this.world.clear();
    this.build();
    if (this.view) this.show(this.view);
  }

  private build(): void {
    const p = this.palette;
    const pm = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pm.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = p.env;
    this.renderer.toneMappingExposure = p.exposure;
    this.bloom.strength = p.name === "night" ? 0.32 : 0;
    this.bloom.enabled = p.name === "night";
    this.bloom.threshold = p.name === "night" ? 0.92 : 0.97;
    this.outline.edgeStrength = p.name === "night" ? 2.6 : 5;
    this.outline.visibleEdgeColor.set(p.signal);
    this.outline.hiddenEdgeColor.set(p.signal).multiplyScalar(0.35);

    this.world.add(new THREE.HemisphereLight(p.hemiSky, p.hemiGround, p.hemi));
    const sun = new THREE.DirectionalLight(p.sunColor, p.sun);
    sun.position.set(-16, 34, 22);
    sun.castShadow = true;
    sun.shadow.mapSize.set(4096, 2048);
    sun.shadow.bias = -0.0003;
    sun.shadow.normalBias = 0.02;
    Object.assign(sun.shadow.camera, { left: -40, right: 40, top: 22, bottom: -22, near: 1, far: 100 });
    this.world.add(sun);

    // The floor is a raised slab, like a board game piece, with its shadow on the page behind it.
    const { x0, x1, z0, z1 } = LAYOUT.slab;
    const size = { w: x1 - x0, d: z1 - z0, x0, z0 };
    const top = new THREE.MeshStandardMaterial({ map: floorTexture(p, size), roughness: 0.78, metalness: 0.02 });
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

    // The line.
    const raw = rawStock(p);
    raw.position.copy(LAYOUT.raw);
    this.world.add(raw);
    for (const k of [1, 2, 3]) {
      const r = flowRack(p);
      r.position.copy(LAYOUT.rack[k]!);
      this.world.add(r);
    }
    const makers = { 1: press, 2: robotArm, 3: packer } as const;
    for (const k of [1, 2, 3] as const) {
      const m = makers[k](p);
      m.group.position.copy(LAYOUT.machine[k]!);
      this.world.add(m.group);
      this.machines[k] = m;
      // Each machine owns its materials, so an inactive one can be dimmed without touching the others.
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
    }
    const belt = conveyor(p, 3.6);
    belt.position.copy(LAYOUT.conveyor);
    this.world.add(belt);
    const t = truck(p);
    t.position.copy(LAYOUT.truck);
    this.world.add(t);
    this.cabinet = cardCabinet(p, 7);
    this.cabinet.group.position.copy(LAYOUT.cabinet);
    // Leaning back a little, so its slots face the camera over the raw stock in front of it.
    this.cabinet.group.rotation.x = -0.12;
    this.world.add(this.cabinet.group);

    this.jobs = new THREE.Group();
    this.looseCards = new THREE.Group();
    this.world.add(this.jobs);
    this.cabinet.group.add(this.looseCards);

    const discGeo = new THREE.RingGeometry(3.5, 3.68, 96);
    discGeo.rotateX(-Math.PI / 2);
    this.disc = new THREE.Mesh(discGeo, new THREE.MeshBasicMaterial({ color: p.signal, transparent: true, depthWrite: false, toneMapped: false }));
    this.disc.renderOrder = 1;
    this.world.add(this.disc);
    this.marker = new THREE.Group();
    const chevron = new THREE.Mesh(new THREE.ConeGeometry(0.95, 1.5, 4), new THREE.MeshStandardMaterial({ color: p.signal, emissive: p.signal, emissiveIntensity: 0.55, roughness: 0.4 }));
    chevron.rotation.x = Math.PI;
    chevron.castShadow = true;
    this.marker.add(chevron);
    this.marker.visible = false;
  }

  /** Draws a board. The view comes from the engine's state, through the caller. */
  show(view: BoardView): void {
    this.view = view;
    const p = this.palette;
    this.jobs.clear();
    const place = (zone: string, i: number): THREE.Vector3 | null => {
      const [kind, kText] = zone.split(".");
      const k = Number(kText);
      if (kind === "inbound") {
        const s = rackSlot(i);
        return s ? s.add(LAYOUT.rack[k]!) : null;
      }
      if (kind === "machine") return this.machines[k]!.bed.clone().add(LAYOUT.machine[k]!).add(new THREE.Vector3(0, i * 1.25, 0));
      if (kind === "outbound" && k === 3) return new THREE.Vector3(LAYOUT.conveyor.x + 1.0 - i * 1.4, 0.92, LAYOUT.conveyor.z);
      return null;
    };
    for (const [zone, cards] of Object.entries(view.zones)) {
      cards.forEach((card, i) => {
        const at = place(zone, i);
        if (!at) return;
        const c = crate(p, card);
        c.position.copy(at);
        this.jobs.add(c);
      });
    }
    this.looseCards.clear();
    if (this.cabinet) {
      for (let i = 0; i < view.freeCards; i++) {
        const c = cardTag(p);
        c.position.copy(this.cabinet.slot(i));
        this.looseCards.add(c);
      }
      this.cabinet.light(view.freeCards);
    }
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
      const dim = view.active !== null && view.active !== k;
      for (const d of this.dimmable[k] ?? []) d.material.color.copy(d.base).multiplyScalar(dim ? 0.72 : 1);
    }
    this.disc.visible = view.active !== null;
    this.outline.selectedObjects = view.active !== null ? [this.machines[view.active]!.group] : [];
    if (view.active !== null) {
      const m = LAYOUT.machine[view.active]!;
      this.disc.position.set(m.x, 0.02, m.z + 0.3);
      this.marker.position.set(m.x, 8.6, m.z - 0.3);
    }
  }

  /** Screen position of a world point, in CSS pixels within the stage. */
  project(point: THREE.Vector3): { x: number; y: number; visible: boolean } {
    const v = point.clone().project(this.camera);
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    return { x: ((v.x + 1) / 2) * w, y: ((1 - v.y) / 2) * h, visible: v.z > -1 && v.z < 1 };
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
    out.raw = this.project(new THREE.Vector3(LAYOUT.raw.x, 0, LAYOUT.raw.z + 1.75));
    if (this.cabinet) {
      this.cabinet.group.updateMatrixWorld();
      out.cards = this.project(this.cabinet.group.localToWorld(this.cabinet.header.clone()));
    }
    out.shipped = this.project(new THREE.Vector3(LAYOUT.truck.x, 2.3, LAYOUT.truck.z + 1.52));
    return out;
  }

  private fit(): void {
    const w = this.root.clientWidth;
    const h = this.root.clientHeight;
    if (!w || !h) return;
    this.renderer.setSize(w, h, false);
    this.composer.setSize(w, h);
    // A three quarter view from the front left, so the line rises gently to the right.
    const target = new THREE.Vector3(0, 1.6, 1.2);
    const query = new URLSearchParams(location.search);
    const yaw = Number(query.get("yaw") ?? -0.26);
    const pitch = Number(query.get("pitch") ?? 0.84);
    const dir = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch));
    this.camera.position.copy(target).addScaledVector(dir, 120);
    this.camera.up.set(0, 1, 0);
    this.camera.lookAt(target);
    this.camera.updateMatrixWorld();
    // Fit the whole line, truck included, between the HUD margins.
    const { x0, x1, z0, z1 } = LAYOUT.slab;
    const bounds = [
      [x0, -1.2, z0],
      [x0, -1.2, z1],
      [x1, -1.2, z0],
      [x1, -1.2, z1],
      [LAYOUT.cabinet.x, 5.8, LAYOUT.cabinet.z - 0.3],
      [LAYOUT.truck.x, 4.0, -1.4],
      [LAYOUT.machine[1]!.x, 7.6, -1.2],
    ].map(([x, y, z]) => new THREE.Vector3(x, y, z).applyMatrix4(this.camera.matrixWorldInverse));
    const xs = bounds.map((v) => v.x);
    const ys = bounds.map((v) => v.y);
    const minX = Math.min(...xs);
    const maxX = Math.max(...xs);
    const minY = Math.min(...ys);
    const maxY = Math.max(...ys);
    const { top, bottom, left, right } = this.margins;
    const scale = Math.max((maxX - minX) / (w - left - right), (maxY - minY) / (h - top - bottom));
    const cx = (minX + maxX) / 2 - ((right - left) / 2) * scale;
    const cy = (minY + maxY) / 2 + ((top - bottom) / 2) * scale;
    this.camera.left = cx - (w / 2) * scale;
    this.camera.right = cx + (w / 2) * scale;
    this.camera.top = cy + (h / 2) * scale;
    this.camera.bottom = cy - (h / 2) * scale;
    this.camera.updateProjectionMatrix();
    this.root.dispatchEvent(new Event("stagefit"));
  }

  private frame(): void {
    const t = this.reduced ? 0 : (performance.now() - this.start) / 1000;
    const status = this.view?.status ?? {};
    for (const k of [1, 2, 3]) this.machines[k]?.tick(t, status[k] === "working", status[k] === "down");
    if (this.disc) (this.disc.material as THREE.MeshBasicMaterial).opacity = this.reduced ? 1 : 0.75 + Math.sin(t * 3) * 0.25;
    if (this.view?.active) {
      const m = LAYOUT.machine[this.view.active]!;
      this.marker.position.y = 8.6 + (this.reduced ? 0 : Math.sin(t * 3.2) * 0.35);
      this.marker.position.x = m.x;
    }
    this.marker.rotation.y = this.reduced ? Math.PI / 4 : t * 0.8;
    this.composer.render();
  }

  /** Stops the loop after one more frame, for still screenshots on a software renderer. */
  freeze(): void {
    cancelAnimationFrame(this.raf);
    this.frame();
  }

  destroy(): void {
    cancelAnimationFrame(this.raf);
    this.resizeObserver.disconnect();
    this.renderer.dispose();
  }
}
