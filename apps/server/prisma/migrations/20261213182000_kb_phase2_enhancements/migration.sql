-- AlterTable
ALTER TABLE "document" ADD COLUMN "review_at" TIMESTAMP(3);

-- CreateIndex
CREATE INDEX "idx_doc_ws_review_at" ON "document"("workspace_id", "review_at");

-- AlterTable
ALTER TABLE "document_share" ADD COLUMN "include_children" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "workspace_template" (
    "id" VARCHAR(36) NOT NULL,
    "workspace_id" VARCHAR(36) NOT NULL,
    "title" VARCHAR(120) NOT NULL,
    "description" VARCHAR(255) NOT NULL DEFAULT '',
    "category" VARCHAR(50) NOT NULL DEFAULT '团队规范',
    "icon" VARCHAR(50),
    "content_ast" JSONB NOT NULL DEFAULT '{"type":"doc","content":[]}',
    "created_by" VARCHAR(36) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "workspace_template_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "idx_ws_template_ws_updated" ON "workspace_template"("workspace_id", "updated_at");

-- AddForeignKey
ALTER TABLE "workspace_template" ADD CONSTRAINT "workspace_template_workspace_id_fkey" FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "workspace_template" ADD CONSTRAINT "workspace_template_created_by_fkey" FOREIGN KEY ("created_by") REFERENCES "user"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
