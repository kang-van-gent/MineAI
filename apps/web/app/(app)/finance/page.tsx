"use client";
import { Plus } from "lucide-react";
import { useState } from "react";
import { api, co, fmtTime, money } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import { useMembership, useSession } from "@/lib/session";
import { Drawer } from "@/components/drawer";
import { Badge, Empty, ErrorBox, Field, Section, useAction } from "@/components/ui";
import { useT } from "@/lib/prefs";

/** "12.50" → 1250 minor units, string-based (no float math). */
function toMinor(s: string): number | null {
  const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(s.trim());
  return m ? Number(m[1]) * 100 + Number((m[2] ?? "").padEnd(2, "0") || 0) : null;
}

/** First day of this month (+`add`) as a date-input value. Budget periods start at 00:00 UTC, like the seeded one. */
function monthStart(add: number): string {
  const now = new Date();
  return new Date(Date.UTC(now.getFullYear(), now.getMonth() + add, 1)).toISOString().slice(0, 10);
}

function BudgetDrawer({ companyId, onClose, onSaved }: { companyId: string; onClose: () => void; onSaved: () => void }) {
  const tr = useT();
  const a = useAction();
  const [f, setF] = useState(() => ({ cap: "", start: monthStart(0), end: monthStart(1), note: "" }));
  const save = async () => {
    const r = await a.run(async () => {
      const capMinor = toMinor(f.cap);
      if (capMinor === null) throw new Error(tr("Cap must be a THB amount like 300 or 300.50"));
      return api(co(companyId, "/budgets"), { method: "POST", body: { scopeType: "COMPANY", scopeId: null, capMinor, periodStart: new Date(f.start).toISOString(), periodEnd: new Date(f.end).toISOString(), note: f.note } });
    }, tr("Budget approved"));
    if (r) onSaved();
  };
  return (
    <Drawer title={tr("Approve a company budget")} submit={{ label: tr("Approve cap"), onSubmit: save, pending: a.pending }} error={a.error} onClose={onClose}>
      <Field label={tr("Cap (THB)")}><input className="input" inputMode="decimal" required value={f.cap} onChange={(e) => setF({ ...f, cap: e.target.value })} /></Field>
      <div className="grid grid-cols-2 gap-3">
        <Field label={tr("From")}><input className="input" type="date" required value={f.start} onChange={(e) => setF({ ...f, start: e.target.value })} /></Field>
        <Field label={tr("Until")}><input className="input" type="date" required value={f.end} onChange={(e) => setF({ ...f, end: e.target.value })} /></Field>
      </div>
      <Field label={tr("Note")}><textarea className="input h-20" maxLength={1000} value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
    </Drawer>
  );
}

function ArchiveBudgetDrawer({ companyId, budget, onClose, onSaved }: { companyId: string; budget: any; onClose: () => void; onSaved: () => void }) {
  const tr = useT();
  const a = useAction();
  const archive = async () => { if (await a.run(() => api(co(companyId, `/budgets/${budget.id}/archive`), { method: "POST", body: {} }), tr("Budget archived"))) onSaved(); };
  return (
    <Drawer title={tr("Archive this budget?")} submit={{ label: tr("Archive"), onSubmit: archive, pending: a.pending, danger: true }} error={a.error} onClose={onClose}>
      <p className="text-sm"><b>{money(budget.committedMinor)} / {money(budget.capMinor)}</b> · {fmtTime(budget.periodStart)} → {fmtTime(budget.periodEnd)}</p>
      <p className="text-sm">{tr("Without an active budget, paid work is blocked until you approve a new one.")}</p>
    </Drawer>
  );
}

export default function FinancePage() {
  const tr = useT();
  const companyId = useSession((s) => s.companyId)!;
  const owner = useMembership()?.role === "OWNER";
  const { data, reload, error } = useCompanyData<any>("/finance/summary");
  const [open, setOpen] = useState<"approve" | { archive: any } | null>(null);
  const drawer = { companyId, onClose: () => setOpen(null), onSaved: () => { setOpen(null); void reload(); } };

  return (
    <div className="space-y-4">
      <Section title={tr("Budgets (owner-approved caps)")} actions={owner && <button className="btn btn-primary" onClick={() => setOpen("approve")}><Plus className="size-4" aria-hidden /> {tr("Approve a budget")}</button>}>
        <ErrorBox error={error} />
        {!data?.budgets.length ? <Empty>{tr("No budgets. Paid work is blocked until the owner approves one.")}</Empty> : (
          <table className="grid-table"><thead><tr><th>{tr("Scope")}</th><th>{tr("Period")}</th><th>{tr("Committed / cap")}</th><th>{tr("Use")}</th><th>{tr("Status")}</th><th>{tr("Note")}</th><th /></tr></thead><tbody>
            {data.budgets.map((b: any) => (
              <tr key={b.id}>
                <td>{tr.code(b.scopeType)}</td><td className="text-xs">{fmtTime(b.periodStart)} → {fmtTime(b.periodEnd)}</td>
                <td>{money(b.committedMinor)} / {money(b.capMinor)}</td>
                <td className="w-40"><div className="h-3 rounded border-2 border-line bg-field" role="progressbar" aria-valuenow={b.percent} aria-valuemin={0} aria-valuemax={100}><div className={`h-full ${b.percent >= 90 ? "bg-coral" : "bg-teal"}`} style={{ width: `${Math.min(100, b.percent)}%` }} /></div><span className="text-xs">{b.percent}%</span></td>
                <td><Badge value={b.status} /></td><td className="text-xs">{tr.any(b.note)}</td>
                <td>{owner && b.status === "ACTIVE" && <button className="btn" onClick={() => setOpen({ archive: b })}>{tr("Archive…")}</button>}</td>
              </tr>
            ))}
          </tbody></table>
        )}
        <p className="mt-2 text-xs opacity-70">{tr("Committed = settled actual costs + maxima held by running and unresolved attempts. Unknown costs are never counted as zero.")}</p>
      </Section>

      <div className="grid gap-4 xl:grid-cols-3">
        <Section title={tr("Reservations")}>
          <table className="grid-table"><thead><tr><th>{tr("Status")}</th><th>#</th><th>{tr("Held max")}</th><th>{tr("Actual")}</th></tr></thead><tbody>
            {data?.reservations.map((r: any) => <tr key={r.status}><td><Badge value={r.status} /></td><td>{r.count}</td><td>{money(r.maxMinor)}</td><td>{r.status === "UNRESOLVED" ? tr("unknown") : money(r.actualMinor)}</td></tr>)}
          </tbody></table>
        </Section>
        <Section title={tr("Ledger")} className="xl:col-span-2">
          {!data?.ledger.length ? <Empty>{tr("No ledger entries. Revenue appears only from settled, reconciled data (Milestone D).")}</Empty> : (
            <table className="grid-table"><tbody>{data.ledger.map((l: any) => <tr key={l.id}><td>{l.category}</td><td>{money(l.amountMinor)}</td><td>{fmtTime(l.settledAt)}</td></tr>)}</tbody></table>
          )}
        </Section>
      </div>

      <Section title={tr("Usage ({n} with unknown cost)", { n: data?.unknownCostEntries ?? 0 })}>
        {!data?.usage.length ? <Empty>{tr("No usage yet.")}</Empty> : (
          <table className="grid-table"><thead><tr><th>{tr("Time")}</th><th>{tr("Provider / model")}</th><th>{tr("Source")}</th><th>{tr("Tokens in/out")}</th><th>{tr("Calls")}</th><th>{tr("Actual")}</th><th>{tr("Estimated max")}</th><th>{tr("Price table")}</th></tr></thead><tbody>
            {data.usage.map((u: any) => (
              <tr key={u.id}>
                <td className="text-xs">{fmtTime(u.createdAt)}</td><td>{u.provider} / {u.model}</td>
                <td><Badge value={u.source} title={u.source === "mock" ? tr("Mock runtime: not real spend") : undefined} /></td>
                <td>{u.inputTokens ?? "?"} / {u.outputTokens ?? "?"}</td><td>{u.calls}</td>
                <td className={u.costMinor === null ? "font-bold text-alert" : ""}>{u.costMinor === null ? tr("unknown") : money(u.costMinor)}</td>
                <td>{money(u.estimateMinor)}</td><td className="font-mono text-xs">{u.priceVersion ?? "—"}</td>
              </tr>
            ))}
          </tbody></table>
        )}
      </Section>
      {open === "approve" && <BudgetDrawer {...drawer} />}
      {open && open !== "approve" && <ArchiveBudgetDrawer {...drawer} budget={open.archive} />}
    </div>
  );
}
