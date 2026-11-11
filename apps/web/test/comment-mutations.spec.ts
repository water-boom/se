import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';

afterEach(() => vi.restoreAllMocks());

describe('Comment mutations', () => {
  it('sends replies with their parent ID and uses the server response', async () => {
    const store = new KnowledgeBaseStore();
    (store as any).comments['doc-1'] = [{ id: 'parent', replies: [] }];
    const create = vi.spyOn(apiClient, 'createComment').mockResolvedValue({ id: 'reply', parentId: 'parent', content: 'Reply' } as any);
    await store.addReply('doc-1', 'parent', 'Reply');
    expect(create).toHaveBeenCalledWith('doc-1', 'Reply', 'parent');
    expect(store.getComments('doc-1')[0].replies?.[0].id).toBe('reply');
  });

  it('does not remove or fabricate comments after a request fails', async () => {
    const store = new KnowledgeBaseStore();
    (store as any).comments['doc-1'] = [{ id: 'existing', content: 'Keep' }];
    vi.spyOn(apiClient, 'createComment').mockRejectedValue(new Error('create failed'));
    vi.spyOn(apiClient, 'deleteComment').mockRejectedValue(new Error('delete failed'));
    await expect(store.addComment('doc-1', 'New')).rejects.toThrow('create failed');
    await expect(store.deleteComment('doc-1', 'existing')).rejects.toThrow('delete failed');
    expect(store.getComments('doc-1')).toEqual([{ id: 'existing', content: 'Keep' }]);
  });
});
