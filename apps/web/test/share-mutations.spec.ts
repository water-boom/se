import { afterEach, describe, expect, it, vi } from 'vitest';
import { SharePermission } from '@syncnote/shared';
import { apiClient } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';

afterEach(() => { vi.restoreAllMocks(); });

describe('Share mutations', () => {
  it('sends the selected expiry duration and keeps only the server-issued link', async () => {
    const store = new KnowledgeBaseStore();
    const create = vi.spyOn(apiClient, 'createShare').mockResolvedValue({
      id: 'share-1', docId: 'doc-1', shareToken: 'server-token', hasPassword: true,
      permission: SharePermission.READ, allowExport: false, expiresAt: '2026-11-18T00:00:00.000Z',
      createdAt: '2026-11-11T00:00:00.000Z',
    });
    const result = await store.createShare('doc-1', SharePermission.READ, false, 'secret', 7);
    expect(create).toHaveBeenCalledWith('doc-1', { permission: SharePermission.READ,
      password: 'secret', expiresInDays: 7, allowExport: false });
    expect(result.shareToken).toBe('server-token');
    expect(result).not.toHaveProperty('password');
  });

  it('does not display a fabricated link after a failed create or revoke', async () => {
    const store = new KnowledgeBaseStore();
    vi.spyOn(apiClient, 'createShare').mockRejectedValue(new Error('forbidden'));
    await expect(store.createShare('doc-1', SharePermission.READ)).rejects.toThrow('forbidden');
    expect(store.getShares('doc-1')).toEqual([]);
    (store as any).shares['doc-1'] = [{ id: 'share-1', shareToken: 'existing' }];
    vi.spyOn(apiClient, 'deleteShare').mockRejectedValue(new Error('network error'));
    await expect(store.revokeShare('doc-1', 'share-1')).rejects.toThrow('network error');
    expect(store.getShares('doc-1')).toHaveLength(1);
  });
});
