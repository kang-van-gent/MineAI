import { createParamDecorator, SetMetadata, type ExecutionContext } from "@nestjs/common";
import type { Ctx, SessionInfo } from "@aicos/engine";
import type { Request } from "express";
import type { z } from "zod";
import { DomainError } from "@aicos/engine";

export interface AppRequest extends Request {
  correlationId: string;
  session?: SessionInfo;
  ctx?: Ctx;
}

export const IS_PUBLIC = "aicos:isPublic";
export const Public = () => SetMetadata(IS_PUBLIC, true);

/** Company-scoped actor context, built by the guard from the session + membership. */
export const ReqCtx = createParamDecorator((_: unknown, c: ExecutionContext): Ctx => {
  const req = c.switchToHttp().getRequest<AppRequest>();
  if (!req.ctx) throw new DomainError("FORBIDDEN", "no company scope for this route");
  return req.ctx;
});

export const ReqSession = createParamDecorator((_: unknown, c: ExecutionContext) => c.switchToHttp().getRequest<AppRequest>().session);

export function parse<T extends z.ZodTypeAny>(schema: T, v: unknown): z.infer<T> {
  const r = schema.safeParse(v);
  if (!r.success) throw new DomainError("INVALID_INPUT", "invalid input", r.error.issues);
  return r.data;
}
