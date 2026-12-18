"use client";
import { useState } from "react";
import { api, co } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import { useT } from "@/lib/prefs";
import { Drawer } from "./drawer";
import { Badge, ErrorBox, Field, useAction } from "./ui";

/** Configuration of an agent's current version, as the API takes it back. */
export function agentConfig(ag: any) {
  const v = ag.versions.find((x: any) => x.id === ag.currentVersionId) ?? ag.versions[0];
  return v ? { description: v.description, prompt: v.prompt, goals: v.goals, kpis: v.kpis, modelPreference: v.modelPreference, memoryScope: v.memoryScope, maxTurns: v.maxTurns, timeoutMs: v.timeoutMs, perTaskCapMinor: v.perTaskCapMinor } : null;
}

/** Create an employee, or edit `agent` (the full record from GET /agents/:id). */
export function AgentDrawer({ companyId, agent, onClose, onSaved }: { companyId: string; agent?: any; onClose: () => void; onSaved: () => void }) {
  const tr = useT();
  const agents = useCompanyData<any[]>("/agents", { live: false });
  const depts = useCompanyData<any[]>("/departments", { live: false });
  const profiles = useCompanyData<any[]>("/runtime-profiles", { live: false });
  const a = useAction();
  // The record as it was when the form opened: saving over someone else's newer change is refused by the server.
  const [start] = useState(() => {
    const config = agent ? agentConfig(agent) : null;
    return {
      version: agent?.version, config,
      form: {
        name: agent?.name ?? "", role: agent?.role ?? "", departmentId: agent?.departmentId ?? "", managerAgentId: agent?.managerAgentId ?? "", runtimeProfileId: agent?.runtimeProfileId ?? "",
        description: config?.description ?? "", prompt: config?.prompt ?? "",
      },
    };
  });
  const [f, setF] = useState(start.form);
  const configChanged = f.prompt !== start.form.prompt || f.description !== start.form.description;

  const save = async () => {
    const fields = { name: f.name, role: f.role, departmentId: f.departmentId || null, managerAgentId: f.managerAgentId || null, runtimeProfileId: f.runtimeProfileId || null };
    const text = { prompt: f.prompt, description: f.description };
    const r = agent
      ? await a.run(() => api(co(companyId, `/agents/${agent.id}`), { method: "PATCH", body: { version: start.version, ...fields, ...(configChanged ? { config: { ...start.config, ...text } } : {}) } }), tr("Saved {name}", { name: f.name }))
      : await a.run(() => api(co(companyId, "/agents"), { method: "POST", body: { ...fields, config: text } }), tr("Created {name} as a draft", { name: f.name }));
    if (r) onSaved();
  };

  return (
    <Drawer
      title={agent ? tr("Edit {name}", { name: agent.name }) : tr("Create agent")}
      intro={agent ? tr("A changed prompt or description is saved as a new version. Running work keeps the version it started with.") : tr("New agents start as DRAFT and must pass validation (probed runtime, policy-allowed tools) before activation. No redeploy needed.")}
      submit={{ label: agent ? tr("Save") : tr("Create draft"), onSubmit: save, pending: a.pending }} error={a.error} onClose={onClose}
    >
      <div className="grid gap-3 @lg:grid-cols-2">
        <Field label={tr("Name")}><input className="input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label={tr("Position / role")}><input className="input" required value={f.role} onChange={(e) => setF({ ...f, role: e.target.value })} /></Field>
        <Field label={tr("Department")}>
          <select className="input" value={f.departmentId} onChange={(e) => setF({ ...f, departmentId: e.target.value })}><option value="">—</option>{depts.data?.map((d) => <option key={d.id} value={d.id}>{tr.any(d.name)}</option>)}</select>
        </Field>
        <Field label={tr("Manager")}>
          <select className="input" value={f.managerAgentId} onChange={(e) => setF({ ...f, managerAgentId: e.target.value })}><option value="">—</option>{agents.data?.filter((x) => x.id !== agent?.id).map((x) => <option key={x.id} value={x.id}>{x.name} ({tr.any(x.role)})</option>)}</select>
        </Field>
        <Field label={tr("Runtime profile")}>
          <select className="input" value={f.runtimeProfileId} onChange={(e) => setF({ ...f, runtimeProfileId: e.target.value })}><option value="">—</option>{profiles.data?.map((p) => <option key={p.id} value={p.id}>{tr.any(p.name)} [{tr.code(p.capabilityStatus)}]</option>)}</select>
        </Field>
        <Field label={tr("Description")}><input className="input" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
      </div>
      <Field label={tr("Prompt")}><textarea className="input h-64" value={f.prompt} onChange={(e) => setF({ ...f, prompt: e.target.value })} /></Field>
    </Drawer>
  );
}

/** Loads the full record first: the list does not carry the prompt. */
export function EditAgentDrawer({ companyId, agentId, onClose, onSaved }: { companyId: string; agentId: string; onClose: () => void; onSaved: () => void }) {
  const tr = useT();
  const { data, error } = useCompanyData<any>(`/agents/${agentId}`, { live: false });
  if (data) return <AgentDrawer companyId={companyId} agent={data} onClose={onClose} onSaved={onSaved} />;
  return <Drawer title={tr("Edit employee")} onClose={onClose}>{error ? <ErrorBox error={error} /> : <p className="text-sm opacity-70">{tr("Loading…")}</p>}</Drawer>;
}

export function ArchiveAgentDrawer({ companyId, agent, onClose, onSaved }: { companyId: string; agent: any; onClose: () => void; onSaved: () => void }) {
  const tr = useT();
  const a = useAction();
  const archive = async () => {
    if (await a.run(() => api(co(companyId, `/agents/${agent.id}/archive`), { method: "POST", body: { inFlight: "CANCEL" } }), tr("Archived {name}", { name: agent.name }))) onSaved();
  };
  return (
    <Drawer title={tr("Archive {name}?", { name: agent.name })} submit={{ label: tr("Archive"), onSubmit: archive, pending: a.pending, danger: true }} error={a.error} onClose={onClose}>
      <p className="text-sm">{tr("This blocks new work and cancels tasks that have not started. Running attempts are asked to cancel. History is kept, and you can restore the employee later.")}</p>
    </Drawer>
  );
}

export function ToolGrantsDrawer({ companyId, agent, onClose, onSaved }: { companyId: string; agent: any; onClose: () => void; onSaved: () => void }) {
  const tr = useT();
  const tools = useCompanyData<any[]>("/tools", { live: false });
  const a = useAction();
  const [grants, setGrants] = useState<string[]>(() => agent.toolGrants.map((g: any) => g.tool.key));
  const save = async () => {
    if (await a.run(() => api(co(companyId, `/agents/${agent.id}/tool-grants`), { method: "PUT", body: { grants: grants.map((toolKey) => ({ toolKey })) } }), tr("Tool grants saved"))) onSaved();
  };
  return (
    <Drawer title={tr("Tools for {name}", { name: agent.name })} submit={{ label: tr("Save grants"), onSubmit: save, pending: a.pending, disabled: !tools.data }} error={a.error} onClose={onClose}>
      <ErrorBox error={tools.error} />
      {tools.data?.map((t) => (
        <label key={t.id} className="flex items-start gap-2 text-sm">
          <input type="checkbox" className="mt-1" disabled={t.approvalClass === "FORBIDDEN"} checked={grants.includes(t.key)} onChange={(e) => setGrants(e.target.checked ? [...grants, t.key] : grants.filter((g) => g !== t.key))} />
          <span><span className="font-mono">{t.key}</span> <Badge value={t.risk} />{t.approvalClass !== "NONE" && <> <Badge value={t.approvalClass} /></>}<span className="block text-xs opacity-70">{tr.any(t.description)}</span></span>
        </label>
      ))}
    </Drawer>
  );
}
