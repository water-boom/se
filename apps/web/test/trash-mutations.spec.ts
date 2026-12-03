import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';

afterEach(() => { vi.restoreAllMocks(); });

describe('Trash operations', () => {
  it('keeps deleted items when restore or permanent deletion fails', async () => {
    const store = new KnowledgeBaseStore();
    (store as any).activeWorkspaceId = 'ws-1';
    (store as any).trash = [{ id: 'doc-1', workspaceId: 'ws-1', treePath: '/doc-1/' }];
    vi.spyOn(apiClient, 'restoreDocument').mockRejectedValue(new Error('restore failed'));
    vi.spyOn(apiClient, 'purgeDocument').mockRejectedValue(new Error('purge failed'));
    await expect(store.restoreTrash('doc-1')).rejects.toThrow('restore failed');
    await expect(store.purgeTrash('doc-1')).rejects.toThrow('purge failed');
    expect(store.getTrash()).toHaveLength(1);
  });
});
