"use client";
import { create } from "zustand";
import { api } from "./api";

export interface Membership { companyId: string; role: "OWNER" | "VIEWER"; companyName: string; isDemo: boolean }
interface SessionState {
  status: "loading" | "anonymous" | "ready";
  userId: string | null;
  email: string | null;
  memberships: Membership[];
  companyId: string | null;
  load: () => Promise<void>;
  selectCompany: (id: string) => void;
}

export const useSession = create<SessionState>((set, get) => ({
  status: "loading", userId: null, email: null, memberships: [], companyId: null,
  load: async () => {
    try {
      const me = await api<{ userId: string; email: string; memberships: Membership[] }>("/v1/auth/me");
      const saved = typeof localStorage !== "undefined" ? localStorage.getItem("aicos.companyId") : null;
      const companyId = me.memberships.find((m) => m.companyId === saved)?.companyId ?? me.memberships[0]?.companyId ?? null;
      set({ status: "ready", userId: me.userId, email: me.email, memberships: me.memberships, companyId });
    } catch {
      set({ status: "anonymous" });
    }
  },
  selectCompany: (id) => {
    localStorage.setItem("aicos.companyId", id);
    set({ companyId: id });
    void get();
  },
}));

export const useMembership = () => {
  const { memberships, companyId } = useSession();
  return memberships.find((m) => m.companyId === companyId) ?? null;
};
