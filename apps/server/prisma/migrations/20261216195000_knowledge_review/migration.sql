CREATE TYPE "knowledge_review_decision" AS ENUM ('STILL_VALID', 'NEEDS_REVIEW');

-- Make the reviewed snapshot/document pair a database invariant.
CREATE UNIQUE INDEX "uk_doc_version_doc_id" ON "document_version"("doc_id", "id");

CREATE TABLE "document_knowledge_governance" (
    "doc_id" VARCHAR(36) NOT NULL,
    "maintainer_id" VARCHAR(36),
    "assignment_revision" INTEGER NOT NULL DEFAULT 1,

    CONSTRAINT "document_knowledge_governance_pkey" PRIMARY KEY ("doc_id")
);

CREATE TABLE "document_knowledge_review" (
    "id" VARCHAR(36) NOT NULL,
    "sequence" BIGSERIAL NOT NULL,
    "doc_id" VARCHAR(36) NOT NULL,
    "snapshot_id" VARCHAR(36) NOT NULL,
    "reviewer_id" VARCHAR(36) NOT NULL,
    "reviewer_membership_id" VARCHAR(36) NOT NULL,
    "assignment_revision" INTEGER NOT NULL,
    "content_digest" VARCHAR(64) NOT NULL,
    "decision" "knowledge_review_decision" NOT NULL,
    "note" VARCHAR(500),
    "reviewed_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3),

    CONSTRAINT "document_knowledge_review_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "idx_knowledge_governance_maintainer" ON "document_knowledge_governance"("maintainer_id");
CREATE INDEX "idx_knowledge_review_doc_sequence" ON "document_knowledge_review"("doc_id", "sequence" DESC);
CREATE INDEX "idx_knowledge_review_snapshot" ON "document_knowledge_review"("doc_id", "snapshot_id");

ALTER TABLE "document_knowledge_governance" ADD CONSTRAINT "document_knowledge_governance_doc_id_fkey" FOREIGN KEY ("doc_id") REFERENCES "document"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "document_knowledge_governance" ADD CONSTRAINT "document_knowledge_governance_maintainer_id_fkey" FOREIGN KEY ("maintainer_id") REFERENCES "user"("id") ON DELETE SET NULL ON UPDATE CASCADE;
ALTER TABLE "document_knowledge_review" ADD CONSTRAINT "document_knowledge_review_doc_id_snapshot_id_fkey" FOREIGN KEY ("doc_id", "snapshot_id") REFERENCES "document_version"("doc_id", "id") ON DELETE CASCADE ON UPDATE CASCADE;
