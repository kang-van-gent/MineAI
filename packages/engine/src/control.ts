import { ResumeDto, StopDto } from "@aicos/contracts";
import type { Db, Tx } from "@aicos/db";
import { assertOwner, type Ctx } from "./context";
import { audit, emitEvent, withCompanyTx } from "./tx";
import { transitionTask } from "./tasks";

/**
 * Emergency stop (spec §2, §15): no new dispatch from now on (checked server-side before every
 * dispatch and every tool call); running tasks get CANCEL_REQUESTED. STOPPING becomes STOPPED
 * once no attempt is running. Incurred costs stay recorded.
 */
export async function emergencyStop(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const { reason } = StopDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx, company) => {
    if (company.controlState !== "RUNNING") return { controlState: company.controlState };
    await tx.company.update({ where: { id: ctx.companyId }, data: { controlState: "STOPPING", controlReason: reason, controlChangedAt: new Date() } });
    const running = await tx.task.findMany({ where: { companyId: ctx.companyId, state: "RUNNING" } });
    for (const t of running) await transitionTask(tx, ctx, t, "CANCEL_REQUESTED", { errorMessage: "emergency stop" });
    await emitEvent(tx, ctx, { type: "control.stopping", aggregateType: "company", aggregateId: ctx.companyId, payload: { reason, runningTasks: running.length } });
    await audit(tx, ctx, { action: "control.stop", targetType: "company", targetId: ctx.companyId, diff: { reason, runningTasks: running.length } });
    const state = await finalizeIfIdle(tx, ctx);
    return { controlState: state };
  });
}

export async function finalizeIfIdle(tx: Tx, ctx: Ctx): Promise<"RUNNING" | "STOPPING" | "STOPPED"> {
  const c = await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { controlState: true } });
  if (c.controlState !== "STOPPING") return c.controlState;
  const active = await tx.taskAttempt.count({ where: { companyId: ctx.companyId, status: "RUNNING" } });
  if (active > 0) return "STOPPING";
  await tx.company.update({ where: { id: ctx.companyId }, data: { controlState: "STOPPED", controlChangedAt: new Date() } });
  await emitEvent(tx, ctx, { type: "control.stopped", aggregateType: "company", aggregateId: ctx.companyId, payload: {} });
  return "STOPPED";
}

/** Resume is an explicit owner action with a reason; never automatic (e.g. after a cap breach). */
export async function resumeCompany(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const { reason } = ResumeDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx, company) => {
    if (company.controlState === "RUNNING") return { controlState: "RUNNING" as const };
    await tx.company.update({ where: { id: ctx.companyId }, data: { controlState: "RUNNING", controlReason: reason, controlChangedAt: new Date() } });
    await emitEvent(tx, ctx, { type: "control.resumed", aggregateType: "company", aggregateId: ctx.companyId, payload: { reason, from: company.controlState } });
    await audit(tx, ctx, { action: "control.resume", targetType: "company", targetId: ctx.companyId, diff: { reason, from: company.controlState } });
    return { controlState: "RUNNING" as const };
  });
}
