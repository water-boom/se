-- Keep document-scoped audit history after a document is purged/dissolved.
-- AuditLog.docId is already nullable; switch the FK action from CASCADE to SET NULL.

ALTER TABLE "audit_log" DROP CONSTRAINT IF EXISTS "audit_log_doc_id_fkey";
ALTER TABLE "audit_log"
  ADD CONSTRAINT "audit_log_doc_id_fkey"
  FOREIGN KEY ("doc_id") REFERENCES "document"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
