import type { Tx } from "@aicos/db";
import { json } from "./tx";

export interface BuiltinTool {
  key: string;
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
  outputSchema: Record<string, unknown>;
  risk: "LOW" | "MEDIUM" | "HIGH";
  approvalClass: "NONE" | "OWNER_APPROVAL" | "FORBIDDEN";
  sideEffect: "NONE" | "EXTERNAL";
  adapter: string;
  /** Implementations are local and deterministic in Milestone A: no network, no cost. */
  run?: (input: any) => Promise<unknown>;
}

export const BUILTIN_TOOLS: BuiltinTool[] = [
  {
    key: "mock.web_search",
    name: "Web search (DEMO mock)",
    description: "Returns placeholder search results. No network access.",
    inputSchema: { type: "object", properties: { query: { type: "string", minLength: 1, maxLength: 300 } }, required: ["query"], additionalProperties: false },
    outputSchema: { type: "object" },
    risk: "LOW", approvalClass: "NONE", sideEffect: "NONE", adapter: "builtin.mock",
    run: async (i: { query: string }) => ({
      isDemo: true,
      results: [{ title: `[DEMO] result for "${i.query}"`, url: null, snippet: "Mock search result. Not real evidence." }],
    }),
  },
  {
    key: "mock.calculator",
    name: "Calculator",
    description: "Integer arithmetic on minor units (no floating point).",
    inputSchema: {
      type: "object",
      properties: { op: { enum: ["add", "sub", "mul", "div"] }, a: { type: "integer" }, b: { type: "integer" } },
      required: ["op", "a", "b"], additionalProperties: false,
    },
    outputSchema: { type: "object" },
    risk: "LOW", approvalClass: "NONE", sideEffect: "NONE", adapter: "builtin.local",
    run: async (i: { op: string; a: number; b: number }) => {
      const a = BigInt(i.a), b = BigInt(i.b);
      if (i.op === "div" && b === 0n) throw new Error("division by zero");
      const v = i.op === "add" ? a + b : i.op === "sub" ? a - b : i.op === "mul" ? a * b : a / b;
      return { value: v.toString() };
    },
  },
  {
    key: "mock.publish_post",
    name: "Publish post (DEMO mock)",
    description: "Simulates an external publish. Requires owner approval. Never contacts a platform.",
    inputSchema: { type: "object", properties: { contentId: { type: "string" }, caption: { type: "string", maxLength: 2200 } }, required: ["contentId"], additionalProperties: false },
    outputSchema: { type: "object" },
    risk: "HIGH", approvalClass: "OWNER_APPROVAL", sideEffect: "EXTERNAL", adapter: "builtin.mock",
    run: async (i: { contentId: string }) => ({ isDemo: true, published: false, externalPostId: null, note: `DEMO: nothing was published for ${i.contentId}` }),
  },
  {
    key: "policy.update",
    name: "Change company policy",
    description: "Listed so the boundary is explicit: agents can never change policy, caps or their own permissions.",
    inputSchema: { type: "object" },
    outputSchema: { type: "object" },
    risk: "HIGH", approvalClass: "FORBIDDEN", sideEffect: "NONE", adapter: "none",
  },
];

export const builtinTool = (key: string) => BUILTIN_TOOLS.find((t) => t.key === key);

export async function seedBuiltinTools(tx: Tx, companyId: string): Promise<void> {
  for (const t of BUILTIN_TOOLS) {
    await tx.tool.upsert({
      where: { companyId_key: { companyId, key: t.key } },
      update: {},
      create: {
        companyId, key: t.key, name: t.name, description: t.description, inputSchema: json(t.inputSchema), outputSchema: json(t.outputSchema),
        risk: t.risk, approvalClass: t.approvalClass, sideEffect: t.sideEffect, adapter: t.adapter,
      },
    });
  }
}
