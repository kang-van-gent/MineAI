import { canTransitionTask, IDLE_CANCELLABLE_STATES, evaluateTaskCreation, payloadHash, taskEventType, wouldCreateDependencyCycle } from "@aicos/company-core";
import { CreateTaskDto, type PolicyConfig, type TaskState } from "@aicos/contracts";
import { isUniqueViolation, type Db, type Task, type Tx } from "@aicos/db";
import { z } from "zod";
import { refreshAgentExecution } from "./agent-exec";
import { assertOwner, assertOwnerOrSystem, type Ctx } from "./context";
import { DomainError, invalid, notFound } from "./errors";
import { getActivePolicy } from "./policy";
import { audit, auditDenied, emitEvent, json, withCompanyTx } from "./tx";

/** The fields an approval binds to. Changing any of them invalidates an approval (spec §8.4). */
export function taskPayload(t: { type: string; objective: string; input: unknown; inputRefs: unknown; acceptanceCriteria: unknown; outputSchema: string; assigneeAgentId: string | null; sideEffect: string }) {
  return {
    type: t.type, objective: t.objective, input: t.input, inputRefs: t.inputRefs, acceptanceCriteria: t.acceptanceCriteria,
    outputSchema: t.outputSchema, assigneeAgentId: t.assigneeAgentId, sideEffect: t.sideEffect,
  };
}

export interface TransitionPatch {
  errorCode?: string | null;
  errorMessage?: string | null;
  result?: unknown;
  resultArtifactId?: string | null;
  notBefore?: Date | null;
  attemptCount?: number;
  maxAttempts?: number;
  approvedPayloadHash?: string | null;
}

/**
 * The only way task state changes. Validates the transition against the state machine and uses
 * the row version as a compare-and-set so concurrent writers cannot both win.
 */
export async function transitionTask(tx: Tx, ctx: Ctx, task: Task, to: TaskState, patch: TransitionPatch = {}, eventExtra: Record<string, unknown> = {}): Promise<Task> {
  if (!canTransitionTask(task.state, to)) throw new DomainError("ILLEGAL_TRANSITION", `task cannot go ${task.state} → ${to}`);
  const finished = to === "SUCCEEDED" || to === "FAILED" || to === "CANCELLED";
  const { result, ...rest } = patch;
  const res = await tx.task.updateMany({
    where: { id: task.id, version: task.version, state: task.state },
    data: { ...rest, ...(result !== undefined ? { result: json(result) } : {}), state: to, version: { increment: 1 }, finishedAt: finished ? new Date() : null },
  });
  if (res.count !== 1) throw new DomainError("VERSION_CONFLICT", "task changed concurrently; retry");
  const updated = (await tx.task.findUnique({ where: { id: task.id } }))!;
  await emitEvent(tx, ctx, {
    type: taskEventType(to), aggregateType: "task", aggregateId: task.id,
    payload: {
      taskId: task.id, agentId: task.assigneeAgentId, type: task.type, from: task.state, to,
      errorCode: patch.errorCode ?? undefined, notBefore: patch.notBefore?.toISOString(), attemptCount: updated.attemptCount, ...eventExtra,
    },
  });
  return updated;
}

/** Decides where a task goes once dependencies are satisfied: approval → human → queue. */
export async function routeReadyTask(tx: Tx, ctx: Ctx, task: Task, policy: PolicyConfig): Promise<Task> {
  if (task.requiresApproval && task.approvedPayloadHash !== task.payloadHash) {
    const t = await transitionTask(tx, ctx, task, "WAITING_APPROVAL");
    await openApprovalRequest(tx, ctx, t, policy);
    return t;
  }
  if (task.type.startsWith("human.")) {
    const t = await transitionTask(tx, ctx, task, "WAITING_HUMAN");
    const h = await tx.humanTask.create({
      data: {
        companyId: ctx.companyId, taskId: t.id, kind: "MANUAL", title: t.objective.slice(0, 200), whyHuman: "Task type is a human-executed step.",
        steps: json(((t.input as Record<string, unknown>).steps as string[] | undefined) ?? [t.objective]),
        evidenceRequired: json(["Short note of what was done", "Links or screenshots if applicable"]), dueAt: t.deadline,
      },
    });
    await emitEvent(tx, ctx, { type: "human.required", aggregateType: "human_task", aggregateId: h.id, payload: { humanTaskId: h.id, taskId: t.id, kind: h.kind, title: h.title } });
    return t;
  }
  return transitionTask(tx, ctx, task, "QUEUED");
}

async function openApprovalRequest(tx: Tx, ctx: Ctx, t: Task, policy: PolicyConfig) {
  const expires = new Date(Date.now() + policy.approvals.approvalTtlHours * 3600_000);
  const h = await tx.humanTask.create({
    data: {
      companyId: ctx.companyId, taskId: t.id, kind: "APPROVAL", title: `Approve: ${t.objective}`.slice(0, 200),
      whyHuman: t.sideEffect === "EXTERNAL" ? "External side effect requires owner approval (constitution)." : `Policy requires owner approval for ${t.type}.`,
      steps: json(["Review the exact payload below", "Approve to allow execution, or reject to cancel the task"]),
      evidenceRequired: json([]), risk: t.sideEffect === "EXTERNAL" ? "HIGH" : "MEDIUM", estimatedMinutes: 2,
      payloadHash: t.payloadHash, approvalExpiresAt: expires, dueAt: expires,
    },
  });
  await emitEvent(tx, ctx, { type: "human.required", aggregateType: "human_task", aggregateId: h.id, payload: { humanTaskId: h.id, taskId: t.id, kind: h.kind, title: h.title, payloadHash: t.payloadHash } });
  return h;
}

async function resolveAssignee(tx: Tx, ctx: Ctx, dto: CreateTaskDto): Promise<string | null> {
  if (dto.type.startsWith("human.")) return null; // owner / human executor
  if (dto.assigneeAgentId) {
    const a = await tx.agent.findFirst({ where: { id: dto.assigneeAgentId, companyId: ctx.companyId } });
    if (!a) throw invalid("assignee agent not found in this company");
    if (a.status === "ARCHIVED") throw invalid("assignee agent is archived");
    return a.id;
  }
  if (dto.assigneeRole) {
    const candidates = await tx.agent.findMany({ where: { companyId: ctx.companyId, role: dto.assigneeRole, status: "ACTIVE" }, orderBy: { createdAt: "asc" } });
    if (!candidates.length) throw invalid(`no ACTIVE agent with role "${dto.assigneeRole}"`);
    // Least-loaded active agent with the role.
    const loads = await Promise.all(candidates.map((c) => tx.task.count({ where: { assigneeAgentId: c.id, state: { in: ["QUEUED", "RUNNING"] } } })));
    return candidates[loads.indexOf(Math.min(...loads))]!.id;
  }
  throw invalid("assigneeAgentId or assigneeRole is required for agent tasks");
}

export interface CreateTaskResult { task: Task; created: boolean }

export async function createTaskInTx(tx: Tx, ctx: Ctx, raw: unknown, extra: { scheduleId?: string } = {}): Promise<CreateTaskResult> {
  const dto = CreateTaskDto.parse(raw);
  const policy = (await getActivePolicy(tx, ctx.companyId)).config;
  const assigneeAgentId = await resolveAssignee(tx, ctx, dto);
  const hash = payloadHash(taskPayload({ ...dto, assigneeAgentId }));

  if (dto.idempotencyKey) {
    const existing = await tx.task.findUnique({ where: { companyId_idempotencyKey: { companyId: ctx.companyId, idempotencyKey: dto.idempotencyKey } } });
    if (existing) {
      // Same key + same payload → same task. Same key + different payload → conflict. Role-based
      // assignment may resolve differently, so compare without the resolved assignee in that case.
      const sameIgnoringAssignee = payloadHash(taskPayload({ ...dto, assigneeAgentId: existing.assigneeAgentId })) === existing.payloadHash;
      if (existing.payloadHash === hash || (dto.assigneeRole && !dto.assigneeAgentId && sameIgnoringAssignee)) return { task: existing, created: false };
      throw new DomainError("IDEMPOTENCY_CONFLICT", "idempotency key reused with a different payload", { taskId: existing.id });
    }
  }

  let depth = 1, siblingCount = 0;
  if (dto.parentId) {
    const parent = await tx.task.findFirst({ where: { id: dto.parentId, companyId: ctx.companyId } });
    if (!parent) throw invalid("parent task not found");
    depth = parent.depth + 1;
    siblingCount = await tx.task.count({ where: { parentId: parent.id } });
  }
  const deps = dto.dependsOn.length ? await tx.task.findMany({ where: { id: { in: dto.dependsOn }, companyId: ctx.companyId } }) : [];
  if (deps.length !== new Set(dto.dependsOn).size) throw invalid("dependency not found in this company");
  if (deps.some((d) => d.state === "FAILED" || d.state === "CANCELLED")) throw invalid("cannot depend on a failed or cancelled task");

  const decision = evaluateTaskCreation(policy, { type: dto.type, requiresApproval: dto.requiresApproval, sideEffect: dto.sideEffect, depth, siblingCount });
  if (decision.effect === "deny") throw new DomainError("POLICY_DENIED", decision.reason);

  let task: Task;
  try {
    task = await tx.task.create({
      data: {
        companyId: ctx.companyId, type: dto.type, objective: dto.objective, assigneeAgentId, assigneeRole: dto.assigneeRole, priority: dto.priority,
        parentId: dto.parentId, depth, input: json(dto.input), inputRefs: json(dto.inputRefs), acceptanceCriteria: json(dto.acceptanceCriteria),
        outputSchema: dto.outputSchema, deadline: dto.deadline ? new Date(dto.deadline) : null, maxAttempts: dto.maxAttempts ?? policy.limits.maxAttemptsDefault,
        requiresApproval: decision.effect === "require_approval", sideEffect: dto.sideEffect, idempotencyKey: dto.idempotencyKey, payloadHash: hash,
        scheduleId: extra.scheduleId ?? null, createdByType: ctx.actor.type, createdById: ctx.actor.id,
      },
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("IDEMPOTENCY_CONFLICT", "idempotency key already used");
    throw e;
  }
  const edges = new Map<string, string[]>();
  if (wouldCreateDependencyCycle(edges, task.id, dto.dependsOn)) throw invalid("dependency cycle");
  for (const d of deps) await tx.taskDependency.create({ data: { taskId: task.id, dependsOnTaskId: d.id, companyId: ctx.companyId } });

  await emitEvent(tx, ctx, { type: "task.created", aggregateType: "task", aggregateId: task.id, payload: { taskId: task.id, agentId: assigneeAgentId, type: task.type, objective: task.objective, priority: task.priority } });
  await audit(tx, ctx, { action: "task.create", targetType: "task", targetId: task.id, diff: { type: dto.type, assigneeAgentId, requiresApproval: task.requiresApproval, idempotencyKey: dto.idempotencyKey } });

  if (deps.some((d) => d.state !== "SUCCEEDED")) task = await transitionTask(tx, ctx, task, "BLOCKED_DEPENDENCY");
  else task = await routeReadyTask(tx, ctx, task, policy);
  await refreshAgentExecution(tx, ctx, assigneeAgentId);
  return { task, created: true };
}

export async function createTask(db: Db, ctx: Ctx, raw: unknown): Promise<CreateTaskResult> {
  assertOwnerOrSystem(ctx);
  try {
    return await withCompanyTx(db, ctx.companyId, (tx) => createTaskInTx(tx, ctx, raw));
  } catch (e) {
    if (e instanceof DomainError && e.code === "POLICY_DENIED") await auditDenied(db, ctx, { action: "task.create", targetType: "task", diff: { reason: e.message } });
    throw e;
  }
}

/** Editing a task's payload invalidates any pending approval and opens a new one for the new hash. */
const UpdateTaskDto = z.object({ objective: z.string().min(1).max(4000).optional(), input: z.record(z.string(), z.unknown()).optional() });
export async function updateTaskPayload(db: Db, ctx: Ctx, taskId: string, raw: unknown) {
  assertOwner(ctx);
  const dto = UpdateTaskDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const t = await tx.task.findFirst({ where: { id: taskId, companyId: ctx.companyId } });
    if (!t) throw notFound("task");
    if (!["CREATED", "BLOCKED_DEPENDENCY", "WAITING_APPROVAL"].includes(t.state)) throw new DomainError("ILLEGAL_TRANSITION", `task payload cannot change in state ${t.state}`);
    const next = { ...t, objective: dto.objective ?? t.objective, input: dto.input ?? t.input };
    const hash = payloadHash(taskPayload(next));
    const res = await tx.task.updateMany({
      where: { id: t.id, version: t.version },
      data: { objective: next.objective, input: json(next.input), payloadHash: hash, approvedPayloadHash: null, version: { increment: 1 } },
    });
    if (res.count !== 1) throw new DomainError("VERSION_CONFLICT", "task changed concurrently");
    const updated = (await tx.task.findUnique({ where: { id: t.id } }))!;
    if (t.state === "WAITING_APPROVAL") {
      const open = await tx.humanTask.findMany({ where: { taskId: t.id, kind: "APPROVAL", status: "OPEN" } });
      for (const h of open) {
        await tx.humanTask.update({ where: { id: h.id }, data: { status: "CANCELLED", resolvedAt: new Date(), ownerResponse: json({ reason: "payload changed; approval invalidated" }) } });
        await emitEvent(tx, ctx, { type: "human.resolved", aggregateType: "human_task", aggregateId: h.id, payload: { humanTaskId: h.id, taskId: t.id, status: "CANCELLED", reason: "payload changed" } });
      }
      await openApprovalRequest(tx, ctx, updated, (await getActivePolicy(tx, ctx.companyId)).config);
    }
    await emitEvent(tx, ctx, { type: "task.state_changed", aggregateType: "task", aggregateId: t.id, payload: { taskId: t.id, agentId: t.assigneeAgentId, from: t.state, to: t.state, payloadChanged: true } });
    await audit(tx, ctx, { action: "task.update_payload", targetType: "task", targetId: t.id, diff: { oldHash: t.payloadHash, newHash: hash } });
    return updated;
  });
}

/** Cancels in-tx: idle tasks finish CANCELLED at once; running tasks become CANCEL_REQUESTED. */
export async function cancelTaskInTx(tx: Tx, ctx: Ctx, t: Task, reason: string): Promise<Task> {
  if (t.state === "CANCEL_REQUESTED" || t.state === "CANCELLED") return t;
  if (t.state === "SUCCEEDED" || t.state === "FAILED") throw new DomainError("CONFLICT", `task already ${t.state}`);
  if (t.state === "RUNNING") return transitionTask(tx, ctx, t, "CANCEL_REQUESTED", { errorMessage: reason });
  if (!IDLE_CANCELLABLE_STATES.includes(t.state)) throw new DomainError("ILLEGAL_TRANSITION", `cannot cancel from ${t.state}`);
  const done = await transitionTask(tx, ctx, t, "CANCELLED", { errorCode: "CANCELLED", errorMessage: reason });
  await closeOpenHumanTasks(tx, ctx, t.id, "CANCELLED", reason);
  await failDependents(tx, ctx, t.id, "DEPENDENCY_CANCELLED");
  await refreshAgentExecution(tx, ctx, t.assigneeAgentId);
  return done;
}

export async function cancelTask(db: Db, ctx: Ctx, taskId: string, reason: string) {
  assertOwner(ctx);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const t = await tx.task.findFirst({ where: { id: taskId, companyId: ctx.companyId } });
    if (!t) throw notFound("task");
    const r = await cancelTaskInTx(tx, ctx, t, reason || "cancelled by owner");
    await audit(tx, ctx, { action: "task.cancel", targetType: "task", targetId: taskId, diff: { from: t.state, to: r.state, reason } });
    return r;
  });
}

/** Owner retry with a reason. External side-effect tasks need reconciliation first. */
export async function retryTask(db: Db, ctx: Ctx, taskId: string, reason: string) {
  assertOwner(ctx);
  if (!reason.trim()) throw invalid("a reason is required to retry");
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const t = await tx.task.findFirst({ where: { id: taskId, companyId: ctx.companyId } });
    if (!t) throw notFound("task");
    if (!["FAILED", "WAITING_QUOTA", "WAITING_RUNTIME"].includes(t.state)) throw new DomainError("ILLEGAL_TRANSITION", `cannot retry from ${t.state}`);
    if (t.errorCode === "RECONCILE_REQUIRED") throw new DomainError("CONFLICT", "external side effect outcome unknown: reconcile before retrying");
    if (t.assigneeAgentId) {
      const a = await tx.agent.findUnique({ where: { id: t.assigneeAgentId } });
      if (a?.status === "ARCHIVED") throw invalid("assignee is archived");
    }
    const failures = await tx.taskAttempt.count({ where: { taskId, status: "FAILED" } });
    const r = await transitionTask(tx, ctx, t, "QUEUED", { errorCode: null, errorMessage: null, notBefore: null, maxAttempts: Math.max(t.maxAttempts, failures + 1) });
    await audit(tx, ctx, { action: "task.retry", targetType: "task", targetId: taskId, diff: { from: t.state, reason } });
    await refreshAgentExecution(tx, ctx, t.assigneeAgentId);
    return r;
  });
}

export async function closeOpenHumanTasks(tx: Tx, ctx: Ctx, taskId: string, status: "CANCELLED" | "EXPIRED", reason: string) {
  const open = await tx.humanTask.findMany({ where: { taskId, status: "OPEN" } });
  for (const h of open) {
    await tx.humanTask.update({ where: { id: h.id }, data: { status, resolvedAt: new Date(), ownerResponse: json({ reason }) } });
    await emitEvent(tx, ctx, { type: "human.resolved", aggregateType: "human_task", aggregateId: h.id, payload: { humanTaskId: h.id, taskId, status, reason } });
  }
}

/** Dependencies release only on success (spec §8.1). */
export async function releaseDependents(tx: Tx, ctx: Ctx, taskId: string): Promise<void> {
  const edges = await tx.taskDependency.findMany({ where: { dependsOnTaskId: taskId }, select: { taskId: true } });
  if (!edges.length) return;
  const policy = (await getActivePolicy(tx, ctx.companyId)).config;
  for (const { taskId: depId } of edges) {
    const dep = await tx.task.findUnique({ where: { id: depId } });
    if (!dep || dep.state !== "BLOCKED_DEPENDENCY") continue;
    const pending = await tx.taskDependency.count({ where: { taskId: depId, dependsOn: { state: { not: "SUCCEEDED" } } } });
    if (pending === 0) {
      await routeReadyTask(tx, ctx, dep, policy);
      await refreshAgentExecution(tx, ctx, dep.assigneeAgentId);
    }
  }
}

export async function failDependents(tx: Tx, ctx: Ctx, taskId: string, code: string): Promise<void> {
  const edges = await tx.taskDependency.findMany({ where: { dependsOnTaskId: taskId }, select: { taskId: true } });
  for (const { taskId: depId } of edges) {
    const dep = await tx.task.findUnique({ where: { id: depId } });
    if (!dep || dep.state !== "BLOCKED_DEPENDENCY") continue;
    await transitionTask(tx, ctx, dep, "FAILED", { errorCode: code, errorMessage: `dependency ${taskId} did not succeed` });
    await failDependents(tx, ctx, depId, code);
    await refreshAgentExecution(tx, ctx, dep.assigneeAgentId);
  }
}
