import type { DomainEvent, EventType } from "@aicos/contracts";
import type { Db, DomainEvent as EventRow } from "@aicos/db";

export function toContractEvent(r: EventRow): DomainEvent {
  return {
    eventId: r.id, schemaVersion: 1, companyId: r.companyId, seq: r.seq, type: r.type as EventType, occurredAt: r.createdAt.toISOString(),
    aggregateType: r.aggregateType, aggregateId: r.aggregateId, correlationId: r.correlationId, payload: r.payload as Record<string, unknown>,
  };
}

/**
 * Transactional outbox relay. Claims undelivered events with SKIP LOCKED (safe with several relays),
 * hands them to `deliver`, and marks them delivered only if delivery succeeded. Delivery is
 * at-least-once; consumers dedupe by eventId.
 */
export async function relayOutbox(db: Db, deliver: (events: DomainEvent[]) => Promise<void>, limit = 200): Promise<number> {
  return db.$transaction(
    async (tx) => {
      const ids = await tx.$queryRaw<{ id: string }[]>`
        SELECT id FROM domain_events WHERE delivered_at IS NULL ORDER BY company_id, seq LIMIT ${limit} FOR UPDATE SKIP LOCKED`;
      if (!ids.length) return 0;
      const rows = await tx.domainEvent.findMany({ where: { id: { in: ids.map((i) => i.id) } }, orderBy: [{ companyId: "asc" }, { seq: "asc" }] });
      await deliver(rows.map(toContractEvent));
      await tx.domainEvent.updateMany({ where: { id: { in: rows.map((r) => r.id) } }, data: { deliveredAt: new Date(), attempts: { increment: 1 } } });
      return rows.length;
    },
    { timeout: 30_000 },
  );
}

export async function listEventsAfter(db: Db, companyId: string, afterSeq: number, limit = 500): Promise<{ events: DomainEvent[]; lastSeq: number; hasMore: boolean }> {
  const rows = await db.domainEvent.findMany({ where: { companyId, seq: { gt: afterSeq } }, orderBy: { seq: "asc" }, take: limit + 1 });
  const c = await db.company.findUnique({ where: { id: companyId }, select: { eventSeq: true } });
  return { events: rows.slice(0, limit).map(toContractEvent), lastSeq: c?.eventSeq ?? 0, hasMore: rows.length > limit };
}
