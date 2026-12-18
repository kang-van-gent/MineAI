import { percentUsed } from "@aicos/company-core";
import type { Db } from "@aicos/db";
import { budgetUse } from "./budget";
import { notFound } from "./errors";
import { getActivePolicy } from "./policy";

const page = <T extends { id: string }>(rows: T[], limit: number) => ({ items: rows.slice(0, limit), nextCursor: rows.length > limit ? rows[limit - 1]!.id : null });

export async function overview(db: Db, companyId: string) {
  const company = await db.company.findUnique({ where: { id: companyId } });
  if (!company) throw notFound("company");
  const now = new Date();
  const [agentGroups, execGroups, taskGroups, humanOpen, budgets, profiles, settled] = await Promise.all([
    db.agent.groupBy({ by: ["status"], where: { companyId }, _count: { _all: true } }),
    db.agent.groupBy({ by: ["executionStatus"], where: { companyId, status: { not: "ARCHIVED" } }, _count: { _all: true } }),
    db.task.groupBy({ by: ["state"], where: { companyId }, _count: { _all: true } }),
    db.humanTask.count({ where: { companyId, status: "OPEN" } }),
    db.budget.findMany({ where: { companyId, status: "ACTIVE", scopeType: "COMPANY", periodStart: { lte: now }, periodEnd: { gt: now } } }),
    db.runtimeProfile.findMany({ where: { companyId, archivedAt: null }, select: { id: true, name: true, adapterType: true, capabilityStatus: true, quotaResetAt: true } }),
    db.ledgerEntry.aggregate({ where: { companyId, settledAt: { not: null }, category: "commission" }, _sum: { amountMinor: true } }),
  ]);
  const uses = await budgetUse(db, budgets.map((b) => b.id));
  const unresolved = await db.budgetReservation.aggregate({ where: { companyId, status: "UNRESOLVED" }, _sum: { maxMinor: true }, _count: { _all: true } });
  const toMap = <K extends string>(g: { _count: { _all: number } }[], key: K) => Object.fromEntries(g.map((x) => [(x as unknown as Record<K, string>)[key], x._count._all]));
  return {
    company: { id: company.id, name: company.name, isDemo: company.isDemo, timezone: company.timezone, controlState: company.controlState, controlReason: company.controlReason, controlChangedAt: company.controlChangedAt },
    lastSeq: company.eventSeq,
    agents: { byStatus: toMap(agentGroups, "status"), byExecution: toMap(execGroups, "executionStatus") },
    tasks: { byState: toMap(taskGroups, "state") },
    humanTasksOpen: humanOpen,
    budget: uses.map((u) => {
      const b = budgets.find((x) => x.id === u.id)!;
      return { budgetId: u.id, capMinor: u.cap_minor, committedMinor: u.used, percent: percentUsed(u.used, u.cap_minor), periodEnd: b.periodEnd, note: b.note };
    }),
    unresolvedCost: { count: unresolved._count._all, heldMaxMinor: unresolved._sum.maxMinor ?? 0 },
    runtimes: profiles,
    // Revenue only ever comes from settled ledger entries; none exist until Milestone D.
    revenue: { settledMinor: settled._sum.amountMinor ?? 0, source: "ledger_entries (settled only)" },
  };
}

export async function listAgents(db: Db, companyId: string, includeArchived = false) {
  const agents = await db.agent.findMany({
    where: { companyId, ...(includeArchived ? {} : { status: { not: "ARCHIVED" } }) },
    orderBy: { createdAt: "asc" },
    include: { department: { select: { id: true, name: true } }, runtimeProfile: { select: { id: true, name: true, adapterType: true, capabilityStatus: true } }, toolGrants: { include: { tool: { select: { key: true } } } } },
  });
  const active = await db.task.groupBy({ by: ["assigneeAgentId"], where: { companyId, state: { in: ["QUEUED", "RUNNING", "WAITING_HUMAN", "WAITING_QUOTA", "WAITING_RUNTIME", "WAITING_APPROVAL", "CANCEL_REQUESTED"] } }, _count: { _all: true } });
  const activeBy = new Map(active.map((a) => [a.assigneeAgentId, a._count._all]));
  return agents.map(({ toolGrants, ...a }) => ({ ...a, tools: toolGrants.map((g) => g.tool.key), openTasks: activeBy.get(a.id) ?? 0 }));
}

export async function getAgent(db: Db, companyId: string, id: string) {
  const a = await db.agent.findFirst({
    where: { id, companyId },
    include: {
      department: true, runtimeProfile: true,
      versions: { orderBy: { version: "desc" }, take: 20 },
      toolGrants: { include: { tool: { select: { key: true, name: true, risk: true, approvalClass: true } } } },
      skills: { include: { skillVersion: { include: { skill: true } } } },
    },
  });
  if (!a) throw notFound("agent");
  const [tasks, events, usage] = await Promise.all([
    db.task.findMany({ where: { companyId, assigneeAgentId: id }, orderBy: { createdAt: "desc" }, take: 20 }),
    db.domainEvent.findMany({ where: { companyId, OR: [{ aggregateId: id }, { payload: { path: ["agentId"], equals: id } }] }, orderBy: { seq: "desc" }, take: 30 }),
    db.usageLog.aggregate({ where: { companyId, agentId: id }, _sum: { costMinor: true, calls: true }, _count: { _all: true } }),
  ]);
  const unknownCost = await db.usageLog.count({ where: { companyId, agentId: id, costMinor: null } });
  return { ...a, recentTasks: tasks, recentEvents: events, usage: { knownCostMinor: usage._sum.costMinor ?? 0, calls: usage._sum.calls ?? 0, attempts: usage._count._all, unknownCostAttempts: unknownCost } };
}

export const listDepartments = (db: Db, companyId: string) =>
  db.department.findMany({ where: { companyId }, orderBy: { name: "asc" }, include: { _count: { select: { agents: true } } } });

export const listRuntimeProfiles = (db: Db, companyId: string) => db.runtimeProfile.findMany({ where: { companyId }, orderBy: { createdAt: "asc" } });

export const listSkills = (db: Db, companyId: string) => db.skill.findMany({ where: { companyId }, include: { versions: { orderBy: { version: "desc" } } }, orderBy: { key: "asc" } });

export const listTools = (db: Db, companyId: string) => db.tool.findMany({ where: { companyId }, orderBy: { key: "asc" } });

export async function listTasks(db: Db, companyId: string, q: { state?: string; agentId?: string; cursor?: string; limit: number }) {
  const rows = await db.task.findMany({
    where: { companyId, ...(q.state ? { state: q.state as never } : {}), ...(q.agentId ? { assigneeAgentId: q.agentId } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take: q.limit + 1,
    ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
  });
  return page(rows, q.limit);
}

export async function getTask(db: Db, companyId: string, id: string) {
  const t = await db.task.findFirst({
    where: { id, companyId },
    include: { attempts: { orderBy: { attemptNo: "asc" } }, humanTasks: { orderBy: { createdAt: "asc" } }, artifacts: true, dependencies: true, dependents: true },
  });
  if (!t) throw notFound("task");
  const events = await db.domainEvent.findMany({ where: { companyId, aggregateId: id }, orderBy: { seq: "asc" }, take: 200 });
  return { ...t, events };
}

export const listHumanTasks = (db: Db, companyId: string, status?: string) =>
  db.humanTask.findMany({ where: { companyId, ...(status ? { status: status as never } : {}) }, orderBy: [{ status: "asc" }, { createdAt: "desc" }], include: { task: { select: { id: true, type: true, objective: true, input: true, state: true, payloadHash: true, sideEffect: true, assigneeAgentId: true } } }, take: 200 });

export async function financeSummary(db: Db, companyId: string) {
  const budgets = await db.budget.findMany({ where: { companyId }, orderBy: { createdAt: "desc" } });
  const uses = new Map((await budgetUse(db, budgets.map((b) => b.id))).map((u) => [u.id, u.used]));
  const [usage, unknown, byStatus] = await Promise.all([
    db.usageLog.findMany({ where: { companyId }, orderBy: { createdAt: "desc" }, take: 100 }),
    db.usageLog.count({ where: { companyId, costMinor: null } }),
    db.budgetReservation.groupBy({ by: ["status"], where: { companyId }, _sum: { maxMinor: true, actualMinor: true }, _count: { _all: true } }),
  ]);
  return {
    budgets: budgets.map((b) => ({ ...b, committedMinor: uses.get(b.id) ?? 0, percent: percentUsed(uses.get(b.id) ?? 0, b.capMinor) })),
    reservations: byStatus.map((r) => ({ status: r.status, count: r._count._all, maxMinor: r._sum.maxMinor ?? 0, actualMinor: r._sum.actualMinor ?? 0 })),
    usage,
    unknownCostEntries: unknown,
    ledger: await db.ledgerEntry.findMany({ where: { companyId }, orderBy: { createdAt: "desc" }, take: 100 }),
  };
}

export async function listAudit(db: Db, companyId: string, q: { cursor?: string; limit: number; action?: string }) {
  const rows = await db.auditLog.findMany({
    where: { companyId, ...(q.action ? { action: { startsWith: q.action } } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }], take: q.limit + 1, ...(q.cursor ? { cursor: { id: q.cursor }, skip: 1 } : {}),
  });
  return page(rows, q.limit);
}

export const listSchedules = (db: Db, companyId: string) => db.schedule.findMany({ where: { companyId }, orderBy: { createdAt: "asc" } });

export async function policyInfo(db: Db, companyId: string) {
  const active = await getActivePolicy(db, companyId);
  const versions = await db.companyPolicy.findMany({ where: { companyId }, orderBy: { version: "desc" }, select: { id: true, version: true, note: true, createdAt: true, createdBy: true } });
  return { active, versions };
}
