import type { Db } from "@aicos/db";
import { refreshAgentExecution } from "./agent-exec";
import { settleReservations } from "./budget";
import { systemCtx } from "./context";
import { finalizeIfIdle } from "./control";
import { MAX_DEFERRALS } from "./dispatch";
import { closeOpenHumanTasks, failDependents, transitionTask } from "./tasks";
import { audit, withCompanyTx } from "./tx";

/**
 * Recovers attempts whose worker died (lease expired). Cost is unknown, so reservations become
 * UNRESOLVED. Side-effect-free tasks are retried within limits; tasks with external side effects
 * are never blindly retried: they fail with RECONCILE_REQUIRED (spec §8.1).
 */
export async function expireLeases(db: Db, now = new Date()): Promise<number> {
  const stale = await db.taskAttempt.findMany({ where: { status: "RUNNING", leaseExpiresAt: { lt: now } }, select: { id: true, companyId: true }, take: 100 });
  for (const s of stale) {
    const ctx = systemCtx(s.companyId, "sweeper");
    await withCompanyTx(db, s.companyId, async (tx) => {
      const a = await tx.taskAttempt.findUnique({ where: { id: s.id } });
      if (!a || a.status !== "RUNNING" || a.leaseExpiresAt >= now) return;
      await tx.taskAttempt.update({ where: { id: a.id }, data: { status: "ABANDONED", endedAt: now, errorCode: "LEASE_EXPIRED" } });
      await settleReservations(tx, a.id, { kind: "unknown" });
      let task = await tx.task.findUniqueOrThrow({ where: { id: a.taskId } });
      if (task.state === "CANCEL_REQUESTED") task = await transitionTask(tx, ctx, task, "CANCELLED", { errorCode: "CANCELLED", errorMessage: "cancelled; worker lost" });
      else if (task.state === "RUNNING") {
        const failures = await tx.taskAttempt.count({ where: { taskId: task.id, status: { in: ["FAILED", "ABANDONED"] } } });
        if (task.sideEffect === "NONE" && failures < task.maxAttempts) task = await transitionTask(tx, ctx, task, "QUEUED", { errorCode: "LEASE_EXPIRED", errorMessage: "worker lease expired; retrying" });
        else {
          task = await transitionTask(tx, ctx, task, "FAILED", { errorCode: task.sideEffect === "EXTERNAL" ? "RECONCILE_REQUIRED" : "LEASE_EXPIRED", errorMessage: "worker lease expired" });
          await failDependents(tx, ctx, task.id, "DEPENDENCY_FAILED");
        }
      }
      await audit(tx, ctx, { action: "task.attempt.lease_expired", targetType: "task", targetId: a.taskId, outcome: "FAILED", diff: { attemptId: a.id, state: task.state } });
      await refreshAgentExecution(tx, ctx, a.agentId);
      await finalizeIfIdle(tx, ctx);
    });
  }
  return stale.length;
}

/** Expired approvals stop the action: the task is cancelled (spec §8.4, T12). */
export async function expireApprovals(db: Db, now = new Date()): Promise<number> {
  const expired = await db.humanTask.findMany({ where: { status: "OPEN", kind: "APPROVAL", approvalExpiresAt: { lt: now } }, select: { id: true, companyId: true, taskId: true }, take: 100 });
  for (const h of expired) {
    const ctx = systemCtx(h.companyId, "sweeper");
    await withCompanyTx(db, h.companyId, async (tx) => {
      const cur = await tx.humanTask.findUnique({ where: { id: h.id } });
      if (!cur || cur.status !== "OPEN") return;
      await closeOpenHumanTasks(tx, ctx, h.taskId, "EXPIRED", "approval window expired");
      const t = await tx.task.findUniqueOrThrow({ where: { id: h.taskId } });
      if (t.state === "WAITING_APPROVAL") {
        await transitionTask(tx, ctx, t, "CANCELLED", { errorCode: "APPROVAL_EXPIRED", errorMessage: "approval expired" });
        await failDependents(tx, ctx, t.id, "DEPENDENCY_CANCELLED");
      }
      await refreshAgentExecution(tx, ctx, t.assigneeAgentId);
    });
  }
  return expired.length;
}

/** Bounded, cooled-down requeue of WAITING_QUOTA / WAITING_RUNTIME tasks. Never loops forever. */
export async function requeueWaiting(db: Db, now = new Date()): Promise<number> {
  const waiting = await db.task.findMany({ where: { state: { in: ["WAITING_QUOTA", "WAITING_RUNTIME"] }, notBefore: { lte: now } }, select: { id: true, companyId: true }, take: 100 });
  for (const w of waiting) {
    const ctx = systemCtx(w.companyId, "sweeper");
    await withCompanyTx(db, w.companyId, async (tx, company) => {
      if (company.controlState !== "RUNNING") return;
      const t = await tx.task.findUnique({ where: { id: w.id } });
      if (!t || (t.state !== "WAITING_QUOTA" && t.state !== "WAITING_RUNTIME")) return;
      const deferrals = await tx.taskAttempt.count({ where: { taskId: t.id, status: "DEFERRED" } });
      if (deferrals >= MAX_DEFERRALS) {
        await transitionTask(tx, ctx, t, "FAILED", { errorCode: t.state === "WAITING_QUOTA" ? "QUOTA_EXCEEDED" : "RUNTIME_UNAVAILABLE", errorMessage: `gave up after ${deferrals} deferrals` });
        await failDependents(tx, ctx, t.id, "DEPENDENCY_FAILED");
      } else {
        await transitionTask(tx, ctx, t, "QUEUED", { notBefore: null });
      }
      await refreshAgentExecution(tx, ctx, t.assigneeAgentId);
    });
  }
  return waiting.length;
}

export async function finalizeStoppingCompanies(db: Db): Promise<void> {
  const stopping = await db.company.findMany({ where: { controlState: "STOPPING" }, select: { id: true } });
  for (const c of stopping) await withCompanyTx(db, c.id, (tx) => finalizeIfIdle(tx, systemCtx(c.id, "sweeper")));
}

/** QUEUED tasks that may have lost their queue job (e.g. Redis restart). DB is the source of truth. */
export async function findOrphanQueued(db: Db, olderThanMs = 30_000, now = new Date()) {
  return db.task.findMany({
    where: { state: "QUEUED", updatedAt: { lt: new Date(now.getTime() - olderThanMs) }, OR: [{ notBefore: null }, { notBefore: { lte: now } }] },
    select: { id: true, companyId: true }, take: 200,
  });
}

export async function sweep(db: Db, now = new Date()) {
  const leases = await expireLeases(db, now);
  const approvals = await expireApprovals(db, now);
  const requeued = await requeueWaiting(db, now);
  await finalizeStoppingCompanies(db);
  return { leases, approvals, requeued };
}

