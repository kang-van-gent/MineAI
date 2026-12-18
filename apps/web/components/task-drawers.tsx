"use client";
import { useState } from "react";
import { api, co } from "@/lib/api";
import { useCompanyData } from "@/lib/hooks";
import { useT } from "@/lib/prefs";
import { Drawer } from "./drawer";
import { Field, useAction } from "./ui";

const OUTPUT_SCHEMAS = ["generic.text.v1", "plan.daily.v1", "product-candidates.v1"];
const MOCK_OUTCOMES = ["", "success", "needs_human", "fail", "fail_permanent", "invalid_output", "slow", "quota", "offline"];

/** Create a task, optionally already assigned to one employee. */
export function TaskDrawer({ companyId, assigneeAgentId = "", onClose, onSaved }: { companyId: string; assigneeAgentId?: string; onClose: () => void; onSaved: () => void }) {
  const tr = useT();
  const agents = useCompanyData<any[]>("/agents", { live: false });
  const a = useAction();
  const [f, setF] = useState({ type: "research.trend", objective: "", assignee: assigneeAgentId, outputSchema: "generic.text.v1", requiresApproval: false, sideEffect: "NONE", mock: "" });
  const create = async () => {
    const human = f.type.startsWith("human.");
    const body: Record<string, unknown> = {
      type: f.type, objective: f.objective, outputSchema: f.outputSchema, requiresApproval: f.requiresApproval, sideEffect: f.sideEffect,
      ...(human ? {} : f.assignee.startsWith("role:") ? { assigneeRole: f.assignee.slice(5) } : { assigneeAgentId: f.assignee || null }),
      ...(f.mock ? { input: { mock: { outcome: f.mock } } } : {}),
    };
    if (await a.run(() => api(co(companyId, "/tasks"), { method: "POST", body }), tr("Task created"))) onSaved();
  };
  return (
    <Drawer title={tr("Create task")} submit={{ label: tr("Create"), onSubmit: create, pending: a.pending }} error={a.error} onClose={onClose}>
      <Field label={tr("Objective")}><textarea className="input h-24" required value={f.objective} onChange={(e) => setF({ ...f, objective: e.target.value })} /></Field>
      <div className="grid gap-3 @lg:grid-cols-2">
        <Field label={tr("Assignee")}>
          <select className="input" value={f.assignee} onChange={(e) => setF({ ...f, assignee: e.target.value })}>
            <option value="">{tr("— choose —")}</option>
            <optgroup label={tr("By role (least loaded)")}>{[...new Set((agents.data ?? []).filter((x) => x.status === "ACTIVE").map((x) => x.role))].map((r) => <option key={r} value={`role:${r}`}>{tr.any(r)}</option>)}</optgroup>
            <optgroup label={tr("Agent")}>{agents.data?.map((x) => <option key={x.id} value={x.id}>{x.name} ({tr.any(x.role)}) {x.status !== "ACTIVE" ? `[${tr.code(x.status)}]` : ""}</option>)}</optgroup>
          </select>
        </Field>
        <Field label={tr("Type")} hint={tr("dot.separated; human.* goes to the inbox")}><input className="input font-mono" required value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })} /></Field>
        <Field label={tr("Output schema")}><select className="input" value={f.outputSchema} onChange={(e) => setF({ ...f, outputSchema: e.target.value })}>{OUTPUT_SCHEMAS.map((s) => <option key={s}>{s}</option>)}</select></Field>
        <Field label={tr("Mock behaviour (DEMO)")} hint={tr("drives the mock runtime only")}>
          <select className="input" value={f.mock} onChange={(e) => setF({ ...f, mock: e.target.value })}>{MOCK_OUTCOMES.map((s) => <option key={s} value={s}>{s || tr("default")}</option>)}</select>
        </Field>
      </div>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={f.requiresApproval} onChange={(e) => setF({ ...f, requiresApproval: e.target.checked })} /> {tr("requires owner approval")}</label>
      <label className="flex items-start gap-2 text-sm"><input type="checkbox" className="mt-1" checked={f.sideEffect === "EXTERNAL"} onChange={(e) => setF({ ...f, sideEffect: e.target.checked ? "EXTERNAL" : "NONE" })} /> {tr("external side effect (forces approval, never auto-retried)")}</label>
    </Drawer>
  );
}

/** A decision that takes a reason, which goes to the audit log. */
export function ReasonDrawer({ title, text, label, danger, optional, onConfirm, onClose, pending, error }: {
  title: string; text?: string; label: string; danger?: boolean; optional?: boolean; onConfirm: (reason: string) => unknown; onClose: () => void; pending: boolean; error: unknown;
}) {
  const tr = useT();
  const [reason, setReason] = useState("");
  return (
    <Drawer title={title} intro={text} submit={{ label, onSubmit: () => onConfirm(reason), pending, danger, disabled: !optional && !reason.trim() }} error={error} onClose={onClose}>
      <Field label={optional ? tr("Reason (optional)") : tr("Reason")}><textarea className="input h-24" maxLength={1000} value={reason} onChange={(e) => setReason(e.target.value)} /></Field>
    </Drawer>
  );
}
