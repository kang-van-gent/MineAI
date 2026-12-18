import { validateLayout, type ResolvedVersion } from "@aicos/company-core";
import {
  ApplyAssetVersionDto, AssetKind, AssetSpecSchema, AssignCharacterDto, AssignWorkstationDto, CreateAssetDto, CreateAssetVersionDto, CreateCharacterDto, LayoutDataSchema,
  PublishDraftDto, PublishLayoutDto, SaveDraftDto,
  type AssetSpec, type LayoutData,
} from "@aicos/contracts";
import { Prisma, type Db, type Tx } from "@aicos/db";
import { assertOwner, type Ctx } from "./context";
import { DomainError, invalid, notFound } from "./errors";
import { buildStarterLayout, STARTER_ASSETS } from "./office-starter";
import { audit, emitEvent, json, withCompanyTx } from "./tx";

const by = (ctx: Ctx) => `${ctx.actor.type}:${ctx.actor.id}`;

const isUnique = (e: unknown) => e instanceof Prisma.PrismaClientKnownRequestError && e.code === "P2002";

/**
 * Gives a company its starter office: built-in procedural assets (version 1 each) and a published
 * layout. Idempotent per company. Called for every new company, so nothing here assumes one company
 * or a fixed team size.
 */
export async function provisionOffice(tx: Tx, ctx: Ctx): Promise<{ layoutId: string }> {
  const company = await tx.company.findUniqueOrThrow({ where: { id: ctx.companyId }, select: { activeLayoutId: true } });
  if (company.activeLayoutId) return { layoutId: company.activeLayoutId };
  const refs = new Map<string, { assetId: string; versionId: string }>();
  for (const a of STARTER_ASSETS) {
    const spec = AssetSpecSchema.parse({ renderer: "procedural", footprint: a.footprint, parts: a.parts, points: a.points ?? [], walkable: a.walkable ?? false });
    const asset = await tx.asset.upsert({
      where: { companyId_key: { companyId: ctx.companyId, key: a.key } },
      update: {},
      create: { companyId: ctx.companyId, key: a.key, kind: a.kind, name: a.name, builtin: true },
    });
    let v = await tx.assetVersion.findFirst({ where: { assetId: asset.id }, orderBy: { version: "desc" } });
    if (!v) {
      v = await tx.assetVersion.create({
        data: { assetId: asset.id, companyId: ctx.companyId, version: 1, spec: json(spec), license: json({ type: "builtin-original", source: "AI Company OS starter kit", attribution: "" }), createdBy: by(ctx) },
      });
      await tx.asset.update({ where: { id: asset.id }, data: { currentVersionId: v.id } });
    }
    refs.set(a.key, { assetId: asset.id, versionId: v.id });
  }
  const data = buildStarterLayout(refs);
  const layout = await tx.officeLayout.create({ data: { companyId: ctx.companyId, name: "Main office" } });
  await publishInTx(tx, ctx, layout.id, 0, data, "starter office");
  await tx.company.update({ where: { id: ctx.companyId }, data: { activeLayoutId: layout.id } });
  return { layoutId: layout.id };
}

async function resolveVersions(tx: Tx | Db, companyId: string, ids: string[]): Promise<Map<string, ResolvedVersion & { key: string; name: string; version: number }>> {
  const rows = await tx.assetVersion.findMany({ where: { companyId, id: { in: [...new Set(ids)] } }, include: { asset: { select: { kind: true, key: true, name: true } } } });
  return new Map(rows.map((r) => [r.id, { assetId: r.assetId, kind: r.asset.kind, key: r.asset.key, name: r.asset.name, version: r.version, spec: r.spec as unknown as AssetSpec }]));
}

async function activeLayout(tx: Tx | Db, companyId: string) {
  const c = await tx.company.findUnique({ where: { id: companyId }, select: { activeLayoutId: true } });
  if (!c?.activeLayoutId) throw notFound("office layout");
  const layout = await tx.officeLayout.findUnique({ where: { id: c.activeLayoutId } });
  if (!layout?.publishedRevisionId) throw notFound("office layout");
  const rev = await tx.layoutRevision.findUniqueOrThrow({ where: { id: layout.publishedRevisionId } });
  return { layout, revision: rev, data: LayoutDataSchema.parse(rev.data) };
}

/** Validates and publishes atomically. Occupied workstations cannot silently disappear. */
async function publishInTx(tx: Tx, ctx: Ctx, layoutId: string, expectedRevision: number, data: LayoutData, note: string) {
  const layout = await tx.officeLayout.findFirst({ where: { id: layoutId, companyId: ctx.companyId } });
  if (!layout) throw notFound("office layout");
  if (layout.revision !== expectedRevision) throw new DomainError("VERSION_CONFLICT", "the office layout changed since you loaded it; reload and retry", { currentRevision: layout.revision });
  const versions = await resolveVersions(tx, ctx.companyId, data.objects.map((o) => o.assetVersionId));
  const problems = validateLayout(data, versions);
  if (problems.length) throw new DomainError("VALIDATION_FAILED", "layout is not valid", problems);
  const kept = new Set(data.workstations.map((w) => w.id));
  const orphaned = await tx.agent.findMany({ where: { companyId: ctx.companyId, workstationId: { not: null } }, select: { id: true, name: true, workstationId: true } });
  const lost = orphaned.filter((a) => !kept.has(a.workstationId!));
  if (lost.length) throw new DomainError("VALIDATION_FAILED", "layout removes occupied workstations; reassign these agents first", lost.map((a) => `${a.name} → ${a.workstationId}`));
  const revision = layout.revision + 1;
  const rev = await tx.layoutRevision.create({ data: { layoutId, companyId: ctx.companyId, revision, data: json(data), note, createdBy: by(ctx) } });
  await tx.officeLayout.update({ where: { id: layoutId }, data: { revision, publishedRevisionId: rev.id } });
  await emitEvent(tx, ctx, { type: "office.layout_published", aggregateType: "office_layout", aggregateId: layoutId, payload: { layoutId, revision, objects: data.objects.length, workstations: data.workstations.length } });
  await audit(tx, ctx, { action: "office.layout_publish", targetType: "office_layout", targetId: layoutId, diff: { revision, note } });
  return { layoutId, revision };
}

export async function publishLayout(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const dto = PublishLayoutDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const { layout } = await activeLayout(tx, ctx.companyId);
    return publishInTx(tx, ctx, layout.id, dto.expectedRevision, dto.data, dto.note ?? "");
  });
}

/** Scene read model: published layout, every asset version it (or an agent) needs, and agents' real state. */
export async function getOffice(db: Db, companyId: string) {
  const { layout, data } = await activeLayout(db, companyId);
  const [company, agents, open] = await Promise.all([
    db.company.findUniqueOrThrow({ where: { id: companyId }, select: { controlState: true, controlReason: true, isDemo: true } }),
    db.agent.findMany({
      where: { companyId, status: { not: "ARCHIVED" } }, orderBy: { createdAt: "asc" },
      select: { id: true, name: true, role: true, status: true, executionStatus: true, workstationId: true, characterVersionId: true, version: true, department: { select: { id: true, name: true } } },
    }),
    db.task.groupBy({ by: ["assigneeAgentId"], where: { companyId, state: { in: ["QUEUED", "RUNNING", "WAITING_HUMAN", "WAITING_QUOTA", "WAITING_RUNTIME", "WAITING_APPROVAL", "CANCEL_REQUESTED"] } }, _count: { _all: true } }),
  ]);
  const versionIds = [...data.objects.map((o) => o.assetVersionId), ...agents.flatMap((a) => (a.characterVersionId ? [a.characterVersionId] : []))];
  const versions = await resolveVersions(db, companyId, versionIds);
  const openBy = new Map(open.map((o) => [o.assigneeAgentId, o._count._all]));
  return {
    layout: { id: layout.id, name: layout.name, revision: layout.revision, data },
    assets: Object.fromEntries([...versions].map(([id, v]) => [id, { versionId: id, ...v }])),
    agents: agents.map((a) => ({ ...a, openTasks: openBy.get(a.id) ?? 0 })),
    company,
  };
}

export async function assignWorkstation(db: Db, ctx: Ctx, agentId: string, raw: unknown) {
  assertOwner(ctx);
  const dto = AssignWorkstationDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const agent = await tx.agent.findFirst({ where: { id: agentId, companyId: ctx.companyId } });
    if (!agent) throw notFound("agent");
    if (agent.status === "ARCHIVED") throw new DomainError("ILLEGAL_TRANSITION", "archived agents have no workstation");
    if (dto.workstationId) {
      const { data } = await activeLayout(tx, ctx.companyId);
      if (!data.workstations.some((w) => w.id === dto.workstationId)) throw invalid(`workstation "${dto.workstationId}" is not in the published layout`);
      const holder = await tx.agent.findFirst({ where: { companyId: ctx.companyId, workstationId: dto.workstationId, id: { not: agentId } }, select: { name: true } });
      if (holder) throw new DomainError("CONFLICT", `workstation is used by ${holder.name}; free it first`);
    }
    if (agent.workstationId === dto.workstationId) return agent;
    let updated;
    try {
      updated = await tx.agent.update({ where: { id: agentId }, data: { workstationId: dto.workstationId } });
    } catch (e) {
      if (isUnique(e)) throw new DomainError("CONFLICT", "workstation was just taken; reload");
      throw e;
    }
    await emitEvent(tx, ctx, { type: "agent.workstation_assigned", aggregateType: "agent", aggregateId: agentId, payload: { agentId, workstationId: dto.workstationId, previous: agent.workstationId } });
    await audit(tx, ctx, { action: "agent.workstation_assign", targetType: "agent", targetId: agentId, diff: { from: agent.workstationId, to: dto.workstationId } });
    return updated;
  });
}

async function setCharacterInTx(tx: Tx, ctx: Ctx, agentId: string, versionId: string | null) {
  const agent = await tx.agent.findFirst({ where: { id: agentId, companyId: ctx.companyId } });
  if (!agent) throw notFound("agent");
  if (versionId) {
    const v = await tx.assetVersion.findFirst({ where: { id: versionId, companyId: ctx.companyId }, include: { asset: true } });
    if (!v || v.asset.kind !== "CHARACTER") throw invalid("character asset version not found in this company");
    if (v.asset.archivedAt) throw invalid("character is archived");
  }
  if (agent.characterVersionId === versionId) return agent;
  // Appearance only: tasks, memory, role and runtime are untouched (spec §11.1 step 6).
  const updated = await tx.agent.update({ where: { id: agentId }, data: { characterVersionId: versionId } });
  await emitEvent(tx, ctx, { type: "agent.character_assigned", aggregateType: "agent", aggregateId: agentId, payload: { agentId, characterVersionId: versionId, previous: agent.characterVersionId } });
  await audit(tx, ctx, { action: "agent.character_assign", targetType: "agent", targetId: agentId, diff: { from: agent.characterVersionId, to: versionId } });
  return updated;
}

export async function setAgentCharacter(db: Db, ctx: Ctx, agentId: string, raw: unknown) {
  assertOwner(ctx);
  const dto = AssignCharacterDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, (tx) => setCharacterInTx(tx, ctx, agentId, dto.assetVersionId));
}

/** File-backed specs must reference this company's files of the right type (and, for images, size). */
async function checkSpecFiles(tx: Tx, ctx: Ctx, spec: AssetSpec) {
  if (spec.renderer === "procedural") return null;
  const f = await tx.storedFile.findFirst({ where: { id: spec.fileId, companyId: ctx.companyId } });
  if (!f) throw invalid("file not found in this company; upload it first");
  if (spec.renderer === "glb") {
    if (f.mime !== "model/gltf-binary") throw invalid("a 3D model asset needs a .glb file");
    return f.id;
  }
  if (!f.mime.startsWith("image/")) throw invalid("this asset needs an image file");
  if (f.width !== spec.pixelWidth || f.height !== spec.pixelHeight) throw invalid(`image is ${f.width}×${f.height}px but the spec says ${spec.pixelWidth}×${spec.pixelHeight}px`);
  if (spec.renderer === "character2d" && spec.originalFileId) {
    const o = await tx.storedFile.findFirst({ where: { id: spec.originalFileId, companyId: ctx.companyId } });
    if (!o) throw invalid("original image not found in this company");
  }
  return f.id;
}

function slug(s: string) {
  return s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "character";
}

/** One-image import result: a CHARACTER asset (version 1), optionally assigned straight away. */
export async function createCharacter(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const dto = CreateCharacterDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const fileId = await checkSpecFiles(tx, ctx, dto.spec);
    const base = `character.${slug(dto.name)}`;
    const taken = await tx.asset.count({ where: { companyId: ctx.companyId, key: { startsWith: base } } });
    const asset = await tx.asset.create({ data: { companyId: ctx.companyId, key: taken ? `${base}-${taken + 1}` : base, kind: "CHARACTER", name: dto.name } });
    const v = await tx.assetVersion.create({ data: { assetId: asset.id, companyId: ctx.companyId, version: 1, spec: json(dto.spec), license: json(dto.license), fileId, createdBy: by(ctx) } });
    await tx.asset.update({ where: { id: asset.id }, data: { currentVersionId: v.id } });
    await emitEvent(tx, ctx, { type: "asset.created", aggregateType: "asset", aggregateId: asset.id, payload: { assetId: asset.id, kind: "CHARACTER", name: dto.name, versionId: v.id } });
    await audit(tx, ctx, { action: "asset.create", targetType: "asset", targetId: asset.id, diff: { kind: "CHARACTER", name: dto.name, license: dto.license } });
    if (dto.assignToAgentId) await setCharacterInTx(tx, ctx, dto.assignToAgentId, v.id);
    return { assetId: asset.id, assetVersionId: v.id, key: asset.key };
  });
}

async function applyInTx(tx: Tx, ctx: Ctx, assetId: string, versionId: string) {
  const asset = await tx.asset.findFirst({ where: { id: assetId, companyId: ctx.companyId } });
  if (!asset) throw notFound("asset");
  const v = await tx.assetVersion.findFirst({ where: { id: versionId, assetId } });
  if (!v) throw notFound("asset version");
  if (asset.kind === "CHARACTER") {
    const users = await tx.agent.findMany({ where: { companyId: ctx.companyId, character: { assetId } }, select: { id: true } });
    for (const a of users) await setCharacterInTx(tx, ctx, a.id, versionId);
    return { agentsUpdated: users.length };
  }
  const { layout, data } = await activeLayout(tx, ctx.companyId);
  let changed = 0;
  const next: LayoutData = {
    ...data,
    objects: data.objects.map((o) => {
      if (o.assetId !== assetId || o.assetVersionId === versionId) return o;
      changed++;
      return { ...o, assetVersionId: versionId };
    }),
  };
  if (!changed) return { objectsUpdated: 0, revision: layout.revision };
  const r = await publishInTx(tx, ctx, layout.id, layout.revision, next, `${asset.name} → v${v.version}`);
  return { objectsUpdated: changed, revision: r.revision };
}

/** Replace art (or geometry) of an asset as a new immutable version; optionally apply it right away. */
export async function createAssetVersion(db: Db, ctx: Ctx, assetId: string, raw: unknown) {
  assertOwner(ctx);
  const dto = CreateAssetVersionDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const asset = await tx.asset.findFirst({ where: { id: assetId, companyId: ctx.companyId } });
    if (!asset) throw notFound("asset");
    if (asset.archivedAt) throw invalid("asset is archived");
    const isChar = asset.kind === "CHARACTER";
    if (isChar !== (dto.spec.renderer === "character2d")) throw invalid(isChar ? "characters need a character2d spec" : "furniture needs a procedural, sprite2d or glb spec");
    const fileId = await checkSpecFiles(tx, ctx, dto.spec);
    const last = await tx.assetVersion.findFirst({ where: { assetId }, orderBy: { version: "desc" } });
    const prevLicense = last?.license ?? { type: "other", source: "", attribution: "" };
    const v = await tx.assetVersion.create({
      data: { assetId, companyId: ctx.companyId, version: (last?.version ?? 0) + 1, spec: json(dto.spec), license: json(dto.license ?? prevLicense), fileId, createdBy: by(ctx) },
    });
    await tx.asset.update({ where: { id: assetId }, data: { currentVersionId: v.id } });
    await emitEvent(tx, ctx, { type: "asset.version_created", aggregateType: "asset", aggregateId: assetId, payload: { assetId, versionId: v.id, version: v.version, renderer: dto.spec.renderer } });
    await audit(tx, ctx, { action: "asset.version_create", targetType: "asset", targetId: assetId, diff: { version: v.version, renderer: dto.spec.renderer, apply: dto.apply } });
    const applied = dto.apply ? await applyInTx(tx, ctx, assetId, v.id) : null;
    return { assetVersionId: v.id, version: v.version, applied };
  });
}

/** Points the office (furniture) or every agent using it (character) at a chosen version — also used to revert. */
export async function applyAssetVersion(db: Db, ctx: Ctx, assetId: string, raw: unknown) {
  assertOwner(ctx);
  const dto = ApplyAssetVersionDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const r = await applyInTx(tx, ctx, assetId, dto.assetVersionId);
    await tx.asset.update({ where: { id: assetId }, data: { currentVersionId: dto.assetVersionId } });
    return r;
  });
}

export async function listAssets(db: Db, companyId: string, kind?: string) {
  const k = kind && (AssetKind as readonly string[]).includes(kind) ? (kind as AssetKind) : undefined;
  const assets = await db.asset.findMany({
    where: { companyId, archivedAt: null, ...(k ? { kind: k } : {}) },
    orderBy: [{ kind: "asc" }, { name: "asc" }],
    include: { versions: { orderBy: { version: "desc" }, select: { id: true, version: true, spec: true, license: true, createdAt: true, createdBy: true } } },
  });
  const { data } = await activeLayout(db, companyId).catch(() => ({ data: null as LayoutData | null }));
  const inLayout = new Map<string, number>();
  for (const o of data?.objects ?? []) inLayout.set(o.assetVersionId, (inLayout.get(o.assetVersionId) ?? 0) + 1);
  const agentUse = await db.agent.groupBy({ by: ["characterVersionId"], where: { companyId, status: { not: "ARCHIVED" }, characterVersionId: { not: null } }, _count: { _all: true } });
  const agentsBy = new Map(agentUse.map((g) => [g.characterVersionId, g._count._all]));
  return assets.map((a) => ({
    ...a,
    versions: a.versions.map((v) => ({ ...v, placedInLayout: inLayout.get(v.id) ?? 0, usedByAgents: agentsBy.get(v.id) ?? 0 })),
  }));
}

/** New placeable asset from owner art: a 2D prop image or a GLB model. */
export async function createAsset(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const dto = CreateAssetDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const fileId = await checkSpecFiles(tx, ctx, dto.spec);
    const base = `${dto.spec.renderer === "glb" ? "model" : "prop"}.${slug(dto.name)}`;
    const taken = await tx.asset.count({ where: { companyId: ctx.companyId, key: { startsWith: base } } });
    const asset = await tx.asset.create({ data: { companyId: ctx.companyId, key: taken ? `${base}-${taken + 1}` : base, kind: dto.kind, name: dto.name } });
    const v = await tx.assetVersion.create({ data: { assetId: asset.id, companyId: ctx.companyId, version: 1, spec: json(dto.spec), license: json(dto.license), fileId, createdBy: by(ctx) } });
    await tx.asset.update({ where: { id: asset.id }, data: { currentVersionId: v.id } });
    await emitEvent(tx, ctx, { type: "asset.created", aggregateType: "asset", aggregateId: asset.id, payload: { assetId: asset.id, kind: dto.kind, name: dto.name, versionId: v.id } });
    await audit(tx, ctx, { action: "asset.create", targetType: "asset", targetId: asset.id, diff: { kind: dto.kind, name: dto.name, renderer: dto.spec.renderer, license: dto.license } });
    return { assetId: asset.id, assetVersionId: v.id, key: asset.key };
  });
}

// ---------------------------------------------------------------- build mode drafts

async function problemsFor(tx: Tx | Db, companyId: string, data: LayoutData) {
  const versions = await resolveVersions(tx, companyId, data.objects.map((o) => o.assetVersionId));
  const problems = validateLayout(data, versions);
  const kept = new Set(data.workstations.map((w) => w.id));
  const seated = await tx.agent.findMany({ where: { companyId, workstationId: { not: null } }, select: { name: true, workstationId: true } });
  for (const a of seated) if (!kept.has(a.workstationId!)) problems.push(`removes ${a.workstationId}, where ${a.name} sits; reassign ${a.name} first`);
  return { problems, versions };
}

/** The owner's draft (or the published layout when there is none) with live validation results. */
export async function getDraft(db: Db, companyId: string) {
  const { layout, data: published } = await activeLayout(db, companyId);
  const hasDraft = layout.draft !== null;
  const data = hasDraft ? LayoutDataSchema.parse(layout.draft) : published;
  const { problems, versions } = await problemsFor(db, companyId, data);
  return {
    layoutId: layout.id,
    publishedRevision: layout.revision,
    baseRevision: hasDraft ? layout.draftBaseRevision ?? layout.revision : layout.revision,
    hasDraft,
    stale: hasDraft && layout.draftBaseRevision !== layout.revision,
    updatedAt: layout.draftUpdatedAt,
    data,
    problems,
    assets: Object.fromEntries([...versions].map(([id, v]) => [id, { versionId: id, ...v }])),
  };
}

/** Autosave target. Any well-formed layout is accepted (problems are reported, not enforced). */
export async function saveDraft(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const dto = SaveDraftDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const { layout } = await activeLayout(tx, ctx.companyId);
    await tx.officeLayout.update({ where: { id: layout.id }, data: { draft: json(dto.data), draftBaseRevision: dto.baseRevision, draftUpdatedAt: new Date(), draftUpdatedBy: by(ctx) } });
    const { problems } = await problemsFor(tx, ctx.companyId, dto.data);
    return { saved: true, problems, stale: dto.baseRevision !== layout.revision, publishedRevision: layout.revision };
  });
}

export async function discardDraft(db: Db, ctx: Ctx) {
  assertOwner(ctx);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const { layout } = await activeLayout(tx, ctx.companyId);
    if (layout.draft === null) return { discarded: false };
    await tx.officeLayout.update({ where: { id: layout.id }, data: { draft: Prisma.DbNull, draftBaseRevision: null, draftUpdatedAt: null, draftUpdatedBy: null } });
    await audit(tx, ctx, { action: "office.draft_discard", targetType: "office_layout", targetId: layout.id });
    return { discarded: true };
  });
}

/** Draft → validate → publish atomically; refuses a draft built on an older revision. */
export async function publishDraft(db: Db, ctx: Ctx, raw: unknown) {
  assertOwner(ctx);
  const dto = PublishDraftDto.parse(raw);
  return withCompanyTx(db, ctx.companyId, async (tx) => {
    const { layout } = await activeLayout(tx, ctx.companyId);
    if (layout.draft === null) throw new DomainError("VALIDATION_FAILED", "there is no draft to publish");
    if (layout.draftBaseRevision !== layout.revision) {
      throw new DomainError("VERSION_CONFLICT", "the office was published since this draft started; discard the draft or rebuild it on the latest layout", { currentRevision: layout.revision, draftBaseRevision: layout.draftBaseRevision });
    }
    const data = LayoutDataSchema.parse(layout.draft);
    const r = await publishInTx(tx, ctx, layout.id, dto.expectedRevision, data, dto.note ?? "build mode");
    await tx.officeLayout.update({ where: { id: layout.id }, data: { draft: Prisma.DbNull, draftBaseRevision: null, draftUpdatedAt: null, draftUpdatedBy: null } });
    return r;
  });
}
