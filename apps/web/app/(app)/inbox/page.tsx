"use client";
import Link from "next/link";
import { useState } from "react";
import { api, co, fmtTime } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import { useMembership, useSession } from "@/lib/session";
import { Drawer } from "@/components/drawer";
import { ReasonDrawer } from "@/components/task-drawers";
import { Badge, Empty, ErrorBox, Field, Json, Section, useAction } from "@/components/ui";
import { useT } from "@/lib/prefs";

function HumanCard({ h, owner, onDone }: { h: any; owner: boolean; onDone: () => void }) {
  const tr = useT();
  const companyId = useSession((s) => s.companyId)!;
  const a = useAction();
  const [note, setNote] = useState("");
  const [urls, setUrls] = useState("");
  const [open, setOpen] = useState<"approve" | "complete" | "reject" | null>(null);
  const act = async (c: string, body: unknown, done: string) => {
    if (!(await a.run(() => api(co(companyId, `/human-tasks/${h.id}/${c}`), { method: "POST", body }), done))) return;
    setOpen(null);
    onDone();
  };
  const show = (x: typeof open) => { setNote(""); setUrls(""); setOpen(x); };
  const payload = <Json value={{ type: h.task.type, objective: h.task.objective, input: h.task.input, sideEffect: h.task.sideEffect }} />;
  const stale = h.kind === "APPROVAL" && h.payloadHash !== h.task.payloadHash;

  return (
    <article className="card space-y-2 p-4">
      <header className="flex flex-wrap items-center gap-2">
        <Badge value={h.kind} /><Badge value={h.status} /><Badge value={h.risk} />
        <h3 className="font-black">{tr.any(h.title)}</h3>
      </header>
      <p className="text-sm"><b>{tr("Why a human:")}</b> {tr.any(h.whyHuman)}</p>
      <ol className="ml-5 list-decimal text-sm">{(h.steps as string[]).map((s, i) => <li key={i}>{tr.any(s)}</li>)}</ol>
      <div className="text-xs opacity-70">{tr("Task")} <Link className="underline" href={`/operations/${h.task.id}`}>{h.task.type}</Link> · {tr("due")} {fmtTime(h.dueAt)}{h.estimatedMinutes ? ` · ${tr("~{n} min", { n: h.estimatedMinutes })}` : ""}{h.approvalExpiresAt ? ` · ${tr("approval expires {time}", { time: fmtTime(h.approvalExpiresAt) })}` : ""}</div>
      {h.kind === "APPROVAL" && (
        <>
          <div className="label">{tr("Exact payload you are approving")}</div>
          {payload}
          <p className="break-all font-mono text-[11px] opacity-70">{tr("hash")} {h.payloadHash}</p>
          {stale && <p className="text-sm text-alert">{tr("Payload changed since this request; it cannot be approved.")}</p>}
        </>
      )}
      {h.kind === "MANUAL" && h.status === "OPEN" && (
        <div className="text-xs opacity-80">{tr("Evidence required:")} {(h.evidenceRequired as string[]).map(tr.any).join("; ") || "—"}. {tr("Never paste passwords, OTPs or tokens here.")}</div>
      )}
      {owner && h.status === "OPEN" && (
        <div className="flex flex-wrap gap-2">
          {h.kind === "APPROVAL"
            ? <button className="btn btn-primary" disabled={stale} onClick={() => show("approve")}>{tr("Approve…")}</button>
            : <button className="btn btn-primary" onClick={() => show("complete")}>{tr("Mark as done…")}</button>}
          <button className="btn" onClick={() => show("reject")}>{h.kind === "APPROVAL" ? tr("Reject…") : tr("Can't do…")}</button>
        </div>
      )}
      {open === "approve" && (
        <Drawer title={tr("Approve this payload?")} intro={tr.any(h.title)} submit={{ label: tr("Approve this payload"), onSubmit: () => act("approve", { payloadHash: h.payloadHash, note }, tr("Approved")), pending: a.pending, disabled: stale }} error={a.error} onClose={() => setOpen(null)}>
          <div className="label">{tr("Exact payload you are approving")}</div>
          {payload}
          <p className="break-all font-mono text-[11px] opacity-70">{tr("hash")} {h.payloadHash}</p>
          <Field label={tr("Note (optional)")}><textarea className="input h-20" maxLength={2000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
        </Drawer>
      )}
      {open === "complete" && (
        <Drawer title={tr("Mark as done")} intro={tr.any(h.title)} submit={{ label: tr("Mark performed + attach evidence"), onSubmit: () => act("complete", { note, evidenceUrls: urls.split("\n").map((s) => s.trim()).filter(Boolean) }, tr("Marked as done")), pending: a.pending, disabled: !note.trim() }} error={a.error} onClose={() => setOpen(null)}>
          <Field label={tr("What did you do?")}><textarea className="input h-32" maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} /></Field>
          <Field label={tr("Evidence links (one per line)")} hint={tr("Never paste passwords, OTPs or tokens here.")}><textarea className="input h-24" value={urls} onChange={(e) => setUrls(e.target.value)} /></Field>
        </Drawer>
      )}
      {open === "reject" && <ReasonDrawer title={h.kind === "APPROVAL" ? tr("Reject this request?") : tr("Can't do this step?")} text={tr.any(h.title)} label={h.kind === "APPROVAL" ? tr("Reject") : tr("Can't do")} danger onConfirm={(reason) => act("reject", { reason }, tr("Rejected"))} onClose={() => setOpen(null)} pending={a.pending} error={a.error} />}
      {h.ownerResponse && h.status !== "OPEN" && <Json value={h.ownerResponse} />}
    </article>
  );
}

export default function InboxPage() {
  const tr = useT();
  const owner = useMembership()?.role === "OWNER";
  const [status, setStatus] = useState("OPEN");
  const { data, reload, error } = useCompanyData<any[]>(`/human-tasks${status ? `?status=${status}` : ""}`);
  return (
    <Section title={tr("Human Task Inbox")} actions={
      <select className="input" value={status} onChange={(e) => setStatus(e.target.value)} aria-label={tr("Status filter")}>
        {["OPEN", "APPROVED", "REJECTED", "COMPLETED", "EXPIRED", "CANCELLED", ""].map((s) => <option key={s} value={s}>{s ? tr.code(s) : tr("all")}</option>)}
      </select>
    }>
      <p className="mb-3 text-xs opacity-70">{tr("Approvals bind the exact payload hash and expire. Completing a manual step records evidence; the system then verifies and moves the task on.")}</p>
      <ErrorBox error={error} />
      <div className="space-y-3">{!data?.length ? <Empty>{tr("Nothing here.")}</Empty> : data.map((h) => <HumanCard key={h.id} h={h} owner={owner} onDone={reload} />)}</div>
    </Section>
  );
}
