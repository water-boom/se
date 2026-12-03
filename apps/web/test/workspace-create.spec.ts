import { afterEach, describe, expect, it, vi } from 'vitest';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';
import { apiClient } from '../src/services/apiClient';

afterEach(() => { vi.restoreAllMocks(); });

describe('Workspace creation', () => {
  it('keeps the existing workspace when creation fails', async () => {
    const store = new KnowledgeBaseStore();
    (store as any).workspaces = [{ id: 'existing', name: 'Existing' }];
    (store as any).activeWorkspaceId = 'existing';
    vi.spyOn(apiClient, 'createWorkspace').mockRejectedValue(new Error('slug 已存在'));
    await expect(store.createWorkspace('New', 'existing')).rejects.toThrow('slug 已存在');
    expect(store.getWorkspaces()).toHaveLength(1);
    expect(store.getActiveWorkspace()?.id).toBe('existing');
  });
});
