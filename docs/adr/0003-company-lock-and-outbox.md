# ADR-0003: Per-company transaction lock, event sequence and outbox

Date: 2026-12-17 · Status: accepted

## Decision
Every mutating command runs in `withCompanyTx`, which begins with `SELECT … FROM companies … FOR UPDATE`.
- One lock order (company → everything else) means no deadlocks between commands.
- Budget reservation checks are atomic: concurrent reservations serialise on the company lock, with `FOR UPDATE` on budget rows as a second guard (test T10).
- Events get `seq` from `companies.event_seq` inside the same transaction. Because the lock is held until commit, seq order equals commit order, so replay by `afterSeq` cannot skip a late-committing event (test T15).
- `domain_events` is the transactional outbox. The worker claims undelivered rows with `FOR UPDATE SKIP LOCKED`, publishes to Redis pub/sub and enqueues BullMQ jobs, then marks them delivered. Delivery is at-least-once; consumers dedupe (by eventId in the UI; by DB state in the dispatcher).
- Postgres is the source of truth. Redis is transport only: the sweeper re-enqueues QUEUED tasks whose jobs may have been lost.

## Consequences
One writer per company at a time. Fine for the single-owner MVP (each transaction is short: runtime execution happens outside transactions). Revisit with per-aggregate locks plus a separate sequence allocator if multi-tenant load grows.
