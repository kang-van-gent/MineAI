import { objectPointToWorld, type LayoutData } from "@aicos/contracts";
import { buildNavGrid, findPath, footprintsOf, type NavGrid, type Point2 } from "@aicos/company-core/nav";
import type { Behavior } from "../../lib/office-behavior";
import type { OfficeData } from "./store";

/**
 * Where each agent should be, derived only from persisted state (spec §10.4, §10.6):
 * - seat: the assigned workstation;
 * - owner: WAITING_HUMAN agents walk to an owner request point while it has room (deterministic
 *   order: the office's agent order), the rest wait at their desk with the badge;
 * - spawn: agents without a (resolvable) workstation line up near the spawn point.
 * Every goal carries a fallback standing spot used when no walking route exists.
 */
export type GoalKind = "seat" | "owner" | "spawn";

export interface Goal extends Point2 {
  kind: GoalKind;
  /** Assigned workstation that no longer resolves. */
  missingSeat: boolean;
  fallback: Point2;
}

const OWNER_SPACING = 0.6;

export function seatPosition(data: LayoutData, assets: OfficeData["assets"], workstationId: string): Point2 | null {
  const w = data.workstations.find((x) => x.id === workstationId);
  const o = w && data.objects.find((x) => x.id === w.objectId);
  const spec = o && assets[o.assetVersionId]?.spec;
  if (!w || !o || !spec || spec.renderer === "character2d") return null;
  const p = spec.points.find((x) => x.id === w.pointId);
  if (!p) return null;
  const [x, , z] = objectPointToWorld(o, p.at);
  return { x, z };
}

/** All owner-request standing slots: each OWNER_REQUEST point offers `capacity` spots side by side. */
export function ownerSlots(data: LayoutData, assets: OfficeData["assets"]): Point2[] {
  const out: Point2[] = [];
  for (const o of data.objects) {
    const spec = assets[o.assetVersionId]?.spec;
    if (!spec || spec.renderer === "character2d") continue;
    for (const p of spec.points) {
      if (p.kind !== "OWNER_REQUEST") continue;
      for (let i = 0; i < p.capacity; i++) {
        const off = (i - (p.capacity - 1) / 2) * OWNER_SPACING;
        const [x, , z] = objectPointToWorld(o, [p.at[0] + off, p.at[1], p.at[2]]);
        out.push({ x, z });
      }
    }
  }
  return out;
}

function spawnSpot(data: LayoutData, i: number): Point2 {
  const [sx, , sz] = data.spawn.position;
  return { x: sx + ((i % 5) - 2) * 0.75, z: sz - Math.floor(i / 5) * 0.7 };
}

export function planGoals(office: OfficeData, behaviors?: Map<string, Pick<Behavior, "anim">>): Map<string, Goal> {
  const out = new Map<string, Goal>();
  const { data } = office.layout;
  const slots = ownerSlots(data, office.assets);
  let standing = 0, owner = 0;
  for (const a of office.agents) {
    const seat = a.workstationId ? seatPosition(data, office.assets, a.workstationId) : null;
    const fallback = spawnSpot(data, standing);
    const missingSeat = !!a.workstationId && !seat;
    if (!seat) standing++;
    if (behaviors?.get(a.id)?.anim === "human" && owner < slots.length) {
      out.set(a.id, { ...slots[owner++]!, kind: "owner", missingSeat, fallback: seat ?? fallback });
      continue;
    }
    out.set(a.id, seat ? { ...seat, kind: "seat", missingSeat, fallback } : { ...fallback, kind: "spawn", missingSeat, fallback });
  }
  return out;
}

export function navGridFor(office: Pick<OfficeData, "layout" | "assets">): NavGrid {
  const { data } = office.layout;
  const floor = data.floors[0]!;
  return buildNavGrid(floor, footprintsOf(data, new Map(Object.entries(office.assets)), floor.id));
}

/** A route along the nav grid, or straight to the fallback when the goal cannot be reached. */
export function routeTo(grid: NavGrid | null, from: Point2, goal: Goal): { path: Point2[]; blocked: boolean } {
  if (!grid) return { path: [from, goal], blocked: false };
  const p = findPath(grid, from, goal);
  if (p) return { path: p, blocked: false };
  const f = findPath(grid, from, goal.fallback);
  return { path: f ?? [goal.fallback], blocked: true };
}

/** Position and heading after walking `d` meters along a polyline. */
export function along(path: Point2[], d: number): { x: number; z: number; done: boolean; dx: number; dz: number } {
  if (path.length === 1) return { ...path[0]!, done: true, dx: 0, dz: 0 };
  let left = Math.max(0, d);
  for (let i = 1; i < path.length; i++) {
    const a = path[i - 1]!, b = path[i]!;
    const len = Math.hypot(b.x - a.x, b.z - a.z);
    if (left <= len && len > 0) {
      const t = left / len;
      return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, done: false, dx: (b.x - a.x) / len, dz: (b.z - a.z) / len };
    }
    left -= len;
  }
  return { ...path[path.length - 1]!, done: true, dx: 0, dz: 0 };
}

/** workstationId → name of the agent sitting there. */
export function occupants(office: Pick<OfficeData, "agents">): Map<string, string> {
  const m = new Map<string, string>();
  for (const a of office.agents) if (a.workstationId) m.set(a.workstationId, a.name);
  return m;
}
