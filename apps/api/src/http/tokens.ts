/** DI tokens. Explicit @Inject everywhere: we run TS via tsx/esbuild, which emits no decorator metadata (ADR-0002). */
export const DB = Symbol("DB");
export const REDIS = Symbol("REDIS");
export const FILES = Symbol("FILES");
export const SESSION_COOKIE = "aicos_session";
export const CSRF_COOKIE = "aicos_csrf";
export const CSRF_HEADER = "x-csrf-token";
