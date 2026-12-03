import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';

afterEach(() => { vi.restoreAllMocks(); });

describe('Freeze Lock state reflects server responses', () => {
  it('does not report a frozen lock when the server rejects it', async () => {
    const store = new KnowledgeBaseStore();
    vi.spyOn(apiClient, 'acquireLock').mockRejectedValue(new Error('文档已被定稿锁定'));
    await expect(store.acquireLock('doc-1')).rejects.toThrow('文档已被定稿锁定');
    expect(store.getLockState('doc-1').isLocked).toBe(false);
  });

  it('keeps freeze lock state when unlock fails and clears it when unlock succeeds', async () => {
    const store = new KnowledgeBaseStore();
    const lockedAt = new Date().toISOString();
    vi.spyOn(apiClient, 'acquireLock').mockResolvedValue({
      docId: 'doc-1',
      isLocked: true,
      lockedBy: 'user-1',
      lockedByName: 'Alice',
      lockedAt,
      lockReason: '定稿归档',
    });
    await store.acquireLock('doc-1', 'user-1', 'Alice', '定稿归档');
    expect(store.getLockState('doc-1')).toMatchObject({
      isLocked: true,
      lockedBy: 'user-1',
      lockReason: '定稿归档',
    });

    vi.spyOn(apiClient, 'releaseLock').mockRejectedValue(new Error('unlock failed'));
    await expect(store.releaseLock('doc-1')).rejects.toThrow('unlock failed');
    expect(store.getLockState('doc-1').isLocked).toBe(true);

    vi.spyOn(apiClient, 'releaseLock').mockResolvedValue({ success: true });
    await store.releaseLock('doc-1');
    expect(store.getLockState('doc-1').isLocked).toBe(false);
  });
});
