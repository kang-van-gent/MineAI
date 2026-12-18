import { z } from "zod";
import { AdapterType, AutonomyMode, BudgetScope, CatchupPolicy, TaskSideEffect } from "./enums";
import { OUTPUT_SCHEMA_NAMES } from "./outputs";

const id = z.string().uuid();
const name = z.string().trim().min(1).max(120);
const minor = z.number().int().nonnegative().max(2_000_000_000);

export const LoginDto = z.object({ email: z.string().email(), password: z.string().min(1).max(200) });

export const AgentConfigDto = z.object({
  description: z.string().max(4000).default(""),
  prompt: z.string().max(20000).default(""),
  goals: z.array(z.string().max(500)).max(20).default([]),
  kpis: z.array(z.string().max(500)).max(20).default([]),
  modelPreference: z.string().max(120).nullable().default(null),
  memoryScope: z.enum(["AGENT", "DEPARTMENT", "COMPANY"]).default("AGENT"),
  maxTurns: z.number().int().min(1).max(100).default(10),
  timeoutMs: z.number().int().min(1000).max(3_600_000).default(120_000),
  perTaskCapMinor: minor.nullable().default(null),
});
export type AgentConfigDto = z.infer<typeof AgentConfigDto>;

export const CreateAgentDto = z.object({
  name,
  role: name,
  departmentId: id.nullable().default(null),
  managerAgentId: id.nullable().default(null),
  runtimeProfileId: id.nullable().default(null),
  autonomyMode: z.enum(AutonomyMode).default("AUTONOMOUS"),
  maxConcurrency: z.number().int().min(1).max(8).default(1),
  config: AgentConfigDto.default({}),
});
export type CreateAgentDto = z.infer<typeof CreateAgentDto>;

export const UpdateAgentDto = z.object({
  version: z.number().int().nonnegative(),
  name: name.optional(),
  role: name.optional(),
  departmentId: id.nullable().optional(),
  managerAgentId: id.nullable().optional(),
  runtimeProfileId: id.nullable().optional(),
  autonomyMode: z.enum(AutonomyMode).optional(),
  maxConcurrency: z.number().int().min(1).max(8).optional(),
  /** Supplying config creates a new immutable agent_version. */
  config: AgentConfigDto.optional(),
});
export type UpdateAgentDto = z.infer<typeof UpdateAgentDto>;

export const ArchiveAgentDto = z.object({ inFlight: z.enum(["CANCEL", "DRAIN"]).default("CANCEL") });

export const CreateDepartmentDto = z.object({
  name,
  parentId: id.nullable().default(null),
  leadAgentId: id.nullable().default(null),
});
export const UpdateDepartmentDto = z.object({
  name: name.optional(),
  parentId: id.nullable().optional(),
  leadAgentId: id.nullable().optional(),
});

export const PricingDto = z.object({
  priceVersion: z.string().min(1),
  currency: z.literal("THB"),
  inputPerMTokMinor: minor,
  outputPerMTokMinor: minor,
  perCallMinor: minor.default(0),
  fxTimestamp: z.string().nullable().default(null),
  isMock: z.boolean().default(false),
});
export type PricingDto = z.infer<typeof PricingDto>;

export const CreateRuntimeProfileDto = z.object({
  name,
  adapterType: z.enum(AdapterType),
  model: z.string().max(120).default("mock-model"),
  /** Reference to a secret in the secret store; never the secret value. */
  credentialRef: z.string().max(200).nullable().default(null),
  maxTurns: z.number().int().min(1).max(100).default(10),
  timeoutMs: z.number().int().min(1000).max(3_600_000).default(120_000),
  concurrency: z.number().int().min(1).max(16).default(1),
  inputTokenCap: z.number().int().min(1).max(2_000_000).default(20_000),
  outputTokenCap: z.number().int().min(1).max(200_000).default(4_000),
  pricing: PricingDto.nullable().default(null),
  config: z.record(z.string(), z.unknown()).default({}),
});
export type CreateRuntimeProfileDto = z.infer<typeof CreateRuntimeProfileDto>;

export const CreateSkillDto = z.object({
  key: z.string().regex(/^[a-z0-9_.-]{2,64}$/),
  name,
  instructions: z.string().max(20000),
  outputSchema: z.enum(OUTPUT_SCHEMA_NAMES as [string, ...string[]]).nullable().default(null),
  toolRequirements: z.array(z.string()).max(20).default([]),
});
export const CreateSkillVersionDto = CreateSkillDto.pick({ instructions: true, outputSchema: true, toolRequirements: true });
export const SetAgentSkillsDto = z.object({ skillVersionIds: z.array(id).max(50) });

export const SetToolGrantsDto = z.object({
  grants: z
    .array(z.object({ toolKey: z.string(), expiresAt: z.string().datetime().nullable().default(null), scope: z.record(z.string(), z.unknown()).default({}) }))
    .max(100),
});

export const CreateTaskDto = z.object({
  type: z.string().regex(/^[a-z0-9_]+(\.[a-z0-9_]+)+$/),
  objective: z.string().min(1).max(4000),
  assigneeAgentId: id.nullable().default(null),
  assigneeRole: z.string().max(120).nullable().default(null),
  input: z.record(z.string(), z.unknown()).default({}),
  inputRefs: z.array(z.string().max(300)).max(50).default([]),
  acceptanceCriteria: z.array(z.string().max(500)).max(30).default([]),
  outputSchema: z.enum(OUTPUT_SCHEMA_NAMES as [string, ...string[]]).default("generic.text.v1"),
  priority: z.number().int().min(0).max(100).default(50),
  maxAttempts: z.number().int().min(1).max(10).optional(),
  requiresApproval: z.boolean().default(false),
  sideEffect: z.enum(TaskSideEffect).default("NONE"),
  parentId: id.nullable().default(null),
  dependsOn: z.array(id).max(50).default([]),
  deadline: z.string().datetime().nullable().default(null),
  idempotencyKey: z.string().min(1).max(200).nullable().default(null),
});
export type CreateTaskDto = z.infer<typeof CreateTaskDto>;

export const TaskCommandDto = z.object({ reason: z.string().max(1000).default("") });

export const HumanApproveDto = z.object({ payloadHash: z.string().length(64), note: z.string().max(2000).default("") });
export const HumanRejectDto = z.object({ reason: z.string().min(1).max(2000) });
export const HumanCompleteDto = z.object({
  note: z.string().min(1).max(4000),
  evidenceUrls: z.array(z.string().url()).max(20).default([]),
});

export const CreateBudgetDto = z.object({
  scopeType: z.enum(BudgetScope),
  scopeId: id.nullable().default(null),
  capMinor: minor,
  currency: z.literal("THB").default("THB"),
  periodStart: z.string().datetime(),
  periodEnd: z.string().datetime(),
  note: z.string().max(1000).default(""),
});
export type CreateBudgetDto = z.infer<typeof CreateBudgetDto>;

export const TaskTemplateDto = CreateTaskDto.omit({ idempotencyKey: true, parentId: true, dependsOn: true, deadline: true });
export const CreateScheduleDto = z.object({
  name,
  cron: z.string().min(9).max(120),
  timezone: z.string().default("Asia/Bangkok"),
  enabled: z.boolean().default(true),
  catchupPolicy: z.enum(CatchupPolicy).default("SKIP"),
  taskTemplate: TaskTemplateDto,
});
export type CreateScheduleDto = z.infer<typeof CreateScheduleDto>;

export const StopDto = z.object({ reason: z.string().min(1).max(2000) });
export const ResumeDto = z.object({ reason: z.string().min(1).max(2000) });

export const PageQuery = z.object({
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).default(50),
});
