import { canTransitionAgent, wouldCreateParentCycle } from "@aicos/company-core";
import { AgentConfigDto, CreateAgentDto, UpdateAgentDto, type AgentStatus } from "@aicos/contracts";
import type { Db, Tx } from "@aicos/db";
import { assertOwner, type Ctx } from "./context";
import { DomainError, invalid, notFound } from "./errors";
import { getActivePolicy } from "./policy";
import { audit, emitEvent, json, withCompanyTx } from "./tx";
import { cancelTaskInTx } from "./tasks";

async function assertSameCompany(tx: Tx, ctx: Ctx, refs: { departmentId?: string | null; managerAgentId?: string | null; runtimeProfileId?: string | null }) {
  if (refs.departmentId) {
    const d = await tx.department.findFirst({ where: { id: refs.departmentId, companyId: ctx.companyId, archivedAt: null } });
    if (!d) throw invalid("department not found in this company");
  }
  if (refs.managerAgentId) {
    const m = await tx.agent.findFirst({ where: { id: refs.managerAgentId, companyId: ctx.companyId } });
    if (!m) throw invalid("manager not found in this company");
    if (m.status === "ARCHIVED") throw invalid("manager is archived");
  }
  if (refs.runtimeProfileId) {
    const p = await tx.runtimeProfile.findFirst({ where: { id: refs.runtimeProfileId, companyId: ctx.companyId, archivedAt: null } });
    if (!p) throw invalid("runtime profile not found in this company");
  }
}

async function loadAgent(tx: Tx | Db, ctx: Ctx, id: string) {
  const a = await tx.agent.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!a) throw notFound("agent");
  return a;
}

export async function createAgent(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const dto = CreateAgentDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    await assertSameCompany(tx, ctx, dto);
    const agent = await tx.agent.create({
      data: {
        companyId: ctx.companyId, name: dto.name, role: dto.role, departmentId: dto.departmentId, managerAgentId: dto.managerAgentId,
        runtimeProfileId: dto.runtimeProfileId, autonomyMode: dto.autonomyMode, maxConcurrency: dto.maxConcurrency, status: "DRAFT",
      },
    });
    const v = await createAgentVersion(tx, ctx, agent.id, 1, dto.config);
    const updated = await tx.agent.update({ where: { id: agent.id }, data: { currentVersionId: v.id } });
    await emitEvent(tx, ctx, { type: "agent.created", aggregateType: "agent", aggregateId: agent.id, payload: { agentId: agent.id, name: agent.name, role: agent.role, status: agent.status } });
    await audit(tx, ctx, { action: "agent.create", targetType: "agent", targetId: agent.id, diff: dto });
    return updated;
  });
}

async function createAgentVersion(tx: Tx, ctx: Ctx, agentId: string, version: number, cfg: AgentConfigDto) {
  return tx.agentVersion.create({
    data: {
      agentId, companyId: ctx.companyId, version, description: cfg.description, prompt: cfg.prompt, goals: json(cfg.goals), kpis: json(cfg.kpis),
      modelPreference: cfg.modelPreference, memoryScope: cfg.memoryScope, maxTurns: cfg.maxTurns, timeoutMs: cfg.timeoutMs,
      perTaskCapMinor: cfg.perTaskCapMinor, createdBy: `${ctx.actor.type}:${ctx.actor.id}`,
    },
  });
}

export async function updateAgent(db: Db, ctx: Ctx, id: string, raw: unknown) {
  assertOwner(ctx);
  const dto = UpdateAgentDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const a = await loadAgent(tx, ctx, id);
    if (a.version !== dto.version) throw new DomainError("VERSION_CONFLICT", "agent was modified by someone else; reload and retry", { currentVersion: a.version });
    if (a.status === "ARCHIVED") throw new DomainError("ILLEGAL_TRANSITION", "archived agents are read-only; restore first");
    await assertSameCompany(tx, ctx, dto);
    if (dto.managerAgentId !== undefined) {
      const all = await tx.agent.findMany({ where: { companyId: ctx.companyId }, select: { id: true, managerAgentId: true } });
      const parentOf = new Map(all.map((x) => [x.id, x.managerAgentId]));
      if (wouldCreateParentCycle(parentOf, id, dto.managerAgentId)) throw invalid("manager assignment would create a reporting cycle");
    }
    let currentVersionId = a.currentVersionId;
    if (dto.config) {
      const last = await tx.agentVersion.findFirst({ where: { agentId: id }, orderBy: { version: "desc" } });
      currentVersionId = (await createAgentVersion(tx, ctx, id, (last?.version ?? 0) + 1, dto.config)).id;
    }
    const { version: _v, config: _c, ...fields } = dto;
    const updated = await tx.agent.update({ where: { id }, data: { ...fields, currentVersionId, version: { increment: 1 } } });
    // Runtime changes apply to future attempts only: running attempts keep their captured profile.
    await emitEvent(tx, ctx, { type: "agent.updated", aggregateType: "agent", aggregateId: id, payload: { agentId: id, fields: Object.keys(fields), newConfigVersion: !!dto.config } });
    await audit(tx, ctx, { action: "agent.update", targetType: "agent", targetId: id, diff: dto });
    return updated;
  });
}

/** Activation gate: runtime must be probed AVAILABLE and every grant must be allowed by policy. */
export async function validateAgentForActivation(tx: Tx, ctx: Ctx, agentId: string): Promise<string[]> {
  const a = await tx.agent.findFirst({ where: { id: agentId, companyId: ctx.companyId }, include: { runtimeProfile: true, toolGrants: { include: { tool: true } } } });
  if (!a) throw notFound("agent");
  const problems: string[] = [];
  if (!a.runtimeProfile) problems.push("no runtime profile assigned");
  else if (a.runtimeProfile.archivedAt) problems.push("runtime profile is archived");
  else if (a.runtimeProfile.capabilityStatus !== "AVAILABLE") problems.push(`runtime profile capability is ${a.runtimeProfile.capabilityStatus} (run the capability probe)`);
  if (!a.currentVersionId) problems.push("no configuration version");
  const policy = await getActivePolicy(tx, ctx.companyId);
  for (const g of a.toolGrants) {
    if (g.tool.approvalClass === "FORBIDDEN") problems.push(`tool ${g.tool.key} is forbidden for agents`);
    if (!policy.config.allowedTools.includes(g.tool.key)) problems.push(`tool ${g.tool.key} not allowed by policy v${policy.version}`);
  }
  return problems;
}

async function setStatus(tx: Tx, ctx: Ctx, id: string, to: AgentStatus, eventType: "agent.activated" | "agent.paused" | "agent.archived" | "agent.restored", extra: Record<string, unknown> = {}) {
  const a = await loadAgent(tx, ctx, id);
  if (a.status === to) return a;
  if (!canTransitionAgent(a.status, to)) throw new DomainError("ILLEGAL_TRANSITION", `agent cannot go ${a.status} → ${to}`);
  const updated = await tx.agent.update({ where: { id }, data: { status: to, archivedAt: to === "ARCHIVED" ? new Date() : to === "PAUSED" && a.status === "ARCHIVED" ? null : a.archivedAt, version: { increment: 1 } } });
  await emitEvent(tx, ctx, { type: eventType, aggregateType: "agent", aggregateId: id, payload: { agentId: id, from: a.status, to, ...extra } });
  await audit(tx, ctx, { action: `agent.${to.toLowerCase()}`, targetType: "agent", targetId: id, diff: { from: a.status, to, ...extra } });
  return updated;
}

export async function activateAgent(db: Db, ctx: Ctx, id: string) {
  assertOwner(ctx);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const problems = await validateAgentForActivation(tx, ctx, id);
    if (problems.length) throw new DomainError("VALIDATION_FAILED", "agent configuration is not valid for activation", problems);
    return setStatus(tx, ctx, id, "ACTIVE", "agent.activated");
  });
}

export async function pauseAgent(db: Db, ctx: Ctx, id: string) {
  assertOwner(ctx);
  return withCompanyTx(db, ctx.companyId, (tx) => setStatus(tx, ctx, id, "PAUSED", "agent.paused"));
}

/**
 * Archive: blocks new dispatch. Tasks not yet running are cancelled. Running attempts are either
 * asked to cancel (CANCEL) or allowed to finish (DRAIN). History, versions and memory are kept.
 */
export async function archiveAgent(db: Db, ctx: Ctx, id: string, inFlight: "CANCEL" | "DRAIN") {
  assertOwner(ctx);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const open = await tx.task.findMany({ where: { companyId: ctx.companyId, assigneeAgentId: id, state: { notIn: ["SUCCEEDED", "FAILED", "CANCELLED"] } } });
    for (const t of open) {
      if ((t.state === "RUNNING" || t.state === "CANCEL_REQUESTED") && inFlight === "DRAIN") continue;
      await cancelTaskInTx(tx, ctx, t, "agent archived");
    }
    await tx.department.updateMany({ where: { companyId: ctx.companyId, leadAgentId: id }, data: { leadAgentId: null } });
    // Archived agents leave the office: free their workstation for someone else.
    const seat = await tx.agent.findFirst({ where: { id, companyId: ctx.companyId }, select: { workstationId: true } });
    if (seat?.workstationId) {
      await tx.agent.update({ where: { id }, data: { workstationId: null } });
      await emitEvent(tx, ctx, { type: "agent.workstation_assigned", aggregateType: "agent", aggregateId: id, payload: { agentId: id, workstationId: null, previous: seat.workstationId, reason: "archived" } });
    }
    return setStatus(tx, ctx, id, "ARCHIVED", "agent.archived", { inFlight, openTasks: open.length });
  });
}

export async function restoreAgent(db: Db, ctx: Ctx, id: string) {
  assertOwner(ctx);
  return withCompanyTx(db, ctx.companyId, (tx) => setStatus(tx, ctx, id, "PAUSED", "agent.restored"));
}

/** Copies configuration and grants; never identity, secrets, budget usage, memory or tasks. */
export async function duplicateAgent(db: Db, ctx: Ctx, id: string) {
  assertOwner(ctx);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const a = await tx.agent.findFirst({ where: { id, companyId: ctx.companyId }, include: { toolGrants: true, skills: true } });
    if (!a) throw notFound("agent");
    const v = a.currentVersionId ? await tx.agentVersion.findUnique({ where: { id: a.currentVersionId } }) : null;
    const copy = await tx.agent.create({
      data: {
        companyId: ctx.companyId, name: `${a.name} (copy)`.slice(0, 120), role: a.role, departmentId: a.departmentId, managerAgentId: a.managerAgentId,
        runtimeProfileId: a.runtimeProfileId, autonomyMode: a.autonomyMode, maxConcurrency: a.maxConcurrency, status: "DRAFT",
        characterVersionId: a.characterVersionId,
      },
    });
    const cfg = AgentConfigDto.parse(v ? { description: v.description, prompt: v.prompt, goals: v.goals, kpis: v.kpis, modelPreference: v.modelPreference, memoryScope: v.memoryScope, maxTurns: v.maxTurns, timeoutMs: v.timeoutMs, perTaskCapMinor: v.perTaskCapMinor } : {});
    const nv = await createAgentVersion(tx, ctx, copy.id, 1, cfg);
    for (const g of a.toolGrants) await tx.agentToolGrant.create({ data: { companyId: ctx.companyId, agentId: copy.id, toolId: g.toolId, scope: json(g.scope), expiresAt: g.expiresAt, grantedBy: ctx.actor.id } });
    for (const s of a.skills) await tx.agentSkill.create({ data: { companyId: ctx.companyId, agentId: copy.id, skillVersionId: s.skillVersionId } });
    const updated = await tx.agent.update({ where: { id: copy.id }, data: { currentVersionId: nv.id } });
    await emitEvent(tx, ctx, { type: "agent.created", aggregateType: "agent", aggregateId: copy.id, payload: { agentId: copy.id, name: copy.name, role: copy.role, status: copy.status, duplicatedFrom: id } });
    await audit(tx, ctx, { action: "agent.duplicate", targetType: "agent", targetId: copy.id, diff: { from: id } });
    return updated;
  });
}

