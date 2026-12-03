-- Track persisted attachment upload lifecycle states independently from Redis TTL
ALTER TABLE "attachment" ADD COLUMN "status" VARCHAR(20) NOT NULL DEFAULT 'CONFIRMED';
CREATE INDEX "idx_attachment_status_created" ON "attachment"("status", "created_at");

-- Allow account-level authentication audit events before/outside workspace context
ALTER TABLE "audit_log" ALTER COLUMN "workspace_id" DROP NOT NULL;
