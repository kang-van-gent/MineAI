/**
 * Maps real business state to office behaviour (spec §10.6). Pure, so it is unit-tested.
 * Inputs are only persisted state (agent.status, agent.executionStatus, company control state)
 * and recorded domain events — never animation state. Priority: emergency > waiting human/error >
 * active task > queued > ambient idle. Celebrations/shakes are one-shot reactions to real
 * task.completed / task.failed events.
 */
export type Anim = "idle" | "work" | "think" | "queued" | "wait" | "human" | "error" | "paused" | "draft" | "stopped";
export type Tone = "ok" | "busy" | "warn" | "bad" | "muted";
/** Icon keys; the UI maps them to lucide icons (components/office/icons.tsx). */
export type IconKey = "stop" | "pause" | "draft" | "human" | "error" | "tool" | "think" | "queued" | "quota" | "offline" | null;

export interface AgentState {
  id: string;
  status: string;
  executionStatus: string;
}

export interface EventLike {
  type: string;
  occurredAt: string;
  payload: Record<string, unknown>;
}

export interface Behavior {
  anim: Anim;
  /** The real state name, always shown somewhere (never hidden behind an animation). */
  state: string;
  label: string;
  icon: IconKey;
  tone: Tone;
  /** One-shot reactions to real events inside the window. */
  celebrate: boolean;
  shake: boolean;
}

export const REACTION_MS = 2500;
const ACTIVITY_MS = 30_000;

export function agentBehavior(agent: AgentState, controlState: string, events: EventLike[], now: number): Behavior {
  const mine = events.filter((e) => e.payload?.agentId === agent.id);
  const latest = (types: string[], within: number) => {
    for (let i = mine.length - 1; i >= 0; i--) {
      const e = mine[i]!;
      if (!types.includes(e.type)) continue;
      return now - Date.parse(e.occurredAt) <= within ? e : null;
    }
    return null;
  };
  const celebrate = !!latest(["task.completed"], REACTION_MS);
  const shake = !!latest(["task.failed"], REACTION_MS);
  const base = { state: agent.executionStatus, celebrate, shake };

  if (controlState !== "RUNNING") return { ...base, anim: "stopped", label: controlState === "STOPPING" ? "Stopping (emergency stop)" : "Company stopped", icon: "stop", tone: "bad" };
  if (agent.status === "PAUSED") return { ...base, state: "PAUSED", anim: "paused", label: "Paused by owner", icon: "pause", tone: "muted" };
  if (agent.status === "DRAFT") return { ...base, state: "DRAFT", anim: "draft", label: "Not activated yet", icon: "draft", tone: "muted" };

  switch (agent.executionStatus) {
    case "WAITING_HUMAN": return { ...base, anim: "human", label: "Waiting for you", icon: "human", tone: "warn" };
    case "ERROR": return { ...base, anim: "error", label: "Last task failed", icon: "error", tone: "bad" };
    case "RUNNING": {
      const act = latest(["runtime.tool_started", "runtime.thinking", "task.started"], ACTIVITY_MS);
      if (act?.type === "runtime.tool_started") return { ...base, anim: "work", label: `Using ${String(act.payload.toolKey ?? "a tool")}`, icon: "tool", tone: "busy" };
      if (act?.type === "runtime.thinking") return { ...base, anim: "think", label: "Thinking", icon: "think", tone: "busy" };
      return { ...base, anim: "work", label: "Working on a task", icon: "tool", tone: "busy" };
    }
    case "QUEUED": return { ...base, anim: "queued", label: "Task queued", icon: "queued", tone: "busy" };
    case "WAITING_QUOTA": return { ...base, anim: "wait", label: "Waiting for quota reset", icon: "quota", tone: "warn" };
    case "WAITING_RUNTIME": return { ...base, anim: "wait", label: "Runtime offline", icon: "offline", tone: "warn" };
    default: return { ...base, anim: "idle", label: "Idle", icon: null, tone: "ok" };
  }
}
