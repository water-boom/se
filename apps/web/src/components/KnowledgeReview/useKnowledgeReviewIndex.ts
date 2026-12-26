import { useEffect, useState } from 'react';
import { formatApiErrorMessage } from '../../lib/errorMessage';
import { apiClient } from '../../services/apiClient';
import type { KnowledgeReviewProjection } from '../../services/knowledgeReview';

const QUERY_PAGE_SIZE = 100;
const EMPTY_REVIEWS: ReadonlyMap<string, KnowledgeReviewProjection> = new Map();

export async function readKnowledgeReviewIndex(docIds: string[], signal?: AbortSignal) {
  const ids = [...new Set(docIds.filter(Boolean))];
  const index = new Map<string, KnowledgeReviewProjection>();
  for (let i = 0; i < ids.length; i += QUERY_PAGE_SIZE) {
    if (signal?.aborted) break;
    const page = ids.slice(i, i + QUERY_PAGE_SIZE);
    const { items } = await apiClient.queryKnowledgeReviews(page, signal);
    if (!Array.isArray(items)) throw new Error('核验响应不完整，请重试');
    const pageIds = new Set(page);
    for (const item of items) {
      if (item?.knowledgeReview && pageIds.has(item.docId)) index.set(item.docId, item.knowledgeReview);
    }
  }
  return index;
}

export function useKnowledgeReviewIndex(
  docs: readonly { id: string; updatedAt?: string | null }[],
  enabled: boolean,
  scopeKey = '',
) {
  const docKey = JSON.stringify(docs.map(({ id, updatedAt }) => [id, updatedAt ?? '']).sort());
  const [attempt, setAttempt] = useState(0);
  const queryKey = JSON.stringify([docKey, scopeKey, attempt, enabled]);
  const [state, setState] = useState<{
    key: string;
    reviews: ReadonlyMap<string, KnowledgeReviewProjection>;
    error: string;
  }>();

  useEffect(() => {
    if (!enabled || docKey === '[]') return;
    const docsForRequest = JSON.parse(docKey) as [string, string][];
    const controller = new AbortController();
    void readKnowledgeReviewIndex(docsForRequest.map(([id]) => id), controller.signal)
      .then((reviews) => {
        if (!controller.signal.aborted) setState({ key: queryKey, reviews, error: '' });
      })
      .catch((error: unknown) => {
        if (!controller.signal.aborted) {
          setState({
            key: queryKey,
            reviews: EMPTY_REVIEWS,
            error: formatApiErrorMessage(error, '核验状态暂不可用'),
          });
        }
      });
    return () => controller.abort();
  }, [docKey, enabled, queryKey]);

  const matches = enabled && state?.key === queryKey;
  return {
    reviews: matches ? state.reviews : EMPTY_REVIEWS,
    error: matches ? state.error : '',
    loading: enabled && docKey !== '[]' && !matches,
    refresh: () => setAttempt((value) => value + 1),
  };
}
