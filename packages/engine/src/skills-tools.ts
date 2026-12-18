import { CreateSkillDto, CreateSkillVersionDto, SetAgentSkillsDto, SetToolGrantsDto } from "@aicos/contracts";
import { isUniqueViolation, type Db } from "@aicos/db";
import { assertOwner, type Ctx } from "./context";
import { DomainError, invalid, notFound } from "./errors";
import { getActivePolicy } from "./policy";
import { audit, json, withCompanyTx } from "./tx";

export async function createSkill(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const dto = CreateSkillDto.parse(raw);
  try {
    return await withCompanyTx(db, ctx.companyId, async (tx) => {
      const s = await tx.skill.create({ data: { companyId: ctx.companyId, key: dto.key, name: dto.name } });
      const v = await tx.skillVersion.create({
        data: { skillId: s.id, companyId: ctx.companyId, version: 1, instructions: dto.instructions, outputSchema: dto.outputSchema, toolRequirements: json(dto.toolRequirements), createdBy: ctx.actor.id },
      });
      await audit(tx, ctx, { action: "skill.create", targetType: "skill", targetId: s.id, diff: dto });
      return { ...s, versions: [v] };
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("CONFLICT", "skill key already exists");
    throw e;
  }
}

/** Training = a new versioned skill revision; never weight fine-tuning (spec §6.2). */
export async function addSkillVersion(db: Db, ctx: Ctx, skillId: string, raw: unknown) {
  assertOwner(ctx);
  const dto = CreateSkillVersionDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const s = await tx.skill.findFirst({ where: { id: skillId, companyId: ctx.companyId } });
    if (!s) throw notFound("skill");
    const last = await tx.skillVersion.findFirst({ where: { skillId }, orderBy: { version: "desc" } });
    const v = await tx.skillVersion.create({
      data: { skillId, companyId: ctx.companyId, version: (last?.version ?? 0) + 1, instructions: dto.instructions, outputSchema: dto.outputSchema, toolRequirements: json(dto.toolRequirements), createdBy: ctx.actor.id },
    });
    await audit(tx, ctx, { action: "skill.version", targetType: "skill", targetId: skillId, diff: { version: v.version } });
    return v;
  });
}

export async function setAgentSkills(db: Db, ctx: Ctx, agentId: string, raw: unknown) {
  assertOwner(ctx);
  const dto = SetAgentSkillsDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    if (!(await tx.agent.findFirst({ where: { id: agentId, companyId: ctx.companyId } }))) throw notFound("agent");
    const versions = await tx.skillVersion.findMany({ where: { id: { in: dto.skillVersionIds }, companyId: ctx.companyId } });
    if (versions.length !== new Set(dto.skillVersionIds).size) throw invalid("unknown skill version for this company");
    await tx.agentSkill.deleteMany({ where: { agentId } });
    for (const v of versions) await tx.agentSkill.create({ data: { agentId, skillVersionId: v.id, companyId: ctx.companyId } });
    await audit(tx, ctx, { action: "agent.skills.set", targetType: "agent", targetId: agentId, diff: dto });
    return versions;
  });
}

/** Owner-only, replaces the agent's grant set. Forbidden or policy-disallowed tools are rejected. */
export async function setToolGrants(db: Db, ctx: Ctx, agentId: string, raw: unknown) {
  assertOwner(ctx);
  const dto = SetToolGrantsDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const agent = await tx.agent.findFirst({ where: { id: agentId, companyId: ctx.companyId } });
    if (!agent) throw notFound("agent");
    const policy = await getActivePolicy(tx, ctx.companyId);
    const tools = await tx.tool.findMany({ where: { companyId: ctx.companyId, key: { in: dto.grants.map((g) => g.toolKey) } } });
    const byKey = new Map(tools.map((t) => [t.key, t]));
    for (const g of dto.grants) {
      const t = byKey.get(g.toolKey);
      if (!t) throw invalid(`unknown tool ${g.toolKey}`);
      if (t.approvalClass === "FORBIDDEN") throw new DomainError("POLICY_DENIED", `tool ${g.toolKey} cannot be granted to agents`);
      if (!policy.config.allowedTools.includes(g.toolKey)) throw new DomainError("POLICY_DENIED", `tool ${g.toolKey} is not allowed by policy v${policy.version}`);
    }
    const before = await tx.agentToolGrant.findMany({ where: { agentId }, include: { tool: { select: { key: true } } } });
    await tx.agentToolGrant.deleteMany({ where: { agentId } });
    for (const g of dto.grants) {
      await tx.agentToolGrant.create({
        data: { companyId: ctx.companyId, agentId, toolId: byKey.get(g.toolKey)!.id, scope: json(g.scope), expiresAt: g.expiresAt ? new Date(g.expiresAt) : null, grantedBy: ctx.actor.id },
      });
    }
    await audit(tx, ctx, { action: "agent.tool_grants.set", targetType: "agent", targetId: agentId, diff: { before: before.map((b) => b.tool.key), after: dto.grants.map((g) => g.toolKey) } });
    return dto.grants;
  });
}
