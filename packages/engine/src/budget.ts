import { percentUsed } from "@aicos/company-core";
import { CreateBudgetDto } from "@aicos/contracts";
import type { Db, Tx } from "@aicos/db";
import { assertOwner, type Ctx } from "./context";
import { DomainError, invalid } from "./errors";
import { audit, emitEvent, withCompanyTx } from "./tx";

export async function createBudget(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const dto = CreateBudgetDto.parse(raw);
  if (new Date(dto.periodEnd) <= new Date(dto.periodStart)) throw invalid("periodEnd must be after periodStart");
  if (dto.scopeType === "COMPANY" ? dto.scopeId !== null : dto.scopeId === null) throw invalid("COMPANY budgets have no scopeId; DEPARTMENT/AGENT budgets require one");
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    if (dto.scopeType === "DEPARTMENT" && !(await tx.department.findFirst({ where: { id: dto.scopeId!, companyId: ctx.companyId } }))) throw invalid("department not found");
    if (dto.scopeType === "AGENT" && !(await tx.agent.findFirst({ where: { id: dto.scopeId!, companyId: ctx.companyId } }))) throw invalid("agent not found");
    const b = await tx.budget.create({
      data: {
        companyId: ctx.companyId, scopeType: dto.scopeType, scopeId: dto.scopeId, capMinor: dto.capMinor, currency: dto.currency,
        periodStart: new Date(dto.periodStart), periodEnd: new Date(dto.periodEnd), note: dto.note, approvedBy: ctx.actor.id,
      },
    });
    await emitEvent(tx, ctx, { type: "budget.created", aggregateType: "budget", aggregateId: b.id, payload: { budgetId: b.id, scopeType: b.scopeType, capMinor: b.capMinor } });
    await audit(tx, ctx, { action: "budget.approve", targetType: "budget", targetId: b.id, diff: dto });
    return b;
  });
}

export async function archiveBudget(db: Db, ctx: Ctx, id: string) {
  assertOwner(ctx);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const r = await tx.budget.updateMany({ where: { id, companyId: ctx.companyId }, data: { status: "ARCHIVED" } });
    if (!r.count) throw new DomainError("NOT_FOUND", "budget not found");
    await audit(tx, ctx, { action: "budget.archive", targetType: "budget", targetId: id });
  });
}

interface BudgetUse { id: string; scope_type: string; cap_minor: number; used: number; last_warn_pct: number }

/**
 * Committed spend for a budget = settled actuals + held maxima of ACTIVE and UNRESOLVED reservations.
 * Unknown actual costs keep their maximum held (never treated as zero).
 */
export async function budgetUse(tx: Tx | Db, budgetIds: string[]): Promise<BudgetUse[]> {
  if (!budgetIds.length) return [];
  return tx.$queryRaw<BudgetUse[]>`
    SELECT b.id, b.scope_type::text AS scope_type, b.cap_minor, b.last_warn_pct,
      COALESCE(SUM(CASE r.status
        WHEN 'SETTLED' THEN COALESCE(r.actual_minor, 0)
        WHEN 'ACTIVE' THEN r.max_minor
        WHEN 'UNRESOLVED' THEN r.max_minor
        ELSE 0 END), 0)::int AS used
    FROM budgets b LEFT JOIN budget_reservations r ON r.budget_id = b.id
    WHERE b.id = ANY(${budgetIds}::uuid[])
    GROUP BY b.id ORDER BY b.id`;
}

export class BudgetBlocked extends DomainError {
  constructor(message: string, details?: unknown) {
    super("BUDGET_EXCEEDED", message, details);
  }
}

/**
 * Atomically reserves `maxMinor` against every applicable ACTIVE budget (company, department, agent).
 * Must run inside withCompanyTx: the company row lock + FOR UPDATE on budgets make concurrent
 * reservations serialise, so the sum can never exceed a cap (test T10).
 */
export async function reserveBudgets(
  tx: Tx, ctx: Ctx,
  r: { agentId: string; departmentId: string | null; attemptId: string; maxMinor: number; requireCompanyBudget: boolean; warnAt: number[]; leaseMs: number },
): Promise<string[]> {
  if (r.maxMinor === 0) return [];
  const now = new Date();
  const locked = await tx.$queryRaw<{ id: string; scope_type: string }[]>`
    SELECT id, scope_type::text AS scope_type FROM budgets
    WHERE company_id = ${ctx.companyId}::uuid AND status = 'ACTIVE' AND period_start <= ${now} AND period_end > ${now}
      AND (scope_type = 'COMPANY'
        OR (scope_type = 'DEPARTMENT' AND scope_id = ${r.departmentId}::uuid)
        OR (scope_type = 'AGENT' AND scope_id = ${r.agentId}::uuid))
    ORDER BY id FOR UPDATE`;
  if (r.requireCompanyBudget && !locked.some((b) => b.scope_type === "COMPANY"))
    throw new BudgetBlocked("no approved company budget covers this period; paid work is blocked");
  const uses = await budgetUse(tx, locked.map((b) => b.id));
  for (const u of uses) {
    if (u.used + r.maxMinor > u.cap_minor)
      throw new BudgetBlocked(`${u.scope_type} budget would be exceeded`, { budgetId: u.id, capMinor: u.cap_minor, committedMinor: u.used, requestedMinor: r.maxMinor });
  }
  const ids: string[] = [];
  for (const u of uses) {
    const res = await tx.budgetReservation.create({
      data: { companyId: ctx.companyId, budgetId: u.id, attemptId: r.attemptId, maxMinor: r.maxMinor, expiresAt: new Date(Date.now() + r.leaseMs) },
    });
    ids.push(res.id);
    const pct = percentUsed(u.used + r.maxMinor, u.cap_minor);
    const crossed = r.warnAt.filter((w) => pct >= w && w > u.last_warn_pct);
    if (crossed.length) {
      const level = Math.max(...crossed);
      await tx.budget.update({ where: { id: u.id }, data: { lastWarnPct: level } });
      await emitEvent(tx, ctx, { type: "budget.warning", aggregateType: "budget", aggregateId: u.id, payload: { budgetId: u.id, percent: pct, level, capMinor: u.cap_minor } });
    }
  }
  return ids;
}

/**
 * Settles reservations of an attempt: known actual → SETTLED with actual; no calls made → RELEASED;
 * unknown actual → UNRESOLVED (maximum stays held until reconciled with the provider bill).
 */
export async function settleReservations(tx: Tx, attemptId: string, outcome: { kind: "actual"; minor: number } | { kind: "release" } | { kind: "unknown" }) {
  const data =
    outcome.kind === "actual" ? { status: "SETTLED" as const, actualMinor: outcome.minor, settledAt: new Date() }
    : outcome.kind === "release" ? { status: "RELEASED" as const, actualMinor: 0, settledAt: new Date() }
    : { status: "UNRESOLVED" as const };
  await tx.budgetReservation.updateMany({ where: { attemptId, status: "ACTIVE" }, data });
}
