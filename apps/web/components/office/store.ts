"use client";
import { create } from "zustand";

export type Selection = { type: "agent"; id: string } | { type: "object"; id: string } | null;

interface OfficeUi {
  selected: Selection;
  yawStep: number;
  focus: { x: number; z: number; n: number } | null;
  resetN: number;
  zoomN: { dir: 1 | -1; n: number } | null;
  reducedMotion: boolean;
  select: (s: Selection) => void;
  rotate: (dir: 1 | -1) => void;
  focusOn: (x: number, z: number) => void;
  reset: () => void;
  zoom: (dir: 1 | -1) => void;
  setReducedMotion: (v: boolean) => void;
}

export const useOfficeUi = create<OfficeUi>((set) => ({
  selected: null,
  yawStep: 0,
  focus: null,
  resetN: 0,
  zoomN: null,
  reducedMotion: typeof window !== "undefined" && window.matchMedia?.("(prefers-reduced-motion: reduce)").matches,
  select: (selected) => set({ selected }),
  rotate: (dir) => set((s) => ({ yawStep: (s.yawStep + dir + 4) % 4 })),
  focusOn: (x, z) => set((s) => ({ focus: { x, z, n: (s.focus?.n ?? 0) + 1 } })),
  reset: () => set((s) => ({ resetN: s.resetN + 1, yawStep: 0, focus: null })),
  zoom: (dir) => set((s) => ({ zoomN: { dir, n: (s.zoomN?.n ?? 0) + 1 } })),
  setReducedMotion: (reducedMotion) => set({ reducedMotion }),
}));

export interface OfficeAgent {
  id: string;
  name: string;
  role: string;
  status: string;
  executionStatus: string;
  workstationId: string | null;
  characterVersionId: string | null;
  version: number;
  department: { id: string; name: string } | null;
  openTasks: number;
}

export interface OfficeAssetVersion {
  versionId: string;
  assetId: string;
  key: string;
  name: string;
  kind: string;
  version: number;
  spec: import("@aicos/contracts").AssetSpec;
}

export interface OfficeData {
  layout: { id: string; name: string; revision: number; data: import("@aicos/contracts").LayoutData };
  assets: Record<string, OfficeAssetVersion>;
  agents: OfficeAgent[];
  company: { controlState: string; controlReason: string | null; isDemo: boolean };
}
