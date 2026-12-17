import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UserRole, type DocumentTreeNode } from '@syncnote/shared';
import { projectDiscoveryDirectory } from '../src/hooks/useDiscoveryDirectory';
import { ApiClient } from '../src/services/apiClient';
import { kbStore } from '../src/services/knowledgeBaseStore';
import { WorkspaceDashboard } from '../src/components/Dashboard/WorkspaceDashboard';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

const iso = '2026-12-17T03:00:00Z';
const doc = (id: string, title: string, patch: Partial<DocumentTreeNode> = {}): DocumentTreeNode => ({
  id, title, workspaceId: 'discovery-a', parentId: null, treePath: `/${id}/`,
  rank: 'h00000', isLocked: false, isRestricted: false, lockedBy: null, createdAt: iso, updatedAt: iso, ...patch,
});

describe('Atelier discovery only uses the confirmed active directory', () => {
  it('projects freshly read children and tags without writing the live directory, or rejects a scope mismatch', () => {
    const child = doc('child', '真实新标题', {
      parentId: 'root',
      tags: [{ id: 'tag-verified', name: '文档治理', color: '#a43a22', workspaceId: 'discovery-a', createdAt: iso }],
    });
    const parent = doc('root', '可见父页', { children: [child] });
    const projected = projectDiscoveryDirectory([parent], 'discovery-a');
    expect(projected.docs.map(({ id, title, tags }) => ({ id, title, tags }))).toEqual([
      { id: 'root', title: '可见父页', tags: [] },
      { id: 'child', title: '真实新标题', tags: ['tag-verified'] },
    ]);
    expect(projected.tags).toEqual([{ id: 'tag-verified', name: '文档治理', color: '#a43a22' }]);
    expect(parent.children).toEqual([child]);
    expect(() => projectDiscoveryDirectory([doc('foreign', '另一空间', { workspaceId: 'other' })], 'discovery-a')).toThrow('当前工作空间');
    expect(projectDiscoveryDirectory([], 'discovery-a')).toEqual({ docs: [], tags: [] });
  });

  it('does not render old directory titles as accessible on pending, failure, or after a later ACL check', () => {
    vi.spyOn(kbStore, 'getActiveWorkspace').mockReturnValue({
      id: 'discovery-a', name: '合成知识工作台', slug: 'discovery-a', icon: null,
      role: UserRole.VIEWER, ownerId: 'owner-a', createdAt: iso,
    });
    const old = projectDiscoveryDirectory([doc('old-protected', '已经撤权的合成标题')], 'discovery-a').docs[0];
    vi.spyOn(kbStore, 'getAllDocs').mockReturnValue([old]);
    const scope = { workspaceId: 'discovery-a', retry: () => {} };
    const pending = renderToStaticMarkup(
      <WorkspaceDashboard directory={{ ...scope, status: 'checking' }} onSelectDoc={() => {}} onOpenDocDiscussion={() => {}} />,
    );
    expect(pending).toContain('正在核对可访问的目录');
    expect(pending).not.toContain(old.title);
    expect(pending).not.toContain('讨论动态');
    const failed = renderToStaticMarkup(
      <WorkspaceDashboard directory={{ ...scope, status: 'unavailable' }} onSelectDoc={() => {}} />,
    );
    expect(failed).toContain('暂无法确认可访问的目录');
    expect(failed).toContain('重试目录');
    expect(failed).not.toContain(old.title);
    expect(failed).not.toContain('暂无可见页面');
    const ready = renderToStaticMarkup(
      <WorkspaceDashboard directory={{
        ...scope, status: 'ready', ...projectDiscoveryDirectory([doc('new-public', '当前授权合成标题')], 'discovery-a'),
      }} onSelectDoc={() => {}} />,
    );
    expect(ready).toContain('当前授权合成标题');
    expect(ready).not.toContain(old.title);
  });
});

const ok = (data: unknown) => Response.json({ code: 0, message: 'ok', data });
const expired = () => Response.json({ message: 'expired' }, { status: 401 });
const user = (id: string, username = id) => ({ id, username, email: `${id}@example.invalid` });
const tokens = (id: string) => ({ accessToken: `access-${id}`, refreshToken: `refresh-${id}`, expiresIn: 900 });
const nextResponse = () => {
  let resolve!: (response: Response) => void;
  const promise = new Promise<Response>((done) => { resolve = done; });
  return { promise, resolve };
};

describe('Atelier preserves same-session identity without replaying older account requests', () => {
  it.each(['direct', 'wrapped'] as const)('keeps confirmed identity through %s token rotation', async (format) => {
    const active = user('sample-a');
    const refreshed = user(active.id, 'updated name');
    const next = tokens('rotated-a');
    const fetch = vi.fn()
      .mockResolvedValueOnce(ok({ user: active, tokens: tokens('sample-a') }))
      .mockResolvedValueOnce(expired())
      .mockResolvedValueOnce(ok(format === 'wrapped' ? { user: refreshed, tokens: next } : next))
      .mockResolvedValueOnce(ok([]));
    vi.stubGlobal('fetch', fetch);
    const client = new ApiClient();
    await client.login(active.email, 'fixture-only');
    await expect(client.listWorkspaces()).resolves.toEqual([]);
    expect(client.getCurrentUser()).toEqual(format === 'wrapped' ? refreshed : active);
    expect(client.getToken()).toBe(next.accessToken);
    expect(fetch.mock.calls[2][0]).toMatch(/\/auth\/refresh$/);
    expect(fetch.mock.calls[3][1].headers.Authorization).toBe(`Bearer ${next.accessToken}`);
  });

  it('does not refresh or retry a late old authentication error as the next signed-in account', async () => {
    const a = user('actor-a');
    const b = user('actor-b');
    const older = nextResponse();
    const fetch = vi.fn()
      .mockResolvedValueOnce(ok({ user: a, tokens: tokens(a.id) }))
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(ok({ user: b, tokens: tokens(b.id) }));
    vi.stubGlobal('fetch', fetch);
    const client = new ApiClient();
    await client.login(a.email, 'fixture-only');
    const pending = client.listWorkspaces().catch((error: unknown) => error);
    await client.login(b.email, 'fixture-only');
    older.resolve(expired());
    await expect(pending).resolves.toHaveProperty('status', 401);
    expect(fetch).toHaveBeenCalledTimes(3);
    expect(client.getCurrentUser()).toEqual(b);
    expect(client.getToken()).toBe(tokens(b.id).accessToken);
  });

  it('does not restore old credentials when a previously started rotation finishes after logout', async () => {
    const active = user('actor-a');
    const rotating = nextResponse();
    const fetch = vi.fn()
      .mockResolvedValueOnce(ok({ user: active, tokens: tokens(active.id) }))
      .mockResolvedValueOnce(expired())
      .mockReturnValueOnce(rotating.promise)
      .mockResolvedValueOnce(ok({ success: true }));
    vi.stubGlobal('fetch', fetch);
    const client = new ApiClient();
    await client.login(active.email, 'fixture-only');
    const pending = client.listWorkspaces().catch((error: unknown) => error);
    await vi.waitFor(() => expect(fetch.mock.calls[2]?.[0]).toMatch(/\/auth\/refresh$/));
    await client.logout();
    rotating.resolve(ok({ user: active, tokens: tokens('late-a') }));
    await expect(pending).resolves.toHaveProperty('status', 401);
    expect(fetch).toHaveBeenCalledTimes(4);
    expect(client.getCurrentUser()).toBeNull();
    expect(client.getToken()).toBe('');
  });

  it('does not clear a newer explicit login when a previous logout response finishes late', async () => {
    const a = user('actor-a');
    const b = user('actor-b');
    const older = nextResponse();
    const fetch = vi.fn()
      .mockResolvedValueOnce(ok({ user: a, tokens: tokens(a.id) }))
      .mockReturnValueOnce(older.promise)
      .mockResolvedValueOnce(ok({ user: b, tokens: tokens(b.id) }));
    vi.stubGlobal('fetch', fetch);
    const client = new ApiClient();
    await client.login(a.email, 'fixture-only');
    const pending = client.logout();
    await client.login(b.email, 'fixture-only');
    older.resolve(ok({ success: true }));
    await pending;
    expect(client.getCurrentUser()).toEqual(b);
    expect(client.getToken()).toBe(tokens(b.id).accessToken);
  });
});
