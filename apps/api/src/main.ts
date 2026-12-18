import { disconnectPrisma, getPrisma } from "@aicos/db";
import { Redis } from "ioredis";
import { createApp } from "./app";
import { attachRealtime } from "./realtime";

const redisUrl = process.env.REDIS_URL ?? "redis://127.0.0.1:63799";
const webOrigin = process.env.WEB_ORIGIN ?? "http://localhost:3000";
const port = Number(process.env.API_PORT ?? 4000);
if (process.env.NODE_ENV === "production" && (!process.env.SESSION_SECRET || process.env.SESSION_SECRET.startsWith("dev-only"))) {
  throw new Error("SESSION_SECRET must be set to a real secret in production");
}

const db = getPrisma();
const redis = new Redis(redisUrl);
const app = await createApp({ db, redis, webOrigin });
await app.listen(port, "127.0.0.1");
const rt = attachRealtime(app.getHttpServer(), db, redisUrl, webOrigin);
console.log(JSON.stringify({ level: "info", msg: "api listening", port, webOrigin }));

for (const sig of ["SIGINT", "SIGTERM"] as const) {
  process.on(sig, async () => {
    await rt.close();
    await app.close();
    redis.disconnect();
    await disconnectPrisma();
    process.exit(0);
  });
}
