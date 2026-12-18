import { disconnectPrisma, getPrisma } from "@aicos/db";
import { startWorker } from "./worker";

if (process.env.RUNTIME_MODE !== "mock" && process.env.PAID_RUNTIME_ENABLED !== "true") {
  console.warn("RUNTIME_MODE is not mock but PAID_RUNTIME_ENABLED=false: non-mock adapters stay disabled.");
}

const w = startWorker({
  db: getPrisma(),
  redisUrl: process.env.REDIS_URL ?? "redis://127.0.0.1:63799",
  concurrency: Number(process.env.LLM_CONCURRENCY ?? 2),
});

let shuttingDown = false;
for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.log(JSON.stringify({ level: "info", msg: `received ${sig}; draining`, workerId: w.workerId }));
    await w.stop();
    await disconnectPrisma();
    process.exit(0);
  });
}
