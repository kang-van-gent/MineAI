/**
 * Dev seed: one owner, one DEMO company (clearly flagged), editable starter team bound to the mock
 * runtime, and a DEMO budget. No ledger entries, no revenue, no real provider. Idempotent: an
 * existing DEMO company is kept and only its owner login follows SEED_OWNER_* in .env. `--reset` wipes data, allowed only on *_dev / *_test DBs.
 */
import { getPrisma, disconnectPrisma, type Db } from "@aicos/db";
import { createUser } from "./auth";
import { syncOwnerLogin } from "./owner-login";
import { activateAgent, createAgent } from "./agents";
import { createBudget } from "./budget";
import { createCompany } from "./companies";
import { ownerCtx } from "./context";
import { createDepartment } from "./departments";
import { createRuntimeProfile, probeRuntimeProfile } from "./runtime-profiles";
import { createSchedule } from "./scheduler";
import { createSkill, setToolGrants } from "./skills-tools";
import { createTask } from "./tasks";
import { assignWorkstation } from "./office";
import { resetDatabase } from "./reset";

export const STARTER_TEAM = [
  { name: "Nova", seat: "command", role: "CEO", dept: "Executive", tools: ["mock.calculator"], description: "Daily plan, task allocation, decision log. Cannot change caps, permissions or approvals." },
  { name: "Kai", seat: "research-1", role: "Market Researcher", dept: "Research", tools: ["mock.web_search"], description: "Trend evidence and audience analysis. Sources required." },
  { name: "Mina", seat: "research-2", role: "Product Analyst", dept: "Research", tools: ["mock.web_search", "mock.calculator"], description: "Ranked candidate products with fresh commission/stock evidence." },
  { name: "Juno", seat: "production-1", role: "Creative Director", dept: "Creative", tools: [], description: "Briefs and content angles. No false claims." },
  { name: "Pim", seat: "production-2", role: "Scriptwriter", dept: "Creative", tools: [], description: "Hook, body, CTA, disclosure. Structured output." },
  { name: "Taro", seat: "production-3", role: "Video Producer", dept: "Production", tools: [], description: "Approved render artifacts (render pipeline arrives in Milestone D)." },
  { name: "Ploy", seat: "production-4", role: "Publisher", dept: "Operations", tools: ["mock.publish_post"], description: "Publish packages or human tasks. Platform capability + approval required." },
  { name: "Rin", seat: "research-3", role: "Data Analyst", dept: "Research", tools: ["mock.calculator"], description: "Metrics and experiment analysis. Read-only." },
  { name: "Sora", seat: "research-4", role: "Finance & QA", dept: "Finance & QA", tools: ["mock.calculator"], description: "Cost checks and content QA. Cannot grant own permissions." },
];

export async function seed(db: Db, opts: { email: string; password: string }) {
  const existing = await db.user.findUnique({ where: { email: opts.email.toLowerCase() } });
  if (existing) return { skipped: true as const, userId: existing.id };

  const user = await createUser(db, opts.email, opts.password);
  const company = await createCompany(db, { ownerUserId: user.id, name: "DEMO Company", isDemo: true });
  const ctx = ownerCtx(company.id, user.id);

  const mock = await createRuntimeProfile(db, ctx, {
    name: "Mock Runtime (DEMO)", adapterType: "mock", model: "mock-model", maxTurns: 10, timeoutMs: 60_000, concurrency: 2,
    // Clearly-labelled mock price table so budgets/reservations are exercised end-to-end. Not real prices.
    pricing: { priceVersion: "mock-2026-12", currency: "THB", inputPerMTokMinor: 10_000, outputPerMTokMinor: 50_000, perCallMinor: 0, fxTimestamp: null, isMock: true },
  });
  await probeRuntimeProfile(db, ctx, mock.id);
  const disabled = await createRuntimeProfile(db, ctx, { name: "Anthropic API (not enabled)", adapterType: "anthropic_api", model: "claude-sonnet-5-5", credentialRef: null, pricing: null });
  await probeRuntimeProfile(db, ctx, disabled.id); // → UNAVAILABLE: demonstrates the gate

  const depts = new Map<string, string>();
  for (const name of [...new Set(STARTER_TEAM.map((m) => m.dept))]) depts.set(name, (await createDepartment(db, ctx, { name })).id);

  let ceoId: string | null = null;
  for (const m of STARTER_TEAM) {
    const a = await createAgent(db, ctx, {
      name: m.name, role: m.role, departmentId: depts.get(m.dept)!, managerAgentId: ceoId, runtimeProfileId: mock.id,
      config: { description: m.description, prompt: `You are the ${m.role} of an AI-run company. ${m.description}`, goals: [], kpis: [] },
    });
    if (m.role === "CEO") ceoId = a.id;
    if (m.tools.length) await setToolGrants(db, ctx, a.id, { grants: m.tools.map((toolKey) => ({ toolKey })) });
    await activateAgent(db, ctx, a.id);
    // Workstation ids come from the starter layout data; a missing one just leaves the agent at the spawn point.
    await assignWorkstation(db, ctx, a.id, { workstationId: m.seat }).catch((e) => console.warn(`seat ${m.seat} for ${m.name}: ${(e as Error).message}`));
  }

  const now = new Date();
  const monthStart = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  const monthEnd = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() + 1, 1));
  await createBudget(db, ctx, { scopeType: "COMPANY", scopeId: null, capMinor: 5_000, periodStart: monthStart.toISOString(), periodEnd: monthEnd.toISOString(), note: "DEMO budget (mock prices). Not an approved real budget." });

  await createSkill(db, ctx, { key: "evidence-research", name: "Evidence-backed research", instructions: "Every claim needs a source URL or authorized export and a captured timestamp. Mark unknowns as unknown.", outputSchema: "product-candidates.v1", toolRequirements: ["mock.web_search"] });

  await createSchedule(db, ctx, {
    name: "CEO daily plan (DEMO)", cron: "0 9 * * *", timezone: "Asia/Bangkok", catchupPolicy: "SKIP",
    taskTemplate: { type: "plan.daily", objective: "Write today's plan for the DEMO company", assigneeRole: "CEO", outputSchema: "plan.daily.v1" },
  });
  await createTask(db, ctx, { type: "plan.daily", objective: "[DEMO] First daily plan", assigneeRole: "CEO", outputSchema: "plan.daily.v1", idempotencyKey: "seed:first-plan" });

  return { skipped: false as const, userId: user.id, companyId: company.id };
}

const isMain = process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href;
if (isMain) {
  const db = getPrisma();
  const email = process.env.SEED_OWNER_EMAIL ?? "owner@demo.local";
  const password = process.env.SEED_OWNER_PASSWORD ?? "demo-owner-password";
  (async () => {
    if (process.argv.includes("--reset")) { await resetDatabase(db); console.log("database reset"); }
    const owner = await syncOwnerLogin(db, { email, password });
    if (owner.found) return console.log(`already seeded; sign in as ${owner.email}${owner.passwordChanged ? " with the new password from .env" : ""}`);
    const r = await seed(db, { email, password });
    if (!r.skipped) console.log(`seeded DEMO company ${r.companyId} (owner ${email})`);
  })()
    .catch((e) => { console.error(e); process.exitCode = 1; })
    .finally(() => disconnectPrisma());
}
