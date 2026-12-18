-- AlterTable
ALTER TABLE "stored_files" ALTER COLUMN "width" DROP NOT NULL,
ALTER COLUMN "height" DROP NOT NULL,
ALTER COLUMN "has_alpha" SET DEFAULT false;

-- AlterTable
ALTER TABLE "office_layouts" ADD COLUMN     "draft" JSONB,
ADD COLUMN     "draft_base_revision" INTEGER,
ADD COLUMN     "draft_updated_at" TIMESTAMPTZ(3),
ADD COLUMN     "draft_updated_by" TEXT;


-- hand-written: images keep positive dimensions; models have none.
ALTER TABLE "stored_files" DROP CONSTRAINT "stored_files_size_chk";
ALTER TABLE "stored_files" ADD CONSTRAINT "stored_files_size_chk" CHECK ("byte_size" > 0 AND (("width" IS NULL AND "height" IS NULL) OR ("width" > 0 AND "height" > 0)));
