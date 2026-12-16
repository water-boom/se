import type { KnowledgeReviewProjection } from '../../services/knowledgeReview';

export type KnowledgeReviewDisplayStatus = KnowledgeReviewProjection['status'] | 'UNKNOWN';

export function isDocReviewDue(reviewAt: string | null | undefined, nowMs = Date.now()): boolean {
  if (!reviewAt) return false;
  const timestamp = Date.parse(reviewAt);
  return Number.isFinite(timestamp) && timestamp <= nowMs;
}

/** A freeze is not evidence. A missing projection must not imply a successful review. */
export function resolveKnowledgeReviewStatus(
  review: KnowledgeReviewProjection | undefined,
  legacyReviewAt?: string | null,
  nowMs = Date.now(),
): KnowledgeReviewDisplayStatus {
  if (review?.status === 'VERIFIED') {
    if (review.expiresAt && !Number.isFinite(Date.parse(review.expiresAt))) return 'UNKNOWN';
    return isDocReviewDue(review.expiresAt, nowMs) ? 'NEEDS_REVIEW' : 'VERIFIED';
  }
  if (review?.status === 'NEEDS_REVIEW' || isDocReviewDue(legacyReviewAt, nowMs)) return 'NEEDS_REVIEW';
  return review?.status === 'UNVERIFIED' ? 'UNVERIFIED' : 'UNKNOWN';
}

export function describeReviewReason(reason?: string | null): string | null {
  switch (reason) {
    case 'EXPIRED':
      return '上次核验已过有效期。';
    case 'CONTENT_CHANGED':
      return '正文版本已变更，需要重新核验。';
    case 'MAINTAINER_UNAVAILABLE':
      return '维护人已不再符合条件，请重新指派。';
    default:
      return null;
  }
}
