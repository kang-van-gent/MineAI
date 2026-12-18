import type { AdapterType, CapabilityStatus, OutputSchemaName } from "@aicos/contracts";

export interface RuntimeCapabilities {
  status: CapabilityStatus;
  structuredOutput: boolean;
  toolUse: boolean;
  streaming: boolean;
  usageReports: boolean;
  cancellation: boolean;
  contextTokens: number | null;
  note?: string;
}

export interface RuntimeHealth {
  status: "ONLINE" | "OFFLINE" | "QUOTA_EXHAUSTED";
  resetAt?: string;
  note?: string;
}

export interface ToolDescriptor {
  key: string;
  description: string;
  inputSchema: unknown;
}

export interface RunRequest {
  companyId: string;
  agentId: string;
  agentVersionId: string | null;
  taskId: string;
  attemptId: string;
  taskType: string;
  objective: string;
  input: Record<string, unknown>;
  boundedContext: { prompt: string; goals: string[]; acceptanceCriteria: string[] };
  outputSchema: OutputSchemaName;
  tools: ToolDescriptor[];
  maxTurns: number;
  timeoutMs: number;
  costReservationIds: string[];
}

export type ToolCallResult =
  | { ok: true; output: unknown }
  | { ok: false; denied: true; reason: string }
  | { ok: false; denied: false; error: string };

/** Engine-provided sink: every call is persisted/audited and policy-checked server-side. */
export interface RunEventSink {
  thinking(note: string): Promise<void>;
  callTool(toolKey: string, input: unknown): Promise<ToolCallResult>;
}

export interface Usage {
  inputTokens: number | null;
  outputTokens: number | null;
  calls: number;
  /** false when the provider did not report usage (cost must stay unresolved, never zero). */
  reported: boolean;
}

export interface HumanRequest {
  title: string;
  whyHuman: string;
  steps: string[];
  evidenceRequired: string[];
  estimatedMinutes?: number;
}

export type RunResult =
  | { status: "succeeded"; structuredOutput: unknown; usage: Usage }
  | { status: "failed"; errorCode: string; message: string; retryable: boolean; usage: Usage }
  | { status: "quota_exhausted"; resetAt?: string; usage: Usage }
  | { status: "runtime_unavailable"; message: string; usage: Usage }
  | { status: "needs_human"; human: HumanRequest; usage: Usage }
  | { status: "cancelled"; usage: Usage };

export interface RuntimeAdapter {
  readonly adapterType: AdapterType;
  capabilities(): Promise<RuntimeCapabilities>;
  health(): Promise<RuntimeHealth>;
  execute(req: RunRequest, sink: RunEventSink, signal: AbortSignal): Promise<RunResult>;
}

export interface RuntimeProfileLike {
  adapterType: string;
  model: string;
  config: unknown;
}
