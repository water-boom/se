/** Internal team knowledge governance, separate from freeze lock and historical reviewAt reminders. */
export const KNOWLEDGE_REVIEW_DECISIONS = [
  "STILL_VALID",
  "NEEDS_REVIEW",
] as const;
export type KnowledgeReviewDecision =
  (typeof KNOWLEDGE_REVIEW_DECISIONS)[number];

export interface KnowledgeReviewSummary {
  status: "UNVERIFIED" | "VERIFIED" | "NEEDS_REVIEW";
  reason?: "EXPIRED" | "CONTENT_CHANGED" | "MAINTAINER_UNAVAILABLE";
  maintainerId?: string;
  reviewedAt?: string;
  expiresAt?: string | null;
}

export interface KnowledgeReviewResponse {
  knowledgeReview: KnowledgeReviewSummary;
  canAssignMaintainer: boolean;
  canRecordReview: boolean;
  reviewableSnapshotId?: string;
  assignableMaintainerIds?: string[];
}

export interface KnowledgeReviewQueryResponse {
  items: Array<{ docId: string; knowledgeReview: KnowledgeReviewSummary }>;
}

export interface AssignKnowledgeMaintainerRequest {
  maintainerId: string | null;
}

export interface RecordKnowledgeReviewRequest {
  decision: KnowledgeReviewDecision;
  snapshotId?: string;
  note?: string;
  expiresAt?: string | null;
}

export interface KnowledgeReviewQueryRequest {
  docIds: string[];
}
