import { afterEach, describe, expect, it, vi } from 'vitest';
import { UserRole, type DocumentTreeNode, type TagDto, type WorkspaceSummary } from '@syncnote/shared';
import { apiClient, ApiRequestError } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';

const timestamp = '2026-12-17T00:00:00.000Z';

function makeWorkspace(id: string, name = id): WorkspaceSummary {
  return {
    id,
    name,
    slug: id,
    icon: null,
    role: UserRole.OWNER,
    ownerId: 'user-1',
    createdAt: timestamp,
  };
}

function makeDoc(id: string, workspaceId: string): DocumentTreeNode {
  return {
    id,
    workspaceId,
    parentId: null,
    title: id,
    treePath: `/${id}/`,
    rank: '0000',
    isRestricted: false,
    isLocked: false,
    lockedBy: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function makeTag(id: string, name: string, workspaceId = 'ws-1', color = '#2563eb'): TagDto {
  return {
    id,
    workspaceId,
    name,
    color,
    createdAt: timestamp,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Workspace switch and fallback tag state isolation (Bug 3)', () => {
  it('resets tags immediately on setActiveWorkspace before refresh finishes and does not leak on empty or failed loads', async () => {
    const store = new KnowledgeBaseStore();
    store.prepareUser('user-1');
    (store as any).workspaces = [makeWorkspace('ws-1'), makeWorkspace('ws-2')];
    (store as any).activeWorkspaceId = 'ws-1';
    (store as any).tags = [{ id: 'tag-1', name: '空间一标签', color: '#2563eb' }];
    (store as any).tree = [makeDoc('doc-1', 'ws-1')];
    (store as any).favorites = [makeDoc('doc-1', 'ws-1')];
    (store as any).trash = [
      {
        id: 'trash-1',
        workspaceId: 'ws-1',
        title: '旧废纸篓',
        parentId: null,
        treePath: '/trash-1/',
        deletedAt: timestamp,
      },
    ];
    (store as any).locks = {
      'doc-1': {
        docId: 'doc-1',
        isLocked: true,
        lockedBy: 'user-1',
        lockedByName: '测试用户',
        lockedAt: timestamp,
        lockReason: '定稿',
        reviewAt: null,
      },
    };

    let resolveTree!: (nodes: DocumentTreeNode[]) => void;
    vi.spyOn(apiClient, 'getTree').mockImplementation(
      () =>
        new Promise<DocumentTreeNode[]>((resolve) => {
          resolveTree = resolve;
        }),
    );
    vi.spyOn(apiClient, 'getFavorites').mockResolvedValue([]);
    vi.spyOn(apiClient, 'getTags').mockResolvedValue([]);
    vi.spyOn(apiClient, 'getTrashList').mockResolvedValue([]);
    vi.spyOn(apiClient, 'listMembers').mockResolvedValue([]);

    const switchPromise = store.setActiveWorkspace('ws-2');

    // Before refresh resolves, previous workspace state must already be cleared
    expect(store.getActiveWorkspace()?.id).toBe('ws-2');
    expect(store.getTags()).toEqual([]);
    expect(store.getTree()).toEqual([]);
    expect(store.getFavorites()).toEqual([]);
    expect(store.getTrash()).toEqual([]);
    expect((store as any).locks).toEqual({});

    resolveTree([makeDoc('doc-2', 'ws-2')]);
    expect(await switchPromise).toBe('ready');
    expect(store.getTags()).toEqual([]);

    // Now switch back to ws-1 where getTags rejects and getTree fails with 503
    (store as any).tags = [{ id: 'tag-2', name: '空间二标签', color: '#10b981' }];
    vi.spyOn(apiClient, 'getTree').mockRejectedValueOnce(
      new ApiRequestError('服务不可用', 503),
    );
    const failedSwitch = await store.setActiveWorkspace('ws-1');
    expect(failedSwitch).toBe('retryable');
    expect(store.getTags()).toEqual([]);

    // When getTree succeeds but getTags rejects, previous tags still must not leak
    (store as any).tags = [{ id: 'tag-leak', name: '不应泄漏', color: '#ef4444' }];
    vi.spyOn(apiClient, 'getTree').mockResolvedValueOnce([makeDoc('doc-2', 'ws-2')]);
    vi.spyOn(apiClient, 'getTags').mockRejectedValueOnce(new Error('tag load failed'));
    const partialSwitch = await store.setActiveWorkspace('ws-2', { forceReload: true });
    expect(partialSwitch).toBe('ready');
    expect(store.getTags()).toEqual([]);

    // Switching to ws-1 with real tags loads ws-1 tags cleanly
    vi.spyOn(apiClient, 'getTree').mockResolvedValueOnce([makeDoc('doc-1', 'ws-1')]);
    vi.spyOn(apiClient, 'getTags').mockResolvedValueOnce([makeTag('tag-ws1', '架构规范')]);
    expect(await store.setActiveWorkspace('ws-1')).toBe('ready');
    expect(store.getTags()).toEqual([{ id: 'tag-ws1', name: '架构规范', color: '#2563eb' }]);
  });

  it('resets tags, tree, favorites, trash, and locks on offline createWorkspace fallback', async () => {
    const store = new KnowledgeBaseStore();
    (store as any).workspaces = [makeWorkspace('ws-prev', '旧空间')];
    (store as any).activeWorkspaceId = 'ws-prev';
    (store as any).tags = [{ id: 'tag-old', name: '旧标签', color: '#f59e0b' }];
    (store as any).tree = [makeDoc('doc-old', 'ws-prev')];
    (store as any).favorites = [makeDoc('doc-old', 'ws-prev')];
    (store as any).trash = [
      {
        id: 'trash-old',
        workspaceId: 'ws-prev',
        title: '旧回收站',
        parentId: null,
        treePath: '/trash-old/',
        deletedAt: timestamp,
      },
    ];
    (store as any).locks = {
      'doc-old': {
        docId: 'doc-old',
        isLocked: true,
        lockedBy: 'user-1',
        lockedByName: '测试用户',
        lockedAt: timestamp,
        lockReason: '锁定',
        reviewAt: null,
      },
    };

    const listener = vi.fn();
    store.subscribe(listener);

    vi.spyOn(apiClient, 'createWorkspace').mockRejectedValue(new TypeError('Failed to fetch'));

    const created = await store.createWorkspace('离线新空间', 'offline-ws');

    expect(store.getActiveWorkspace()?.id).toBe(created.id);
    expect(store.getTags()).toEqual([]);
    expect(store.getTree()).toEqual([]);
    expect(store.getFavorites()).toEqual([]);
    expect(store.getTrash()).toEqual([]);
    expect((store as any).locks).toEqual({});
    expect(listener).toHaveBeenCalled();
  });

  it('resets tags when deleting the active or last workspace offline', async () => {
    const store = new KnowledgeBaseStore();
    (store as any).workspaces = [makeWorkspace('ws-only', '唯一空间')];
    (store as any).activeWorkspaceId = 'ws-only';
    (store as any).tags = [{ id: 'tag-del', name: '待清空标签', color: '#8b5cf6' }];
    (store as any).tree = [makeDoc('doc-del', 'ws-only')];
    (store as any).favorites = [makeDoc('doc-del', 'ws-only')];

    const listener = vi.fn();
    store.subscribe(listener);

    vi.spyOn(apiClient, 'deleteWorkspace').mockRejectedValue(new TypeError('Failed to fetch'));
    vi.spyOn(apiClient, 'createWorkspace').mockRejectedValue(new TypeError('Failed to fetch'));

    await expect(store.deleteWorkspace('ws-only')).resolves.toBe(true);

    expect(store.getActiveWorkspace()?.id).not.toBe('ws-only');
    expect(store.getTags()).toEqual([]);
    expect(store.getTree()).toEqual([]);
    expect(store.getFavorites()).toEqual([]);
    expect(listener).toHaveBeenCalled();
  });
});
