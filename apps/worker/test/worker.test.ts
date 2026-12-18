// Full pipeline with real Redis: outbox → BullMQ → runTask → events published. Browser not involved.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eventChannel, type DomainEvent } from "@aicos/contracts";
import { disconnectPrisma, getPrisma } from "@aicos/db";
import { activateAgent, createAgent, createBudget, createCompany, createRuntimeProfile, createTask, createUser, emergencyStop, ownerCtx, probeRuntimeProfile, resetDatabase, resumeCompany } from "@aicos/engine";
import { Redis } from "ioredis";
import { startWorker } from "../src/worker";

const db = getPrisma();
const redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:63799";
let w: ReturnType<typeof startWorker>;
const sub = new Redis(redisUrl);

beforeAll(async () => {
  await resetDatabase(db);
  w = startWorker({ db, redisUrl, prefix: `aicos-test-${Date.now()}`, relayIntervalMs: 50, sweepIntervalMs: 500, schedulerIntervalMs: 60_000, pollMs: 50, log: () => {} });
});
afterAll(async () => { await w.stop(); sub.disconnect(); await disconnectPrisma(); });

const until = async (fn: () => Promise<boolean>, ms = 10_000) => {
  const end = Date.now() + ms;
  while (Date.now() < end) { if (await fn()) return; await new Promise((r) => setTimeout(r, 50)); }
  throw new Error("timed out");
};

async function setup() {
  const user = await createUser(db, `w-${Date.now()}@test.local`, "pw-test-123");
  const company = await createCompany(db, { ownerUserId: user.id, name: "Worker test", isDemo: true });
  const ctx = ownerCtx(company.id, user.id);
  const p = await createRuntimeProfile(db, ctx, { name: "mock", adapterType: "mock", concurrency: 4, pricing: { priceVersion: "t", currency: "THB", inputPerMTokMinor: 10_000, outputPerMTokMinor: 50_000, isMock: true } });
  await probeRuntimeProfile(db, ctx, p.id);
  await createBudget(db, ctx, { scopeType: "COMPANY", scopeId: null, capMinor: 100_000, periodStart: new Date(Date.now() - 1000).toISOString(), periodEnd: new Date(Date.now() + 86_400_000).toISOString() });
  const a = await createAgent(db, ctx, { name: "W", role: "Researcher", runtimeProfileId: p.id, maxConcurrency: 4 });
  await activateAgent(db, ctx, a.id);
  return { ctx, companyId: company.id, agentId: a.id };
}

describe("worker pipeline", () => {
  it("executes queued tasks end-to-end and publishes ordered events to Redis", async () => {
    const s = await setup();
    const received: DomainEvent[] = [];
    await sub.subscribe(eventChannel(s.companyId));
    sub.on("message", (_c, m) => received.push(JSON.parse(m)));
    const ids: string[] = [];
    for (let i = 0; i < 3; i++) ids.push((await createTask(db, s.ctx, { type: "research.trend", objective: `t${i}`, assigneeAgentId: s.agentId, input: { mock: { delayMs: 20 } } })).task.id);
    await until(async () => (await db.task.count({ where: { id: { in: ids }, state: "SUCCEEDED" } })) === 3);
    await until(async () => received.filter((e) => e.type === "task.completed").length === 3);
    const seqs = received.map((e) => e.seq);
    expect(seqs).toEqual([...seqs].sort((a, b) => a - b));
    expect(await w.queue.getJobCountByTypes("failed")).toBe(0);
  });

  it("holds work during emergency stop and runs it after resume", async () => {
    const s = await setup();
    await emergencyStop(db, s.ctx, { reason: "test" });
    const { task } = await createTask(db, s.ctx, { type: "research.trend", objective: "held", assigneeAgentId: s.agentId, input: { mock: { delayMs: 0 } } });
    await new Promise((r) => setTimeout(r, 600));
    expect((await db.task.findUniqueOrThrow({ where: { id: task.id } })).state).toBe("QUEUED");
    await resumeCompany(db, s.ctx, { reason: "go" });
    await until(async () => (await db.task.findUniqueOrThrow({ where: { id: task.id } })).state === "SUCCEEDED");
  });
});
