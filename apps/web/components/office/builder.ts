"use client";
import type { LayoutData } from "@aicos/contracts";
import { create } from "zustand";
import { api, ApiError, co, errorText } from "@/lib/api";
import { getT } from "@/lib/i18n";
import { toast } from "@/lib/toast";
import type { OfficeAssetVersion } from "./store";

/**
 * Build mode client state: the owner's draft, a snapshot undo/redo history and debounced autosave
 * to PUT /office/draft. Nothing here changes the published office; publishing is an explicit,
 * server-validated POST /office/draft/publish.
 */

export type Snap = 0 | 0.25 | 0.5;
type SaveState = "idle" | "pending" | "saving" | "saved" | "error";

interface DraftResponse {
  publishedRevision: number;
  baseRevision: number;
  hasDraft: boolean;
  stale: boolean;
  data: LayoutData;
  problems: string[];
  assets: Record<string, OfficeAssetVersion>;
}

interface Builder {
  active: boolean;
  companyId: string | null;
  data: LayoutData | null;
  baseRevision: number;
  publishedRevision: number;
  stale: boolean;
  serverProblems: string[];
  past: LayoutData[];
  future: LayoutData[];
  selectedId: string | null;
  placing: string | null;
  snap: Snap;
  /** Live drag position (not yet a history entry). */
  preview: { id: string; x: number; z: number } | null;
  extraAssets: Record<string, OfficeAssetVersion>;
  saveState: SaveState;
  busy: boolean;

  open: (companyId: string) => Promise<void>;
  close: () => void;
  commit: (next: LayoutData, selectId?: string | null) => void;
  undo: () => void;
  redo: () => void;
  select: (id: string | null) => void;
  setPlacing: (versionId: string | null) => void;
  setSnap: (s: Snap) => void;
  setPreview: (p: Builder["preview"]) => void;
  addAssets: (a: Record<string, OfficeAssetVersion>) => void;
  flush: () => Promise<void>;
  publish: (note?: string) => Promise<boolean>;
  discard: () => Promise<void>;
}

const HISTORY = 100;
const SAVE_DELAY = 700;
let timer: ReturnType<typeof setTimeout> | null = null;
let inflight: Promise<void> | null = null;

export const useBuilder = create<Builder>((set, get) => {
  async function save() {
    const s = get();
    if (!s.companyId || !s.data) return;
    const data = s.data;
    set({ saveState: "saving" });
    try {
      const r = await api<{ problems: string[]; stale: boolean; publishedRevision: number }>(co(s.companyId, "/office/draft"), { method: "PUT", body: { baseRevision: s.baseRevision, data } });
      // A newer edit may have arrived while saving; keep "pending" in that case.
      set({ serverProblems: r.problems, stale: r.stale, publishedRevision: r.publishedRevision, saveState: get().data === data ? "saved" : "pending" });
    } catch (e) {
      set({ saveState: "error" });
      toast.error(getT()("Draft not saved: {reason}", { reason: errorText(e) }));
    }
  }
  function schedule() {
    if (timer) clearTimeout(timer);
    set({ saveState: "pending" });
    timer = setTimeout(() => { timer = null; inflight = save().finally(() => { inflight = null; }); }, SAVE_DELAY);
  }

  return {
    active: false, companyId: null, data: null, baseRevision: 0, publishedRevision: 0, stale: false, serverProblems: [],
    past: [], future: [], selectedId: null, placing: null, snap: 0.25, preview: null, extraAssets: {}, saveState: "idle", busy: false,

    open: async (companyId) => {
      set({ busy: true });
      try {
        const d = await api<DraftResponse>(co(companyId, "/office/draft"));
        set({
          active: true, companyId, data: d.data, baseRevision: d.baseRevision, publishedRevision: d.publishedRevision, stale: d.stale,
          serverProblems: d.problems, extraAssets: d.assets, past: [], future: [], selectedId: null, placing: null, preview: null,
          saveState: d.hasDraft ? "saved" : "idle",
        });
        if (d.hasDraft) toast.ok(getT()("Resumed your saved draft."));
      } catch (e) {
        toast.error(e);
      } finally {
        set({ busy: false });
      }
    },
    close: () => {
      if (timer) { clearTimeout(timer); timer = null; void save(); }
      set({ active: false, selectedId: null, placing: null, preview: null, past: [], future: [] });
    },
    commit: (next, selectId) => {
      const cur = get().data;
      if (!cur) return;
      set((s) => ({ data: next, past: [...s.past, cur].slice(-HISTORY), future: [], ...(selectId !== undefined ? { selectedId: selectId } : {}) }));
      schedule();
    },
    undo: () => {
      const { past, data } = get();
      if (!past.length || !data) return;
      const prev = past[past.length - 1]!;
      set((s) => ({ data: prev, past: s.past.slice(0, -1), future: [data, ...s.future], selectedId: prev.objects.some((o) => o.id === s.selectedId) ? s.selectedId : null }));
      schedule();
    },
    redo: () => {
      const { future, data } = get();
      if (!future.length || !data) return;
      const next = future[0]!;
      set((s) => ({ data: next, future: s.future.slice(1), past: [...s.past, data], selectedId: next.objects.some((o) => o.id === s.selectedId) ? s.selectedId : null }));
      schedule();
    },
    select: (selectedId) => set({ selectedId, placing: null }),
    setPlacing: (placing) => set({ placing, selectedId: null }),
    setSnap: (snap) => set({ snap }),
    setPreview: (preview) => set({ preview }),
    addAssets: (a) => set((s) => ({ extraAssets: { ...s.extraAssets, ...a } })),

    flush: async () => {
      if (timer) { clearTimeout(timer); timer = null; await save(); }
      if (inflight) await inflight;
    },
    publish: async (note) => {
      const s = get();
      if (!s.companyId) return false;
      set({ busy: true });
      try {
        await get().flush();
        if (get().saveState === "error") return false;
        await api(co(s.companyId, "/office/draft/publish"), { method: "POST", body: { expectedRevision: get().publishedRevision, note } });
        set({ active: false, past: [], future: [], selectedId: null, placing: null, saveState: "idle" });
        toast.ok(getT()("Office layout published"));
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.code === "VERSION_CONFLICT") set({ stale: true });
        toast.error(e);
        return false;
      } finally {
        set({ busy: false });
      }
    },
    discard: async () => {
      const s = get();
      if (!s.companyId) return;
      if (timer) { clearTimeout(timer); timer = null; }
      if (inflight) await inflight;
      set({ busy: true });
      try {
        await api(co(s.companyId, "/office/draft"), { method: "DELETE" });
        await get().open(s.companyId);
        toast.ok(getT()("Draft discarded; you are editing the published office again."));
      } catch (e) {
        toast.error(e);
      } finally {
        set({ busy: false });
      }
    },
  };
});
