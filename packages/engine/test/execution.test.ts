// T08 mock runtime, dependencies, retries, human steps, event ordering.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectPrisma } from "@aicos/db";
import { cancelTask, completeHumanTask, createTask, DomainError, listEventsAfter, resetDatabase } from "../src";
import { db, fixture, MOCK_ACTUAL, reload, run, task } from "./helpers";

beforeAll(() => resetDatabase(db));
afterAll(() => disconnectPrisma());

describe("T08 mock runtime execution", () => {
  it("runs a task to SUCCEEDED with validated output, artifact, mock usage and settled reservation", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId));
    expect(t.state).toBe("QUEUED");
    expect(await run(f.companyId, t.id)).toBe("finished");
    const done = await reload(t.id);
    expect(done.state).toBe("SUCCEEDED");
    expect((done.result as { summary: string }).summary).toContain("[DEMO mock output]");
    const art = await db.artifact.findUniqueOrThrow({ where: { id: done.resultArtifactId! } });
    expect(art.checksum).toMatch(/^[0-9a-f]{64}$/);
    const usage = await db.usageLog.findFirstOrThrow({ where: { companyId: f.companyId } });
    expect(usage).toMatchObject({ source: "mock", costMinor: MOCK_ACTUAL, estimateFlag: false });
    const res = await db.budgetReservation.findFirstOrThrow({ where: { companyId: f.companyId } });
    expect(res).toMatchObject({ status: "SETTLED", actualMinor: MOCK_ACTUAL });
    const agent = await db.agent.findUniqueOrThrow({ where: { id: f.agentId } });
    expect(agent.executionStatus).toBe("IDLE");
  });

  it("emits gap-free ordered events reflecting real state", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId));
    await run(f.companyId, t.id);
    const { events, lastSeq } = await listEventsAfter(db, f.companyId, 0);
    expect(events.map((e) => e.seq)).toEqual(Array.from({ length: lastSeq }, (_, i) => i + 1));
    const forTask = events.filter((e) => e.aggregateId === t.id).map((e) => e.type);
    expect(forTask).toEqual(["task.created", "task.queued", "task.started", "runtime.thinking", "runtime.thinking", "task.completed"]);
  });

  it("retries invalid output within maxAttempts then fails", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { maxAttempts: 2, input: { mock: { outcome: "invalid_output", delayMs: 0 } } }));
    await run(f.companyId, t.id);
    expect((await reload(t.id)).state).toBe("QUEUED");
    await run(f.companyId, t.id);
    const failed = await reload(t.id);
    expect(failed).toMatchObject({ state: "FAILED", errorCode: "OUTPUT_INVALID", attemptCount: 2 });
    expect((await db.agent.findUniqueOrThrow({ where: { id: f.agentId } })).executionStatus).toBe("ERROR");
  });

  it("does not retry permanent failures", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { input: { mock: { outcome: "fail_permanent", delayMs: 0 } } }));
    await run(f.companyId, t.id);
    expect(await reload(t.id)).toMatchObject({ state: "FAILED", errorCode: "MOCK_PERMANENT", attemptCount: 1 });
  });

  it("releases dependents only on success and fails them otherwise", async () => {
    const f = await fixture();
    const { task: a } = await createTask(db, f.ctx, task(f.agentId, { input: { mock: { delayMs: 0 } } }));
    const { task: b } = await createTask(db, f.ctx, task(f.agentId, { dependsOn: [a.id] }));
    expect(b.state).toBe("BLOCKED_DEPENDENCY");
    await run(f.companyId, a.id);
    expect((await reload(b.id)).state).toBe("QUEUED");

    const { task: c } = await createTask(db, f.ctx, task(f.agentId, { input: { mock: { outcome: "fail_permanent", delayMs: 0 } } }));
    const { task: d } = await createTask(db, f.ctx, task(f.agentId, { dependsOn: [c.id] }));
    await run(f.companyId, c.id);
    expect(await reload(d.id)).toMatchObject({ state: "FAILED", errorCode: "DEPENDENCY_FAILED" });
  });

  it("routes needs_human to the inbox and resumes on evidence", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { input: { mock: { outcome: "needs_human", delayMs: 0 } } }));
    await run(f.companyId, t.id);
    expect((await reload(t.id)).state).toBe("WAITING_HUMAN");
    expect((await db.agent.findUniqueOrThrow({ where: { id: f.agentId } })).executionStatus).toBe("WAITING_HUMAN");
    const h = await db.humanTask.findFirstOrThrow({ where: { taskId: t.id, status: "OPEN" } });
    await expect(completeHumanTask(db, f.ctx, h.id, { note: "" })).rejects.toThrow();
    await completeHumanTask(db, f.ctx, h.id, { note: "Did the manual step", evidenceUrls: ["https://example.com/proof"] });
    expect(await reload(t.id)).toMatchObject({ state: "SUCCEEDED" });
  });

  it("rejects illegal commands", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { input: { mock: { delayMs: 0 } } }));
    await run(f.companyId, t.id);
    await expect(cancelTask(db, f.ctx, t.id, "too late")).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(createTask(db, f.ctx, { type: "research.trend", objective: "x" })).rejects.toBeInstanceOf(DomainError);
  });
});
