/** Re-export authenticated review DTOs under the reader feature's local names. */
export type {
  KnowledgeReviewSummary as KnowledgeReviewProjection,
  KnowledgeReviewResponse,
  KnowledgeReviewQueryResponse,
  RecordKnowledgeReviewRequest as RecordKnowledgeReviewInput,
} from '@syncnote/shared';
