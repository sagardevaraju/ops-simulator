/**
 * Procedural models for the 3D board, item 28: the press, robot arm and packer, Andon lamp stacks,
 * low flow racks, kraft crates carrying a standing blue card, the raw stock pallet, the outbound
 * conveyor, the truck and the free card cabinet. Adapted from prototype/factory_floor_threejs.html
 * and restyled to the design system. Signal yellow is kept off the scene: it marks only the active
 * station, and that marking lives in stage.ts.
 */
import * as THREE from "three";
import { block, box, canvas, cyl, hazardPlane, keep, mat, mesh, metal, texture, type Palette } from "./kit";

export const CRATE = 1.15;
/** Rows of five, each row behind one step back and half a crate up, so no row hides more than its bottom fifth. */
export const RACK = { slots: 5, tiers: 3, slotStep: 1.3, tierDepth: 1.45, tierRise: 0.44, deckHeight: 0.42 };
export const RACK_WIDTH = RACK.slots * RACK.slotStep + 0.3;

// ---------- Machines ----------

export type Machine = {
  group: THREE.Group;
  /** Where a job in the machine sits, in the machine's own space. */
  bed: THREE.Vector3;
  lamps: { run: THREE.MeshStandardMaterial; amber: THREE.MeshStandardMaterial; down: THREE.MeshStandardMaterial };
  tick(t: number, working: boolean, down: boolean): void;
};

function base(g: THREE.Group, p: Palette, width = 4.4, depth = 3.3): void {
  block(g, width, 0.62, depth, p.char, 0, 0.31, 0, 0.1);
  block(g, width - 0.2, 0.1, depth - 0.2, p.steelDark, 0, 0.66, 0, 0.04);
  const stripe = hazardPlane(width - 0.02, 0.12, p);
  stripe.position.set(0, 0.42, depth / 2 + 0.01);
  g.add(stripe);
}

function lampStack(parent: THREE.Object3D, p: Palette, x: number, y: number, z: number): Machine["lamps"] {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  mesh(cyl(0.07, 0.07, 0.6, 12), metal(p.steelDark), 0, 0.3, 0, g);
  mesh(cyl(0.22, 0.24, 0.12, 20), mat(p.lampHousing), 0, 0.62, 0, g);
  const make = (color: number, i: number) => {
    const m = new THREE.MeshStandardMaterial({ color: p.lampOff, emissive: color, emissiveIntensity: 0, roughness: 0.3, metalness: 0.05 });
    mesh(cyl(0.21, 0.21, 0.32, 20), m, 0, 0.86 + i * 0.34, 0, g);
    return m;
  };
  // Position as well as colour: green at the bottom, amber in the middle, red at the top.
  const run = make(0x3ad46f, 0);
  const amber = make(0xffc23a, 1);
  const down = make(0xff6b5e, 2);
  mesh(cyl(0.17, 0.22, 0.1, 20), mat(p.lampHousing), 0, 1.9, 0, g);
  g.traverse((o) => (o.castShadow = false));
  parent.add(g);
  return { run, amber, down };
}

/** A small operator panel with a lit screen and three buttons. */
function controlPanel(parent: THREE.Object3D, p: Palette, x: number, y: number, z: number): void {
  const g = new THREE.Group();
  g.position.set(x, y, z);
  block(g, 0.12, 1.2, 0.12, p.char, 0, -0.75, 0, 0.02);
  block(g, 0.7, 0.86, 0.22, p.char, 0, 0, 0, 0.05);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(0.52, 0.32), new THREE.MeshStandardMaterial({ color: 0x0f2a24, emissive: 0x7fe0b8, emissiveIntensity: p.name === "night" ? 0.9 : 0.5, roughness: 0.3 }));
  screen.position.set(0, 0.16, 0.115);
  g.add(screen);
  for (const [bx, color] of [
    [-0.18, 0x3ad46f],
    [0, 0xffc23a],
    [0.18, 0xff6b5e],
  ] as const) {
    mesh(cyl(0.055, 0.055, 0.05, 12), mat(color, { roughness: 0.4 }), bx, -0.22, 0.12, g).rotation.x = Math.PI / 2;
  }
  g.traverse((o) => (o.castShadow = false));
  parent.add(g);
}

/** Station 1: a tall gantry press with a heavy ram. */
export function press(p: Palette): Machine {
  const g = new THREE.Group();
  base(g, p);
  for (const x of [-1.85, 1.85]) {
    block(g, 0.62, 5.4, 0.9, p.steel, x, 3.3, -0.5, 0.12);
    block(g, 0.2, 4.6, 0.5, p.steelDark, x + (x < 0 ? 0.36 : -0.36), 3.1, -0.5, 0.04);
  }
  block(g, 4.5, 1.0, 1.3, p.steel, 0, 6.1, -0.5, 0.18);
  block(g, 4.56, 0.12, 1.36, p.steelLight, 0, 5.56, -0.5, 0.05);
  block(g, 2.2, 0.5, 1.1, p.steelDark, 0, 6.8, -0.5, 0.14);
  const ram = new THREE.Group();
  ram.position.set(0, 4.2, -0.2);
  g.add(ram);
  mesh(cyl(0.34, 0.34, 1.8, 24), metal(0xd7dcd8), 0, 0.7, 0, ram);
  block(ram, 2.4, 0.4, 1.9, p.steelDark, 0, -0.35, 0.1, 0.08);
  block(g, 2.6, 0.26, 2.2, p.steelLight, 0, 0.82, 0.1, 0.06);
  controlPanel(g, p, 2.75, 1.85, 1.2);
  const lamps = lampStack(g, p, 1.85, 6.6, -0.5);
  return {
    group: g,
    bed: new THREE.Vector3(0, 0.95, 0.15),
    lamps,
    tick(t, working) {
      ram.position.y = 3.95 + (working ? Math.abs(Math.sin(t * 2.2)) * 0.6 : 0.5);
    },
  };
}

/** Station 2: a robot arm cell on a low bed. */
export function robotArm(p: Palette): Machine {
  const g = new THREE.Group();
  base(g, p);
  block(g, 1.3, 2.6, 1.3, p.steel, 0, 1.9, -1.0, 0.14);
  const turret = new THREE.Group();
  turret.position.set(0, 3.25, -1.0);
  g.add(turret);
  mesh(cyl(0.58, 0.66, 0.36, 28), metal(p.steelDark), 0, 0, 0, turret);
  const upper = new THREE.Group();
  upper.position.set(0, 0.35, 0);
  turret.add(upper);
  mesh(cyl(0.3, 0.3, 0.72, 20), metal(p.char), 0, 0, 0, upper).rotation.z = Math.PI / 2;
  block(upper, 0.42, 2.0, 0.42, p.steelLight, 0, 0.95, 0, 0.16);
  const fore = new THREE.Group();
  fore.position.set(0, 1.9, 0);
  upper.add(fore);
  mesh(cyl(0.26, 0.26, 0.6, 18), metal(p.char), 0, 0, 0, fore).rotation.z = Math.PI / 2;
  block(fore, 0.34, 1.7, 0.34, p.steelLight, 0, -0.8, 0, 0.14);
  const wrist = new THREE.Group();
  wrist.position.set(0, -1.65, 0);
  fore.add(wrist);
  mesh(cyl(0.2, 0.24, 0.28, 18), metal(p.steelDark), 0, 0, 0, wrist);
  for (const x of [-0.22, 0.22]) block(wrist, 0.1, 0.42, 0.26, p.char, x, -0.3, 0, 0.03);
  controlPanel(g, p, 2.75, 1.85, 1.2);
  const lamps = lampStack(g, p, -1.6, 0.66, -1.1);
  return {
    group: g,
    bed: new THREE.Vector3(0, 0.71, 0.55),
    lamps,
    tick(t, working, down) {
      const a = down ? 0 : working ? 1 : 0.3;
      upper.rotation.x = 0.7 + Math.sin(t * 1.3) * 0.1 * a + (down ? 0.3 : 0);
      upper.rotation.y = Math.sin(t * 0.9) * 0.3 * a;
      fore.rotation.x = 1.45 + Math.sin(t * 1.7) * 0.14 * a + (down ? 0.4 : 0);
    },
  };
}

/** Station 3: a low, wide packer with a tape head and folding flaps. */
export function packer(p: Palette): Machine {
  const g = new THREE.Group();
  base(g, p, 4.8, 3.3);
  const rollers = new THREE.Group();
  g.add(rollers);
  for (let i = 0; i < 9; i++) mesh(cyl(0.08, 0.08, 2.6, 14), metal(p.steelLight), -1.8 + i * 0.45, 0.78, 0.25, rollers).rotation.x = Math.PI / 2;
  // A low tunnel with open sides, so the job inside stays visible.
  // Tall enough that the card standing on the job inside stays in view.
  for (const x of [-2.1, 2.1]) block(g, 0.5, 3.4, 2.9, p.steel, x, 2.35, -0.05, 0.12);
  block(g, 4.7, 0.5, 2.9, p.steel, 0, 4.25, -0.65, 0.14);
  block(g, 4.76, 0.1, 2.96, p.steelLight, 0, 3.96, -0.65, 0.04);
  const head = new THREE.Group();
  head.position.set(0, 3.6, -0.6);
  g.add(head);
  block(head, 1.6, 0.24, 1.3, p.char, 0, 0, 0, 0.06);
  mesh(cyl(0.3, 0.3, 0.32, 24), mat(0xc79b62, { roughness: 0.8 }), 0, 0.3, -0.35, head).rotation.z = Math.PI / 2;
  for (const x of [-0.95, 0.95]) {
    const flap = block(g, 0.08, 0.5, 1.2, p.steelDark, x, 3.45, -0.3, 0.03);
    flap.rotation.z = x < 0 ? 0.5 : -0.5;
  }
  controlPanel(g, p, 2.95, 1.85, 1.2);
  const lamps = lampStack(g, p, 2.1, 4.5, -1.1);
  return {
    group: g,
    bed: new THREE.Vector3(0, 0.88, 0.25),
    lamps,
    tick(t, working) {
      head.position.y = 3.5 + (working ? Math.sin(t * 2.2) * 0.15 : 0.1);
    },
  };
}

// ---------- Jobs and cards ----------

/**
 * How a card looks: CONWIP's plain blue card, a 1 card kanban card with its owner's number on it
 * ("R" for the raw loop), or a 2 card kanban production card (pink, "P") or move card (blue, "M").
 * The letter or number repeats the colour, so the two kinds read apart without colour too.
 */
export type CardLook = "C" | "P" | "M" | `K${number}`;

/** Production cards are pink, everything else is the blue card stock. */
export const PRODUCTION_PINK = "#e86fb8";

export function cardLookOf(card: { type: string; owner: number } | null): CardLook | null {
  if (!card) return null;
  if (card.type === "K") return `K${card.owner}`;
  return card.type === "P" || card.type === "M" ? card.type : "C";
}

/** The box a card goes home to, as the engine names it: "box.K.2" is Station 2's own 1 card box. */
export function cardHomeOf(card: { type: string; owner: number } | null): string | null {
  return card ? `box.${card.type}.${card.owner}` : null;
}

let made: { palette: Palette; crate: THREE.Group } | null = null;
const cardMaterials = new Map<string, THREE.MeshStandardMaterial>();

function cardMaterial(p: Palette, look: CardLook): THREE.MeshStandardMaterial {
  const key = `${p.name}.${look}`;
  const known = cardMaterials.get(key);
  if (known) return known;
  const color = look === "P" ? PRODUCTION_PINK : p.card;
  const mark = look === "C" ? null : look.startsWith("K") ? (look === "K0" ? "R" : look.slice(1)) : look;
  const t = texture(
    canvas(128, 192, (g, W, H) => {
      g.fillStyle = "#ffffff";
      g.beginPath();
      g.roundRect(0, 0, W, H, 16);
      g.fill();
      g.fillStyle = color;
      g.beginPath();
      g.roundRect(8, 8, W - 16, H - 16, 11);
      g.fill();
      g.fillStyle = "#ffffff";
      g.beginPath();
      g.arc(W / 2, 34, 11, 0, Math.PI * 2);
      g.fill();
      if (mark) {
        // A big mark, readable from the camera at the size a card stands on a crate.
        g.font = "900 96px Archivo, sans-serif";
        g.textAlign = "center";
        g.textBaseline = "middle";
        g.fillText(mark, W / 2, 124);
      } else {
        g.fillRect(26, 84, W - 52, 16);
        g.globalAlpha = 0.75;
        g.fillRect(26, 116, W - 70, 10);
        g.fillRect(26, 138, W - 86, 10);
      }
    }),
  );
  const material = keep(new THREE.MeshStandardMaterial({ map: keep(t), roughness: 0.45 }));
  cardMaterials.set(key, material);
  return material;
}

function parts(p: Palette) {
  if (made && made.palette === p) return made;
  const o = new THREE.Group();
  const s = CRATE;
  mesh(box(s, s, s, 0.07), mat(p.crate, { roughness: 0.8, metalness: 0 }), 0, s / 2, 0, o);
  const band = mat(p.crateBand, { roughness: 0.8, metalness: 0 });
  mesh(box(s + 0.03, 0.12, s + 0.03, 0.03), band, 0, 0.24, 0, o);
  mesh(box(s + 0.03, 0.12, s + 0.03, 0.03), band, 0, s - 0.24, 0, o);
  mesh(box(0.26, 0.02, s + 0.02, 0.01), mat(p.crateTop, { roughness: 0.5 }), 0, s + 0.005, 0, o);
  made = { palette: p, crate: o };
  return made;
}

/** A card: a stiff tag with a white edge. The same object stands on a job and waits in the cabinet. */
export function cardTag(p: Palette, look: CardLook = "C"): THREE.Group {
  const g = new THREE.Group();
  const face = new THREE.Mesh(box(0.8, 1.16, 0.05, 0.05), cardMaterial(p, look));
  face.castShadow = true;
  face.position.y = 0.58;
  g.add(face);
  return g;
}

/** A job: a kraft crate, with its card standing in a clip at the front when it has one. */
export function crate(p: Palette, look: CardLook | null): THREE.Group {
  const g = parts(p).crate.clone();
  if (look) {
    const holder = new THREE.Group();
    // The card stands out of the crate like a flag, leaning back toward the camera so it reads from above.
    holder.position.set(0, CRATE - 0.05, CRATE / 2 - 0.2);
    holder.rotation.y = -0.26;
    block(holder, 0.86, 0.16, 0.14, p.char, 0, 0.05, 0, 0.03);
    const tag = cardTag(p, look);
    // A kanban card carries a letter or number, so it stands a little larger to keep the mark readable.
    if (look !== "C") tag.scale.setScalar(1.3);
    tag.position.y = 0.08;
    tag.rotation.x = -0.42;
    holder.add(tag);
    holder.name = "card";
    g.add(holder);
  }
  return g;
}

/** A low steel table for a station's finished pile under 2 card kanban. */
export function outboundTable(p: Palette, width: number): THREE.Group {
  const g = new THREE.Group();
  block(g, width, 0.12, 1.6, p.name === "night" ? 0x3a4556 : p.steelLight, 0, 0.36, 0, 0.03);
  for (const x of [-width / 2 + 0.12, width / 2 - 0.12]) for (const z of [-0.65, 0.65]) block(g, 0.1, 0.36, 0.1, p.char, x, 0.18, z, 0.02);
  return g;
}

// ---------- Floor furniture ----------

/** A low flow rack: three decks, each a step back and half a crate up, with a painted slot per job. */
export function flowRack(p: Palette): THREE.Group {
  const g = new THREE.Group();
  const { tiers, tierDepth, tierRise, deckHeight, slots, slotStep } = RACK;
  const width = RACK_WIDTH;
  const footprint = texture(
    canvas(512, 96, (c, W, H) => {
      c.strokeStyle = p.name === "night" ? "rgba(255,255,255,0.35)" : "rgba(20,26,30,0.35)";
      c.setLineDash([12, 9]);
      c.lineWidth = 4;
      const w = W / slots;
      for (let i = 0; i < slots; i++) {
        c.beginPath();
        c.roundRect(i * w + 8, 8, w - 16, H - 16, 8);
        c.stroke();
      }
    }),
  );
  for (let t = 0; t < tiers; t++) {
    const top = deckHeight + t * tierRise;
    const z = (1 - t) * tierDepth;
    block(g, width, 0.12, tierDepth - 0.08, p.name === "night" ? 0x3a4556 : p.steelLight, 0, top - 0.06, z, 0.03);
    const marks = new THREE.Mesh(new THREE.PlaneGeometry(slots * slotStep, tierDepth - 0.2), new THREE.MeshBasicMaterial({ map: footprint, transparent: true, depthWrite: false }));
    marks.rotation.x = -Math.PI / 2;
    marks.position.set(0, top + 0.002, z);
    g.add(marks);
    for (const x of [-width / 2 + 0.08, width / 2 - 0.08]) block(g, 0.12, top, 0.12, p.char, x, top / 2, z + tierDepth / 2 - 0.12, 0.02);
    block(g, width, 0.1, 0.08, p.steelDark, 0, top - 0.12, z + tierDepth / 2 - 0.05, 0.02);
  }
  for (const x of [-width / 2 - 0.02, width / 2 + 0.02]) {
    block(g, 0.08, 0.12, tiers * tierDepth, p.steel, x, deckHeight + tierRise - 0.1, 0, 0.02).rotation.x = Math.atan2(tierRise, tierDepth);
  }
  return g;
}

/**
 * Where slot i of a rack holds its crate, front row first and right aligned toward the machine. A
 * rack given two layers stacks crates past its slots on top of the first layer, back row first, so
 * the stack hides as little as it can and every job in a long queue is still drawn.
 *
 * In snake order every other row runs the other way, so the queue winds through the rack like a
 * line of people: a crate moving up one place steps along its row, or at a row's end steps straight
 * into the row ahead or down a layer, and never cuts across a row of other crates.
 */
export function rackSlot(i: number, layers = 1, snake = false): THREE.Vector3 | null {
  const { slots, tiers, slotStep, tierDepth, tierRise, deckHeight } = RACK;
  const perLayer = slots * tiers;
  if (i >= perLayer * layers) return null;
  const layer = Math.floor(i / perLayer);
  const row = Math.floor((i % perLayer) / slots);
  const tier = layer === 0 ? row : tiers - 1 - row;
  const slot = snake && rackRow(i) % 2 === 1 ? slots - 1 - (i % slots) : i % slots;
  return new THREE.Vector3(((slots - 1) / 2) * slotStep - slot * slotStep, deckHeight + tier * tierRise + layer * CRATE, (1 - tier) * tierDepth);
}

/** The row of a rack slot i, counted from the front of the queue through both layers. */
export function rackRow(i: number): number {
  return Math.floor(i / RACK.slots);
}

export function pallet(p: Palette, w = 3.6, d = 3.2): THREE.Group {
  const g = new THREE.Group();
  const wood = mat(p.pallet, { roughness: 0.9, metalness: 0 });
  for (const z of [-d / 2 + 0.25, 0, d / 2 - 0.25]) block(g, w, 0.16, 0.5, wood, 0, 0.08, z, 0.03);
  const n = Math.round(w / 0.56);
  for (let i = 0; i < n; i++) block(g, 0.46, 0.08, d, wood, -w / 2 + 0.28 + i * ((w - 0.56) / (n - 1)), 0.2, 0, 0.02);
  return g;
}

/** Raw stock: shrink wrapped grey bundles and a stack of sheet steel, never kraft, so it is never counted as a job. */
export function rawStock(p: Palette): THREE.Group {
  const g = pallet(p, 4.0, 2.9);
  const wrap = mat(p.name === "night" ? 0x6f7c88 : 0xa9b2b8, { roughness: 0.28, metalness: 0.05 });
  const strap = mat(p.char, { roughness: 0.6 });
  for (const [x, z, h] of [
    [-0.95, -0.55, 1.5],
    [0.95, -0.55, 1.2],
  ] as const) {
    block(g, 1.8, h, 1.5, wrap, x, 0.24 + h / 2, z, 0.14);
    for (const dx of [-0.45, 0.45]) block(g, 0.08, h + 0.02, 1.52, strap, x + dx, 0.24 + h / 2, z, 0.02);
  }
  for (let i = 0; i < 5; i++) block(g, 3.6, 0.1, 1.0, metal(i % 2 ? p.steelLight : p.steel), 0, 0.3 + i * 0.11, 0.85, 0.02);
  return g;
}

export function conveyor(p: Palette, length: number): THREE.Group {
  const g = new THREE.Group();
  for (const z of [-0.95, 0.95]) block(g, length, 0.16, 0.12, p.steelDark, 0, 0.82, z, 0.03);
  const legs = Math.max(2, Math.round(length / 1.6));
  for (let i = 0; i < legs; i++) {
    const x = -length / 2 + 0.25 + (i * (length - 0.5)) / (legs - 1);
    for (const z of [-0.95, 0.95]) block(g, 0.12, 0.76, 0.12, p.char, x, 0.38, z, 0.02);
  }
  const n = Math.floor(length / 0.3);
  const rollers = new THREE.InstancedMesh(cyl(0.09, 0.09, 1.8, 12), metal(p.steelLight), n);
  const d = new THREE.Object3D();
  for (let i = 0; i < n; i++) {
    d.position.set(-length / 2 + 0.15 + i * 0.3, 0.84, 0);
    d.rotation.x = Math.PI / 2;
    d.updateMatrix();
    rollers.setMatrixAt(i, d.matrix);
  }
  rollers.castShadow = rollers.receiveShadow = true;
  g.add(rollers);
  return g;
}

/**
 * The truck. Everything above its wheels is one group named "body", so the truck can settle on its
 * springs as a crate lands in it while its wheels stay on the floor.
 */
export function truck(p: Palette): THREE.Group {
  const g = new THREE.Group();
  const b = new THREE.Group();
  b.name = "body";
  g.add(b);
  const body = mat(p.truck, { roughness: 0.45, metalness: 0.15 });
  block(b, 4.0, 2.8, 3.0, body, 0, 2.15, 0, 0.16);
  block(b, 4.04, 0.28, 3.04, mat(p.truckStripe, { roughness: 0.4 }), 0, 1.45, 0, 0.05);
  block(b, 0.14, 2.5, 2.6, mat(p.char), -2.03, 2.2, 0, 0.03);
  const cab = mat(p.steel, { roughness: 0.35, metalness: 0.35 });
  block(b, 1.7, 2.1, 2.9, cab, 2.95, 1.7, 0, 0.3);
  block(b, 1.2, 0.9, 2.7, cab, 3.15, 2.9, 0, 0.26);
  block(b, 0.12, 0.8, 2.4, mat(p.glass, { roughness: 0.1, metalness: 0.6 }), 3.78, 2.85, 0, 0.04);
  block(b, 5.8, 0.24, 2.6, mat(p.char), 0.9, 0.7, 0, 0.04);
  for (const [x, z] of [
    [-1.2, 1.35],
    [-1.2, -1.35],
    [0.1, 1.35],
    [0.1, -1.35],
    [3.0, 1.35],
    [3.0, -1.35],
  ] as const) {
    mesh(cyl(0.52, 0.52, 0.36, 28), mat(p.rubber, { roughness: 0.9 }), x, 0.52, z, g).rotation.x = Math.PI / 2;
    mesh(cyl(0.24, 0.24, 0.38, 18), metal(p.steelLight), x, 0.52, z, g).rotation.x = Math.PI / 2;
  }
  return g;
}

/** A full size slot's step across and down the post. */
const POST_STEP = { x: 1.1, y: 1.9 };
/** The post's board is two full rows tall at any count, so its header and its count never move. */
const POST_ROWS_TALL = 2;
/** Columns of full size cards the post has room for between the slab's edge and the first shelf. */
const POST_ROOM = 5;
/** A slot's own shape, across against down, which a post of many cards keeps its cells close to. */
const SLOT_ASPECT = 0.9 / 1.3;

export type PostGrid = { perRow: number; rows: number; scale: number; stepX: number; stepY: number; width: number };

/**
 * How the post lays out its slots: rows of perRow cards at scale times full size, a step apart.
 * Up to eight cards it is two rows of full size cards, as it always was. Past eight the board keeps
 * one footprint, POST_ROOM full columns wide and two full rows tall, and the rows and columns fill
 * it, so only the card size changes. The layout that keeps the cards largest wins, and of two
 * that tie, the one whose cells are closest to a slot's own shape.
 */
export function postGrid(slots: number): PostGrid {
  if (slots <= 8) {
    const perRow = Math.max(1, Math.ceil(slots / 2));
    return { perRow, rows: POST_ROWS_TALL, scale: 1, stepX: POST_STEP.x, stepY: POST_STEP.y, width: perRow * POST_STEP.x + 0.4 };
  }
  const roomX = POST_ROOM * POST_STEP.x;
  const roomY = POST_ROWS_TALL * POST_STEP.y;
  let best: PostGrid | null = null;
  let bestShape = Infinity;
  for (let tried = 2; tried <= 8; tried++) {
    const perRow = Math.ceil(slots / tried);
    const rows = Math.ceil(slots / perRow);
    const stepX = roomX / perRow;
    const stepY = roomY / rows;
    const scale = Math.min(1, stepX / POST_STEP.x, stepY / POST_STEP.y);
    const shape = Math.abs(Math.log(stepX / stepY / SLOT_ASPECT));
    if (!best || scale > best.scale + 1e-9 || (Math.abs(scale - best.scale) <= 1e-9 && shape < bestShape)) {
      best = { perRow, rows, scale, stepX, stepY, width: roomX + 0.4 };
      bestShape = shape;
    }
  }
  return best!;
}

/** The card post at the head of the line: an upright board with a card shaped slot for each card, in rows. */
export function cardCabinet(p: Palette, slots: number): { group: THREE.Group; slot(i: number): THREE.Vector3; scale: number; width: number; header: THREE.Vector3; light(free: number): void; dispose(): void } {
  const g = new THREE.Group();
  const { perRow, rows, scale, stepX, stepY, width } = postGrid(slots);
  const height = POST_STEP.y * POST_ROWS_TALL + 0.3;
  const y0 = 0.6;
  // The rows stand in the middle of the board, so smaller cards keep an even margin above and below.
  const top = y0 + height / 2 + ((rows - 1) * stepY) / 2;
  const blue = Number.parseInt(p.card.slice(1), 16);
  for (const x of [-width / 2 + 0.2, width / 2 - 0.2]) block(g, 0.16, y0 + height + 0.3, 0.16, p.char, x, (y0 + height + 0.3) / 2, -0.12, 0.02);
  block(g, width, height, 0.14, p.steelDark, 0, y0 + height / 2, 0, 0.05);
  block(g, width + 0.08, 0.7, 0.22, mat(blue, { roughness: 0.45 }), 0, y0 + height + 0.35, 0, 0.05);
  // An empty slot is a pale card shape with a dashed blue edge, so a missing card reads as a gap.
  const outline = texture(
    canvas(80, 116, (c, W, H) => {
      c.fillStyle = p.name === "night" ? "rgba(91,149,240,0.22)" : "rgba(214,228,250,0.95)";
      c.beginPath();
      c.roundRect(4, 4, W - 8, H - 8, 9);
      c.fill();
      c.strokeStyle = p.card;
      c.setLineDash([9, 7]);
      c.lineWidth = 5;
      c.stroke();
    }),
  );
  const at = (i: number) => {
    const row = Math.floor(i / perRow);
    const col = i % perRow;
    // Every row is full but the last, and each row is centred.
    const inRow = row < Math.ceil(slots / perRow) - 1 ? perRow : slots - row * perRow;
    return new THREE.Vector3(-((inRow - 1) * stepX) / 2 + col * stepX, top - row * stepY, 0.075);
  };
  // Two looks shared by every slot: a filled slot goes dark behind its card, an empty one keeps a
  // faint glow, so "0 of 7" reads without a label.
  const look = (glow: number) => new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xffffff, emissiveIntensity: glow, roughness: 0.6, map: outline, emissiveMap: outline, transparent: true });
  const filled = look(0);
  const empty = look(p.name === "night" ? 0.55 : 0.25);
  const shape = new THREE.PlaneGeometry(0.9, 1.3);
  const marks: THREE.Mesh[] = [];
  for (let i = 0; i < slots; i++) {
    const slot = new THREE.Mesh(shape, empty);
    slot.position.copy(at(i));
    slot.scale.setScalar(scale);
    g.add(slot);
    marks.push(slot);
  }
  return {
    group: g,
    slot: (i) => at(i).add(new THREE.Vector3(0, -0.58 * scale, 0.04)),
    /** The size of a card standing in the post, against a card at full size. */
    scale,
    /** The board's width across, in world units. */
    width,
    /** The face of the blue header, in the post's own space, where its sign goes. */
    header: new THREE.Vector3(0, y0 + height + 0.35, 0.12),
    light(free) {
      marks.forEach((m, i) => (m.material = i < free ? filled : empty));
    },
    /** Frees what this post made for itself. Its blocks share the kit's geometry and materials, which stay. */
    dispose() {
      outline.dispose();
      filled.dispose();
      empty.dispose();
      shape.dispose();
    },
  };
}
