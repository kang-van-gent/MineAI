import { describe, expect, it } from "vitest";
import { agentBehavior, REACTION_MS } from "../lib/office-behavior";

const NOW = Date.parse("2026-12-17T10:00:00Z");
const ago = (ms: number) => new Date(NOW - ms).toISOString();
const agent = (o: Partial<{ status: string; executionStatus: string }> = {}) => ({ id: "a1", status: "ACTIVE", executionStatus: "IDLE", ...o });
const ev = (type: string, msAgo: number, payload: Record<string, unknown> = {}) => ({ type, occurredAt: ago(msAgo), payload: { agentId: "a1", ...payload } });

describe("office behaviour comes from business state", () => {
  it("emergency stop outranks everything", () => {
    expect(agentBehavior(agent({ executionStatus: "RUNNING" }), "STOPPED", [], NOW)).toMatchObject({ anim: "stopped", state: "RUNNING" });
    expect(agentBehavior(agent({ executionStatus: "WAITING_HUMAN" }), "STOPPING", [], NOW).label).toContain("Stopping");
  });

  it("waiting human and error outrank activity; paused/draft agents never look busy", () => {
    expect(agentBehavior(agent({ executionStatus: "WAITING_HUMAN" }), "RUNNING", [ev("runtime.tool_started", 100)], NOW)).toMatchObject({ anim: "human", tone: "warn" });
    expect(agentBehavior(agent({ executionStatus: "ERROR" }), "RUNNING", [], NOW).anim).toBe("error");
    expect(agentBehavior(agent({ status: "PAUSED", executionStatus: "IDLE" }), "RUNNING", [], NOW)).toMatchObject({ anim: "paused", state: "PAUSED" });
    expect(agentBehavior(agent({ status: "DRAFT" }), "RUNNING", [], NOW).anim).toBe("draft");
  });

  it("running agents show the latest real runtime activity", () => {
    expect(agentBehavior(agent({ executionStatus: "RUNNING" }), "RUNNING", [ev("runtime.thinking", 500)], NOW).anim).toBe("think");
    const tool = agentBehavior(agent({ executionStatus: "RUNNING" }), "RUNNING", [ev("runtime.thinking", 900), ev("runtime.tool_started", 300, { toolKey: "mock.web_search" })], NOW);
    expect(tool).toMatchObject({ anim: "work", label: "Using mock.web_search", icon: "tool" });
    // Old activity is not reused; other agents' events are ignored.
    expect(agentBehavior(agent({ executionStatus: "RUNNING" }), "RUNNING", [ev("runtime.thinking", 60_000)], NOW).label).toBe("Working on a task");
    expect(agentBehavior(agent({ executionStatus: "RUNNING" }), "RUNNING", [{ ...ev("runtime.thinking", 10), payload: { agentId: "other" } }], NOW).anim).toBe("work");
  });

  it("idle is the only ambient state; quota/offline are explicit", () => {
    expect(agentBehavior(agent(), "RUNNING", [], NOW)).toMatchObject({ anim: "idle", icon: null });
    expect(agentBehavior(agent({ executionStatus: "WAITING_QUOTA" }), "RUNNING", [], NOW).label).toContain("quota");
    expect(agentBehavior(agent({ executionStatus: "WAITING_RUNTIME" }), "RUNNING", [], NOW).label).toContain("offline");
    expect(agentBehavior(agent({ executionStatus: "QUEUED" }), "RUNNING", [], NOW).anim).toBe("queued");
  });

  it("celebrates or shakes only for recent real task outcomes", () => {
    expect(agentBehavior(agent(), "RUNNING", [ev("task.completed", 200)], NOW).celebrate).toBe(true);
    expect(agentBehavior(agent(), "RUNNING", [ev("task.completed", REACTION_MS + 50)], NOW).celebrate).toBe(false);
    expect(agentBehavior(agent(), "RUNNING", [ev("task.failed", 100)], NOW).shake).toBe(true);
  });
});
