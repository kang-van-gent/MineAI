import { crc32, deflateSync } from "node:zlib";

const chunk = (type: string, data: Buffer) => {
  const len = Buffer.alloc(4);
  len.writeUInt32BE(data.length);
  const td = Buffer.concat([Buffer.from(type, "ascii"), data]);
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(td) >>> 0);
  return Buffer.concat([len, td, crc]);
};

/** A real, decodable RGBA PNG (solid color), for upload tests. */
export function makePng(w: number, h: number, rgba: [number, number, number, number] = [200, 100, 120, 255]): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8; // bit depth
  ihdr[9] = 6; // RGBA
  const row = Buffer.alloc(1 + w * 4);
  for (let x = 0; x < w; x++) row.set(rgba, 1 + x * 4);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return new Uint8Array(Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk("IHDR", ihdr), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0)),
  ]));
}

/** PNG header only, claiming arbitrary dimensions (for limit tests). */
export function pngHeader(w: number, h: number): Uint8Array {
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  return new Uint8Array(Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk("IHDR", ihdr), chunk("IEND", Buffer.alloc(0))]));
}

/** A minimal valid binary glTF 2.0: one triangle, 1 m tall. Options produce the cases we must reject. */
export function makeGlb(o: { externalUri?: boolean; extension?: string; triangles?: number } = {}): Uint8Array {
  const tri = o.triangles ?? 1;
  const pos = new Float32Array(tri * 9);
  for (let t = 0; t < tri; t++) pos.set([0, 0, 0, 1, 0, 0, 0, 1, 0], t * 9);
  const bin = Buffer.from(pos.buffer);
  const gltf: Record<string, unknown> = {
    asset: { version: "2.0" },
    buffers: [o.externalUri ? { byteLength: bin.length, uri: "https://example.com/evil.bin" } : { byteLength: bin.length }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: bin.length }],
    accessors: [{ bufferView: 0, componentType: 5126, count: tri * 3, type: "VEC3", min: [0, 0, 0], max: [1, 1, 0] }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] }],
    nodes: [{ mesh: 0 }],
    scenes: [{ nodes: [0] }],
    scene: 0,
    ...(o.extension ? { extensionsUsed: [o.extension], extensionsRequired: [o.extension] } : {}),
  };
  let json = Buffer.from(JSON.stringify(gltf));
  if (json.length % 4) json = Buffer.concat([json, Buffer.alloc(4 - (json.length % 4), 0x20)]);
  const binPadded = bin.length % 4 ? Buffer.concat([bin, Buffer.alloc(4 - (bin.length % 4))]) : bin;
  const total = 12 + 8 + json.length + 8 + binPadded.length;
  const head = Buffer.alloc(12);
  head.write("glTF", 0, "ascii"); head.writeUInt32LE(2, 4); head.writeUInt32LE(total, 8);
  const jh = Buffer.alloc(8); jh.writeUInt32LE(json.length, 0); jh.write("JSON", 4, "ascii");
  const bh = Buffer.alloc(8); bh.writeUInt32LE(binPadded.length, 0); bh.write("BIN\0", 4, "ascii");
  return new Uint8Array(Buffer.concat([head, jh, json, bh, binPadded]));
}
