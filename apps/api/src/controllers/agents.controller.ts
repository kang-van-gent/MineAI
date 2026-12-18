import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post, Put, Query } from "@nestjs/common";
import { ArchiveAgentDto } from "@aicos/contracts";
import type { Db } from "@aicos/db";
import {
  activateAgent, archiveAgent, createAgent, DomainError, duplicateAgent, getAgent, listAgents, pauseAgent, restoreAgent, setAgentSkills, setToolGrants, updateAgent, type Ctx,
} from "@aicos/engine";
import { parse, ReqCtx } from "../http/request";
import { DB } from "../http/tokens";

@Controller("v1/companies/:companyId/agents")
export class AgentsController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get()
  list(@ReqCtx() ctx: Ctx, @Query("includeArchived") inc?: string) {
    return listAgents(this.db, ctx.companyId, inc === "true");
  }

  @Post()
  create(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return createAgent(this.db, ctx, body);
  }

  @Get(":id")
  get(@ReqCtx() ctx: Ctx, @Param("id") id: string) {
    return getAgent(this.db, ctx.companyId, id);
  }

  @Patch(":id")
  update(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Body() body: unknown) {
    return updateAgent(this.db, ctx, id, body);
  }

  @Post(":id/:command")
  @HttpCode(200)
  command(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Param("command") command: string, @Body() body: unknown) {
    switch (command) {
      case "activate":
      case "resume":
        return activateAgent(this.db, ctx, id);
      case "pause":
        return pauseAgent(this.db, ctx, id);
      case "archive":
        return archiveAgent(this.db, ctx, id, parse(ArchiveAgentDto, body ?? {}).inFlight);
      case "restore":
        return restoreAgent(this.db, ctx, id);
      case "duplicate":
        return duplicateAgent(this.db, ctx, id);
      default:
        throw new DomainError("NOT_FOUND", `unknown agent command ${command}`);
    }
  }

  @Put(":id/tool-grants")
  grants(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Body() body: unknown) {
    return setToolGrants(this.db, ctx, id, body);
  }

  @Put(":id/skills")
  skills(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Body() body: unknown) {
    return setAgentSkills(this.db, ctx, id, body);
  }
}
