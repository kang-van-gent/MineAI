import { evaluateToolCall } from "@aicos/company-core";
import type { Db } from "@aicos/db";
import type { ToolCallResult } from "@aicos/runtime";
import { Ajv, type ValidateFunction } from "ajv";
import type { Ctx } from "./context";
import { getActivePolicy } from "./policy";
import { builtinTool } from "./tools-registry";
import { audit, emitEvent, withCompanyTx } from "./tx";

const ajv = new Ajv({ allErrors: true, strict: false });
const validators = new Map<string, ValidateFunction>();
function validatorFor(toolId: string, schema: unknown): ValidateFunction {
  let v = validators.get(toolId);
  if (!v) { v = ajv.compile(schema as object); validators.set(toolId, v); }
  return v;
}

export interface ToolCallContext {
  companyId: string;
  agentId: string;
  taskId: string;
  attemptId: string;
}

/**
 * Every agent tool call passes here. Checks, in order: company stop flag, live attempt ownership,
 * per-attempt call limit, tool existence in *this* company, grant + expiry, policy allow-list,
 * approval class, and input schema — before anything executes (spec §15, tests T11/T19).
 * Tool output is data: nothing it contains can change grants, policy or instructions.
 */
export async function executeTool(db: Db, ctx: Ctx, call: ToolCallContext, toolKey: string, input: unknown, timeoutMs = 30_000): Promise<ToolCallResult> {
  const decision = await withCompanyTx(db, call.companyId, async (tx, company) => {
    const deny = async (reason: string) => {
      await emitEvent(tx, ctx, { type: "runtime.tool_denied", aggregateType: "task", aggregateId: call.taskId, payload: { agentId: call.agentId, taskId: call.taskId, attemptId: call.attemptId, toolKey, reason } });
      await audit(tx, ctx, { action: "tool.call", targetType: "tool", targetId: toolKey, outcome: "DENIED", diff: { reason, attemptId: call.attemptId } });
      return { ok: false as const, reason };
    };
    if (company.controlState !== "RUNNING") return deny(`company is ${company.controlState}`);
    const attempt = await tx.taskAttempt.findUnique({ where: { id: call.attemptId } });
    if (!attempt || attempt.companyId !== call.companyId || attempt.agentId !== call.agentId || attempt.status !== "RUNNING") return deny("no live attempt for this agent");
    const policy = await getActivePolicy(tx, call.companyId);
    if (attempt.toolCalls >= policy.config.limits.maxToolCallsPerAttempt) return deny("tool call limit reached for this attempt");
    const tool = await tx.tool.findUnique({ where: { companyId_key: { companyId: call.companyId, key: toolKey } } });
    if (!tool) return deny(`unknown tool ${toolKey}`);
    const grant = await tx.agentToolGrant.findUnique({ where: { agentId_toolId: { agentId: call.agentId, toolId: tool.id } } });
    const task = await tx.task.findUniqueOrThrow({ where: { id: call.taskId } });
    const d = evaluateToolCall(policy.config, {
      toolKey, approvalClass: tool.approvalClass, hasGrant: !!grant, grantExpired: !!grant?.expiresAt && grant.expiresAt <= new Date(),
      sameCompany: tool.companyId === call.companyId && (!grant || grant.companyId === call.companyId) && task.companyId === call.companyId,
      approvedForAttempt: !!task.approvedPayloadHash && task.approvedPayloadHash === task.payloadHash,
    });
    if (d.effect !== "allow") return deny(d.reason);
    const validate = validatorFor(tool.id, tool.inputSchema);
    if (!validate(input)) return deny(`invalid input: ${ajv.errorsText(validate.errors)}`);
    await tx.taskAttempt.update({ where: { id: attempt.id }, data: { toolCalls: { increment: 1 } } });
    await emitEvent(tx, ctx, { type: "runtime.tool_started", aggregateType: "task", aggregateId: call.taskId, payload: { agentId: call.agentId, taskId: call.taskId, attemptId: call.attemptId, toolKey } });
    await audit(tx, ctx, { action: "tool.call", targetType: "tool", targetId: toolKey, diff: { attemptId: call.attemptId } });
    return { ok: true as const };
  });
  if (!decision.ok) return { ok: false, denied: true, reason: decision.reason };

  const impl = builtinTool(toolKey)?.run;
  let result: ToolCallResult;
  if (!impl) result = { ok: false, denied: false, error: `no executor registered for ${toolKey}` };
  else {
    try {
      const output = await Promise.race([
        impl(input),
        new Promise((_, rej) => setTimeout(() => rej(new Error("tool timeout")), timeoutMs).unref?.()),
      ]);
      result = { ok: true, output };
    } catch (e) {
      result = { ok: false, denied: false, error: (e as Error).message };
    }
  }
  await withCompanyTx(db, call.companyId, (tx) =>
    emitEvent(tx, ctx, { type: "runtime.tool_finished", aggregateType: "task", aggregateId: call.taskId, payload: { agentId: call.agentId, taskId: call.taskId, attemptId: call.attemptId, toolKey, ok: result.ok } }),
  );
  return result;
}
