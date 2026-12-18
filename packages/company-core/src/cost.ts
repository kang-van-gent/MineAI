import { assertMinor } from "./money";

export interface PricingTable {
  priceVersion: string;
  currency: "THB";
  inputPerMTokMinor: number;
  outputPerMTokMinor: number;
  perCallMinor: number;
  isMock?: boolean;
}

export interface CostBounds {
  inputTokenCap: number;
  outputTokenCap: number;
  maxCalls: number;
  boundedToolCostsMinor: number;
}

export type CostEstimate =
  | { kind: "bounded"; maxMinor: number; priceVersion: string; isMock: boolean }
  | { kind: "unbounded"; reason: string };

const ceilDiv = (a: bigint, b: bigint) => (a + b - 1n) / b;

/**
 * estimated_max = input_cap*input_rate + output_cap*output_rate (rates per 1M tokens)
 *               + calls*per_call + bounded_tool_costs   (spec §7.3), rounded up to the minor unit.
 * No pricing table => no reliable maximum => unbounded (caller must block or require approval).
 */
export function estimateMaxCost(pricing: PricingTable | null, b: CostBounds): CostEstimate {
  if (!pricing) return { kind: "unbounded", reason: "runtime profile has no versioned price table" };
  const tokens =
    BigInt(b.inputTokenCap) * BigInt(pricing.inputPerMTokMinor) + BigInt(b.outputTokenCap) * BigInt(pricing.outputPerMTokMinor);
  const total = ceilDiv(tokens, 1_000_000n) + BigInt(b.maxCalls) * BigInt(pricing.perCallMinor) + BigInt(b.boundedToolCostsMinor);
  return { kind: "bounded", maxMinor: assertMinor(Number(total), "estimated max"), priceVersion: pricing.priceVersion, isMock: !!pricing.isMock };
}

/** Actual cost from provider-reported usage; null when usage is unknown (never coerced to zero). */
export function actualCost(pricing: PricingTable | null, usage: { inputTokens: number | null; outputTokens: number | null; calls: number }): number | null {
  if (!pricing || usage.inputTokens == null || usage.outputTokens == null) return null;
  const tokens = BigInt(usage.inputTokens) * BigInt(pricing.inputPerMTokMinor) + BigInt(usage.outputTokens) * BigInt(pricing.outputPerMTokMinor);
  return assertMinor(Number(ceilDiv(tokens, 1_000_000n) + BigInt(usage.calls) * BigInt(pricing.perCallMinor)), "actual cost");
}
