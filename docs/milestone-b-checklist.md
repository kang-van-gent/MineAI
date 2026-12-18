# Milestone B checklist: first playable 2.5D office

Status: **B1–B4 are implemented and verified.** Decisions: [ADR-0007](adr/0007-office-rendering-and-assets.md)
(rendering, hybrid assets, one-image characters) and [ADR-0008](adr/0008-walking-builder-and-web-ui-stack.md) (walking, builder
drafts, GLB, Tailwind + GSAP + lucide).

## Results from the verification run (2026-12-17)
- `pnpm typecheck`: all 8 packages and the e2e specs pass.
- `pnpm test`: **123/123**. This includes the new tests:
  - Navigation: 6.
  - Builder engine: 6.
  - Builder over HTTP: 2.
  - Web walking planner: 5.
  - Web builder operations: 4.
- `next build`: passes.
- `pnpm test:e2e` (Playwright, Chrome, disposable `aicos_e2e` stack): **8/8**.
  - The office loads every agent with lucide status icons.
  - A running mock task shows a real activity bubble, and the inspector shows the task.
  - A `needs_human` task makes the agent walk to the owner point. Completing the human task makes it walk back to its desk.
  - One PNG becomes an avatar through the import dialog, and the agent's identity is unchanged.
  - Desk art can be replaced with an image and reverted.
  - Builder: place a plant, drag it, undo and redo. An overlap is reported and blocks publishing. Publish, refresh, and the change is still there.
  - Builder: upload a GLB model and a 2D prop, place both, and publish.
  - Builder: deleting an occupied desk asks first, frees the seat, and the layout publishes.

## Work packages
| Item | State | Evidence |
|---|---|---|
| B1 starter room, toon art direction, camera, selection | done | 18 original procedural assets. Orthographic 35°/45° camera with rotation, pan, zoom, reset and focus; wall cutaway |
| B2 one-image avatar import + billboard + motion presets | done | Local trim, pivot and background removal. Server checks the type from the bytes |
| B3 workstation assignment, state mapping, occlusion | done | One agent per desk (DB index). `office-behavior.ts` is tested |
| B3 pathfinding, walking, owner-station walk | done | Shared grid A* (`company-core/nav`). `walk.ts` derives goals from persisted state only; the walk follows the route at 1.3 m/s; blocked routes fall back to a standing spot |
| B4 builder: add/move/rotate/duplicate/delete, snap, undo/redo | done | Build mode (owner only) has a catalog with search, a ghost preview and 0 / 0.25 / 0.5 m snap. Keyboard: R, Ctrl+Z/Y, Ctrl+D, Del, Esc |
| B4 drafts → validate → publish | done | Server draft with autosave. Overlaps and reachability are highlighted instantly. A stale draft returns `VERSION_CONFLICT` |
| B4 GLB and 2D prop upload | done | `sniffGlb` requires self-contained glTF 2.0 and allowlisted extensions. Models render toon-shaded with outlines; 2D props stand on their footprint |
| Web stack: Tailwind, GSAP, lucide | done | lucide icons in the nav, toolbar, inspector, builder and status bubbles. GSAP for page fade, drawers, modal and bubble pop; reduced motion respected |
| Thai/English and light/dark/system theme | done | [ADR-0009](adr/0009-thai-language-and-themes.md). Switch in the sidebar and on the sign-in page; unit tests for coverage and contrast, e2e for persistence |
| Right-hand drawers, toasts, sectioned side menu | done | [ADR-0010](adr/0010-drawers-toasts-side-menu.md). e2e in `tests/e2e/panels.spec.ts` |
| Committed browser tests | done | `tests/e2e` + `playwright.config.ts`; CI job `e2e` |

## Exit criteria (spec §17)
- "Drag a generated PNG into office, assign, run mock task, see character move and show real event": **verified in e2e**. Import and assign the avatar, a real running bubble appears, and the agent walks to the owner point on `WAITING_HUMAN` and back.
- "Move desk and preserve after refresh": **verified in e2e**. The test drags an object in the builder, publishes, reloads, and the change persists.

## Known gaps
1. Walking is a whole-image bob; there are no walk-cycle frames or sprite sheets (P1/P2 in spec §11.2). GIF/ZIP packs are not supported.
2. Drafts are single-owner and strict: a draft built on an older revision must be discarded, not merged.
3. Unreferenced uploaded files (including GLBs uploaded but never turned into assets) are not garbage-collected yet.
4. Upload bodies are buffered before the auth guard runs (bounded at 16 MiB). Move auth earlier if this is exposed publicly.
5. The build panels cover the room's edges on narrow screens; the camera fits the free area, and the owner can pan.
6. The e2e suite runs `next dev`; a production-bundle e2e run is not wired yet. The production build was checked by hand: Build mode opens with no console errors.

## Next step
Milestone C (operational runtime) per spec §17. Office follow-ups: walk-cycle sprite sheets (spec §11.2 P1), multi-floor layouts and builder support for
editing interaction points.
