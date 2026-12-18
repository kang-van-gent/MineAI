import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LayoutDataSchema, type LayoutData } from "@aicos/contracts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  applyAssetVersion, archiveAgent, assignWorkstation, createAssetVersion, createCharacter, getOffice, listAssets, LocalFileStorage, publishLayout,
  readStoredFile, setAgentCharacter, STARTER_ASSETS, STARTER_WORKSTATIONS, systemCtx, uploadImage,
} from "../src";
import { db, fixture, reload, run, task, type Fixture } from "./helpers";
import { makePng, pngHeader } from "./images";
import { createTask } from "../src";

const storage = new LocalFileStorage(mkdtempSync(join(tmpdir(), "aicos-files-")));
const events = (companyId: string, type: string) => db.domainEvent.findMany({ where: { companyId, type }, orderBy: { seq: "asc" } });

let f: Fixture;
beforeAll(async () => { f = await fixture(); });
afterAll(async () => {});

describe("starter office provisioning (data-driven, per company)", () => {
  it("every new company gets its own published starter layout and versioned assets", async () => {
    const office = await getOffice(db, f.companyId);
    expect(office.layout.revision).toBe(1);
    expect(office.layout.data.workstations.map((w) => w.id)).toEqual(STARTER_WORKSTATIONS.map((w) => w.id));
    const assets = await listAssets(db, f.companyId);
    expect(assets.filter((a) => a.builtin)).toHaveLength(STARTER_ASSETS.length);
    // Every object resolves to a version in the payload, and all are procedural (no third-party art).
    for (const o of office.layout.data.objects) expect(office.assets[o.assetVersionId]?.spec.renderer).toBe("procedural");

    const g = await fixture();
    const other = await getOffice(db, g.companyId);
    expect(other.layout.id).not.toBe(office.layout.id);
    const mine = new Set(Object.keys(office.assets));
    expect(Object.keys(other.assets).some((id) => mine.has(id))).toBe(false);
    expect(await events(g.companyId, "office.layout_published")).toHaveLength(1);
  });
});

describe("workstations", () => {
  it("assigns, refuses double occupancy and unknown ids, frees the seat on archive", async () => {
    const a = f.agentId;
    const b = await f.makeAgent();
    await assignWorkstation(db, f.ctx, a, { workstationId: "research-1" });
    expect((await db.agent.findUniqueOrThrow({ where: { id: a } })).workstationId).toBe("research-1");
    await expect(assignWorkstation(db, f.ctx, b, { workstationId: "research-1" })).rejects.toMatchObject({ code: "CONFLICT" });
    await expect(assignWorkstation(db, f.ctx, b, { workstationId: "no-such-desk" })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(assignWorkstation(db, systemCtx(f.companyId), b, { workstationId: "research-2" })).rejects.toMatchObject({ code: "FORBIDDEN" });
    await assignWorkstation(db, f.ctx, b, { workstationId: "research-2" });
    const evs = await events(f.companyId, "agent.workstation_assigned");
    expect(evs.map((e) => (e.payload as any).workstationId)).toEqual(["research-1", "research-2"]);

    await archiveAgent(db, f.ctx, b, "CANCEL");
    expect((await db.agent.findUniqueOrThrow({ where: { id: b } })).workstationId).toBeNull();
    const c = await f.makeAgent();
    await assignWorkstation(db, f.ctx, c, { workstationId: "research-2" }); // reusable after archive
  });

  it("moving an agent's seat does not touch its tasks", async () => {
    const agent = await f.makeAgent();
    const t = await createTask(db, f.ctx, task(agent));
    await assignWorkstation(db, f.ctx, agent, { workstationId: "production-1" });
    const before = await reload(t.task.id);
    await assignWorkstation(db, f.ctx, agent, { workstationId: null });
    const after = await reload(t.task.id);
    expect(after.state).toBe(before.state);
    expect(after.version).toBe(before.version);
  });
});

describe("layout publishing", () => {
  const load = async () => {
    const o = await getOffice(db, f.companyId);
    return { rev: o.layout.revision, data: LayoutDataSchema.parse(structuredClone(o.layout.data)) as LayoutData };
  };

  it("publishes a moved desk as a new revision and keeps the old one", async () => {
    const { rev, data } = await load();
    const desk = data.objects.find((o) => o.id === "production-desk-4")!;
    desk.position = [desk.position[0], 0, desk.position[2] + 0.2];
    const r = await publishLayout(db, f.ctx, { expectedRevision: rev, data });
    expect(r.revision).toBe(rev + 1);
    const office = await getOffice(db, f.companyId);
    expect(office.layout.data.objects.find((o) => o.id === "production-desk-4")!.position[2]).toBeCloseTo(desk.position[2]);
    const old = await db.layoutRevision.findFirstOrThrow({ where: { layoutId: office.layout.id, revision: rev } });
    expect((old.data as any).objects.find((o: any) => o.id === "production-desk-4").position[2]).toBeCloseTo(desk.position[2] - 0.2);
  });

  it("rejects stale revisions, occupied-workstation removal, foreign assets and out-of-bounds objects", async () => {
    const { rev, data } = await load();
    await expect(publishLayout(db, f.ctx, { expectedRevision: rev - 1, data })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });

    await assignWorkstation(db, f.ctx, f.agentId, { workstationId: "research-1" }).catch(() => {});
    const noSeat = { ...data, workstations: data.workstations.filter((w) => w.id !== "research-1") };
    await expect(publishLayout(db, f.ctx, { expectedRevision: rev, data: noSeat })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });

    const g = await fixture();
    const foreign = (await getOffice(db, g.companyId)).layout.data.objects[0]!;
    const stolen = { ...data, objects: [...data.objects, { ...foreign, id: "stolen" }] };
    await expect(publishLayout(db, f.ctx, { expectedRevision: rev, data: stolen })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });

    const far = { ...data, objects: data.objects.map((o) => (o.id === "copier" ? { ...o, position: [40, 0, 40] as [number, number, number] } : o)) };
    await expect(publishLayout(db, f.ctx, { expectedRevision: rev, data: far })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });

    expect((await getOffice(db, f.companyId)).layout.revision).toBe(rev); // nothing half-published
  });
});

describe("one-image character import", () => {
  it("validates by content, dedupes, scopes files to the company", async () => {
    const png = makePng(64, 96);
    const up = await uploadImage(db, f.ctx, storage, png, "../../evil name.png");
    expect(up).toMatchObject({ mime: "image/png", width: 64, height: 96, hasAlpha: true });
    expect((await uploadImage(db, f.ctx, storage, png, "again.png")).id).toBe(up.id);
    const stored = await db.storedFile.findUniqueOrThrow({ where: { id: up.id } });
    expect(stored.originalName).not.toContain("/");

    await expect(uploadImage(db, f.ctx, storage, new TextEncoder().encode("<svg onload=alert(1)>"), "x.png")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(uploadImage(db, f.ctx, storage, new TextEncoder().encode("GIF89a......"), "x.gif")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(uploadImage(db, f.ctx, storage, pngHeader(5000, 10), "huge.png")).rejects.toMatchObject({ code: "INVALID_INPUT" });
    await expect(uploadImage(db, systemCtx(f.companyId), storage, png, "x.png")).rejects.toMatchObject({ code: "FORBIDDEN" });

    const back = await readStoredFile(db, storage, f.companyId, up.id);
    expect(Buffer.from(back.bytes).equals(Buffer.from(png))).toBe(true);
    const g = await fixture();
    await expect(readStoredFile(db, storage, g.companyId, up.id)).rejects.toMatchObject({ code: "NOT_FOUND" });
  });

  it("creates a character, assigns it, and replaces it without touching identity or tasks", async () => {
    const agent = await f.makeAgent();
    const t = await createTask(db, f.ctx, task(agent));
    const before = await db.agent.findUniqueOrThrow({ where: { id: agent } });
    const up = await uploadImage(db, f.ctx, storage, makePng(40, 80, [10, 200, 30, 255]), "mochi.png");
    const spec = { renderer: "character2d", fileId: up.id, originalFileId: up.id, pixelWidth: 40, pixelHeight: 80, heightMeters: 1.2, pivot: { x: 0.5, y: 0 } };

    await expect(createCharacter(db, f.ctx, { name: "Bad", spec: { ...spec, pixelWidth: 41 } })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    const ch = await createCharacter(db, f.ctx, { name: "Mochi", spec, assignToAgentId: agent });
    const after = await db.agent.findUniqueOrThrow({ where: { id: agent } });
    expect(after.characterVersionId).toBe(ch.assetVersionId);
    expect({ name: after.name, role: after.role, runtimeProfileId: after.runtimeProfileId, currentVersionId: after.currentVersionId, version: after.version })
      .toEqual({ name: before.name, role: before.role, runtimeProfileId: before.runtimeProfileId, currentVersionId: before.currentVersionId, version: before.version });
    expect((await reload(t.task.id)).version).toBe(t.task.version);

    const office = await getOffice(db, f.companyId);
    expect(office.agents.find((a) => a.id === agent)!.characterVersionId).toBe(ch.assetVersionId);
    expect(office.assets[ch.assetVersionId]!.spec.renderer).toBe("character2d");

    // Replace the image within the same identity: new version applied to every agent using it.
    const up2 = await uploadImage(db, f.ctx, storage, makePng(50, 100, [90, 20, 200, 255]), "mochi-v2.png");
    const v2 = await createAssetVersion(db, f.ctx, ch.assetId, { spec: { ...spec, fileId: up2.id, pixelWidth: 50, pixelHeight: 100 }, apply: true });
    expect(v2.applied).toEqual({ agentsUpdated: 1 });
    expect((await db.agent.findUniqueOrThrow({ where: { id: agent } })).characterVersionId).toBe(v2.assetVersionId);

    // Foreign character versions are rejected.
    const g = await fixture();
    await expect(setAgentCharacter(db, g.ctx, g.agentId, { assetVersionId: ch.assetVersionId })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    // Back to the generated placeholder.
    await setAgentCharacter(db, f.ctx, agent, { assetVersionId: null });
    expect((await events(f.companyId, "agent.character_assigned")).length).toBeGreaterThanOrEqual(3);
  });
});

describe("hybrid art: replace procedural furniture with an image", () => {
  it("pins layouts until applied, applies atomically, and can revert", async () => {
    const assets = await listAssets(db, f.companyId, "FURNITURE");
    const desk = assets.find((a) => a.key === "desk.research")!;
    const v1 = desk.versions[0]!;
    const v1Spec = v1.spec as any;
    const up = await uploadImage(db, f.ctx, storage, makePng(120, 90), "desk.png");
    const sprite = { renderer: "sprite2d", fileId: up.id, pixelWidth: 120, pixelHeight: 90, heightMeters: 1.1, footprint: v1Spec.footprint, points: v1Spec.points };

    await expect(createAssetVersion(db, f.ctx, desk.id, { spec: { renderer: "character2d", fileId: up.id, pixelWidth: 120, pixelHeight: 90 } })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });

    const before = await getOffice(db, f.companyId);
    const v2 = await createAssetVersion(db, f.ctx, desk.id, { spec: sprite, license: { type: "owner-created", source: "test", attribution: "" } });
    expect(v2.applied).toBeNull();
    let office = await getOffice(db, f.companyId);
    expect(office.layout.revision).toBe(before.layout.revision); // pinned: nothing changed yet

    const applied = await applyAssetVersion(db, f.ctx, desk.id, { assetVersionId: v2.assetVersionId });
    expect(applied).toMatchObject({ objectsUpdated: 4, revision: before.layout.revision + 1 });
    office = await getOffice(db, f.companyId);
    const desks = office.layout.data.objects.filter((o) => o.assetId === desk.id);
    expect(desks.every((o) => o.assetVersionId === v2.assetVersionId)).toBe(true);
    expect(office.assets[v2.assetVersionId]!.spec.renderer).toBe("sprite2d");
    // Workstations still resolve, because the sprite version kept the WORK points.
    expect(office.layout.data.workstations).toHaveLength(STARTER_WORKSTATIONS.length);

    await applyAssetVersion(db, f.ctx, desk.id, { assetVersionId: v1.id });
    office = await getOffice(db, f.companyId);
    expect(office.layout.data.objects.filter((o) => o.assetId === desk.id).every((o) => o.assetVersionId === v1.id)).toBe(true);
  });

  it("a sprite without the WORK point cannot be applied while desks are workstations", async () => {
    const desk = (await listAssets(db, f.companyId, "FURNITURE")).find((a) => a.key === "desk.production")!;
    const up = await uploadImage(db, f.ctx, storage, makePng(30, 30), "pointless.png");
    await expect(createAssetVersion(db, f.ctx, desk.id, {
      spec: { renderer: "sprite2d", fileId: up.id, pixelWidth: 30, pixelHeight: 30, heightMeters: 1, footprint: [1.5, 0.8], points: [] }, apply: true,
    })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    // The whole command rolled back: no orphan version.
    expect((await db.assetVersion.count({ where: { assetId: desk.id } }))).toBe(1);
  });

  it("published snapshots are immutable in the database", async () => {
    const v = await db.assetVersion.findFirstOrThrow({ where: { companyId: f.companyId } });
    await expect(db.$executeRaw`UPDATE asset_versions SET spec = '{}'::jsonb WHERE id = ${v.id}::uuid`).rejects.toThrow(/immutable/);
    const r = await db.layoutRevision.findFirstOrThrow({ where: { companyId: f.companyId } });
    await expect(db.$executeRaw`UPDATE layout_revisions SET note = 'x' WHERE id = ${r.id}::uuid`).rejects.toThrow(/immutable/);
  });
});

describe("scene state comes from business state", () => {
  it("the office read model reflects real execution status after a mock run", async () => {
    const agent = await f.makeAgent();
    const t = await createTask(db, f.ctx, task(agent));
    let office = await getOffice(db, f.companyId);
    expect(office.agents.find((a) => a.id === agent)).toMatchObject({ executionStatus: "QUEUED", openTasks: 1 });
    await run(f.companyId, t.task.id);
    office = await getOffice(db, f.companyId);
    expect(office.agents.find((a) => a.id === agent)).toMatchObject({ executionStatus: "IDLE", openTasks: 0 });
    const completed = await db.domainEvent.findFirst({ where: { companyId: f.companyId, type: "task.completed", aggregateId: t.task.id } });
    expect((completed!.payload as any).agentId).toBe(agent);
  });
});
