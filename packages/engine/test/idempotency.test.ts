// T13 idempotent task creation, scheduling and dispatch.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectPrisma } from "@aicos/db";
import { createSchedule, createTask, resetDatabase, schedulerTick, startAttempt } from "../src";
import { db, fixture, reload, run, task } from "./helpers";

beforeAll(() => resetDatabase(db));
afterAll(() => disconnectPrisma());

describe("T13 idempotency", () => {
  it("same key + same payload returns the same task; different payload conflicts", async () => {
    const f = await fixture();
    const a = await createTask(db, f.ctx, task(f.agentId, { idempotencyKey: "daily-research:2026-12-17" }));
    const b = await createTask(db, f.ctx, task(f.agentId, { idempotencyKey: "daily-research:2026-12-17" }));
    expect(a.created).toBe(true);
    expect(b).toMatchObject({ created: false, task: { id: a.task.id } });
    await expect(createTask(db, f.ctx, task(f.agentId, { idempotencyKey: "daily-research:2026-12-17", objective: "other" }))).rejects.toMatchObject({ code: "IDEMPOTENCY_CONFLICT" });
  });

  it("concurrent creates with one key produce exactly one task", async () => {
    const f = await fixture();
    const results = await Promise.all(Array.from({ length: 8 }, () => createTask(db, f.ctx, task(f.agentId, { idempotencyKey: "k-concurrent" }))));
    expect(new Set(results.map((r) => r.task.id)).size).toBe(1);
    expect(results.filter((r) => r.created)).toHaveLength(1);
    expect(await db.task.count({ where: { companyId: f.companyId } })).toBe(1);
  });

  it("dispatching the same task twice runs it once", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { input: { mock: { delayMs: 50 } } }));
    const results = await Promise.all([run(f.companyId, t.id), run(f.companyId, t.id), run(f.companyId, t.id)]);
    expect(results.filter((r) => r === "finished")).toHaveLength(1);
    expect(await db.taskAttempt.count({ where: { taskId: t.id } })).toBe(1);
    expect((await reload(t.id)).state).toBe("SUCCEEDED");
    expect((await startAttempt(db, f.companyId, t.id, "late")).kind).toBe("skip");
  });

  it("scheduler ticks (repeated or concurrent) create one task per occurrence", async () => {
    const f = await fixture();
    const s = await createSchedule(db, f.ctx, { name: "hourly", cron: "0 * * * *", taskTemplate: { type: "plan.daily", objective: "plan", assigneeAgentId: f.agentId, outputSchema: "plan.daily.v1" } });
    const occ = s.nextRunAt!;
    const at = new Date(occ.getTime() + 1000);
    await Promise.all([schedulerTick(db, at), schedulerTick(db, at), schedulerTick(db, at)]);
    await db.schedule.update({ where: { id: s.id }, data: { nextRunAt: occ } }); // simulate a restart replaying the same occurrence
    await schedulerTick(db, at);
    const tasks = await db.task.findMany({ where: { scheduleId: s.id } });
    expect(tasks).toHaveLength(1);
    expect(tasks[0]!.idempotencyKey).toBe(`schedule:${s.id}:${occ.toISOString()}`);
  });

  it("missed runs: SKIP drops them, ONE runs a single catch-up", async () => {
    const f = await fixture();
    const tpl = { type: "plan.daily", objective: "plan", assigneeAgentId: f.agentId, outputSchema: "plan.daily.v1" };
    const skip = await createSchedule(db, f.ctx, { name: "skip", cron: "0 9 * * *", catchupPolicy: "SKIP", taskTemplate: tpl });
    const one = await createSchedule(db, f.ctx, { name: "one", cron: "0 9 * * *", catchupPolicy: "ONE", taskTemplate: tpl });
    const threeDaysLate = new Date(skip.nextRunAt!.getTime() + 3 * 86_400_000 + 3 * 3600_000);
    await schedulerTick(db, threeDaysLate);
    expect(await db.task.count({ where: { scheduleId: skip.id } })).toBe(0);
    expect(await db.task.count({ where: { scheduleId: one.id } })).toBe(1);
    expect((await db.schedule.findUniqueOrThrow({ where: { id: skip.id } })).nextRunAt!.getTime()).toBeGreaterThan(threeDaysLate.getTime());
  });
});
