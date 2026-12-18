import { z } from "zod";

/**
 * Office, asset and character contracts (spec §10–§12). Everything the scene draws is data:
 * a layout references versioned assets; an asset version is either procedural toon geometry
 * (built-in, no art needed) or an image sprite (owner art). Swapping one for the other is a
 * new asset version, never a code change.
 */

/** Proposed, editable art tokens (spec §10.1). Parts may use a token name or a #hex color. */
export const ART_TOKENS = {
  cream: "#EAD5AE",
  "cream-light": "#F6EBD5",
  "cream-dark": "#D2B68E",
  teal: "#487F76",
  "teal-light": "#6FA59A",
  "teal-dark": "#35625B",
  coral: "#BD746C",
  "coral-dark": "#8E4F4B",
  outline: "#3F303E",
  floor: "#C2A38C",
  "floor-dark": "#A88B78",
  light: "#FFE3AE",
  wood: "#8A5A4A",
  "wood-dark": "#5E3C38",
  plum: "#6B4553",
  paper: "#FFF8EC",
  screen: "#9FD37A",
  "screen-dark": "#4E7A43",
  leaf: "#7FA65A",
  "leaf-dark": "#55743F",
  mustard: "#E2A84B",
  red: "#C9504A",
  sky: "#7FA7C9",
  grey: "#8C7F86",
} as const;
export type ArtToken = keyof typeof ART_TOKENS;

const finite = z.number().finite();
export const Vec3 = z.tuple([finite, finite, finite]);
export type Vec3 = z.infer<typeof Vec3>;
export const Quat = z.tuple([finite, finite, finite, finite]);
export type Quat = z.infer<typeof Quat>;
const Color = z.string().regex(/^(#[0-9a-fA-F]{6}|[a-z][a-z-]{1,23})$/, "token name or #rrggbb");
const Id = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, "lowercase id");

/** Interaction points live in the asset's local space (spec §10.5). */
export const InteractionKind = ["APPROACH", "SIT", "WORK", "TALK", "READ", "REST", "EXIT", "STAND", "OWNER_REQUEST"] as const;
export type InteractionKind = (typeof InteractionKind)[number];
export const InteractionPointSchema = z.object({
  id: Id,
  kind: z.enum(InteractionKind),
  at: Vec3,
  facingDeg: finite.default(0),
  capacity: z.number().int().min(1).max(16).default(1),
});
export type InteractionPoint = z.infer<typeof InteractionPointSchema>;

/** One primitive of a procedural toon asset. Sizes in meters, local to the asset, y up from floor. */
export const PartSchema = z.object({
  shape: z.enum(["box", "cylinder", "sphere", "cone"]),
  /** box: [w,h,d]; cylinder/cone: [radiusTop, h, radiusBottom]; sphere: [rx, ry, rz]. */
  size: Vec3,
  /** Center of the part. */
  at: Vec3,
  rotDeg: Vec3.optional(),
  color: Color,
  /** Ink outline (inverted hull). Off for tiny or flat decals. */
  outline: z.boolean().default(true),
  /** Unlit (screens, light panels). */
  glow: z.boolean().default(false),
  castShadow: z.boolean().default(true),
});
export type Part = z.infer<typeof PartSchema>;

const Footprint = z.tuple([z.number().positive().max(20), z.number().positive().max(20)]);
const Pivot = z.object({ x: z.number().min(0).max(1), y: z.number().min(0).max(1) });

export const ProceduralSpecSchema = z.object({
  renderer: z.literal("procedural"),
  footprint: Footprint,
  parts: z.array(PartSchema).min(1).max(80),
  points: z.array(InteractionPointSchema).max(16).default([]),
  /** Decorations that don't block walking (rugs, wall boards). */
  walkable: z.boolean().default(false),
});

/** Owner art for a prop: a flat image shown facing the camera, feet/base at the pivot. */
export const SpriteSpecSchema = z.object({
  renderer: z.literal("sprite2d"),
  fileId: z.string().uuid(),
  pixelWidth: z.number().int().positive().max(4096),
  pixelHeight: z.number().int().positive().max(4096),
  heightMeters: z.number().min(0.05).max(10),
  pivot: Pivot.default({ x: 0.5, y: 0 }),
  facing: z.enum(["camera", "billboard-y", "fixed"]).default("camera"),
  footprint: Footprint,
  points: z.array(InteractionPointSchema).max(16).default([]),
  walkable: z.boolean().default(false),
});

/**
 * Owner 3D model (self-contained binary glTF). Rendered with toon materials so it matches the room.
 * The model is centred on its footprint, base on the floor, then uniformly scaled.
 */
export const GlbSpecSchema = z.object({
  renderer: z.literal("glb"),
  fileId: z.string().uuid(),
  footprint: Footprint,
  scale: z.number().min(0.001).max(1000).default(1),
  /** Rotate the model so its front faces +Z, in degrees about Y. */
  yawOffsetDeg: finite.default(0),
  toon: z.boolean().default(true),
  points: z.array(InteractionPointSchema).max(16).default([]),
  walkable: z.boolean().default(false),
});
export type GlbSpec = z.infer<typeof GlbSpecSchema>;

/** Procedural whole-image motion presets (spec §11.1 step 5). Not articulated animation. */
export const MotionPreset = ["none", "breathe", "bob", "work-bob", "think-tilt", "celebrate", "shake"] as const;
export type MotionPreset = (typeof MotionPreset)[number];

export const LicenseSchema = z.object({
  type: z.enum(["owner-created", "owner-licensed", "generated", "builtin-original", "other"]),
  source: z.string().max(300).default(""),
  attribution: z.string().max(300).default(""),
});

/** Character manifest v1 subset for single-image import (spec §11.4). */
export const CharacterSpecSchema = z.object({
  renderer: z.literal("character2d"),
  fileId: z.string().uuid(),
  originalFileId: z.string().uuid().nullable().default(null),
  pixelWidth: z.number().int().positive().max(4096),
  pixelHeight: z.number().int().positive().max(4096),
  heightMeters: z.number().min(0.3).max(3).default(1.2),
  pivot: Pivot.default({ x: 0.5, y: 0 }),
  directionMode: z.enum(["billboard-y", "fixed"]).default("billboard-y"),
  flipX: z.boolean().default(false),
  animations: z.object({
    idle: z.enum(MotionPreset).default("breathe"),
    working: z.enum(MotionPreset).default("work-bob"),
    thinking: z.enum(MotionPreset).default("think-tilt"),
    success: z.enum(MotionPreset).default("celebrate"),
    error: z.enum(MotionPreset).default("shake"),
  }).default({}),
});
export type CharacterSpec = z.infer<typeof CharacterSpecSchema>;

export const AssetSpecSchema = z.discriminatedUnion("renderer", [ProceduralSpecSchema, SpriteSpecSchema, GlbSpecSchema, CharacterSpecSchema]);
export type AssetSpec = z.infer<typeof AssetSpecSchema>;
export type ProceduralSpec = z.infer<typeof ProceduralSpecSchema>;
export type SpriteSpec = z.infer<typeof SpriteSpecSchema>;

export const AssetKind = ["FURNITURE", "STRUCTURE", "DECORATION_2D", "DECORATION_3D", "CHARACTER"] as const;
export type AssetKind = (typeof AssetKind)[number];

// ---------------------------------------------------------------- layout

export const FloorSchema = z.object({
  id: Id,
  name: z.string().min(1).max(60),
  width: z.number().min(4).max(60),
  depth: z.number().min(4).max(60),
  tile: z.union([z.literal(0.5), z.literal(1)]).default(1),
  wallHeight: z.number().min(1.5).max(6).default(3),
  palette: z.object({ floorA: Color, floorB: Color, wall: Color, wallTrim: Color, baseboard: Color }).default({
    floorA: "floor", floorB: "floor-dark", wall: "cream", wallTrim: "cream-dark", baseboard: "wood-dark",
  }),
});

export const LayoutObjectSchema = z.object({
  id: Id,
  assetId: z.string().uuid(),
  /** Pinned: replacing an asset's art never changes a published layout until the owner applies it. */
  assetVersionId: z.string().uuid(),
  floorId: Id,
  position: Vec3,
  rotation: Quat.default([0, 0, 0, 1]),
  scale: Vec3.default([1, 1, 1]),
  label: z.string().max(60).optional(),
});
export type LayoutObject = z.infer<typeof LayoutObjectSchema>;

export const WorkstationSchema = z.object({
  id: Id,
  label: z.string().min(1).max(60),
  objectId: Id,
  /** A WORK/SIT point of the object's asset. */
  pointId: Id,
});
export type Workstation = z.infer<typeof WorkstationSchema>;

export const LayoutDataSchema = z.object({
  schemaVersion: z.literal(1),
  floors: z.array(FloorSchema).min(1).max(8),
  objects: z.array(LayoutObjectSchema).max(500),
  workstations: z.array(WorkstationSchema).max(200),
  /** Where agents without a workstation (or with an unreachable one) stand. */
  spawn: z.object({ floorId: Id, position: Vec3 }),
  lightPreset: z.enum(["warm-afternoon", "soft-morning", "night-shift"]).default("warm-afternoon"),
});
export type LayoutData = z.infer<typeof LayoutDataSchema>;

// ---------------------------------------------------------------- DTOs

export const PublishLayoutDto = z.object({ expectedRevision: z.number().int().min(0), data: LayoutDataSchema, note: z.string().max(200).optional() });
export const AssignWorkstationDto = z.object({ workstationId: Id.nullable() });
export const AssignCharacterDto = z.object({ assetVersionId: z.string().uuid().nullable() });

export const CreateCharacterDto = z.object({
  name: z.string().min(1).max(80),
  spec: CharacterSpecSchema,
  license: LicenseSchema.default({ type: "owner-created", source: "owner upload", attribution: "" }),
  assignToAgentId: z.string().uuid().optional(),
});

/** New version of an existing asset, e.g. replace a procedural desk with owner art. */
export const CreateAssetVersionDto = z.object({
  spec: AssetSpecSchema,
  license: LicenseSchema.optional(),
  /** Furniture: upgrade the published layout's pinned refs. Characters: move every agent using this character. */
  apply: z.boolean().default(false),
});
export const ApplyAssetVersionDto = z.object({ assetVersionId: z.string().uuid() });

/** New placeable asset from owner art (2D prop image or GLB model). Characters use CreateCharacterDto. */
export const CreateAssetDto = z.object({
  name: z.string().min(1).max(80),
  kind: z.enum(["FURNITURE", "DECORATION_2D", "DECORATION_3D", "STRUCTURE"]),
  spec: z.discriminatedUnion("renderer", [SpriteSpecSchema, GlbSpecSchema]),
  license: LicenseSchema,
});

/** Build mode: drafts can be saved while invalid; only validated drafts publish (spec §3.2, §12.2). */
export const SaveDraftDto = z.object({ baseRevision: z.number().int().min(0), data: LayoutDataSchema });
export const PublishDraftDto = z.object({ expectedRevision: z.number().int().min(0), note: z.string().max(200).optional() });

export const IMAGE_UPLOAD = { maxBytes: 8 * 1024 * 1024, maxDimension: 4096, mimes: ["image/png", "image/webp", "image/jpeg"] as const };
export const MODEL_UPLOAD = { maxBytes: 16 * 1024 * 1024, mime: "model/gltf-binary" as const };
/** Largest body the upload route accepts (the engine then applies the per-type limit). */
export const UPLOAD_MAX_BYTES = Math.max(IMAGE_UPLOAD.maxBytes, MODEL_UPLOAD.maxBytes);

/** Navigation grid defaults (spec §10.4): cell size and body radius in meters. */
export const NAV = { cell: 0.25, radius: 0.12, wallMargin: 0.18, maxSeatReach: 1.4, walkSpeed: 1.3 } as const;

// ---------------------------------------------------------------- geometry helpers (pure, shared by server + scene)

/** Rotates v by unit quaternion q. */
export function rotateByQuat(q: Quat, v: Vec3): Vec3 {
  const [x, y, z, w] = q;
  const [vx, vy, vz] = v;
  const ix = w * vx + y * vz - z * vy;
  const iy = w * vy + z * vx - x * vz;
  const iz = w * vz + x * vy - y * vx;
  const iw = -x * vx - y * vy - z * vz;
  return [ix * w + iw * -x + iy * -z - iz * -y, iy * w + iw * -y + iz * -x - ix * -z, iz * w + iw * -z + ix * -y - iy * -x];
}

/** Local asset point → world position for a placed object. */
export function objectPointToWorld(o: Pick<LayoutObject, "position" | "rotation" | "scale">, local: Vec3): Vec3 {
  const s: Vec3 = [local[0] * o.scale[0], local[1] * o.scale[1], local[2] * o.scale[2]];
  const r = rotateByQuat(o.rotation, s);
  return [o.position[0] + r[0], o.position[1] + r[1], o.position[2] + r[2]];
}

/** Yaw (degrees, about +Y) → quaternion. UI edits degrees; layouts persist quaternions (spec §10.2). */
export function yawQuat(deg: number): Quat {
  const h = (deg * Math.PI) / 360;
  return [0, Math.sin(h), 0, Math.cos(h)];
}

export function quatYawDeg(q: Quat): number {
  return (Math.atan2(2 * (q[3] * q[1] + q[0] * q[2]), 1 - 2 * (q[1] * q[1] + q[0] * q[0])) * 180) / Math.PI;
}
