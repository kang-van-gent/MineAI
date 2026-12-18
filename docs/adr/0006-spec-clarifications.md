# ADR-0006: Spec contradictions and how Milestone A resolved them

Date: 2026-12-17 · Status: accepted

| # | Spec text | Resolution |
|---|---|---|
| 1 | §6.1 "Default new agents PAUSED until configuration passes validation" vs §6.3 lifecycle `DRAFT → ACTIVE ↔ PAUSED → ARCHIVED` | New agents start **DRAFT**; activation runs validation (runtime probed AVAILABLE, grants allowed by policy). Restored agents return as PAUSED. |
| 2 | §3.1 Live Office is the default landing page | Superseded in Milestone B: the Live Office is now the landing page (`/`); Overview moved to `/overview`. |
| 3 | §8.1 has no state for "blocked by budget" | Task → FAILED with `BUDGET_EXCEEDED` plus a `budget.blocked` event; owner retries with a reason (ADR-0004). |
| 4 | §8.1 `QUEUED` transitions | Added `QUEUED → WAITING_QUOTA / WAITING_RUNTIME` so dispatch can wait on a known quota reset or an unavailable profile without starting an attempt. |
| 5 | §14 "async endpoints return 202" | `POST /tasks` returns 202 for new work and 200 when an Idempotency-Key replays the same payload (409 for a different payload). |
| 6 | §8.4 approvals | Approval binds to a SHA-256 of canonical JSON over type, objective, input, refs, criteria, output schema, assignee and side effect. Editing the payload cancels the open approval and opens a new one. Tasks with `sideEffect=EXTERNAL` always need approval. |
| 7 | §8.1 retry safety | External-side-effect tasks are never auto-retried. A lost lease marks them `RECONCILE_REQUIRED`, and retry is refused. |
| 8 | §7.1 runtime | Only the mock adapter executes. Every other adapter type is UNAVAILABLE ("not implemented / PAID_RUNTIME_ENABLED=false"), so agents bound to them cannot be activated. Real adapters need provider plan/terms verification (Milestone C). |
