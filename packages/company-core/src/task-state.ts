import type { TaskState } from "@aicos/contracts";

/**
 * Legal task transitions (spec §8.1). Anything not listed is illegal and must be rejected
 * by the transactional domain command, never patched directly.
 */
export const TASK_TRANSITIONS: Readonly<Record<TaskState, readonly TaskState[]>> = {
  CREATED: ["QUEUED", "BLOCKED_DEPENDENCY", "WAITING_APPROVAL", "WAITING_HUMAN", "CANCELLED"],
  BLOCKED_DEPENDENCY: ["QUEUED", "WAITING_APPROVAL", "WAITING_HUMAN", "FAILED", "CANCELLED"],
  WAITING_APPROVAL: ["QUEUED", "WAITING_HUMAN", "CANCELLED"],
  QUEUED: ["RUNNING", "WAITING_QUOTA", "WAITING_RUNTIME", "FAILED", "CANCELLED"],
  RUNNING: ["SUCCEEDED", "FAILED", "QUEUED", "WAITING_HUMAN", "WAITING_QUOTA", "WAITING_RUNTIME", "CANCEL_REQUESTED"],
  WAITING_HUMAN: ["SUCCEEDED", "FAILED", "QUEUED", "CANCELLED"],
  WAITING_QUOTA: ["QUEUED", "CANCELLED", "FAILED"],
  WAITING_RUNTIME: ["QUEUED", "CANCELLED", "FAILED"],
  CANCEL_REQUESTED: ["CANCELLED", "SUCCEEDED", "FAILED"],
  SUCCEEDED: [],
  FAILED: ["QUEUED"], // only via explicit owner retry command
  CANCELLED: [],
};

export const TERMINAL_TASK_STATES: readonly TaskState[] = ["SUCCEEDED", "FAILED", "CANCELLED"];
export const ACTIVE_TASK_STATES: readonly TaskState[] = ["RUNNING", "CANCEL_REQUESTED"];
/** States in which a cancel command finishes immediately (nothing is executing). */
export const IDLE_CANCELLABLE_STATES: readonly TaskState[] = [
  "CREATED", "BLOCKED_DEPENDENCY", "WAITING_APPROVAL", "QUEUED", "WAITING_HUMAN", "WAITING_QUOTA", "WAITING_RUNTIME",
];

export function canTransitionTask(from: TaskState, to: TaskState): boolean {
  return TASK_TRANSITIONS[from].includes(to);
}

export function isTerminalTaskState(s: TaskState): boolean {
  return TERMINAL_TASK_STATES.includes(s);
}

/** Maps a transition to the semantic event type emitted on the outbox. */
export function taskEventType(to: TaskState):
  | "task.queued" | "task.started" | "task.completed" | "task.failed" | "task.cancelled" | "task.state_changed" {
  switch (to) {
    case "QUEUED": return "task.queued";
    case "RUNNING": return "task.started";
    case "SUCCEEDED": return "task.completed";
    case "FAILED": return "task.failed";
    case "CANCELLED": return "task.cancelled";
    default: return "task.state_changed";
  }
}
