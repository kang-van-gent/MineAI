# ADR-0004: Money representation and cost accounting

Date: 2026-12-17 · Status: accepted

## Decision
- All amounts are integer minor units (THB satang) in Postgres `INTEGER` with a currency column. Max per value 2,000,000,000 minor (20,000,000 THB), enforced in `company-core/money.ts`. Arithmetic uses integers/BigInt, never floats.
- Estimated max cost per attempt = ceil((input cap × input rate + output cap × output rate) / 1M) + calls × per-call + bounded tool costs, using the runtime profile's versioned price table. No price table means no reliable maximum, so the task is blocked (`COST_UNBOUNDED`).
- Reservations are held per applicable budget (company, department, agent). Settlement: known actual → SETTLED; no calls → RELEASED; usage not reported → UNRESOLVED (maximum stays held, never treated as zero).
- No budget is a block, not an allowance: with `requireBudgetForPaidWork`, a task whose estimate is above 0 needs an active company budget.
- A blocked budget fails the task (`BUDGET_EXCEEDED`) instead of adding a new task state. The owner raises the cap and retries with a reason. Nothing resumes automatically after a cap breach.
- The seeded mock runtime has a mock price table (`isMock: true`) so reservations are exercised. Usage rows from it are labelled `source=mock`. No ledger entries are written in Milestone A; revenue shown is settled ledger only (0).

## Consequences
Switch to BIGINT before any value may exceed 20M THB. Provider bill reconciliation of UNRESOLVED reservations is Milestone C/D.
