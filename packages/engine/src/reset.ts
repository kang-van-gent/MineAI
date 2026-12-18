import type { Db } from "@aicos/db";

const TABLES = [
  "audit_logs", "domain_events", "ledger_entries", "usage_logs", "budget_reservations", "budgets", "human_tasks", "artifacts", "task_attempts",
  "layout_revisions", "office_layouts", "asset_versions", "assets", "stored_files", "task_dependencies", "tasks", "schedules", "agent_tool_grants", "agent_skills", "skill_versions", "skills", "tools", "agent_versions", "agents",
  "runtime_profiles", "departments", "company_policies", "memberships", "companies", "sessions", "users",
];

/** Throws unless DATABASE_URL names a database ending in _dev, _test or _e2e. */
export function assertDisposableDatabase(action: string): void {
  const dbName = (process.env.DATABASE_URL ?? "").split("/").pop()?.split("?")[0] ?? "";
  if (!/_(dev|test|e2e)$/.test(dbName)) throw new Error(`refusing to ${action} non-disposable database "${dbName}"`);
}

/** Wipes all data. Refuses unless the database name ends in _dev, _test or _e2e (disposable). */
export async function resetDatabase(db: Db): Promise<void> {
  assertDisposableDatabase("reset");
  await db.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(", ")} CASCADE`);
}

