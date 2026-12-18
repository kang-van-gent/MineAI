import type { ApiErrorBody } from "@aicos/contracts";
import { getT } from "./i18n";

export class ApiError extends Error {
  constructor(readonly status: number, readonly body: Partial<ApiErrorBody>) {
    super(body.message ?? `HTTP ${status}`);
  }
  get code() { return this.body.code; }
  get details() { return this.body.details; }
}

function csrfToken(): string {
  if (typeof document === "undefined") return "";
  const c = document.cookie.split("; ").find((x) => x.startsWith("aicos_csrf="));
  return c ? decodeURIComponent(c.slice("aicos_csrf=".length)) : "";
}

export async function api<T = any>(path: string, opts: { method?: string; body?: unknown; headers?: Record<string, string> } = {}): Promise<T> {
  const method = opts.method ?? "GET";
  const res = await fetch(path, {
    method,
    credentials: "include",
    headers: { "content-type": "application/json", ...(method !== "GET" ? { "x-csrf-token": csrfToken() } : {}), ...opts.headers },
    body: opts.body === undefined ? undefined : JSON.stringify(opts.body),
  });
  const json = parseBody(res, await res.text());
  if (res.status === 401 && !path.startsWith("/v1/auth/login") && typeof window !== "undefined" && window.location.pathname !== "/login") {
    window.location.href = "/login";
  }
  if (!res.ok) throw new ApiError(res.status, json ?? {});
  return json as T;
}

/**
 * API bodies are JSON. Anything else (e.g. the dev proxy's plain "Internal Server Error" while the
 * API is down or restarting) becomes a readable error instead of a JSON parse failure.
 */
function parseBody(res: Response, text: string): any {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    const message = res.status >= 500 || res.status === 404
      ? getT()("The API server is not reachable (HTTP {status}). Is `pnpm dev` running? Wait a few seconds and try again.", { status: res.status })
      : getT()("Unexpected response from the server (HTTP {status}).", { status: res.status });
    throw new ApiError(res.status, { code: "API_UNAVAILABLE" as any, message });
  }
}

export const co = (companyId: string, path: string) => `/v1/companies/${companyId}${path}`;

export function errorText(e: unknown): string {
  const tr = getT();
  if (e instanceof ApiError) {
    const d = e.details;
    const extra = Array.isArray(d) ? d.map((x: any) => (typeof x === "string" ? tr.any(x) : `${(x.path ?? []).join(".")}: ${x.message}`)).join("; ") : "";
    // Thai explains the code in words; a server message we have no Thai for is kept, so no detail is lost.
    const message = tr.any(e.message);
    const reason = tr.error(e.code);
    const head = !reason ? `${e.code ?? "ERROR"}: ${message}` : message !== e.message || /[\u0e00-\u0e7f]/.test(message) ? message : `${reason} (${message})`;
    return `${head}${extra ? ` — ${extra}` : ""}${e.body.correlationId ? ` (${tr("ref")} ${e.body.correlationId.slice(0, 8)})` : ""}`;
  }
  return tr.any((e as Error)?.message ?? String(e));
}

/** Integer minor units → "1,234.56 THB" without floating-point math. */
export function money(minor: number | null | undefined, currency = "THB"): string {
  if (minor === null || minor === undefined) return getT()("unknown");
  const neg = minor < 0;
  const abs = Math.abs(Math.trunc(minor));
  const whole = Math.floor(abs / 100).toString().replace(/\B(?=(\d{3})+(?!\d))/g, ",");
  return `${neg ? "-" : ""}${whole}.${(abs % 100).toString().padStart(2, "0")} ${currency}`;
}

export const fmtTime = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleString(getT().lang === "th" ? "th-TH-u-ca-gregory" : "en-GB", { timeZone: "Asia/Bangkok", hour12: false }) : "—");

export interface UploadedFile {
  id: string;
  mime: string;
  width: number | null;
  height: number | null;
  hasAlpha: boolean;
  byteSize: number;
  model?: { triangles: number; meshes: number; bounds: { min: [number, number, number]; max: [number, number, number] } | null };
}

/** Uploads raw bytes (image or GLB model); the server decides the type from the bytes. */
export async function uploadFile(companyId: string, blob: Blob, name: string): Promise<UploadedFile> {
  const res = await fetch(co(companyId, `/files?name=${encodeURIComponent(name.slice(0, 100))}`), {
    method: "POST",
    credentials: "include",
    headers: { "content-type": blob.type || "application/octet-stream", "x-csrf-token": csrfToken() },
    body: blob,
  });
  const json = parseBody(res, await res.text());
  if (!res.ok) throw new ApiError(res.status, json ?? {});
  return json;
}

export const fileUrl = (companyId: string, fileId: string) => co(companyId, `/files/${fileId}`);
