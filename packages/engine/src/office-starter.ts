import { yawQuat, type AssetKind, type InteractionPoint, type LayoutData, type Part, type Vec3 } from "@aicos/contracts";

/**
 * Starter office: original procedural toon furniture (no third-party art) and one compact room.
 * It is plain data that is copied into each company as versioned assets + a published layout,
 * so owners can replace any piece with their own art (new asset version) or move it later.
 * Local asset space: origin at footprint center on the floor, front faces +Z, 1 unit = 1 m.
 */

type P = Partial<Omit<Part, "shape" | "size" | "at" | "color">>;
const box = (size: Vec3, at: Vec3, color: string, o: P = {}): Part => ({ shape: "box", size, at, color, outline: true, glow: false, castShadow: true, ...o });
const cyl = (rTop: number, h: number, rBottom: number, at: Vec3, color: string, o: P = {}): Part => ({ shape: "cylinder", size: [rTop, h, rBottom], at, color, outline: true, glow: false, castShadow: true, ...o });
const ball = (r: Vec3, at: Vec3, color: string, o: P = {}): Part => ({ shape: "sphere", size: r, at, color, outline: true, glow: false, castShadow: true, ...o });
const flat = { outline: false, castShadow: false } as const;
const pt = (id: string, kind: InteractionPoint["kind"], at: Vec3, facingDeg = 0, capacity = 1): InteractionPoint => ({ id, kind, at, facingDeg, capacity });

export interface StarterAsset {
  key: string;
  kind: AssetKind;
  name: string;
  footprint: [number, number];
  parts: Part[];
  points?: InteractionPoint[];
  walkable?: boolean;
}

/** Retro CRT on a desk, screen toward +X so the glow reads from the default camera. */
const crt = (x: number, z: number): Part[] => [
  box([0.3, 0.04, 0.3], [x, 0.79, z], "wood-dark"),
  box([0.38, 0.34, 0.38], [x, 0.98, z], "plum"),
  box([0.02, 0.24, 0.28], [x + 0.2, 0.99, z], "screen", { glow: true, outline: false }),
  box([0.02, 0.05, 0.12], [x + 0.2, 0.85, z + 0.06], "mustard", { outline: false }),
];

export const STARTER_ASSETS: StarterAsset[] = [
  {
    key: "desk.research", kind: "FURNITURE", name: "Research desk", footprint: [1.5, 0.8],
    parts: [
      box([0.45, 0.68, 0.72], [-0.5, 0.34, 0], "teal"),
      box([0.06, 0.68, 0.7], [0.68, 0.34, 0], "wood-dark"),
      box([1.4, 0.36, 0.04], [0, 0.5, -0.3], "wood-dark", { outline: false }),
      box([1.52, 0.05, 0.82], [0, 0.69, 0], "teal-dark", { outline: false }),
      box([1.5, 0.06, 0.8], [0, 0.74, 0], "cream"),
      box([0.02, 0.06, 0.8], [0.75, 0.74, 0], "mustard", { outline: false }),
      ...crt(-0.42, -0.1),
      box([0.4, 0.025, 0.14], [0.08, 0.785, -0.12], "cream-light"),
      box([0.24, 0.012, 0.32], [0.5, 0.777, 0.12], "paper", { rotDeg: [0, 14, 0], castShadow: false }),
      box([0.2, 0.012, 0.26], [0.42, 0.79, 0.16], "mustard", { rotDeg: [0, -8, 0], castShadow: false, outline: false }),
      cyl(0.045, 0.1, 0.045, [0.58, 0.82, -0.2], "coral"),
    ],
    points: [pt("work", "WORK", [0, 0, -0.62]), pt("approach", "APPROACH", [0.9, 0, -0.62])],
  },
  {
    key: "desk.production", kind: "FURNITURE", name: "Production desk", footprint: [1.5, 0.8],
    parts: [
      box([0.06, 0.68, 0.7], [-0.68, 0.34, 0], "wood-dark"),
      box([0.45, 0.68, 0.72], [0.5, 0.34, 0], "coral"),
      box([0.42, 0.04, 0.74], [0.5, 0.42, 0.005], "mustard", { outline: false }),
      box([1.4, 0.36, 0.04], [0, 0.5, -0.3], "wood-dark", { outline: false }),
      box([1.52, 0.05, 0.82], [0, 0.69, 0], "teal-dark", { outline: false }),
      box([1.5, 0.06, 0.8], [0, 0.74, 0], "cream"),
      ...crt(-0.42, -0.08),
      box([0.3, 0.26, 0.3], [0.52, 0.9, -0.12], "teal"),
      ...[0, 1, 2, 3].map((i): Part => box([0.04, 0.16, 0.01], [0.41 + i * 0.07, 0.9, 0.035], "cream-light", { outline: false })),
      cyl(0.11, 0.05, 0.11, [0.1, 0.8, 0.18], "grey"),
      cyl(0.04, 0.052, 0.04, [0.1, 0.802, 0.18], "cream-light", { outline: false }),
      box([0.36, 0.025, 0.13], [0.0, 0.785, -0.14], "cream-light"),
    ],
    points: [pt("work", "WORK", [0, 0, -0.62]), pt("approach", "APPROACH", [-0.9, 0, -0.62])],
  },
  {
    key: "desk.command", kind: "FURNITURE", name: "Command desk", footprint: [2.8, 1.1],
    parts: [
      box([2.8, 0.7, 1.1], [0, 0.35, 0], "plum"),
      box([2.82, 0.05, 1.12], [0, 0.44, 0], "mustard", { outline: false }),
      box([2.92, 0.1, 1.22], [0, 0.74, 0], "teal"),
      box([2.6, 0.04, 0.92], [0, 0.79, 0], "cream", { outline: false }),
      box([0.34, 0.28, 0.24], [-1.0, 0.95, 0.1], "cream-light", { rotDeg: [0, -10, 0] }),
      box([0.34, 0.07, 0.24], [-1.0, 1.12, 0.1], "teal", { rotDeg: [0, -10, 0] }),
      box([0.3, 0.22, 0.22], [-0.6, 0.92, 0.18], "coral", { rotDeg: [0, 6, 0] }),
      box([0.3, 0.06, 0.4], [0.05, 0.84, 0.05], "paper", { rotDeg: [0, 20, 0] }),
      box([0.26, 0.05, 0.34], [-0.25, 0.86, -0.12], "paper", { rotDeg: [0, -12, 0] }),
      cyl(0.06, 0.26, 0.06, [0.55, 0.94, 0.05], "red"),
      cyl(0.06, 0.26, 0.06, [0.7, 0.94, 0.12], "red"),
      cyl(0.03, 0.05, 0.03, [0.55, 1.095, 0.05], "cream-light", { outline: false }),
      cyl(0.03, 0.05, 0.03, [0.7, 1.095, 0.12], "cream-light", { outline: false }),
      box([0.36, 0.3, 0.06], [1.05, 0.98, 0.15], "red", { rotDeg: [-20, 15, 0] }),
      box([0.4, 0.07, 0.3], [0.95, 0.85, -0.2], "mustard"),
    ],
    points: [pt("work", "WORK", [0, 0, -0.88]), pt("talk", "TALK", [0, 0, 0.95], 180, 3)],
  },
  {
    key: "chair.office", kind: "FURNITURE", name: "Office chair", footprint: [0.6, 0.6],
    parts: [
      cyl(0.26, 0.04, 0.28, [0, 0.05, 0], "cream-light"),
      cyl(0.035, 0.32, 0.035, [0, 0.24, 0], "grey", { outline: false }),
      box([0.5, 0.1, 0.48], [0, 0.45, 0.02], "coral"),
      box([0.5, 0.5, 0.1], [0, 0.78, -0.2], "coral"),
      box([0.56, 0.58, 0.05], [0, 0.76, -0.27], "cream-light"),
      box([0.06, 0.2, 0.4], [-0.29, 0.58, 0.0], "cream-light"),
      box([0.06, 0.2, 0.4], [0.29, 0.58, 0.0], "cream-light"),
    ],
  },
  {
    key: "stool.round", kind: "FURNITURE", name: "Round stool", footprint: [0.45, 0.45],
    parts: [cyl(0.2, 0.04, 0.22, [0, 0.03, 0], "wood-dark"), cyl(0.04, 0.38, 0.04, [0, 0.23, 0], "grey", { outline: false }), cyl(0.22, 0.1, 0.22, [0, 0.46, 0], "coral")],
  },
  {
    key: "server.reel", kind: "FURNITURE", name: "Reel server", footprint: [0.7, 0.6],
    parts: [
      box([0.7, 1.9, 0.6], [0, 0.95, 0], "wood-dark"),
      box([0.56, 0.86, 0.02], [0, 1.36, 0.305], "cream"),
      cyl(0.13, 0.03, 0.13, [-0.13, 1.56, 0.33], "coral", { rotDeg: [90, 0, 0] }),
      cyl(0.13, 0.03, 0.13, [0.13, 1.56, 0.33], "mustard", { rotDeg: [90, 0, 0] }),
      cyl(0.04, 0.04, 0.04, [-0.13, 1.56, 0.345], "cream-light", { rotDeg: [90, 0, 0], outline: false }),
      cyl(0.04, 0.04, 0.04, [0.13, 1.56, 0.345], "cream-light", { rotDeg: [90, 0, 0], outline: false }),
      box([0.4, 0.3, 0.02], [0, 1.15, 0.315], "wood", { outline: false }),
      box([0.56, 0.62, 0.02], [0, 0.5, 0.305], "cream-dark"),
      box([0.06, 0.03, 0.01], [-0.18, 1.0, 0.32], "screen", { glow: true, ...flat }),
      box([0.06, 0.03, 0.01], [-0.08, 1.0, 0.32], "mustard", { glow: true, ...flat }),
    ],
  },
  {
    key: "locker.tall", kind: "FURNITURE", name: "Tall locker", footprint: [0.6, 0.5],
    parts: [
      box([0.6, 2.1, 0.5], [0, 1.05, 0], "plum"),
      box([0.5, 0.9, 0.02], [0, 1.55, 0.255], "wood-dark", { outline: false }),
      box([0.5, 0.9, 0.02], [0, 0.55, 0.255], "wood-dark", { outline: false }),
      box([0.05, 0.16, 0.02], [0.18, 1.55, 0.27], "mustard", { outline: false }),
      box([0.05, 0.16, 0.02], [0.18, 0.55, 0.27], "mustard", { outline: false }),
      box([0.3, 0.03, 0.01], [0, 1.9, 0.27], "cream-dark", { outline: false }),
    ],
  },
  {
    key: "copier", kind: "FURNITURE", name: "Copier", footprint: [0.8, 0.6],
    parts: [
      box([0.8, 0.88, 0.6], [0, 0.44, 0], "cream-light"),
      box([0.82, 0.08, 0.62], [0, 0.92, 0], "cream-dark"),
      box([0.5, 0.02, 0.36], [0, 0.97, 0], "paper"),
      box([0.4, 0.08, 0.02], [0.1, 0.62, 0.305], "plum", { outline: false }),
      box([0.6, 0.3, 0.02], [0, 0.25, 0.305], "cream-dark", { outline: false }),
    ],
  },
  {
    key: "sideboard", kind: "FURNITURE", name: "Sideboard", footprint: [1.8, 0.55],
    parts: [
      box([1.8, 0.8, 0.55], [0, 0.4, 0], "wood"),
      box([1.84, 0.05, 0.59], [0, 0.82, 0], "cream"),
      box([1.82, 0.04, 0.57], [0, 0.78, 0], "mustard", { outline: false }),
      box([0.02, 0.6, 0.01], [-0.3, 0.38, 0.28], "wood-dark", { outline: false }),
      box([0.02, 0.6, 0.01], [0.3, 0.38, 0.28], "wood-dark", { outline: false }),
      box([0.34, 0.3, 0.34], [0.5, 1.0, 0], "teal"),
      ...[0, 1, 2, 3, 4].map((i): Part => box([0.04, 0.2, 0.01], [0.38 + i * 0.06, 1.0, 0.175], "cream-light", { outline: false })),
      box([0.4, 0.06, 0.3], [-0.45, 0.88, 0.02], "teal-light", { rotDeg: [0, 12, 0] }),
      box([0.3, 0.12, 0.22], [-0.05, 0.91, 0], "plum"),
    ],
  },
  {
    key: "board.map", kind: "DECORATION_3D", name: "Operations map", footprint: [3, 0.12], walkable: true,
    parts: [
      box([3, 1.5, 0.08], [0, 1.75, 0], "wood-dark"),
      box([2.8, 1.3, 0.02], [0, 1.75, 0.05], "#B9B07A", { outline: false }),
      box([1.0, 0.7, 0.01], [-0.5, 1.7, 0.062], "#8FA463", { ...flat }),
      box([0.8, 0.5, 0.01], [0.6, 1.9, 0.062], "#A7B880", { ...flat }),
      cyl(0.28, 0.012, 0.28, [-0.3, 1.75, 0.07], "sky", { rotDeg: [90, 0, 0], ...flat }),
      cyl(0.18, 0.012, 0.18, [0.85, 1.6, 0.07], "red", { rotDeg: [90, 0, 0], ...flat }),
      cyl(0.11, 0.014, 0.11, [0.85, 1.6, 0.072], "#B9B07A", { rotDeg: [90, 0, 0], ...flat }),
      ...([[-1.15, 2.2, "mustard"], [-0.95, 1.3, "coral"], [0.15, 2.25, "mustard"], [1.15, 2.15, "sky"], [0.3, 1.25, "mustard"], [-1.2, 1.55, "teal-light"]] as const)
        .map(([x, y, c]): Part => box([0.14, 0.12, 0.01], [x, y, 0.07], c, { ...flat })),
      box([0.6, 0.06, 0.01], [-0.2, 2.35, 0.07], "teal", { ...flat }),
    ],
  },
  {
    key: "board.white", kind: "DECORATION_3D", name: "Whiteboard", footprint: [1.6, 0.1], walkable: true,
    parts: [
      box([1.6, 1.2, 0.06], [0, 1.7, 0], "cream-dark"),
      box([1.48, 1.08, 0.02], [0, 1.7, 0.035], "paper", { outline: false }),
      ...[0, 1, 2, 3].map((i): Part => box([0.1, 0.12 + i * 0.1, 0.01], [-0.5 + i * 0.16, 1.4 + (0.12 + i * 0.1) / 2, 0.05], "plum", { ...flat })),
      box([0.5, 0.02, 0.01], [0.35, 1.85, 0.05], "plum", { rotDeg: [0, 0, 25], ...flat }),
      box([0.5, 0.02, 0.01], [0.35, 1.6, 0.05], "coral", { rotDeg: [0, 0, -15], ...flat }),
      box([0.24, 0.16, 0.01], [0.5, 2.05, 0.05], "plum", { ...flat }),
    ],
  },
  {
    key: "window.tall", kind: "STRUCTURE", name: "Window", footprint: [1.4, 0.12], walkable: true,
    parts: [
      box([1.4, 1.7, 0.1], [0, 1.55, 0], "cream-light"),
      box([0.58, 0.72, 0.02], [-0.32, 1.95, 0.05], "light", { glow: true, outline: false }),
      box([0.58, 0.72, 0.02], [0.32, 1.95, 0.05], "light", { glow: true, outline: false }),
      box([0.58, 0.72, 0.02], [-0.32, 1.15, 0.05], "light", { glow: true, outline: false }),
      box([0.58, 0.72, 0.02], [0.32, 1.15, 0.05], "light", { glow: true, outline: false }),
    ],
  },
  {
    key: "plant.pot", kind: "DECORATION_3D", name: "Potted plant", footprint: [0.45, 0.45],
    parts: [
      cyl(0.19, 0.36, 0.14, [0, 0.18, 0], "teal"),
      ball([0.28, 0.32, 0.28], [0, 0.62, 0], "leaf"),
      ball([0.18, 0.2, 0.18], [0.14, 0.82, 0.06], "leaf-dark"),
      ball([0.15, 0.17, 0.15], [-0.13, 0.78, -0.05], "leaf-dark"),
    ],
  },
  {
    key: "rug.green", kind: "DECORATION_3D", name: "Rug", footprint: [3.6, 2.2], walkable: true,
    parts: [box([3.6, 0.016, 2.2], [0, 0.008, 0], "wood-dark", { ...flat }), box([3.36, 0.02, 1.96], [0, 0.012, 0], "#7E8F4E", { ...flat })],
  },
  {
    key: "table.meeting", kind: "FURNITURE", name: "Meeting table", footprint: [1.4, 1.4],
    parts: [
      cyl(0.36, 0.04, 0.38, [0, 0.03, 0], "wood-dark"),
      cyl(0.08, 0.66, 0.08, [0, 0.36, 0], "wood-dark", { outline: false }),
      cyl(0.72, 0.06, 0.72, [0, 0.69, 0], "teal"),
      cyl(0.68, 0.04, 0.68, [0, 0.735, 0], "cream", { outline: false }),
      box([0.3, 0.01, 0.22], [0.1, 0.76, 0.1], "paper", { rotDeg: [0, 25, 0], ...flat }),
    ],
    points: [pt("seat-a", "TALK", [0.95, 0, 0], 90), pt("seat-b", "TALK", [0, 0, 0.95], 0), pt("seat-c", "TALK", [-0.95, 0, 0], -90)],
  },
  {
    key: "coffee.station", kind: "FURNITURE", name: "Coffee corner", footprint: [1.2, 0.55],
    parts: [
      box([1.2, 0.86, 0.55], [0, 0.43, 0], "teal"),
      box([1.24, 0.05, 0.59], [0, 0.885, 0], "cream"),
      box([0.34, 0.42, 0.32], [-0.3, 1.12, -0.04], "plum"),
      box([0.2, 0.06, 0.06], [-0.3, 1.0, 0.14], "wood-dark", { outline: false }),
      box([0.05, 0.05, 0.01], [-0.2, 1.24, 0.125], "red", { glow: true, ...flat }),
      cyl(0.05, 0.1, 0.05, [0.15, 0.96, 0.05], "cream-light"),
      cyl(0.05, 0.1, 0.05, [0.32, 0.96, -0.05], "coral"),
    ],
    points: [pt("rest", "REST", [0, 0, 0.75], 180, 2)],
  },
  {
    key: "owner.terminal", kind: "FURNITURE", name: "Owner request point", footprint: [0.6, 0.5],
    parts: [
      box([0.5, 1.0, 0.4], [0, 0.5, 0], "cream"),
      box([0.54, 0.05, 0.44], [0, 1.0, 0], "mustard", { outline: false }),
      box([0.46, 0.32, 0.06], [0, 1.2, 0.05], "plum", { rotDeg: [-20, 0, 0] }),
      box([0.38, 0.24, 0.01], [0, 1.21, 0.09], "screen", { rotDeg: [-20, 0, 0], glow: true, outline: false }),
      box([0.3, 0.08, 0.01], [0, 0.7, 0.205], "coral", { outline: false }),
    ],
    points: [pt("owner", "OWNER_REQUEST", [0, 0, 0.65], 180, 3)],
  },
];

export interface StarterPlacement {
  id: string;
  asset: string;
  x: number;
  z: number;
  yaw?: number;
  scale?: Vec3;
  label?: string;
}

/** Room: 12 m × 10 m. Back walls run along x=0 and z=0; the default camera looks in from +X/+Z. */
export const STARTER_PLACEMENTS: StarterPlacement[] = [
  { id: "window-1", asset: "window.tall", x: 2.6, z: 0.06 },
  { id: "map", asset: "board.map", x: 5.8, z: 0.06 },
  { id: "whiteboard", asset: "board.white", x: 8.6, z: 0.05 },
  { id: "copier", asset: "copier", x: 0.95, z: 0.4 },
  { id: "plant-back", asset: "plant.pot", x: 3.85, z: 0.35 },
  { id: "locker-1", asset: "locker.tall", x: 10.0, z: 0.3 },
  { id: "locker-2", asset: "locker.tall", x: 10.62, z: 0.3 },
  { id: "locker-3", asset: "locker.tall", x: 11.24, z: 0.3 },
  { id: "server-1", asset: "server.reel", x: 0.35, z: 1.95, yaw: 90 },
  { id: "server-2", asset: "server.reel", x: 0.35, z: 2.75, yaw: 90 },
  { id: "sideboard", asset: "sideboard", x: 0.33, z: 5.4, yaw: 90 },
  { id: "coffee", asset: "coffee.station", x: 0.33, z: 8.2, yaw: 90, label: "Coffee corner" },
  { id: "plant-corner", asset: "plant.pot", x: 0.45, z: 9.45 },
  { id: "rug-command", asset: "rug.green", x: 6.0, z: 2.15 },
  { id: "command-desk", asset: "desk.command", x: 6.0, z: 2.55, label: "Command desk" },
  { id: "chair-command", asset: "chair.office", x: 6.0, z: 1.3 },
  { id: "rug-research", asset: "rug.green", x: 3.25, z: 6.45, scale: [1.12, 1, 2.3] },
  { id: "rug-production", asset: "rug.green", x: 8.3, z: 6.45, scale: [1.12, 1, 2.3] },
  { id: "meeting", asset: "table.meeting", x: 10.2, z: 3.0, label: "Meeting table" },
  { id: "stool-1", asset: "stool.round", x: 11.15, z: 3.0 },
  { id: "stool-2", asset: "stool.round", x: 10.2, z: 3.95 },
  { id: "stool-3", asset: "stool.round", x: 9.25, z: 3.0 },
  { id: "owner", asset: "owner.terminal", x: 11.3, z: 5.6, label: "Owner request point" },
  { id: "plant-front", asset: "plant.pot", x: 11.45, z: 9.4 },
];

const ROWS: { prefix: string; asset: string; label: string; xs: number[] }[] = [
  { prefix: "research", asset: "desk.research", label: "Research", xs: [2.35, 4.15] },
  { prefix: "production", asset: "desk.production", label: "Production", xs: [7.4, 9.2] },
];
const ROW_Z = [5.35, 7.95];

for (const row of ROWS) {
  let n = 1;
  for (const z of ROW_Z) {
    for (const x of row.xs) {
      STARTER_PLACEMENTS.push({ id: `${row.prefix}-desk-${n}`, asset: row.asset, x, z, label: `${row.label} ${n}` });
      STARTER_PLACEMENTS.push({ id: `${row.prefix}-chair-${n}`, asset: "chair.office", x, z: z - 1.05 });
      n++;
    }
  }
}

export const STARTER_WORKSTATIONS: { id: string; label: string; objectId: string }[] = [
  { id: "command", label: "Command desk", objectId: "command-desk" },
  ...ROWS.flatMap((r) => [1, 2, 3, 4].map((n) => ({ id: `${r.prefix}-${n}`, label: `${r.label} ${n}`, objectId: `${r.prefix}-desk-${n}` }))),
];

/** Builds the layout JSON once the company's asset rows exist. */
export function buildStarterLayout(refs: Map<string, { assetId: string; versionId: string }>): LayoutData {
  const ref = (key: string) => {
    const r = refs.get(key);
    if (!r) throw new Error(`starter asset ${key} missing`);
    return r;
  };
  return {
    schemaVersion: 1,
    floors: [{
      id: "main", name: "Main floor", width: 12, depth: 10, tile: 1, wallHeight: 3,
      palette: { floorA: "floor", floorB: "floor-dark", wall: "cream", wallTrim: "cream-dark", baseboard: "wood-dark" },
    }],
    objects: STARTER_PLACEMENTS.map((p) => ({
      id: p.id, assetId: ref(p.asset).assetId, assetVersionId: ref(p.asset).versionId, floorId: "main",
      position: [p.x, 0, p.z], rotation: yawQuat(p.yaw ?? 0), scale: p.scale ?? [1, 1, 1], ...(p.label ? { label: p.label } : {}),
    })),
    workstations: STARTER_WORKSTATIONS.map((w) => ({ ...w, pointId: "work" })),
    spawn: { floorId: "main", position: [6.0, 0, 9.2] },
    lightPreset: "warm-afternoon",
  };
}
