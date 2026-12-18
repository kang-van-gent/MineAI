import "reflect-metadata";
import { Module, type INestApplication } from "@nestjs/common";
import { APP_FILTER, APP_GUARD, NestFactory } from "@nestjs/core";
import { UPLOAD_MAX_BYTES } from "@aicos/contracts";
import type { Db } from "@aicos/db";
import { defaultFileStorage, type FileStorage } from "@aicos/engine";
import { json, raw, urlencoded } from "express";
import cookieParser from "cookie-parser";
import { Redis } from "ioredis";
import { AgentsController } from "./controllers/agents.controller";
import { AuthController } from "./controllers/auth.controller";
import { CompanyController } from "./controllers/company.controller";
import { FinanceController } from "./controllers/finance.controller";
import { HealthController } from "./controllers/health.controller";
import { OfficeController } from "./controllers/office.controller";
import { OrgController } from "./controllers/org.controller";
import { TasksController } from "./controllers/tasks.controller";
import { AuthGuard } from "./http/auth.guard";
import { ErrorFilter } from "./http/error.filter";
import { DB, FILES, REDIS } from "./http/tokens";

export interface AppDeps { db: Db; redis: Redis; webOrigin: string; files?: FileStorage }

export async function createApp(deps: AppDeps): Promise<INestApplication> {
  @Module({
    controllers: [HealthController, AuthController, CompanyController, AgentsController, OrgController, TasksController, FinanceController, OfficeController],
    providers: [
      { provide: DB, useValue: deps.db },
      { provide: REDIS, useValue: deps.redis },
      { provide: FILES, useValue: deps.files ?? defaultFileStorage() },
      { provide: APP_GUARD, useClass: AuthGuard },
      { provide: APP_FILTER, useClass: ErrorFilter },
    ],
  })
  class AppModule {}

  const app = await NestFactory.create(AppModule, { logger: ["error", "warn"], bodyParser: false });
  app.use(cookieParser());
  app.enableCors({ origin: deps.webOrigin, credentials: true });
  const express = app.getHttpAdapter().getInstance();
  express.disable("x-powered-by");
  express.set("trust proxy", "loopback");
  // Image uploads arrive as raw bytes; every other route keeps the default JSON parser and limit.
  // Any Content-Type is buffered here because the engine sniffs the real type from the bytes.
  express.post("/v1/companies/:companyId/files", raw({ type: () => true, limit: UPLOAD_MAX_BYTES }));
  // JSON bodies: layouts in build mode can be a few hundred KB.
  express.use(json({ limit: "2mb" }));
  express.use(urlencoded({ extended: false, limit: "100kb" }));
  return app;
}
