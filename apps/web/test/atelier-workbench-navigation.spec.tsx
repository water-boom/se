import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';
import { UserRole } from '@syncnote/shared';
import { DirectoryTree, projectDirectoryTagMatches } from '../src/components/Tree/DirectoryTree';
import { deriveDocumentNavigation, projectSidebarDirectory, updateDirectoryExclusions } from '../src/services/sidebarDirectoryProjection';
import { collectWorkboardItems, PortalWorkboard } from '../src/components/Dashboard/PortalWorkboard';
import { projectDocumentVisits, readDocumentVisits, rememberDocumentVisit } from '../src/services/recentDocumentVisits';
import { kbStore, type ExtendedDocNode } from '../src/services/knowledgeBaseStore';
import { RelatedTagDocs } from '../src/components/Editor/RelatedTagDocs';
import { SubpageGallery } from '../src/components/Editor/SubpageGallery';

const now = Date.parse('2026-12-17T08:30:00Z');
const scope = { userId: 'demo-author-one', workspaceId: 'lab-a' };
function storageFixture() {
  const data = new Map<string, string>();
  return {
    data,
    getItem: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: string) => { data.set(key, value); },
  };
}

function page(id: string, patch: Partial<ExtendedDocNode> = {}): ExtendedDocNode {
  return {
    id, title: id, workspaceId: scope.workspaceId, treePath: `/${id}/`, rank: 'h00000',
    parentId: null, isLocked: false, isRestricted: false, lockedBy: null,
    createdAt: '2026-06-08T01:00:00Z', updatedAt: '2026-12-17T08:00:00Z', ...patch,
  };
}

describe('Atelier local document visits', () => {
  it('separates accounts and workspaces, deduplicates by the last actual open, and only stores ID/time', () => {
    const storage = storageFixture();
    rememberDocumentVisit(scope, 'manual', now - 9_000, storage);
    rememberDocumentVisit(scope, 'reader', now - 4_000, storage);
    rememberDocumentVisit(scope, 'manual', now, storage);
    rememberDocumentVisit({ ...scope, userId: 'author-two' }, 'other-user', now, storage);
    rememberDocumentVisit({ ...scope, workspaceId: 'lab-b' }, 'other-space', now, storage);
    expect(readDocumentVisits(scope, storage)).toEqual([
      { docId: 'manual', visitedAt: now }, { docId: 'reader', visitedAt: now - 4_000 },
    ]);
    expect(readDocumentVisits({ ...scope, userId: 'auth-missing' }, storage)).toEqual([]);
    expect(readDocumentVisits({ ...scope, workspaceId: 'lab-b' }, storage)[0]?.docId).toBe('other-space');
    for (const value of storage.data.values()) {
      expect(JSON.parse(value).every((item: object) =>
        JSON.stringify(Object.keys(item).sort()) === '["docId","visitedAt"]',
      )).toBe(true);
    }
  });

  it('bounds visits and degrades without crashes if data is corrupted or storage disabled', () => {
    const storage = storageFixture();
    for (let i = 0; i < 40; i++) rememberDocumentVisit(scope, `page-${i}`, now + i, storage);
    rememberDocumentVisit(scope, 'invalid-clock', Number.MAX_SAFE_INTEGER, storage);
    expect(readDocumentVisits(scope, storage)).toHaveLength(30);
    expect(readDocumentVisits(scope, storage)[0]?.docId).toBe('page-39');
    for (const key of storage.data.keys()) storage.data.set(key, '{"broken":');
    expect(readDocumentVisits(scope, storage)).toEqual([]);
    const blocked = { getItem: () => { throw new Error('storage disabled'); }, setItem: vi.fn() };
    expect(() => rememberDocumentVisit(scope, 'valid', now, blocked)).not.toThrow();
    expect(readDocumentVisits(scope, blocked)).toEqual([]);
  });

  it('only projects a real visit against the active authorized directory and uses the live title', () => {
    const docs = [page('readable', { title: '已改名的手册' }), page('foreign', { workspaceId: 'lab-b' })];
    const visits = ['readable', 'deleted-or-no-acl', 'foreign'].map((docId) => ({ docId, visitedAt: now }));
    expect(projectDocumentVisits(visits, docs, scope.workspaceId)).toEqual([{ doc: docs[0], visitedAt: now }]);
  });
});

describe('Atelier compact home and directory', () => {
  it('never labels updates as visits, takes explicit favorites and review data, and prevents stale joins', () => {
    const first = page('更新的指南');
    const second = page('我的收藏', { updatedAt: '2026-12-13T08:00:00Z' });
    const due = page('要重审的说明', { updatedAt: '2026-12-02T08:00:00Z' });
    const notVisible = page('来源不在目录');
    const docs = [first, second, due, page('别的空间', { workspaceId: 'lab-b' })];
    expect(collectWorkboardItems(scope.workspaceId, docs, [], [second.id, notVisible.id], [due, notVisible])).toEqual({
      due: [due], recent: [], saved: [second], updated: [first, second, due],
    });
    const main = renderToStaticMarkup(<PortalWorkboard
      workspaceId={scope.workspaceId}
      docs={docs}
      visits={[]}
      favorites={[second.id, notVisible.id]}
      reviewDue={[due, notVisible]}
      reviews={new Map([[due.id, { status: 'NEEDS_REVIEW', reason: 'CONTENT_CHANGED' }]])}
      onSelectDoc={() => {}}
    />);
    expect(main).toContain('aria-label="最近更新"');
    expect(main).toContain('aria-label="常用收藏"');
    expect(main).toContain('正文版本已变更，需要重新核验');
    expect(main).not.toContain('aria-label="最近访问"');
    expect(main).not.toContain(notVisible.title);
    expect(main).not.toContain('别的空间');
  });

  it('keeps tags inside the directory tools, collapses empty restricted groups and leaves existing ones expanded', () => {
    const base = {
      currentUserRole: UserRole.OWNER,
      selectedDocId: null,
      onSelectDoc: () => {},
      onAddDoc: () => {},
      directoryFilter: <button aria-label="按标签筛选" />,
    };
    const empty = renderToStaticMarkup(<DirectoryTree {...base} nodes={[page('团队正文')]} />);
    const firstHeader = empty.match(/<section aria-label="知识库目录"(.*?)<\/section>/s)?.[1] ?? '';
    expect(firstHeader).toContain('aria-label="按标签筛选"');
    expect(empty).toMatch(/aria-label="受限页面"[^>]*><div[^>]*><button[^>]*aria-expanded="false"/);
    expect(empty).not.toContain('暂无可见的受限页面');
    const restricted = renderToStaticMarkup(
      <DirectoryTree {...base} nodes={[page('可见受限页', { isRestricted: true })]} />,
    );
    expect(restricted).toMatch(/aria-label="受限页面"[^>]*><div[^>]*><button[^>]*aria-expanded="true"/);
    expect(restricted).toContain('data-doc-id="可见受限页"');
    expect(restricted).toContain('[@media(pointer:coarse)]:flex');
  });
});


describe('Atelier sidebar authorization projection', () => {
  const allowed = page('ok', { title: '持续允许的页面', tags: ['group'] });
  const revoked = page('withdrawn', { title: '不再可见的页面', tags: ['group'], isRestricted: true });
  const freshTitle = { ...allowed, title: '最新权威标题' };
  const created = page('created', { title: '请求后另建的子页', tags: ['group'], parentId: allowed.id, treePath: '/ok/created/' });

  it('uses one fresh directory for normal rows, favorites, and a matching tag', () => {
    const stale = [allowed, revoked];
    const side = projectSidebarDirectory({
      tree: stale, confirmed: [freshTitle], favorites: stale, workspaceId: scope.workspaceId,
    });
    expect(side.roots.map(({ id }) => id)).toEqual([allowed.id]);
    expect(side.favorites.map(({ title }) => title)).toEqual(['最新权威标题']);
    expect(projectDirectoryTagMatches(side.docs, 'group').map(({ id }) => id)).toEqual([allowed.id]);
    expect(stale).toContain(revoked); // Never mutates the live editor tree.
  });

  it('keeps confirmed removals out on return to editing, without excluding a child created mid-request', () => {
    const proposal = updateDirectoryExclusions(undefined, [allowed.id, revoked.id], new Set([allowed.id]));
    expect([...proposal]).toEqual([revoked.id]);
    const localWithNewChild = [{ ...allowed, children: [created] }, revoked];
    const side = projectSidebarDirectory({
      tree: localWithNewChild, excluded: proposal, favorites: [revoked], workspaceId: scope.workspaceId,
    });
    expect(side.docs.map(({ id }) => id)).toEqual([allowed.id, created.id]);
    expect(side.favorites).toEqual([]);
    expect(projectDirectoryTagMatches(side.docs, 'group').map(({ id }) => id)).toEqual([allowed.id, created.id]);
    expect(updateDirectoryExclusions(proposal, [allowed.id], new Set([allowed.id, revoked.id])).has(revoked.id)).toBe(false);
    // Another user/workspace uses its own scope; there is no inherited negative set.
    const other = projectSidebarDirectory({ tree: [revoked], favorites: [], workspaceId: scope.workspaceId });
    expect(other.docs).toEqual([revoked]);
  });

  it('keeps local edits of authorized rows, and never treats a newer unauthorized row as permission', () => {
    const edited = { ...allowed, title: '刚改的允许标题', updatedAt: '2026-12-17T08:50:00Z' };
    const side = projectSidebarDirectory({
      tree: [edited, { ...revoked, updatedAt: '2026-12-17T08:52:00Z' }],
      confirmed: [freshTitle], favorites: [edited], workspaceId: scope.workspaceId,
    });
    expect(side.favorites.map(({ title }) => title)).toEqual([edited.title]);
    expect(side.docs.map(({ title }) => title)).not.toContain(revoked.title);
    const approvedButRemovedLocally = projectSidebarDirectory({
      tree: [], confirmed: [freshTitle], cachedAtCheck: new Set([allowed.id]),
      favorites: [allowed], workspaceId: scope.workspaceId,
    });
    expect(approvedButRemovedLocally.docs).toEqual([]);
    const newToThisBrowser = projectSidebarDirectory({
      tree: [], confirmed: [freshTitle], cachedAtCheck: new Set(),
      favorites: [], workspaceId: scope.workspaceId,
    });
    expect(newToThisBrowser.docs.map(({ id }) => id)).toEqual([allowed.id]);
  });
});


describe('Atelier document discovery uses the same directory as the sidebar', () => {
  it('does not fall back to stale title suggestions, but keeps newly authorized matches and new children', () => {
    const parent = page('root', { title: '可见父文档' });
    const source = page('source', { title: '可读正文', tags: ['group'], parentId: parent.id, treePath: '/root/source/' });
    const former = page('revoked', { title: '不再可见的旧题名', tags: ['group'], parentId: source.id, treePath: '/root/source/revoked/' });
    // A removed neighbor would have been the first next chapter without the common scope.
    const formerNeighbor = page('hidden-neighbor', { title: '不再可见的旧邻页', tags: ['group'], rank: 'h00001' });
    const newChild = page('new-child', { title: '真实新建子页', tags: ['group'], parentId: source.id, treePath: '/root/source/new-child/' });
    const newlyAllowed = page('new-auth', { title: '刚获得权限的同主题页', tags: ['group'], rank: 'h00002' });
    const tree = [{ ...parent, children: [{ ...source, children: [former, newChild] }] }, formerNeighbor];
    const tags = [{ id: 'group', name: '共同主题', color: '#947157' }];
    const legacyRead = vi.spyOn(kbStore, 'getAllDocs').mockReturnValue([parent, source, former, formerNeighbor]);
    const side = projectSidebarDirectory({
      tree,
      lastConfirmed: { docs: [parent, source, newlyAllowed], cachedAtCheck: new Set([parent.id, source.id, former.id, formerNeighbor.id]) },
      excluded: new Set([former.id, formerNeighbor.id]), favorites: [], workspaceId: scope.workspaceId,
    });
    const directory = { roots: side.roots, docs: side.docs, tags };
    const navigation = deriveDocumentNavigation(directory, source.id);

    expect(navigation.breadcrumbs.map(({ id }) => id)).toEqual([parent.id, source.id]);
    expect(navigation.parent?.title).toBe(parent.title);
    expect(navigation.children.map(({ title }) => title)).toEqual([newChild.title]);
    expect(navigation.adjacent.next?.id).toBe(newChild.id);
    expect(deriveDocumentNavigation(directory, newChild.id).adjacent.next?.id).toBe(newlyAllowed.id);
    try {
      const related = renderToStaticMarkup(<RelatedTagDocs docId={source.id} directory={directory} />);
      expect(related).toContain('同专题关联知识');
      expect(related).toContain(newlyAllowed.title);
      expect(related).not.toContain(former.title);
      expect(related).not.toContain(formerNeighbor.title);
      expect(related).not.toContain(newChild.title);
      expect(renderToStaticMarkup(<RelatedTagDocs docId={source.id} directory={{ docs: [], tags }} />)).toBe('');
      expect(legacyRead).not.toHaveBeenCalled();
      const hierarchy = renderToStaticMarkup(
        <SubpageGallery docId={source.id} visibleSubpages={navigation.children} readOnly />,
      );
      expect(hierarchy).toContain(newChild.title);
      expect(hierarchy).not.toContain(former.title);
    } finally {
      legacyRead.mockRestore();
    }
    const trashed = projectSidebarDirectory({
      tree, lastConfirmed: { docs: [newlyAllowed], cachedAtCheck: new Set() },
      locallyRemoved: new Set([newlyAllowed.id]), excluded: new Set([former.id, formerNeighbor.id]),
      favorites: [], workspaceId: scope.workspaceId,
    });
    expect(trashed.docs.some(({ id }) => id === newlyAllowed.id)).toBe(false);
  });

  it('does not render a placeholder link to an excluded ancestor from a retained tree path', () => {
    const live = page('retained', { parentId: 'hidden', treePath: '/hidden/retained/' });
    const nav = deriveDocumentNavigation({ roots: [live], docs: [live], tags: [] }, live.id);
    expect(nav.breadcrumbs.map(({ id }) => id)).toEqual([live.id]);
    expect(nav.parent).toBeNull();
  });
});
