import type { DomainEvent } from "@aicos/contracts";
import { fmtTime, money } from "./api";
import { getT, type Tr } from "./i18n";

/** One readable line for a domain event. The event type itself is always shown next to it, untranslated. */
export function describeEvent(e: DomainEvent, tr: Tr = getT()): string {
  const p = e.payload as Record<string, any>;
  switch (e.type) {
    case "runtime.thinking": return tr("status note: {note}", { note: tr.any(p.note) });
    case "runtime.tool_started": return tr("tool {tool} started", { tool: p.toolKey });
    case "runtime.tool_finished": return p.ok ? tr("tool {tool} finished (ok)", { tool: p.toolKey }) : tr("tool {tool} finished (error)", { tool: p.toolKey });
    case "runtime.tool_denied": return tr("tool {tool} DENIED: {reason}", { tool: p.toolKey, reason: tr.any(p.reason) });
    case "runtime.quota_blocked": return tr("quota exhausted until {time}", { time: fmtTime(p.until) });
    case "runtime.offline": return tr("runtime unavailable: {reason}", { reason: tr.any(p.reason) });
    case "human.required": return p.kind === "APPROVAL" ? tr("human approval needed: {title}", { title: tr.any(p.title) }) : tr("human step needed: {title}", { title: tr.any(p.title) });
    case "human.resolved": return tr("human task {status}", { status: tr.code(String(p.status)) });
    case "budget.warning": return tr("budget at {percent}%", { percent: p.percent });
    case "budget.blocked": return tr("budget blocked: {reason}", { reason: tr.any(p.reason) });
    case "budget.created": return tr("budget approved: cap {amount}", { amount: money(p.capMinor) });
    case "agent.created": return tr("joined as {role}", { role: tr.any(p.role) });
    case "department.created": return tr('department "{name}" created', { name: tr.any(p.name) });
    case "policy.published": return tr("policy v{version} published", { version: p.version });
    case "schedule.fired": return tr("schedule created a task");
    case "control.stopping": return tr("emergency stop requested: {reason}", { reason: p.reason });
    case "control.stopped": return tr("all work stopped");
    case "control.resumed": return tr("work resumed: {reason}", { reason: p.reason });
    case "agent.workstation_assigned":
      if (p.workstationId) return tr("seated at {workstation}", { workstation: p.workstationId });
      return p.reason ? tr("left workstation ({reason})", { reason: tr.any(p.reason) }) : tr("left workstation");
    case "agent.character_assigned": return p.characterVersionId ? tr("avatar changed") : tr("avatar reset to generated placeholder");
    case "office.layout_published": return tr("office layout revision {n} published", { n: p.revision });
    case "asset.created": return tr('asset "{name}" created ({kind})', { name: tr.any(p.name), kind: tr.code(String(p.kind)) });
    case "asset.version_created": return tr("asset version {n} ({renderer})", { n: p.version, renderer: p.renderer });
    case "agent.updated": return p.executionStatus ? tr("execution → {status}", { status: tr.code(p.executionStatus) }) : tr("config updated ({fields})", { fields: (p.fields ?? []).join(", ") });
    default:
      if (e.type.startsWith("agent.") && p.from && p.to) return `${tr.code(p.from)} → ${tr.code(p.to)}`;
      if (e.type.startsWith("task.")) return `${p.type ?? tr("task")} ${p.from ? tr.code(p.from) : ""}${p.to ? ` → ${tr.code(p.to)}` : ""}${p.errorCode ? ` (${tr.error(p.errorCode) ?? p.errorCode})` : ""}`;
      return JSON.stringify(p).slice(0, 140);
  }
}
