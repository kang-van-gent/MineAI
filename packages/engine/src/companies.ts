import { DEFAULT_POLICY, type PolicyConfig } from "@aicos/contracts";
import type { Db } from "@aicos/db";
import { newCorrelationId } from "./context";
import { audit, json } from "./tx";
import { seedBuiltinTools } from "./tools-registry";
import { provisionOffice } from "./office";

/** Bootstraps a company with owner membership, policy v1 and the built-in tool registry. */
export async function createCompany(db: Db, input: { ownerUserId: string; name: string; isDemo: boolean; timezone?: string; policy?: PolicyConfig }) {
  return db.$transaction(async (tx) => {
    const company = await tx.company.create({
      data: { ownerId: input.ownerUserId, name: input.name, isDemo: input.isDemo, timezone: input.timezone ?? "Asia/Bangkok" },
    });
    await tx.membership.create({ data: { companyId: company.id, userId: input.ownerUserId, role: "OWNER" } });
    const policy = await tx.companyPolicy.create({
      data: { companyId: company.id, version: 1, config: json(input.policy ?? DEFAULT_POLICY), note: "initial default policy", createdBy: input.ownerUserId },
    });
    await tx.company.update({ where: { id: company.id }, data: { activePolicyVersionId: policy.id } });
    await seedBuiltinTools(tx, company.id);
    const ctx = { companyId: company.id, actor: { type: "USER" as const, id: input.ownerUserId }, correlationId: newCorrelationId() };
    await audit(tx, ctx, { action: "company.create", targetType: "company", targetId: company.id, diff: { name: input.name, isDemo: input.isDemo } });
    const office = await provisionOffice(tx, ctx);
    return { ...company, activePolicyVersionId: policy.id, activeLayoutId: office.layoutId };
  }, { maxWait: 10_000, timeout: 20_000 });
}

export async function getMembership(db: Db, companyId: string, userId: string) {
  return db.membership.findUnique({ where: { companyId_userId: { companyId, userId } } });
}
