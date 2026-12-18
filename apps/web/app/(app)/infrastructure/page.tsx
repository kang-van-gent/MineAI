"use client";
import { Plus } from "lucide-react";
import { useState } from "react";
import { api, co, fmtTime, money } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import { useMembership, useSession } from "@/lib/session";
import { Drawer } from "@/components/drawer";
import { Badge, ErrorBox, Field, Json, Section, useAction } from "@/components/ui";
import { useT } from "@/lib/prefs";

const ADAPTERS = ["mock", "claude_code_local", "anthropic_api", "openai_api", "local_model", "script_worker"];

function ProfileDrawer({ companyId, onClose, onSaved }: { companyId: string; onClose: () => void; onSaved: () => void }) {
  const tr = useT();
  const a = useAction();
  const [f, setF] = useState({ name: "", adapterType: "mock", model: "mock-model", credentialRef: "" });
  const save = async () => {
    if (await a.run(() => api(co(companyId, "/runtime-profiles"), { method: "POST", body: { ...f, credentialRef: f.credentialRef || null } }), tr("Added {name}", { name: f.name }))) onSaved();
  };
  return (
    <Drawer title={tr("Add runtime profile")} intro={tr("A new profile cannot run work until you probe it and it is AVAILABLE.")} submit={{ label: tr("Add profile"), onSubmit: save, pending: a.pending }} error={a.error} onClose={onClose}>
      <Field label={tr("Name")}><input className="input" required value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <div className="grid gap-3 @lg:grid-cols-2">
        <Field label={tr("Adapter")}><select className="input" value={f.adapterType} onChange={(e) => setF({ ...f, adapterType: e.target.value })}>{ADAPTERS.map((x) => <option key={x}>{x}</option>)}</select></Field>
        <Field label={tr("Model")}><input className="input" value={f.model} onChange={(e) => setF({ ...f, model: e.target.value })} /></Field>
      </div>
      <Field label={tr("Credential reference")} hint={tr("Name in the secret store. Never paste a key.")}><input className="input" autoComplete="off" value={f.credentialRef} onChange={(e) => setF({ ...f, credentialRef: e.target.value })} /></Field>
    </Drawer>
  );
}

export default function InfrastructurePage() {
  const tr = useT();
  const companyId = useSession((s) => s.companyId)!;
  const owner = useMembership()?.role === "OWNER";
  const profiles = useCompanyData<any[]>("/runtime-profiles");
  const tools = useCompanyData<any[]>("/tools", { live: false });
  const skills = useCompanyData<any[]>("/skills", { live: false });
  const a = useAction();
  const [adding, setAdding] = useState(false);

  return (
    <div className="space-y-4">
      <Section title={tr("Runtime profiles")} actions={owner && <button className="btn btn-primary" onClick={() => setAdding(true)}><Plus className="size-4" aria-hidden /> {tr("Add runtime profile")}</button>}>
        <p className="mb-2 text-xs opacity-70">{tr("Only probed AVAILABLE profiles can run work. Milestone A ships the mock adapter only; real providers stay UNAVAILABLE until plan/policy verification (Milestone C). No silent fallback between providers.")}</p>
        <ErrorBox error={profiles.error} />
        <table className="grid-table"><thead><tr><th>{tr("Name")}</th><th>{tr("Adapter")}</th><th>{tr("Model")}</th><th>{tr("Capability")}</th><th>{tr("Quota")}</th><th>{tr("Price table")}</th><th>{tr("Last probe")}</th><th /></tr></thead><tbody>
          {profiles.data?.map((p) => (
            <tr key={p.id}>
              <td className="font-bold">{tr.any(p.name)}</td><td className="font-mono text-xs">{p.adapterType}</td><td className="text-xs">{p.model}</td>
              <td><Badge value={p.capabilityStatus} /><div className="text-xs opacity-70">{tr.any(p.capabilityNote)}</div></td>
              <td className="text-xs">{p.quotaResetAt && new Date(p.quotaResetAt) > new Date() ? tr("exhausted until {time}", { time: fmtTime(p.quotaResetAt) }) : tr("ok")}</td>
              <td className="text-xs">{p.pricing ? <>{p.pricing.priceVersion}{p.pricing.isMock ? ` ${tr("(MOCK)")}` : ""}<br />{tr("in {a}/MTok · out {b}/MTok", { a: money(p.pricing.inputPerMTokMinor), b: money(p.pricing.outputPerMTokMinor) })}</> : tr("none → cost unbounded (blocked)")}</td>
              <td className="text-xs">{fmtTime(p.lastProbeAt)}</td>
              <td>{owner && <button className="btn" disabled={a.pending} onClick={() => a.run(() => api(co(companyId, `/runtime-profiles/${p.id}/test`), { method: "POST", body: {} }), tr("Probe finished: {name}", { name: tr.any(p.name) })).then(() => profiles.reload())}>{tr("Probe")}</button>}</td>
            </tr>
          ))}
        </tbody></table>
      </Section>

      <div className="grid gap-4 xl:grid-cols-2">
        <Section title={tr("Tool registry")}>
          <table className="grid-table"><thead><tr><th>{tr("Key")}</th><th>{tr("Risk")}</th><th>{tr("Approval")}</th><th>{tr("Side effect")}</th></tr></thead><tbody>
            {tools.data?.map((t) => <tr key={t.id}><td><span className="font-mono">{t.key}</span><div className="text-xs opacity-70">{tr.any(t.description)}</div></td><td><Badge value={t.risk} /></td><td><Badge value={t.approvalClass} /></td><td>{tr.code(t.sideEffect)}</td></tr>)}
          </tbody></table>
        </Section>
        <Section title={tr("Skills (versioned)")}>
          {skills.data?.map((s) => (
            <details key={s.id} className="mb-2">
              <summary className="cursor-pointer text-sm"><b>{tr.any(s.name)}</b> <span className="font-mono text-xs">{s.key}</span> · v{s.versions[0]?.version}</summary>
              <Json value={s.versions[0]} />
            </details>
          ))}
        </Section>
      </div>
      {adding && <ProfileDrawer companyId={companyId} onClose={() => setAdding(false)} onSaved={() => { setAdding(false); void profiles.reload(); }} />}
    </div>
  );
}
