CREATE TABLE "workspace_invitation" (
  "id" VARCHAR(36) PRIMARY KEY,
  "issuer_id" VARCHAR(36) NOT NULL REFERENCES "workspace_member"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "token_hash" VARCHAR(64) NOT NULL UNIQUE,
  "role" VARCHAR(20) NOT NULL CHECK ("role" IN ('VIEWER', 'EDITOR')),
  "expires_at" TIMESTAMP(3) NOT NULL
);
CREATE INDEX "workspace_invitation_issuer_id_idx" ON "workspace_invitation"("issuer_id");
