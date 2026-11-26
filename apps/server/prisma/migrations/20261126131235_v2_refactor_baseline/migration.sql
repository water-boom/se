-- DropForeignKey
ALTER TABLE "comment" DROP CONSTRAINT "comment_author_id_fkey";

-- AlterTable
ALTER TABLE "comment" ADD COLUMN     "guest_name" VARCHAR(50),
ADD COLUMN     "share_id" VARCHAR(36),
ALTER COLUMN "author_id" DROP NOT NULL;

-- AlterTable
ALTER TABLE "document" ADD COLUMN     "cover" VARCHAR(512),
ADD COLUMN     "icon" VARCHAR(50),
ADD COLUMN     "lock_reason" VARCHAR(255),
ADD COLUMN     "locked_at" TIMESTAMP(3);

-- AlterTable
ALTER TABLE "document_share" ADD COLUMN     "disable_copy" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "user_favorite" ALTER COLUMN "rank" SET DEFAULT 'h00000';

-- AlterTable
ALTER TABLE "workspace" ADD COLUMN     "storage_quota_bytes" BIGINT NOT NULL DEFAULT 1073741824;

-- CreateTable
CREATE TABLE "document_collab_state" (
    "doc_id" VARCHAR(36) NOT NULL,
    "yjs_state" BYTEA,
    "collab_revision" VARCHAR(36) NOT NULL,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "document_collab_state_pkey" PRIMARY KEY ("doc_id")
);

-- AddForeignKey
ALTER TABLE "document_collab_state" ADD CONSTRAINT "document_collab_state_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "document"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment" ADD CONSTRAINT "comment_author_id_fkey" FOREIGN KEY ("author_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comment" ADD CONSTRAINT "comment_share_id_fkey" FOREIGN KEY ("share_id") REFERENCES "document_share"("id") ON DELETE SET NULL ON UPDATE CASCADE;
