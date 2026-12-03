import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';

afterEach(() => { vi.restoreAllMocks(); });

describe('Favorite mutations', () => {
  it('does not mark a document as a favorite when the server rejects the request', async () => {
    const store = new KnowledgeBaseStore();
    (store as any).activeWorkspaceId = 'ws-1';
    (store as any).tree = [{ id: 'doc-1', workspaceId: 'ws-1', isFavorite: false }];
    vi.spyOn(apiClient, 'addFavorite').mockRejectedValue(new Error('forbidden'));
    await expect(store.toggleFavorite('doc-1')).rejects.toThrow('forbidden');
    expect(store.getFavorites()).toHaveLength(0);
    expect(store.findDoc('doc-1')?.isFavorite).toBe(false);
  });
});
