import { randomUUID } from "node:crypto";
import { Catch, HttpException, type ArgumentsHost, type ExceptionFilter } from "@nestjs/common";
import type { ApiErrorBody, ErrorCode } from "@aicos/contracts";
import { DomainError } from "@aicos/engine";
import type { Response } from "express";
import { ZodError } from "zod";
import type { AppRequest } from "./request";

const HTTP_TO_CODE: Record<number, ErrorCode> = { 400: "INVALID_INPUT", 401: "UNAUTHENTICATED", 403: "FORBIDDEN", 404: "NOT_FOUND", 409: "CONFLICT", 422: "VALIDATION_FAILED", 429: "QUOTA_EXCEEDED", 503: "RUNTIME_UNAVAILABLE" };

/** Consistent error shape {code,message,correlationId,details?} (spec §14). Internals never leak. */
@Catch()
export class ErrorFilter implements ExceptionFilter {
  catch(e: unknown, host: ArgumentsHost) {
    const req = host.switchToHttp().getRequest<AppRequest>();
    const res = host.switchToHttp().getResponse<Response>();
    const correlationId = req.correlationId ?? randomUUID();
    let status = 500;
    let body: ApiErrorBody = { code: "INTERNAL", message: "internal error", correlationId };
    if (e instanceof DomainError) {
      status = e.httpStatus;
      body = { code: e.code, message: e.message, correlationId, ...(e.details !== undefined ? { details: e.details } : {}) };
    } else if (e instanceof ZodError) {
      status = 400;
      body = { code: "INVALID_INPUT", message: "invalid input", correlationId, details: e.issues };
    } else if ((e as { type?: string })?.type === "entity.too.large") {
      status = 413;
      body = { code: "INVALID_INPUT", message: "request body is too large", correlationId };
    } else if (e instanceof HttpException) {
      status = e.getStatus();
      body = { code: HTTP_TO_CODE[status] ?? "INTERNAL", message: status === 404 ? "route not found" : e.message, correlationId };
    } else {
      console.error(JSON.stringify({ level: "error", msg: "unhandled", correlationId, error: (e as Error)?.stack ?? String(e) }));
    }
    res.setHeader("x-correlation-id", correlationId);
    res.status(status).json(body);
  }
}
