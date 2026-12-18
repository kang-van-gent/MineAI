import { randomUUID } from "node:crypto";
import { actualCost, estimateMaxCost, payloadHash as hashOf, type PricingTable } from "@aicos/company-core";
import { isOutputSchemaName, OutputSchemas, type PolicyConfig } from "@aicos/contracts";
import type { Agent, AgentVersion, Db, RuntimeProfile, Task, TaskAttempt, Tx } from "@aicos/db";
import { createAdapter, runtimeEnvFromProcess, type RunResult, type RuntimeEnv } from "@aicos/runtime";
import { refreshAgentExecution } from "./agent-exec";
import { BudgetBlocked, reserveBudgets, settleReservations } from "./budget";
import { systemCtx, type Ctx } from "./context";
import { finalizeIfIdle } from "./control";
import { getActivePolicy } from "./policy";
import { failDependents, releaseDependents, transitionTask } from "./tasks";
import { executeTool } from "./tool-gateway";
import { audit, emitEvent, json, withCompanyTx } from "./tx";

export type StartResult =
  | { kind: "started"; ctx: Ctx; task: Task; attempt: TaskAttempt; agent: Agent; version: AgentVersion | null; profile: RuntimeProfile; policy: PolicyConfig }
  | { kind: "skip"; reason: string }
  | { kind: "defer"; delayMs: number; reason: string };

/** Max consecutive quota/offline deferrals before a task fails instead of waiting again. */
export const MAX_DEFERRALS = 5;

export function retryDelayMs(failures: number): number {
  const base = Number(process.env.AICOS_RETRY_BASE_MS ?? 2000);
  if (base <= 0) return 0;
  return Math.min(60_000, base * 2 ** Math.max(0, failures - 1)) + Math.floor(Math.random() * Math.min(500, base));
}

const pricingOf = (p: RuntimeProfile) => (p.pricing ?? null) as PricingTable | null;

/**
 * Claims a QUEUED task for execution in one transaction: checks stop flag, agent state, runtime
 * availability/quota, concurrency, cost bounds and budgets; then creates the attempt + reservations
 * and moves the task to RUNNING. Idempotent: anything not QUEUED is skipped.
 */
export async function startAttempt(db: Db, companyId: string, taskId: string, workerId: string): Promise<StartResult> {
  const ctx = systemCtx(companyId, `worker:${workerId}`, `task:${taskId}`);
  return withCompanyTx(db, companyId, async (tx, company) => {
    if (company.controlState !== "RUNNING") return { kind: "skip", reason: `company ${company.controlState}` };
    const task = await tx.task.findFirst({ where: { id: taskId, companyId } });
    if (!task || task.state !== "QUEUED") return { kind: "skip", reason: `task ${task?.state ?? "missing"}` };
    if (task.notBefore && task.notBefore > new Date()) return { kind: "defer", delayMs: task.notBefore.getTime() - Date.now(), reason: "not before" };
    if (!task.assigneeAgentId) return fail(tx, ctx, task, "NO_ASSIGNEE", "task has no assignee");
    const agent = await tx.agent.findUnique({ where: { id: task.assigneeAgentId } });
    if (!agent || agent.status !== "ACTIVE") return { kind: "skip", reason: `agent ${agent?.status ?? "missing"}` };
    const profile = agent.runtimeProfileId ? await tx.runtimeProfile.findUnique({ where: { id: agent.runtimeProfileId } }) : null;
    if (!profile || profile.archivedAt) return fail(tx, ctx, task, "NO_RUNTIME", "agent has no usable runtime profile");
    const policy = (await getActivePolicy(tx, companyId)).config;
    if (profile.capabilityStatus !== "AVAILABLE") {
      return wait(tx, ctx, task, "WAITING_RUNTIME", new Date(Date.now() + policy.limits.quotaCooldownSeconds * 1000), `runtime profile ${profile.capabilityStatus}`);
    }
    if (profile.quotaResetAt && profile.quotaResetAt > new Date()) {
      return wait(tx, ctx, task, "WAITING_QUOTA", profile.quotaResetAt, "runtime quota exhausted");
    }
    const running = await tx.taskAttempt.count({ where: { companyId, status: "RUNNING" } });
    if (running >= policy.limits.maxConcurrentTasks) return { kind: "defer", delayMs: 1000, reason: "company concurrency limit" };
    const agentRunning = await tx.taskAttempt.count({ where: { agentId: agent.id, status: "RUNNING" } });
    if (agentRunning >= agent.maxConcurrency) return { kind: "defer", delayMs: 1000, reason: "agent concurrency limit" };
    const profileRunning = await tx.taskAttempt.count({ where: { runtimeProfileId: profile.id, status: "RUNNING" } });
    if (profileRunning >= profile.concurrency) return { kind: "defer", delayMs: 1000, reason: "runtime concurrency limit" };

    const version = agent.currentVersionId ? await tx.agentVersion.findUnique({ where: { id: agent.currentVersionId } }) : null;
    const maxTurns = Math.min(version?.maxTurns ?? profile.maxTurns, profile.maxTurns, policy.limits.maxTurns);
    const est = estimateMaxCost(pricingOf(profile), { inputTokenCap: profile.inputTokenCap, outputTokenCap: profile.outputTokenCap, maxCalls: maxTurns, boundedToolCostsMinor: 0 });
    if (est.kind === "unbounded") {
      await emitEvent(tx, ctx, { type: "budget.blocked", aggregateType: "task", aggregateId: task.id, payload: { taskId, agentId: agent.id, reason: est.reason } });
      return fail(tx, ctx, task, "COST_UNBOUNDED", est.reason);
    }
    const cap = Math.min(policy.caps.perTaskMaxMinor, version?.perTaskCapMinor ?? Number.MAX_SAFE_INTEGER);
    if (est.maxMinor > cap) {
      await emitEvent(tx, ctx, { type: "budget.blocked", aggregateType: "task", aggregateId: task.id, payload: { taskId, agentId: agent.id, reason: "per-task cap", estimatedMaxMinor: est.maxMinor, capMinor: cap } });
      return fail(tx, ctx, task, "BUDGET_EXCEEDED", `estimated max ${est.maxMinor} exceeds per-task cap ${cap}`);
    }
    const attemptId = randomUUID();
    const leaseMs = policy.limits.leaseSeconds * 1000;
    try {
      await reserveBudgets(tx, ctx, {
        agentId: agent.id, departmentId: agent.departmentId, attemptId, maxMinor: est.maxMinor,
        requireCompanyBudget: policy.caps.requireBudgetForPaidWork, warnAt: policy.caps.warnAtPercent, leaseMs,
      });
    } catch (e) {
      if (!(e instanceof BudgetBlocked)) throw e;
      await emitEvent(tx, ctx, { type: "budget.blocked", aggregateType: "task", aggregateId: task.id, payload: { taskId, agentId: agent.id, reason: e.message, details: e.details } });
      return fail(tx, ctx, task, "BUDGET_EXCEEDED", e.message);
    }
    const attempt = await tx.taskAttempt.create({
      data: {
        id: attemptId, companyId, taskId, attemptNo: task.attemptCount + 1, agentId: agent.id, agentVersionId: version?.id ?? null,
        runtimeProfileId: profile.id, workerId, leaseExpiresAt: new Date(Date.now() + leaseMs),
        usage: json({ estimatedMaxMinor: est.maxMinor, priceVersion: est.priceVersion, isMockPrice: est.isMock }),
      },
    });
    const started = await transitionTask(tx, ctx, task, "RUNNING", { attemptCount: task.attemptCount + 1, notBefore: null }, { attemptId, estimatedMaxMinor: est.maxMinor });
    await refreshAgentExecution(tx, ctx, agent.id);
    return { kind: "started", ctx, task: started, attempt, agent, version, profile, policy };
  });
}

async function fail(tx: Tx, ctx: Ctx, task: Task, code: string, message: string): Promise<StartResult> {
  await transitionTask(tx, ctx, task, "FAILED", { errorCode: code, errorMessage: message });
  await failDependents(tx, ctx, task.id, "DEPENDENCY_FAILED");
  await refreshAgentExecution(tx, ctx, task.assigneeAgentId, true);
  return { kind: "skip", reason: code };
}

async function wait(tx: Tx, ctx: Ctx, task: Task, state: "WAITING_QUOTA" | "WAITING_RUNTIME", until: Date, reason: string): Promise<StartResult> {
  await transitionTask(tx, ctx, task, state, { notBefore: until, errorMessage: reason });
  await emitEvent(tx, ctx, {
    type: state === "WAITING_QUOTA" ? "runtime.quota_blocked" : "runtime.offline", aggregateType: "task", aggregateId: task.id,
    payload: { taskId: task.id, agentId: task.assigneeAgentId, until: until.toISOString(), reason },
  });
  await refreshAgentExecution(tx, ctx, task.assigneeAgentId);
  return { kind: "skip", reason };
}

export interface RunOptions {
  workerId: string;
  env?: RuntimeEnv;
  /** How often to heartbeat the lease and poll for cancellation. */
  pollMs?: number;
}

/** Full attempt lifecycle for one dequeued job. Safe to call more than once per task. */
export type RunOutcome = "finished" | "skip" | { defer: number };

export async function runTask(db: Db, companyId: string, taskId: string, opts: RunOptions): Promise<RunOutcome> {
  const s = await startAttempt(db, companyId, taskId, opts.workerId);
  if (s.kind === "skip") return "skip";
  if (s.kind === "defer") return { defer: Math.max(250, s.delayMs) };
  const { ctx, task, attempt, agent, version, profile, policy } = s;
  const adapter = createAdapter(profile, opts.env ?? runtimeEnvFromProcess());
  const ac = new AbortController();
  let abortReason: "timeout" | "cancel" | "lease_lost" | null = null;
  const abort = (r: NonNullable<typeof abortReason>) => { if (!abortReason) { abortReason = r; ac.abort(); } };

  const leaseMs = policy.limits.leaseSeconds * 1000;
  const pollMs = opts.pollMs ?? Math.max(250, Math.min(5000, leaseMs / 3));
  const timeoutMs = Math.min(version?.timeoutMs ?? profile.timeoutMs, profile.timeoutMs);
  const timer = setTimeout(() => abort("timeout"), timeoutMs);
  const heartbeat = setInterval(async () => {
    try {
      const r = await db.taskAttempt.updateMany({ where: { id: attempt.id, status: "RUNNING" }, data: { leaseExpiresAt: new Date(Date.now() + leaseMs) } });
      if (r.count === 0) return abort("lease_lost");
      const [t, c] = await Promise.all([
        db.task.findUnique({ where: { id: task.id }, select: { state: true } }),
        db.company.findUnique({ where: { id: companyId }, select: { controlState: true } }),
      ]);
      if (t?.state === "CANCEL_REQUESTED" || c?.controlState !== "RUNNING") abort("cancel");
    } catch { /* transient DB error: next tick retries; lease expiry is the backstop */ }
  }, pollMs);

  let result: RunResult;
  try {
    const health = await adapter.health();
    if (health.status === "OFFLINE") result = { status: "runtime_unavailable", message: health.note ?? "runtime offline", usage: { inputTokens: null, outputTokens: null, calls: 0, reported: true } };
    else if (health.status === "QUOTA_EXHAUSTED") result = { status: "quota_exhausted", resetAt: health.resetAt, usage: { inputTokens: null, outputTokens: null, calls: 0, reported: true } };
    else {
      const grants = await db.agentToolGrant.findMany({ where: { agentId: agent.id }, include: { tool: true } });
      const call = { companyId, agentId: agent.id, taskId: task.id, attemptId: attempt.id };
      result = await adapter.execute(
        {
          companyId, agentId: agent.id, agentVersionId: version?.id ?? null, taskId: task.id, attemptId: attempt.id, taskType: task.type,
          objective: task.objective, input: task.input as Record<string, unknown>,
          boundedContext: { prompt: version?.prompt ?? "", goals: (version?.goals as string[]) ?? [], acceptanceCriteria: task.acceptanceCriteria as string[] },
          outputSchema: isOutputSchemaName(task.outputSchema) ? task.outputSchema : "generic.text.v1",
          tools: grants.map((g) => ({ key: g.tool.key, description: g.tool.description, inputSchema: g.tool.inputSchema })),
          maxTurns: Math.min(version?.maxTurns ?? profile.maxTurns, profile.maxTurns, policy.limits.maxTurns), timeoutMs, costReservationIds: [],
        },
        {
          thinking: async (note) => {
            await withCompanyTx(db, companyId, (tx) => emitEvent(tx, ctx, { type: "runtime.thinking", aggregateType: "task", aggregateId: task.id, payload: { agentId: agent.id, taskId: task.id, attemptId: attempt.id, note: note.slice(0, 300) } }));
          },
          callTool: (key, input) => executeTool(db, ctx, call, key, input),
        },
        ac.signal,
      );
    }
  } catch (e) {
    result = { status: "failed", errorCode: "ADAPTER_ERROR", message: (e as Error).message.slice(0, 500), retryable: true, usage: { inputTokens: null, outputTokens: null, calls: 1, reported: false } };
  } finally {
    clearTimeout(timer);
    clearInterval(heartbeat);
  }
  if (abortReason === "timeout" && result.status === "cancelled") result = { status: "failed", errorCode: "TIMEOUT", message: `attempt exceeded ${timeoutMs}ms`, retryable: true, usage: result.usage };
  await finishAttempt(db, ctx, attempt.id, result);
  return "finished";
}

/** Records usage/cost, settles reservations and moves the task to its next state, in one transaction. */
export async function finishAttempt(db: Db, ctx: Ctx, attemptId: string, result: RunResult): Promise<void> {
  await withCompanyTx(db, ctx.companyId, async (tx) => {
    const attempt = await tx.taskAttempt.findUnique({ where: { id: attemptId } });
    if (!attempt || attempt.status !== "RUNNING") return; // already finalised (e.g. lease expired)
    let task = await tx.task.findUniqueOrThrow({ where: { id: attempt.taskId } });
    const profile = await tx.runtimeProfile.findUniqueOrThrow({ where: { id: attempt.runtimeProfileId } });
    const pricing = pricingOf(profile);
    const policy = (await getActivePolicy(tx, ctx.companyId)).config;
    const u = result.usage;

    // ---- cost accounting (spec §7.3) ----
    const est = (attempt.usage as { estimatedMaxMinor?: number } | null)?.estimatedMaxMinor ?? null;
    const cost = u.calls === 0 ? 0 : u.reported ? actualCost(pricing, u) : null;
    await settleReservations(tx, attemptId, u.calls === 0 ? { kind: "release" } : cost === null ? { kind: "unknown" } : { kind: "actual", minor: cost });
    await tx.usageLog.create({
      data: {
        companyId: ctx.companyId, attemptId, agentId: attempt.agentId, provider: profile.adapterType, model: profile.model,
        inputTokens: u.inputTokens, outputTokens: u.outputTokens, calls: u.calls, costMinor: cost, estimateMinor: est,
        estimateFlag: cost === null, source: profile.adapterType === "mock" || pricing?.isMock ? "mock" : u.reported ? "provider" : "estimate",
        priceVersion: pricing?.priceVersion ?? null,
      },
    });

    const endAttempt = (status: TaskAttempt["status"], errorCode?: string, errorMessage?: string) =>
      tx.taskAttempt.update({ where: { id: attemptId }, data: { status, endedAt: new Date(), errorCode: errorCode ?? null, errorMessage: errorMessage ?? null, usage: json({ ...(attempt.usage as object), ...u, costMinor: cost }) } });

    const failOrRetry = async (code: string, message: string, retryable: boolean) => {
      await endAttempt("FAILED", code, message);
      if (task.state === "CANCEL_REQUESTED") { task = await transitionTask(tx, ctx, task, "CANCELLED", { errorCode: "CANCELLED", errorMessage: task.errorMessage ?? message }); await failDependents(tx, ctx, task.id, "DEPENDENCY_CANCELLED"); return; }
      const failures = await tx.taskAttempt.count({ where: { taskId: task.id, status: "FAILED" } });
      if (retryable && task.sideEffect === "NONE" && failures < task.maxAttempts) {
        task = await transitionTask(tx, ctx, task, "QUEUED", { errorCode: code, errorMessage: message, notBefore: new Date(Date.now() + retryDelayMs(failures)) });
      } else {
        task = await transitionTask(tx, ctx, task, "FAILED", { errorCode: code, errorMessage: message });
        await failDependents(tx, ctx, task.id, "DEPENDENCY_FAILED");
      }
    };

    switch (result.status) {
      case "succeeded": {
        const schema = isOutputSchemaName(task.outputSchema) ? OutputSchemas[task.outputSchema] : null;
        const parsed = schema ? schema.safeParse(result.structuredOutput) : null;
        if (!parsed?.success) {
          await failOrRetry("OUTPUT_INVALID", `output failed ${task.outputSchema} validation`, true);
          break;
        }
        await endAttempt("SUCCEEDED");
        const art = await tx.artifact.create({
          data: { companyId: ctx.companyId, taskId: task.id, attemptId, mediaType: "application/json", content: json(parsed.data), checksum: hashOf(parsed.data), provenance: json({ source: "runtime", adapter: profile.adapterType, model: profile.model, attemptId, isDemo: profile.adapterType === "mock" }) },
        });
        task = await transitionTask(tx, ctx, task, "SUCCEEDED", { result: parsed.data, resultArtifactId: art.id, errorCode: null, errorMessage: null });
        await releaseDependents(tx, ctx, task.id);
        break;
      }
      case "failed":
        await failOrRetry(result.errorCode, result.message, result.retryable);
        break;
      case "cancelled":
        await endAttempt("CANCELLED");
        if (task.state === "CANCEL_REQUESTED") {
          task = await transitionTask(tx, ctx, task, "CANCELLED", { errorCode: "CANCELLED" });
          await failDependents(tx, ctx, task.id, "DEPENDENCY_CANCELLED");
        } else await failOrRetry("ABORTED", "attempt aborted", true);
        break;
      case "quota_exhausted": {
        await endAttempt("DEFERRED", "QUOTA_EXHAUSTED");
        const until = result.resetAt ? new Date(result.resetAt) : new Date(Date.now() + policy.limits.quotaCooldownSeconds * 1000);
        await tx.runtimeProfile.update({ where: { id: profile.id }, data: { quotaResetAt: until } });
        if (task.state === "CANCEL_REQUESTED") { task = await transitionTask(tx, ctx, task, "CANCELLED", { errorCode: "CANCELLED" }); break; }
        task = await transitionTask(tx, ctx, task, "WAITING_QUOTA", { notBefore: until, errorMessage: "provider quota exhausted" });
        // No fallback to another provider: waiting is the only outcome (spec §7.1, T09).
        await emitEvent(tx, ctx, { type: "runtime.quota_blocked", aggregateType: "task", aggregateId: task.id, payload: { taskId: task.id, agentId: attempt.agentId, runtimeProfileId: profile.id, until: until.toISOString() } });
        break;
      }
      case "runtime_unavailable": {
        await endAttempt("DEFERRED", "RUNTIME_UNAVAILABLE", result.message);
        if (task.state === "CANCEL_REQUESTED") { task = await transitionTask(tx, ctx, task, "CANCELLED", { errorCode: "CANCELLED" }); break; }
        const until = new Date(Date.now() + policy.limits.quotaCooldownSeconds * 1000);
        task = await transitionTask(tx, ctx, task, "WAITING_RUNTIME", { notBefore: until, errorMessage: result.message });
        await emitEvent(tx, ctx, { type: "runtime.offline", aggregateType: "task", aggregateId: task.id, payload: { taskId: task.id, agentId: attempt.agentId, runtimeProfileId: profile.id, reason: result.message } });
        break;
      }
      case "needs_human": {
        await endAttempt("SUCCEEDED");
        if (task.state === "CANCEL_REQUESTED") { task = await transitionTask(tx, ctx, task, "CANCELLED", { errorCode: "CANCELLED" }); break; }
        task = await transitionTask(tx, ctx, task, "WAITING_HUMAN");
        const h = await tx.humanTask.create({
          data: {
            companyId: ctx.companyId, taskId: task.id, kind: "MANUAL", title: result.human.title.slice(0, 200), whyHuman: result.human.whyHuman,
            steps: json(result.human.steps), evidenceRequired: json(result.human.evidenceRequired), estimatedMinutes: result.human.estimatedMinutes ?? null,
          },
        });
        await emitEvent(tx, ctx, { type: "human.required", aggregateType: "human_task", aggregateId: h.id, payload: { humanTaskId: h.id, taskId: task.id, agentId: attempt.agentId, kind: "MANUAL", title: h.title } });
        break;
      }
    }
    await audit(tx, ctx, { action: "task.attempt.finish", targetType: "task", targetId: task.id, diff: { attemptId, result: result.status, costMinor: cost, state: task.state } });
    await refreshAgentExecution(tx, ctx, attempt.agentId, task.state === "FAILED");
    await finalizeIfIdle(tx, ctx);
  });
}
