import { createHash, randomBytes, scrypt as scryptCb, timingSafeEqual } from "node:crypto";
import { promisify } from "node:util";
import type { Db } from "@aicos/db";
import { newCorrelationId } from "./context";
import { DomainError } from "./errors";
import { audit } from "./tx";

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, keylen: number, opts: { N: number; r: number; p: number }) => Promise<Buffer>;
const N = 16384, R = 8, P = 1, KEYLEN = 64;
export const SESSION_TTL_MS = 7 * 24 * 3600 * 1000;

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await scrypt(password, salt, KEYLEN, { N, r: R, p: P });
  return `scrypt$${N}$${R}$${P}$${salt.toString("base64")}$${key.toString("base64")}`;
}

export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const [alg, n, r, p, salt, hash] = stored.split("$");
  if (alg !== "scrypt" || !n || !r || !p || !salt || !hash) return false;
  const expected = Buffer.from(hash, "base64");
  const key = await scrypt(password, Buffer.from(salt, "base64"), expected.length, { N: Number(n), r: Number(r), p: Number(p) });
  return key.length === expected.length && timingSafeEqual(key, expected);
}

const tokenHash = (t: string) => createHash("sha256").update(t).digest("hex");

export async function login(db: Db, email: string, password: string): Promise<{ token: string; userId: string; expiresAt: Date }> {
  const user = await db.user.findUnique({ where: { email: email.toLowerCase() } });
  // Always run a hash comparison to keep timing similar for unknown users.
  const ok = user?.passwordHash ? await verifyPassword(password, user.passwordHash) : (await hashPassword(password), false);
  const actorCtx = { companyId: null, actor: { type: "USER" as const, id: user?.id ?? "unknown" }, correlationId: newCorrelationId() };
  if (!user || !ok || user.status !== "ACTIVE") {
    await audit(db, actorCtx, { action: "auth.login", targetType: "user", targetId: user?.id ?? null, outcome: "DENIED" });
    throw new DomainError("UNAUTHENTICATED", "invalid credentials");
  }
  const token = randomBytes(32).toString("base64url");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  await db.session.create({ data: { userId: user.id, tokenHash: tokenHash(token), expiresAt } });
  await audit(db, actorCtx, { action: "auth.login", targetType: "user", targetId: user.id });
  return { token, userId: user.id, expiresAt };
}

export interface SessionInfo {
  userId: string;
  email: string;
  memberships: { companyId: string; role: "OWNER" | "VIEWER"; companyName: string; isDemo: boolean }[];
}

export async function resolveSession(db: Db, token: string | undefined): Promise<SessionInfo | null> {
  if (!token) return null;
  const s = await db.session.findUnique({
    where: { tokenHash: tokenHash(token) },
    include: { user: { include: { memberships: { include: { company: { select: { name: true, isDemo: true } } } } } } },
  });
  if (!s || s.expiresAt < new Date() || s.user.status !== "ACTIVE") return null;
  return {
    userId: s.userId,
    email: s.user.email,
    memberships: s.user.memberships.map((m) => ({ companyId: m.companyId, role: m.role, companyName: m.company.name, isDemo: m.company.isDemo })),
  };
}

export async function logout(db: Db, token: string): Promise<void> {
  await db.session.deleteMany({ where: { tokenHash: tokenHash(token) } });
}

export async function createUser(db: Db, email: string, password: string) {
  return db.user.create({ data: { email: email.toLowerCase(), passwordHash: await hashPassword(password) } });
}
