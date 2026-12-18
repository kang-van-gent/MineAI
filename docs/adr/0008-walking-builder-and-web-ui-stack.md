# ADR-0008: Walking, Office Builder drafts, GLB models and the web UI stack

Date: 2026-12-17 · Status: accepted

## Context
Milestone B3/B4 (spec §10.4, §12.2) needs three things. Characters should walk between real locations, a waiting agent should come
to the owner, and the owner should edit the office in the browser and publish safely. The owner also asked for the web UI to use
**Tailwind CSS, GSAP and lucide icons**.

## Decisions
1. **One navigation implementation for server and browser.** `@aicos/company-core/nav` is pure TypeScript and browser-safe:
   - Footprints become blocked cells: 0.25 m grid, 0.12 m body radius, 0.18 m wall margin.
   - Routes use A* with 8 directions and no corner cutting, then line-of-sight smoothing.
   - Seats sit in tight gaps, so a route ends at the nearest free cell and steps straight in.

   The server uses it to refuse layouts where a workstation cannot be reached from the entrance. The scene uses it to walk characters.
2. **Where an agent stands is derived only from persisted state** (`apps/web/components/office/walk.ts`, unit-tested):
   - It stands at its workstation, or at the entrance line if it has none.
   - A `WAITING_HUMAN` agent goes to an `OWNER_REQUEST` point, which has `capacity` slots. Slots are given out in the office's agent order.
   - Agents that get no slot wait at their desk with the badge.
   - With no route, the agent stands at a fallback spot and shows "can't reach".

   The scene walks only when that derived goal changes. Animation never feeds back into business state.
3. **Build mode is a server-side draft:**
   - The draft lives in four columns on `office_layouts`: `draft`, `draft_base_revision`, `draft_updated_at` and `draft_updated_by`.
   - Any well-formed draft can be saved (debounced autosave). Problems are reported, not enforced.
   - Publishing requires a valid draft and an unchanged published revision; otherwise it returns `VERSION_CONFLICT` and the owner discards and rebuilds.
   - Publishing reuses the same validation as `PUT /office/layout`: references, transforms, seats, footprint overlaps (separating axis), reachability, and no removal of an occupied workstation.
   - The browser runs the same checks instantly to highlight overlaps.
   - Undo/redo is a client-side stack of layout snapshots.
4. **Freeing a desk is explicit.** Deleting an occupied desk asks first. The owner then unassigns the agent, which is a real command and event, and the agent walks to the entrance. Only after that does the desk leave the draft.
5. **GLB models are accepted only when they are self-contained and checked from their bytes** (`sniffGlb`):
   - glTF 2.0 binary.
   - No external or data URIs.
   - Extensions from an allowlist (no Draco or Meshopt, so no decoder is downloaded).
   - At most 300k triangles and 5000 nodes.

   The browser loads them without decoders, centres them on their footprint, puts the base on the floor, and redraws them with the room's toon ramp and ink outlines.
6. **Character bubbles are one DOM layer, not one React root per character.** drei `Html` creates a separate React root for each character, and its synchronous unmount raced the React StrictMode double mount: a bubble could go blank. Now characters publish a 3D anchor and their bubble state, and one frame loop in the canvas positions every bubble.
7. **Web UI stack:**
   - Tailwind CSS v4 handles styling (tokens live in `globals.css`).
   - lucide-react provides every icon. Behaviour icons are keys such as `tool`, `think` and `human`, mapped in `components/office/icons.tsx`.
   - GSAP with `@gsap/react` `useGSAP` handles UI motion only (`lib/motion.ts`): page fade, drawer and panel slide-ins, modal pop, and the bubble pop when real state changes.
   - Motion is skipped when the OS asks for reduced motion or the in-app toggle is on.
   - Character movement runs in the render loop (`useFrame`), not GSAP, so it always follows the derived goal.
8. **Committed browser tests.** The suite is `tests/e2e/*.spec.ts`, run with `pnpm test:e2e`.
   - It runs on a disposable stack (`tests/e2e/stack.mjs`): an `*_e2e` database that is reset and seeded each run, Redis DB 1, a separate file store, api on :4100 and web on :3100.
   - It refuses any database name that does not end in `_e2e`.
   - The scene exposes a read-only probe (`window.__office`) only when built with `NEXT_PUBLIC_E2E=1`. Tests use it to aim clicks.

## Consequences
- Moving a desk can no longer silently block a seat: the publish fails with a readable reason, and the builder shows it before saving.
- A draft created before someone else published cannot be published. This is safe but strict; merging drafts is not supported.
- Walking is visible but simple: whole-image bob, no walk-cycle frames.
- Characters in build mode stay at their published positions (dimmed). A draft never moves anyone.
