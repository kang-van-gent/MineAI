import { Body, Controller, Get, Headers, HttpCode, Inject, Param, Patch, Post, Query, Res } from "@nestjs/common";
import { PageQuery, TaskCommandDto } from "@aicos/contracts";
import type { Db } from "@aicos/db";
import {
  approveHumanTask, cancelTask, completeHumanTask, createTask, DomainError, getTask, listHumanTasks, listTasks, rejectHumanTask, retryTask, updateTaskPayload, type Ctx,
} from "@aicos/engine";
import type { Response } from "express";
import { z } from "zod";
import { parse, ReqCtx } from "../http/request";
import { DB } from "../http/tokens";

@Controller("v1/companies/:companyId")
export class TasksController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get("tasks")
  list(@ReqCtx() ctx: Ctx, @Query() q: unknown) {
    const p = parse(PageQuery.extend({ state: z.string().max(40).optional(), agentId: z.string().uuid().optional() }), q);
    return listTasks(this.db, ctx.companyId, p);
  }

  /** Async: 202 + task for new work, 200 + the same task when an Idempotency-Key replays. */
  @Post("tasks")
  async create(@ReqCtx() ctx: Ctx, @Body() body: unknown, @Headers("idempotency-key") key: string | undefined, @Res({ passthrough: true }) res: Response) {
    const b = (body && typeof body === "object" ? body : {}) as Record<string, unknown>;
    const r = await createTask(this.db, ctx, key && b.idempotencyKey == null ? { ...b, idempotencyKey: key } : b);
    res.status(r.created ? 202 : 200);
    return { ...r.task, created: r.created };
  }

  @Get("tasks/:id")
  get(@ReqCtx() ctx: Ctx, @Param("id") id: string) {
    return getTask(this.db, ctx.companyId, id);
  }

  @Patch("tasks/:id")
  update(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Body() body: unknown) {
    return updateTaskPayload(this.db, ctx, id, body);
  }

  @Post("tasks/:id/:command")
  @HttpCode(200)
  command(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Param("command") command: string, @Body() body: unknown) {
    const { reason } = parse(TaskCommandDto, body ?? {});
    if (command === "cancel") return cancelTask(this.db, ctx, id, reason);
    if (command === "retry") return retryTask(this.db, ctx, id, reason);
    throw new DomainError("NOT_FOUND", `unknown task command ${command}`);
  }

  @Get("human-tasks")
  inbox(@ReqCtx() ctx: Ctx, @Query("status") status?: string) {
    return listHumanTasks(this.db, ctx.companyId, status);
  }

  @Post("human-tasks/:id/:command")
  @HttpCode(200)
  human(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Param("command") command: string, @Body() body: unknown) {
    if (command === "approve") return approveHumanTask(this.db, ctx, id, body);
    if (command === "reject") return rejectHumanTask(this.db, ctx, id, body);
    if (command === "complete") return completeHumanTask(this.db, ctx, id, body);
    throw new DomainError("NOT_FOUND", `unknown human task command ${command}`);
  }
}
