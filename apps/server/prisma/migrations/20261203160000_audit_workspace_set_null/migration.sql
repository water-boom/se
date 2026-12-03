-- Keep workspace audit history after the workspace is dissolved.
-- AuditLog.workspaceId is already nullable; switch the FK action from CASCADE to SET NULL.

ALTER TABLE "audit_log" DROP CONSTRAINT IF EXISTS "audit_log_workspace_id_fkey";
ALTER TABLE "audit_log"
  ADD CONSTRAINT "audit_log_workspace_id_fkey"
  FOREIGN KEY ("workspace_id") REFERENCES "workspace"("id")
  ON DELETE SET NULL ON UPDATE CASCADE;
