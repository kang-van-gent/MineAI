import { randomBytes } from "node:crypto";
import { Body, Controller, Get, HttpCode, Inject, Post, Req, Res } from "@nestjs/common";
import { LoginDto } from "@aicos/contracts";
import type { Db } from "@aicos/db";
import { login, logout, SESSION_TTL_MS } from "@aicos/engine";
import type { Response } from "express";
import { parse, Public, type AppRequest } from "../http/request";
import { CSRF_COOKIE, DB, SESSION_COOKIE } from "../http/tokens";

const secure = () => process.env.NODE_ENV === "production";

@Controller("v1/auth")
export class AuthController {
  constructor(@Inject(DB) private readonly db: Db) {}

  @Public()
  @Post("login")
  @HttpCode(200)
  async login(@Body() body: unknown, @Res({ passthrough: true }) res: Response) {
    const dto = parse(LoginDto, body);
    const s = await login(this.db, dto.email, dto.password);
    const csrf = randomBytes(24).toString("base64url");
    res.cookie(SESSION_COOKIE, s.token, { httpOnly: true, sameSite: "lax", secure: secure(), path: "/", maxAge: SESSION_TTL_MS });
    // Double-submit CSRF token: readable by our JS, echoed in the x-csrf-token header on mutations.
    res.cookie(CSRF_COOKIE, csrf, { httpOnly: false, sameSite: "lax", secure: secure(), path: "/", maxAge: SESSION_TTL_MS });
    return { userId: s.userId, expiresAt: s.expiresAt, csrfToken: csrf };
  }

  @Post("logout")
  @HttpCode(200)
  async logout(@Req() req: AppRequest, @Res({ passthrough: true }) res: Response) {
    const token = req.cookies?.[SESSION_COOKIE];
    if (token) await logout(this.db, token);
    res.clearCookie(SESSION_COOKIE, { path: "/" });
    res.clearCookie(CSRF_COOKIE, { path: "/" });
    return { ok: true };
  }

  @Get("me")
  me(@Req() req: AppRequest) {
    return { ...req.session, csrfToken: req.cookies?.[CSRF_COOKIE] ?? null };
  }
}
