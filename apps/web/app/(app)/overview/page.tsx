"use client";
import Link from "next/link";
import { Fragment, useMemo, useState } from "react";
import type { DomainEvent } from "@aicos/contracts";
import { fmtTime, money } from "@/lib/api";
import { describeEvent } from "@/lib/events";
import { useCompanyData } from "@/lib/hooks";
import type { Msg } from "@/lib/i18n";
import { useLive } from "@/lib/live";
import { Badge, Empty, Section } from "@/components/ui";
import { useT } from "@/lib/prefs";

const GROUPS = {
  all: (_: string) => true,
  tasks: (t: string) => t.startsWith("task."),
  "runtime & tools": (t: string) => t.startsWith("runtime."),
  human: (t: string) => t.startsWith("human."),
  budget: (t: string) => t.startsWith("budget."),
  control: (t: string) => t.startsWith("control.") || t.startsWith("policy."),
  agents: (t: string) => t.startsWith("agent.") || t.startsWith("department."),
} satisfies Partial<Record<Msg, (t: string) => boolean>>;
type Group = keyof typeof GROUPS;

export default function OverviewPage() {
  const tr = useT();
  const { data } = useCompanyData<any>("/overview");
  const agents = useCompanyData<any[]>("/agents");
  const events = useLive((s) => s.events);
  const [group, setGroup] = useState<Group>("all");
  const [q, setQ] = useState("");
  const names = useMemo(() => new Map((agents.data ?? []).map((a) => [a.id, a.name])), [agents.data]);
  const shown = events.filter((e) => GROUPS[group](e.type) && (!q || JSON.stringify(e).toLowerCase().includes(q.toLowerCase()))).slice(-80).reverse();

  return (
    <div className="grid gap-4 xl:grid-cols-3">
      <div className="space-y-4 xl:col-span-2">
        <Section title={tr("Activity")} actions={
          <>
            <select className="input w-40" value={group} onChange={(e) => setGroup(e.target.value as Group)} aria-label={tr("Filter")}>{(Object.keys(GROUPS) as Group[]).map((g) => <option key={g} value={g}>{tr(g)}</option>)}</select>
            <input className="input w-40" placeholder={tr("search")} value={q} onChange={(e) => setQ(e.target.value)} aria-label={tr("Search activity")} />
          </>
        }>
          <p className="mb-2 text-xs opacity-70">{tr("Every row is a persisted domain event. Runtime rows are tool/status summaries from actual attempts (no hidden reasoning). Nothing here is decorative.")}</p>
          {shown.length === 0 ? <Empty>{tr("No activity yet.")}</Empty> : (
            <ol className="max-h-[60vh] space-y-1 overflow-auto text-sm">
              {shown.map((e) => {
                const p = e.payload as Record<string, any>;
                const taskId = p.taskId ?? (e.aggregateType === "task" ? e.aggregateId : null);
                return (
                  <li key={e.eventId} className="flex gap-2 border-b border-dashed border-ink/20 pb-1">
                    <span className="w-12 shrink-0 text-right font-mono text-xs opacity-60">#{e.seq}</span>
                    <span className="w-36 shrink-0 text-xs opacity-60">{fmtTime(e.occurredAt)}</span>
                    <span className="w-52 shrink-0 font-mono text-xs">{e.type}</span>
                    <span className="min-w-0 flex-1">
                      {p.agentId && <b>{names.get(p.agentId) ?? tr("agent")}: </b>}
                      {describeEvent(e)}
                      {taskId && <> · <Link className="underline" href={`/operations/${taskId}`}>{tr("task")}</Link></>}
                    </span>
                  </li>
                );
              })}
            </ol>
          )}
        </Section>
      </div>
      <div className="space-y-4">
        {data && (
          <>
            <Section title={tr("Tasks by state")}>
              <div className="flex flex-wrap gap-2">
                {Object.entries(data.tasks.byState).map(([s, n]) => <span key={s} className="text-sm"><Badge value={s} /> {String(n)}</span>)}
                {Object.keys(data.tasks.byState).length === 0 && <Empty>{tr("No tasks.")}</Empty>}
              </div>
            </Section>
            <Section title={tr("Agents")}>
              <div className="flex flex-wrap gap-2 text-sm">
                {Object.entries(data.agents.byExecution).map(([s, n]) => <span key={s}><Badge value={s} /> {String(n)}</span>)}
              </div>
              <ul className="mt-3 space-y-1 text-sm">
                {(agents.data ?? []).map((a) => (
                  <li key={a.id} className="flex justify-between gap-2"><Link className="underline" href={`/employees/${a.id}`}>{a.name} · {tr.any(a.role)}</Link><Badge value={a.executionStatus} /></li>
                ))}
              </ul>
            </Section>
            <Section title={tr("Money")}>
              <dl className="grid grid-cols-2 gap-1 text-sm">
                <dt>{tr("Settled revenue")}</dt><dd className="text-right font-bold">{money(data.revenue.settledMinor)}</dd>
                {data.budget.map((b: any) => (
                  <Fragment key={b.budgetId}><dt>{tr("Committed / cap")}</dt><dd className="text-right font-bold">{money(b.committedMinor)} / {money(b.capMinor)}</dd></Fragment>
                ))}
                <dt>{tr("Unresolved cost")}</dt><dd className="text-right">{tr("{n} attempt(s), {amount} held", { n: data.unresolvedCost.count, amount: money(data.unresolvedCost.heldMaxMinor) })}</dd>
              </dl>
              <p className="mt-2 text-xs opacity-70">{tr("Revenue counts settled ledger entries only. Costs shown are mock-priced in DEMO.")}</p>
            </Section>
          </>
        )}
      </div>
    </div>
  );
}
