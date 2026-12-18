import { NAV, objectPointToWorld, rotateByQuat, type AssetSpec, type LayoutData, type Quat, type Vec3 } from "@aicos/contracts";

/**
 * Grid navigation for the office (spec §10.4): furniture footprints become blocked cells, A* finds a
 * route, line-of-sight smoothing removes zig-zags. Pure and deterministic: the server uses it to
 * refuse layouts with unreachable workstations, the browser uses it to walk characters.
 * Seats sit in tight gaps (between desk and chair), so a route ends at the nearest free cell
 * and the last short step goes straight to the seat.
 */

export interface Footprint2D {
  id: string;
  position: Vec3;
  rotation: Quat;
  /** Footprint after object scale: [width along local X, depth along local Z]. */
  size: [number, number];
}

export interface NavGrid {
  floorId: string;
  width: number;
  depth: number;
  cell: number;
  cols: number;
  rows: number;
  blocked: Uint8Array;
}

type SpecLike = { spec: AssetSpec };

/** Non-walkable footprints on one floor. */
export function footprintsOf(data: LayoutData, versions: Map<string, SpecLike>, floorId: string): Footprint2D[] {
  const out: Footprint2D[] = [];
  for (const o of data.objects) {
    if (o.floorId !== floorId) continue;
    const spec = versions.get(o.assetVersionId)?.spec;
    if (!spec || spec.renderer === "character2d" || spec.walkable) continue;
    out.push({ id: o.id, position: o.position, rotation: o.rotation, size: [spec.footprint[0] * o.scale[0], spec.footprint[1] * o.scale[2]] });
  }
  return out;
}

const conj = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

/** Is world point (x,z) inside footprint f grown by `pad` meters? */
export function insideFootprint(f: Footprint2D, x: number, z: number, pad = 0): boolean {
  const l = rotateByQuat(conj(f.rotation), [x - f.position[0], 0, z - f.position[2]]);
  return Math.abs(l[0]) <= f.size[0] / 2 + pad && Math.abs(l[2]) <= f.size[1] / 2 + pad;
}

export function buildNavGrid(floor: { id: string; width: number; depth: number }, footprints: Footprint2D[], o: { cell?: number; radius?: number; wallMargin?: number } = {}): NavGrid {
  const cell = o.cell ?? NAV.cell, radius = o.radius ?? NAV.radius, wall = o.wallMargin ?? NAV.wallMargin;
  const cols = Math.max(1, Math.round(floor.width / cell)), rows = Math.max(1, Math.round(floor.depth / cell));
  const blocked = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = (c + 0.5) * cell, z = (r + 0.5) * cell;
    if (x < wall || z < wall || x > floor.width - wall || z > floor.depth - wall) { blocked[r * cols + c] = 1; continue; }
    for (const f of footprints) if (insideFootprint(f, x, z, radius)) { blocked[r * cols + c] = 1; break; }
  }
  return { floorId: floor.id, width: floor.width, depth: floor.depth, cell, cols, rows, blocked };
}

export const cellOf = (g: NavGrid, x: number, z: number): [number, number] => [
  Math.min(g.cols - 1, Math.max(0, Math.floor(x / g.cell))), Math.min(g.rows - 1, Math.max(0, Math.floor(z / g.cell))),
];
const center = (g: NavGrid, c: number, r: number): [number, number] => [(c + 0.5) * g.cell, (r + 0.5) * g.cell];
const free = (g: NavGrid, c: number, r: number) => c >= 0 && r >= 0 && c < g.cols && r < g.rows && g.blocked[r * g.cols + c] === 0;

/** Closest free cell to (x,z) by straight-line distance, searching outward ring by ring. */
export function nearestFree(g: NavGrid, x: number, z: number, maxMeters: number = NAV.maxSeatReach): [number, number] | null {
  const [c0, r0] = cellOf(g, x, z);
  if (free(g, c0, r0)) return [c0, r0];
  const maxRing = Math.ceil(maxMeters / g.cell);
  let best: [number, number] | null = null, bestD = Infinity;
  for (let ring = 1; ring <= maxRing; ring++) {
    for (let dr = -ring; dr <= ring; dr++) for (let dc = -ring; dc <= ring; dc++) {
      if (Math.max(Math.abs(dc), Math.abs(dr)) !== ring) continue;
      const c = c0 + dc, r = r0 + dr;
      if (!free(g, c, r)) continue;
      const [cx, cz] = center(g, c, r);
      const d = Math.hypot(cx - x, cz - z);
      if (d < bestD && d <= maxMeters) { bestD = d; best = [c, r]; }
    }
    if (best && bestD <= ring * g.cell) break; // nothing in later rings can be closer
  }
  return best;
}

/** True when the straight segment crosses only free cells (sampled at quarter-cell steps). */
export function lineOfSight(g: NavGrid, ax: number, az: number, bx: number, bz: number): boolean {
  const len = Math.hypot(bx - ax, bz - az);
  const steps = Math.max(1, Math.ceil(len / (g.cell / 4)));
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const [c, r] = cellOf(g, ax + (bx - ax) * t, az + (bz - az) * t);
    if (!free(g, c, r)) return false;
  }
  return true;
}

class MinHeap {
  private a: { k: number; v: number }[] = [];
  get size() { return this.a.length; }
  push(v: number, k: number) {
    const a = this.a;
    a.push({ k, v });
    let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (a[p]!.k <= a[i]!.k) break; [a[p], a[i]] = [a[i]!, a[p]!]; i = p; }
  }
  pop(): number {
    const a = this.a, top = a[0]!, last = a.pop()!;
    if (a.length) {
      a[0] = last;
      let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1;
        let m = i;
        if (l < a.length && a[l]!.k < a[m]!.k) m = l;
        if (r < a.length && a[r]!.k < a[m]!.k) m = r;
        if (m === i) break;
        [a[m], a[i]] = [a[i]!, a[m]!];
        i = m;
      }
    }
    return top.v;
  }
}

const DIRS: [number, number, number][] = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];

/** A* between two free cells (8-way, no corner cutting). Returns cell indices or null. */
export function astar(g: NavGrid, start: [number, number], goal: [number, number]): [number, number][] | null {
  const idx = (c: number, r: number) => r * g.cols + c;
  const s = idx(...start), t = idx(...goal);
  const gScore = new Float64Array(g.cols * g.rows).fill(Infinity);
  const came = new Int32Array(g.cols * g.rows).fill(-1);
  const closed = new Uint8Array(g.cols * g.rows);
  const h = (i: number) => {
    const dc = Math.abs((i % g.cols) - goal[0]), dr = Math.abs(Math.floor(i / g.cols) - goal[1]);
    return Math.max(dc, dr) + (Math.SQRT2 - 1) * Math.min(dc, dr);
  };
  const open = new MinHeap();
  gScore[s] = 0;
  open.push(s, h(s));
  while (open.size) {
    const cur = open.pop();
    if (cur === t) {
      const path: [number, number][] = [];
      for (let i = cur; i !== -1; i = came[i]!) path.push([i % g.cols, Math.floor(i / g.cols)]);
      return path.reverse();
    }
    if (closed[cur]) continue;
    closed[cur] = 1;
    const c = cur % g.cols, r = Math.floor(cur / g.cols);
    for (const [dc, dr, cost] of DIRS) {
      const nc = c + dc, nr = r + dr;
      if (!free(g, nc, nr)) continue;
      if (dc && dr && (!free(g, c + dc, r) || !free(g, c, r + dr))) continue; // no squeezing past corners
      const n = idx(nc, nr);
      const ng = gScore[cur]! + cost;
      if (ng < gScore[n]!) { gScore[n] = ng; came[n] = cur; open.push(n, ng + h(n)); }
    }
  }
  return null;
}

export type Point2 = { x: number; z: number };

/**
 * World route from (from) to (to): exact start, smoothed waypoints, exact end. Start/end may sit in
 * blocked cells (seats, the spawn next to a wall); they connect to the nearest free cell.
 * Returns null when no route exists.
 */
export function findPath(g: NavGrid, from: Point2, to: Point2): Point2[] | null {
  const a = nearestFree(g, from.x, from.z), b = nearestFree(g, to.x, to.z);
  if (!a || !b) return null;
  const cells = astar(g, a, b);
  if (!cells) return null;
  const mid: Point2[] = cells.map(([c, r]) => { const [x, z] = center(g, c, r); return { x, z }; });
  // String pulling over the free interior: from each kept point jump to the farthest visible one.
  // The first/last legs (out of / into seats) are kept as straight short steps.
  const smooth: Point2[] = [mid[0]!];
  let i = 0;
  while (i < mid.length - 1) {
    let j = mid.length - 1;
    while (j > i + 1 && !lineOfSight(g, mid[i]!.x, mid[i]!.z, mid[j]!.x, mid[j]!.z)) j--;
    smooth.push(mid[j]!);
    i = j;
  }
  const out = [from, ...smooth, to];
  return out.filter((p, k) => k === 0 || Math.hypot(p.x - out[k - 1]!.x, p.z - out[k - 1]!.z) > 1e-6);
}

export const pathLength = (p: Point2[]) => p.slice(1).reduce((s, q, i) => s + Math.hypot(q.x - p[i]!.x, q.z - p[i]!.z), 0);

/** Every workstation must be reachable on foot from the spawn point (spec §10.4 publish check). */
export function reachabilityProblems(data: LayoutData, versions: Map<string, SpecLike>): string[] {
  const problems: string[] = [];
  const floor = data.floors.find((f) => f.id === data.spawn.floorId);
  if (!floor) return problems;
  const grid = buildNavGrid(floor, footprintsOf(data, versions, floor.id));
  const start = { x: data.spawn.position[0], z: data.spawn.position[2] };
  if (!nearestFree(grid, start.x, start.z)) { problems.push("the entrance (spawn point) is boxed in by furniture"); return problems; }
  for (const w of data.workstations) {
    const o = data.objects.find((x) => x.id === w.objectId);
    const spec = o && versions.get(o.assetVersionId)?.spec;
    if (!o || !spec || spec.renderer === "character2d") continue;
    const p = spec.points.find((x) => x.id === w.pointId);
    if (!p || o.floorId !== floor.id) continue;
    const [x, , z] = objectPointToWorld(o, p.at);
    if (!findPath(grid, start, { x, z })) problems.push(`workstation "${w.label}" cannot be reached from the entrance`);
  }
  return problems;
}
