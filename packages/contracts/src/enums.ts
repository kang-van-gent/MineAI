// Shared enum values. Prisma enums use the same string literals.
export const AgentStatus = ["DRAFT", "ACTIVE", "PAUSED", "ARCHIVED"] as const;
export type AgentStatus = (typeof AgentStatus)[number];

export const ExecutionStatus = ["IDLE", "QUEUED", "RUNNING", "WAITING_HUMAN", "WAITING_QUOTA", "WAITING_RUNTIME", "ERROR"] as const;
export type ExecutionStatus = (typeof ExecutionStatus)[number];

export const AutonomyMode = ["AUTONOMOUS", "MANUAL"] as const;
export type AutonomyMode = (typeof AutonomyMode)[number];

export const TaskState = [
  "CREATED", "QUEUED", "RUNNING", "SUCCEEDED", "FAILED",
  "BLOCKED_DEPENDENCY", "WAITING_HUMAN", "WAITING_QUOTA", "WAITING_RUNTIME", "WAITING_APPROVAL",
  "CANCEL_REQUESTED", "CANCELLED",
] as const;
export type TaskState = (typeof TaskState)[number];

export const TaskSideEffect = ["NONE", "EXTERNAL"] as const;
export type TaskSideEffect = (typeof TaskSideEffect)[number];

export const AttemptStatus = ["RUNNING", "SUCCEEDED", "FAILED", "CANCELLED", "ABANDONED", "DEFERRED"] as const;
export type AttemptStatus = (typeof AttemptStatus)[number];

export const HumanTaskKind = ["APPROVAL", "MANUAL"] as const;
export type HumanTaskKind = (typeof HumanTaskKind)[number];

export const HumanTaskStatus = ["OPEN", "APPROVED", "REJECTED", "COMPLETED", "EXPIRED", "CANCELLED"] as const;
export type HumanTaskStatus = (typeof HumanTaskStatus)[number];

export const MembershipRole = ["OWNER", "VIEWER"] as const;
export type MembershipRole = (typeof MembershipRole)[number];

export const ControlState = ["RUNNING", "STOPPING", "STOPPED"] as const;
export type ControlState = (typeof ControlState)[number];

export const ReservationStatus = ["ACTIVE", "SETTLED", "RELEASED", "UNRESOLVED"] as const;
export type ReservationStatus = (typeof ReservationStatus)[number];

export const BudgetScope = ["COMPANY", "DEPARTMENT", "AGENT"] as const;
export type BudgetScope = (typeof BudgetScope)[number];

export const CapabilityStatus = ["UNKNOWN", "AVAILABLE", "UNAVAILABLE"] as const;
export type CapabilityStatus = (typeof CapabilityStatus)[number];

export const AdapterType = ["mock", "claude_code_local", "anthropic_api", "openai_api", "local_model", "script_worker"] as const;
export type AdapterType = (typeof AdapterType)[number];

export const ToolRisk = ["LOW", "MEDIUM", "HIGH"] as const;
export type ToolRisk = (typeof ToolRisk)[number];

export const ApprovalClass = ["NONE", "OWNER_APPROVAL", "FORBIDDEN"] as const;
export type ApprovalClass = (typeof ApprovalClass)[number];

export const CatchupPolicy = ["SKIP", "ONE"] as const;
export type CatchupPolicy = (typeof CatchupPolicy)[number];

export const UsageSource = ["mock", "provider", "estimate"] as const;
export type UsageSource = (typeof UsageSource)[number];
