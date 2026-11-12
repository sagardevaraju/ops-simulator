/**
 * The 3D board's materials, shapes and painted textures, from the design system's floor materials
 * (docs/design_system.md, "Floor materials" and "The factory floor"). Every model is built in code,
 * so no art files are added. Two palettes, the day shift and the night shift, follow the tokens.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/addons/geometries/RoundedBoxGeometry.js";

export type Palette = {
  name: "day" | "night";
  sky: string;
  floor: string;
  floorSpeck: string;
  floorSeam: string;
  wall: number;
  wallTrim: number;
  window: number;
  windowGlow: number;
  steel: number;
  steelLight: number;
  steelDark: number;
  char: number;
  crate: number;
  crateTop: number;
  crateBand: number;
  card: string;
  cardInk: string;
  signal: number;
  hazardDark: string;
  lane: string;
  cardLane: string;
  pallet: number;
  rubber: number;
  glass: number;
  truck: number;
  truckStripe: number;
  hemiSky: number;
  hemiGround: number;
  hemi: number;
  sun: number;
  sunColor: number;
  env: number;
  exposure: number;
  lampOff: number;
  lampHousing: number;
};

/** Values follow src/ui/styles.css, tuned for lit 3D rather than flat fills. */
export const PALETTES: Record<"day" | "night", Palette> = {
  day: {
    name: "day",
    sky: "#d9ded7",
    floor: "#d6d1c5",
    floorSpeck: "rgba(90,80,60,0.03)",
    floorSeam: "rgba(90,84,70,0.14)",
    wall: 0xb3b8b0,
    wallTrim: 0x7f8a90,
    window: 0xb7cfd8,
    windowGlow: 0.12,
    steel: 0x4f5b65,
    steelLight: 0x86929b,
    steelDark: 0x333d45,
    char: 0x2b343c,
    crate: 0xc8955a,
    crateTop: 0xdcb27c,
    crateBand: 0x8a5f2e,
    card: "#2f6fd6",
    cardInk: "#f4f7fb",
    signal: 0xf5c518,
    hazardDark: "#15191d",
    lane: "#b3ab9b",
    cardLane: "#2f6fd6",
    pallet: 0x9b7448,
    rubber: 0x1b2024,
    glass: 0x243a46,
    truck: 0xeef1ea,
    truckStripe: 0x2f6fd6,
    hemiSky: 0xdfe8ff,
    hemiGround: 0x6f6a60,
    hemi: 0.8,
    sun: 2.6,
    sunColor: 0xfff1dc,
    env: 0.35,
    exposure: 0.9,
    lampOff: 0x7d8992,
    lampHousing: 0x2b343c,
  },
  night: {
    name: "night",
    sky: "#0d1319",
    floor: "#1c2731",
    floorSpeck: "rgba(200,220,235,0.02)",
    floorSeam: "rgba(0,0,0,0.35)",
    wall: 0x17212a,
    wallTrim: 0x2a3743,
    window: 0x1e3550,
    windowGlow: 0.55,
    steel: 0x5f6c78,
    steelLight: 0x8f9ba5,
    steelDark: 0x3d4955,
    char: 0x222b33,
    crate: 0xd7a164,
    crateTop: 0xe8bd84,
    crateBand: 0x8f6532,
    card: "#5b95f0",
    cardInk: "#f4f7fb",
    signal: 0xffd23f,
    hazardDark: "#15191d",
    lane: "#46525c",
    cardLane: "#5b95f0",
    pallet: 0x7d5e3a,
    rubber: 0x101418,
    glass: 0x12212b,
    truck: 0xc9d0d6,
    truckStripe: 0x5b95f0,
    hemiSky: 0x9fb6d6,
    hemiGround: 0x101820,
    hemi: 0.55,
    sun: 1.5,
    sunColor: 0xc9dcff,
    env: 0.3,
    exposure: 1.05,
    lampOff: 0x56626c,
    lampHousing: 0x3a4650,
  },
};

/** The kit's own geometry, materials and textures, made once and shared by every board. A rebuilt board must not free them. */
const shared = new WeakSet<object>();

/** Marks a geometry, material or texture as shared by every board, so a rebuilt board keeps it. */
export function keep<T extends object>(x: T): T {
  shared.add(x);
  return x;
}

/** True for a geometry, material or texture every board shares. */
export function kept(x: object): boolean {
  return shared.has(x);
}

const materials = new Map<string, THREE.MeshStandardMaterial>();

export function mat(color: number, opts: THREE.MeshStandardMaterialParameters = {}): THREE.MeshStandardMaterial {
  const key = `${color}:${JSON.stringify(opts)}`;
  let m = materials.get(key);
  if (!m) {
    m = keep(new THREE.MeshStandardMaterial({ color, roughness: 0.6, metalness: 0.12, ...opts }));
    materials.set(key, m);
  }
  return m;
}

export const metal = (color: number) => mat(color, { metalness: 0.7, roughness: 0.34 });

const geometries = new Map<string, THREE.BufferGeometry>();

export function box(w: number, h: number, d: number, r = 0.08): THREE.BufferGeometry {
  const key = `b${w},${h},${d},${r}`;
  let g = geometries.get(key);
  if (!g) {
    g = keep(new RoundedBoxGeometry(w, h, d, 3, Math.min(r, Math.min(w, h, d) * 0.45)));
    geometries.set(key, g);
  }
  return g;
}

export function cyl(top: number, bottom: number, h: number, segments = 24): THREE.BufferGeometry {
  const key = `c${top},${bottom},${h},${segments}`;
  let g = geometries.get(key);
  if (!g) {
    g = keep(new THREE.CylinderGeometry(top, bottom, h, segments));
    geometries.set(key, g);
  }
  return g;
}

export function mesh(geometry: THREE.BufferGeometry, material: THREE.Material, x = 0, y = 0, z = 0, parent?: THREE.Object3D): THREE.Mesh {
  const m = new THREE.Mesh(geometry, material);
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent?.add(m);
  return m;
}

/** A rounded box, placed by its centre. */
export function block(parent: THREE.Object3D, w: number, h: number, d: number, color: number | THREE.Material, x: number, y: number, z: number, r = 0.08): THREE.Mesh {
  return mesh(box(w, h, d, r), typeof color === "number" ? mat(color) : color, x, y, z, parent);
}

export function canvas(w: number, h: number, paint: (g: CanvasRenderingContext2D, w: number, h: number) => void): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  paint(c.getContext("2d")!, w, h);
  return c;
}

export function texture(c: HTMLCanvasElement, anisotropy = 8): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  return t;
}

/** The hazard stripe at a machine's base: the only yellow on a machine, so yellow keeps meaning signal. */
export function hazardPlane(w: number, h: number, p: Palette, muted = true): THREE.Mesh {
  const t = texture(
    canvas(512, 64, (g, W, H) => {
      // Muted on machines, so the scene's one loud yellow stays on the active station.
      g.fillStyle = muted ? (p.name === "night" ? "#7c7558" : "#a39a72") : "#f5c518";
      g.fillRect(0, 0, W, H);
      g.fillStyle = muted ? "#2b343c" : p.hazardDark;
      for (let i = -2; i < 16; i++) {
        g.beginPath();
        g.moveTo(i * 40, H);
        g.lineTo(i * 40 + 20, H);
        g.lineTo(i * 40 + 60, 0);
        g.lineTo(i * 40 + 40, 0);
        g.fill();
      }
    }),
  );
  t.wrapS = THREE.RepeatWrapping;
  t.repeat.set(w / 4, 1);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshStandardMaterial({ map: t, roughness: 0.55 }));
  m.receiveShadow = true;
  return m;
}

/** The blue card stock: a punched hole and a white stripe, as in the showcase. */
export function cardTexture(p: Palette): THREE.CanvasTexture {
  return texture(
    canvas(128, 176, (g, W, H) => {
      g.fillStyle = p.card;
      g.beginPath();
      g.roundRect(0, 0, W, H, 14);
      g.fill();
      g.fillStyle = "rgba(255,255,255,0.18)";
      g.fillRect(0, 0, W, 10);
      g.fillStyle = p.cardInk;
      g.beginPath();
      g.arc(W / 2, 30, 11, 0, Math.PI * 2);
      g.fill();
      g.fillRect(20, 78, W - 40, 16);
      g.globalAlpha = 0.7;
      g.fillRect(20, 112, W - 64, 10);
      g.fillRect(20, 134, W - 84, 10);
    }),
  );
}
