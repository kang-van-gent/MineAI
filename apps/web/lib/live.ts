"use client";
import type { DomainEvent } from "@aicos/contracts";
import { io, type Socket } from "socket.io-client";
import { create } from "zustand";
import { api, co } from "./api";

type ConnState = "idle" | "connecting" | "live" | "reconnecting" | "offline";

interface LiveState {
  companyId: string | null;
  conn: ConnState;
  lastSeq: number;
  lastSyncedAt: number | null;
  events: DomainEvent[];
  /** Bumped on every applied event: screens refetch their read models on change. */
  tick: number;
  connect: (companyId: string) => void;
  disconnect: () => void;
}

const SOCKET_URL = process.env.NEXT_PUBLIC_SOCKET_URL ?? "http://localhost:4000";
const MAX_EVENTS = 300;
let socket: Socket | null = null;
let pollTimer: ReturnType<typeof setInterval> | null = null;
const seen = new Set<string>();

/**
 * Live state = DB snapshot + ordered event stream. Socket messages are an optimisation:
 * any gap (seq jump, reconnect, missed message) triggers replay via GET /events?afterSeq=,
 * and events are deduped by eventId, so the UI converges on the database's state (spec §9, T15).
 */
export const useLive = create<LiveState>((set, get) => {
  const apply = (evs: DomainEvent[]) => {
    let { lastSeq, events } = get();
    let changed = false;
    for (const e of evs) {
      if (seen.has(e.eventId) || e.seq <= lastSeq) continue;
      seen.add(e.eventId);
      events = [...events, e].slice(-MAX_EVENTS);
      lastSeq = e.seq;
      changed = true;
    }
    if (changed) set((s) => ({ events, lastSeq, tick: s.tick + 1, lastSyncedAt: Date.now() }));
    else set({ lastSyncedAt: Date.now() });
  };

  const replay = async () => {
    const id = get().companyId;
    if (!id) return;
    for (let i = 0; i < 20; i++) {
      const r = await api<{ events: DomainEvent[]; hasMore: boolean }>(co(id, `/events?afterSeq=${get().lastSeq}&limit=500`));
      apply(r.events);
      if (!r.hasMore) break;
    }
  };

  return {
    companyId: null, conn: "idle", lastSeq: 0, lastSyncedAt: null, events: [], tick: 0,
    connect: (companyId) => {
      if (get().companyId === companyId && socket) return;
      get().disconnect();
      seen.clear();
      set({ companyId, conn: "connecting", lastSeq: 0, events: [] });
      // Start from the recent tail so the activity feed has context.
      void api<{ lastSeq: number }>(co(companyId, "/events?afterSeq=0&limit=1")).then((r) => {
        set({ lastSeq: Math.max(0, r.lastSeq - 100) });
        return replay();
      }).catch(() => set({ conn: "offline" }));

      socket = io(SOCKET_URL, { path: "/socket.io", withCredentials: true, transports: ["websocket", "polling"] });
      socket.on("connect", () => {
        socket!.emit("subscribe", { companyId }, (ack: { ok: boolean }) => {
          set({ conn: ack?.ok ? "live" : "offline" });
          void replay();
        });
      });
      socket.on("event", (e: DomainEvent) => {
        if (e.companyId !== companyId) return;
        if (e.seq > get().lastSeq + 1) void replay(); // gap: fetch the missing range in order
        else apply([e]);
      });
      socket.on("disconnect", () => set({ conn: "reconnecting" }));
      socket.io.on("reconnect_failed", () => set({ conn: "offline" }));
      socket.on("connect_error", () => set({ conn: get().conn === "live" ? "reconnecting" : "offline" }));
      // Safety net: periodic replay even if the socket is silently broken.
      pollTimer = setInterval(() => void replay().catch(() => set({ conn: "offline" })), 15_000);
    },
    disconnect: () => {
      socket?.disconnect();
      socket = null;
      if (pollTimer) clearInterval(pollTimer);
      pollTimer = null;
      set({ conn: "idle" });
    },
  };
});
