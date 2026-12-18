import { describe, expect, it } from "vitest";
import { DEFAULT_POLICY, TaskState } from "@aicos/contracts";
import {
  TASK_TRANSITIONS, canTransitionTask, canTransitionAgent, isTerminalTaskState,
  parseMajorToMinor, formatMinor, addMinor, percentUsed,
  estimateMaxCost, actualCost, evaluateTaskCreation, evaluateToolCall,
  wouldCreateParentCycle, wouldCreateDependencyCycle, canonicalJson, payloadHash,
} from "../src";

describe("task state machine", () => {
  it("covers every state", () => {
    for (const s of TaskState) expect(TASK_TRANSITIONS[s]).toBeDefined();
  });
  it("allows the happy path and rejects shortcuts", () => {
    expect(canTransitionTask("CREATED", "QUEUED")).toBe(true);
    expect(canTransitionTask("QUEUED", "RUNNING")).toBe(true);
    expect(canTransitionTask("RUNNING", "SUCCEEDED")).toBe(true);
    expect(canTransitionTask("CREATED", "SUCCEEDED")).toBe(false);
    expect(canTransitionTask("QUEUED", "SUCCEEDED")).toBe(false);
    expect(canTransitionTask("SUCCEEDED", "QUEUED")).toBe(false);
    expect(canTransitionTask("CANCELLED", "QUEUED")).toBe(false);
  });
  it("terminal states have no outgoing transitions except owner retry from FAILED", () => {
    expect(TASK_TRANSITIONS.SUCCEEDED).toEqual([]);
    expect(TASK_TRANSITIONS.CANCELLED).toEqual([]);
    expect(TASK_TRANSITIONS.FAILED).toEqual(["QUEUED"]);
    expect(isTerminalTaskState("FAILED")).toBe(true);
  });
});

describe("agent lifecycle", () => {
  it("DRAFT → ACTIVE ↔ PAUSED → ARCHIVED; restore lands PAUSED", () => {
    expect(canTransitionAgent("DRAFT", "ACTIVE")).toBe(true);
    expect(canTransitionAgent("ACTIVE", "PAUSED")).toBe(true);
    expect(canTransitionAgent("PAUSED", "ACTIVE")).toBe(true);
    expect(canTransitionAgent("ARCHIVED", "ACTIVE")).toBe(false);
    expect(canTransitionAgent("ARCHIVED", "PAUSED")).toBe(true);
  });
});

describe("money", () => {
  it("parses decimal strings without float error", () => {
    expect(parseMajorToMinor("0.1")).toBe(10);
    expect(parseMajorToMinor("3000")).toBe(300000);
    expect(parseMajorToMinor("19.99")).toBe(1999);
    expect(() => parseMajorToMinor("1.234")).toThrow();
    expect(() => parseMajorToMinor("-1")).toThrow();
  });
  it("formats and sums integers", () => {
    expect(formatMinor(123456789)).toBe("1,234,567.89 THB");
    expect(addMinor(1, 2, 3)).toBe(6);
    expect(() => addMinor(1.5)).toThrow();
    expect(percentUsed(70, 100)).toBe(70);
    expect(percentUsed(1, 0)).toBe(100);
  });
});

describe("cost estimation", () => {
  const pricing = { priceVersion: "p1", currency: "THB" as const, inputPerMTokMinor: 10000, outputPerMTokMinor: 50000, perCallMinor: 0 };
  it("computes ceil(max tokens × rate) + per-call + tools", () => {
    const e = estimateMaxCost(pricing, { inputTokenCap: 20000, outputTokenCap: 4000, maxCalls: 10, boundedToolCostsMinor: 5 });
    // 20000*10000/1e6 = 200 ; 4000*50000/1e6 = 200 ; total 400 + 5
    expect(e).toEqual({ kind: "bounded", maxMinor: 405, priceVersion: "p1", isMock: false });
  });
  it("rounds up fractional minor units", () => {
    const e = estimateMaxCost({ ...pricing, inputPerMTokMinor: 1, outputPerMTokMinor: 0 }, { inputTokenCap: 1, outputTokenCap: 0, maxCalls: 0, boundedToolCostsMinor: 0 });
    expect(e.kind === "bounded" && e.maxMinor).toBe(1);
  });
  it("is unbounded without a price table, and actual cost unknown stays null", () => {
    expect(estimateMaxCost(null, { inputTokenCap: 1, outputTokenCap: 1, maxCalls: 1, boundedToolCostsMinor: 0 }).kind).toBe("unbounded");
    expect(actualCost(pricing, { inputTokens: null, outputTokens: 5, calls: 1 })).toBeNull();
    expect(actualCost(pricing, { inputTokens: 1000, outputTokens: 1000, calls: 1 })).toBe(60);
  });
});

describe("policy evaluation", () => {
  const base = { type: "research.trend", requiresApproval: false, sideEffect: "NONE" as const, depth: 1, siblingCount: 0 };
  it("allows ordinary work, requires approval for configured types and external effects", () => {
    expect(evaluateTaskCreation(DEFAULT_POLICY, base).effect).toBe("allow");
    expect(evaluateTaskCreation(DEFAULT_POLICY, { ...base, type: "business.publish" }).effect).toBe("require_approval");
    expect(evaluateTaskCreation(DEFAULT_POLICY, { ...base, sideEffect: "EXTERNAL" }).effect).toBe("require_approval");
    expect(evaluateTaskCreation(DEFAULT_POLICY, { ...base, depth: 99 }).effect).toBe("deny");
    expect(evaluateTaskCreation(DEFAULT_POLICY, { ...base, siblingCount: 10 }).effect).toBe("deny");
  });
  it("denies tool calls without grant, outside policy, cross-company or forbidden", () => {
    const ok = { toolKey: "mock.calculator", approvalClass: "NONE" as const, hasGrant: true, grantExpired: false, sameCompany: true, approvedForAttempt: false };
    expect(evaluateToolCall(DEFAULT_POLICY, ok).effect).toBe("allow");
    expect(evaluateToolCall(DEFAULT_POLICY, { ...ok, hasGrant: false }).effect).toBe("deny");
    expect(evaluateToolCall(DEFAULT_POLICY, { ...ok, grantExpired: true }).effect).toBe("deny");
    expect(evaluateToolCall(DEFAULT_POLICY, { ...ok, sameCompany: false }).effect).toBe("deny");
    expect(evaluateToolCall(DEFAULT_POLICY, { ...ok, toolKey: "shell.exec" }).effect).toBe("deny");
    expect(evaluateToolCall(DEFAULT_POLICY, { ...ok, approvalClass: "FORBIDDEN" }).effect).toBe("deny");
    expect(evaluateToolCall(DEFAULT_POLICY, { ...ok, toolKey: "mock.publish_post", approvalClass: "OWNER_APPROVAL" }).effect).toBe("require_approval");
  });
});

describe("graph checks", () => {
  it("detects manager cycles", () => {
    const m = new Map<string, string | null>([["a", null], ["b", "a"], ["c", "b"]]);
    expect(wouldCreateParentCycle(m, "a", "c")).toBe(true);
    expect(wouldCreateParentCycle(m, "a", "a")).toBe(true);
    expect(wouldCreateParentCycle(m, "c", "a")).toBe(false);
  });
  it("detects dependency cycles", () => {
    const e = new Map<string, string[]>([["b", ["a"]], ["c", ["b"]]]);
    expect(wouldCreateDependencyCycle(e, "a", ["c"])).toBe(true);
    expect(wouldCreateDependencyCycle(e, "d", ["c"])).toBe(false);
  });
});

describe("payload hash", () => {
  it("is key-order independent and sensitive to values", () => {
    expect(canonicalJson({ b: 1, a: [1, { y: 2, x: 1 }] })).toBe('{"a":[1,{"x":1,"y":2}],"b":1}');
    expect(payloadHash({ a: 1, b: 2 })).toBe(payloadHash({ b: 2, a: 1 }));
    expect(payloadHash({ a: 1 })).not.toBe(payloadHash({ a: 2 }));
  });
});
