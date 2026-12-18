"use client";
import { Plus } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { api, co } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import { useMembership, useSession } from "@/lib/session";
import { Drawer } from "@/components/drawer";
import { Badge, ErrorBox, Field, Section, useAction } from "@/components/ui";
import { useT } from "@/lib/prefs";

function Tree({ agents, parent, depth = 0 }: { agents: any[]; parent: string | null; depth?: number }) {
  const tr = useT();
  const children = agents.filter((a) => (a.managerAgentId ?? null) === parent);
  if (!children.length) return null;
  return (
    <ul className={depth ? "ml-5 border-l-2 border-dashed border-ink/30 pl-3" : ""}>
      {children.map((a) => (
        <li key={a.id} className="py-0.5 text-sm">
          <Link className="font-bold underline" href={`/employees/${a.id}`}>{a.name}</Link> · {tr.any(a.role)} <span className="opacity-60">({a.department ? tr.any(a.department.name) : tr("no dept")})</span> <Badge value={a.executionStatus} />
          <Tree agents={agents} parent={a.id} depth={depth + 1} />
        </li>
      ))}
    </ul>
  );
}

function DepartmentDrawer({ companyId, dept, depts, agents, onClose, onSaved }: { companyId: string; dept?: any; depts: any[]; agents: any[]; onClose: () => void; onSaved: () => void }) {
  const tr = useT();
  const a = useAction();
  const [f, setF] = useState({ name: dept?.name ?? "", parentId: dept?.parentId ?? "", leadAgentId: dept?.leadAgentId ?? "" });
  const members = dept ? agents.filter((x) => x.departmentId === dept.id || x.id === dept.leadAgentId) : agents;
  const save = async () => {
    const body = { name: f.name, parentId: f.parentId || null, leadAgentId: f.leadAgentId || null };
    const r = dept
      ? await a.run(() => api(co(companyId, `/departments/${dept.id}`), { method: "PATCH", body }), tr("Saved {name}", { name: tr.any(f.name) }))
      : await a.run(() => api(co(companyId, "/departments"), { method: "POST", body }), tr("Added {name}", { name: f.name }));
    if (r) onSaved();
  };
  return (
    <Drawer title={dept ? tr("Edit {name}", { name: tr.any(dept.name) }) : tr("Add department")} submit={{ label: dept ? tr("Save") : tr("Add"), onSubmit: save, pending: a.pending }} error={a.error} onClose={onClose}>
      <Field label={tr("Name")}><input className="input" required maxLength={120} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <div className="grid gap-3 @lg:grid-cols-2">
        <Field label={tr("Parent")}><select className="input" value={f.parentId} onChange={(e) => setF({ ...f, parentId: e.target.value })}><option value="">—</option>{depts.filter((d) => d.id !== dept?.id).map((d) => <option key={d.id} value={d.id}>{tr.any(d.name)}</option>)}</select></Field>
        <Field label={tr("Lead")}><select className="input" value={f.leadAgentId} onChange={(e) => setF({ ...f, leadAgentId: e.target.value })}><option value="">—</option>{members.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}</select></Field>
      </div>
    </Drawer>
  );
}

export default function OrganizationPage() {
  const tr = useT();
  const companyId = useSession((s) => s.companyId)!;
  const owner = useMembership()?.role === "OWNER";
  const depts = useCompanyData<any[]>("/departments");
  const agents = useCompanyData<any[]>("/agents");
  const [open, setOpen] = useState<"add" | { dept: any } | null>(null);
  const ids = new Set((agents.data ?? []).map((x) => x.id));

  return (
    <div className="grid gap-4 xl:grid-cols-2">
      <Section title={tr("Org chart (reporting lines)")}>
        {/* Agents whose manager is missing/archived are shown as roots. */}
        {agents.data && <Tree agents={agents.data.map((x) => ({ ...x, managerAgentId: x.managerAgentId && ids.has(x.managerAgentId) ? x.managerAgentId : null }))} parent={null} />}
      </Section>
      <div className="space-y-4">
        <Section title={tr("Departments")} actions={owner && <button className="btn btn-primary" onClick={() => setOpen("add")}><Plus className="size-4" aria-hidden /> {tr("Add department")}</button>}>
          <ErrorBox error={depts.error} />
          <table className="grid-table">
            <thead><tr><th>{tr("Name")}</th><th>{tr("Parent")}</th><th>{tr("Lead")}</th><th>{tr("Members")}</th><th /></tr></thead>
            <tbody>
              {depts.data?.map((d) => (
                <tr key={d.id}>
                  <td className="font-bold">{tr.any(d.name)}</td>
                  <td>{tr.any(depts.data?.find((p) => p.id === d.parentId)?.name) || "—"}</td>
                  <td>{agents.data?.find((x) => x.id === d.leadAgentId)?.name ?? "—"}</td>
                  <td>{d._count.agents}</td>
                  <td className="text-right">{owner && <button className="btn" onClick={() => setOpen({ dept: d })} aria-label={tr("Edit {name}", { name: tr.any(d.name) })}>{tr("Edit")}</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Section>
      </div>
      {open && <DepartmentDrawer companyId={companyId} dept={open === "add" ? undefined : open.dept} depts={depts.data ?? []} agents={agents.data ?? []} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); void depts.reload(); }} />}
    </div>
  );
}
