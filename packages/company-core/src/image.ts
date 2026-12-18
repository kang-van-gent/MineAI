/**
 * Identifies an uploaded image from its bytes (magic number + header), never from the declared
 * Content-Type or file name. Only PNG, JPEG and static WebP are accepted (spec §11.2 P0);
 * SVG, GIF and animated WebP are rejected here. Pure: no decoding, no native dependencies.
 */
export interface ImageInfo {
  mime: "image/png" | "image/jpeg" | "image/webp";
  width: number;
  height: number;
  hasAlpha: boolean;
}

export type SniffResult = { ok: true; info: ImageInfo } | { ok: false; reason: string };

const PNG_SIG = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

const u32be = (b: Uint8Array, o: number) => ((b[o]! << 24) >>> 0) + (b[o + 1]! << 16) + (b[o + 2]! << 8) + b[o + 3]!;
const u16be = (b: Uint8Array, o: number) => (b[o]! << 8) + b[o + 1]!;
const u24le = (b: Uint8Array, o: number) => b[o]! + (b[o + 1]! << 8) + (b[o + 2]! << 16);
const ascii = (b: Uint8Array, o: number, n: number) => String.fromCharCode(...b.subarray(o, o + n));

function sniffPng(b: Uint8Array): SniffResult {
  if (b.length < 33 || ascii(b, 12, 4) !== "IHDR") return { ok: false, reason: "PNG header is truncated" };
  const width = u32be(b, 16);
  const height = u32be(b, 20);
  const colorType = b[25]!;
  let hasAlpha = colorType === 4 || colorType === 6;
  // Walk chunks for tRNS (palette/grey transparency); stop at IDAT.
  let o = 8;
  for (let i = 0; i < 64 && o + 8 <= b.length; i++) {
    const len = u32be(b, o);
    const type = ascii(b, o + 4, 4);
    if (type === "tRNS") hasAlpha = true;
    if (type === "IDAT" || type === "IEND") break;
    o += 12 + len;
  }
  return { ok: true, info: { mime: "image/png", width, height, hasAlpha } };
}

function sniffJpeg(b: Uint8Array): SniffResult {
  let o = 2;
  while (o + 9 < b.length) {
    if (b[o] !== 0xff) return { ok: false, reason: "JPEG marker stream is malformed" };
    const marker = b[o + 1]!;
    if (marker === 0xff) { o += 1; continue; }
    if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { o += 2; continue; }
    const len = u16be(b, o + 2);
    // SOF0..SOF15 except DHT (C4), JPG (C8), DAC (CC)
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { ok: true, info: { mime: "image/jpeg", width: u16be(b, o + 7), height: u16be(b, o + 5), hasAlpha: false } };
    }
    if (marker === 0xda) break; // start of scan before any frame header
    o += 2 + len;
  }
  return { ok: false, reason: "JPEG has no frame header" };
}

function sniffWebp(b: Uint8Array): SniffResult {
  if (b.length < 30) return { ok: false, reason: "WebP header is truncated" };
  const chunk = ascii(b, 12, 4);
  if (chunk === "VP8X") {
    const flags = b[20]!;
    if (flags & 0x02) return { ok: false, reason: "animated WebP is not supported yet (planned: P1)" };
    return { ok: true, info: { mime: "image/webp", width: u24le(b, 24) + 1, height: u24le(b, 27) + 1, hasAlpha: (flags & 0x10) !== 0 } };
  }
  if (chunk === "VP8L") {
    if (b[20] !== 0x2f) return { ok: false, reason: "WebP lossless signature missing" };
    const bits = b[21]! | (b[22]! << 8) | (b[23]! << 16) | (b[24]! << 24);
    return { ok: true, info: { mime: "image/webp", width: (bits & 0x3fff) + 1, height: ((bits >>> 14) & 0x3fff) + 1, hasAlpha: ((bits >>> 28) & 1) === 1 } };
  }
  if (chunk === "VP8 ") {
    if (b[23] !== 0x9d || b[24] !== 0x01 || b[25] !== 0x2a) return { ok: false, reason: "WebP lossy start code missing" };
    return { ok: true, info: { mime: "image/webp", width: (b[26]! | (b[27]! << 8)) & 0x3fff, height: (b[28]! | (b[29]! << 8)) & 0x3fff, hasAlpha: false } };
  }
  return { ok: false, reason: "unknown WebP chunk" };
}

export function sniffImage(bytes: Uint8Array, limits: { maxBytes: number; maxDimension: number }): SniffResult {
  if (bytes.length === 0) return { ok: false, reason: "file is empty" };
  if (bytes.length > limits.maxBytes) return { ok: false, reason: `file is larger than ${limits.maxBytes} bytes` };
  let r: SniffResult;
  if (PNG_SIG.every((v, i) => bytes[i] === v)) r = sniffPng(bytes);
  else if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) r = sniffJpeg(bytes);
  else if (bytes.length >= 12 && ascii(bytes, 0, 4) === "RIFF" && ascii(bytes, 8, 4) === "WEBP") r = sniffWebp(bytes);
  else return { ok: false, reason: "not a PNG, JPEG or WebP image (checked by content, not name)" };
  if (!r.ok) return r;
  const { width, height } = r.info;
  if (width < 1 || height < 1) return { ok: false, reason: "image has zero size" };
  if (width > limits.maxDimension || height > limits.maxDimension) return { ok: false, reason: `image is larger than ${limits.maxDimension}px on a side` };
  return r;
}

// ---------------------------------------------------------------- 3D models (binary glTF)

export interface ModelInfo {
  mime: "model/gltf-binary";
  triangles: number;
  meshes: number;
  /** Axis-aligned bounds from accessor min/max when present (model units), else null. */
  bounds: { min: [number, number, number]; max: [number, number, number] } | null;
}
export type ModelSniff = { ok: true; info: ModelInfo } | { ok: false; reason: string };

/** Extensions three.js decodes without extra decoders. Draco/meshopt need decoders, so they are refused for now. */
export const GLB_ALLOWED_EXTENSIONS = ["KHR_materials_unlit", "KHR_texture_transform", "KHR_mesh_quantization", "KHR_materials_emissive_strength", "KHR_materials_specular", "KHR_materials_ior"];
const u32le = (b: Uint8Array, o: number) => (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;

/**
 * Validates a self-contained binary glTF 2.0 (spec §12.1): no external URIs (uploads may never fetch
 * anything), only decodable extensions, bounded geometry. Pure: parses the header and JSON chunk only.
 */
export function sniffGlb(bytes: Uint8Array, limits: { maxBytes: number; maxTriangles?: number }): ModelSniff {
  if (bytes.length > limits.maxBytes) return { ok: false, reason: `model is larger than ${limits.maxBytes} bytes` };
  if (bytes.length < 20 || ascii(bytes, 0, 4) !== "glTF") return { ok: false, reason: "not a binary glTF (.glb) file" };
  if (u32le(bytes, 4) !== 2) return { ok: false, reason: "only glTF 2.0 is supported" };
  if (u32le(bytes, 8) !== bytes.length) return { ok: false, reason: "GLB length header does not match the file size" };
  const jsonLen = u32le(bytes, 12);
  if (ascii(bytes, 16, 4) !== "JSON" || 20 + jsonLen > bytes.length) return { ok: false, reason: "GLB JSON chunk is missing" };
  let gltf: any;
  try {
    gltf = JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + jsonLen)));
  } catch {
    return { ok: false, reason: "GLB JSON chunk is not valid JSON" };
  }
  if (!String(gltf?.asset?.version ?? "").startsWith("2")) return { ok: false, reason: "glTF asset version must be 2.x" };
  const ext: string[] = [...(gltf.extensionsRequired ?? []), ...(gltf.extensionsUsed ?? [])];
  const bad = ext.filter((e) => !GLB_ALLOWED_EXTENSIONS.includes(e));
  if (bad.length) return { ok: false, reason: `unsupported glTF extensions: ${[...new Set(bad)].join(", ")} (export without compression)` };
  for (const b of gltf.buffers ?? []) if (b.uri !== undefined) return { ok: false, reason: "model references an external buffer; export a self-contained .glb" };
  for (const im of gltf.images ?? []) if (im.uri !== undefined) return { ok: false, reason: "model references an external image; embed textures in the .glb" };
  const meshes = (gltf.meshes ?? []).length;
  if (!meshes) return { ok: false, reason: "model has no meshes" };
  if ((gltf.nodes ?? []).length > 5000) return { ok: false, reason: "model has too many nodes" };
  let triangles = 0;
  let min: [number, number, number] | null = null, max: [number, number, number] | null = null;
  for (const m of gltf.meshes) for (const p of m.primitives ?? []) {
    const idx = p.indices !== undefined ? gltf.accessors?.[p.indices] : gltf.accessors?.[p.attributes?.POSITION];
    triangles += Math.floor((idx?.count ?? 0) / 3);
    const pos = gltf.accessors?.[p.attributes?.POSITION];
    if (Array.isArray(pos?.min) && Array.isArray(pos?.max)) {
      min = min ? [Math.min(min[0], pos.min[0]), Math.min(min[1], pos.min[1]), Math.min(min[2], pos.min[2])] : [pos.min[0], pos.min[1], pos.min[2]];
      max = max ? [Math.max(max[0], pos.max[0]), Math.max(max[1], pos.max[1]), Math.max(max[2], pos.max[2])] : [pos.max[0], pos.max[1], pos.max[2]];
    }
  }
  const maxTri = limits.maxTriangles ?? 300_000;
  if (triangles > maxTri) return { ok: false, reason: `model has ${triangles} triangles (limit ${maxTri})` };
  return { ok: true, info: { mime: "model/gltf-binary", triangles, meshes, bounds: min && max ? { min, max } : null } };
}
