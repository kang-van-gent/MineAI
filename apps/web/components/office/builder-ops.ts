import { quatYawDeg, yawQuat, type LayoutData, type LayoutObject, type Vec3 } from "@aicos/contracts";
import { collidingObjectIds, validateLayout, type ResolvedVersion } from "@aicos/company-core/layout";

/**
 * Build-mode edits as pure functions over LayoutData (spec §12.2). Each returns a new layout, so
 * undo/redo is a stack of snapshots and nothing here touches the published office. The server
 * re-validates every saved draft and refuses to publish an invalid one.
 */

export type Versions = Map<string, ResolvedVersion & { key?: string; name?: string }>;

const ID_RE = /[^a-z0-9._-]+/g;
export const slugId = (s: string) => (s.toLowerCase().replace(ID_RE, "-").replace(/^-+|-+$/g, "") || "item").slice(0, 48);

export function uniqueId(base: string, taken: Iterable<string>): string {
  const set = new Set(taken);
  const b = slugId(base);
  if (!set.has(b)) return b;
  for (let n = 2; ; n++) if (!set.has(`${b}-${n}`)) return `${b}-${n}`;
}

export const snapTo = (v: number, step: number) => (step > 0 ? Math.round(v / step) * step : Math.round(v * 1000) / 1000);

const clone = (d: LayoutData): LayoutData => structuredClone(d);

/** Workstations come from WORK points: a placed desk is immediately assignable. */
function workstationsFor(data: LayoutData, obj: LayoutObject, v: Versions extends Map<string, infer V> ? V : never) {
  const spec = v.spec;
  if (spec.renderer === "character2d") return [];
  const ids = new Set(data.workstations.map((w) => w.id));
  const labels = data.workstations.length;
  return spec.points.filter((p) => p.kind === "WORK").map((p, i) => {
    const id = uniqueId(`${obj.id}${spec.points.length > 1 ? `-${p.id}` : ""}`, ids);
    ids.add(id);
    return { id, label: `${obj.label ?? v.name ?? "Desk"} ${labels + i + 1}`.slice(0, 60), objectId: obj.id, pointId: p.id };
  });
}

export function addObject(data: LayoutData, versions: Versions, versionId: string, at: { x: number; z: number }, yawDeg = 0): { data: LayoutData; id: string } {
  const v = versions.get(versionId);
  if (!v) throw new Error("unknown asset version");
  const next = clone(data);
  const id = uniqueId(v.key ?? v.name ?? "object", next.objects.map((o) => o.id));
  const obj: LayoutObject = { id, assetId: v.assetId, assetVersionId: versionId, floorId: next.floors[0]!.id, position: [at.x, 0, at.z], rotation: yawQuat(yawDeg), scale: [1, 1, 1] };
  next.objects.push(obj);
  next.workstations.push(...workstationsFor(next, obj, v));
  return { data: next, id };
}

export function moveObject(data: LayoutData, id: string, to: { x: number; z: number }): LayoutData {
  const next = clone(data);
  const o = next.objects.find((x) => x.id === id);
  if (o) o.position = [to.x, o.position[1], to.z] as Vec3;
  return next;
}

export function rotateObject(data: LayoutData, id: string, deltaDeg: number): LayoutData {
  const next = clone(data);
  const o = next.objects.find((x) => x.id === id);
  if (o) {
    const yaw = Math.round(((quatYawDeg(o.rotation) + deltaDeg) % 360 + 360) % 360 * 1000) / 1000;
    o.rotation = yawQuat(yaw);
  }
  return next;
}

export function duplicateObject(data: LayoutData, versions: Versions, id: string, offset = 0.75): { data: LayoutData; id: string } | null {
  const o = data.objects.find((x) => x.id === id);
  if (!o) return null;
  const r = addObject(data, versions, o.assetVersionId, { x: o.position[0] + offset, z: o.position[2] + offset }, quatYawDeg(o.rotation));
  const copy = r.data.objects.find((x) => x.id === r.id)!;
  copy.scale = [...o.scale] as Vec3;
  return r;
}

/** Removes the object and the workstations on it. */
export function deleteObject(data: LayoutData, id: string): LayoutData {
  const next = clone(data);
  next.objects = next.objects.filter((o) => o.id !== id);
  next.workstations = next.workstations.filter((w) => w.objectId !== id);
  return next;
}

export function workstationsOn(data: LayoutData, objectId: string) {
  return data.workstations.filter((w) => w.objectId === objectId);
}

/** Same checks the server runs (references, bounds, seats, overlaps, reachability) plus seated agents. */
export function draftProblems(data: LayoutData, versions: Versions, seated: { name: string; workstationId: string | null }[]): { problems: string[]; colliding: Set<string> } {
  const problems = validateLayout(data, versions);
  const kept = new Set(data.workstations.map((w) => w.id));
  for (const a of seated) if (a.workstationId && !kept.has(a.workstationId)) problems.push(`removes ${a.workstationId}, where ${a.name} sits; reassign ${a.name} first`);
  return { problems, colliding: collidingObjectIds(data, versions) };
}
