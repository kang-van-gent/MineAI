-- CreateEnum
CREATE TYPE "AssetKind" AS ENUM ('FURNITURE', 'STRUCTURE', 'DECORATION_2D', 'DECORATION_3D', 'CHARACTER');

-- AlterTable
ALTER TABLE "companies" ADD COLUMN     "active_layout_id" UUID;

-- AlterTable
ALTER TABLE "agents" ADD COLUMN     "character_version_id" UUID,
ADD COLUMN     "workstation_id" TEXT;

-- CreateTable
CREATE TABLE "stored_files" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "sha256" TEXT NOT NULL,
    "mime" TEXT NOT NULL,
    "byte_size" INTEGER NOT NULL,
    "width" INTEGER NOT NULL,
    "height" INTEGER NOT NULL,
    "has_alpha" BOOLEAN NOT NULL,
    "storage_key" TEXT NOT NULL,
    "original_name" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stored_files_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "key" TEXT NOT NULL,
    "kind" "AssetKind" NOT NULL,
    "name" TEXT NOT NULL,
    "builtin" BOOLEAN NOT NULL DEFAULT false,
    "current_version_id" UUID,
    "archived_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "asset_versions" (
    "id" UUID NOT NULL,
    "asset_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "version" INTEGER NOT NULL,
    "spec" JSONB NOT NULL,
    "license" JSONB NOT NULL,
    "file_id" UUID,
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "asset_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "office_layouts" (
    "id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "name" TEXT NOT NULL,
    "revision" INTEGER NOT NULL DEFAULT 0,
    "published_revision_id" UUID,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "office_layouts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "layout_revisions" (
    "id" UUID NOT NULL,
    "layout_id" UUID NOT NULL,
    "company_id" UUID NOT NULL,
    "revision" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "note" TEXT NOT NULL DEFAULT '',
    "created_by" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "layout_revisions_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "stored_files_company_id_sha256_key" ON "stored_files"("company_id", "sha256");

-- CreateIndex
CREATE INDEX "assets_company_id_kind_idx" ON "assets"("company_id", "kind");

-- CreateIndex
CREATE UNIQUE INDEX "assets_company_id_key_key" ON "assets"("company_id", "key");

-- CreateIndex
CREATE INDEX "asset_versions_company_id_idx" ON "asset_versions"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "asset_versions_asset_id_version_key" ON "asset_versions"("asset_id", "version");

-- CreateIndex
CREATE INDEX "office_layouts_company_id_idx" ON "office_layouts"("company_id");

-- CreateIndex
CREATE UNIQUE INDEX "layout_revisions_layout_id_revision_key" ON "layout_revisions"("layout_id", "revision");

-- AddForeignKey
ALTER TABLE "agents" ADD CONSTRAINT "agents_character_version_id_fkey" FOREIGN KEY ("character_version_id") REFERENCES "asset_versions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "asset_versions" ADD CONSTRAINT "asset_versions_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "assets"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "layout_revisions" ADD CONSTRAINT "layout_revisions_layout_id_fkey" FOREIGN KEY ("layout_id") REFERENCES "office_layouts"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- ---------------------------------------------------------------- hand-written (not expressible in Prisma schema)

-- Company scoping for new tables.
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE;
ALTER TABLE "assets" ADD CONSTRAINT "assets_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE;
ALTER TABLE "asset_versions" ADD CONSTRAINT "asset_versions_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE;
ALTER TABLE "asset_versions" ADD CONSTRAINT "asset_versions_file_fk" FOREIGN KEY ("file_id") REFERENCES "stored_files"("id");
ALTER TABLE "office_layouts" ADD CONSTRAINT "office_layouts_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE;
ALTER TABLE "layout_revisions" ADD CONSTRAINT "layout_revisions_company_fk" FOREIGN KEY ("company_id") REFERENCES "companies"("id") ON DELETE CASCADE;

-- One agent per workstation per company.
CREATE UNIQUE INDEX "agents_one_per_workstation" ON "agents"("company_id", "workstation_id") WHERE "workstation_id" IS NOT NULL;

ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_size_chk" CHECK ("byte_size" > 0 AND "width" > 0 AND "height" > 0);
ALTER TABLE "asset_versions" ADD CONSTRAINT "asset_versions_version_chk" CHECK ("version" >= 1);
ALTER TABLE "layout_revisions" ADD CONSTRAINT "layout_revisions_revision_chk" CHECK ("revision" >= 1);

-- Published snapshots are immutable: layouts and agents pin them.
CREATE OR REPLACE FUNCTION aicos_snapshot_immutable() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    -- Cascade deletes of a whole company/asset/layout are allowed.
    RETURN OLD;
  END IF;
  RAISE EXCEPTION '% rows are immutable', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER asset_versions_immutable BEFORE UPDATE ON "asset_versions" FOR EACH ROW EXECUTE FUNCTION aicos_snapshot_immutable();
CREATE TRIGGER layout_revisions_immutable BEFORE UPDATE ON "layout_revisions" FOR EACH ROW EXECUTE FUNCTION aicos_snapshot_immutable();
