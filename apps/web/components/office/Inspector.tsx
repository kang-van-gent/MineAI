"use client";
import type { DomainEvent } from "@aicos/contracts";
import { ArrowUpRight, Hammer, LocateFixed, Pause, Play, Upload, UserRound, X } from "lucide-react";
import Link from "next/link";
import { useMemo } from "react";
import { api, co, fileUrl, fmtTime } from "@/lib/api";
import { describeEvent } from "@/lib/events";
import { useCompanyData } from "@/lib/hooks";
import { useEnter } from "@/lib/motion";
import { agentBehavior } from "@/lib/office-behavior";
import { ResizeHandle } from "@/components/drawer";
import { Badge, useAction } from "@/components/ui";
import { BehaviorIcon, RENDERER_LABEL } from "./icons";
import { useOfficeUi, type OfficeAgent, type OfficeData } from "./store";
import { occupants } from "./walk";
import { useT } from "@/lib/prefs";
import { useRightPanelWidth } from "@/lib/resize";

function AgentPanel({ office, agent, companyId, events, canEdit, onImport, reload }: {
  office: OfficeData; agent: OfficeAgent; companyId: string; events: DomainEvent[]; canEdit: boolean; onImport: () => void; reload: () => void;
}) {
  const tr = useT();
  const act = useAction();
  const tasks = useCompanyData<{ items: any[] }>(`/tasks?agentId=${agent.id}&limit=5`);
  const characters = useCompanyData<any[]>(canEdit ? "/assets?kind=CHARACTER" : null);
  const taken = useMemo(() => occupants(office), [office]);
  const behavior = agentBehavior(agent, office.company.controlState, events, Date.now());
  const mine = events.filter((e) => (e.payload as Record<string, unknown>).agentId === agent.id || e.aggregateId === agent.id).slice(-8).reverse();
  const charSpec = agent.characterVersionId ? office.assets[agent.characterVersionId]?.spec : null;
  const send = (method: "PUT" | "POST", path: string, body: unknown, done: string) => act.run(async () => { await api(co(companyId, `/agents/${agent.id}${path}`), { method, body }); reload(); }, done);
  const setAvatar = (assetVersionId: string | null) => send("PUT", "/character", { assetVersionId }, tr("Avatar of {name} changed", { name: agent.name }));

  return (
    <div className="space-y-3 text-sm">
      <div className="flex items-start gap-3">
        <div className="flex h-20 w-16 shrink-0 items-end justify-center rounded-lg border-2 border-line bg-sand">
          {charSpec?.renderer === "character2d"
            ? <img src={fileUrl(companyId, charSpec.fileId)} alt="" className="max-h-full max-w-full object-contain" />
            : <span className="flex flex-col items-center pb-1 text-[10px] opacity-60"><UserRound className="size-6" aria-hidden />{tr("generated")}</span>}
        </div>
        <div className="min-w-0">
          <div className="text-lg font-black leading-tight">{agent.name}</div>
          <div className="opacity-80">{tr.any(agent.role)}{agent.department ? ` · ${tr.any(agent.department.name)}` : ""}</div>
          <div className="mt-1 flex flex-wrap gap-1"><Badge value={agent.status} /><Badge value={agent.executionStatus} /></div>
          <div className="mt-1 flex items-center gap-1 text-xs"><BehaviorIcon icon={behavior.icon} className="size-3.5" /><b>{tr("Now:")}</b> {tr.any(behavior.label)}</div>
        </div>
      </div>

      <div>
        <div className="label mb-1">{tr("Workstation")}</div>
        <select className="input" disabled={!canEdit || act.pending} value={agent.workstationId ?? ""} onChange={(e) => send("PUT", "/workstation", { workstationId: e.target.value || null }, tr("Workstation of {name} changed", { name: agent.name }))}>
          <option value="">{tr("— none (stands near the entrance) —")}</option>
          {office.layout.data.workstations.map((w) => {
            const who = taken.get(w.id);
            return <option key={w.id} value={w.id} disabled={!!who && who !== agent.name}>{tr.any(w.label)}{who && who !== agent.name ? ` (${tr("used by {name}", { name: who })})` : ""}</option>;
          })}
        </select>
      </div>

      {canEdit && (
        <div>
          <div className="label mb-1">{tr("Avatar")}</div>
          <div className="flex flex-wrap gap-2">
            <button className="btn btn-primary" onClick={onImport}><Upload className="size-4" aria-hidden /> {tr("Import image…")}</button>
            {agent.characterVersionId && <button className="btn" disabled={act.pending} onClick={() => setAvatar(null)}>{tr("Use generated")}</button>}
          </div>
          {!!characters.data?.length && (
            <select className="input mt-2" value="" onChange={(e) => e.target.value && setAvatar(e.target.value)}>
              <option value="">{tr("Pick from character library…")}</option>
              {characters.data.map((c) => <option key={c.id} value={c.currentVersionId}>{c.name} (v{c.versions[0]?.version})</option>)}
            </select>
          )}
          <p className="mt-1 text-[11px] opacity-70">{tr("Changing the avatar never changes the agent's tasks, memory, role or runtime.")}</p>
        </div>
      )}

      <div>
        <div className="label mb-1">{tr("Tasks ({n} open)", { n: agent.openTasks })}</div>
        <ul className="space-y-1">
          {(tasks.data?.items ?? []).map((t) => (
            <li key={t.id} className="flex items-center justify-between gap-2">
              <Link className="truncate underline" href={`/operations/${t.id}`}>{t.objective}</Link><Badge value={t.state} />
            </li>
          ))}
          {tasks.data && !tasks.data.items.length && <li className="opacity-60">{tr("No tasks yet.")}</li>}
        </ul>
      </div>

      <div>
        <div className="label mb-1">{tr("Recent real events")}</div>
        <ul className="space-y-1 text-xs">
          {mine.map((e) => <li key={e.eventId}><span className="opacity-60">{fmtTime(e.occurredAt).slice(-8)}</span> <b>{e.type}</b> {describeEvent(e)}</li>)}
          {!mine.length && <li className="opacity-60">{tr("Nothing since this page opened.")}</li>}
        </ul>
      </div>
      <div className="flex flex-wrap gap-2">
        <Link className="btn" href={`/employees/${agent.id}`}><ArrowUpRight className="size-4" aria-hidden /> {tr("Open employee")}</Link>
        {canEdit && agent.status === "ACTIVE" && <button className="btn" disabled={act.pending} onClick={() => send("POST", "/pause", {}, tr("Paused {name}", { name: agent.name }))}><Pause className="size-4" aria-hidden /> {tr("Pause")}</button>}
        {canEdit && agent.status === "PAUSED" && <button className="btn" disabled={act.pending} onClick={() => send("POST", "/resume", {}, tr("Resumed {name}", { name: agent.name }))}><Play className="size-4" aria-hidden /> {tr("Resume")}</button>}
      </div>
    </div>
  );
}

function ObjectPanel({ office, objectId }: { office: OfficeData; objectId: string }) {
  const tr = useT();
  const obj = office.layout.data.objects.find((o) => o.id === objectId);
  if (!obj) return <div className="text-sm opacity-70">{tr("This object is no longer in the layout.")}</div>;
  const v = office.assets[obj.assetVersionId];
  const ws = office.layout.data.workstations.filter((w) => w.objectId === obj.id);
  const who = occupants(office);
  return (
    <div className="space-y-2 text-sm">
      <div className="text-lg font-black">{tr.any(obj.label ?? v?.name) || tr("Unknown asset")}</div>
      <div className="opacity-80">{v ? `${tr.any(v.name)} · v${v.version} · ${tr(RENDERER_LABEL[v.spec.renderer])}` : tr("asset version missing")}</div>
      {ws.map((w) => <div key={w.id}><span className="label">{tr("Workstation")}</span> {tr.any(w.label)}: <b>{who.get(w.id) ?? tr("free")}</b></div>)}
      <Link className="btn" href="/assets"><ArrowUpRight className="size-4" aria-hidden /> {tr("Replace art in Asset Studio")}</Link>
      <p className="flex items-center gap-1 text-[11px] opacity-70"><Hammer className="size-3" aria-hidden /> {tr("Move, rotate or delete it in Build mode (owner).")}</p>
    </div>
  );
}

export function Inspector(props: { office: OfficeData; companyId: string; events: DomainEvent[]; canEdit: boolean; onImport: (agent: OfficeAgent) => void; reload: () => void }) {
  const selected = useOfficeUi((s) => s.selected);
  if (!selected) return null;
  return <Drawer key={`${selected.type}:${selected.id}`} {...props} />;
}

function Drawer(props: { office: OfficeData; companyId: string; events: DomainEvent[]; canEdit: boolean; onImport: (agent: OfficeAgent) => void; reload: () => void }) {
  const tr = useT();
  const { selected, select, focusOn } = useOfficeUi();
  const ref = useEnter<HTMLElement>({ x: 48, duration: 0.4, ease: "power3.out" });
  // Leave part of the office visible however wide it is dragged.
  const { width, handle } = useRightPanelWidth("inspector", 320, 280, () => Math.max(280, window.innerWidth * 0.6));
  if (!selected) return null;
  const agent = selected.type === "agent" ? props.office.agents.find((a) => a.id === selected.id) : null;
  return (
    <aside ref={ref} style={{ width }} className="card absolute top-3 right-3 bottom-3 z-40 max-w-[calc(100%-1.5rem)] overflow-hidden" aria-label={tr("Inspector")}>
      <ResizeHandle handle={handle} />
      <div className="h-full overflow-auto p-3 sm:pl-4">
      <div className="mb-2 flex items-center justify-between">
        <span className="label">{selected.type === "agent" ? tr("Agent") : tr("Object")}</span>
        <div className="flex gap-1">
          {agent && <button className="btn" onClick={() => {
            const o = props.office.layout.data;
            const ws = agent.workstationId && o.workstations.find((w) => w.id === agent.workstationId);
            const obj = ws && o.objects.find((x) => x.id === ws.objectId);
            const p = obj ? obj.position : o.spawn.position;
            focusOn(p[0], p[2]);
          }}><LocateFixed className="size-4" aria-hidden /> {tr("Focus")}</button>}
          <button className="btn btn-icon" onClick={() => select(null)} aria-label={tr("Close inspector")}><X className="size-4" /></button>
        </div>
      </div>
      {agent ? <AgentPanel {...props} agent={agent} onImport={() => props.onImport(agent)} /> : selected.type === "object" ? <ObjectPanel office={props.office} objectId={selected.id} /> : <div className="text-sm opacity-70">{tr("No longer in the office.")}</div>}
      </div>
    </aside>
  );
}
