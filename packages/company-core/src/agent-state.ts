import type { AgentStatus } from "@aicos/contracts";

export const AGENT_TRANSITIONS: Readonly<Record<AgentStatus, readonly AgentStatus[]>> = {
  DRAFT: ["ACTIVE", "ARCHIVED"],
  ACTIVE: ["PAUSED", "ARCHIVED"],
  PAUSED: ["ACTIVE", "ARCHIVED"],
  ARCHIVED: ["PAUSED"], // owner restore flow only; restored agents come back PAUSED and must be re-activated
};

export function canTransitionAgent(from: AgentStatus, to: AgentStatus): boolean {
  return AGENT_TRANSITIONS[from].includes(to);
}

/** Only ACTIVE agents receive new dispatches. */
export function agentAcceptsWork(status: AgentStatus): boolean {
  return status === "ACTIVE";
}
