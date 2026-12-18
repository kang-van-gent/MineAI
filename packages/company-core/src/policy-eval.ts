import type { ApprovalClass, PolicyConfig } from "@aicos/contracts";

export type PolicyDecision = { effect: "allow" } | { effect: "deny"; reason: string } | { effect: "require_approval"; reason: string };

export function evaluateTaskCreation(
  policy: PolicyConfig,
  t: { type: string; requiresApproval: boolean; sideEffect: "NONE" | "EXTERNAL"; depth: number; siblingCount: number },
): PolicyDecision {
  if (t.depth > policy.limits.maxTaskDepth) return { effect: "deny", reason: `task depth ${t.depth} exceeds max ${policy.limits.maxTaskDepth}` };
  if (t.siblingCount >= policy.limits.maxFanOut) return { effect: "deny", reason: `fan-out exceeds max ${policy.limits.maxFanOut}` };
  if (t.requiresApproval) return { effect: "require_approval", reason: "task flagged requiresApproval" };
  if (policy.approvals.taskTypesRequiringApproval.includes(t.type)) return { effect: "require_approval", reason: `policy requires approval for ${t.type}` };
  if (t.sideEffect === "EXTERNAL") return { effect: "require_approval", reason: "external side effects require owner approval (constitution)" };
  return { effect: "allow" };
}

export function evaluateToolCall(
  policy: PolicyConfig,
  c: { toolKey: string; approvalClass: ApprovalClass; hasGrant: boolean; grantExpired: boolean; sameCompany: boolean; approvedForAttempt: boolean },
): PolicyDecision {
  if (!c.sameCompany) return { effect: "deny", reason: "cross-company access" };
  if (c.approvalClass === "FORBIDDEN") return { effect: "deny", reason: `tool ${c.toolKey} is forbidden for agents` };
  if (!policy.allowedTools.includes(c.toolKey)) return { effect: "deny", reason: `tool ${c.toolKey} not allowed by policy` };
  if (!c.hasGrant) return { effect: "deny", reason: `agent has no grant for ${c.toolKey}` };
  if (c.grantExpired) return { effect: "deny", reason: `grant for ${c.toolKey} expired` };
  if (c.approvalClass === "OWNER_APPROVAL" && !c.approvedForAttempt) return { effect: "require_approval", reason: `${c.toolKey} requires owner approval` };
  return { effect: "allow" };
}
