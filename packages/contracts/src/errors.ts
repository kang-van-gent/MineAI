export const ErrorCode = {
  INVALID_INPUT: 400,
  UNAUTHENTICATED: 401,
  FORBIDDEN: 403,
  POLICY_DENIED: 403,
  CSRF_REJECTED: 403,
  NOT_FOUND: 404,
  CONFLICT: 409,
  IDEMPOTENCY_CONFLICT: 409,
  VERSION_CONFLICT: 409,
  ILLEGAL_TRANSITION: 422,
  VALIDATION_FAILED: 422,
  BUDGET_EXCEEDED: 422,
  COST_UNBOUNDED: 422,
  COMPANY_STOPPED: 422,
  APPROVAL_INVALID: 422,
  QUOTA_EXCEEDED: 429,
  RUNTIME_UNAVAILABLE: 503,
  INTERNAL: 500,
} as const;
export type ErrorCode = keyof typeof ErrorCode;

/** Consistent API error shape (spec §14). */
export interface ApiErrorBody {
  code: ErrorCode;
  message: string;
  correlationId: string;
  details?: unknown;
}
