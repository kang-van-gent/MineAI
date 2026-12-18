# Milestone A checklist: foundation and dry-run core

Last verified: 2026-12-17, macOS (Apple M4), Node 22.23, Postgres 16 and Redis 8 (project-local, `pnpm services:up`).

## Results from that run
- `pnpm typecheck`: all 8 workspace packages pass.
- `pnpm test`: **70/70 pass** in 10 files (14 unit, 45 engine integration on real Postgres, 2 worker on real Redis + BullMQ, 9 API HTTP contract).
- `pnpm build`: Next.js production build succeeds (12 routes).
- Manual end-to-end smoke against the running stack (api + worker + `next start`): 17/17 checks pass. Covered: sign-in through the web proxy, seeded task executed by the worker with no browser open, live events over an authenticated socket, approval hash binding, stop/resume, mock-labelled usage, all UI routes return 200.

## Exit criteria (spec §17)
| Criterion | Status | Evidence |
|---|---|---|
| Create agent | ✅ | API `POST /agents` + activation gate; `lifecycle.test.ts`, `permissions.test.ts`, smoke |
| Execute mock task | ✅ | `execution.test.ts` (T08), `worker.test.ts`, smoke |
| Observe status | ✅ | ordered gap-free events, Socket.IO stream, replay by `afterSeq` (T15), agent execution status derived from DB |
| Prevent overspend | ✅ | `budget.test.ts` (T10: 20 parallel reservations against a 1000 cap → exactly 2 succeed; end-to-end dispatch within cap) |
| Stop/resume | ✅ | `control.test.ts` (T14), `worker.test.ts`, API test, smoke |
| No paid integration | ✅ | only the mock adapter executes; others report UNAVAILABLE; `PAID_RUNTIME_ENABLED=false` |

## Work packages
| WP | Item | Status |
|---|---|---|
| A1 | pnpm monorepo, TypeScript, tests, env example | ✅ |
| A1 | Local services (no Docker) + Docker Compose alternative | ✅ script verified; compose file **not run** (no Docker on this machine) |
| A1 | CI (`.github/workflows/ci.yml`) | ⚠️ written, **not yet run** on GitHub |
| A1 | Lint | ⚠️ `pnpm lint` = strict `tsc` only; no ESLint/Prettier config yet |
| A2 | Owner auth (scrypt + server sessions + CSRF), company scope, viewer read-only | ✅ API tests |
| A2 | Versioned policy, owner-only publish, constitution flags locked | ✅ |
| A2 | Append-only audit (DB trigger), denials audited | ✅ `lifecycle.test.ts`, `permissions.test.ts` |
| A2 | Seed: owner + DEMO company + 9 editable starter agents | ✅ idempotent; `--reset` limited to `*_dev` / `*_test` |
| A3 | Agent CRUD, immutable config versions, optimistic concurrency, lifecycle, duplicate, cycle checks | ✅ |
| A3 | Departments CRUD + hierarchy cycle check | ✅ create/update; **archive/delete not implemented** |
| A3 | Skills + versions, tool registry, tool grants | ✅ (owner-only; forbidden and policy-disallowed tools rejected) |
| A3 | Runtime profiles + capability probe + mock adapter | ✅ |
| A4 | Task state machine, dependencies, idempotency, retries, cancel | ✅ T08, T13 |
| A4 | Transactional outbox → Redis pub/sub + BullMQ | ✅ |
| A4 | Scheduler (deterministic occurrence keys, SKIP/ONE catch-up) | ✅ T13 |
| A4 | Lease expiry recovery; no blind retry of external side effects | ✅ |
| A4 | Dead-letter handling | ⚠️ failed BullMQ jobs are kept (1000) and tasks support owner retry with a reason; **no DLQ screen** |
| A5 | Budget reservations, settle/release/unresolved (T16) | ✅ |
| A5 | Human inbox: payload-hash approvals, expiry, rejection, manual evidence (T12) | ✅ |
| A5 | Emergency stop (dispatch + tool calls blocked server-side) | ✅ T14 |
| A5 | Management screens | ✅ build + HTTP 200 + API smoke; **not yet clicked through in a real browser** (see below) |

## Spec tests covered so far
T08 ✅ · T09 ✅ · T10 ✅ · T11 ✅ · T12 ✅ · T13 ✅ · T14 ✅ · T15 ✅ (server side and replay; UI reconnect not browser-tested) · T16 ✅ · T19 ✅ · T24 ✅ · T20 partial (engine runs headless; there is no WebGL yet). T01–T07, T17, T18, T21–T23 and T25 belong to later milestones.

## Known gaps before calling A production-grade
1. **Browser E2E (Playwright)** is not set up. The UI has been typechecked, built and served, and its API calls were exercised by script, but nobody has clicked through it in a browser yet. Reconnect UX and form error states need eyes on them.
2. **Login rate limiting / lockout** is not implemented (spec §15). Needed before any network exposure.
3. OIDC, session rotation and secret-manager integration (ADR-0005).
4. Backups and the restore drill (T21) have not started.
5. Production bundling: API and worker run through tsx (ADR-0001).
6. Department archive/delete and a DLQ operator screen.
7. The scheduler and sweeper are single-process loops. Concurrent schedulers are safe (tested), but there is no leader election yet.

## Owner decisions still open (not blocking A)
- The real monthly budget cap. The spec's 3,000 THB is a proposal; the seed uses a 50 THB **DEMO** cap at mock prices.
- Which real runtime to verify first in Milestone C (Anthropic API key vs. owner-controlled Claude Code local runner), after checking the current plan terms.

## Next step
Done since: see [milestone-b-checklist.md](milestone-b-checklist.md). Original plan was: Milestone B1–B2: starter 3D room (R3F, orthographic isometric camera, toon materials) plus one-PNG avatar import (validation, trim, foot pivot, billboard sprite, procedural idle/walk), driven by the existing `agent.updated` and `task.*` events. In parallel, add Playwright to cover the management screens and close gap 1.
