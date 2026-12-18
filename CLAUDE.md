# AI Company OS — project instructions

Build AI Company OS from AI_COMPANY_OS_MASTER_SPEC.md.
Keep company engine independent of the 2.5D scene.
Default to mock providers; never incur cost or publish without policy gates.
Every agent, character, asset, room and workstation must be data-driven.
One uploaded PNG must become a usable avatar without external AI.
Do not hardcode 9 employees or a single company in domain code.
Use transactional task state, idempotency, scoped permissions and cost reservations.
Actual business events drive status; ambient animation is decorative only.
Use supported provider authentication and official platform capabilities only.
Write tests and report real results; do not claim features are built before verification.

## Repository conventions (Milestone A)
- Status and next step: docs/milestone-a-checklist.md. Decisions: docs/adr/.
- All state changes go through `packages/engine` commands. Each runs in `withCompanyTx` (company row lock first), changes task state only via `transitionTask`, and writes events with `emitEvent` + `audit` in the same transaction.
- Money is integer minor units (THB satang). Never use floats for money.
- NestJS runs without decorator metadata: always use explicit `@Inject(TOKEN)` in constructors (ADR-0002).
- Imports between workspace packages use TS source (`exports: ./src/index.ts`); relative imports are extensionless.
- Tests: `pnpm services:up`, then `pnpm test` (uses the `aicos_test` database; never point tests at dev or prod).
- Never add real provider calls, platform mutations or paid tools without an ADR, policy gate and owner approval.
- Office/scene: layouts and assets are versioned data (ADR-0007); walking, builder drafts and the web UI stack (Tailwind, GSAP for UI motion only, lucide icons) are in ADR-0008. Browser tests: `pnpm test:e2e` (disposable `aicos_e2e` stack only). Scene behaviour derives only from persisted state and events (`apps/web/lib/office-behavior.ts`); never let animation drive business state.
- Language and theme (ADR-0009): all UI text goes through `tr("…")` with a Thai entry in `apps/web/lib/i18n/th.ts`; status values use `tr.code`, server or built-in text `tr.any`. Colours come from the tokens in `globals.css`, never fixed hex or `bg-white`.
- File inputs in the web app use the shared `FileDropzone` (`apps/web/components/dropzone.tsx`, react-dropzone): drop, paste or click, with limits from contracts.
- Create, edit and confirm forms open in the shared right-hand `Drawer` (`apps/web/components/drawer.tsx`), never inline or with `confirm()`. Mutations go through `useAction().run(fn, doneText)`, which answers with a toast (ADR-0010).
- Uploads: type from bytes (`sniffImage`), never from name or Content-Type; files are company-scoped.
