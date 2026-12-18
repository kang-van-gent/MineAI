"use client";
import Link from "next/link";
import { use, useState } from "react";
import { api, co, fmtTime, money } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import { useMembership, useSession } from "@/lib/session";
import { agentConfig, AgentDrawer, ArchiveAgentDrawer, ToolGrantsDrawer } from "@/components/agent-drawers";
import { TaskDrawer } from "@/components/task-drawers";
import { Badge, Empty, ErrorBox, Json, Section, useAction } from "@/components/ui";
import type { Msg } from "@/lib/i18n";
import { useT } from "@/lib/prefs";

export default function AgentInspector({ params }: { params: Promise<{ id: string }> }) {
  const tr = useT();
  const { id } = use(params);
  const companyId = useSession((s) => s.companyId)!;
  const owner = useMembership()?.role === "OWNER";
  const { data: ag, reload, error } = useCompanyData<any>(`/agents/${id}`);
  const a = useAction();
  const [open, setOpen] = useState<"edit" | "task" | "tools" | "archive" | null>(null);

  if (error) return <ErrorBox error={error} />;
  if (!ag) return <p className="text-sm opacity-70">{tr("Loading…")}</p>;
  const current = ag.versions.find((v: any) => v.id === ag.currentVersionId) ?? ag.versions[0];
  const cfg = agentConfig(ag);
  const cmd = (c: string, done: Msg) => a.run(() => api(co(companyId, `/agents/${id}/${c}`), { method: "POST", body: {} }), tr(done, { name: ag.name })).then(() => reload());
  const drawer = { companyId, onClose: () => setOpen(null), onSaved: () => { setOpen(null); void reload(); } };

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <Section title={<>{ag.name} <span className="font-normal opacity-70">· {tr.any(ag.role)}</span></>} actions={<>{owner && ag.status === "ACTIVE" && <button className="btn btn-primary" onClick={() => setOpen("task")}>{tr("Request a task")}</button>}{owner && ag.status !== "ARCHIVED" && <button className="btn" onClick={() => setOpen("edit")}>{tr("Edit")}</button>}<Link className="btn" href="/employees">{tr("Back")}</Link></>}>
          <div className="flex flex-wrap gap-3 text-sm">
            <span>{tr("Status")} <Badge value={ag.status} /></span>
            <span>{tr("Execution")} <Badge value={ag.executionStatus} /></span>
            <span>{tr("Department")} <b>{tr.any(ag.department?.name) || "—"}</b></span>
            <span>{tr("Runtime")} <b>{tr.any(ag.runtimeProfile?.name) || "—"}</b></span>
            <span>{tr("Config v{version}", { version: current?.version ?? "—" })}</span>
            <span>{tr("Concurrency")} {ag.maxConcurrency}</span>
          </div>
          <p className="mt-2 text-sm">{tr.any(current?.description)}</p>
        </Section>

        <Section title={tr("Recent tasks")}>
          {!ag.recentTasks.length ? <Empty>{tr("No tasks yet.")}</Empty> : (
            <table className="grid-table"><thead><tr><th>{tr("Objective")}</th><th>{tr("Type")}</th><th>{tr("State")}</th><th>{tr("Created")}</th></tr></thead><tbody>
              {ag.recentTasks.map((t: any) => <tr key={t.id}><td><Link className="underline" href={`/operations/${t.id}`}>{t.objective}</Link></td><td className="font-mono text-xs">{t.type}</td><td><Badge value={t.state} /></td><td className="text-xs">{fmtTime(t.createdAt)}</td></tr>)}
            </tbody></table>
          )}
        </Section>

        <Section title={tr("Recent events")}>
          <ul className="max-h-80 space-y-1 overflow-auto text-xs">
            {ag.recentEvents.map((e: any) => <li key={e.id} className="font-mono">#{e.seq} {fmtTime(e.createdAt)} {e.type} {e.payload.to ?? e.payload.executionStatus ?? e.payload.toolKey ?? ""}</li>)}
          </ul>
        </Section>
      </div>

      <div className="space-y-4">
        <Section title={tr("Costs")}>
          <dl className="grid grid-cols-2 gap-1 text-sm">
            <dt>{tr("Known cost")}</dt><dd className="text-right font-bold">{money(ag.usage.knownCostMinor)}</dd>
            <dt>{tr("Attempts")}</dt><dd className="text-right">{ag.usage.attempts}</dd>
            <dt>{tr("Unknown-cost attempts")}</dt><dd className="text-right">{ag.usage.unknownCostAttempts}</dd>
          </dl>
        </Section>

        <Section title={tr("Tool grants")} actions={owner && <button className="btn" onClick={() => setOpen("tools")} aria-label={tr("Edit tool grants")}>{tr("Edit")}</button>}>
          {!ag.toolGrants.length ? <Empty>{tr("No tools granted.")}</Empty> : (
            <ul className="space-y-1 text-sm">{ag.toolGrants.map((g: any) => <li key={g.tool.key}><span className="font-mono">{g.tool.key}</span> <Badge value={g.tool.risk} />{g.tool.approvalClass !== "NONE" && <> <Badge value={g.tool.approvalClass} /></>}</li>)}</ul>
          )}
        </Section>

        <Section title={tr("Prompt")}>
          {current?.prompt ? <p className="max-h-60 overflow-auto text-sm whitespace-pre-wrap">{current.prompt}</p> : <Empty>—</Empty>}
        </Section>

        {owner && (
          <Section title={tr("Lifecycle")}>
            <div className="flex flex-wrap gap-2">
              {ag.status === "ACTIVE" && <button className="btn" disabled={a.pending} onClick={() => cmd("pause", "Paused {name}")}>{tr("Pause")}</button>}
              {(ag.status === "PAUSED" || ag.status === "DRAFT") && <button className="btn btn-primary" disabled={a.pending} onClick={() => cmd("activate", "Activated {name}")}>{tr("Activate")}</button>}
              {ag.status !== "ARCHIVED" && <button className="btn btn-danger" onClick={() => setOpen("archive")}>{tr("Archive…")}</button>}
              {ag.status === "ARCHIVED" && <button className="btn" disabled={a.pending} onClick={() => cmd("restore", "Restored {name}")}>{tr("Restore (as PAUSED)")}</button>}
            </div>
          </Section>
        )}

        <Section title={tr("Config versions")}>
          <ul className="space-y-1 text-xs">{ag.versions.map((v: any) => <li key={v.id}>v{v.version} · {fmtTime(v.createdAt)} · {v.createdBy}</li>)}</ul>
          {current && <details className="mt-2"><summary className="cursor-pointer text-xs">{tr("current config")}</summary><Json value={cfg} /></details>}
        </Section>
      </div>
      {open === "edit" && <AgentDrawer {...drawer} agent={ag} />}
      {open === "task" && <TaskDrawer {...drawer} assigneeAgentId={id} />}
      {open === "tools" && <ToolGrantsDrawer {...drawer} agent={ag} />}
      {open === "archive" && <ArchiveAgentDrawer {...drawer} agent={ag} />}
    </div>
  );
}
