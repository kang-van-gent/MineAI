import { randomUUID } from "node:crypto";
import type { EventType } from "@aicos/contracts";
import { Prisma, type Db, type Tx } from "@aicos/db";
import type { Ctx } from "./context";
import { notFound } from "./errors";

export interface LockedCompany {
  id: string;
  controlState: "RUNNING" | "STOPPING" | "STOPPED";
  isDemo: boolean;
  activePolicyVersionId: string | null;
}

/**
 * Every mutating command runs in a transaction that first takes a row lock on the company.
 * This gives a single lock order (company → anything else, so no deadlocks), serialises
 * budget checks atomically, and makes event `seq` commit order equal allocation order so
 * replay by `afterSeq` never skips an event that commits late. Trade-off: one writer per
 * company at a time, which is fine for the single-owner MVP (ADR-0003).
 */
export async function withCompanyTx<T>(db: Db, companyId: string, fn: (tx: Tx, company: LockedCompany) => Promise<T>): Promise<T> {
  return db.$transaction(
    async (tx) => {
      const rows = await tx.$queryRaw<{ id: string; control_state: LockedCompany["controlState"]; is_demo: boolean; active_policy_version_id: string | null }[]>`
        SELECT id, control_state, is_demo, active_policy_version_id FROM companies WHERE id = ${companyId}::uuid FOR UPDATE`;
      const r = rows[0];
      if (!r) throw notFound("company");
      return fn(tx, { id: r.id, controlState: r.control_state, isDemo: r.is_demo, activePolicyVersionId: r.active_policy_version_id });
    },
    { maxWait: 10_000, timeout: 20_000 },
  );
}

export interface EmitInput {
  type: EventType;
  aggregateType: string;
  aggregateId: string;
  payload: Record<string, unknown>;
}

/** Appends a domain event (= outbox row) in the caller's transaction. Requires the company lock. */
export async function emitEvent(tx: Tx, ctx: Ctx, e: EmitInput): Promise<{ id: string; seq: number }> {
  const rows = await tx.$queryRaw<{ event_seq: number }[]>`
    UPDATE companies SET event_seq = event_seq + 1 WHERE id = ${ctx.companyId}::uuid RETURNING event_seq`;
  const seq = rows[0]!.event_seq;
  const id = randomUUID();
  await tx.domainEvent.create({
    data: {
      id, companyId: ctx.companyId, seq, type: e.type, aggregateType: e.aggregateType, aggregateId: e.aggregateId,
      correlationId: ctx.correlationId, payload: e.payload as Prisma.InputJsonValue,
    },
  });
  return { id, seq };
}

const SECRET_KEY = /(secret|password|passwd|token|apikey|api_key|otp|cookie|authorization)/i;

/** Removes secret-looking keys recursively; credential *references* (credentialRef) are kept. */
export function redact(v: unknown, depth = 0): unknown {
  if (depth > 8 || v === null || typeof v !== "object") return v;
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1));
  const out: Record<string, unknown> = {};
  for (const [k, val] of Object.entries(v as Record<string, unknown>)) {
    out[k] = SECRET_KEY.test(k) && !/ref$/i.test(k) ? "[REDACTED]" : redact(val, depth + 1);
  }
  return out;
}

export interface AuditInput {
  action: string;
  targetType: string;
  targetId?: string | null;
  outcome?: "SUCCESS" | "DENIED" | "FAILED";
  diff?: unknown;
}

export async function audit(tx: Tx | Db, ctx: Ctx | { companyId: string | null; actor: Ctx["actor"]; correlationId: string }, a: AuditInput): Promise<void> {
  await tx.auditLog.create({
    data: {
      companyId: ctx.companyId, actorType: ctx.actor.type, actorId: ctx.actor.id, action: a.action,
      targetType: a.targetType, targetId: a.targetId ?? null, outcome: a.outcome ?? "SUCCESS", correlationId: ctx.correlationId,
      redactedDiff: a.diff === undefined ? Prisma.JsonNull : (redact(a.diff) as Prisma.InputJsonValue),
    },
  });
}

/** Denials must be recorded even though the command's own transaction rolls back. */
export async function auditDenied(db: Db, ctx: Ctx, a: Omit<AuditInput, "outcome">): Promise<void> {
  try {
    await audit(db, ctx, { ...a, outcome: "DENIED" });
  } catch {
    /* audit of a denial must never mask the original error */
  }
}

export const json = (v: unknown) => v as Prisma.InputJsonValue;
