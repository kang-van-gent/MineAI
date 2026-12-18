import { payloadHash as hashOf } from "@aicos/company-core";
import { HumanApproveDto, HumanCompleteDto, HumanRejectDto, OutputSchemas } from "@aicos/contracts";
import type { Db } from "@aicos/db";
import { refreshAgentExecution } from "./agent-exec";
import { assertOwner, type Ctx } from "./context";
import { DomainError, notFound } from "./errors";
import { audit, emitEvent, json, withCompanyTx } from "./tx";
import { failDependents, releaseDependents, transitionTask } from "./tasks";

async function loadOpen(tx: Parameters<Parameters<typeof withCompanyTx>[2]>[0], ctx: Ctx, id: string) {
  const h = await tx.humanTask.findFirst({ where: { id, companyId: ctx.companyId }, include: { task: true } });
  if (!h) throw notFound("human task");
  if (h.status !== "OPEN") throw new DomainError("CONFLICT", `human task already ${h.status}`);
  return h;
}

/** Approval binds the exact payload hash and an expiry; any payload change invalidates it. */
export async function approveHumanTask(db: Db, ctx: Ctx, id: string, raw: unknown) {
  assertOwner(ctx);
  const dto = HumanApproveDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const h = await loadOpen(tx, ctx, id);
    if (h.kind !== "APPROVAL") throw new DomainError("CONFLICT", "not an approval request");
    if (h.approvalExpiresAt && h.approvalExpiresAt <= new Date()) throw new DomainError("APPROVAL_INVALID", "approval request expired");
    if (dto.payloadHash !== h.payloadHash || h.payloadHash !== h.task.payloadHash)
      throw new DomainError("APPROVAL_INVALID", "payload changed since this approval was requested; review the new request");
    if (h.task.state !== "WAITING_APPROVAL") throw new DomainError("CONFLICT", `task is ${h.task.state}`);
    await tx.humanTask.update({ where: { id }, data: { status: "APPROVED", resolvedBy: ctx.actor.id, resolvedAt: new Date(), ownerResponse: json({ note: dto.note, payloadHash: dto.payloadHash }) } });
    const approved = await tx.task.update({ where: { id: h.taskId }, data: { approvedPayloadHash: dto.payloadHash } });
    const next = approved.type.startsWith("human.") ? "WAITING_HUMAN" : "QUEUED";
    const t = await transitionTask(tx, ctx, approved, next);
    if (next === "WAITING_HUMAN") {
      const m = await tx.humanTask.create({ data: { companyId: ctx.companyId, taskId: t.id, kind: "MANUAL", title: t.objective.slice(0, 200), whyHuman: "Approved human-executed step.", steps: json([t.objective]), evidenceRequired: json(["Short note of what was done"]) } });
      await emitEvent(tx, ctx, { type: "human.required", aggregateType: "human_task", aggregateId: m.id, payload: { humanTaskId: m.id, taskId: t.id, kind: "MANUAL", title: m.title } });
    }
    await emitEvent(tx, ctx, { type: "human.resolved", aggregateType: "human_task", aggregateId: id, payload: { humanTaskId: id, taskId: h.taskId, status: "APPROVED" } });
    await audit(tx, ctx, { action: "human.approve", targetType: "human_task", targetId: id, diff: { taskId: h.taskId, payloadHash: dto.payloadHash } });
    await refreshAgentExecution(tx, ctx, t.assigneeAgentId);
    return t;
  });
}

export async function rejectHumanTask(db: Db, ctx: Ctx, id: string, raw: unknown) {
  assertOwner(ctx);
  const dto = HumanRejectDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const h = await loadOpen(tx, ctx, id);
    await tx.humanTask.update({ where: { id }, data: { status: "REJECTED", resolvedBy: ctx.actor.id, resolvedAt: new Date(), ownerResponse: json({ reason: dto.reason }) } });
    const t = await transitionTask(tx, ctx, h.task, h.task.state === "WAITING_HUMAN" ? "FAILED" : "CANCELLED", { errorCode: "REJECTED_BY_OWNER", errorMessage: dto.reason });
    await failDependents(tx, ctx, t.id, "DEPENDENCY_REJECTED");
    await emitEvent(tx, ctx, { type: "human.resolved", aggregateType: "human_task", aggregateId: id, payload: { humanTaskId: id, taskId: h.taskId, status: "REJECTED" } });
    await audit(tx, ctx, { action: "human.reject", targetType: "human_task", targetId: id, diff: { taskId: h.taskId, reason: dto.reason } });
    await refreshAgentExecution(tx, ctx, t.assigneeAgentId);
    return t;
  });
}

/** Manual step done: evidence is validated and recorded; the system — not the human — marks SUCCEEDED. */
export async function completeHumanTask(db: Db, ctx: Ctx, id: string, raw: unknown) {
  assertOwner(ctx);
  const dto = HumanCompleteDto.parse(raw);
  const evidence = OutputSchemas["human.evidence.v1"].parse(dto);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const h = await loadOpen(tx, ctx, id);
    if (h.kind !== "MANUAL") throw new DomainError("CONFLICT", "approval requests are approved or rejected, not completed");
    if (h.task.state !== "WAITING_HUMAN") throw new DomainError("CONFLICT", `task is ${h.task.state}`);
    await tx.humanTask.update({ where: { id }, data: { status: "COMPLETED", resolvedBy: ctx.actor.id, resolvedAt: new Date(), ownerResponse: json(evidence) } });
    const content = { humanEvidence: evidence };
    const art = await tx.artifact.create({
      data: { companyId: ctx.companyId, taskId: h.taskId, mediaType: "application/json", content: json(content), checksum: hashOf(content), provenance: json({ source: "human", humanTaskId: id, by: ctx.actor.id }) },
    });
    const t = await transitionTask(tx, ctx, h.task, "SUCCEEDED", { result: content, resultArtifactId: art.id });
    await releaseDependents(tx, ctx, t.id);
    await emitEvent(tx, ctx, { type: "human.resolved", aggregateType: "human_task", aggregateId: id, payload: { humanTaskId: id, taskId: h.taskId, status: "COMPLETED" } });
    await audit(tx, ctx, { action: "human.complete", targetType: "human_task", targetId: id, diff: { taskId: h.taskId, evidenceUrls: evidence.evidenceUrls.length } });
    await refreshAgentExecution(tx, ctx, t.assigneeAgentId);
    return t;
  });
}
