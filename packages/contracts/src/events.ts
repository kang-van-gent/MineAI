import { z } from "zod";

export const EventType = [
  "agent.created", "agent.updated", "agent.activated", "agent.paused", "agent.archived", "agent.restored",
  "department.created", "department.updated",
  "task.created", "task.queued", "task.started", "task.completed", "task.failed", "task.cancelled", "task.state_changed",
  "runtime.thinking", "runtime.tool_started", "runtime.tool_finished", "runtime.tool_denied", "runtime.quota_blocked", "runtime.offline",
  "runtime_profile.updated",
  "human.required", "human.resolved",
  "budget.created", "budget.warning", "budget.blocked",
  "control.stopping", "control.stopped", "control.resumed",
  "policy.published",
  "schedule.fired",
  "office.layout_published", "agent.workstation_assigned", "agent.character_assigned", "asset.created", "asset.version_created",
  // Reserved for later milestones (contract stable now):
  "meeting.started", "meeting.ended", "message.sent", "ledger.settled",
] as const;
export type EventType = (typeof EventType)[number];

export const DomainEventSchema = z.object({
  eventId: z.string().uuid(),
  schemaVersion: z.literal(1),
  companyId: z.string().uuid(),
  seq: z.number().int().positive(),
  type: z.enum(EventType),
  occurredAt: z.string(),
  aggregateType: z.string(),
  aggregateId: z.string(),
  correlationId: z.string(),
  payload: z.record(z.string(), z.unknown()),
});
export type DomainEvent = z.infer<typeof DomainEventSchema>;

/** Redis pub/sub channel for realtime fan-out; DB stays the source of truth. */
export const eventChannel = (companyId: string) => `aicos:events:${companyId}`;
export const EVENT_CHANNEL_PATTERN = "aicos:events:*";
export const socketRoom = (companyId: string) => `company:${companyId}`;
