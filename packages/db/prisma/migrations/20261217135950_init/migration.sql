-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "MembershipRole" AS ENUM ('OWNER', 'VIEWER');

-- CreateEnum
CREATE TYPE "ControlState" AS ENUM ('RUNNING', 'STOPPING', 'STOPPED');

-- CreateEnum
CREATE TYPE "AgentStatus" AS ENUM ('DRAFT', 'ACTIVE', 'PAUSED', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ExecutionStatus" AS ENUM ('IDLE', 'QUEUED', 'RUNNING', 'WAITING_HUMAN', 'WAITING_QUOTA', 'WAITING_RUNTIME', 'ERROR');

-- CreateEnum
CREATE TYPE "AutonomyMode" AS ENUM ('AUTONOMOUS', 'MANUAL');

-- CreateEnum
CREATE TYPE "CapabilityStatus" AS ENUM ('UNKNOWN', 'AVAILABLE', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "TaskState" AS ENUM ('CREATED', 'QUEUED', 'RUNNING', 'SUCCEEDED', 'FAILED', 'BLOCKED_DEPENDENCY', 'WAITING_HUMAN', 'WAITING_QUOTA', 'WAITING_RUNTIME', 'WAITING_APPROVAL', 'CANCEL_REQUESTED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "TaskSideEffect" AS ENUM ('NONE', 'EXTERNAL');

-- CreateEnum
CREATE TYPE "AttemptStatus" AS ENUM ('RUNNING', 'SUCCEEDED', 'FAILED', 'CANCELLED', 'ABANDONED', 'DEFERRED');

-- CreateEnum
CREATE TYPE "HumanTaskKind" AS ENUM ('APPROVAL', 'MANUAL');

-- CreateEnum
CREATE TYPE "HumanTaskStatus" AS ENUM ('OPEN', 'APPROVED', 'REJECTED', 'COMPLETED', 'EXPIRED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "BudgetScope" AS ENUM ('COMPANY', 'DEPARTMENT', 'AGENT');

-- CreateEnum
CREATE TYPE "BudgetStatus" AS ENUM ('ACTIVE', 'ARCHIVED');

-- CreateEnum
CREATE TYPE "ReservationStatus" AS ENUM ('ACTIVE', 'SETTLED', 'RELEASED', 'UNRESOLVED');

-- CreateEnum
CREATE TYPE "ToolRisk" AS ENUM ('LOW', 'MEDIUM', 'HIGH');

-- CreateEnum
CREATE TYPE "ApprovalClass" AS ENUM ('NONE', 'OWNER_APPROVAL', 'FORBIDDEN');

-- CreateEnum
CREATE TYPE "CatchupPolicy" AS ENUM ('SKIP', 'ONE');

-- CreateEnum
CREATE TYPE "ActorType" AS ENUM ('USER', 'AGENT', 'SYSTEM');

-- CreateEnum
CREATE TYPE "AuditOutcome" AS ENUM ('SUCCESS', 'DENIED', 'FAILED');

-- CreateTable
CREATE TABLE "users" (
    "id" UUID NOT NULL,
    "email" TEXT NOT NULL,
    "auth_subject" TEXT,
    "password_hash" TEXT,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "token_hash" TEXT NOT NULL,
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "companies" (
    "id" UUID NOT NULL,
    "owner_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Bangkok',
    "status" TEXT NOT NULL DEFAULT 'ACTIVE',
    "is_demo" BOOLEAN NOT NULL DEFAULT false,
    "control_state" "ControlState" NOT NULL DEFAULT 'RUNNING',
    "control_reason" TEXT,
    "control_changed_at" TIMESTAMPTZ(3),
    "event_seq" INTEGER NOT NULL DEFAULT 0,
    "active_policy_version_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "companies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "memberships" (
    "company_id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "role" "MembershipRole" NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "memberships_pkey" PRIMARY KEY ("company_id","user_id")
);

-- CreateTable
CREATE TABLE "company_policies" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "config" JSONB NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "company_policies_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "departments" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "parent_id" UUID,
    "lead_agent_id" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agents" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "role" TEXT NOT NULL,
    "department_id" UUID,
    "manager_agent_id" UUID,
    "status" "AgentStatus" NOT NULL DEFAULT 'DRAFT',
    "execution_status" "ExecutionStatus" NOT NULL DEFAULT 'IDLE',
    "autonomy_mode" "AutonomyMode" NOT NULL DEFAULT 'AUTONOMOUS',
    "runtime_profile_id" UUID,
    "current_version_id" UUID,
    "max_concurrency" INTEGER NOT NULL DEFAULT 1,
    "version" INTEGER NOT NULL DEFAULT 0,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "agents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_versions" (
    "id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "prompt" TEXT NOT NULL DEFAULT '',
    "goals" JSONB NOT NULL DEFAULT '[]',
    "kpis" JSONB NOT NULL DEFAULT '[]',
    "model_preference" TEXT,
    "memory_scope" TEXT NOT NULL DEFAULT 'AGENT',
    "max_turns" INTEGER NOT NULL DEFAULT 10,
    "timeout_ms" INTEGER NOT NULL DEFAULT 120000,
    "per_task_cap_minor" INTEGER,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "runtime_profiles" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "adapter_type" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "credential_ref" TEXT,
    "quota_mode" TEXT NOT NULL DEFAULT 'NONE',
    "max_turns" INTEGER NOT NULL DEFAULT 10,
    "timeout_ms" INTEGER NOT NULL DEFAULT 120000,
    "concurrency" INTEGER NOT NULL DEFAULT 1,
    "input_token_cap" INTEGER NOT NULL DEFAULT 20000,
    "output_token_cap" INTEGER NOT NULL DEFAULT 4000,
    "pricing" JSONB,
    "config" JSONB NOT NULL DEFAULT '{}',
    "capability_status" "CapabilityStatus" NOT NULL DEFAULT 'UNKNOWN',
    "capabilities" JSONB,
    "capability_note" TEXT,
    "last_probe_at" TIMESTAMPTZ(3),
    "quota_reset_at" TIMESTAMPTZ(3),
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "runtime_profiles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skills" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skills_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "skill_versions" (
    "id" UUID NOT NULL,
    "skill_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "instructions" TEXT NOT NULL,
    "output_schema" TEXT,
    "tool_requirements" JSONB NOT NULL DEFAULT '[]',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "skill_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_skills" (
    "agent_id" UUID NOT NULL,
    "skill_version_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,

    CONSTRAINT "agent_skills_pkey" PRIMARY KEY ("agent_id","skill_version_id")
);

-- CreateTable
CREATE TABLE "tools" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "description" TEXT NOT NULL DEFAULT '',
    "input_schema" JSONB NOT NULL,
    "output_schema" JSONB NOT NULL,
    "risk" "ToolRisk" NOT NULL DEFAULT 'LOW',
    "approval_class" "ApprovalClass" NOT NULL DEFAULT 'NONE',
    "cost_policy" JSONB NOT NULL DEFAULT '{}',
    "adapter" TEXT NOT NULL,
    "side_effect" "TaskSideEffect" NOT NULL DEFAULT 'NONE',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "tools_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "agent_tool_grants" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "agent_id" UUID NOT NULL,
    "tool_id" UUID NOT NULL,
    "scope" JSONB NOT NULL DEFAULT '{}',
    "expires_at" TIMESTAMPTZ(3),
    "granted_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "agent_tool_grants_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "tasks" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "type" TEXT NOT NULL,
    "objective" TEXT NOT NULL,
    "assignee_agent_id" UUID,
    "assignee_role" TEXT,
    "state" "TaskState" NOT NULL DEFAULT 'CREATED',
    "priority" INTEGER NOT NULL DEFAULT 50,
    "parent_id" UUID,
    "depth" INTEGER NOT NULL DEFAULT 1,
    "input" JSONB NOT NULL DEFAULT '{}',
    "input_refs" JSONB NOT NULL DEFAULT '[]',
    "acceptance_criteria" JSONB NOT NULL DEFAULT '[]',
    "output_schema" TEXT NOT NULL,
    "result" JSONB,
    "result_artifact_id" UUID,
    "deadline" TIMESTAMPTZ(3),
    "attempt_count" INTEGER NOT NULL DEFAULT 0,
    "max_attempts" INTEGER NOT NULL DEFAULT 3,
    "requires_approval" BOOLEAN NOT NULL DEFAULT false,
    "side_effect" "TaskSideEffect" NOT NULL DEFAULT 'NONE',
    "idempotency_key" TEXT,
    "payload_hash" TEXT NOT NULL,
    "approved_payload_hash" TEXT,
    "error_code" TEXT,
    "error_message" TEXT,
    "not_before" TIMESTAMPTZ(3),
    "schedule_id" UUID,
    "created_by_type" "ActorType" NOT NULL,
    "created_by_id" TEXT NOT NULL,
    "version" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "finished_at" TIMESTAMPTZ(3),

    CONSTRAINT "tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "task_dependencies" (
    "task_id" UUID NOT NULL,
    "depends_on_task_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,

    CONSTRAINT "task_dependencies_pkey" PRIMARY KEY ("task_id","depends_on_task_id")
);

-- CreateTable
CREATE TABLE "task_attempts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "attempt_no" INTEGER NOT NULL,
    "agent_id" UUID NOT NULL,
    "agent_version_id" UUID,
    "runtime_profile_id" UUID NOT NULL,
    "status" "AttemptStatus" NOT NULL DEFAULT 'RUNNING',
    "worker_id" TEXT NOT NULL,
    "started_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ended_at" TIMESTAMPTZ(3),
    "lease_expires_at" TIMESTAMPTZ(3) NOT NULL,
    "usage" JSONB,
    "tool_calls" INTEGER NOT NULL DEFAULT 0,
    "exit_code" INTEGER,
    "error_code" TEXT,
    "error_message" TEXT,

    CONSTRAINT "task_attempts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "artifacts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "attempt_id" UUID,
    "media_type" TEXT NOT NULL,
    "content" JSONB,
    "object_key" TEXT,
    "checksum" TEXT NOT NULL,
    "qa_status" TEXT NOT NULL DEFAULT 'NOT_REQUIRED',
    "provenance" JSONB NOT NULL DEFAULT '{}',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "artifacts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "human_tasks" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "task_id" UUID NOT NULL,
    "kind" "HumanTaskKind" NOT NULL,
    "title" TEXT NOT NULL,
    "why_human" TEXT NOT NULL,
    "steps" JSONB NOT NULL DEFAULT '[]',
    "evidence_required" JSONB NOT NULL DEFAULT '[]',
    "destination_url" TEXT,
    "risk" "ToolRisk" NOT NULL DEFAULT 'LOW',
    "estimated_minutes" INTEGER,
    "due_at" TIMESTAMPTZ(3),
    "status" "HumanTaskStatus" NOT NULL DEFAULT 'OPEN',
    "payload_hash" TEXT,
    "approval_expires_at" TIMESTAMPTZ(3),
    "owner_response" JSONB,
    "resolved_by" UUID,
    "resolved_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "human_tasks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budgets" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "scope_type" "BudgetScope" NOT NULL,
    "scope_id" UUID,
    "cap_minor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'THB',
    "period_start" TIMESTAMPTZ(3) NOT NULL,
    "period_end" TIMESTAMPTZ(3) NOT NULL,
    "status" "BudgetStatus" NOT NULL DEFAULT 'ACTIVE',
    "note" TEXT NOT NULL DEFAULT '',
    "approved_by" UUID NOT NULL,
    "last_warn_pct" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "budgets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "budget_reservations" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "budget_id" UUID NOT NULL,
    "attempt_id" UUID NOT NULL,
    "max_minor" INTEGER NOT NULL,
    "actual_minor" INTEGER,
    "status" "ReservationStatus" NOT NULL DEFAULT 'ACTIVE',
    "expires_at" TIMESTAMPTZ(3) NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settled_at" TIMESTAMPTZ(3),

    CONSTRAINT "budget_reservations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "usage_logs" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "attempt_id" UUID,
    "agent_id" UUID,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "input_tokens" INTEGER,
    "output_tokens" INTEGER,
    "calls" INTEGER NOT NULL DEFAULT 0,
    "cost_minor" INTEGER,
    "estimate_minor" INTEGER,
    "currency" TEXT NOT NULL DEFAULT 'THB',
    "estimate_flag" BOOLEAN NOT NULL DEFAULT false,
    "source" TEXT NOT NULL,
    "price_version" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "usage_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ledger_entries" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "event_id" TEXT NOT NULL,
    "account" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "amount_minor" INTEGER NOT NULL,
    "currency" TEXT NOT NULL DEFAULT 'THB',
    "source_ref" TEXT NOT NULL,
    "settled_at" TIMESTAMPTZ(3),
    "reversal_of" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ledger_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "schedules" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "cron" TEXT NOT NULL,
    "timezone" TEXT NOT NULL DEFAULT 'Asia/Bangkok',
    "enabled" BOOLEAN NOT NULL DEFAULT true,
    "catchup_policy" "CatchupPolicy" NOT NULL DEFAULT 'SKIP',
    "task_template" JSONB NOT NULL,
    "next_run_at" TIMESTAMPTZ(3),
    "last_run_at" TIMESTAMPTZ(3),
    "created_by" UUID NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "schedules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "domain_events" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "type" TEXT NOT NULL,
    "schema_version" INTEGER NOT NULL DEFAULT 1,
    "aggregate_type" TEXT NOT NULL,
    "aggregate_id" TEXT NOT NULL,
    "correlation_id" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "delivered_at" TIMESTAMPTZ(3),
    "attempts" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "domain_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" UUID NOT NULL,
    "company_id" UUID,
    "actor_type" "ActorType" NOT NULL,
    "actor_id" TEXT NOT NULL,
    "action" TEXT NOT NULL,
    "target_type" TEXT NOT NULL,
    "target_id" TEXT,
    "outcome" "AuditOutcome" NOT NULL,
    "correlation_id" TEXT NOT NULL,
    "redacted_diff" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE UNIQUE INDEX "users_auth_subject_key" ON "users"("auth_subject");

-- CreateIndex
CREATE UNIQUE INDEX "sessions_token_hash_key" ON "sessions"("token_hash");

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "company_policies_company_id_version_key" ON "company_policies"("company_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "departments_company_id_name_key" ON "departments"("company_id", "name");

-- CreateIndex
CREATE INDEX "agents_company_id_status_idx" ON "agents"("company_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "agent_versions_agent_id_version_key" ON "agent_versions"("agent_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "runtime_profiles_company_id_name_key" ON "runtime_profiles"("company_id", "name");

-- CreateIndex
CREATE UNIQUE INDEX "skills_company_id_key_key" ON "skills"("company_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "skill_versions_skill_id_version_key" ON "skill_versions"("skill_id", "version");

-- CreateIndex
CREATE UNIQUE INDEX "tools_company_id_key_key" ON "tools"("company_id", "key");

-- CreateIndex
CREATE UNIQUE INDEX "agent_tool_grants_agent_id_tool_id_key" ON "agent_tool_grants"("agent_id", "tool_id");

-- CreateIndex
CREATE INDEX "tasks_company_id_state_priority_created_at_idx" ON "tasks"("company_id", "state", "priority", "created_at");

-- CreateIndex
CREATE INDEX "tasks_assignee_agent_id_state_idx" ON "tasks"("assignee_agent_id", "state");

-- CreateIndex
CREATE UNIQUE INDEX "tasks_company_id_idempotency_key_key" ON "tasks"("company_id", "idempotency_key");

-- CreateIndex
CREATE INDEX "task_dependencies_depends_on_task_id_idx" ON "task_dependencies"("depends_on_task_id");

-- CreateIndex
CREATE INDEX "task_attempts_status_lease_expires_at_idx" ON "task_attempts"("status", "lease_expires_at");

-- CreateIndex
CREATE INDEX "task_attempts_agent_id_status_idx" ON "task_attempts"("agent_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "task_attempts_task_id_attempt_no_key" ON "task_attempts"("task_id", "attempt_no");

-- CreateIndex
CREATE INDEX "human_tasks_company_id_status_idx" ON "human_tasks"("company_id", "status");

-- CreateIndex
CREATE INDEX "budgets_company_id_status_scope_type_idx" ON "budgets"("company_id", "status", "scope_type");

-- CreateIndex
CREATE INDEX "budget_reservations_budget_id_status_idx" ON "budget_reservations"("budget_id", "status");

-- CreateIndex
CREATE UNIQUE INDEX "budget_reservations_budget_id_attempt_id_key" ON "budget_reservations"("budget_id", "attempt_id");

-- CreateIndex
CREATE INDEX "usage_logs_company_id_created_at_idx" ON "usage_logs"("company_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "usage_logs_attempt_id_key" ON "usage_logs"("attempt_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_event_id_key" ON "ledger_entries"("event_id");

-- CreateIndex
CREATE UNIQUE INDEX "ledger_entries_company_id_source_ref_key" ON "ledger_entries"("company_id", "source_ref");

-- CreateIndex
CREATE INDEX "schedules_enabled_next_run_at_idx" ON "schedules"("enabled", "next_run_at");

-- CreateIndex
CREATE INDEX "domain_events_delivered_at_created_at_idx" ON "domain_events"("delivered_at", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "domain_events_company_id_seq_key" ON "domain_events"("company_id", "seq");

-- CreateIndex
CREATE INDEX "audit_logs_company_id_created_at_idx" ON "audit_logs"("company_id", "created_at");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "memberships" ADD CONSTRAINT "memberships_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "company_policies" ADD CONSTRAINT "company_policies_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "departments" ADD CONSTRAINT "departments_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agents" ADD CONSTRAINT "agents_company_id_fkey" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agents" ADD CONSTRAINT "agents_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agents" ADD CONSTRAINT "agents_runtime_profile_id_fkey" FOREIGN KEY ("runtime_profile_id") REFERENCES "runtime_profiles"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_versions" ADD CONSTRAINT "agent_versions_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "skill_versions" ADD CONSTRAINT "skill_versions_skill_id_fkey" FOREIGN KEY ("skill_id") REFERENCES "skills"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_skills" ADD CONSTRAINT "agent_skills_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_skills" ADD CONSTRAINT "agent_skills_skill_version_id_fkey" FOREIGN KEY ("skill_version_id") REFERENCES "skill_versions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_tool_grants" ADD CONSTRAINT "agent_tool_grants_agent_id_fkey" FOREIGN KEY ("agent_id") REFERENCES "agents"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "agent_tool_grants" ADD CONSTRAINT "agent_tool_grants_tool_id_fkey" FOREIGN KEY ("tool_id") REFERENCES "tools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_dependencies" ADD CONSTRAINT "task_dependencies_depends_on_task_id_fkey" FOREIGN KEY ("depends_on_task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "task_attempts" ADD CONSTRAINT "task_attempts_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "artifacts" ADD CONSTRAINT "artifacts_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "human_tasks" ADD CONSTRAINT "human_tasks_task_id_fkey" FOREIGN KEY ("task_id") REFERENCES "tasks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "budget_reservations" ADD CONSTRAINT "budget_reservations_budget_id_fkey" FOREIGN KEY ("budget_id") REFERENCES "budgets"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ===== Hand-written constraints (spec §5, §15) =====

-- Audit log is append-only: block UPDATE and DELETE at the database level.
CREATE OR REPLACE FUNCTION aicos_audit_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'audit_logs is append-only (% blocked)', TG_OP USING ERRCODE = 'insufficient_privilege';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER audit_logs_no_update BEFORE UPDATE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION aicos_audit_append_only();
CREATE TRIGGER audit_logs_no_delete BEFORE DELETE ON "audit_logs" FOR EACH ROW EXECUTE FUNCTION aicos_audit_append_only();

-- Domain events are immutable apart from outbox delivery bookkeeping.
CREATE OR REPLACE FUNCTION aicos_events_immutable() RETURNS trigger AS $$
BEGIN
  IF NEW.id <> OLD.id OR NEW.company_id <> OLD.company_id OR NEW.seq <> OLD.seq OR NEW.type <> OLD.type
     OR NEW.payload::text <> OLD.payload::text OR NEW.aggregate_id <> OLD.aggregate_id THEN
    RAISE EXCEPTION 'domain_events are immutable' USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER domain_events_immutable BEFORE UPDATE ON "domain_events" FOR EACH ROW EXECUTE FUNCTION aicos_events_immutable();

-- Money and counters.
ALTER TABLE "budgets" ADD CONSTRAINT budgets_cap_nonneg CHECK (cap_minor >= 0);
ALTER TABLE "budgets" ADD CONSTRAINT budgets_period_valid CHECK (period_end > period_start);
ALTER TABLE "budget_reservations" ADD CONSTRAINT reservations_max_nonneg CHECK (max_minor >= 0);
ALTER TABLE "budget_reservations" ADD CONSTRAINT reservations_actual_nonneg CHECK (actual_minor IS NULL OR actual_minor >= 0);
ALTER TABLE "usage_logs" ADD CONSTRAINT usage_cost_nonneg CHECK (cost_minor IS NULL OR cost_minor >= 0);
ALTER TABLE "tasks" ADD CONSTRAINT tasks_priority_range CHECK (priority BETWEEN 0 AND 100);
ALTER TABLE "tasks" ADD CONSTRAINT tasks_attempts_valid CHECK (attempt_count >= 0 AND max_attempts >= 1);
ALTER TABLE "agents" ADD CONSTRAINT agents_concurrency_valid CHECK (max_concurrency BETWEEN 1 AND 8);
ALTER TABLE "companies" ADD CONSTRAINT companies_seq_nonneg CHECK (event_seq >= 0);
ALTER TABLE "domain_events" ADD CONSTRAINT events_seq_pos CHECK (seq > 0);

-- Graph integrity.
ALTER TABLE "task_dependencies" ADD CONSTRAINT task_deps_no_self CHECK (task_id <> depends_on_task_id);
ALTER TABLE "agents" ADD CONSTRAINT agents_manager_not_self CHECK (manager_agent_id IS NULL OR manager_agent_id <> id);
ALTER TABLE "departments" ADD CONSTRAINT departments_parent_not_self CHECK (parent_id IS NULL OR parent_id <> id);

-- Self-references Prisma does not model as relations.
ALTER TABLE "agents" ADD CONSTRAINT agents_manager_fk FOREIGN KEY (manager_agent_id) REFERENCES "agents"(id) ON DELETE SET NULL;
ALTER TABLE "departments" ADD CONSTRAINT departments_parent_fk FOREIGN KEY (parent_id) REFERENCES "departments"(id) ON DELETE SET NULL;
ALTER TABLE "departments" ADD CONSTRAINT departments_lead_fk FOREIGN KEY (lead_agent_id) REFERENCES "agents"(id) ON DELETE SET NULL;
ALTER TABLE "tasks" ADD CONSTRAINT tasks_parent_fk FOREIGN KEY (parent_id) REFERENCES "tasks"(id) ON DELETE SET NULL;
ALTER TABLE "tasks" ADD CONSTRAINT tasks_assignee_fk FOREIGN KEY (assignee_agent_id) REFERENCES "agents"(id) ON DELETE SET NULL;
ALTER TABLE "tasks" ADD CONSTRAINT tasks_company_fk FOREIGN KEY (company_id) REFERENCES "companies"(id) ON DELETE CASCADE;
ALTER TABLE "domain_events" ADD CONSTRAINT events_company_fk FOREIGN KEY (company_id) REFERENCES "companies"(id) ON DELETE CASCADE;

-- Only one OPEN human task per (task, kind).
CREATE UNIQUE INDEX human_tasks_one_open ON "human_tasks"(task_id, kind) WHERE status = 'OPEN';
-- Outbox scan index.
CREATE INDEX domain_events_undelivered ON "domain_events"(created_at) WHERE delivered_at IS NULL;
