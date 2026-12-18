// T09 quota/offline, T14 emergency stop/resume, lease expiry recovery.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectPrisma } from "@aicos/db";
import { createTask, retryTask, emergencyStop, executeTool, expireLeases, MAX_DEFERRALS, requeueWaiting, resetDatabase, resumeCompany, startAttempt } from "../src";
import { db, fixture, reload, run, task } from "./helpers";

beforeAll(() => resetDatabase(db));
afterAll(() => disconnectPrisma());

const waitFor = async (fn: () => Promise<boolean>, ms = 5000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await new Promise((r) => setTimeout(r, 25)); }
  throw new Error("timeout waiting for condition");
};

describe("T14 emergency stop", () => {
  it("cancels running work, blocks new dispatch and tool calls, and resumes only on owner action", async () => {
    const f = await fixture({ tools: ["mock.calculator"] });
    const { task: slow } = await createTask(db, f.ctx, task(f.agentId, { input: { mock: { outcome: "slow", delayMs: 0 } } }));
    const running = run(f.companyId, slow.id);
    await waitFor(async () => (await reload(slow.id)).state === "RUNNING");

    const r = await emergencyStop(db, f.ctx, { reason: "test stop" });
    expect(r.controlState).toBe("STOPPING");
    expect((await reload(slow.id)).state).toBe("CANCEL_REQUESTED");
    await running;
    expect(await reload(slow.id)).toMatchObject({ state: "CANCELLED" });
    expect((await db.company.findUniqueOrThrow({ where: { id: f.companyId } })).controlState).toBe("STOPPED");

    const { task: queued } = await createTask(db, f.ctx, task(f.agentId, { input: { mock: { delayMs: 0 } } }));
    expect((await startAttempt(db, f.companyId, queued.id, "w")).kind).toBe("skip");
    expect((await reload(queued.id)).state).toBe("QUEUED");

    await resumeCompany(db, f.ctx, { reason: "all clear" });
    expect(await db.domainEvent.count({ where: { companyId: f.companyId, type: "control.resumed" } })).toBe(1);
    await run(f.companyId, queued.id);
    expect((await reload(queued.id)).state).toBe("SUCCEEDED");
  });

  it("denies tool calls of an attempt once the company is stopping", async () => {
    const f = await fixture({ tools: ["mock.calculator"] });
    const { task: t } = await createTask(db, f.ctx, task(f.agentId));
    const s = await startAttempt(db, f.companyId, t.id, "w");
    if (s.kind !== "started") throw new Error();
    await emergencyStop(db, f.ctx, { reason: "x" });
    expect(await executeTool(db, s.ctx, { companyId: f.companyId, agentId: f.agentId, taskId: t.id, attemptId: s.attempt.id }, "mock.calculator", { op: "add", a: 1, b: 1 })).toMatchObject({ denied: true });
  });
});

describe("T09 quota and offline runtime", () => {
  it("quota exhaustion waits; no fallback runtime, no cost", async () => {
    const f = await fixture({ profileConfig: { health: "QUOTA_EXHAUSTED", quotaResetAt: new Date(Date.now() + 3600_000).toISOString() } });
    const { task: t } = await createTask(db, f.ctx, task(f.agentId));
    // 1) The probe already recorded the quota reset: dispatch waits without touching the runtime.
    await run(f.companyId, t.id);
    const w = await reload(t.id);
    expect(w.state).toBe("WAITING_QUOTA");
    expect(w.notBefore!.getTime()).toBeGreaterThan(Date.now());
    expect(await db.taskAttempt.count({ where: { taskId: t.id } })).toBe(0);
    expect((await db.agent.findUniqueOrThrow({ where: { id: f.agentId } })).executionStatus).toBe("WAITING_QUOTA");

    // 2) Stale quota info: the runtime health check reports quota at attempt time → DEFERRED, no cost.
    await db.runtimeProfile.update({ where: { id: f.profileId }, data: { quotaResetAt: null } });
    await retryTask(db, f.ctx, t.id, "owner requeue");
    await run(f.companyId, t.id);
    expect((await reload(t.id)).state).toBe("WAITING_QUOTA");
    const attempts = await db.taskAttempt.findMany({ where: { taskId: t.id } });
    expect(attempts.map((a) => [a.status, a.runtimeProfileId])).toEqual([["DEFERRED", f.profileId]]);
    expect((await db.runtimeProfile.findUniqueOrThrow({ where: { id: f.profileId } })).quotaResetAt).not.toBeNull();
    const usage = await db.usageLog.findMany({ where: { companyId: f.companyId } });
    expect(usage.every((u) => u.calls === 0 && u.costMinor === 0)).toBe(true);
    expect((await db.budgetReservation.findFirstOrThrow({ where: { companyId: f.companyId } })).status).toBe("RELEASED");
    // No other runtime profile was ever used (no silent fallback).
    expect(await db.runtimeProfile.count({ where: { companyId: f.companyId } })).toBe(1);
  });

  it("offline runtime waits with bounded requeues, then fails", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { input: { mock: { outcome: "offline", delayMs: 0 } } }));
    for (let i = 0; i < MAX_DEFERRALS; i++) {
      await run(f.companyId, t.id);
      expect((await reload(t.id)).state).toBe("WAITING_RUNTIME");
      await requeueWaiting(db, new Date(Date.now() + 86_400_000));
    }
    expect(await reload(t.id)).toMatchObject({ state: "FAILED", errorCode: "RUNTIME_UNAVAILABLE" });
  });
});

describe("lease expiry recovery", () => {
  it("retries side-effect-free work and marks cost unresolved", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId));
    expect((await startAttempt(db, f.companyId, t.id, "dead-worker")).kind).toBe("started");
    await expireLeases(db, new Date(Date.now() + 3600_000));
    expect(await reload(t.id)).toMatchObject({ state: "QUEUED", errorCode: "LEASE_EXPIRED" });
    expect((await db.budgetReservation.findFirstOrThrow({ where: { companyId: f.companyId } })).status).toBe("UNRESOLVED");
  });

  it("never blindly retries external side effects", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { sideEffect: "EXTERNAL" }));
    const h = await db.humanTask.findFirstOrThrow({ where: { taskId: t.id } });
    const { approveHumanTask } = await import("../src");
    await approveHumanTask(db, f.ctx, h.id, { payloadHash: t.payloadHash });
    expect((await startAttempt(db, f.companyId, t.id, "dead-worker")).kind).toBe("started");
    await expireLeases(db, new Date(Date.now() + 3600_000));
    expect(await reload(t.id)).toMatchObject({ state: "FAILED", errorCode: "RECONCILE_REQUIRED" });
    const { retryTask } = await import("../src");
    await expect(retryTask(db, f.ctx, t.id, "try again")).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
