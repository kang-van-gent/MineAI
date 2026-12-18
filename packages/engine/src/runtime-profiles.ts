import { CreateRuntimeProfileDto } from "@aicos/contracts";
import { isUniqueViolation, Prisma, type Db } from "@aicos/db";
import { createAdapter, runtimeEnvFromProcess, type RuntimeEnv } from "@aicos/runtime";
import { assertOwner, type Ctx } from "./context";
import { DomainError, notFound } from "./errors";
import { audit, emitEvent, json, withCompanyTx } from "./tx";

export async function createRuntimeProfile(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const dto = CreateRuntimeProfileDto.parse(raw);
  try {
    return await withCompanyTx(db, ctx.companyId, async (tx) => {
      const p = await tx.runtimeProfile.create({
        data: {
          companyId: ctx.companyId, name: dto.name, adapterType: dto.adapterType, model: dto.model, credentialRef: dto.credentialRef,
          maxTurns: dto.maxTurns, timeoutMs: dto.timeoutMs, concurrency: dto.concurrency, inputTokenCap: dto.inputTokenCap, outputTokenCap: dto.outputTokenCap,
          pricing: dto.pricing ? json(dto.pricing) : Prisma.JsonNull, config: json(dto.config), capabilityStatus: "UNKNOWN",
        },
      });
      await audit(tx, ctx, { action: "runtime_profile.create", targetType: "runtime_profile", targetId: p.id, diff: dto });
      return p;
    });
  } catch (e) {
    if (isUniqueViolation(e)) throw new DomainError("CONFLICT", "a runtime profile with this name already exists");
    throw e;
  }
}

/** Capability + health probe. Unknown or unavailable profiles can never be used for dispatch. */
export async function probeRuntimeProfile(db: Db, ctx: Ctx, id: string, env: RuntimeEnv = runtimeEnvFromProcess()) {
  assertOwner(ctx);
  const p = await db.runtimeProfile.findFirst({ where: { id, companyId: ctx.companyId } });
  if (!p) throw notFound("runtime profile");
  const adapter = createAdapter(p, env);
  const [caps, health] = await Promise.all([adapter.capabilities(), adapter.health()]);
  const status = caps.status === "AVAILABLE" && health.status !== "OFFLINE" ? "AVAILABLE" : "UNAVAILABLE";
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const u = await tx.runtimeProfile.update({
      where: { id },
      data: {
        capabilityStatus: status, capabilities: json(caps), capabilityNote: caps.note ?? health.note ?? null, lastProbeAt: new Date(),
        quotaResetAt: health.status === "QUOTA_EXHAUSTED" ? (health.resetAt ? new Date(health.resetAt) : p.quotaResetAt) : null,
      },
    });
    await emitEvent(tx, ctx, { type: "runtime_profile.updated", aggregateType: "runtime_profile", aggregateId: id, payload: { runtimeProfileId: id, capabilityStatus: status, health: health.status } });
    await audit(tx, ctx, { action: "runtime_profile.probe", targetType: "runtime_profile", targetId: id, diff: { status, health: health.status, note: caps.note } });
    return { profile: u, capabilities: caps, health };
  });
}
