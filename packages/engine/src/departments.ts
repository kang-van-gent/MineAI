import { wouldCreateParentCycle } from "@aicos/company-core";
import { CreateDepartmentDto, UpdateDepartmentDto } from "@aicos/contracts";
import { isUniqueViolation, type Db } from "@aicos/db";
import { assertOwner, type Ctx } from "./context";
import { DomainError, invalid, notFound } from "./errors";
import { audit, emitEvent, withCompanyTx } from "./tx";

export async function createDepartment(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const dto = CreateDepartmentDto.parse(raw);
  try {
    return await withCompanyTx(db, ctx.companyId, async (tx) => {
      if (dto.parentId && !(await tx.department.findFirst({ where: { id: dto.parentId, companyId: ctx.companyId } }))) throw invalid("parent department not found");
      if (dto.leadAgentId && !(await tx.agent.findFirst({ where: { id: dto.leadAgentId, companyId: ctx.companyId } }))) throw invalid("lead agent not found");
      const d = await tx.department.create({ data: { companyId: ctx.companyId, ...dto } });
      await emitEvent(tx, ctx, { type: "department.created", aggregateType: "department", aggregateId: d.id, payload: { departmentId: d.id, name: d.name } });
      await audit(tx, ctx, { action: "department.create", targetType: "department", targetId: d.id, diff: dto });
      return d;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("CONFLICT", "a department with this name already exists");
    throw e;
  }
}

export async function updateDepartment(db: Db, ctx: Ctx, id: string, raw: unknown) {
  assertOwner(ctx);
  const dto = UpdateDepartmentDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const d = await tx.department.findFirst({ where: { id, companyId: ctx.companyId } });
    if (!d) throw notFound("department");
    if (dto.parentId !== undefined) {
      if (dto.parentId && !(await tx.department.findFirst({ where: { id: dto.parentId, companyId: ctx.companyId } }))) throw invalid("parent department not found");
      const all = await tx.department.findMany({ where: { companyId: ctx.companyId }, select: { id: true, parentId: true } });
      if (wouldCreateParentCycle(new Map(all.map((x) => [x.id, x.parentId])), id, dto.parentId)) throw invalid("department hierarchy would contain a cycle");
    }
    if (dto.leadAgentId && !(await tx.agent.findFirst({ where: { id: dto.leadAgentId, companyId: ctx.companyId, status: { not: "ARCHIVED" } } }))) throw invalid("lead agent not found");
    const u = await tx.department.update({ where: { id }, data: dto });
    await emitEvent(tx, ctx, { type: "department.updated", aggregateType: "department", aggregateId: id, payload: { departmentId: id, fields: Object.keys(dto) } });
    await audit(tx, ctx, { action: "department.update", targetType: "department", targetId: id, diff: dto });
    return u;
  });
}
