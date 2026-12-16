import { Prisma } from "@prisma/client";
import type { KnowledgeReviewDecision } from "@syncnote/shared";

// PostgreSQL JSONB canonicalizes object key order while preserving array order.
// Legacy presentation metadata and transient CRDT internals are not reviewable body content.
const canonicalAst = (input: Prisma.Sql) => Prisma.sql`
  CASE WHEN jsonb_typeof(${input}) = 'object'
    THEN COALESCE(
      NULLIF(${input} - ARRAY['meta', '_syncnoteYjsState', '_syncnoteResetId'], '{}'::jsonb),
      '{"type":"doc","content":[]}'::jsonb
    )
    ELSE '{"type":"doc","content":[]}'::jsonb
  END
`;
const documentAst = canonicalAst(Prisma.sql`d.content_ast`);
const snapshotAst = canonicalAst(Prisma.sql`v.content_ast`);
const digest = (
  title: Prisma.Sql,
  ast: Prisma.Sql,
  md: Prisma.Sql,
) => Prisma.sql`
  encode(sha256(convert_to(jsonb_build_array(${title}, ${ast}, ${md})::text, 'UTF8')), 'hex')
`;
const documentDigest = digest(
  Prisma.sql`d.title`,
  documentAst,
  Prisma.sql`d.content_md`,
);
const snapshotDigest = digest(
  Prisma.sql`v.title`,
  snapshotAst,
  Prisma.sql`v.content_md`,
);

export interface ReviewSnapshot {
  id: string;
  contentDigest: string;
}

export async function findReviewSnapshot(
  tx: Prisma.TransactionClient,
  docId: string,
  snapshotId?: string,
): Promise<ReviewSnapshot | undefined> {
  const rows = await tx.$queryRaw<ReviewSnapshot[]>`
    WITH target AS MATERIALIZED (
      SELECT d.id, d.title, d.content_md, ${documentAst} AS ast, ${documentDigest} AS digest
      FROM document AS d
      WHERE d.id = ${docId} AND NOT d.is_deleted
    )
    SELECT v.id, t.digest AS "contentDigest"
    FROM target AS t
    JOIN document_version AS v ON v.doc_id = t.id
    WHERE v.title = t.title AND v.content_md = t.content_md
      AND ${snapshotAst} = t.ast AND ${snapshotDigest} = t.digest
      ${snapshotId ? Prisma.sql`AND v.id = ${snapshotId}` : Prisma.empty}
    ORDER BY v.version_num DESC
    LIMIT 1
  `;
  return rows[0];
}

export interface LatestKnowledgeReview {
  docId: string;
  reviewerMembershipId: string;
  assignmentRevision: number;
  decision: KnowledgeReviewDecision;
  reviewedAt: Date;
  expiresAt: Date | null;
  contentMatches: boolean;
}

/** One indexed latest record per readable chapter; no AST/Markdown transferred out of PG. */
export async function latestKnowledgeReviews(
  tx: Prisma.TransactionClient,
  docIds: string[],
  at: Date,
): Promise<Map<string, LatestKnowledgeReview>> {
  if (!docIds.length) return new Map();
  const rows = await tx.$queryRaw<LatestKnowledgeReview[]>`
    SELECT
      d.id AS "docId",
      r.reviewer_membership_id AS "reviewerMembershipId",
      r.assignment_revision AS "assignmentRevision",
      r.decision,
      r.reviewed_at AS "reviewedAt",
      r.expires_at AS "expiresAt",
      CASE
        WHEN r.decision = 'STILL_VALID' AND (r.expires_at IS NULL OR r.expires_at > (${at.toISOString()}::timestamptz AT TIME ZONE 'UTC'))
        THEN r.content_digest = ${documentDigest}
        ELSE false
      END AS "contentMatches"
    FROM document AS d
    CROSS JOIN LATERAL (
      SELECT * FROM document_knowledge_review AS r
      WHERE r.doc_id = d.id
      ORDER BY r.sequence DESC
      LIMIT 1
    ) AS r
    WHERE NOT d.is_deleted AND d.id IN (${Prisma.join(docIds)})
  `;
  return new Map(rows.map((row) => [row.docId, row]));
}
