import { z } from "zod";

const minor = z.number().int().nonnegative();

/**
 * Business constitution + operational limits (spec §2). Versioned; enforced server-side.
 * The `constitution` flags are literal `true`: they document invariants the engine enforces
 * and cannot be switched off through configuration.
 */
export const PolicyConfigSchema = z.object({
  schemaVersion: z.literal(1),
  currency: z.literal("THB"),
  constitution: z.object({
    noDebt: z.literal(true),
    noExtraFunding: z.literal(true),
    noFakeReviews: z.literal(true),
    noDeceptiveClaims: z.literal(true),
    externalPublishRequiresApproval: z.literal(true),
    newPaidServicesRequireApproval: z.literal(true),
  }),
  caps: z.object({
    perTaskMaxMinor: minor,
    /** When true, any task with estimated cost > 0 needs an applicable ACTIVE company budget. */
    requireBudgetForPaidWork: z.boolean(),
    warnAtPercent: z.array(z.number().int().min(1).max(100)).default([70, 90, 100]),
  }),
  approvals: z.object({
    taskTypesRequiringApproval: z.array(z.string()),
    approvalTtlHours: z.number().int().min(1).max(24 * 30),
  }),
  allowedTools: z.array(z.string()),
  limits: z.object({
    maxConcurrentTasks: z.number().int().min(1).max(64),
    maxAttemptsDefault: z.number().int().min(1).max(10),
    maxTaskDepth: z.number().int().min(1).max(10),
    maxFanOut: z.number().int().min(1).max(100),
    maxTurns: z.number().int().min(1).max(100),
    maxToolCallsPerAttempt: z.number().int().min(0).max(200),
    leaseSeconds: z.number().int().min(10).max(3600),
    quotaCooldownSeconds: z.number().int().min(10).max(86400),
  }),
});
export type PolicyConfig = z.infer<typeof PolicyConfigSchema>;

export const DEFAULT_POLICY: PolicyConfig = {
  schemaVersion: 1,
  currency: "THB",
  constitution: {
    noDebt: true,
    noExtraFunding: true,
    noFakeReviews: true,
    noDeceptiveClaims: true,
    externalPublishRequiresApproval: true,
    newPaidServicesRequireApproval: true,
  },
  caps: { perTaskMaxMinor: 2000, requireBudgetForPaidWork: true, warnAtPercent: [70, 90, 100] },
  approvals: { taskTypesRequiringApproval: ["business.publish", "finance.spend"], approvalTtlHours: 24 },
  allowedTools: ["mock.web_search", "mock.calculator", "mock.publish_post"],
  limits: {
    maxConcurrentTasks: 2,
    maxAttemptsDefault: 3,
    maxTaskDepth: 4,
    maxFanOut: 10,
    maxTurns: 10,
    maxToolCallsPerAttempt: 20,
    leaseSeconds: 120,
    quotaCooldownSeconds: 300,
  },
};
