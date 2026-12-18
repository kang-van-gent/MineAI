import { CreateScheduleDto } from "@aicos/contracts";
import type { Db } from "@aicos/db";
import cronParser from "cron-parser";
import { assertOwner, systemCtx, type Ctx } from "./context";
import { DomainError, invalid } from "./errors";
import { createTaskInTx } from "./tasks";
import { audit, emitEvent, json, withCompanyTx } from "./tx";

/** A run more than this late counts as "missed" for the SKIP policy. */
export const SCHEDULE_GRACE_MS = 5 * 60_000;

export function nextOccurrence(cron: string, tz: string, after: Date): Date {
  return cronParser.parseExpression(cron, { currentDate: after, tz }).next().toDate();
}

function validateCron(cron: string, tz: string) {
  try {
    nextOccurrence(cron, tz, new Date());
  } catch (e) {
    throw invalid(`invalid cron or timezone: ${(e as Error).message}`);
  }
}

export async function createSchedule(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const dto = CreateScheduleDto.parse(raw);
  validateCron(dto.cron, dto.timezone);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const s = await tx.schedule.create({
      data: {
        companyId: ctx.companyId, name: dto.name, cron: dto.cron, timezone: dto.timezone, enabled: dto.enabled, catchupPolicy: dto.catchupPolicy,
        taskTemplate: json(dto.taskTemplate), nextRunAt: nextOccurrence(dto.cron, dto.timezone, new Date()), createdBy: ctx.actor.id,
      },
    });
    await audit(tx, ctx, { action: "schedule.create", targetType: "schedule", targetId: s.id, diff: dto });
    return s;
  });
}

export async function setScheduleEnabled(db: Db, ctx: Ctx, id: string, enabled: boolean) {
  assertOwner(ctx);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const s = await tx.schedule.findFirst({ where: { id, companyId: ctx.companyId } });
    if (!s) throw new DomainError("NOT_FOUND", "schedule not found");
    const u = await tx.schedule.update({ where: { id }, data: { enabled, nextRunAt: enabled ? nextOccurrence(s.cron, s.timezone, new Date()) : s.nextRunAt } });
    await audit(tx, ctx, { action: enabled ? "schedule.enable" : "schedule.disable", targetType: "schedule", targetId: id });
    return u;
  });
}

/**
 * Fires due schedules. Each occurrence gets a deterministic idempotency key
 * (`schedule:<id>:<occurrence ISO>`), so restarts or concurrent schedulers never create duplicates.
 * Missed runs: SKIP drops occurrences older than the grace window; ONE runs the latest one once.
 */
export async function schedulerTick(db: Db, now = new Date()): Promise<number> {
  const due = await db.schedule.findMany({ where: { enabled: true, nextRunAt: { lte: now } }, select: { id: true, companyId: true }, take: 50 });
  let fired = 0;
  for (const d of due) {
    const ctx = systemCtx(d.companyId, "scheduler");
    await withCompanyTx(db, d.companyId, async (tx, company) => {
      const s = await tx.schedule.findUnique({ where: { id: d.id } });
      if (!s || !s.enabled || !s.nextRunAt || s.nextRunAt > now) return;
      // Latest occurrence <= now, starting at the stored next run.
      let latest = s.nextRunAt;
      for (let i = 0; i < 10_000; i++) {
        const n = nextOccurrence(s.cron, s.timezone, latest);
        if (n > now) break;
        latest = n;
      }
      const late = now.getTime() - latest.getTime();
      const run = company.controlState === "RUNNING" && (s.catchupPolicy === "ONE" || late <= SCHEDULE_GRACE_MS);
      if (run) {
        try {
          const { created, task } = await createTaskInTx(tx, ctx, { ...(s.taskTemplate as object), idempotencyKey: `schedule:${s.id}:${latest.toISOString()}` }, { scheduleId: s.id });
          if (created) {
            fired++;
            await emitEvent(tx, ctx, { type: "schedule.fired", aggregateType: "schedule", aggregateId: s.id, payload: { scheduleId: s.id, occurrence: latest.toISOString(), taskId: task.id } });
          }
        } catch (e) {
          await audit(tx, ctx, { action: "schedule.fire", targetType: "schedule", targetId: s.id, outcome: "FAILED", diff: { error: (e as Error).message } });
        }
      }
      await tx.schedule.update({ where: { id: s.id }, data: { lastRunAt: run ? latest : s.lastRunAt, nextRunAt: nextOccurrence(s.cron, s.timezone, now) } });
    });
  }
  return fired;
}
