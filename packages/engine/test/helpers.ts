import { randomUUID } from "node:crypto";
import { DEFAULT_POLICY, type PolicyConfig } from "@aicos/contracts";
import { getPrisma } from "@aicos/db";
import {
  activateAgent, createAgent, createBudget, createCompany, createRuntimeProfile, createUser, ownerCtx, probeRuntimeProfile, setToolGrants, type Ctx,
} from "../src";

export const db = getPrisma();
export const MOCK_PRICING = { priceVersion: "test", currency: "THB" as const, inputPerMTokMinor: 10_000, outputPerMTokMinor: 50_000, perCallMinor: 0, fxTimestamp: null, isMock: true };
/** With the defaults below: estimated max per attempt = 200 + 200 = 400 minor; mock actual = 12 + 20 = 32 minor. */
export const EST_MAX = 400;
export const MOCK_ACTUAL = 32;

export interface Fixture {
  ctx: Ctx;
  companyId: string;
  userId: string;
  profileId: string;
  agentId: string;
  makeAgent: (o?: { role?: string; tools?: string[]; maxConcurrency?: number; profileId?: string }) => Promise<string>;
}

export async function fixture(o: { budgetMinor?: number | null; policy?: Partial<PolicyConfig>; tools?: string[]; profileConfig?: Record<string, unknown>; pricing?: typeof MOCK_PRICING | null } = {}): Promise<Fixture> {
  const user = await createUser(db, `owner-${randomUUID()}@test.local`, "pw-test-123");
  const policy: PolicyConfig = { ...DEFAULT_POLICY, ...o.policy, limits: { ...DEFAULT_POLICY.limits, maxConcurrentTasks: 8, ...(o.policy?.limits ?? {}) } };
  const company = await createCompany(db, { ownerUserId: user.id, name: `Test ${randomUUID().slice(0, 8)}`, isDemo: true, policy });
  const ctx = ownerCtx(company.id, user.id);
  const profile = await createRuntimeProfile(db, ctx, {
    name: "mock", adapterType: "mock", concurrency: 8, pricing: o.pricing === undefined ? MOCK_PRICING : o.pricing, config: o.profileConfig ?? {},
  });
  await probeRuntimeProfile(db, ctx, profile.id);
  if (o.budgetMinor !== null) {
    await createBudget(db, ctx, {
      scopeType: "COMPANY", scopeId: null, capMinor: o.budgetMinor ?? 100_000,
      periodStart: new Date(Date.now() - 86_400_000).toISOString(), periodEnd: new Date(Date.now() + 86_400_000).toISOString(),
    });
  }
  const makeAgent: Fixture["makeAgent"] = async (a = {}) => {
    const agent = await createAgent(db, ctx, { name: `Agent ${randomUUID().slice(0, 6)}`, role: a.role ?? "Researcher", runtimeProfileId: a.profileId ?? profile.id, maxConcurrency: a.maxConcurrency ?? 4 });
    const tools = a.tools ?? o.tools ?? [];
    if (tools.length) await setToolGrants(db, ctx, agent.id, { grants: tools.map((toolKey) => ({ toolKey })) });
    await activateAgent(db, ctx, agent.id);
    return agent.id;
  };
  const agentId = await makeAgent();
  return { ctx, companyId: company.id, userId: user.id, profileId: profile.id, agentId, makeAgent };
}

export const task = (agentId: string, extra: Record<string, unknown> = {}) => ({ type: "research.trend", objective: "Find trends", assigneeAgentId: agentId, ...extra });

export const reload = (id: string) => db.task.findUniqueOrThrow({ where: { id } });

export const run = (companyId: string, taskId: string) => import("../src").then((m) => m.runTask(db, companyId, taskId, { workerId: "test", pollMs: 50 }));
