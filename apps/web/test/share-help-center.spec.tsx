import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import {
  AuditAction,
  PublicShareTreeNodeDto,
  SharePermission,
  UserRole,
} from '@syncnote/shared';
import {
  buildPublicShareTree,
  buildShareChapterSearch,
  estimateReadingMetrics,
  extractAstHeadings,
  filterShareTreeBranches,
  findShareChapterContext,
  flattenShareTreeOrder,
  parseShareChapterId,
} from '../src/components/PublicShare/shareReaderHelpers';
import {
  getShareAuthMeta,
  getShareTree,
  openShare,
  openShareDocument,
} from '../src/services/publicShare';
import { ShareModal, buildShareSnippet } from '../src/components/Modals/ShareModal';
import {
  computeKnowledgeHealth,
  formatTeamActivityEntry,
} from '../src/components/Dashboard/dashboardInsights';
import { WorkspaceDashboard } from '../src/components/Dashboard/WorkspaceDashboard';
import { TooltipProvider } from '../src/components/ui';
import { apiClient } from '../src/services/apiClient';
import { kbStore, ExtendedDocNode, KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';

vi.mock('../src/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/components/ui')>();
  return {
    ...actual,
    Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
      open ? <div data-testid="mock-dialog">{children}</div> : null,
    DialogContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <div className={className}>{children}</div>
    ),
    DialogTitle: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <h2 className={className}>{children}</h2>
    ),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('KB Help-Center Reader & Governance Increments', () => {
  it('extracts deterministic AST headings and reading metrics cleanly', () => {
    const ast = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: '系统架构总览' }] },
        {
          type: 'paragraph',
          content: [{ type: 'text', text: 'Noter 团队知识库提供目录化导航与定稿锁治理。' }],
        },
        { type: 'heading', attrs: { level: 2 }, content: [{ type: 'text', text: '  ' }] },
        { type: 'heading', attrs: { level: 4 }, content: [{ type: 'text', text: '深度子节点' }] },
      ],
    };

    const headings = extractAstHeadings(ast);
    expect(headings).toEqual([
      { id: 'share-heading-0', level: 1, text: '系统架构总览' },
      { id: 'share-heading-1', level: 3, text: '深度子节点' },
    ]);

    const metrics = estimateReadingMetrics(ast);
    expect(metrics.wordCount).toBeGreaterThan(10);
    expect(metrics.readingMinutes).toBe(1);
  });

  it('builds LexoRank-sorted chapter tree, resolves prev/next navigation and ?doc= query state', () => {
    const nodes: PublicShareTreeNodeDto[] = [
      {
        id: 'root',
        parentId: null,
        title: '研发规范手册',
        icon: null,
        rank: 'h00000',
        isLocked: true,
        updatedAt: '2026-12-01T00:00:00.000Z',
      },
      {
        id: 'ch-2',
        parentId: 'root',
        title: '发布流程',
        icon: null,
        rank: 'i00000',
        isLocked: false,
        updatedAt: '2026-12-02T00:00:00.000Z',
      },
      {
        id: 'ch-1',
        parentId: 'root',
        title: '代码规范',
        icon: null,
        rank: 'h10000',
        isLocked: false,
        updatedAt: '2026-12-02T00:00:00.000Z',
      },
      {
        id: 'ch-1-1',
        parentId: 'ch-1',
        title: '命名约定',
        icon: null,
        rank: 'h00000',
        isLocked: false,
        updatedAt: '2026-12-03T00:00:00.000Z',
      },
    ];

    const tree = buildPublicShareTree(nodes);
    const flat = flattenShareTreeOrder(tree);
    expect(flat.map((item) => item.node.id)).toEqual(['root', 'ch-1', 'ch-1-1', 'ch-2']);

    const ctx = findShareChapterContext(flat, 'ch-1-1');
    expect(ctx.prev?.id).toBe('ch-1');
    expect(ctx.next?.id).toBe('ch-2');
    expect(ctx.trail.map((n) => n.id)).toEqual(['root', 'ch-1', 'ch-1-1']);

    const filtered = filterShareTreeBranches(tree, '命名');
    expect(filtered).toHaveLength(1);
    expect(filtered[0].children.map((c) => c.id)).toEqual(['ch-1']);
    expect(filtered[0].children[0].children.map((c) => c.id)).toEqual(['ch-1-1']);

    expect(parseShareChapterId('?doc=ch-1-1&foo=bar')).toBe('ch-1-1');
    expect(buildShareChapterSearch('?foo=bar', 'ch-1-1', 'root')).toBe('?foo=bar&doc=ch-1-1');
    expect(buildShareChapterSearch('?foo=bar&doc=ch-1-1', 'root', 'root')).toBe('?foo=bar');
  });

  it('fetches directory share tree and child documents using scoped ShareAccessToken', async () => {
    const token = `header.${btoa(JSON.stringify({ rootDocId: 'root', includeChildren: true }))}.sig`;
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: {
            shareAccessToken: token,
            rootDocId: 'root',
            includeChildren: true,
          },
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: { id: 'root', title: '手册首页', contentMd: '主页' } }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({
          data: [{ id: 'root', parentId: null, title: '手册首页', rank: 'h00000', isLocked: false, updatedAt: '' }],
        }),
      })
      .mockResolvedValueOnce({
        ok: true,
        json: async () => ({ data: { id: 'ch-1', title: '子章节', contentMd: '章节正文' } }),
      });

    vi.stubGlobal('fetch', fetchMock);

    const rootDoc = await openShare('dir-token');
    expect(rootDoc.id).toBe('root');
    expect(getShareAuthMeta('dir-token')?.includeChildren).toBe(true);

    const tree = await getShareTree('dir-token');
    expect(tree).toHaveLength(1);
    expect(fetchMock.mock.calls[2][0]).toContain('/shares/dir-token/tree');
    expect(fetchMock.mock.calls[2][1].headers.Authorization).toBe(`Bearer ${token}`);

    const childDoc = await openShareDocument('dir-token', 'ch-1');
    expect(childDoc.title).toBe('子章节');
    expect(fetchMock.mock.calls[3][0]).toContain('/documents/ch-1');
  });

  it('labels directory help-center shares in ShareModal share snippet', () => {
    const snippet = buildShareSnippet(
      '团队手册',
      {
        shareToken: 'tk_dir',
        permission: SharePermission.READ,
        allowExport: true,
        expiresAt: null,
        hasPassword: false,
        includeChildren: true,
      },
      'https://kb.internal',
    );
    expect(snippet).toContain('目录级帮助中心外链分享');
    expect(snippet).toContain('https://kb.internal/share/tk_dir');
  });

  it('computes workspace knowledge health radar and renders governance indicators', () => {
    const now = new Date('2026-12-10T10:00:00.000Z').getTime();
    const docs: ExtendedDocNode[] = [
      {
        id: 'd-locked',
        parentId: null,
        workspaceId: 'ws-1',
        title: '已定稿制度',
        treePath: '/d-locked',
        rank: 'h00000',
        isRestricted: false,
        isLocked: true,
        lockedBy: 'u-1',
        tags: ['t-1'],
        createdAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-09-05T00:00:00.000Z',
      },
      {
        id: 'd-stale',
        parentId: null,
        workspaceId: 'ws-1',
        title: '旧版接口说明',
        treePath: '/d-stale',
        rank: 'i00000',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        tags: [],
        createdAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-10-01T00:00:00.000Z',
      },
    ];

    const summary = computeKnowledgeHealth(docs, 30, now);
    expect(summary.authorityRatio).toBe(50);
    expect(summary.staleDocs.map((d) => d.id)).toEqual(['d-stale']);
    expect(summary.untaggedDocs.map((d) => d.id)).toEqual(['d-stale']);

    const formatted = formatTeamActivityEntry({
      id: 'audit-1',
      workspaceId: 'ws-1',
      docId: 'd-locked',
      docTitle: '已定稿制度',
      userId: 'u-1',
      username: '张架构',
      action: AuditAction.DOC_LOCK,
      details: null,
      ipAddress: null,
      createdAt: '2026-12-10T09:00:00.000Z',
    });
    expect(formatted.actorName).toBe('张架构');
    expect(formatted.verb).toBe('定稿锁定了');
    expect(formatted.targetTitle).toBe('已定稿制度');

    const tplCreate = formatTeamActivityEntry({
      id: 'audit-tpl-1',
      workspaceId: 'ws-1',
      docId: null,
      userId: 'u-1',
      username: '张架构',
      action: AuditAction.TEMPLATE_CREATE,
      details: null,
      ipAddress: null,
      createdAt: '2026-12-10T09:01:00.000Z',
    });
    expect(tplCreate.verb).toBe('创建了空间模板');

    const tplUpdate = formatTeamActivityEntry({
      id: 'audit-tpl-2',
      workspaceId: 'ws-1',
      docId: null,
      userId: 'u-1',
      username: '张架构',
      action: AuditAction.TEMPLATE_UPDATE,
      details: null,
      ipAddress: null,
      createdAt: '2026-12-10T09:02:00.000Z',
    });
    expect(tplUpdate.verb).toBe('更新了空间模板');

    const tplDelete = formatTeamActivityEntry({
      id: 'audit-tpl-3',
      workspaceId: 'ws-1',
      docId: null,
      userId: 'u-1',
      username: '张架构',
      action: AuditAction.TEMPLATE_DELETE,
      details: null,
      ipAddress: null,
      createdAt: '2026-12-10T09:03:00.000Z',
    });
    expect(tplDelete.verb).toBe('删除了空间模板');

    vi.spyOn(kbStore, 'getTree').mockReturnValue(docs);
    vi.spyOn(kbStore, 'getAllDocs').mockReturnValue(docs);
    vi.spyOn(kbStore, 'getActiveWorkspace').mockReturnValue({
      id: 'ws-1',
      name: '平台研发空间',
      slug: 'plat',
      icon: null,
      role: UserRole.EDITOR,
      ownerId: 'u-1',
      createdAt: '2026-09-01T00:00:00.000Z',
    });

    const html = renderToStaticMarkup(
      <TooltipProvider>
        <WorkspaceDashboard onSelectDoc={() => {}} onOpenSettings={() => {}} />
      </TooltipProvider>,
    );
    expect(html).toContain('知识库健康度');
    expect(html).toContain('待复核 &gt;30天');
    expect(html).toContain('未归类标签');
    expect(html).toContain('浏览资料');
  });

  it('forwards includeChildren in createShare, preserves it in loadShares, and renders directory switch & badge in ShareModal', async () => {
    const store = new KnowledgeBaseStore();
    const createSpy = vi.spyOn(apiClient, 'createShare').mockResolvedValue({
      id: 'share-dir-1',
      docId: 'doc-root',
      shareToken: 'tok-dir-1',
      hasPassword: false,
      permission: SharePermission.READ,
      allowExport: true,
      disableCopy: false,
      includeChildren: true,
      expiresAt: null,
      createdAt: '2026-12-10T00:00:00.000Z',
    });

    const created = await store.createShare(
      'doc-root',
      SharePermission.READ,
      true,
      undefined,
      7,
      false,
      true,
    );
    expect(createSpy).toHaveBeenCalledWith('doc-root', {
      permission: SharePermission.READ,
      password: undefined,
      expiresInDays: 7,
      allowExport: true,
      disableCopy: false,
      includeChildren: true,
    });
    expect(created.includeChildren).toBe(true);

    vi.spyOn(apiClient, 'getShares').mockResolvedValue([created]);
    const loaded = await store.loadShares('doc-root');
    expect(loaded[0].includeChildren).toBe(true);

    vi.spyOn(kbStore, 'getShares').mockReturnValue([created]);
    vi.spyOn(kbStore, 'findDoc').mockReturnValue(null);
    vi.spyOn(kbStore, 'getMembers').mockReturnValue([]);
    vi.spyOn(apiClient, 'getToken').mockReturnValue('');

    const html = renderToStaticMarkup(
      <ShareModal
        isOpen={true}
        docId="doc-root"
        docTitle="研发规范手册"
        onClose={() => {}}
      />,
    );
    expect(html).toContain('发布为目录帮助中心（包含非受限子章节）');
    expect(html).toContain('开启后访客可通过左侧目录浏览该章节下的公开子页');
    expect(html).toContain('目录站点 · 帮助中心');
  });

  it('serializes multi-dimensional search queries, cross-workspace search, and reviewAt metadata/locks', async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await apiClient.search('ws-1', {
      q: '架构',
      limit: 20,
      tagId: 'tag-1',
      isLocked: true,
      createdBy: 'u-1',
      updatedAfter: '2026-12-01T00:00:00.000Z',
      updatedBefore: '2026-12-10T00:00:00.000Z',
    });
    const wsSearchUrl = String(fetchMock.mock.calls[0][0]);
    expect(wsSearchUrl).toContain('/workspaces/ws-1/search?');
    expect(wsSearchUrl).toContain('tagId=tag-1');
    expect(wsSearchUrl).toContain('isLocked=true');
    expect(wsSearchUrl).toContain('createdBy=u-1');

    await apiClient.searchAllWorkspaces({ q: 'SOP', isLocked: false });
    const allSearchUrl = String(fetchMock.mock.calls[1][0]);
    expect(allSearchUrl).toContain('/search?');
    expect(allSearchUrl).toContain('q=SOP');
    expect(allSearchUrl).toContain('isLocked=false');

    const lockSpy = vi.spyOn(apiClient, 'acquireLock').mockResolvedValue({
      docId: 'doc-1',
      isLocked: true,
      lockedBy: 'u-1',
      lockedByName: 'Alice',
      lockedAt: '2026-12-10T00:00:00.000Z',
      lockReason: '定稿',
      reviewAt: '2027-03-01T00:00:00.000Z',
    });
    const store = new KnowledgeBaseStore();
    await store.acquireLock('doc-1', 'u-1', 'Alice', '定稿', '2027-03-01T00:00:00.000Z');
    expect(lockSpy).toHaveBeenCalledWith('doc-1', '定稿', '2027-03-01T00:00:00.000Z');
    expect(store.getLockState('doc-1').reviewAt).toBe('2027-03-01T00:00:00.000Z');
  });
});
