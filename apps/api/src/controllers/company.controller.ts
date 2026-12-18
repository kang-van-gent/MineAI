import { Body, Controller, Get, HttpCode, Inject, Post, Query } from "@nestjs/common";
import { PageQuery } from "@aicos/contracts";
import type { Db } from "@aicos/db";
import { emergencyStop, listAudit, listEventsAfter, overview, policyInfo, publishPolicy, resumeCompany, type Ctx } from "@aicos/engine";
import type { Redis } from "ioredis";
import { z } from "zod";
import { parse, ReqCtx } from "../http/request";
import { DB, REDIS } from "../http/tokens";

@Controller("v1/companies/:companyId")
export class CompanyController {
  constructor(@Inject(DB) private readonly db: Db, @Inject(REDIS) private readonly redis: Redis) {}

  @Get("overview")
  async overview(@ReqCtx() ctx: Ctx) {
    const o = await overview(this.db, ctx.companyId);
    const keys = await this.redis.keys("aicos:worker:heartbeat:*").catch(() => [] as string[]);
    const workers = keys.length ? (await this.redis.mget(keys)).filter(Boolean).map((v) => JSON.parse(v!)) : [];
    return { ...o, workers };
  }

  /** Reconnect/replay: events with seq > afterSeq, in order (spec §9). */
  @Get("events")
  events(@ReqCtx() ctx: Ctx, @Query() q: unknown) {
    const { afterSeq, limit } = parse(z.object({ afterSeq: z.coerce.number().int().min(0).default(0), limit: z.coerce.number().int().min(1).max(1000).default(500) }), q);
    return listEventsAfter(this.db, ctx.companyId, afterSeq, limit);
  }

  @Get("audit")
  audit(@ReqCtx() ctx: Ctx, @Query() q: unknown) {
    const p = parse(PageQuery.extend({ action: z.string().max(100).optional() }), q);
    return listAudit(this.db, ctx.companyId, p);
  }

  @Post("control/stop")
  @HttpCode(200)
  stop(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return emergencyStop(this.db, ctx, body);
  }

  @Post("control/resume")
  @HttpCode(200)
  resume(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return resumeCompany(this.db, ctx, body);
  }

  @Get("policy")
  policy(@ReqCtx() ctx: Ctx) {
    return policyInfo(this.db, ctx.companyId);
  }

  @Post("policy")
  publish(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    const b = parse(z.object({ config: z.unknown(), note: z.string().max(1000).default("") }), body);
    return publishPolicy(this.db, ctx, b.config, b.note);
  }
}
