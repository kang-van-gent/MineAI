import { randomUUID } from "node:crypto";
import { Inject, Injectable, type CanActivate, type ExecutionContext } from "@nestjs/common";
import { Reflector } from "@nestjs/core";
import type { Db } from "@aicos/db";
import { DomainError, resolveSession } from "@aicos/engine";
import { CSRF_COOKIE, CSRF_HEADER, DB, SESSION_COOKIE } from "./tokens";
import { IS_PUBLIC, type AppRequest } from "./request";

const SAFE = new Set(["GET", "HEAD", "OPTIONS"]);
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * Global guard: session cookie → user; double-submit CSRF token on every mutation; company scope
 * derived server-side from membership (never trusted from the client). Non-members get 404 so the
 * existence of other companies does not leak. VIEWER memberships are read-only.
 */
@Injectable()
export class AuthGuard implements CanActivate {
  constructor(@Inject(DB) private readonly db: Db, @Inject(Reflector) private readonly reflector: Reflector) {}

  async canActivate(c: ExecutionContext): Promise<boolean> {
    const req = c.switchToHttp().getRequest<AppRequest>();
    req.correlationId ??= randomUUID();
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, [c.getHandler(), c.getClass()])) return true;

    const session = await resolveSession(this.db, req.cookies?.[SESSION_COOKIE]);
    if (!session) throw new DomainError("UNAUTHENTICATED", "sign in required");
    req.session = session;

    if (!SAFE.has(req.method)) {
      const cookie = req.cookies?.[CSRF_COOKIE];
      const header = req.header(CSRF_HEADER);
      if (!cookie || !header || cookie !== header) throw new DomainError("CSRF_REJECTED", "missing or invalid CSRF token");
    }

    const raw = req.params?.companyId;
    const companyId = Array.isArray(raw) ? raw[0] : raw;
    if (companyId !== undefined) {
      const m = UUID.test(companyId) ? session.memberships.find((x) => x.companyId === companyId) : undefined;
      if (!m) throw new DomainError("NOT_FOUND", "company not found");
      if (!SAFE.has(req.method) && m.role !== "OWNER") throw new DomainError("FORBIDDEN", "read-only membership");
      req.ctx = { companyId, actor: { type: "USER", id: session.userId, role: m.role }, correlationId: req.correlationId };
    }
    return true;
  }
}
