import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LayoutDataSchema, yawQuat, type LayoutData } from "@aicos/contracts";
import { beforeAll, describe, expect, it } from "vitest";
import {
  assignWorkstation, createAsset, discardDraft, getDraft, getOffice, LocalFileStorage, publishDraft, publishLayout, saveDraft, systemCtx, uploadFile,
} from "../src";
import { db, fixture, type Fixture } from "./helpers";
import { makeGlb, makePng } from "./images";

const storage = new LocalFileStorage(mkdtempSync(join(tmpdir(), "aicos-builder-")));
let f: Fixture;
beforeAll(async () => { f = await fixture(); });

const clone = (d: LayoutData) => LayoutDataSchema.parse(structuredClone(d));

describe("build mode drafts", () => {
  it("saves invalid drafts, reports problems, and only publishes when valid", async () => {
    const start = await getDraft(db, f.companyId);
    expect(start.hasDraft).toBe(false);
    expect(start.problems).toEqual([]);

    // Move the copier onto the first server cabinet: allowed in a draft, reported as a problem.
    const bad = clone(start.data);
    const server = bad.objects.find((o) => o.id === "server-1")!;
    bad.objects.find((o) => o.id === "copier")!.position = [...server.position];
    const saved = await saveDraft(db, f.ctx, { baseRevision: start.publishedRevision, data: bad });
    expect(saved.problems.join()).toContain("overlaps");
    expect((await getDraft(db, f.companyId)).hasDraft).toBe(true);
    // The live office is untouched by drafts.
    expect((await getOffice(db, f.companyId)).layout.revision).toBe(start.publishedRevision);
    await expect(publishDraft(db, f.ctx, { expectedRevision: start.publishedRevision })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });

    // Fix it: rotate and move the copier somewhere free, add a plant.
    const good = clone(start.data);
    const copier = good.objects.find((o) => o.id === "copier")!;
    copier.position = [1.4, 0, 0.45];
    copier.rotation = yawQuat(0);
    const plant = good.objects.find((o) => o.id === "plant-corner")!;
    good.objects.push({ ...plant, id: "plant-new", position: [6, 0, 4.2] });
    await saveDraft(db, f.ctx, { baseRevision: start.publishedRevision, data: good });
    const r = await publishDraft(db, f.ctx, { expectedRevision: start.publishedRevision });
    expect(r.revision).toBe(start.publishedRevision + 1);
    const after = await getOffice(db, f.companyId);
    expect(after.layout.data.objects.some((o) => o.id === "plant-new")).toBe(true);
    expect((await getDraft(db, f.companyId)).hasDraft).toBe(false); // draft cleared on publish
  });

  it("refuses a stale draft after someone else published, and can discard", async () => {
    const d = await getDraft(db, f.companyId);
    await saveDraft(db, f.ctx, { baseRevision: d.publishedRevision, data: d.data });
    const o = await getOffice(db, f.companyId);
    await publishLayout(db, f.ctx, { expectedRevision: o.layout.revision, data: o.layout.data }); // a concurrent publish
    const stale = await getDraft(db, f.companyId);
    expect(stale.stale).toBe(true);
    await expect(publishDraft(db, f.ctx, { expectedRevision: o.layout.revision + 1 })).rejects.toMatchObject({ code: "VERSION_CONFLICT" });
    expect(await discardDraft(db, f.ctx)).toEqual({ discarded: true });
    expect((await getDraft(db, f.companyId)).hasDraft).toBe(false);
  });

  it("reports removing an occupied workstation and refuses publishing it", async () => {
    await assignWorkstation(db, f.ctx, f.agentId, { workstationId: "production-2" });
    const d = await getDraft(db, f.companyId);
    const data = clone(d.data);
    data.objects = data.objects.filter((o) => o.id !== "production-desk-2");
    data.workstations = data.workstations.filter((w) => w.id !== "production-2");
    const s = await saveDraft(db, f.ctx, { baseRevision: d.publishedRevision, data });
    expect(s.problems.join()).toContain("reassign");
    await expect(publishDraft(db, f.ctx, { expectedRevision: d.publishedRevision })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await discardDraft(db, f.ctx);
  });

  it("blocks a layout whose desks cannot be reached on foot", async () => {
    const o = await getOffice(db, f.companyId);
    const data = clone(o.layout.data);
    // Seal the command desk in with lockers in a ring around it.
    const locker = data.objects.find((x) => x.id === "locker-1")!;
    let n = 0;
    for (let x = 4.0; x <= 8.0; x += 0.62) for (const z of [0.6, 3.9]) data.objects.push({ ...locker, id: `seal-${n++}`, position: [x, 0, z] });
    for (let z = 0.6; z <= 3.9; z += 0.52) for (const x of [3.9, 8.1]) data.objects.push({ ...locker, id: `seal-${n++}`, position: [x, 0, z] });
    // Remove things inside that ring that would collide first.
    const inside = (p: number[]) => p[0]! > 3.6 && p[0]! < 8.4 && p[2]! > 0.3 && p[2]! < 4.2;
    data.objects = data.objects.filter((x) => x.id.startsWith("seal-") || x.id === "command-desk" || x.id === "chair-command" || !inside(x.position) || x.id.startsWith("rug") || x.id === "map");
    const p = await saveDraft(db, f.ctx, { baseRevision: o.layout.revision, data });
    expect(p.problems.join()).toMatch(/cannot be reached|overlaps/);
    await discardDraft(db, f.ctx);
  });
});

describe("owner props and models", () => {
  it("uploads a self-contained GLB and rejects unsafe ones", async () => {
    const ok = await uploadFile(db, f.ctx, storage, makeGlb(), "lamp.glb");
    expect(ok).toMatchObject({ mime: "model/gltf-binary", width: null, model: { triangles: 1, meshes: 1 } });
    await expect(uploadFile(db, f.ctx, storage, makeGlb({ externalUri: true }), "x.glb")).rejects.toMatchObject({ code: "INVALID_INPUT", message: expect.stringContaining("external") });
    await expect(uploadFile(db, f.ctx, storage, makeGlb({ extension: "KHR_draco_mesh_compression" }), "x.glb")).rejects.toMatchObject({ message: expect.stringContaining("unsupported") });
    const truncated = makeGlb().slice(0, 40);
    await expect(uploadFile(db, f.ctx, storage, truncated, "x.glb")).rejects.toMatchObject({ code: "INVALID_INPUT" });
  });

  it("creates placeable 2D props and models, owner only, with the right file types", async () => {
    const png = await uploadFile(db, f.ctx, storage, makePng(80, 120), "lamp.png");
    const glb = await uploadFile(db, f.ctx, storage, makeGlb(), "lamp.glb");
    const lic = { type: "owner-created", source: "test", attribution: "" };
    const prop = await createAsset(db, f.ctx, { name: "Floor lamp", kind: "DECORATION_2D", license: lic, spec: { renderer: "sprite2d", fileId: png.id, pixelWidth: 80, pixelHeight: 120, heightMeters: 1.6, footprint: [0.4, 0.4] } });
    expect(prop.key).toBe("prop.floor-lamp");
    const model = await createAsset(db, f.ctx, { name: "Floor lamp", kind: "DECORATION_3D", license: lic, spec: { renderer: "glb", fileId: glb.id, footprint: [0.4, 0.4], scale: 1.5 } });
    expect(model.key).toBe("model.floor-lamp");
    await expect(createAsset(db, f.ctx, { name: "Wrong", kind: "DECORATION_3D", license: lic, spec: { renderer: "glb", fileId: png.id, footprint: [0.4, 0.4] } })).rejects.toMatchObject({ code: "VALIDATION_FAILED" });
    await expect(createAsset(db, systemCtx(f.companyId), { name: "x", kind: "DECORATION_2D", license: lic, spec: { renderer: "sprite2d", fileId: png.id, pixelWidth: 80, pixelHeight: 120, heightMeters: 1, footprint: [1, 1] } })).rejects.toMatchObject({ code: "FORBIDDEN" });

    // Place the model through a draft and publish.
    const d = await getDraft(db, f.companyId);
    const data = clone(d.data);
    data.objects.push({ id: "lamp-1", assetId: model.assetId, assetVersionId: model.assetVersionId, floorId: "main", position: [6.0, 0, 6.0], rotation: [0, 0, 0, 1], scale: [1, 1, 1] });
    await saveDraft(db, f.ctx, { baseRevision: d.publishedRevision, data });
    await publishDraft(db, f.ctx, { expectedRevision: d.publishedRevision });
    const office = await getOffice(db, f.companyId);
    expect(office.assets[model.assetVersionId]?.spec.renderer).toBe("glb");
  });
});
