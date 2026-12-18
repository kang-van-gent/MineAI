# ADR-0007: Live office rendering, hybrid assets and one-image characters

Date: 2026-12-17 · Status: accepted

## Context
Spec §10–§12 asks for a 2.5D anime office (orthographic iso camera, toon look, thick dark outlines, warm palette)
that is fully data-driven, works with no external art, and turns one uploaded image into a usable avatar without external AI.
The owner chose a **hybrid** approach: ship a built-in look now, and swap any piece for owner art later with no code change.

## Decisions
1. **Every asset is a versioned record.** `assets` + immutable `asset_versions` (DB trigger). A version's `spec` is one of:
   - `procedural`: toon primitives (box/cylinder/sphere/cone) with colour tokens, footprint and interaction points. The starter kit is
     ~18 original pieces in this form (`packages/engine/src/office-starter.ts`), copied into **every** new company.
   - `sprite2d`: an owner image shown upright and facing the camera, standing on the same footprint.
   - `character2d`: the single-image character manifest (subset of spec §11.4).
2. **Layouts pin versions.** A published `layout_revisions` row is immutable; objects reference `assetVersionId`. Replacing art creates
   a new version; the office changes only when the owner applies it, which publishes a new revision atomically. Reverting is applying
   an older version. A version that drops a seat point used by a workstation fails validation and the whole command rolls back.
3. **Server-side layout validation** (`company-core/layout.ts`): same-company references, finite and bounded transforms, yaw-only
   rotation, unique ids, workstations on real WORK/SIT points inside the floor. Publishing never removes an occupied workstation.
4. **Workstations**: `agents.workstation_id` with a partial unique index (one agent per desk). Archive frees the seat.
5. **Characters are appearance only.** `agents.character_version_id`; changing it emits `agent.character_assigned` and never touches
   tasks, config versions, runtime or memory. Agents without one get a **generated placeholder chibi** drawn in the browser from the
   agent id and department (deterministic, original).
6. **Uploads**: raw image body ≤ 8 MiB, ≤ 4096 px. The type comes from magic bytes and header parsing
   (`company-core/image.ts`), never from Content-Type or name; SVG, GIF and animated WebP are rejected. Bytes are content-addressed
   (`companyId/sha256`) in a `FileStorage` (local disk now, `FILE_STORAGE_DIR`; S3/MinIO later). Files are served only to members,
   with `nosniff`, `CSP: default-src 'none'; sandbox`, immutable private caching.
7. **Image processing is local.** Trim, foot-pivot suggestion and optional plain-background removal (border flood fill) run in the
   browser. The original is kept next to the processed PNG. No external AI call exists in this path.
8. **Rendering** (React Three Fiber): orthographic camera at 35° elevation and 45° yaw, rotation in 90° steps, pan, zoom within bounds,
   reset, and focus on an agent. `MeshToonMaterial` with a three-step ramp, inverted-hull ink outlines (drei `Outlines`), one warm
   directional light with PCF shadows, and walls that hide when they face away from the camera (cutaway).
   - **Sprites are upright and turn to face the camera (yaw only), stretched by 1/cos(elevation).** A card fully facing the camera
     was tried first and failed visually: tall props behind a character (chair backs) won the depth test and covered faces. Upright
     cards give physically correct occlusion (a desk in front hides legs, a chair behind never covers the face), and the stretch keeps
     the art's proportions on screen under the fixed tilt. `facing: "camera"` and `"billboard-y"` both use this; `"fixed"` does not turn.
9. **Behaviour comes only from business state** (`apps/web/lib/office-behavior.ts`, unit-tested). Priority: emergency stop > waiting human/error >
   running (latest real `runtime.*` event picks work vs think) > queued > idle. Celebrate and shake are one-shot reactions to real
   `task.completed` / `task.failed` events. Idle sway is the only ambient motion and is labelled decorative. Reduced-motion mode is supported.

## Consequences / not yet done
- No pathfinding: a seat change glides the character straight across (B3). Meetings, the owner-station walk and a builder (B4) come later.
- Procedural furniture is a few hundred draw calls with outlines; fine on desktop, instancing/merging later if needed.
- `prisma migrate dev` keeps proposing to drop the hand-written FKs; strip those `DROP CONSTRAINT` lines from generated migrations.
- Sprite props are flat cards. Painted isometric furniture looks best drawn at the office's camera angle.
