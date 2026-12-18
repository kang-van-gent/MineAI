import { randomUUID } from "node:crypto";
import type { MembershipRole } from "@aicos/contracts";
import { forbidden } from "./errors";

export type ActorType = "USER" | "AGENT" | "SYSTEM";
export interface Actor {
  type: ActorType;
  id: string;
  /** Present for USER actors: membership role in ctx.companyId. */
  role?: MembershipRole;
}
export interface Ctx {
  companyId: string;
  actor: Actor;
  correlationId: string;
}

export const newCorrelationId = () => randomUUID();

export function systemCtx(companyId: string, id = "system", correlationId: string = newCorrelationId()): Ctx {
  return { companyId, actor: { type: "SYSTEM", id }, correlationId };
}

export function ownerCtx(companyId: string, userId: string, correlationId: string = newCorrelationId()): Ctx {
  return { companyId, actor: { type: "USER", id: userId, role: "OWNER" }, correlationId };
}

/** Owner-only commands (policy, budgets, grants, approvals, stop/resume, lifecycle). */
export function assertOwner(ctx: Ctx): void {
  if (ctx.actor.type !== "USER" || ctx.actor.role !== "OWNER") throw forbidden("owner role required");
}

/** Owner or the system (worker/scheduler). Agents never reach these commands directly. */
export function assertOwnerOrSystem(ctx: Ctx): void {
  if (ctx.actor.type === "SYSTEM") return;
  assertOwner(ctx);
}
