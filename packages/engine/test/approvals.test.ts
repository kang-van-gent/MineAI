// T12 human approval binding: exact payload hash, change invalidation, rejection, expiry.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectPrisma } from "@aicos/db";
import { approveHumanTask, createTask, executeTool, expireApprovals, rejectHumanTask, resetDatabase, startAttempt, updateTaskPayload } from "../src";
import { db, fixture, reload, task } from "./helpers";

beforeAll(() => resetDatabase(db));
afterAll(() => disconnectPrisma());

const openApproval = (taskId: string) => db.humanTask.findFirstOrThrow({ where: { taskId, kind: "APPROVAL", status: "OPEN" } });

describe("T12 approvals", () => {
  it("policy-gated task waits for approval bound to the exact payload hash", async () => {
    const f = await fixture({ tools: ["mock.publish_post"] });
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { type: "business.publish", objective: "Publish clip 1", input: { contentId: "c1" } }));
    expect(t.state).toBe("WAITING_APPROVAL");
    const h = await openApproval(t.id);
    expect(h.payloadHash).toBe(t.payloadHash);
    await expect(approveHumanTask(db, f.ctx, h.id, { payloadHash: "0".repeat(64) })).rejects.toMatchObject({ code: "APPROVAL_INVALID" });

    // Owner edits the payload → old approval cancelled, new one bound to the new hash.
    const edited = await updateTaskPayload(db, f.ctx, t.id, { input: { contentId: "c2" } });
    expect(edited.payloadHash).not.toBe(t.payloadHash);
    expect((await db.humanTask.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("CANCELLED");
    await expect(approveHumanTask(db, f.ctx, h.id, { payloadHash: t.payloadHash })).rejects.toMatchObject({ code: "CONFLICT" });
    const h2 = await openApproval(t.id);
    expect(h2.payloadHash).toBe(edited.payloadHash);
    await approveHumanTask(db, f.ctx, h2.id, { payloadHash: edited.payloadHash });
    expect((await reload(t.id)).state).toBe("QUEUED");

    // Approved task may use the OWNER_APPROVAL tool during its attempt.
    const s = await startAttempt(db, f.companyId, t.id, "test");
    if (s.kind !== "started") throw new Error("not started");
    const r = await executeTool(db, s.ctx, { companyId: f.companyId, agentId: f.agentId, taskId: t.id, attemptId: s.attempt.id }, "mock.publish_post", { contentId: "c2" });
    expect(r).toMatchObject({ ok: true, output: { isDemo: true, published: false } });
  });

  it("external side effects always require approval", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { sideEffect: "EXTERNAL" }));
    expect(t.state).toBe("WAITING_APPROVAL");
  });

  it("rejection cancels the task", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { requiresApproval: true }));
    await rejectHumanTask(db, f.ctx, (await openApproval(t.id)).id, { reason: "not now" });
    expect(await reload(t.id)).toMatchObject({ state: "CANCELLED", errorCode: "REJECTED_BY_OWNER" });
  });

  it("expiry stops the action", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { requiresApproval: true }));
    const h = await openApproval(t.id);
    await expireApprovals(db, new Date(Date.now() + 48 * 3600_000));
    expect((await db.humanTask.findUniqueOrThrow({ where: { id: h.id } })).status).toBe("EXPIRED");
    expect(await reload(t.id)).toMatchObject({ state: "CANCELLED", errorCode: "APPROVAL_EXPIRED" });
    await expect(approveHumanTask(db, f.ctx, h.id, { payloadHash: t.payloadHash })).rejects.toMatchObject({ code: "CONFLICT" });
  });
});
