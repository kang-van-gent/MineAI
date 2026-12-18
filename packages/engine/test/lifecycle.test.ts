// T15 replay/outbox, T24 archive, agent versions, cycles, audit immutability.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectPrisma } from "@aicos/db";
import {
  archiveAgent, createAgent, createDepartment, createTask, duplicateAgent, listEventsAfter, relayOutbox, resetDatabase, restoreAgent, startAttempt, updateAgent, updateDepartment,
} from "../src";
import type { DomainEvent } from "@aicos/contracts";
import { db, fixture, reload, run, task } from "./helpers";

beforeAll(() => resetDatabase(db));
afterAll(() => disconnectPrisma());

describe("T15 replay and outbox delivery", () => {
  it("afterSeq paging returns every event once, in order", async () => {
    const f = await fixture();
    for (let i = 0; i < 3; i++) await createTask(db, f.ctx, task(f.agentId));
    const all = await listEventsAfter(db, f.companyId, 0);
    const first = await listEventsAfter(db, f.companyId, 0, 3);
    expect(first.hasMore).toBe(true);
    const rest = await listEventsAfter(db, f.companyId, first.events.at(-1)!.seq);
    expect([...first.events, ...rest.events].map((e) => e.eventId)).toEqual(all.events.map((e) => e.eventId));
  });

  it("delivers each event at least once and only marks success", async () => {
    await relayOutbox(db, async () => {}); // drain backlog from other tests
    const f = await fixture();
    await createTask(db, f.ctx, task(f.agentId));
    await expect(relayOutbox(db, async () => { throw new Error("redis down"); })).rejects.toThrow("redis down");
    const got: DomainEvent[] = [];
    const n = await relayOutbox(db, async (evs) => { got.push(...evs); });
    expect(n).toBeGreaterThan(0);
    expect(got.filter((e) => e.companyId === f.companyId).map((e) => e.type)).toContain("task.queued");
    expect(await relayOutbox(db, async (evs) => { got.push(...evs); })).toBe(0);
  });
});

describe("T24 archive agent", () => {
  it("blocks new dispatch, cancels queued work, retains history", async () => {
    const f = await fixture();
    const { task: done } = await createTask(db, f.ctx, task(f.agentId, { input: { mock: { delayMs: 0 } } }));
    await run(f.companyId, done.id);
    const { task: queued } = await createTask(db, f.ctx, task(f.agentId));
    await archiveAgent(db, f.ctx, f.agentId, "CANCEL");
    expect((await db.agent.findUniqueOrThrow({ where: { id: f.agentId } })).status).toBe("ARCHIVED");
    expect((await reload(queued.id)).state).toBe("CANCELLED");
    expect((await reload(done.id)).state).toBe("SUCCEEDED");
    expect(await db.agentVersion.count({ where: { agentId: f.agentId } })).toBe(1);
    await expect(createTask(db, f.ctx, task(f.agentId))).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const restored = await restoreAgent(db, f.ctx, f.agentId);
    expect(restored.status).toBe("PAUSED");
  });

  it("DRAIN lets a running attempt finish", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId));
    await startAttempt(db, f.companyId, t.id, "w");
    await archiveAgent(db, f.ctx, f.agentId, "DRAIN");
    expect((await reload(t.id)).state).toBe("RUNNING");
  });
});

describe("agent configuration", () => {
  it("edits create immutable versions and use optimistic concurrency", async () => {
    const f = await fixture();
    const a = await db.agent.findUniqueOrThrow({ where: { id: f.agentId } });
    const u = await updateAgent(db, f.ctx, a.id, { version: a.version, config: { prompt: "v2 prompt" } });
    expect(await db.agentVersion.count({ where: { agentId: a.id } })).toBe(2);
    expect((await db.agentVersion.findUniqueOrThrow({ where: { agentId_version: { agentId: a.id, version: 1 } } })).prompt).toBe("");
    await expect(updateAgent(db, f.ctx, a.id, { version: a.version, name: "stale" })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect(u.version).toBe(a.version + 1);
  });

  it("prevents reporting and department cycles", async () => {
    const f = await fixture();
    const b = await createAgent(db, f.ctx, { name: "B", role: "r", managerAgentId: f.agentId });
    const a = await db.agent.findUniqueOrThrow({ where: { id: f.agentId } });
    await expect(updateAgent(db, f.ctx, a.id, { version: a.version, managerAgentId: b.id })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const d1 = await createDepartment(db, f.ctx, { name: "D1" });
    const d2 = await createDepartment(db, f.ctx, { name: "D2", parentId: d1.id });
    await expect(updateDepartment(db, f.ctx, d1.id, { parentId: d2.id })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
  });

  it("duplicate copies config and grants, not identity or tasks", async () => {
    const f = await fixture({ tools: ["mock.calculator"] });
    await createTask(db, f.ctx, task(f.agentId));
    const copy = await duplicateAgent(db, f.ctx, f.agentId);
    expect(copy.id).not.toBe(f.agentId);
    expect(copy.status).toBe("DRAFT");
    expect(await db.agentToolGrant.count({ where: { agentId: copy.id } })).toBe(1);
    expect(await db.task.count({ where: { assigneeAgentId: copy.id } })).toBe(0);
  });
});

describe("audit log", () => {
  it("is append-only at the database level", async () => {
    const f = await fixture();
    const row = await db.auditLog.findFirstOrThrow({ where: { companyId: f.companyId } });
    await expect(db.auditLog.update({ where: { id: row.id }, data: { action: "tampered" } })).rejects.toThrow(/append-only/);
    await expect(db.auditLog.delete({ where: { id: row.id } })).rejects.toThrow(/append-only/);
  });
});
