import { yawQuat, type LayoutData } from "@aicos/contracts";
import { describe, expect, it } from "vitest";
import { buildNavGrid, cellOf, findPath, footprintsOverlap, lineOfSight, nearestFree, pathLength, reachabilityProblems, validateLayout, type Footprint2D, type ResolvedVersion } from "../src";

const fp = (id: string, x: number, z: number, w: number, d: number, yaw = 0): Footprint2D => ({ id, position: [x, 0, z], rotation: yawQuat(yaw), size: [w, d] });
const floor = { id: "main", width: 10, depth: 8 };

describe("nav grid and A*", () => {
  it("routes around a wall of furniture without crossing blocked cells", () => {
    // A long block across the middle with a gap near the bottom.
    const g = buildNavGrid(floor, [fp("wall", 5, 3, 1, 5.6)]);
    const p = findPath(g, { x: 2, z: 2 }, { x: 8, z: 2 })!;
    expect(p).not.toBeNull();
    expect(p[0]).toEqual({ x: 2, z: 2 });
    expect(p[p.length - 1]).toEqual({ x: 8, z: 2 });
    expect(pathLength(p)).toBeGreaterThan(6); // had to detour around the block
    for (let i = 0; i < p.length - 1; i++) expect(lineOfSight(g, p[i]!.x, p[i]!.z, p[i + 1]!.x, p[i + 1]!.z)).toBe(true);
  });

  it("blocks rotated footprints and finds the nearest free cell for tucked-in seats", () => {
    const g = buildNavGrid(floor, [fp("desk", 5, 4, 2, 0.6, 45)]);
    const [c, r] = cellOf(g, 5, 4);
    expect(g.blocked[r * g.cols + c]).toBe(1);
    const n = nearestFree(g, 5, 4)!;
    expect(n).not.toBeNull();
    expect(g.blocked[n[1] * g.cols + n[0]]).toBe(0);
  });

  it("reports no route when the goal is sealed off", () => {
    const g = buildNavGrid(floor, [fp("a", 8, 4, 0.4, 8), fp("b", 9, 1.5, 2, 0.4), fp("c", 9, 6.5, 2, 0.4)]);
    expect(findPath(g, { x: 2, z: 4 }, { x: 9, z: 4 })).toBeNull();
  });

  it("separating-axis overlap handles rotation and touching edges", () => {
    expect(footprintsOverlap(fp("a", 0, 0, 1, 1), fp("b", 1, 0, 1, 1))).toBe(false); // touching
    expect(footprintsOverlap(fp("a", 0, 0, 1, 1), fp("b", 0.9, 0, 1, 1))).toBe(true);
    expect(footprintsOverlap(fp("a", 0, 0, 1, 1), fp("b", 1.15, 0, 1, 1, 45))).toBe(true); // diamond corner pokes in
    expect(footprintsOverlap(fp("a", 0, 0, 1, 1), fp("b", 1.25, 0, 1, 1, 45))).toBe(false);
  });
});

describe("layout publish checks", () => {
  const assetId = "00000000-0000-4000-8000-000000000001";
  const deskV = "00000000-0000-4000-8000-000000000002";
  const versions = new Map<string, ResolvedVersion>([[deskV, {
    assetId, kind: "FURNITURE",
    spec: { renderer: "procedural", footprint: [1.4, 0.8], walkable: false, parts: [{ shape: "box", size: [1, 1, 1], at: [0, 0.5, 0], color: "cream", outline: true, glow: false, castShadow: true }], points: [{ id: "work", kind: "WORK", at: [0, 0, -0.6], facingDeg: 0, capacity: 1 }] },
  }]]);
  const obj = (id: string, x: number, z: number, yaw = 0) => ({ id, assetId, assetVersionId: deskV, floorId: "main", position: [x, 0, z] as [number, number, number], rotation: yawQuat(yaw), scale: [1, 1, 1] as [number, number, number] });
  const layout = (objects: ReturnType<typeof obj>[]): LayoutData => ({
    schemaVersion: 1,
    floors: [{ id: "main", name: "Main", width: 10, depth: 8, tile: 1, wallHeight: 3, palette: { floorA: "floor", floorB: "floor-dark", wall: "cream", wallTrim: "cream-dark", baseboard: "wood-dark" } }],
    objects, workstations: [{ id: "ws", label: "Desk A", objectId: objects[0]!.id, pointId: "work" }], spawn: { floorId: "main", position: [5, 0, 7.5] }, lightPreset: "warm-afternoon",
  });

  it("refuses overlapping furniture", () => {
    expect(validateLayout(layout([obj("a", 3, 4), obj("b", 3.5, 4)]), versions).join()).toContain("overlaps");
  });

  it("refuses a workstation that cannot be reached from the entrance", () => {
    // Desk A at the back, sealed behind a row of desks spanning the room.
    const sealed = layout([obj("a", 5, 1.5), ...[0.7, 2.1, 3.5, 4.9, 6.3, 7.7, 9.1].map((x, i) => obj(`row-${i}`, x, 3))]);
    expect(reachabilityProblems(sealed, versions).join()).toContain("cannot be reached");
    const open = layout([obj("a", 5, 1.5), ...[0.7, 2.1, 3.5, 6.3, 7.7, 9.1].map((x, i) => obj(`row-${i}`, x, 3))]);
    expect(validateLayout(open, versions)).toEqual([]);
  });
});
