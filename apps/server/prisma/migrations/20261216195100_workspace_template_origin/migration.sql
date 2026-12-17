-- Retain verified origins for newly created templates. Existing rows remain unlinked.
ALTER TABLE "workspace_template" ADD COLUMN "source_document_id" VARCHAR(36);

CREATE INDEX "idx_ws_template_source_doc" ON "workspace_template"("source_document_id");

ALTER TABLE "workspace_template" ADD CONSTRAINT "workspace_template_source_document_id_fkey"
  FOREIGN KEY ("source_document_id") REFERENCES "document"("id") ON DELETE SET NULL ON UPDATE CASCADE;
