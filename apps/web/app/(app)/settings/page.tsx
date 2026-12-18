"use client";
import { useState } from "react";
import { api, co, fmtTime } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import { useMembership, useSession } from "@/lib/session";
import { Drawer } from "@/components/drawer";
import { ReasonDrawer } from "@/components/task-drawers";
import { Badge, ErrorBox, Field, Json, Section, useAction } from "@/components/ui";
import { useT } from "@/lib/prefs";

function PolicyDrawer({ companyId, config, onClose, onSaved }: { companyId: string; config: unknown; onClose: () => void; onSaved: () => void }) {
  const tr = useT();
  const a = useAction();
  const [text, setText] = useState(() => JSON.stringify(config, null, 2));
  const [note, setNote] = useState("");
  const save = async () => {
    const r = await a.run(async () => {
      let next: unknown;
      try { next = JSON.parse(text); } catch { throw new Error(tr("The policy is not valid JSON. Check commas, quotes and brackets.")); }
      return api(co(companyId, "/policy"), { method: "POST", body: { config: next, note } });
    }, tr("New policy version published"));
    if (r) onSaved();
  };
  return (
    <Drawer title={tr("Edit policy")} intro={tr("Every save is a new version that applies at once. Earlier versions are kept.")} submit={{ label: tr("Publish new version"), onSubmit: save, pending: a.pending }} error={a.error} onClose={onClose}>
      <Field label={tr("Policy JSON")}><textarea className="input h-[55vh] font-mono !text-xs" spellCheck={false} value={text} onChange={(e) => setText(e.target.value)} /></Field>
      <Field label={tr("Change note")}><input className="input" value={note} onChange={(e) => setNote(e.target.value)} /></Field>
    </Drawer>
  );
}

export default function SettingsPage() {
  const tr = useT();
  const companyId = useSession((s) => s.companyId)!;
  const owner = useMembership()?.role === "OWNER";
  const overview = useCompanyData<any>("/overview");
  const policy = useCompanyData<any>("/policy");
  const [actionFilter, setActionFilter] = useState("");
  const audit = useCompanyData<any>(`/audit?limit=100${actionFilter ? `&action=${encodeURIComponent(actionFilter)}` : ""}`);
  const a = useAction();
  const [open, setOpen] = useState<"control" | "policy" | null>(null);
  const state = overview.data?.company.controlState;
  const control = async (reason: string) => {
    const stop = state === "RUNNING";
    if (!(await a.run(() => api(co(companyId, stop ? "/control/stop" : "/control/resume"), { method: "POST", body: { reason } }), stop ? tr("Emergency stop requested") : tr("Work resumed")))) return;
    setOpen(null);
    void overview.reload();
  };

  return (
    <div className="space-y-4">
      <Section title={tr("Emergency stop")}>
        <p className="mb-2 text-sm">{tr("State:")} <Badge value={state ?? "…"} /> {overview.data?.company.controlReason && <span className="opacity-70">— {overview.data.company.controlReason}</span>}</p>
        <p className="mb-3 text-xs opacity-70">{tr("Stop blocks all new dispatch and tool calls server-side and asks running attempts to cancel. Costs already incurred stay recorded. Resume is always a manual owner action with a reason.")}</p>
        <ErrorBox error={overview.error} />
        {owner && state && (state === "RUNNING"
          ? <button className="btn btn-danger" onClick={() => setOpen("control")}>{tr("STOP ALL WORK")}…</button>
          : <button className="btn btn-primary" onClick={() => setOpen("control")}>{tr("Resume work…")}</button>)}
      </Section>

      <Section title={tr("Business policy (active v{version})", { version: policy.data?.active.version ?? "…" })} actions={owner && policy.data && <button className="btn" onClick={() => setOpen("policy")}>{tr("Edit policy")}</button>}>
        <p className="mb-2 text-xs opacity-70">{tr("Enforced by the server, not by prompts. Every change is a new immutable version. Agents (including the CEO) can propose but never enact changes. Constitution flags cannot be switched off.")}</p>
        <ErrorBox error={policy.error} />
        {policy.data && <Json value={policy.data.active.config} />}
        <ul className="mt-3 text-xs">{policy.data?.versions.map((v: any) => <li key={v.id}>v{v.version} · {fmtTime(v.createdAt)} · {tr.any(v.note)}</li>)}</ul>
      </Section>

      <Section title={tr("Audit log (append-only)")} actions={<input className="input w-48" placeholder={tr("action prefix")} value={actionFilter} onChange={(e) => setActionFilter(e.target.value)} aria-label={tr("Action filter")} />}>
        <table className="grid-table"><thead><tr><th>{tr("Time")}</th><th>{tr("Actor")}</th><th>{tr("Action")}</th><th>{tr("Target")}</th><th>{tr("Outcome")}</th><th>{tr("Correlation")}</th></tr></thead><tbody>
          {audit.data?.items.map((r: any) => (
            <tr key={r.id}><td className="text-xs">{fmtTime(r.createdAt)}</td><td className="text-xs">{r.actorType}:{r.actorId.slice(0, 12)}</td><td className="font-mono text-xs">{r.action}</td><td className="text-xs">{r.targetType} {r.targetId?.slice(0, 8)}</td><td><Badge value={r.outcome === "SUCCESS" ? "SUCCEEDED" : r.outcome} /></td><td className="font-mono text-[10px]">{r.correlationId.slice(0, 13)}</td></tr>
          ))}
        </tbody></table>
      </Section>
      {open === "control" && (
        <ReasonDrawer title={state === "RUNNING" ? tr("Stop all work?") : tr("Resume work?")} danger={state === "RUNNING"} label={state === "RUNNING" ? tr("STOP ALL WORK") : tr("Resume")}
          text={state === "RUNNING" ? tr("No new work starts, and running attempts are asked to cancel.") : tr("Waiting work is dispatched again.")}
          onConfirm={control} onClose={() => setOpen(null)} pending={a.pending} error={a.error} />
      )}
      {open === "policy" && <PolicyDrawer companyId={companyId} config={policy.data.active.config} onClose={() => setOpen(null)} onSaved={() => { setOpen(null); void policy.reload(); }} />}
    </div>
  );
}
