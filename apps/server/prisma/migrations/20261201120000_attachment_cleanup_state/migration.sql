ALTER TABLE "attachment" ADD COLUMN "removed_at" TIMESTAMP(3);
CREATE INDEX "idx_attachment_removed" ON "attachment"("removed_at", "id");
