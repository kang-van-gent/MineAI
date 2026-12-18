"use client";
import { Hammer, LocateFixed, RotateCcw, RotateCw, ZoomIn, ZoomOut } from "lucide-react";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { AvatarImport } from "@/components/office/AvatarImport";
import { BubbleLayer } from "@/components/office/BubbleLayer";
import { BuildMode } from "@/components/office/BuildPanel";
import { useBuilder } from "@/components/office/builder";
import { Inspector } from "@/components/office/Inspector";
import { useOfficeUi, type OfficeAgent, type OfficeData } from "@/components/office/store";
import { ErrorBox } from "@/components/ui";
import { useCompanyData } from "@/lib/hooks";
import { useLive } from "@/lib/live";
import { setReducedMotionFlag, useEnter } from "@/lib/motion";
import { useMembership, useSession } from "@/lib/session";
import { useT } from "@/lib/prefs";

function OfficeLoading() {
  const tr = useT();
  return <div className="p-6 text-sm text-white/80">{tr("Loading office…")}</div>;
}

// WebGL only runs in the browser.
const OfficeScene = dynamic(() => import("@/components/office/OfficeScene"), { ssr: false, loading: OfficeLoading });

export default function LiveOfficePage() {
  const tr = useT();
  const companyId = useSession((s) => s.companyId)!;
  const role = useMembership()?.role;
  const { data, error, reload } = useCompanyData<OfficeData>("/office");
  const events = useLive((s) => s.events);
  const ui = useOfficeUi();
  const building = useBuilder((s) => s.active);
  const openBuilder = useBuilder((s) => s.open);
  const builderBusy = useBuilder((s) => s.busy);
  const [importFor, setImportFor] = useState<OfficeAgent | null>(null);
  const canEdit = role === "OWNER";
  const toolbar = useEnter<HTMLDivElement>({ y: 30, duration: 0.5, delay: 0.15 });
  const info = useEnter<HTMLDivElement>({ x: -20, duration: 0.4 }, [!!data]);

  useEffect(() => { setReducedMotionFlag(ui.reducedMotion); }, [ui.reducedMotion]);
  // Leaving the page leaves build mode; the draft stays saved on the server.
  useEffect(() => () => { if (useBuilder.getState().active) useBuilder.getState().close(); }, []);
  // A different company never sees another company's draft.
  useEffect(() => { if (useBuilder.getState().active && useBuilder.getState().companyId !== companyId) useBuilder.getState().close(); }, [companyId]);

  const enterBuild = async () => {
    ui.select(null);
    await openBuilder(companyId);
  };

  return (
    <div className="relative flex min-h-[560px] flex-1 flex-col">
      <ErrorBox error={error} />
      <div className="office-stage relative min-h-[560px] flex-1 overflow-hidden rounded-2xl border-2 border-line" data-build-mode={building || undefined}>
        {data && <OfficeScene office={data} companyId={companyId} events={events} />}
        <div className="office-vignette pointer-events-none absolute inset-0" />
        {data && <BubbleLayer />}
        {data && !building && (
          <div ref={info} className="pointer-events-none absolute top-3 left-3 z-30 max-w-[46%] rounded-lg bg-paper/85 px-2 py-1 text-xs shadow-[2px_2px_0_var(--color-shadow)]" data-layout-revision={data.layout.revision}>
            <b>{tr.any(data.layout.name)}</b> · {tr("rev {n}", { n: data.layout.revision })} · {tr("{n} agents", { n: data.agents.length })}
            <div className="opacity-75">{tr("Bubbles show real business state. Idle sway is decorative only.")}</div>
          </div>
        )}
        <div ref={toolbar} className="absolute bottom-3 left-1/2 z-30 flex -translate-x-1/2 flex-wrap items-center gap-1 rounded-xl bg-paper/90 p-1.5 shadow-[2px_2px_0_var(--color-shadow)]" role="toolbar" aria-label={tr("Camera")}>
          <button className="btn btn-icon" onClick={() => ui.rotate(-1)} aria-label={tr("Rotate left")} title={tr("Rotate left")}><RotateCcw className="size-4" /></button>
          <button className="btn btn-icon" onClick={() => ui.rotate(1)} aria-label={tr("Rotate right")} title={tr("Rotate right")}><RotateCw className="size-4" /></button>
          <button className="btn btn-icon" onClick={() => ui.zoom(-1)} aria-label={tr("Zoom out")} title={tr("Zoom out")}><ZoomOut className="size-4" /></button>
          <button className="btn btn-icon" onClick={() => ui.zoom(1)} aria-label={tr("Zoom in")} title={tr("Zoom in")}><ZoomIn className="size-4" /></button>
          <button className="btn" onClick={() => ui.reset()}><LocateFixed className="size-4" aria-hidden /> {tr("Reset view")}</button>
          {canEdit && !building && (
            <button className="btn btn-primary" onClick={enterBuild} disabled={!data || builderBusy} title={tr("Edit the office layout as a draft")}>
              <Hammer className="size-4" aria-hidden /> {tr("Build")}
            </button>
          )}
          <label className="flex items-center gap-1 px-1 text-xs"><input type="checkbox" checked={ui.reducedMotion} onChange={(e) => ui.setReducedMotion(e.target.checked)} /> {tr("Reduce motion")}</label>
        </div>
        {data && building && <BuildMode office={data} companyId={companyId} onDone={() => void reload()} />}
        {data && !building && <Inspector office={data} companyId={companyId} events={events} canEdit={canEdit} onImport={setImportFor} reload={reload} />}
      </div>
      {importFor && (
        <AvatarImport companyId={companyId} agent={importFor} onClose={() => setImportFor(null)} onSaved={() => { setImportFor(null); void reload(); }} />
      )}
    </div>
  );
}
