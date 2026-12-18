import type { ExecutionStatus } from "@aicos/contracts";
import type { Tx } from "@aicos/db";
import type { Ctx } from "./context";
import { emitEvent } from "./tx";

const EXEC_PRIORITY: ExecutionStatus[] = ["RUNNING", "WAITING_HUMAN", "WAITING_QUOTA", "WAITING_RUNTIME", "QUEUED"];

/** Derives the agent's execution status from persisted task/attempt state (never from animation). */
export async function refreshAgentExecution(tx: Tx, ctx: Ctx, agentId: string | null, failedNow = false): Promise<void> {
  if (!agentId) return;
  const a = await tx.agent.findUnique({ where: { id: agentId }, select: { executionStatus: true } });
  if (!a) return;
  let next: ExecutionStatus = "IDLE";
  const running = await tx.taskAttempt.count({ where: { agentId, status: "RUNNING" } });
  if (running > 0) next = "RUNNING";
  else {
    const groups = await tx.task.groupBy({ by: ["state"], where: { assigneeAgentId: agentId, state: { in: ["WAITING_HUMAN", "WAITING_QUOTA", "WAITING_RUNTIME", "QUEUED"] } }, _count: { _all: true } });
    const present = new Set(groups.map((g) => g.state as string));
    next = EXEC_PRIORITY.find((s) => present.has(s)) ?? (failedNow ? "ERROR" : a.executionStatus === "ERROR" ? "ERROR" : "IDLE");
  }
  if (next !== a.executionStatus) {
    await tx.agent.update({ where: { id: agentId }, data: { executionStatus: next } });
    await emitEvent(tx, ctx, { type: "agent.updated", aggregateType: "agent", aggregateId: agentId, payload: { agentId, executionStatus: next } });
  }
}
