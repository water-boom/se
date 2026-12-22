import { afterEach, describe, expect, it, vi } from 'vitest';
import { apiClient } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';

afterEach(() => { vi.restoreAllMocks(); });

function setup() {
  const store = new KnowledgeBaseStore();
  (store as any).activeWorkspaceId = 'ws-1';
  (store as any).tree = [{ id: 'root', workspaceId: 'ws-1', parentId: null, treePath: '/root/',
    title: 'Root', rank: 'a', isRestricted: false, isLocked: false, lockedBy: null, children: [
      { id: 'child', workspaceId: 'ws-1', parentId: 'root', treePath: '/root/child/', title: 'Child',
        rank: 'a', isRestricted: false, isLocked: false, lockedBy: null, children: [] },
    ] }, { id: 'other', workspaceId: 'ws-1', parentId: null, treePath: '/other/', title: 'Other',
      rank: 'b', isRestricted: false, isLocked: false, lockedBy: null, children: [] }];
  return store;
}

describe('Document mutation acknowledgements', () => {
  it('translates sibling IDs into the rank parameters accepted by the server', async () => {
    const store = setup();
    const move = vi.spyOn(apiClient, 'moveDocument').mockResolvedValue({ id: 'root', workspaceId: 'ws-1', parentId: null,
      treePath: '/root/', rank: 'c', updatedAt: 'now' } as any);
    await store.moveDoc('root', null, 'other');
    expect(move).toHaveBeenCalledWith('root', { targetParentId: null, prevRank: 'b', nextRank: undefined });
  });

  it('keeps a page public if the server rejects its privacy change', async () => {
    const store = setup();
    vi.spyOn(apiClient, 'getDocumentAcls').mockResolvedValue({ isRestricted: false, whitelist: [] });
    vi.spyOn(apiClient, 'setDocumentAcls').mockRejectedValue(new Error('没有管理权限'));
    await expect(store.toggleRestricted('root')).rejects.toThrow('没有管理权限');
    expect(store.findDoc('root')?.isRestricted).toBe(false);
  });
  it('does not remove a document if deletion fails', async () => {
    const store = setup();
    vi.spyOn(apiClient, 'softDeleteDocument').mockRejectedValue(new Error('拒绝删除'));
    await expect(store.deleteDoc('root')).rejects.toThrow('拒绝删除');
    expect(store.findDoc('child')).not.toBeNull();
    expect(store.getTrash()).toEqual([]);
  });

  it('does not move a document if the server rejects the move', async () => {
    const store = setup();
    vi.spyOn(apiClient, 'moveDocument').mockRejectedValue(new Error('移动被拒绝'));
    await expect(store.moveDoc('root', 'other')).rejects.toThrow('移动被拒绝');
    expect(store.findDoc('root')?.parentId).toBeNull();
    expect(store.findDoc('child')?.treePath).toBe('/root/child/');
  });

  it('uses the confirmed server path for descendants after a move', async () => {
    const store = setup();
    vi.spyOn(apiClient, 'moveDocument').mockResolvedValue({ id: 'root', workspaceId: 'ws-1',
      parentId: 'other', treePath: '/other/root/', rank: 'c', updatedAt: '2026-01-01' } as any);
    await store.moveDoc('root', 'other');
    expect(store.findDoc('root')?.parentId).toBe('other');
    expect(store.findDoc('child')?.treePath).toBe('/other/root/child/');
  });

  it('keeps the original title when the server rejects a rename', async () => {
    const store = setup();
    vi.spyOn(apiClient, 'updateDocumentTitle').mockRejectedValue(new Error('无法重命名'));
    await expect(store.updateTitle('root', 'New')).rejects.toThrow('无法重命名');
    expect(store.findDoc('root')?.title).toBe('Root');
  });

  it('sends title changes in order when an earlier request is slow', async () => {
    const store = setup();
    let finishFirst!: (value: any) => void;
    const update = vi.spyOn(apiClient, 'updateDocumentTitle')
      .mockImplementationOnce(() => new Promise((resolve) => { finishFirst = resolve; }))
      .mockResolvedValueOnce({ title: 'Second', updatedAt: 'later' } as any);
    const first = store.updateTitle('root', 'First');
    const second = store.updateTitle('root', 'Second');
    await vi.waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    finishFirst({ title: 'First', updatedAt: 'earlier' });
    await Promise.all([first, second]);
    expect(update).toHaveBeenCalledTimes(2);
    expect(store.findDoc('root')?.title).toBe('Second');
  });
});
