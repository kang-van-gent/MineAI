# AI Company OS

Owner console and headless business engine for a company whose employees are AI agents.
Built from [AI_COMPANY_OS_MASTER_SPEC.md](AI_COMPANY_OS_MASTER_SPEC.md).

**Status: Milestones A and B done (live office, walking agents, Office Builder, avatars, hybrid art).** Everything runs on a **mock runtime**.
No paid API, no TikTok or other platform calls, no real money. The seeded company is flagged **DEMO**.
See [docs/milestone-a-checklist.md](docs/milestone-a-checklist.md) and [docs/milestone-b-checklist.md](docs/milestone-b-checklist.md).

## What works now
- Company-scoped owner sign-in (session cookie + CSRF), viewer role is read-only.
- Agents and departments: create, edit (immutable config versions), activate, pause, archive/restore, duplicate, tool grants, skills.
- Runtime profiles with capability probe. Only the mock adapter can run; others report UNAVAILABLE.
- Tasks: transactional state machine, dependencies, idempotency keys, retries with backoff, cancel, lease recovery.
- Transactional outbox → Redis/BullMQ worker → realtime Socket.IO with replay by sequence number.
- Budgets: atomic cost reservations against owner-approved caps, mock-priced usage, unknown cost kept unresolved.
- Human Task Inbox: approvals bound to the exact payload hash with expiry; manual steps with evidence.
- Emergency stop/resume, versioned server-enforced policy, append-only audit log, cron schedules.
- Management UI: Overview, Employees (+inspector), Organization, Operations, Human Inbox, Finance, AI Infrastructure, Settings.

- **Live Office** (landing page): 2.5D toon office with an isometric camera. Agents sit at their workstations and show their *real* state
  (running, thinking, waiting for you, quota, error, stopped). Agents walk along real routes when their seat changes, and walk to
  the owner request point while they wait for you. Click a character or desk to inspect it, reassign seats, or change the avatar.
- **Office Builder** (owner, "Build" in the office toolbar): add, move, rotate, duplicate and delete furniture with snapping and
  undo/redo. Edits autosave to a draft; overlaps and unreachable desks are flagged live, and only a valid draft publishes. Upload a
  2D prop image or a self-contained `.glb` model and place it.
- **Character Studio**: one PNG/WebP/JPG becomes an office character (trim, feet pivot, optional plain-background removal, all local).
- **Asset Studio**: every built-in furniture piece can be replaced by your own image as a new version, applied or reverted at any time.
- **Uploads** for characters, furniture art and builder assets take a dropped, pasted or chosen file, and say why a file is refused.
- **Thai and English, light and dark**: switch in the sidebar or on the sign-in page. The first visit follows the browser's language and the
  device's theme. Technical names (event types, tool keys, cron) and text written by you or the agents stay as they are
  ([ADR-0009](docs/adr/0009-thai-language-and-themes.md)).

### Getting the look you want
The built-in office is original toon geometry, so it works with no art. To get closer to a hand-painted look:
1. Characters: import a full-body transparent PNG per agent in Character Studio (an artist, your own drawing, or an image tool using the
   prompt shown there; check the tool's usage terms and keep characters original).
2. Furniture: in Asset Studio, "Replace with image" on any piece, or in Build mode upload a new image or a `.glb` model
   (toon-shaded automatically). Draw it from the office's angle (about 45° from the side, 35° from above)
   on a transparent background. Seats and footprints are kept, so agents stay at their desks.

## Prerequisites
- Node.js 22+, pnpm 10 (`corepack enable pnpm`)
- PostgreSQL 16 binaries and Redis (`brew install postgresql@16 redis`), **or** Docker (`infra/compose/docker-compose.yml`)

## Setup
```bash
cp .env.example .env          # dev-only defaults; never commit .env
pnpm install
pnpm services:up              # project-local Postgres :54329 + Redis :63799 in ./.data (no Docker)
# or: docker compose -f infra/compose/docker-compose.yml up -d postgres redis
pnpm db:generate
pnpm db:migrate
pnpm db:seed                  # DEMO company, 9 editable starter agents, mock runtime, DEMO budget
pnpm dev                      # web :3000, api :4000, worker
```
Open http://localhost:3000 (use `localhost`, not `127.0.0.1`, so the realtime socket gets the session cookie).
Dev login: `SEED_OWNER_EMAIL` / `SEED_OWNER_PASSWORD` from `.env` (default `owner@demo.local` / `demo-owner-password`).

`pnpm dev` reads the root `.env` and applies it again on every save: a new login is updated in the database, anything else restarts the
servers. Ports come from `API_PORT` and `WEB_ORIGIN`. If a port is taken or a service is down, it says so and waits.

`pnpm db:reset` wipes and reseeds. It refuses to run unless the database name ends in `_dev` or `_test`.

## Tests
```bash
pnpm services:up
pnpm test        # unit + integration on real Postgres/Redis (aicos_test DB); no network, no paid calls
pnpm typecheck
pnpm build       # Next.js production build
pnpm test:e2e    # Playwright in Chrome against a disposable stack (aicos_e2e DB, Redis DB 1, api :4100, web :3100)
```
The e2e stack resets and seeds `aicos_e2e` on every run and refuses any other database. In CI it uses Playwright's Chromium.

## Layout
```
apps/api            NestJS REST v1 + Socket.IO realtime (auth, CSRF, company scope)
apps/worker         outbox relay, BullMQ task consumer, scheduler, sweeper, heartbeat
apps/web            Next.js UI: live office (React Three Fiber), studios, management screens
packages/contracts  enums, DTOs (zod), event schema, policy schema, output schemas
packages/company-core  pure domain: state machines, money, cost math, policy evaluation
packages/db         Prisma schema + migrations
packages/engine     transactional domain commands + read models (shared by api and worker)
packages/runtime    RuntimeAdapter interface, mock adapter, disabled real adapters
infra/              local services script, docker compose
docs/adr            architecture decisions
```

## Dev runbook
| Situation | What happens / what to do |
|---|---|
| Worker stopped | Tasks stay QUEUED in Postgres. Overview shows `Workers 0`. Start the worker; the sweeper re-enqueues orphaned tasks and recovers expired leases. |
| Redis restarted | DB is the source of truth. The sweeper re-enqueues QUEUED tasks older than 30s; the UI replays missed events by `afterSeq`. |
| Budget exceeded | Task FAILS with `BUDGET_EXCEEDED`. Approve a new cap in Finance, then retry the task with a reason. |
| Runtime quota/offline | Task waits (`WAITING_QUOTA`/`WAITING_RUNTIME`), requeued after cooldown, fails after 5 deferrals. No fallback to another provider. |
| External side effect unknown | Task fails with `RECONCILE_REQUIRED`; retry is refused until reconciled. |
| Emergency | Settings → STOP ALL WORK (reason required). Resume is manual. |
| Uploaded images and models | Stored content-addressed under `FILE_STORAGE_DIR` (default `.data/files`). Back it up with the database. GLB must be self-contained (no external files, no Draco/Meshopt). |
| Draft says "published since this draft started" | Someone published the office after your draft began. Discard the draft and redo the change on the latest layout. |
| Agent shows "can't reach" | The layout leaves no walking route to its goal; it stands at a fallback spot. Move furniture in Build mode (publishing already refuses unreachable desks). |
| New Prisma migration | `prisma migrate dev --create-only` proposes dropping hand-written FKs; delete those `DROP CONSTRAINT` lines before applying. |
