// HTTP contract: auth, CSRF, company scoping, roles, error shape, idempotency header, replay.
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectPrisma, getPrisma } from "@aicos/db";
import { createCompany, createUser, resetDatabase, seed } from "@aicos/engine";
import { Redis } from "ioredis";
import request from "supertest";
import { createApp } from "../src/app";

const db = getPrisma();
const redis = new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:63799");
let app: INestApplication;
let companyId: string;
const EMAIL = "owner@api.test";
const PASSWORD = "correct horse battery staple";

beforeAll(async () => {
  await resetDatabase(db);
  const s = await seed(db, { email: EMAIL, password: PASSWORD });
  companyId = (s as { companyId: string }).companyId;
  app = await createApp({ db, redis, webOrigin: "http://localhost:3000" });
  await app.init();
});
afterAll(async () => { await app.close(); redis.disconnect(); await disconnectPrisma(); });

async function signIn(email = EMAIL, password = PASSWORD) {
  const agent = request.agent(app.getHttpServer());
  const r = await agent.post("/v1/auth/login").send({ email, password }).expect(200);
  return { agent, csrf: r.body.csrfToken as string };
}

describe("authentication and CSRF", () => {
  it("health is public; everything else needs a session", async () => {
    await request(app.getHttpServer()).get("/health").expect(200);
    const r = await request(app.getHttpServer()).get(`/v1/companies/${companyId}/overview`).expect(401);
    expect(r.body).toMatchObject({ code: "UNAUTHENTICATED", correlationId: expect.any(String) });
    expect(r.headers["x-correlation-id"]).toBe(r.body.correlationId);
  });

  it("rejects bad credentials with the standard error shape", async () => {
    const r = await request(app.getHttpServer()).post("/v1/auth/login").send({ email: EMAIL, password: "nope" }).expect(401);
    expect(r.body.code).toBe("UNAUTHENTICATED");
    expect(JSON.stringify(r.body)).not.toContain("passwordHash");
  });

  it("sets an httpOnly session cookie and requires the CSRF header on mutations", async () => {
    const r = await request(app.getHttpServer()).post("/v1/auth/login").send({ email: EMAIL, password: PASSWORD }).expect(200);
    const cookies = ([] as string[]).concat(r.headers["set-cookie"] ?? []);
    expect(cookies.find((c) => c.startsWith("aicos_session="))).toMatch(/HttpOnly/);
    const { agent, csrf } = await signIn();
    await agent.post(`/v1/companies/${companyId}/departments`).send({ name: "NoCsrf" }).expect(403);
    await agent.post(`/v1/companies/${companyId}/departments`).set("x-csrf-token", "wrong").send({ name: "NoCsrf" }).expect(403);
    await agent.post(`/v1/companies/${companyId}/departments`).set("x-csrf-token", csrf).send({ name: "WithCsrf" }).expect(201);
  });
});

describe("company scoping and roles", () => {
  it("hides other companies (404) and blocks viewers from mutations (403)", async () => {
    const other = await createUser(db, "other@api.test", PASSWORD);
    const otherCo = await createCompany(db, { ownerUserId: other.id, name: "Other", isDemo: true });
    const { agent, csrf } = await signIn();
    await agent.get(`/v1/companies/${otherCo.id}/overview`).expect(404);
    await agent.get(`/v1/companies/not-a-uuid/overview`).expect(404);

    const viewer = await createUser(db, "viewer@api.test", PASSWORD);
    await db.membership.create({ data: { companyId, userId: viewer.id, role: "VIEWER" } });
    const v = await signIn("viewer@api.test");
    await v.agent.get(`/v1/companies/${companyId}/agents`).expect(200);
    const r = await v.agent.post(`/v1/companies/${companyId}/departments`).set("x-csrf-token", v.csrf).send({ name: "ViewerDept" }).expect(403);
    expect(r.body.code).toBe("FORBIDDEN");
    void csrf;
  });
});

describe("resources", () => {
  it("overview reflects seeded DEMO data and never invents revenue", async () => {
    const { agent } = await signIn();
    const r = await agent.get(`/v1/companies/${companyId}/overview`).expect(200);
    expect(r.body.company).toMatchObject({ isDemo: true, controlState: "RUNNING" });
    expect(r.body.revenue.settledMinor).toBe(0);
    expect(r.body.agents.byStatus.ACTIVE).toBe(9);
    expect(r.body.lastSeq).toBeGreaterThan(0);
  });

  it("validates input (400) and domain rules (422)", async () => {
    const { agent, csrf } = await signIn();
    const bad = await agent.post(`/v1/companies/${companyId}/agents`).set("x-csrf-token", csrf).send({ name: "" }).expect(400);
    expect(bad.body).toMatchObject({ code: "INVALID_INPUT", details: expect.any(Array) });
    const tasks = await agent.get(`/v1/companies/${companyId}/tasks`).expect(200);
    const succeededOrQueued = tasks.body.items[0];
    await agent.post(`/v1/companies/${companyId}/tasks/${succeededOrQueued.id}/retry`).set("x-csrf-token", csrf).send({ reason: "x" }).expect(422);
  });

  it("creates tasks asynchronously (202) and replays Idempotency-Key (200 same id, 409 on different payload)", async () => {
    const { agent, csrf } = await signIn();
    const body = { type: "research.trend", objective: "API idempotency", assigneeRole: "Market Researcher" };
    const a = await agent.post(`/v1/companies/${companyId}/tasks`).set("x-csrf-token", csrf).set("Idempotency-Key", "api-k1").send(body).expect(202);
    const b = await agent.post(`/v1/companies/${companyId}/tasks`).set("x-csrf-token", csrf).set("Idempotency-Key", "api-k1").send(body).expect(200);
    expect(b.body.id).toBe(a.body.id);
    const c = await agent.post(`/v1/companies/${companyId}/tasks`).set("x-csrf-token", csrf).set("Idempotency-Key", "api-k1").send({ ...body, objective: "changed" }).expect(409);
    expect(c.body.code).toBe("IDEMPOTENCY_CONFLICT");
  });

  it("replays events after a sequence number", async () => {
    const { agent } = await signIn();
    const all = await agent.get(`/v1/companies/${companyId}/events?afterSeq=0&limit=1000`).expect(200);
    const tail = await agent.get(`/v1/companies/${companyId}/events?afterSeq=${all.body.lastSeq - 2}`).expect(200);
    expect(tail.body.events.map((e: { seq: number }) => e.seq)).toEqual([all.body.lastSeq - 1, all.body.lastSeq]);
  });

  it("emergency stop and resume via API are audited", async () => {
    const { agent, csrf } = await signIn();
    await agent.post(`/v1/companies/${companyId}/control/stop`).set("x-csrf-token", csrf).send({}).expect(400);
    const s = await agent.post(`/v1/companies/${companyId}/control/stop`).set("x-csrf-token", csrf).send({ reason: "api test" }).expect(200);
    expect(["STOPPING", "STOPPED"]).toContain(s.body.controlState);
    await agent.post(`/v1/companies/${companyId}/control/resume`).set("x-csrf-token", csrf).send({ reason: "done" }).expect(200);
    const audit = await agent.get(`/v1/companies/${companyId}/audit?action=control.`).expect(200);
    expect(audit.body.items.map((a: { action: string }) => a.action).sort()).toEqual(["control.resume", "control.stop"]);
  });
});
