"use client";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, co } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import { useMembership, useSession } from "@/lib/session";
import { AgentDrawer, EditAgentDrawer } from "@/components/agent-drawers";
import { Badge, Empty, ErrorBox, Section, useAction } from "@/components/ui";
import type { Msg } from "@/lib/i18n";
import { useT } from "@/lib/prefs";

export default function EmployeesPage() {
  const tr = useT();
  const companyId = useSession((s) => s.companyId)!;
  const owner = useMembership()?.role === "OWNER";
  const [showArchived, setShowArchived] = useState(false);
  const agents = useCompanyData<any[]>(`/agents?includeArchived=${showArchived}`);
  const a = useAction();
  const [open, setOpen] = useState<"create" | { id: string } | null>(null);

  const cmd = (ag: any, c: string, done: Msg) => a.run(() => api(co(companyId, `/agents/${ag.id}/${c}`), { method: "POST", body: {} }), tr(done, { name: ag.name })).then(() => agents.reload());
  const saved = () => { setOpen(null); void agents.reload(); };

  return (
    <div className="space-y-4">
      <Section title={tr("Employees")} actions={<><label className="flex items-center gap-1 text-sm"><input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> {tr("show archived")}</label>{owner && <button className="btn btn-primary" onClick={() => setOpen("create")}><Plus className="size-4" aria-hidden /> {tr("Create agent")}</button>}</>}>
        <ErrorBox error={agents.error} />
        {!agents.data?.length ? <Empty>{tr("No agents.")}</Empty> : (
          <table className="grid-table">
            <thead><tr><th>{tr("Name")}</th><th>{tr("Role")}</th><th>{tr("Department")}</th><th>{tr("Status")}</th><th>{tr("Execution")}</th><th>{tr("Open tasks")}</th><th>{tr("Runtime")}</th><th>{tr("Tools")}</th><th /></tr></thead>
            <tbody>
              {agents.data.map((ag) => (
                <tr key={ag.id}>
                  <td><Link className="font-bold underline" href={`/employees/${ag.id}`}>{ag.name}</Link></td>
                  <td>{tr.any(ag.role)}</td>
                  <td>{tr.any(ag.department?.name) || "—"}</td>
                  <td><Badge value={ag.status} /></td>
                  <td><Badge value={ag.executionStatus} /></td>
                  <td>{ag.openTasks}</td>
                  <td className="text-xs">{tr.any(ag.runtimeProfile?.name) || "—"} {ag.runtimeProfile && <Badge value={ag.runtimeProfile.capabilityStatus} />}</td>
                  <td className="text-xs">{ag.tools.join(", ") || "—"}</td>
                  <td className="whitespace-nowrap">
                    {owner && ag.status === "ACTIVE" && <button className="btn" disabled={a.pending} onClick={() => cmd(ag, "pause", "Paused {name}")}>{tr("Pause")}</button>}
                    {owner && (ag.status === "PAUSED" || ag.status === "DRAFT") && <button className="btn btn-primary" disabled={a.pending} onClick={() => cmd(ag, "activate", "Activated {name}")}>{tr("Activate")}</button>}
                    {owner && ag.status === "ARCHIVED" && <button className="btn" disabled={a.pending} onClick={() => cmd(ag, "restore", "Restored {name}")}>{tr("Restore")}</button>}
                    {owner && ag.status !== "ARCHIVED" && <button className="btn ml-1" onClick={() => setOpen({ id: ag.id })} aria-label={tr("Edit {name}", { name: ag.name })}>{tr("Edit")}</button>}
                    {owner && ag.status !== "ARCHIVED" && <button className="btn ml-1" disabled={a.pending} onClick={() => cmd(ag, "duplicate", "Duplicated {name}")}>{tr("Duplicate")}</button>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Section>

      {open === "create" && <AgentDrawer companyId={companyId} onClose={() => setOpen(null)} onSaved={saved} />}
      {open && open !== "create" && <EditAgentDrawer companyId={companyId} agentId={open.id} onClose={() => setOpen(null)} onSaved={saved} />}
    </div>
  );
}
