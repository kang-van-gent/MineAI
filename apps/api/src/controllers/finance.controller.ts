import { Body, Controller, Get, HttpCode, Inject, Param, Post } from "@nestjs/common";
import type { Db } from "@aicos/db";
import { archiveBudget, createBudget, createSchedule, DomainError, financeSummary, listSchedules, setScheduleEnabled, type Ctx } from "@aicos/engine";
import { ReqCtx } from "../http/request";
import { DB } from "../http/tokens";

@Controller("v1/companies/:companyId")
export class FinanceController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get("finance/summary")
  summary(@ReqCtx() ctx: Ctx) {
    return financeSummary(this.db, ctx.companyId);
  }

  /** Owner cap approval. */
  @Post("budgets")
  createBudget(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return createBudget(this.db, ctx, body);
  }

  @Post("budgets/:id/archive")
  @HttpCode(200)
  archive(@ReqCtx() ctx: Ctx, @Param("id") id: string) {
    return archiveBudget(this.db, ctx, id).then(() => ({ ok: true }));
  }

  @Get("schedules")
  schedules(@ReqCtx() ctx: Ctx) {
    return listSchedules(this.db, ctx.companyId);
  }

  @Post("schedules")
  createSchedule(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return createSchedule(this.db, ctx, body);
  }

  @Post("schedules/:id/:command")
  @HttpCode(200)
  scheduleCommand(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Param("command") command: string) {
    if (command !== "enable" && command !== "disable") throw new DomainError("NOT_FOUND", "unknown schedule command");
    return setScheduleEnabled(this.db, ctx, id, command === "enable");
  }
}
