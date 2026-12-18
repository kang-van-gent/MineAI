"use client";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, co, fmtTime } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import type { Msg } from "@/lib/i18n";
import { useMembership, useSession } from "@/lib/session";
import { TaskDrawer } from "@/components/task-drawers";
import { Badge, Empty, ErrorBox, Section, useAction } from "@/components/ui";
import { useT } from "@/lib/prefs";

const COLUMNS: { title: Msg; states: string[] }[] = [
  { title: "Waiting", states: ["CREATED", "BLOCKED_DEPENDENCY", "WAITING_APPROVAL", "WAITING_HUMAN", "WAITING_QUOTA", "WAITING_RUNTIME"] },
  { title: "Queued", states: ["QUEUED"] },
  { title: "Running", states: ["RUNNING", "CANCEL_REQUESTED"] },
  { title: "Done", states: ["SUCCEEDED"] },
  { title: "Failed / cancelled", states: ["FAILED", "CANCELLED"] },
];

export default function OperationsPage() {
  const tr = useT();
  const companyId = useSession((s) => s.companyId)!;
  const owner = useMembership()?.role === "OWNER";
  const tasks = useCompanyData<{ items: any[] }>("/tasks?limit=200");
  const agents = useCompanyData<any[]>("/agents");
  const schedules = useCompanyData<any[]>("/schedules");
  const a = useAction();
  const [creating, setCreating] = useState(false);
  const name = (id: string | null) => agents.data?.find((x) => x.id === id)?.name ?? (id ? "?" : tr("Owner"));

  return (
    <div className="space-y-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-base font-black">{tr("Tasks")}</h2>
        {owner && <button className="btn btn-primary" onClick={() => setCreating(true)}><Plus className="size-4" aria-hidden /> {tr("Create task")}</button>}
      </div>
      <ErrorBox error={tasks.error} />
      <div className="grid gap-3 lg:grid-cols-5">
        {COLUMNS.map((c) => {
          const items = (tasks.data?.items ?? []).filter((t) => c.states.includes(t.state));
          return (
            <section key={c.title} className="card p-3" aria-label={tr(c.title)}>
              <h2 className="mb-2 text-sm font-black">{tr(c.title)} <span className="opacity-60">({items.length})</span></h2>
              <ul className="max-h-[50vh] space-y-2 overflow-auto">
                {items.map((t) => (
                  <li key={t.id} className="rounded-lg border-2 border-ink/40 bg-field p-2 text-xs">
                    <Link href={`/operations/${t.id}`} className="block font-bold underline">{t.objective}</Link>
                    <div className="mt-1 flex flex-wrap items-center gap-1"><Badge value={t.state} /><span className="font-mono">{t.type}</span></div>
                    <div className="mt-1 opacity-70">{name(t.assigneeAgentId)} · p{t.priority} · {fmtTime(t.createdAt)}</div>
                    {t.errorCode && <div className="mt-1 text-alert" title={t.errorCode}>{tr.error(t.errorCode) ?? t.errorCode}</div>}
                  </li>
                ))}
                {!items.length && <Empty>—</Empty>}
              </ul>
            </section>
          );
        })}
      </div>

      <Section title={tr("Schedules")}>
        {!schedules.data?.length ? <Empty>{tr("No schedules.")}</Empty> : (
          <table className="grid-table"><thead><tr><th>{tr("Name")}</th><th>{tr("Cron")}</th><th>{tr("TZ")}</th><th>{tr("Missed runs")}</th><th>{tr("Next run")}</th><th>{tr("Last run")}</th><th>{tr("Enabled")}</th></tr></thead><tbody>
            {schedules.data.map((s) => (
              <tr key={s.id}>
                <td>{tr.any(s.name)}</td><td className="font-mono">{s.cron}</td><td>{s.timezone}</td><td>{tr.code(s.catchupPolicy)}</td><td>{fmtTime(s.nextRunAt)}</td><td>{fmtTime(s.lastRunAt)}</td>
                <td>{owner ? <button className="btn" disabled={a.pending} onClick={() => a.run(() => api(co(companyId, `/schedules/${s.id}/${s.enabled ? "disable" : "enable"}`), { method: "POST", body: {} }), tr(s.enabled ? "Disabled {name}" : "Enabled {name}", { name: tr.any(s.name) })).then(() => schedules.reload())}>{s.enabled ? tr("Disable") : tr("Enable")}</button> : s.enabled ? tr("yes") : tr("no")}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </Section>
      {creating && <TaskDrawer companyId={companyId} onClose={() => setCreating(false)} onSaved={() => { setCreating(false); void tasks.reload(); }} />}
    </div>
  );
}
