import { Body, Controller, Get, HttpCode, Inject, Param, Patch, Post } from "@nestjs/common";
import type { Db } from "@aicos/db";
import {
  addSkillVersion, createDepartment, createRuntimeProfile, createSkill, listDepartments, listRuntimeProfiles, listSkills, listTools, probeRuntimeProfile, updateDepartment, type Ctx,
} from "@aicos/engine";
import { ReqCtx } from "../http/request";
import { DB } from "../http/tokens";

@Controller("v1/companies/:companyId")
export class OrgController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Get("departments")
  departments(@ReqCtx() ctx: Ctx) {
    return listDepartments(this.db, ctx.companyId);
  }

  @Post("departments")
  createDepartment(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return createDepartment(this.db, ctx, body);
  }

  @Patch("departments/:id")
  updateDepartment(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Body() body: unknown) {
    return updateDepartment(this.db, ctx, id, body);
  }

  @Get("runtime-profiles")
  profiles(@ReqCtx() ctx: Ctx) {
    return listRuntimeProfiles(this.db, ctx.companyId);
  }

  @Post("runtime-profiles")
  createProfile(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return createRuntimeProfile(this.db, ctx, body);
  }

  @Post("runtime-profiles/:id/test")
  @HttpCode(200)
  probe(@ReqCtx() ctx: Ctx, @Param("id") id: string) {
    return probeRuntimeProfile(this.db, ctx, id);
  }

  @Get("skills")
  skills(@ReqCtx() ctx: Ctx) {
    return listSkills(this.db, ctx.companyId);
  }

  @Post("skills")
  createSkill(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return createSkill(this.db, ctx, body);
  }

  @Post("skills/:id/versions")
  addVersion(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Body() body: unknown) {
    return addSkillVersion(this.db, ctx, id, body);
  }

  @Get("tools")
  tools(@ReqCtx() ctx: Ctx) {
    return listTools(this.db, ctx.companyId);
  }
}
