import { z } from "zod";

/** Versioned structured-output schemas that runtime results are validated against before SUCCEEDED. */
export const OutputSchemas = {
  "generic.text.v1": z.object({
    summary: z.string().min(1).max(4000),
    details: z.string().max(20000).optional(),
  }),
  "plan.daily.v1": z.object({
    date: z.string(),
    goals: z.array(z.string()).min(1).max(20),
    assignments: z.array(z.object({ role: z.string(), objective: z.string() })).max(50),
    notes: z.string().max(4000).optional(),
  }),
  "product-candidates.v1": z.object({
    candidates: z
      .array(
        z.object({
          title: z.string(),
          sourceUrl: z.string().nullable(),
          capturedAt: z.string(),
          priceMinor: z.number().int().nullable(),
          commissionPercent: z.number().nullable(),
          availability: z.enum(["IN_STOCK", "OUT_OF_STOCK", "UNKNOWN"]),
          isDemo: z.boolean(),
        }),
      )
      .max(50),
  }),
  "human.evidence.v1": z.object({
    note: z.string().min(1).max(4000),
    evidenceUrls: z.array(z.string().url()).max(20).default([]),
  }),
} as const;
export type OutputSchemaName = keyof typeof OutputSchemas;
export const OUTPUT_SCHEMA_NAMES = Object.keys(OutputSchemas) as OutputSchemaName[];
export const isOutputSchemaName = (s: string): s is OutputSchemaName => s in OutputSchemas;
