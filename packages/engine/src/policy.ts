import { PolicyConfigSchema, type PolicyConfig } from "@aicos/contracts";
import type { Db, Tx } from "@aicos/db";
import { assertOwner, type Ctx } from "./context";
import { DomainError } from "./errors";
import { audit, emitEvent, json, withCompanyTx } from "./tx";

export async function getActivePolicy(tx: Tx | Db, companyId: string): Promise<{ id: string; version: number; config: PolicyConfig }> {
  const company = await tx.company.findUnique({ where: { id: companyId }, select: { activePolicyVersionId: true } });
  if (!company?.activePolicyVersionId) throw new DomainError("INTERNAL", "company has no active policy");
  const p = await tx.companyPolicy.findUnique({ where: { id: company.activePolicyVersionId } });
  if (!p || p.companyId !== companyId) throw new DomainError("INTERNAL", "active policy missing");
  return { id: p.id, version: p.version, config: PolicyConfigSchema.parse(p.config) };
}

/**
 * Owner-only. Creates a new immutable policy version and activates it. Agents (including the CEO)
 * can only *propose* policy changes; nothing in the agent tool surface reaches this function.
 */
export async function publishPolicy(db: Db, ctx: Ctx, config: unknown, note: string) {
  assertOwner(ctx);
  const parsed = PolicyConfigSchema.safeParse(config);
  if (!parsed.success) throw new DomainError("VALIDATION_FAILED", "invalid policy", parsed.error.issues);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const last = await tx.companyPolicy.findFirst({ where: { companyId: ctx.companyId }, orderBy: { version: "desc" } });
    const p = await tx.companyPolicy.create({
      data: { companyId: ctx.companyId, version: (last?.version ?? 0) + 1, config: json(parsed.data), note, createdBy: ctx.actor.id },
    });
    await tx.company.update({ where: { id: ctx.companyId }, data: { activePolicyVersionId: p.id } });
    await emitEvent(tx, ctx, { type: "policy.published", aggregateType: "policy", aggregateId: p.id, payload: { version: p.version } });
    await audit(tx, ctx, { action: "policy.publish", targetType: "policy", targetId: p.id, diff: { from: last?.version ?? null, to: p.version, note } });
    return p;
  });
}
