import { ErrorCode } from "@aicos/contracts";

export class DomainError extends Error {
  readonly httpStatus: number;
  constructor(readonly code: ErrorCode, message: string, readonly details?: unknown) {
    super(message);
    this.name = "DomainError";
    this.httpStatus = ErrorCode[code];
  }
}

export const notFound = (what: string) => new DomainError("NOT_FOUND", `${what} not found`);
export const forbidden = (msg = "forbidden") => new DomainError("FORBIDDEN", msg);
export const invalid = (msg: string, details?: unknown) => new DomainError("VALIDATION_FAILED", msg, details);
