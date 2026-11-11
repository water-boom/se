import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';

afterEach(() => vi.restoreAllMocks());

describe('Lock state reflects server responses', () => {
  it('does not report an acquired lock when the server rejects it', async () => {
    const store = new KnowledgeBaseStore();
    vi.spyOn(apiClient, 'acquireLock').mockRejectedValue(new Error('文档已被锁定'));
    await expect(store.acquireLock('doc-1')).rejects.toThrow('文档已被锁定');
    expect(store.getLockState('doc-1').isLocked).toBe(false);
  });

  it('does not release or extend a lock when the corresponding request fails', async () => {
    const store = new KnowledgeBaseStore();
    vi.spyOn(apiClient, 'acquireLock').mockResolvedValue({ docId: 'doc-1', isLocked: true,
      lockedBy: 'user-1', lockedAt: new Date().toISOString(), expiresInSeconds: 60 });
    await store.acquireLock('doc-1');
    const expiry = store.getLockState('doc-1').expiresAt;
    vi.spyOn(apiClient, 'releaseLock').mockRejectedValue(new Error('unlock failed'));
    vi.spyOn(apiClient, 'renewLock').mockRejectedValue(new Error('renew failed'));
    await expect(store.releaseLock('doc-1')).rejects.toThrow('unlock failed');
    await expect(store.renewLock('doc-1')).rejects.toThrow('renew failed');
    expect(store.getLockState('doc-1')).toMatchObject({ isLocked: true, lockedBy: 'user-1', expiresAt: expiry });
  });
});
