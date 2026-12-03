import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';

afterEach(() => { vi.restoreAllMocks(); });

describe('Version requests', () => {
  it('does not invent a snapshot or report success when the request fails', async () => {
    const store = new KnowledgeBaseStore();
    vi.spyOn(apiClient, 'createVersion').mockRejectedValue(new Error('forbidden'));
    vi.spyOn(apiClient, 'restoreVersion').mockRejectedValue(new Error('restore failed'));
    await expect(store.createVersion('doc-1', 'Note')).rejects.toThrow('forbidden');
    await expect(store.restoreVersion('doc-1', 'v1')).rejects.toThrow('restore failed');
    expect(store.getVersions('doc-1')).toEqual([]);
  });

  it('retrieves the selected version detail rather than using empty summary content', async () => {
    const store = new KnowledgeBaseStore();
    vi.spyOn(apiClient, 'getVersionDetail').mockResolvedValue({ id: 'v1', contentMd: '版本正文' } as any);
    expect((await store.loadVersionDetail('doc-1', 'v1')).contentMd).toBe('版本正文');
  });
});
