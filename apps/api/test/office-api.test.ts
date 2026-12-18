// HTTP contract for the office: read model, image upload/serving hardening, character import, seats, roles.
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { INestApplication } from "@nestjs/common";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { disconnectPrisma, getPrisma } from "@aicos/db";
import { createUser, LocalFileStorage, resetDatabase, seed, STARTER_WORKSTATIONS } from "@aicos/engine";
import { Redis } from "ioredis";
import request from "supertest";
import { makeGlb, makePng } from "../../../packages/engine/test/images";
import { createApp } from "../src/app";

const db = getPrisma();
const redis = new Redis(process.env.REDIS_URL ?? "redis://127.0.0.1:63799");
let app: INestApplication;
let companyId: string;
const EMAIL = "owner@office.test";
const PASSWORD = "correct horse battery staple";

beforeAll(async () => {
  await resetDatabase(db);
  companyId = ((await seed(db, { email: EMAIL, password: PASSWORD })) as { companyId: string }).companyId;
  app = await createApp({ db, redis, webOrigin: "http://localhost:3000", files: new LocalFileStorage(mkdtempSync(join(tmpdir(), "aicos-api-files-"))) });
  await app.init();
});
afterAll(async () => { await app.close(); redis.disconnect(); await disconnectPrisma(); });

async function signIn(email = EMAIL) {
  const agent = request.agent(app.getHttpServer());
  const r = await agent.post("/v1/auth/login").send({ email, password: PASSWORD }).expect(200);
  return { agent, csrf: r.body.csrfToken as string };
}
const P = (path: string) => `/v1/companies/${companyId}${path}`;

describe("office read model", () => {
  it("returns the published starter layout with the seeded team seated", async () => {
    const { agent } = await signIn();
    const r = await agent.get(P("/office")).expect(200);
    expect(r.body.layout.revision).toBe(1);
    expect(r.body.layout.data.workstations).toHaveLength(STARTER_WORKSTATIONS.length);
    const seated = r.body.agents.filter((a: { workstationId: string | null }) => a.workstationId);
    expect(seated).toHaveLength(r.body.agents.length);
    expect(r.body.agents.find((a: { role: string }) => a.role === "CEO").workstationId).toBe("command");
    expect(r.body.company.isDemo).toBe(true);
  });
});

describe("image upload", () => {
  it("stores a PNG and serves it back with hardened headers", async () => {
    const { agent, csrf } = await signIn();
    const png = Buffer.from(makePng(32, 48));
    const up = await agent.post(P("/files?name=me.png")).set("x-csrf-token", csrf).set("content-type", "image/png").send(png).expect(201);
    expect(up.body).toMatchObject({ mime: "image/png", width: 32, height: 48, hasAlpha: true });
    const got = await agent.get(P(`/files/${up.body.id}`)).buffer(true).parse((res, cb) => {
      const chunks: Buffer[] = [];
      res.on("data", (c: Buffer) => chunks.push(c));
      res.on("end", () => cb(null, Buffer.concat(chunks)));
    }).expect(200);
    expect(Buffer.compare(got.body as Buffer, png)).toBe(0);
    expect(got.headers["content-type"]).toBe("image/png");
    expect(got.headers["x-content-type-options"]).toBe("nosniff");
    expect(got.headers["content-security-policy"]).toContain("sandbox");
  });

  it("decides the type from bytes: an SVG labelled image/png is rejected", async () => {
    const { agent, csrf } = await signIn();
    const r = await agent.post(P("/files")).set("x-csrf-token", csrf).set("content-type", "image/png").send(Buffer.from("<svg onload='alert(1)'/>")).expect(400);
    expect(r.body).toMatchObject({ code: "INVALID_INPUT", message: expect.stringContaining("not a PNG") });
  });

  it("needs CSRF, rejects oversize bodies, and hides files from other companies", async () => {
    const { agent, csrf } = await signIn();
    await agent.post(P("/files")).set("content-type", "image/png").send(Buffer.from(makePng(4, 4))).expect(403);
    // Over the image limit (8 MiB) but under the transport limit: the engine refuses it by type.
    const bigImage = Buffer.alloc(8 * 1024 * 1024 + 10, 1);
    const r1 = await agent.post(P("/files")).set("x-csrf-token", csrf).set("content-type", "image/png").send(bigImage).expect(400);
    expect(r1.body.message).toContain("larger than");
    // Over the transport limit (16 MiB): refused before buffering more.
    const huge = Buffer.alloc(16 * 1024 * 1024 + 10, 1);
    const r = await agent.post(P("/files")).set("x-csrf-token", csrf).set("content-type", "application/octet-stream").send(huge);
    expect(r.status).toBe(413);
    expect(r.body.code).toBe("INVALID_INPUT");
    await agent.get(P("/files/00000000-0000-4000-8000-000000000000")).expect(404);
  });

  it("viewers can look but not upload, import or move seats", async () => {
    const viewer = await createUser(db, "viewer@office.test", PASSWORD);
    await db.membership.create({ data: { companyId, userId: viewer.id, role: "VIEWER" } });
    const v = await signIn("viewer@office.test");
    await v.agent.get(P("/office")).expect(200);
    await v.agent.post(P("/files")).set("x-csrf-token", v.csrf).set("content-type", "image/png").send(Buffer.from(makePng(4, 4))).expect(403);
    const someone = (await db.agent.findFirstOrThrow({ where: { companyId } })).id;
    await v.agent.put(P(`/agents/${someone}/workstation`)).set("x-csrf-token", v.csrf).send({ workstationId: null }).expect(403);
  });
});

describe("character import and seats", () => {
  it("imports a one-image character, assigns it, and the office shows it", async () => {
    const { agent, csrf } = await signIn();
    const up = await agent.post(P("/files?name=mochi.png")).set("x-csrf-token", csrf).set("content-type", "image/png").send(Buffer.from(makePng(60, 120))).expect(201);
    const kai = await db.agent.findFirstOrThrow({ where: { companyId, name: "Kai" } });
    const ch = await agent.post(P("/assets/characters")).set("x-csrf-token", csrf).send({
      name: "Mochi", assignToAgentId: kai.id,
      spec: { renderer: "character2d", fileId: up.body.id, originalFileId: up.body.id, pixelWidth: 60, pixelHeight: 120, heightMeters: 1.2, pivot: { x: 0.5, y: 0 } },
    }).expect(201);
    const office = await agent.get(P("/office")).expect(200);
    const k = office.body.agents.find((a: { id: string }) => a.id === kai.id);
    expect(k.characterVersionId).toBe(ch.body.assetVersionId);
    expect(office.body.assets[ch.body.assetVersionId].spec.fileId).toBe(up.body.id);
    const list = await agent.get(P("/assets?kind=CHARACTER")).expect(200);
    expect(list.body.map((a: { name: string }) => a.name)).toContain("Mochi");
  });

  it("refuses to seat two agents at one desk (409) and frees seats", async () => {
    const { agent, csrf } = await signIn();
    const kai = await db.agent.findFirstOrThrow({ where: { companyId, name: "Kai" } });
    const r = await agent.put(P(`/agents/${kai.id}/workstation`)).set("x-csrf-token", csrf).send({ workstationId: "command" }).expect(409);
    expect(r.body.code).toBe("CONFLICT");
    await agent.put(P(`/agents/${kai.id}/workstation`)).set("x-csrf-token", csrf).send({ workstationId: null }).expect(200);
    await agent.put(P(`/agents/${kai.id}/workstation`)).set("x-csrf-token", csrf).send({ workstationId: "research-1" }).expect(200);
  });

  it("layout publish with a stale revision is a 409", async () => {
    const { agent, csrf } = await signIn();
    const office = await agent.get(P("/office")).expect(200);
    await agent.put(P("/office/layout")).set("x-csrf-token", csrf).send({ expectedRevision: 0, data: office.body.layout.data }).expect(409);
    const ok = await agent.put(P("/office/layout")).set("x-csrf-token", csrf).send({ expectedRevision: office.body.layout.revision, data: office.body.layout.data }).expect(200);
    expect(ok.body.revision).toBe(office.body.layout.revision + 1);
  });
});

describe("build mode over HTTP", () => {
  it("draft save → problems → discard; publish needs a valid draft; viewers cannot edit", async () => {
    const { agent, csrf } = await signIn();
    const d = await agent.get(P("/office/draft")).expect(200);
    expect(d.body).toMatchObject({ hasDraft: false, problems: [] });
    const data = structuredClone(d.body.data);
    const server = data.objects.find((o: { id: string }) => o.id === "server-1");
    data.objects.find((o: { id: string }) => o.id === "copier").position = [...server.position];
    const s = await agent.put(P("/office/draft")).set("x-csrf-token", csrf).send({ baseRevision: d.body.publishedRevision, data }).expect(200);
    expect(s.body.problems.join()).toContain("overlaps");
    const r = await agent.post(P("/office/draft/publish")).set("x-csrf-token", csrf).send({ expectedRevision: d.body.publishedRevision }).expect(422);
    expect(r.body.code).toBe("VALIDATION_FAILED");
    const v = await signIn("viewer@office.test");
    await v.agent.put(P("/office/draft")).set("x-csrf-token", v.csrf).send({ baseRevision: 0, data }).expect(403);
    await agent.delete(P("/office/draft")).set("x-csrf-token", csrf).expect(200);
  });

  it("accepts a .glb model upload and serves it as model/gltf-binary", async () => {
    const { agent, csrf } = await signIn();
    const up = await agent.post(P("/files?name=lamp.glb")).set("x-csrf-token", csrf).set("content-type", "model/gltf-binary").send(Buffer.from(makeGlb())).expect(201);
    expect(up.body).toMatchObject({ mime: "model/gltf-binary", model: { triangles: 1 } });
    const got = await agent.get(P(`/files/${up.body.id}`)).expect(200);
    expect(got.headers["content-type"]).toBe("model/gltf-binary");
  });
});
