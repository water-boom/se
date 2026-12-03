import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';
import { CommentMark } from '../src/components/Editor/extensions/CommentExtension';

afterEach(() => { vi.restoreAllMocks(); });

describe('Inline Comments & Anchor Marks (Sprint V1.5)', () => {
  it('creates an inline comment with anchorMarkId via apiClient and updates store', async () => {
    const store = new KnowledgeBaseStore();
    const mockComment = {
      id: 'comment-101',
      docId: 'doc-alpha',
      parentId: null,
      anchorMarkId: 'anchor-mark-999',
      content: '请在此处细化架构拓扑图',
      isResolved: false,
      authorId: 'user-1',
      authorName: 'Alex',
      authorAvatar: null,
      replies: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    const createSpy = vi.spyOn(apiClient, 'createComment').mockResolvedValue(mockComment);

    const result = await store.addComment('doc-alpha', '请在此处细化架构拓扑图', 'anchor-mark-999');

    expect(createSpy).toHaveBeenCalledWith('doc-alpha', '请在此处细化架构拓扑图', undefined, 'anchor-mark-999');
    expect(result.id).toBe('comment-101');
    expect(result.anchorMarkId).toBe('anchor-mark-999');
    expect(store.getComments('doc-alpha')).toHaveLength(1);
    expect(store.getComments('doc-alpha')[0].anchorMarkId).toBe('anchor-mark-999');
  });

  it('CommentMark extension parses and renders data-comment-id attributes properly', () => {
    expect(CommentMark.name).toBe('comment');
    const attrs = CommentMark.config.addAttributes?.call({} as any) as any;
    expect(attrs).toBeDefined();
    expect(attrs.commentId).toBeDefined();
    expect(attrs.isResolved).toBeDefined();

    // Test parseHTML with mock element
    const mockEl = {
      getAttribute: (name: string) => {
        if (name === 'data-comment-id') return 'test-anchor-id';
        if (name === 'data-is-resolved') return 'true';
        return null;
      },
    } as any;
    expect(attrs.commentId.parseHTML(mockEl)).toBe('test-anchor-id');
    expect(attrs.isResolved.parseHTML(mockEl)).toBe(true);

    // Test renderHTML
    expect(attrs.commentId.renderHTML({ commentId: 'test-anchor-id' })).toEqual({
      'data-comment-id': 'test-anchor-id',
    });
    expect(attrs.isResolved.renderHTML({ isResolved: true })).toEqual({
      'data-is-resolved': 'true',
    });
  });

  it('supports thread replies on inline comments and preserves parent anchor linkage', async () => {
    const store = new KnowledgeBaseStore();
    const parentComment = {
      id: 'parent-1',
      docId: 'doc-alpha',
      parentId: null,
      anchorMarkId: 'mark-001',
      content: '此处接口入参是否考虑分页？',
      isResolved: false,
      authorId: 'user-1',
      authorName: 'David',
      authorAvatar: null,
      replies: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    (store as any).comments['doc-alpha'] = [parentComment];

    const replyComment = {
      id: 'reply-1',
      docId: 'doc-alpha',
      parentId: 'parent-1',
      anchorMarkId: null,
      content: '已补充 limit/offset 分页规范',
      isResolved: false,
      authorId: 'user-2',
      authorName: 'Grace',
      authorAvatar: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    vi.spyOn(apiClient, 'createComment').mockResolvedValue(replyComment);

    const reply = await store.addReply('doc-alpha', 'parent-1', '已补充 limit/offset 分页规范');
    expect(reply.parentId).toBe('parent-1');
    const storedParent = store.getComments('doc-alpha')[0];
    expect(storedParent.replies).toHaveLength(1);
    expect(storedParent.replies?.[0].content).toBe('已补充 limit/offset 分页规范');
  });

  it('toggles comment resolved status and deletes comments cleanly', async () => {
    const store = new KnowledgeBaseStore();
    const comment = {
      id: 'c-toggle',
      docId: 'doc-alpha',
      parentId: null,
      anchorMarkId: 'mark-toggle',
      content: '待确认',
      isResolved: false,
      authorId: 'user-1',
      authorName: 'Tester',
      authorAvatar: null,
      replies: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    (store as any).comments['doc-alpha'] = [comment];

    vi.spyOn(apiClient, 'resolveComment').mockResolvedValue({
      ...comment,
      isResolved: true,
      updatedAt: new Date().toISOString(),
    });

    await store.toggleResolveComment('doc-alpha', 'c-toggle');
    expect(store.getComments('doc-alpha')[0].isResolved).toBe(true);

    vi.spyOn(apiClient, 'deleteComment').mockResolvedValue({ success: true } as any);
    await store.deleteComment('doc-alpha', 'c-toggle');
    expect(store.getComments('doc-alpha')).toHaveLength(0);
  });
});
