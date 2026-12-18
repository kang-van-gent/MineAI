import type { AdapterType } from "@aicos/contracts";
import type { RuntimeAdapter, RuntimeCapabilities, RuntimeHealth, RunResult } from "./types";

/**
 * Placeholder for real providers. Milestone A ships no real integration: every non-mock adapter
 * reports UNAVAILABLE so agents bound to it cannot be activated, and execution never silently
 * falls back to another provider (spec §7, §7.1).
 */
export class DisabledRuntimeAdapter implements RuntimeAdapter {
  constructor(readonly adapterType: AdapterType, private readonly reason: string) {}

  async capabilities(): Promise<RuntimeCapabilities> {
    return { status: "UNAVAILABLE", structuredOutput: false, toolUse: false, streaming: false, usageReports: false, cancellation: false, contextTokens: null, note: this.reason };
  }
  async health(): Promise<RuntimeHealth> {
    return { status: "OFFLINE", note: this.reason };
  }
  async execute(): Promise<RunResult> {
    return { status: "runtime_unavailable", message: this.reason, usage: { inputTokens: null, outputTokens: null, calls: 0, reported: true } };
  }
}
