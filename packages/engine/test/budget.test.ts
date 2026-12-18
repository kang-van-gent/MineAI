// T10 budget concurrency, T16 usage/cost accounting.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectPrisma } from "@aicos/db";
import { budgetUse, createTask, reserveBudgets, resetDatabase, withCompanyTx, systemCtx } from "../src";
import { db, EST_MAX, fixture, reload, run, task } from "./helpers";
import { randomUUID } from "node:crypto";

beforeAll(() => resetDatabase(db));
afterAll(() => disconnectPrisma());

describe("T10 concurrent reservations never exceed the cap", () => {
  it("20 parallel reservations of 400 against a 1000 cap: exactly 2 succeed", async () => {
    const f = await fixture({ budgetMinor: 1000 });
    const ctx = systemCtx(f.companyId);
    const results = await Promise.allSettled(
      Array.from({ length: 20 }, () =>
        withCompanyTx(db, f.companyId, (tx) => reserveBudgets(tx, ctx, { agentId: f.agentId, departmentId: null, attemptId: randomUUID(), maxMinor: 400, requireCompanyBudget: true, warnAt: [70, 90, 100], leaseMs: 60_000 })),
      ),
    );
    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(2);
    expect(results.filter((r) => r.status === "rejected").every((r) => (r as PromiseRejectedResult).reason.code === "BUDGET_EXCEEDED")).toBe(true);
    const b = await db.budget.findFirstOrThrow({ where: { companyId: f.companyId } });
    const [use] = await budgetUse(db, [b.id]);
    expect(use!.used).toBe(800);
    expect(use!.used).toBeLessThanOrEqual(b.capMinor);
    expect(await db.domainEvent.count({ where: { companyId: f.companyId, type: "budget.warning" } })).toBe(1); // crossed 70% once (800/1000)
  });

  it("parallel dispatches respect the cap end-to-end", async () => {
    const f = await fixture({ budgetMinor: EST_MAX * 3 });
    const ids: string[] = [];
    for (let i = 0; i < 6; i++) ids.push((await createTask(db, f.ctx, task(await f.makeAgent(), { input: { mock: { delayMs: 300 } } }))).task.id);
    await Promise.all(ids.map((id) => run(f.companyId, id)));
    const states = await Promise.all(ids.map(async (id) => (await reload(id)).state));
    // While three attempts hold 3×400, the rest are blocked; nothing overspends.
    expect(states.filter((s) => s === "SUCCEEDED").length).toBeGreaterThanOrEqual(3);
    const b = await db.budget.findFirstOrThrow({ where: { companyId: f.companyId } });
    expect((await budgetUse(db, [b.id]))[0]!.used).toBeLessThanOrEqual(b.capMinor);
  });

  it("blocks paid work without an approved company budget", async () => {
    const f = await fixture({ budgetMinor: null });
    const { task: t } = await createTask(db, f.ctx, task(f.agentId));
    await run(f.companyId, t.id);
    expect(await reload(t.id)).toMatchObject({ state: "FAILED", errorCode: "BUDGET_EXCEEDED" });
    expect(await db.domainEvent.count({ where: { companyId: f.companyId, type: "budget.blocked" } })).toBe(1);
  });

  it("blocks when the per-task cap is below the estimated maximum", async () => {
    const f = await fixture({ policy: { caps: { perTaskMaxMinor: EST_MAX - 1, requireBudgetForPaidWork: true, warnAtPercent: [70, 90, 100] } } });
    const { task: t } = await createTask(db, f.ctx, task(f.agentId));
    await run(f.companyId, t.id);
    expect(await reload(t.id)).toMatchObject({ state: "FAILED", errorCode: "BUDGET_EXCEEDED" });
  });

  it("blocks runtimes with no price table (no reliable maximum)", async () => {
    const f = await fixture({ pricing: null });
    const { task: t } = await createTask(db, f.ctx, task(f.agentId));
    await run(f.companyId, t.id);
    expect(await reload(t.id)).toMatchObject({ state: "FAILED", errorCode: "COST_UNBOUNDED" });
  });
});

describe("T16 actual vs estimate vs unknown", () => {
  it("unknown provider usage keeps the reservation UNRESOLVED (never zero)", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { input: { mock: { unknownUsage: true, delayMs: 0 } } }));
    await run(f.companyId, t.id);
    expect((await reload(t.id)).state).toBe("SUCCEEDED");
    const u = await db.usageLog.findFirstOrThrow({ where: { companyId: f.companyId } });
    expect(u).toMatchObject({ costMinor: null, estimateFlag: true, estimateMinor: EST_MAX });
    const r = await db.budgetReservation.findFirstOrThrow({ where: { companyId: f.companyId } });
    expect(r).toMatchObject({ status: "UNRESOLVED", actualMinor: null });
    const b = await db.budget.findFirstOrThrow({ where: { companyId: f.companyId } });
    expect((await budgetUse(db, [b.id]))[0]!.used).toBe(EST_MAX);
  });

  it("attempts that made no calls release their reservation", async () => {
    const f = await fixture();
    const { task: t } = await createTask(db, f.ctx, task(f.agentId, { input: { mock: { outcome: "quota", delayMs: 0 } } }));
    await run(f.companyId, t.id);
    const r = await db.budgetReservation.findFirstOrThrow({ where: { companyId: f.companyId } });
    expect(r).toMatchObject({ status: "RELEASED", actualMinor: 0 });
    expect(await db.ledgerEntry.count({ where: { companyId: f.companyId } })).toBe(0);
  });
});
