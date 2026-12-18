import { objectPointToWorld, quatYawDeg, rotateByQuat, type AssetSpec, type LayoutData, type Vec3 } from "@aicos/contracts";
import { footprintsOf, reachabilityProblems, type Footprint2D } from "./nav";

export interface ResolvedVersion {
  assetId: string;
  kind: string;
  spec: AssetSpec;
}

const SEAT_KINDS = new Set(["WORK", "SIT"]);

/**
 * Server-side layout validation (spec §12.2): references resolve to this company's asset versions,
 * transforms are finite and bounded, workstations point at real WORK/SIT points, ids are unique and
 * every workstation and the spawn are inside the floor. Returns human-readable problems; empty = valid.
 */
export function validateLayout(data: LayoutData, versions: Map<string, ResolvedVersion>, opts: { collisions?: boolean; reach?: boolean } = {}): string[] {
  const errors: string[] = [];
  const floors = new Map(data.floors.map((f) => [f.id, f]));
  if (floors.size !== data.floors.length) errors.push("floor ids must be unique");
  const inside = (floorId: string, p: Vec3, margin = 0) => {
    const f = floors.get(floorId);
    return !!f && p[0] >= -margin && p[0] <= f.width + margin && p[2] >= -margin && p[2] <= f.depth + margin;
  };

  const objects = new Map<string, LayoutData["objects"][number]>();
  for (const o of data.objects) {
    if (objects.has(o.id)) errors.push(`object id "${o.id}" is duplicated`);
    objects.set(o.id, o);
    const v = versions.get(o.assetVersionId);
    if (!v) errors.push(`object "${o.id}" references an unknown asset version`);
    else if (v.assetId !== o.assetId) errors.push(`object "${o.id}": asset version does not belong to asset ${o.assetId}`);
    else if (v.kind === "CHARACTER") errors.push(`object "${o.id}": characters are assigned to agents, not placed as furniture`);
    if (!floors.has(o.floorId)) errors.push(`object "${o.id}" is on unknown floor "${o.floorId}"`);
    else if (!inside(o.floorId, o.position, 0.5)) errors.push(`object "${o.id}" is outside its floor`);
    if (o.scale.some((s) => s < 0.25 || s > 4)) errors.push(`object "${o.id}" scale must be between 0.25 and 4`);
    const n = Math.hypot(...o.rotation);
    if (Math.abs(n - 1) > 1e-3) errors.push(`object "${o.id}" rotation must be a unit quaternion`);
    else if (Math.abs(o.rotation[0]) > 1e-3 || Math.abs(o.rotation[2]) > 1e-3) errors.push(`object "${o.id}" may only rotate about the vertical axis`);
  }

  const wsIds = new Set<string>();
  for (const w of data.workstations) {
    if (wsIds.has(w.id)) errors.push(`workstation id "${w.id}" is duplicated`);
    wsIds.add(w.id);
    const o = objects.get(w.objectId);
    if (!o) { errors.push(`workstation "${w.id}" references missing object "${w.objectId}"`); continue; }
    const v = versions.get(o.assetVersionId);
    if (!v || v.spec.renderer === "character2d") continue;
    const p = v.spec.points.find((x) => x.id === w.pointId);
    if (!p) errors.push(`workstation "${w.id}": asset has no point "${w.pointId}"`);
    else if (!SEAT_KINDS.has(p.kind)) errors.push(`workstation "${w.id}": point "${w.pointId}" is ${p.kind}, needs WORK or SIT`);
    else if (!inside(o.floorId, objectPointToWorld(o, p.at))) errors.push(`workstation "${w.id}" seat is outside the floor`);
  }
  if (!floors.has(data.spawn.floorId) || !inside(data.spawn.floorId, data.spawn.position)) errors.push("spawn point must be inside a floor");
  if (errors.length) return errors; // geometry checks below assume valid references
  if (opts.collisions !== false) errors.push(...collisionProblems(data, versions));
  if (opts.reach !== false && !errors.length) errors.push(...reachabilityProblems(data, versions));
  return errors;
}

function corners(f: Footprint2D): [number, number][] {
  const hw = f.size[0] / 2, hd = f.size[1] / 2;
  return ([[-hw, -hd], [hw, -hd], [hw, hd], [-hw, hd]] as const).map(([x, z]) => {
    const r = rotateByQuat(f.rotation, [x, 0, z]);
    return [f.position[0] + r[0], f.position[2] + r[2]];
  });
}

/** Separating-axis test for two yaw-rotated rectangles; `tol` meters of touching is allowed. */
export function footprintsOverlap(a: Footprint2D, b: Footprint2D, tol = 0.01): boolean {
  const ca = corners(a), cb = corners(b);
  for (const poly of [ca, cb]) {
    for (let i = 0; i < 2; i++) {
      const [x1, z1] = poly[i]!, [x2, z2] = poly[i + 1]!;
      const len = Math.hypot(x2 - x1, z2 - z1) || 1;
      const ax = (x2 - x1) / len, az = (z2 - z1) / len;
      const proj = (p: [number, number][]) => p.map(([x, z]) => x * ax + z * az);
      const pa = proj(ca), pb = proj(cb);
      if (Math.max(...pa) - tol <= Math.min(...pb) || Math.max(...pb) - tol <= Math.min(...pa)) return false;
    }
  }
  return true;
}

/** Furniture footprints must not overlap (walkable decorations like rugs and wall boards are exempt). */
export function collisionProblems(data: LayoutData, versions: Map<string, ResolvedVersion>): string[] {
  const problems: string[] = [];
  for (const floor of data.floors) {
    const fps = footprintsOf(data, versions, floor.id);
    for (let i = 0; i < fps.length; i++) for (let j = i + 1; j < fps.length; j++) {
      if (footprintsOverlap(fps[i]!, fps[j]!)) problems.push(`"${fps[i]!.id}" overlaps "${fps[j]!.id}"`);
    }
  }
  return problems;
}

/** Ids of objects involved in any overlap (for highlighting in the builder). */
export function collidingObjectIds(data: LayoutData, versions: Map<string, ResolvedVersion>): Set<string> {
  const ids = new Set<string>();
  for (const floor of data.floors) {
    const fps = footprintsOf(data, versions, floor.id);
    for (let i = 0; i < fps.length; i++) for (let j = i + 1; j < fps.length; j++) {
      if (footprintsOverlap(fps[i]!, fps[j]!)) { ids.add(fps[i]!.id); ids.add(fps[j]!.id); }
    }
  }
  return ids;
}

export interface SeatPlacement {
  floorId: string;
  position: Vec3;
  facingDeg: number;
}

/** World placement of a workstation's seat, or null if the layout no longer has it. */
export function seatOf(data: LayoutData, versions: Map<string, ResolvedVersion>, workstationId: string): SeatPlacement | null {
  const w = data.workstations.find((x) => x.id === workstationId);
  const o = w && data.objects.find((x) => x.id === w.objectId);
  const v = o && versions.get(o.assetVersionId);
  if (!w || !o || !v || v.spec.renderer === "character2d") return null;
  const p = v.spec.points.find((x) => x.id === w.pointId);
  if (!p) return null;
  return { floorId: o.floorId, position: objectPointToWorld(o, p.at), facingDeg: quatYawDeg(o.rotation) + p.facingDeg };
}
