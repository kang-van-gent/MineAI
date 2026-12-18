"use client";
import Link from "next/link";
import { use, useState } from "react";
import { api, co, fmtTime, money } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import { useMembership, useSession } from "@/lib/session";
import { ReasonDrawer } from "@/components/task-drawers";
import { Badge, ErrorBox, Json, Section, useAction } from "@/components/ui";
import { useT } from "@/lib/prefs";

export default function TaskDetail({ params }: { params: Promise<{ id: string }> }) {
  const tr = useT();
  const { id } = use(params);
  const companyId = useSession((s) => s.companyId)!;
  const owner = useMembership()?.role === "OWNER";
  const { data: t, reload, error } = useCompanyData<any>(`/tasks/${id}`);
  const a = useAction();
  const [open, setOpen] = useState<"cancel" | "retry" | null>(null);
  if (error) return <ErrorBox error={error} />;
  if (!t) return <p className="text-sm opacity-70">{tr("Loading…")}</p>;
  const cmd = async (c: "cancel" | "retry", reason: string) => {
    if (!(await a.run(() => api(co(companyId, `/tasks/${id}/${c}`), { method: "POST", body: { reason } }), c === "cancel" ? tr("Task cancelled") : tr("Task queued again")))) return;
    setOpen(null);
    void reload();
  };

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <Section title={t.objective} actions={<Link className="btn" href="/operations">{tr("Back")}</Link>}>
          <div className="flex flex-wrap gap-3 text-sm">
            <Badge value={t.state} /><span className="font-mono">{t.type}</span><span>{tr("priority")} {t.priority}</span><span>{tr("attempts")} {t.attemptCount}/{t.maxAttempts}</span>
            <span>{tr("side effect")} {tr.code(t.sideEffect)}</span>{t.requiresApproval && <span>{tr("approval required")}</span>}
            {t.assigneeAgentId && <Link className="underline" href={`/employees/${t.assigneeAgentId}`}>{tr("assignee")}</Link>}
          </div>
          {t.errorCode && <p className="mt-2 text-sm text-alert"><b title={t.errorCode}>{tr.error(t.errorCode) ?? t.errorCode}</b> {tr.any(t.errorMessage)}</p>}
          {t.notBefore && <p className="mt-1 text-xs">{tr("not before")} {fmtTime(t.notBefore)}</p>}
          <p className="mt-2 break-all font-mono text-[11px] opacity-60">{tr("payload hash")} {t.payloadHash}</p>
          {owner && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {!["SUCCEEDED", "FAILED", "CANCELLED", "CANCEL_REQUESTED"].includes(t.state) && <button className="btn btn-danger" onClick={() => setOpen("cancel")}>{tr("Cancel task…")}</button>}
              {["FAILED", "WAITING_QUOTA", "WAITING_RUNTIME"].includes(t.state) && <button className="btn" onClick={() => setOpen("retry")}>{tr("Retry…")}</button>}
            </div>
          )}
        </Section>
        <Section title={tr("Result")}>{t.result ? <Json value={t.result} /> : <p className="text-sm opacity-60">{tr("No accepted output yet.")}</p>}</Section>
        <Section title={tr("Attempts")}>
          <table className="grid-table"><thead><tr><th>#</th><th>{tr("Status")}</th><th>{tr("Started")}</th><th>{tr("Ended")}</th><th>{tr("Tool calls")}</th><th>{tr("Cost")}</th><th>{tr("Error")}</th></tr></thead><tbody>
            {t.attempts.map((x: any) => (
              <tr key={x.id}><td>{x.attemptNo}</td><td><Badge value={x.status} /></td><td className="text-xs">{fmtTime(x.startedAt)}</td><td className="text-xs">{fmtTime(x.endedAt)}</td><td>{x.toolCalls}</td>
                <td className="text-xs">{x.usage?.costMinor === undefined ? "—" : money(x.usage.costMinor)}{x.usage?.isMockPrice ? ` ${tr("(mock price)")}` : ""}<br /><span className="opacity-60">{tr("max")} {money(x.usage?.estimatedMaxMinor)}</span></td>
                <td className="text-xs" title={x.errorCode ?? undefined}>{tr.error(x.errorCode) ?? x.errorCode}</td></tr>
            ))}
          </tbody></table>
        </Section>
      </div>
      <div className="space-y-4">
        <Section title={tr("Input")}><Json value={{ input: t.input, inputRefs: t.inputRefs, acceptanceCriteria: t.acceptanceCriteria, outputSchema: t.outputSchema }} /></Section>
        {t.humanTasks.length > 0 && (
          <Section title={tr("Human steps")}>
            <ul className="space-y-1 text-sm">{t.humanTasks.map((h: any) => <li key={h.id}><Badge value={h.kind} /> <Badge value={h.status} /> {tr.any(h.title)}</li>)}</ul>
            <Link className="mt-2 inline-block underline" href="/inbox">{tr("Open inbox")}</Link>
          </Section>
        )}
        <Section title={tr("Event history")}>
          <ol className="max-h-96 space-y-1 overflow-auto text-xs">{t.events.map((e: any) => <li key={e.id} className="font-mono">#{e.seq} {fmtTime(e.createdAt)} {e.type} {e.payload.to ?? e.payload.toolKey ?? e.payload.note ?? ""}</li>)}</ol>
        </Section>
      </div>
      {open === "cancel" && <ReasonDrawer key="cancel" title={tr("Cancel this task?")} text={t.objective} label={tr("Cancel task")} danger optional onConfirm={(r) => cmd("cancel", r)} onClose={() => setOpen(null)} pending={a.pending} error={a.error} />}
      {open === "retry" && <ReasonDrawer key="retry" title={tr("Retry this task")} text={t.objective} label={tr("Retry")} onConfirm={(r) => cmd("retry", r)} onClose={() => setOpen(null)} pending={a.pending} error={a.error} />}
    </div>
  );
}
