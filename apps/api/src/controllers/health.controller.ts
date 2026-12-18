import { Controller, Get, Inject, Res } from "@nestjs/common";
import type { Db } from "@aicos/db";
import type { Response } from "express";
import type { Redis } from "ioredis";
import { Public } from "../http/request";
import { DB, REDIS } from "../http/tokens";

@Controller()
export class HealthController {
  constructor(@Inject(DB) private readonly db: Db, @Inject(REDIS) private readonly redis: Redis) {}

  /** Liveness: process is up. */
  @Public()
  @Get("health")
  health() {
    return { ok: true, service: "api", runtimeMode: process.env.RUNTIME_MODE ?? "mock" };
  }

  /** Readiness: dependencies reachable. Worker health is reported separately (heartbeats). */
  @Public()
  @Get("ready")
  async ready(@Res({ passthrough: true }) res: Response) {
    const [db, redis] = await Promise.all([
      this.db.$queryRaw`SELECT 1`.then(() => true, () => false),
      this.redis.ping().then((p) => p === "PONG", () => false),
    ]);
    const workers = (await this.redis.keys("aicos:worker:heartbeat:*").catch(() => [])).length;
    if (!db || !redis) res.status(503);
    return { ok: db && redis, db, redis, workers };
  }
}
