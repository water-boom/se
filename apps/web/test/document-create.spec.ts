import { afterEach, describe, expect, it, vi } from 'vitest';
import { DocPermission, DocumentDetailResponse } from '@syncnote/shared';
import { apiClient } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';

const createResponse = (overrides: Partial<DocumentDetailResponse> = {}): DocumentDetailResponse => ({
  id: 'real-doc-id',
  workspaceId: 'ws-1',
  parentId: null,
  treePath: '/real-doc-id/',
  rank: '0|100000:',
  title: '新页面',
  contentAst: { type: 'doc', content: [] },
  contentMd: '',
  currentVersion: 1,
  isRestricted: false,
  isLocked: false,
  lockedBy: null,
  isDeleted: false,
  createdBy: 'user-1',
  effectivePermission: DocPermission.EDIT,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  ...overrides,
});

function newStore(): KnowledgeBaseStore {
  const store = new KnowledgeBaseStore();
  (store as any).activeWorkspaceId = 'ws-1';
  return store;
}

afterEach(() => { vi.restoreAllMocks(); });

describe('Create document with the server ID', () => {
  it('waits for the server before adding and returning a document', async () => {
    const store = newStore();
    let complete!: (doc: DocumentDetailResponse) => void;
    const request = new Promise<DocumentDetailResponse>((resolve) => { complete = resolve; });
    const create = vi.spyOn(apiClient, 'createDocument').mockReturnValue(request);
    const result = store.createDoc(null, '新页面');
    expect(store.getTree()).toEqual([]);
    expect(create).toHaveBeenCalledWith({ workspaceId: 'ws-1', parentId: null, title: '新页面' });
    complete(createResponse());
    const doc = await result;
    expect(doc.id).toBe('real-doc-id');
    expect(store.findDoc(doc.id)).toEqual(doc);
    expect(store.getTree()).toHaveLength(1);
  });

  it('keeps the tree unchanged when the server rejects creation', async () => {
    const store = newStore();
    vi.spyOn(apiClient, 'createDocument').mockRejectedValue(new Error('没有创建权限'));
    await expect(store.createDoc(null, '新页面')).rejects.toThrow('没有创建权限');
    expect(store.getTree()).toEqual([]);
  });

  it('adds a child under its real parent with server-provided path', async () => {
    const store = newStore();
    (store as any).tree = [{ ...createResponse({ id: 'parent', treePath: '/parent/' }), children: [] }];
    vi.spyOn(apiClient, 'createDocument').mockResolvedValue(createResponse({
      parentId: 'parent', treePath: '/parent/real-doc-id/',
    }));
    const child = await store.createDoc('parent', '新页面');
    expect(store.findDoc('parent')?.children).toContainEqual(child);
    expect(child.treePath).toBe('/parent/real-doc-id/');
  });

  it('does not add a late response to a different workspace', async () => {
    const store = newStore();
    let complete!: (doc: DocumentDetailResponse) => void;
    vi.spyOn(apiClient, 'createDocument').mockReturnValue(new Promise((resolve) => { complete = resolve; }));
    const result = store.createDoc(null, '新页面');
    (store as any).activeWorkspaceId = 'ws-2';
    complete(createResponse());
    expect((await result).id).toBe('real-doc-id');
    expect(store.getTree()).toEqual([]);
  });
});
