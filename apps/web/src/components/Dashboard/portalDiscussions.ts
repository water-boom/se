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

type MyDiscussionPreview = {
  threads: number;
  lastParticipatedAt: string;
  resolved: boolean;
  preview: DiscussionPreview;
};

export type PortalDiscussionOutcome =
  | {
      docId: string;
      status: 'ok';
      unresolved: number;
      preview?: DiscussionPreview;
      mine?: MyDiscussionPreview;
    }
  | { docId: string; status: 'failed' };

const at = (date: string) => Date.parse(date) || 0;

function describeThread(comment: CommentDto, userId?: string) {
  const text = Array.from(comment.content.trim().replace(/\s+/g, ' '));
  const pending = [...(comment.replies ?? [])];
  const visited = new Set([comment.id]);
  let replyCount = 0;
  let myLatest = userId && comment.authorId === userId ? comment.createdAt : undefined;
  while (pending.length) {
    const reply = pending.pop();
    if (!reply || reply.docId !== comment.docId || visited.has(reply.id)) continue;
    visited.add(reply.id);
    replyCount++;
    if (userId && reply.authorId === userId && (myLatest === undefined || at(reply.createdAt) > at(myLatest))) {
      myLatest = reply.createdAt;
    }
    for (const child of reply.replies ?? []) pending.push(child);
  }
  return {
    myLatest,
    preview: {
      author: comment.authorName?.trim() || comment.guestName?.trim() || '未署名',
      excerpt: text.slice(0, EXCERPT_LIMIT).join('') + (text.length > EXCERPT_LIMIT ? '…' : ''),
      startedAt: comment.createdAt,
      replyCount,
    },
  };
}

/** Only root threads are actionable. Participation requires the current account to have authored a root or reply. */
export function summarizePortalDiscussions(
  docId: string,
  comments: CommentDto[],
  userId?: string,
): PortalDiscussionOutcome {
  if (
    !Array.isArray(comments) ||
    comments.some((item) => !item || item.docId !== docId || typeof item.isResolved !== 'boolean')
  ) {
    throw new Error('讨论响应不完整');
  }
  let unresolved = 0;
  let latestOpen: DiscussionPreview | undefined;
  let mine: MyDiscussionPreview | undefined;
  let mineCount = 0;
  for (const comment of comments) {
    if (comment.parentId) continue;
    // Do not retain complete bodies or reply lists in the workbench scan.
    const summary = !comment.isResolved || userId ? describeThread(comment, userId) : undefined;
    if (!comment.isResolved && summary) {
      unresolved++;
      if (!latestOpen || at(summary.preview.startedAt) > at(latestOpen.startedAt)) latestOpen = summary.preview;
    }
    if (summary?.myLatest !== undefined) {
      mineCount++;
      if (!mine || at(summary.myLatest) > at(mine.lastParticipatedAt)) {
        mine = { threads: 0, lastParticipatedAt: summary.myLatest, resolved: comment.isResolved, preview: summary.preview };
      }
    }
  }
  return {
    docId,
    status: 'ok',
    unresolved,
    ...(latestOpen ? { preview: latestOpen } : {}),
    ...(mine ? { mine: { ...mine, threads: mineCount } } : {}),
  };
}

export async function scanPortalDiscussions(
  docIds: readonly string[],
  fetchComments: (docId: string, signal: AbortSignal) => Promise<CommentDto[]>,
  signal: AbortSignal,
  inCurrentScope: () => boolean = () => true,
  userId?: string,
): Promise<PortalDiscussionOutcome[]> {
  const batch = [...new Set(docIds)].filter(Boolean).slice(0, PORTAL_DISCUSSION_BATCH_SIZE);
  const outcomes = new Map<string, PortalDiscussionOutcome>();
  let next = 0;
  const scanWorker = async () => {
    while (next < batch.length && !signal.aborted && inCurrentScope()) {
      const id = batch[next++];
      try {
        const comments = await fetchComments(id, signal);
        if (!signal.aborted && inCurrentScope()) outcomes.set(id, summarizePortalDiscussions(id, comments, userId));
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
