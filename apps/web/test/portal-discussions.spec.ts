import { describe, expect, it, vi } from 'vitest';
import type { CommentDto } from '@syncnote/shared';
import {
  PORTAL_DISCUSSION_BATCH_SIZE,
  PORTAL_DISCUSSION_CONCURRENCY,
  scanPortalDiscussions,
  summarizePortalDiscussions,
} from '../src/components/Dashboard/portalDiscussions';

function root(id: string, patch: Partial<CommentDto> = {}): CommentDto {
  return {
    id,
    docId: 'manual',
    parentId: null,
    anchorMarkId: null,
    content: '请填写脱敏后的复测结果。',
    isResolved: false,
    authorId: 'test-user',
    authorName: '测试同学',
    authorAvatar: null,
    createdAt: '2026-12-02T01:00:00Z',
    updatedAt: '2026-12-03T01:00:00Z',
    ...patch,
  };
}

describe('portal unresolved discussion discovery', () => {
  it('shows only real unresolved roots, uses the most recent root, and counts real nested replies', () => {
    const reply = root('reply', { parentId: 'new', replies: [root('reply2', { parentId: 'reply' })] });
    const outcome = summarizePortalDiscussions('manual', [
      root('old', { createdAt: '2026-11-10T01:00:00Z' }),
      root('closed', { isResolved: true, createdAt: '2026-12-03T01:00:00Z' }),
      root('new', { content: ' 请填写  编号。\n  不放账号。', replies: [reply] }),
    ]);
    expect(outcome).toEqual({
      docId: 'manual',
      status: 'ok',
      unresolved: 2,
      preview: {
        author: '测试同学',
        excerpt: '请填写 编号。 不放账号。',
        startedAt: '2026-12-02T01:00:00Z',
        replyCount: 2,
      },
    });
    expect(summarizePortalDiscussions('manual', [root('closed', { isResolved: true })])).toMatchObject({
      status: 'ok',
      unresolved: 0,
    });
  });

  it('derives participation only from this account’s roots or replies, including resolved threads', () => {
    const nested = root('nested', { parentId: 'reply', authorId: 'me', createdAt: '2026-12-06T08:00:00Z' });
    const comments = [
      root('my-open', { authorId: 'me' }),
      root('name-only', { authorName: 'My name', authorId: 'other', content: 'my name is only mentioned' }),
      root('resolved', { authorId: 'someone', isResolved: true, replies: [root('reply', { parentId: 'resolved', replies: [nested] })] }),
      root('foreign', { authorId: 'someone', replies: [root('bad-child', { docId: 'another-doc', authorId: 'me' })] }),
    ];
    expect(summarizePortalDiscussions('manual', comments, 'me')).toMatchObject({
      unresolved: 3,
      mine: { threads: 2, lastParticipatedAt: nested.createdAt, resolved: true, preview: { replyCount: 2 } },
    });
    expect(summarizePortalDiscussions('manual', comments, 'never-participated')).not.toHaveProperty('mine');
  });

  it('does not serve a mismatched response or confuse an API failure with zero discussions', async () => {
    const fetchComments = vi.fn(async (id: string) => {
      if (id === 'failure') throw new Error('offline');
      if (id === 'mismatch') return [root('old')];
      return [];
    });
    const outcomes = await scanPortalDiscussions(
      ['manual', 'failure', 'mismatch'],
      fetchComments,
      new AbortController().signal,
    );
    expect(outcomes.map((result) => [result.docId, result.status])).toEqual([
      ['manual', 'ok'],
      ['failure', 'failed'],
      ['mismatch', 'failed'],
    ]);
  });

  it('caps each user-triggered scan, deduplicates ids, and limits in-flight reads', async () => {
    let inFlight = 0;
    let maxInFlight = 0;
    const fetchComments = vi.fn(async () => {
      maxInFlight = Math.max(maxInFlight, ++inFlight);
      await new Promise((resolve) => setTimeout(resolve, 1));
      inFlight--;
      return [];
    });
    const docs = Array.from({ length: 24 }, (_, i) => String(i));
    const items = await scanPortalDiscussions(
      [docs[0], ...docs],
      fetchComments,
      new AbortController().signal,
    );
    expect(items.map((result) => result.docId)).toEqual(docs.slice(0, PORTAL_DISCUSSION_BATCH_SIZE));
    expect(fetchComments).toHaveBeenCalledTimes(PORTAL_DISCUSSION_BATCH_SIZE);
    expect(maxInFlight).toBe(PORTAL_DISCUSSION_CONCURRENCY);
  });

  it('does not publish late data or open another request after closing or leaving the authorized scope', async () => {
    for (const abort of [true, false]) {
      let current = true;
      const controller = new AbortController();
      const fetchComments = vi.fn(async () => {
        await Promise.resolve();
        if (abort) controller.abort();
        current = false;
        return [root('late')];
      });
      const results = await scanPortalDiscussions(
        ['manual', 'contract', 'cross-group', 'after-switch'],
        fetchComments,
        controller.signal,
        () => current,
      );
      expect(results).toEqual([]);
      expect(fetchComments).toHaveBeenCalledTimes(PORTAL_DISCUSSION_CONCURRENCY);
    }
  });
});
