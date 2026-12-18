import { objectPointToWorld, quatYawDeg, yawQuat, type LayoutData } from "@aicos/contracts";
import { describe, expect, it } from "vitest";
import { seatOf, sniffImage, validateLayout, type ResolvedVersion } from "../src";

const LIMITS = { maxBytes: 1 << 20, maxDimension: 4096 };
const bytes = (...parts: (number[] | string)[]) => new Uint8Array(parts.flatMap((p) => (typeof p === "string" ? [...p].map((c) => c.charCodeAt(0)) : p)));
const le32 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255, (n >>> 24) & 255];
const le24 = (n: number) => [n & 255, (n >> 8) & 255, (n >> 16) & 255];

describe("sniffImage", () => {
  it("reads JPEG frame size", () => {
    const jpeg = bytes([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x04, 0, 0], [0xff, 0xc0, 0x00, 0x11, 0x08, 0x01, 0x2c, 0x00, 0xc8, 0x03], new Array(20).fill(0));
    expect(sniffImage(jpeg, LIMITS)).toEqual({ ok: true, info: { mime: "image/jpeg", width: 200, height: 300, hasAlpha: false } });
  });

  it("reads WebP VP8X (alpha) and rejects animated WebP", () => {
    const vp8x = (flags: number) => bytes("RIFF", le32(30), "WEBP", "VP8X", le32(10), [flags, 0, 0, 0], le24(639), le24(479), [0, 0]);
    expect(sniffImage(vp8x(0x10), LIMITS)).toEqual({ ok: true, info: { mime: "image/webp", width: 640, height: 480, hasAlpha: true } });
    expect(sniffImage(vp8x(0x12), LIMITS)).toMatchObject({ ok: false, reason: expect.stringContaining("animated") });
  });

  it("reads WebP lossless size and alpha bit", () => {
    const w = 99, h = 49;
    const bits = (w - 1) | ((h - 1) << 14) | (1 << 28);
    const vp8l = bytes("RIFF", le32(30), "WEBP", "VP8L", le32(10), [0x2f], le32(bits), new Array(6).fill(0));
    expect(sniffImage(vp8l, LIMITS)).toEqual({ ok: true, info: { mime: "image/webp", width: 99, height: 49, hasAlpha: true } });
  });

  it("rejects by content, not by name: SVG, GIF, HTML, empty, oversize", () => {
    expect(sniffImage(bytes("<svg xmlns='http://www.w3.org/2000/svg'/>"), LIMITS).ok).toBe(false);
    expect(sniffImage(bytes("GIF89a", new Array(20).fill(0)), LIMITS).ok).toBe(false);
    expect(sniffImage(bytes("<html><script>"), LIMITS).ok).toBe(false);
    expect(sniffImage(new Uint8Array(), LIMITS).ok).toBe(false);
    expect(sniffImage(new Uint8Array(10), { maxBytes: 5, maxDimension: 10 })).toMatchObject({ ok: false, reason: expect.stringContaining("larger") });
  });
});

describe("layout geometry and validation", () => {
  const assetId = "00000000-0000-4000-8000-000000000001";
  const versionId = "00000000-0000-4000-8000-000000000002";
  const versions = new Map<string, ResolvedVersion>([[versionId, {
    assetId, kind: "FURNITURE",
    spec: { renderer: "procedural", footprint: [1, 1], walkable: false, parts: [{ shape: "box", size: [1, 1, 1], at: [0, 0.5, 0], color: "cream", outline: true, glow: false, castShadow: true }], points: [{ id: "work", kind: "WORK", at: [0, 0, -0.6], facingDeg: 0, capacity: 1 }] },
  }]]);
  const layout = (o: Partial<LayoutData> = {}): LayoutData => ({
    schemaVersion: 1,
    floors: [{ id: "main", name: "Main", width: 10, depth: 8, tile: 1, wallHeight: 3, palette: { floorA: "floor", floorB: "floor-dark", wall: "cream", wallTrim: "cream-dark", baseboard: "wood-dark" } }],
    objects: [{ id: "desk", assetId, assetVersionId: versionId, floorId: "main", position: [5, 0, 4], rotation: yawQuat(90), scale: [1, 1, 1] }],
    workstations: [{ id: "ws", label: "WS", objectId: "desk", pointId: "work" }],
    spawn: { floorId: "main", position: [1, 0, 1] },
    lightPreset: "warm-afternoon",
    ...o,
  });

  it("rotates interaction points with the object (yaw stored as quaternion)", () => {
    const p = objectPointToWorld({ position: [5, 0, 4], rotation: yawQuat(90), scale: [1, 1, 1] }, [0, 0, -0.6]);
    expect(p[0]).toBeCloseTo(4.4);
    expect(p[2]).toBeCloseTo(4);
    expect(quatYawDeg(yawQuat(90))).toBeCloseTo(90);
    expect(seatOf(layout(), versions, "ws")).toMatchObject({ floorId: "main", facingDeg: expect.closeTo(90) });
  });

  it("accepts a valid layout and reports each kind of problem", () => {
    expect(validateLayout(layout(), versions)).toEqual([]);
    const bad = layout({
      objects: [
        { id: "desk", assetId, assetVersionId: versionId, floorId: "main", position: [50, 0, 4], rotation: [0.5, 0, 0, 0.5], scale: [9, 1, 1] },
        { id: "desk", assetId, assetVersionId: "00000000-0000-4000-8000-0000000000ff", floorId: "attic", position: [1, 0, 1], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
        { id: "desk-2", assetId, assetVersionId: versionId, floorId: "main", position: [2, 0, 2], rotation: [0, 0, 0, 1], scale: [1, 1, 1] },
      ],
      workstations: [{ id: "ws", label: "WS", objectId: "desk-2", pointId: "nope" }, { id: "ws2", label: "x", objectId: "ghost", pointId: "work" }],
      spawn: { floorId: "main", position: [-5, 0, 1] },
    });
    const errs = validateLayout(bad, versions).join("\n");
    for (const s of ["duplicated", "outside its floor", "scale", "unit quaternion", "unknown asset version", "unknown floor", "no point", "missing object", "spawn"]) {
      expect(errs).toContain(s);
    }
  });
});
