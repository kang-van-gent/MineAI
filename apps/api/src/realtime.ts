import type { Server as HttpServer } from "node:http";
import { EVENT_CHANNEL_PATTERN, socketRoom } from "@aicos/contracts";
import type { Db } from "@aicos/db";
import { resolveSession } from "@aicos/engine";
import { Redis } from "ioredis";
import { Server } from "socket.io";
import { SESSION_COOKIE } from "./http/tokens";

function cookieValue(header: string | undefined, name: string): string | undefined {
  for (const part of (header ?? "").split(";")) {
    const [k, ...v] = part.trim().split("=");
    if (k === name) return decodeURIComponent(v.join("="));
  }
  return undefined;
}

/**
 * Authenticated, company-scoped realtime fan-out (spec §9). Events come from Redis pub/sub (fed by
 * the worker's outbox relay). Clients dedupe by eventId and use GET /events?afterSeq= to fill gaps,
 * so a missed socket message never leaves the UI wrong — only stale until replay.
 */
export function attachRealtime(http: HttpServer, db: Db, redisUrl: string, origin: string) {
  const io = new Server(http, { path: "/socket.io", cors: { origin, credentials: true }, serveClient: false });

  io.use(async (socket, next) => {
    const session = await resolveSession(db, cookieValue(socket.handshake.headers.cookie, SESSION_COOKIE)).catch(() => null);
    if (!session) return next(new Error("UNAUTHENTICATED"));
    socket.data.session = session;
    next();
  });

  io.on("connection", (socket) => {
    socket.on("subscribe", async (msg: { companyId?: string }, ack?: (r: unknown) => void) => {
      const companyId = String(msg?.companyId ?? "");
      const m = socket.data.session.memberships.find((x: { companyId: string }) => x.companyId === companyId);
      if (!m) return ack?.({ ok: false, code: "NOT_FOUND" });
      await socket.join(socketRoom(companyId));
      const c = await db.company.findUnique({ where: { id: companyId }, select: { eventSeq: true } });
      ack?.({ ok: true, lastSeq: c?.eventSeq ?? 0 });
    });
  });

  const sub = new Redis(redisUrl);
  void sub.psubscribe(EVENT_CHANNEL_PATTERN);
  sub.on("pmessage", (_p, _channel, message) => {
    try {
      const e = JSON.parse(message) as { companyId: string };
      // Payloads are domain-level summaries; secrets/raw prompts are never written to events.
      io.to(socketRoom(e.companyId)).emit("event", e);
    } catch { /* ignore malformed */ }
  });

  return { io, close: async () => { await io.close(); sub.disconnect(); } };
}
