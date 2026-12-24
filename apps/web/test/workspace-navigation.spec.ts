import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocPermission, UserRole, type DocumentTreeNode, type WorkspaceSummary } from '@syncnote/shared';
import { apiClient, ApiRequestError } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';
import {
  buildWorkspacePath,
  clearWorkspaceSearchPreservingHash,
  parseWorkspaceRoute,
  resolveWorkspaceRoute,
  writeWorkspacePath,
} from '../src/services/workspaceNavigation';

const timestamp = '2026-12-16T00:00:00.000Z';
const workspaces: WorkspaceSummary[] = ['ws-a', 'ws-b'].map((id) => ({
  id,
  name: id,
  slug: id,
  icon: null,
  role: UserRole.EDITOR,
  ownerId: 'user-a',
  createdAt: timestamp,
}));

function document(id: string, workspaceId: string): DocumentTreeNode {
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

function setup() {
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
    token: 'test-token',
  });
  const list = vi.spyOn(apiClient, 'listWorkspaces').mockResolvedValue(workspaces);
  const getTree = vi.spyOn(apiClient, 'getTree').mockImplementation(async (id) =>
    id === 'ws-a' ? [document('doc-a', id)] : [document('doc-b', id)],
  );
  vi.spyOn(apiClient, 'getFavorites').mockResolvedValue([]);
  vi.spyOn(apiClient, 'getTags').mockResolvedValue([]);
  vi.spyOn(apiClient, 'getTrashList').mockResolvedValue([]);
  vi.spyOn(apiClient, 'listMembers').mockResolvedValue([]);
  const lookupDocument = vi.spyOn(apiClient, 'getDocument').mockResolvedValue({
    ...document('doc-b', 'ws-b'),
    contentAst: { type: 'doc', content: [] },
    contentMd: '',
    currentVersion: 1,
    isDeleted: false,
    createdBy: 'user-a',
    effectivePermission: DocPermission.EDIT,
  });
  const create = vi.spyOn(apiClient, 'createDocument');

  const resolve = (search: string, isCurrent = () => true) =>
    resolveWorkspaceRoute(parseWorkspaceRoute(search), {
      getAuthorizedWorkspaceIds: () =>
        store.hasLoadedWorkspaceList() ? store.getWorkspaces().map(({ id }) => id) : null,
      getActiveWorkspaceId: () => store.getActiveWorkspace()?.id || null,
      isDemoMode: () => store.getIsDemoMode(),
      lookupDocument: (id) => apiClient.getDocument(id),
      loadWorkspace: (id, seedIfEmpty) => store.setActiveWorkspace(id, { seedIfEmpty }),
      getVisibleDocumentWorkspaceId: (id) => store.findDoc(id)?.workspaceId || null,
      getFirstVisibleDocumentId: () => store.getTree()[0]?.id || null,
    }, isCurrent);

  return { store, list, getTree, lookupDocument, create, resolve };
}

function memoryHistory(initialPath: string) {
  let cursor = 0;
  const stack = [initialPath];
  const location = new URL(initialPath, 'https://noter.example');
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
    browser: { location, history: { pushState, replaceState, state: null } } as unknown as
      Pick<Window, 'location' | 'history'>,
    stack,
    step: (delta: 1 | -1) => {
      cursor += delta;
      location.href = new URL(stack[cursor], location.origin).href;
      return location.search;
    },
  };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('workspace links and history', () => {
  it('opens a direct cross-space link after membership, without loading the default workspace', async () => {
    const { store, getTree, lookupDocument, resolve } = setup();
    expect(await resolve('?workspaceId=ws-b&docId=doc-b')).toEqual({ status: 'retryable' });
    expect(getTree).not.toHaveBeenCalled();

    await store.init({ loadActiveWorkspace: false });
    expect(await resolve('?workspaceId=ws-b&docId=doc-b')).toEqual({
      status: 'ready',
      workspaceId: 'ws-b',
      docId: 'doc-b',
    });
    expect(getTree.mock.calls).toEqual([['ws-b']]);
    expect(lookupDocument).not.toHaveBeenCalled();
  });

  it('resolves an old docId link once at the authorization boundary and canonicalizes it', async () => {
    const { store, lookupDocument, resolve } = setup();
    await store.init({ loadActiveWorkspace: false });
    const history = memoryHistory('/?docId=doc-b&modal=comments');
    const result = await resolve(history.browser.location.search);
    expect(result).toEqual({ status: 'ready', workspaceId: 'ws-b', docId: 'doc-b' });
    expect(lookupDocument.mock.calls).toEqual([['doc-b']]);

    if (result.status !== 'ready') throw new Error('Test route did not resolve');
    writeWorkspacePath(
      buildWorkspacePath(result.workspaceId, result.docId, history.browser.location.search),
      'replace',
      history.browser,
    );
    expect(history.stack).toEqual(['/?workspaceId=ws-b&docId=doc-b&modal=comments']);
  });

  it('does not fall back across workspace membership, a mismatched ID, or a missing page', async () => {
    const { store, getTree, create, lookupDocument, resolve } = setup();
    await store.init({ loadActiveWorkspace: false });

    expect(await resolve('?workspaceId=ws-c&docId=doc-b')).toEqual({ status: 'unavailable' });
    expect(getTree).not.toHaveBeenCalled();

    getTree.mockResolvedValueOnce([]);
    expect(await resolve('?workspaceId=ws-a&docId=doc-b')).toEqual({ status: 'unavailable' });
    expect(create).not.toHaveBeenCalled();

    lookupDocument.mockRejectedValueOnce(new ApiRequestError('文档不可访问', 404));
    expect(await resolve('?docId=doc-private')).toEqual({ status: 'unavailable' });
    expect(getTree.mock.calls).toEqual([['ws-a']]);
  });

  it('distinguishes a transient failure from missing access and retries the same address', async () => {
    const { store, list, getTree, resolve } = setup();
    const search = '?workspaceId=ws-b&docId=doc-b';
    list.mockRejectedValueOnce(new Error('network unavailable'));
    await store.init({ loadActiveWorkspace: false });
    expect(await resolve(search)).toEqual({ status: 'retryable' });
    expect(getTree).not.toHaveBeenCalled();

    await store.init({ loadActiveWorkspace: false });
    getTree.mockRejectedValueOnce(new ApiRequestError('temporarily unavailable', 503));
    expect(await resolve(search)).toEqual({ status: 'retryable' });
    expect(await resolve(search)).toEqual({ status: 'ready', workspaceId: 'ws-b', docId: 'doc-b' });
  });

  it('resolves back and forward to the recorded workspace and document, not the last active workspace', async () => {
    const { store, resolve } = setup();
    await store.init({ loadActiveWorkspace: false });
    const history = memoryHistory(buildWorkspacePath('ws-a', 'doc-a'));
    const a = { status: 'ready', workspaceId: 'ws-a', docId: 'doc-a' };
    const b = { status: 'ready', workspaceId: 'ws-b', docId: 'doc-b' };

    expect(await resolve(history.browser.location.search)).toEqual(a);
    const pathB = buildWorkspacePath('ws-b', 'doc-b');
    writeWorkspacePath(pathB, 'push', history.browser);
    expect(await resolve(history.browser.location.search)).toEqual(b);
    writeWorkspacePath(pathB, 'push', history.browser);
    expect(history.stack).toHaveLength(2);
    expect(await resolve(history.step(-1))).toEqual(a);
    expect(await resolve(history.step(1))).toEqual(b);
  });

  it('does not overwrite the latest tree when a prior A → B → A request completes late', async () => {
    const { store, getTree, resolve } = setup();
    await store.init({ loadActiveWorkspace: false });
    let complete!: (nodes: DocumentTreeNode[]) => void;
    getTree.mockReturnValueOnce(new Promise((resolveTree) => { complete = resolveTree; }));

    const first = resolve('?workspaceId=ws-a&docId=doc-old');
    expect(await resolve('?workspaceId=ws-b&docId=doc-b')).toEqual({
      status: 'ready',
      workspaceId: 'ws-b',
      docId: 'doc-b',
    });
    expect(await resolve('?workspaceId=ws-a&docId=doc-a')).toEqual({
      status: 'ready',
      workspaceId: 'ws-a',
      docId: 'doc-a',
    });

    complete([document('doc-old', 'ws-a')]);
    expect(await first).toEqual({ status: 'superseded' });
    expect(store.getTree().map(({ id }) => id)).toEqual(['doc-a']);
  });

  it('keeps demo inspection and offline legacy links independent of API document lookup', async () => {
    const { store, getTree, lookupDocument, resolve } = setup();
    store.prepareUser('user-demo');
    await store.init({ loadActiveWorkspace: false });
    const workspaceId = store.getActiveWorkspace()?.id;

    expect(await resolve('?view=dashboard&docId=doc-welcome')).toEqual({
      status: 'ready', workspaceId, docId: null,
    });
    expect(await resolve('?view=editor&modal=comments')).toEqual({
      status: 'ready', workspaceId, docId: 'doc-welcome',
    });
    expect(await resolve('?docId=doc-arch')).toEqual({
      status: 'ready', workspaceId, docId: 'doc-arch',
    });
    expect(getTree).not.toHaveBeenCalled();
    expect(lookupDocument).not.toHaveBeenCalled();
  });

  it('clears stale workspace/doc search params while preserving base path and hash invites', () => {
    const rootHistory = memoryHistory('/?workspaceId=ws-a&docId=doc-a&modal=share');
    expect(clearWorkspaceSearchPreservingHash(rootHistory.browser)).toBe('/');
    expect(rootHistory.browser.location.search).toBe('');
    expect(rootHistory.browser.history.replaceState).toHaveBeenCalledTimes(1);

    const inviteHistory = memoryHistory('/noter/?workspaceId=ws-a&docId=doc-a#invite=tok-123');
    expect(clearWorkspaceSearchPreservingHash(inviteHistory.browser)).toBe('/noter/#invite=tok-123');
    expect(inviteHistory.browser.location.pathname).toBe('/noter/');
    expect(inviteHistory.browser.location.search).toBe('');
    expect(inviteHistory.browser.location.hash).toBe('#invite=tok-123');
    expect(inviteHistory.browser.history.replaceState).toHaveBeenCalledTimes(1);

    const cleanHistory = memoryHistory('/noter/#invite=tok-123');
    expect(clearWorkspaceSearchPreservingHash(cleanHistory.browser)).toBe('/noter/#invite=tok-123');
    expect(cleanHistory.browser.history.replaceState).not.toHaveBeenCalled();
  });
});
