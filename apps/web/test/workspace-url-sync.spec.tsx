import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  UserRole,
  type DocumentTreeNode,
  type TagDto,
  type WorkspaceSummary,
} from '@syncnote/shared';
import { apiClient, ApiRequestError } from '../src/services/apiClient';
import { KnowledgeBaseStore, type ExtendedDocNode, type TagItem } from '../src/services/knowledgeBaseStore';
import { buildWorkspacePath, writeWorkspacePath } from '../src/services/workspaceNavigation';
import {
  parseWorkspaceModalIntent,
  runWorkspaceAddressNavigation,
  stripOneTimeWorkspaceParams,
  type WorkspaceDeepLinkIntent,
} from '../src/services/navigation/urlSync';
import { applyKbStoreWorkspaceSync } from '../src/hooks/useWorkspaceUrlSync';

const timestamp = '2026-12-17T06:00:00.000Z';

function makeWorkspace(id: string, role: UserRole = UserRole.OWNER): WorkspaceSummary {
  return {
    id,
    name: id,
    slug: id,
    icon: null,
    role,
    ownerId: 'user-a',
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
    rank: 'a',
    isRestricted: false,
    isLocked: false,
    lockedBy: null,
    createdAt: timestamp,
    updatedAt: timestamp,
  };
}

function makeTag(id: string, name: string, workspaceId: string): TagDto {
  return {
    id,
    workspaceId,
    name,
    color: '#2563eb',
    createdAt: timestamp,
  };
}

function createMemoryBrowser(initialPath: string) {
  const stack = [initialPath];
  let cursor = 0;
  const location = new URL(initialPath, 'https://noter.local');
  const pushState = vi.fn((_state: unknown, _unused: string, next: string) => {
    stack.splice(cursor + 1);
    stack.push(next);
    cursor += 1;
    location.href = new URL(next, location.origin).href;
  });
  const replaceState = vi.fn((_state: unknown, _unused: string, next: string) => {
    stack[cursor] = next;
    location.href = new URL(next, location.origin).href;
  });
  return {
    browser: {
      location,
      history: { pushState, replaceState, state: null },
    } as unknown as Pick<Window, 'location' | 'history'>,
    location,
    replaceState,
    stack,
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('workspace URL sync & one-time modal/tab deep-link (Bug 6)', () => {
  it('preserves ?modal=settings&tab=members across retryable failures and cleans params only after consumption on ready', async () => {
    const store = new KnowledgeBaseStore();
    store.prepareUser('user-a');
    vi.spyOn(apiClient, 'ensureAuth').mockResolvedValue({
      user: {
        id: 'user-a',
        username: 'a',
        email: 'a@example.com',
        avatarUrl: null,
        createdAt: timestamp,
      },
      token: 'tok-a',
    });

    const listWorkspacesSpy = vi
      .spyOn(apiClient, 'listWorkspaces')
      .mockRejectedValueOnce(new Error('network timeout'))
      .mockResolvedValue([makeWorkspace('ws-a'), makeWorkspace('ws-b')]);

    const getTreeSpy = vi
      .spyOn(apiClient, 'getTree')
      .mockRejectedValueOnce(new ApiRequestError('服务暂不可用', 503))
      .mockResolvedValue([makeDoc('doc-b', 'ws-b')]);

    vi.spyOn(apiClient, 'getFavorites').mockResolvedValue([]);
    vi.spyOn(apiClient, 'getTags').mockResolvedValue([]);
    vi.spyOn(apiClient, 'getTrashList').mockResolvedValue([]);
    vi.spyOn(apiClient, 'listMembers').mockResolvedValue([]);

    const memory = createMemoryBrowser('/?workspaceId=ws-b&modal=settings&tab=members');
    const statuses: string[] = [];
    const consumedIntents: WorkspaceDeepLinkIntent[] = [];
    const resolvedPaths: string[] = [];
    let seq = 0;

    const run = (retry = false) =>
      runWorkspaceAddressNavigation(
        { retry },
        {
          getLocation: () => ({
            pathname: memory.location.pathname,
            search: memory.location.search,
            hash: memory.location.hash,
          }),
          writePath: (path, mode) => writeWorkspacePath(path, mode, memory.browser),
          nextRequestSeq: () => ++seq,
          isRequestCurrent: (s) => s === seq,
          hasLoadedWorkspaceList: () => store.hasLoadedWorkspaceList(),
          initStore: () => store.init({ loadActiveWorkspace: false }),
          getAuthorizedWorkspaceIds: () =>
            store.hasLoadedWorkspaceList() ? store.getWorkspaces().map(({ id }) => id) : null,
          getActiveWorkspace: () => store.getActiveWorkspace(),
          isDemoMode: () => store.getIsDemoMode(),
          lookupDocument: (id) => apiClient.getDocument(id),
          loadWorkspace: (id, seedIfEmpty, forceReload) =>
            store.setActiveWorkspace(id, { seedIfEmpty, forceReload }),
          getVisibleDocumentWorkspaceId: (id) => store.findDoc(id)?.workspaceId || null,
          getFirstVisibleDocumentId: () => store.getTree()[0]?.id ?? null,
          onBeforeResolve: () => {},
          onStatusChange: (status) => statuses.push(status),
          onConsumeModalIntent: (intent) => {
            consumedIntents.push(intent);
            return true;
          },
          onResolved: ({ canonicalPath }) => {
            resolvedPaths.push(canonicalPath);
          },
        },
      );

    // 1. First attempt: init fails -> resolve returns 'retryable'; ?modal & ?tab MUST stay in URL
    await run(false);
    expect(statuses).toEqual(['loading', 'retryable']);
    expect(memory.location.search).toBe('?workspaceId=ws-b&modal=settings&tab=members');
    expect(memory.replaceState).not.toHaveBeenCalled();
    expect(consumedIntents).toEqual([]);

    // 2. User clicks "重试链接": init succeeds, but getTree returns 503 ('retryable'); ?modal & ?tab STILL stay in URL
    await run(true);
    expect(statuses).toEqual(['loading', 'retryable', 'loading', 'retryable']);
    expect(memory.location.search).toBe('?workspaceId=ws-b&modal=settings&tab=members');
    expect(memory.replaceState).not.toHaveBeenCalled();
    expect(consumedIntents).toEqual([]);

    // 3. User retries again: init + resolve return 'ready'; Settings opens on members tab, then one-time params are stripped
    await run(true);
    expect(statuses.at(-1)).toBe('ready');
    expect(listWorkspacesSpy).toHaveBeenCalledTimes(3);
    expect(getTreeSpy).toHaveBeenCalledTimes(2);
    expect(consumedIntents).toEqual([
      { target: 'overlay', overlay: { kind: 'settings', tab: 'members' } },
    ]);
    expect(memory.location.pathname + memory.location.search).toBe('/?workspaceId=ws-b');
    expect(resolvedPaths).toEqual(['/?workspaceId=ws-b']);
    expect(memory.replaceState).toHaveBeenCalledTimes(1);

    // Direct calls to buildWorkspacePath continue preserving modal & tab
    expect(buildWorkspacePath('ws-b', 'doc-b', '?modal=settings&tab=members')).toBe(
      '/?workspaceId=ws-b&docId=doc-b&modal=settings&tab=members',
    );
  });

  it('does not strip ?modal/?tab on unavailable or superseded navigations and parses all one-time deep-link targets', async () => {
    const store = new KnowledgeBaseStore();
    store.prepareUser('user-a');
    vi.spyOn(apiClient, 'ensureAuth').mockResolvedValue({
      user: {
        id: 'user-a',
        username: 'a',
        email: 'a@example.com',
        avatarUrl: null,
        createdAt: timestamp,
      },
      token: 'tok-a',
    });
    vi.spyOn(apiClient, 'listWorkspaces').mockResolvedValue([makeWorkspace('ws-a')]);

    const memory = createMemoryBrowser('/?workspaceId=ws-denied&modal=settings&tab=members');
    const statuses: string[] = [];
    const consumed: WorkspaceDeepLinkIntent[] = [];
    let seq = 0;

    await runWorkspaceAddressNavigation(
      {},
      {
        getLocation: () => ({
          pathname: memory.location.pathname,
          search: memory.location.search,
          hash: memory.location.hash,
        }),
        writePath: (path, mode) => writeWorkspacePath(path, mode, memory.browser),
        nextRequestSeq: () => ++seq,
        isRequestCurrent: (s) => s === seq,
        hasLoadedWorkspaceList: () => store.hasLoadedWorkspaceList(),
        initStore: () => store.init({ loadActiveWorkspace: false }),
        getAuthorizedWorkspaceIds: () =>
          store.hasLoadedWorkspaceList() ? store.getWorkspaces().map(({ id }) => id) : null,
        getActiveWorkspace: () => store.getActiveWorkspace(),
        isDemoMode: () => store.getIsDemoMode(),
        lookupDocument: (id) => apiClient.getDocument(id),
        loadWorkspace: (id, seedIfEmpty, forceReload) =>
          store.setActiveWorkspace(id, { seedIfEmpty, forceReload }),
        getVisibleDocumentWorkspaceId: (id) => store.findDoc(id)?.workspaceId || null,
        getFirstVisibleDocumentId: () => store.getTree()[0]?.id ?? null,
        onBeforeResolve: () => {},
        onStatusChange: (status) => statuses.push(status),
        onConsumeModalIntent: (intent) => {
          consumed.push(intent);
          return true;
        },
        onResolved: () => {},
      },
    );

    expect(statuses).toEqual(['loading', 'unavailable']);
    expect(memory.location.search).toBe('?workspaceId=ws-denied&modal=settings&tab=members');
    expect(memory.replaceState).not.toHaveBeenCalled();
    expect(consumed).toEqual([]);

    // Verify all one-time deep-link intent mappings and param stripping
    expect(parseWorkspaceModalIntent('?modal=search', null)).toEqual({
      target: 'overlay',
      overlay: { kind: 'search' },
    });
    expect(parseWorkspaceModalIntent('?modal=templates', null)).toEqual({
      target: 'overlay',
      overlay: { kind: 'templates', parentId: null },
    });
    expect(parseWorkspaceModalIntent('?modal=topology', null)).toEqual({
      target: 'overlay',
      overlay: { kind: 'topology' },
    });
    expect(parseWorkspaceModalIntent('?modal=trash', null)).toEqual({
      target: 'overlay',
      overlay: { kind: 'trash' },
    });
    expect(parseWorkspaceModalIntent('?modal=comments', 'doc-1')).toEqual({
      target: 'drawer',
      drawer: 'comments',
    });
    expect(parseWorkspaceModalIntent('?modal=versions', 'doc-1')).toEqual({
      target: 'drawer',
      drawer: 'versions',
    });
    expect(parseWorkspaceModalIntent('?modal=version', 'doc-1')).toEqual({
      target: 'drawer',
      drawer: 'versions',
    });
    expect(parseWorkspaceModalIntent('?modal=audit', 'doc-1')).toEqual({
      target: 'drawer',
      drawer: 'history',
    });
    expect(parseWorkspaceModalIntent('?modal=attachments', 'doc-1')).toEqual({
      target: 'drawer',
      drawer: 'attachments',
    });
    expect(parseWorkspaceModalIntent('?modal=comments', null)).toBeNull();
    expect(stripOneTimeWorkspaceParams('?workspaceId=ws-a&modal=settings&tab=members&view=files')).toBe(
      '?workspaceId=ws-a&view=files',
    );
  });

  it('clears selectedTagFilter and syncs reset/reloaded tags when active workspace switches', async () => {
    const store = new KnowledgeBaseStore();
    store.prepareUser('user-a');
    vi.spyOn(apiClient, 'ensureAuth').mockResolvedValue({
      user: {
        id: 'user-a',
        username: 'a',
        email: 'a@example.com',
        avatarUrl: null,
        createdAt: timestamp,
      },
      token: 'tok-a',
    });
    vi.spyOn(apiClient, 'listWorkspaces').mockResolvedValue([
      makeWorkspace('ws-1'),
      makeWorkspace('ws-2'),
    ]);
    vi.spyOn(apiClient, 'getTree').mockImplementation(async (wsId) => [makeDoc(`doc-${wsId}`, wsId)]);
    vi.spyOn(apiClient, 'getFavorites').mockResolvedValue([]);
    vi.spyOn(apiClient, 'getTrashList').mockResolvedValue([]);
    vi.spyOn(apiClient, 'listMembers').mockResolvedValue([]);

    let resolveWs2Tags!: (tags: TagDto[]) => void;
    vi.spyOn(apiClient, 'getTags').mockImplementation((wsId) => {
      if (wsId === 'ws-1') {
        return Promise.resolve([makeTag('tag-ws1', '空间一标签', 'ws-1')]);
      }
      return new Promise<TagDto[]>((resolve) => {
        resolveWs2Tags = resolve;
      });
    });

    let prevWorkspaceId: string | null = null;
    let treeData: ExtendedDocNode[] = [];
    let favorites: ExtendedDocNode[] = [];
    let tags: TagItem[] = [];
    let trashCount = 0;
    let storeError: string | null = null;
    let selectedTagFilter = 'tag-ws1';
    let activeWorkspace: WorkspaceSummary | null = null;
    let allWorkspaces: WorkspaceSummary[] = [];

    const unsubscribe = store.subscribe(() => {
      applyKbStoreWorkspaceSync(store, {
        getPrevWorkspaceId: () => prevWorkspaceId,
        setPrevWorkspaceId: (id) => {
          prevWorkspaceId = id;
        },
        setTreeData: (next) => {
          treeData = next;
        },
        setFavorites: (next) => {
          favorites = next;
        },
        setTags: (next) => {
          tags = next;
        },
        setTrashCount: (next) => {
          trashCount = next;
        },
        setStoreError: (next) => {
          storeError = next;
        },
        setSelectedTagFilter: (next) => {
          selectedTagFilter = next;
        },
        setActiveWorkspace: (next) => {
          activeWorkspace = next;
        },
        setAllWorkspaces: (next) => {
          allWorkspaces = next;
        },
      });
    });

    await store.init({ loadActiveWorkspace: true });
    expect((activeWorkspace as WorkspaceSummary | null)?.id).toBe('ws-1');
    expect(allWorkspaces).toHaveLength(2);
    expect(tags.map((t) => t.id)).toEqual(['tag-ws1']);
    expect(treeData.map((d) => d.id)).toEqual(['doc-ws-1']);
    expect(favorites).toEqual([]);
    expect(trashCount).toBe(0);
    expect(storeError).toBeNull();
    expect(selectedTagFilter).toBe('tag-ws1');

    // Switch workspace: selectedTagFilter & old tags clear immediately before ws-2 tags resolve
    const switchPromise = store.setActiveWorkspace('ws-2');
    expect((activeWorkspace as WorkspaceSummary | null)?.id).toBe('ws-2');
    expect(selectedTagFilter).toBe('');
    expect(tags).toEqual([]);
    expect(treeData).toEqual([]);

    // refreshWorkspaceData awaits getTree first, then calls getTags
    await vi.waitFor(() => {
      expect(typeof resolveWs2Tags).toBe('function');
    });
    resolveWs2Tags([makeTag('tag-ws2', '空间二标签', 'ws-2')]);
    expect(await switchPromise).toBe('ready');
    expect(tags.map((t) => t.id)).toEqual(['tag-ws2']);
    expect(treeData.map((d) => d.id)).toEqual(['doc-ws-2']);
    expect(selectedTagFilter).toBe('');

    unsubscribe();
  });
});
