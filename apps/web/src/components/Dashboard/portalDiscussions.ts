import type { CommentDto } from '@syncnote/shared';

export const PORTAL_DISCUSSION_BATCH_SIZE = 8;
export const PORTAL_DISCUSSION_CONCURRENCY = 3;
const EXCERPT_LIMIT = 100;

type DiscussionPreview = {
  excerpt: string;
  author: string;
  startedAt: string;
  replyCount: number;
};

export type PortalDiscussionOutcome =
  | { docId: string; status: 'ok'; unresolved: number; preview?: DiscussionPreview }
  | { docId: string; status: 'failed' };

function toPreview(comment: CommentDto): DiscussionPreview {
  const text = Array.from(comment.content.trim().replace(/\s+/g, ' '));
  const pending = [...(comment.replies ?? [])];
  let replyCount = 0;
  while (pending.length) {
    const reply = pending.pop();
    if (!reply) continue;
    replyCount++;
    for (const child of reply.replies ?? []) pending.push(child);
  }
  return {
    author: comment.authorName?.trim() || comment.guestName?.trim() || '未署名',
    excerpt: text.slice(0, EXCERPT_LIMIT).join('') + (text.length > EXCERPT_LIMIT ? '…' : ''),
    startedAt: comment.createdAt,
    replyCount,
  };
}

/** Only root threads are actionable; a reply is not an additional unresolved question. */
export function summarizePortalDiscussions(docId: string, comments: CommentDto[]): PortalDiscussionOutcome {
  if (
    !Array.isArray(comments) ||
    comments.some((item) => !item || item.docId !== docId || typeof item.isResolved !== 'boolean')
  ) {
    throw new Error('讨论响应不完整');
  }
  let unresolved = 0;
  let mostRecent: CommentDto | undefined;
  for (const comment of comments) {
    if (comment.isResolved || comment.parentId) continue;
    unresolved++;
    if (!mostRecent || (Date.parse(comment.createdAt) || 0) > (Date.parse(mostRecent.createdAt) || 0)) {
      mostRecent = comment;
    }
  }
  return { docId, status: 'ok', unresolved, preview: mostRecent ? toPreview(mostRecent) : undefined };
}

export async function scanPortalDiscussions(
  docIds: readonly string[],
  fetchComments: (docId: string, signal: AbortSignal) => Promise<CommentDto[]>,
  signal: AbortSignal,
  inCurrentScope: () => boolean = () => true,
): Promise<PortalDiscussionOutcome[]> {
  const batch = [...new Set(docIds)].filter(Boolean).slice(0, PORTAL_DISCUSSION_BATCH_SIZE);
  const outcomes = new Map<string, PortalDiscussionOutcome>();
  let next = 0;
  const scanWorker = async () => {
    while (next < batch.length && !signal.aborted && inCurrentScope()) {
      const id = batch[next++];
      try {
        const comments = await fetchComments(id, signal);
        if (!signal.aborted && inCurrentScope()) outcomes.set(id, summarizePortalDiscussions(id, comments));
      } catch {
        if (!signal.aborted && inCurrentScope()) outcomes.set(id, { docId: id, status: 'failed' });
      }
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(batch.length, PORTAL_DISCUSSION_CONCURRENCY) }, scanWorker),
  );
  return batch.flatMap((docId) => {
    const outcome = outcomes.get(docId);
    return outcome ? [outcome] : [];
  });
}
