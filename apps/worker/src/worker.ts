import { randomUUID } from "node:crypto";
import { eventChannel, type DomainEvent } from "@aicos/contracts";
import type { Db } from "@aicos/db";
import { findOrphanQueued, relayOutbox, runTask, schedulerTick, sweep } from "@aicos/engine";
import { DelayedError, Queue, Worker, type Job } from "bullmq";
import { Redis } from "ioredis";

export interface WorkerOptions {
  db: Db;
  redisUrl: string;
  /** BullMQ key prefix; tests use their own to stay isolated. */
  prefix?: string;
  concurrency?: number;
  workerId?: string;
  relayIntervalMs?: number;
  schedulerIntervalMs?: number;
  sweepIntervalMs?: number;
  pollMs?: number;
  log?: (msg: string, extra?: Record<string, unknown>) => void;
}

export interface JobData { companyId: string; taskId: string }
export const QUEUE_NAME = "aicos-tasks";
export const heartbeatKey = (workerId: string) => `aicos:worker:heartbeat:${workerId}`;

/**
 * The worker process. Postgres is the source of truth; Redis is transport only:
 *   - outbox relay: domain_events → Redis pub/sub (realtime) + BullMQ jobs (dispatch)
 *   - task consumer: BullMQ job → engine.runTask (idempotent; DB state decides)
 *   - scheduler tick, sweeper (leases, approvals, bounded requeue), orphan re-enqueue, heartbeat
 * The business engine runs with the browser closed: nothing here depends on the UI.
 */
export function startWorker(o: WorkerOptions) {
  const workerId = o.workerId ?? `worker-${randomUUID().slice(0, 8)}`;
  const log = o.log ?? ((m, e) => console.log(JSON.stringify({ level: "info", workerId, msg: m, ...e, ts: new Date().toISOString() })));
  const connection = new Redis(o.redisUrl, { maxRetriesPerRequest: null });
  const publisher = new Redis(o.redisUrl);
  const prefix = o.prefix ?? "aicos";
  const queue = new Queue<JobData>(QUEUE_NAME, { connection, prefix });

  const enqueue = (data: JobData, jobId: string, delay = 0) =>
    queue.add("run", data, { jobId, delay: Math.max(0, delay), removeOnComplete: true, removeOnFail: 1000, attempts: 1 });

  const enqueueQueued = async (where: { companyId: string; assigneeAgentId?: string }, tag: string) => {
    const tasks = await o.db.task.findMany({ where: { ...where, state: "QUEUED" }, select: { id: true, companyId: true } });
    for (const t of tasks) await enqueue({ companyId: t.companyId, taskId: t.id }, `${tag}-${t.id}`);
  };

  const deliver = async (events: DomainEvent[]) => {
    for (const e of events) {
      await publisher.publish(eventChannel(e.companyId), JSON.stringify(e));
      if (e.type === "task.queued") {
        const notBefore = typeof e.payload.notBefore === "string" ? Date.parse(e.payload.notBefore) - Date.now() : 0;
        await enqueue({ companyId: e.companyId, taskId: e.aggregateId }, `ev-${e.eventId}`, notBefore);
      } else if (e.type === "control.resumed") {
        await enqueueQueued({ companyId: e.companyId }, `resume-${e.eventId}`);
      } else if (e.type === "agent.activated") {
        await enqueueQueued({ companyId: e.companyId, assigneeAgentId: e.aggregateId }, `act-${e.eventId}`);
      }
    }
  };

  const worker = new Worker<JobData>(
    QUEUE_NAME,
    async (job: Job<JobData>, token?: string) => {
      const r = await runTask(o.db, job.data.companyId, job.data.taskId, { workerId, pollMs: o.pollMs });
      if (typeof r === "object") {
        await job.moveToDelayed(Date.now() + r.defer, token);
        throw new DelayedError();
      }
      return r;
    },
    { connection: new Redis(o.redisUrl, { maxRetriesPerRequest: null }), prefix, concurrency: o.concurrency ?? 2 },
  );
  worker.on("failed", (job, err) => log("job failed", { jobId: job?.id, error: err.message }));

  let stopped = false;
  const wakers = new Set<() => void>();
  /** Sleep that ends immediately on stop(), so shutdown never waits for a long interval. */
  const nap = (ms: number) => new Promise<void>((resolve) => {
    const done = () => { clearTimeout(t); wakers.delete(done); resolve(); };
    const t = setTimeout(done, ms);
    wakers.add(done);
  });
  const loops: Promise<void>[] = [];
  const loop = (name: string, everyMs: number, fn: () => Promise<unknown>) => {
    loops.push((async () => {
      while (!stopped) {
        try { await fn(); } catch (e) { log(`${name} error`, { error: (e as Error).message }); }
        if (!stopped) await nap(everyMs);
      }
    })());
  };

  loop("relay", o.relayIntervalMs ?? 200, async () => { while ((await relayOutbox(o.db, deliver)) > 0) { /* drain */ } });
  loop("scheduler", o.schedulerIntervalMs ?? 15_000, () => schedulerTick(o.db));
  loop("sweeper", o.sweepIntervalMs ?? 10_000, async () => {
    await sweep(o.db);
    const bucket = Math.floor(Date.now() / 60_000);
    for (const t of await findOrphanQueued(o.db)) await enqueue({ companyId: t.companyId, taskId: t.id }, `orphan-${t.id}-${bucket}`);
  });
  loop("heartbeat", 5_000, () => publisher.set(heartbeatKey(workerId), JSON.stringify({ workerId, at: new Date().toISOString(), concurrency: o.concurrency ?? 2 }), "PX", 15_000));

  log("worker started", { concurrency: o.concurrency ?? 2, prefix });

  return {
    workerId,
    queue,
    async stop() {
      stopped = true;
      for (const wake of [...wakers]) wake();
      await worker.close(); // waits for active jobs
      await Promise.allSettled(loops);
      await publisher.del(heartbeatKey(workerId)).catch(() => {});
      await queue.close();
      connection.disconnect();
      publisher.disconnect();
    },
  };
}
