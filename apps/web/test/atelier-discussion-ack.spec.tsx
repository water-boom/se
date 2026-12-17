import { Schema } from '@tiptap/pm/model';
import type { Editor } from '@tiptap/react';
import { DocPermission, type CommentDto } from '@syncnote/shared';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';
import { DocumentQASection } from '../src/components/Editor/DocumentQASection';
import {
  contentWithDiscussionQuote, discussionSelectionIssue, liveDiscussionAnchorIds, persistThenPlaceAnchor,
} from '../src/components/Editor/discussionAnchors';
import { createDiscussionSession } from '../src/components/Editor/discussionSession';

const defer = <T,>() => {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
};
const time = '2026-12-17T08:40:00.000Z';
const sample = (id: string, fields?: Partial<CommentDto>): CommentDto => ({
  id, docId: 'try-1', parentId: null, anchorMarkId: null, content: '同样的问题',
  isResolved: false, authorId: 'practice-editor', authorName: '合成编辑者',
  authorAvatar: null, replies: [], createdAt: time, updatedAt: time, ...fields,
});
const schema = new Schema({
  nodes: { doc: { content: 'paragraph+' }, paragraph: { content: 'text*' }, text: {} },
  marks: { comment: { attrs: { commentId: {} } } },
});
const viewed = schema.node('doc', null, [schema.node('paragraph', null, [schema.text('签到   分组')])]);

afterEach(() => { vi.restoreAllMocks(); });

describe('discussion acknowledgement and quote truth', () => {
  it('does not write a shared anchor even if a denied submission is still pending after leaving', async () => {
    const rest = defer<CommentDto>();
    const place = vi.fn(() => true);
    const session = createDiscussionSession();
    const quote = { doc: viewed, from: 1, to: 3, text: '签到' };
    session.changeText('检查该项');
    session.changeQuote(quote);
    const attempt = session.begin({ kind: 'post' })!;
    const previous = persistThenPlaceAnchor(() => rest.promise, place).catch((error: Error) => {
      session.settle(attempt, { ok: false, message: error.message });
    });
    const afterLeaving = createDiscussionSession();
    afterLeaving.changeText('下一页的问题');
    expect(place).not.toHaveBeenCalled();
    rest.reject(new Error('没有保存'));
    await previous;
    expect(place).not.toHaveBeenCalled();
    expect(session.getSnapshot().draft).toMatchObject({ text: '检查该项', quote });
    expect(afterLeaving.getSnapshot().draft.text).toBe('下一页的问题');
    expect(liveDiscussionAnchorIds(viewed).size).toBe(0);
  });

  it('keeps a successful late response as a readable quote without claiming a live anchor', async () => {
    const rest = defer<CommentDto>();
    const record = sample('thread', { anchorMarkId: 'reserved', content: contentWithDiscussionQuote('签到\n 分组', '检查两项') });
    const surviving = vi.fn();
    let samePage = true;
    const previous = persistThenPlaceAnchor(() => rest.promise, () => {
      if (!samePage) return false;
      surviving();
      return true;
    });
    samePage = false;
    rest.resolve(record);
    expect(await previous).toEqual({ record, anchored: false });
    expect(surviving).not.toHaveBeenCalled();
    const html = renderToStaticMarkup(<DocumentQASection docId={record.docId} comments={[record]}
      effectivePermission={DocPermission.READ} canComment
      onAddReply={async () => {}} onToggleResolve={async () => {}} onDeleteComment={async () => {}}
      onJumpToAnchor={() => false} hasLiveAnchor={() => false} />);
    expect(html).toContain('引用已保留，暂不可定位');
    expect(html).toContain('签到 分组');
    expect(html).toContain('检查两项');
    expect(html).not.toContain('定位到正文');
    expect(html).not.toContain('正文划词批注');
  });

  it('allows the original selection, but does not use a changed position with repeated text', async () => {
    const quote = { doc: viewed, from: 1, to: 3, text: '签到' };
    const snapshot = (doc: typeof viewed) => ({ isDestroyed: false, isEditable: true, state: { doc }, schema }) as unknown as Editor;
    expect(discussionSelectionIssue(snapshot(viewed), quote)).toBeNull();
    const changed = schema.node('doc', null, [schema.node('paragraph', null, [schema.text('签到 老段\n签到   分组')])]);
    expect(discussionSelectionIssue(snapshot(changed), quote)).toContain('已变化');
    const record = sample('thread', { anchorMarkId: 'persisted' });
    const busy = defer<CommentDto>();
    const place = vi.fn(() => true);
    const publishing = persistThenPlaceAnchor(() => busy.promise, place);
    expect(place).not.toHaveBeenCalled();
    busy.resolve(record);
    expect(await publishing).toEqual({ record, anchored: true });
    expect(place).toHaveBeenCalledOnce();
    expect(place).toHaveBeenCalledWith(record);
  });
});

describe('late POST response after an authoritative list refresh', () => {
  it('keeps one root with newer state and replies, while preserving distinct IDs for identical content', async () => {
    const store = new KnowledgeBaseStore();
    const posted = sample('root-1');
    const refreshed = { ...posted, isResolved: true, replies: [sample('child', { parentId: posted.id })] };
    const another = sample('root-2');
    const otherDoc = sample('other-space-doc', { docId: 'try-2' });
    const response = defer<CommentDto>();
    vi.spyOn(apiClient, 'createComment').mockReturnValueOnce(response.promise).mockResolvedValueOnce(another);
    vi.spyOn(apiClient, 'getComments').mockResolvedValueOnce([otherDoc]).mockResolvedValueOnce([refreshed]);
    await store.loadComments('try-2');
    const publishing = store.addComment('try-1', posted.content);
    await store.loadComments('try-1', { reportFailures: true });
    response.resolve(posted);
    expect(await publishing).toBe(refreshed);
    expect(store.getComments('try-1')).toEqual([refreshed]);
    await store.addComment('try-1', posted.content);
    expect(store.getComments('try-1')).toEqual([refreshed, another]);
    expect(store.getComments('try-2')).toEqual([otherDoc]);
  });

  it('keeps one reply after list-before-POST and preserves a refreshed parent with other replies', async () => {
    const store = new KnowledgeBaseStore();
    const parent = sample('parent', { anchorMarkId: 'original-anchor' });
    const reply = sample('reply', { parentId: parent.id, content: '办理完成' });
    const newerReply = { ...reply, updatedAt: '2026-12-17T09:00:00.000Z' };
    const otherReply = sample('older-reply', { parentId: parent.id });
    const refreshed = { ...parent, isResolved: true, replies: [otherReply, newerReply] };
    const response = defer<CommentDto>();
    vi.spyOn(apiClient, 'createComment').mockReturnValueOnce(response.promise);
    vi.spyOn(apiClient, 'getComments').mockResolvedValueOnce([parent]).mockResolvedValueOnce([refreshed]);
    await store.loadComments('try-1');
    const posting = store.addReply('try-1', parent.id, reply.content);
    await store.loadComments('try-1', { reportFailures: true });
    response.resolve(reply);
    expect(await posting).toBe(newerReply);
    expect(store.getComments('try-1')).toEqual([refreshed]);
  });

  it('does not put a confirmed old-author response into the new account comment cache', async () => {
    const store = new KnowledgeBaseStore();
    store.prepareUser('synthetic-author-before');
    const response = defer<CommentDto>();
    vi.spyOn(apiClient, 'createComment').mockReturnValueOnce(response.promise);
    const posting = store.addComment('try-1', '前一位练习用户');
    store.prepareUser('synthetic-author-after');
    response.resolve(sample('old-root'));
    await posting;
    expect(store.getComments('try-1')).toEqual([]);
  });
});
