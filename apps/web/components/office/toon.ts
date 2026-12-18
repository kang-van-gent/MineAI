import { ART_TOKENS } from "@aicos/contracts";
import * as THREE from "three";

export const INK = ART_TOKENS.outline;

/** Token name or #hex → #hex (unknown tokens fall back to a loud magenta so missing data is visible). */
export function color(c: string): string {
  if (c.startsWith("#")) return c;
  return (ART_TOKENS as Record<string, string>)[c] ?? "#FF00FF";
}

let ramp: THREE.DataTexture | null = null;
/** Three-step cel ramp: shadow, mid, lit. Shared by every toon material. */
export function toonRamp(): THREE.DataTexture {
  if (ramp) return ramp;
  const data = new Uint8Array([150, 205, 255]);
  ramp = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  ramp.minFilter = THREE.NearestFilter;
  ramp.magFilter = THREE.NearestFilter;
  ramp.generateMipmaps = false;
  ramp.needsUpdate = true;
  return ramp;
}

const toonCache = new Map<string, THREE.MeshToonMaterial>();
const glowCache = new Map<string, THREE.MeshBasicMaterial>();

/** Shared materials keyed by color: hundreds of parts, a handful of materials. */
export function toonMaterial(c: string): THREE.MeshToonMaterial {
  const hex = color(c);
  let m = toonCache.get(hex);
  if (!m) {
    m = new THREE.MeshToonMaterial({ color: hex, gradientMap: toonRamp() });
    toonCache.set(hex, m);
  }
  return m;
}

export function glowMaterial(c: string): THREE.MeshBasicMaterial {
  const hex = color(c);
  let m = glowCache.get(hex);
  if (!m) {
    m = new THREE.MeshBasicMaterial({ color: hex, toneMapped: false });
    glowCache.set(hex, m);
  }
  return m;
}

const geoCache = new Map<string, THREE.BufferGeometry>();
export function partGeometry(shape: string, size: [number, number, number]): THREE.BufferGeometry {
  const key = `${shape}:${size.join(",")}`;
  let g = geoCache.get(key);
  if (!g) {
    if (shape === "box") g = new THREE.BoxGeometry(size[0], size[1], size[2]);
    else if (shape === "cylinder") g = new THREE.CylinderGeometry(size[0], size[2], size[1], 24);
    else if (shape === "cone") g = new THREE.CylinderGeometry(0, size[2], size[1], 24);
    else g = new THREE.SphereGeometry(1, 20, 14); // scaled by size on the mesh
    geoCache.set(key, g);
  }
  return g;
}

/** Deterministic small RNG for decorative variation (never for business state). */
export function seeded(seed: string) {
  let h = 1779033703 ^ seed.length;
  for (let i = 0; i < seed.length; i++) {
    h = Math.imul(h ^ seed.charCodeAt(i), 3432918353);
    h = (h << 13) | (h >>> 19);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
