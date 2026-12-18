import { Body, Controller, Delete, Get, HttpCode, Inject, Param, Post, Put, Query, Req, Res } from "@nestjs/common";
import type { Db } from "@aicos/db";
import {
  applyAssetVersion, assignWorkstation, createAsset, createAssetVersion, createCharacter, discardDraft, DomainError, getDraft, getOffice, listAssets,
  publishDraft, publishLayout, readStoredFile, saveDraft, setAgentCharacter, uploadFile, type Ctx, type FileStorage,
} from "@aicos/engine";
import type { Response } from "express";
import type { AppRequest } from "../http/request";
import { ReqCtx } from "../http/request";
import { DB, FILES } from "../http/tokens";

@Controller("v1/companies/:companyId")
export class OfficeController {
  constructor(@Inject(DB) private readonly db: Db, @Inject(FILES) private readonly files: FileStorage) {}

  /** Scene read model: published layout + resolved asset versions + agents' real state. */
  @Get("office")
  office(@ReqCtx() ctx: Ctx) {
    return getOffice(this.db, ctx.companyId);
  }

  @Put("office/layout")
  publish(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return publishLayout(this.db, ctx, body);
  }

  // Build mode: drafts may be invalid; only validated drafts publish.
  @Get("office/draft")
  draft(@ReqCtx() ctx: Ctx) {
    return getDraft(this.db, ctx.companyId);
  }

  @Put("office/draft")
  saveDraft(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return saveDraft(this.db, ctx, body);
  }

  @Delete("office/draft")
  discard(@ReqCtx() ctx: Ctx) {
    return discardDraft(this.db, ctx);
  }

  @Post("office/draft/publish")
  @HttpCode(200)
  publishDraft(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return publishDraft(this.db, ctx, body);
  }

  @Put("agents/:id/workstation")
  workstation(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Body() body: unknown) {
    return assignWorkstation(this.db, ctx, id, body);
  }

  @Put("agents/:id/character")
  character(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Body() body: unknown) {
    return setAgentCharacter(this.db, ctx, id, body);
  }

  /** Raw body: image (≤ 8 MiB) or .glb model (≤ 16 MiB). The type is decided from the bytes, not from Content-Type. */
  @Post("files")
  @HttpCode(201)
  upload(@ReqCtx() ctx: Ctx, @Req() req: AppRequest, @Query("name") name?: string) {
    if (!Buffer.isBuffer(req.body) || req.body.length === 0) {
      throw new DomainError("INVALID_INPUT", "send the file bytes as the request body (image/png, image/webp, image/jpeg or model/gltf-binary)");
    }
    return uploadFile(this.db, ctx, this.files, new Uint8Array(req.body), name ?? "");
  }

  @Get("files/:fileId")
  async file(@ReqCtx() ctx: Ctx, @Param("fileId") fileId: string, @Res() res: Response) {
    const f = await readStoredFile(this.db, this.files, ctx.companyId, fileId);
    res.setHeader("Content-Type", f.mime);
    res.setHeader("Content-Length", String(f.bytes.length));
    // Content-addressed and immutable; private because it is company data behind a session.
    res.setHeader("Cache-Control", "private, max-age=31536000, immutable");
    res.setHeader("ETag", `"${f.sha256}"`);
    res.setHeader("X-Content-Type-Options", "nosniff");
    res.setHeader("Content-Security-Policy", "default-src 'none'; sandbox");
    res.setHeader("Content-Disposition", "inline");
    res.end(Buffer.from(f.bytes));
  }

  @Get("assets")
  assets(@ReqCtx() ctx: Ctx, @Query("kind") kind?: string) {
    return listAssets(this.db, ctx.companyId, kind);
  }

  @Post("assets")
  @HttpCode(201)
  createAsset(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return createAsset(this.db, ctx, body);
  }

  @Post("assets/characters")
  @HttpCode(201)
  createCharacter(@ReqCtx() ctx: Ctx, @Body() body: unknown) {
    return createCharacter(this.db, ctx, body);
  }

  @Post("assets/:id/versions")
  @HttpCode(201)
  version(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Body() body: unknown) {
    return createAssetVersion(this.db, ctx, id, body);
  }

  @Post("assets/:id/apply")
  @HttpCode(200)
  apply(@ReqCtx() ctx: Ctx, @Param("id") id: string, @Body() body: unknown) {
    return applyAssetVersion(this.db, ctx, id, body);
  }
}
