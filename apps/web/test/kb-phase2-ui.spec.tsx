import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UserRole } from '@syncnote/shared';
import { apiClient } from '../src/services/apiClient';
import { ExtendedDocNode, kbStore } from '../src/services/knowledgeBaseStore';
import { TooltipProvider } from '../src/components/ui';
import {
  computeKnowledgeHealth,
  isDocReviewDue,
} from '../src/components/Dashboard/dashboardInsights';
import { WorkspaceDashboard } from '../src/components/Dashboard/WorkspaceDashboard';
import {
  SearchModal,
  executeMultiFilterSearch,
  mapBackendSearchItems,
  resolveSearchResultNavigation,
  resolveUpdatedAfterIso,
} from '../src/components/Modals/SearchModal';
import {
  DocumentMetaBar,
  computeReviewAtAfterDays,
  dateInputToReviewAtIso,
} from '../src/components/Editor/DocumentMetaBar';
import {
  READ_FIRST_STORAGE_KEY,
  getReadFirstPreference,
  setReadFirstPreference,
} from '../src/components/Editor/CollabEditor';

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
    DialogDescription: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <p className={className}>{children}</p>
    ),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Wave 3B: Knowledge Freshness, Multi-Filter Cross-Workspace Search & Read-First UI', () => {
  it('flags locked and unlocked overdue docs in reviewDueDocs and excludes them from staleDocs', () => {
    const now = new Date('2026-12-13T10:00:00.000Z').getTime();

    expect(isDocReviewDue('2026-12-10T00:00:00.000Z', now)).toBe(true);
    expect(isDocReviewDue('2026-12-20T00:00:00.000Z', now)).toBe(false);
    expect(isDocReviewDue(null, now)).toBe(false);

    const docs: ExtendedDocNode[] = [
      {
        id: 'doc-locked-overdue',
        parentId: null,
        workspaceId: 'ws-1',
        title: '核心安全基线规范',
        treePath: '/doc-locked-overdue',
        rank: 'g00000',
        isRestricted: false,
        isLocked: true,
        lockedBy: 'u-1',
        reviewAt: '2026-12-01T00:00:00.000Z',
        tags: ['tag-sec'],
        createdAt: '2026-08-01T00:00:00.000Z',
        updatedAt: '2026-08-15T00:00:00.000Z',
      },
      {
        id: 'doc-unlocked-overdue',
        parentId: null,
        workspaceId: 'ws-1',
        title: '上线检查清单',
        treePath: '/doc-unlocked-overdue',
        rank: 'h00000',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        reviewAt: '2026-12-05T00:00:00.000Z',
        tags: ['tag-ops'],
        createdAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-09-02T00:00:00.000Z',
      },
      {
        id: 'doc-stale-only',
        parentId: null,
        workspaceId: 'ws-1',
        title: '历史 API 说明',
        treePath: '/doc-stale-only',
        rank: 'i00000',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        reviewAt: '2027-01-15T00:00:00.000Z',
        tags: [],
        createdAt: '2026-09-01T00:00:00.000Z',
        updatedAt: '2026-10-01T00:00:00.000Z',
      },
    ];

    const health = computeKnowledgeHealth(docs, 30, now);
    expect(health.reviewDueDocs.map((d) => d.id)).toEqual([
      'doc-locked-overdue',
      'doc-unlocked-overdue',
    ]);
    expect(health.staleDocs.map((d) => d.id)).toEqual(['doc-stale-only']);

    vi.spyOn(kbStore, 'getTree').mockReturnValue(docs);
    vi.spyOn(kbStore, 'getAllDocs').mockReturnValue(docs);
    vi.spyOn(kbStore, 'getActiveWorkspace').mockReturnValue({
      id: 'ws-1',
      name: '架构知识空间',
      slug: 'arch',
      icon: null,
      role: UserRole.EDITOR,
      ownerId: 'u-1',
      createdAt: '2026-08-01T00:00:00.000Z',
    });

    const html = renderToStaticMarkup(
      <TooltipProvider>
        <WorkspaceDashboard onSelectDoc={() => {}} onOpenSettings={() => {}} />
      </TooltipProvider>,
    );

    expect(html).toContain('aria-label="知识目录视图"');
    expect(html).toContain('>待复审</button>');
    expect(html).toContain('核心安全基线规范');
    expect(html).toContain('核验针对当前内容，定稿只限制编辑；两个状态独立。');
    expect(html).toContain('title="已定稿：正文锁定"');
    expect(html).toContain('dateTime="2026-12-01T00:00:00.000Z"');
  });

  it('wires multi-filter search params to apiClient.search / searchAllWorkspaces and navigates cross-workspace results', async () => {
    const fixedNow = new Date('2026-12-13T12:00:00.000Z').getTime();
    const expectedUpdatedAfter = resolveUpdatedAfterIso('30d', fixedNow);
    expect(expectedUpdatedAfter).toBe('2026-11-13T12:00:00.000Z');

    const wsSearchSpy = vi.spyOn(apiClient, 'search').mockResolvedValue([]);
    await executeMultiFilterSearch({
      scope: 'workspace',
      workspaceId: 'ws-1',
      query: '网关设计',
      onlyLocked: true,
      selectedTagId: 'tag-arch',
      updatedRange: '30d',
      nowMs: fixedNow,
    });

    expect(wsSearchSpy).toHaveBeenCalledWith('ws-1', {
      q: '网关设计',
      isLocked: true,
      tagId: 'tag-arch',
      updatedAfter: expectedUpdatedAfter,
      limit: 30,
    });

    const allSearchSpy = vi.spyOn(apiClient, 'searchAllWorkspaces').mockResolvedValue([
      {
        docId: 'doc-remote-1',
        workspaceId: 'ws-2',
        workspaceName: '安全合规中心',
        title: '等保复审记录',
        highlightedTitle: '等保复审记录',
        highlightedContent: '<em>等保</em>复审要点',
        isLocked: true,
        reviewAt: '2026-12-01T00:00:00.000Z',
        updatedAt: '2026-12-10T00:00:00.000Z',
      },
    ]);

    const crossItems = await executeMultiFilterSearch({
      scope: 'all',
      workspaceId: 'ws-1',
      query: '',
      onlyLocked: true,
      selectedTagId: 'tag-ignored-in-all',
      updatedRange: '7d',
      nowMs: fixedNow,
    });

    expect(allSearchSpy).toHaveBeenCalledWith({
      isLocked: true,
      updatedAfter: '2026-12-06T12:00:00.000Z',
      limit: 30,
    });

    const mapped = mapBackendSearchItems(crossItems, 'ws-1');
    expect(mapped[0].workspaceName).toBe('安全合规中心');
    expect(mapped[0].doc.isLocked).toBe(true);
    expect(mapped[0].doc.workspaceId).toBe('ws-2');

    const onSelectDoc = vi.fn();
    const onSelectCrossWorkspaceDoc = vi.fn();

    resolveSearchResultNavigation(
      { id: 'doc-remote-1', workspaceId: 'ws-2' },
      'ws-1',
      onSelectDoc,
      onSelectCrossWorkspaceDoc,
    );
    expect(onSelectCrossWorkspaceDoc).toHaveBeenCalledWith('ws-2', 'doc-remote-1');
    expect(onSelectDoc).not.toHaveBeenCalled();

    resolveSearchResultNavigation(
      { id: 'doc-local-1', workspaceId: 'ws-1' },
      'ws-1',
      onSelectDoc,
      onSelectCrossWorkspaceDoc,
    );
    expect(onSelectDoc).toHaveBeenCalledWith('doc-local-1');

    vi.spyOn(kbStore, 'getTags').mockReturnValue([]);
    vi.spyOn(kbStore, 'getAllDocs').mockReturnValue([]);
    vi.spyOn(kbStore, 'getActiveWorkspace').mockReturnValue({
      id: 'ws-1',
      name: '研发中心',
      slug: 'rd',
      icon: null,
      role: UserRole.EDITOR,
      ownerId: 'u-1',
      createdAt: '2026-10-01T00:00:00.000Z',
    });

    const modalHtml = renderToStaticMarkup(
      <SearchModal
        isOpen={true}
        onClose={() => {}}
        onSelectDoc={() => {}}
        onSelectCrossWorkspaceDoc={() => {}}
      />,
    );
    expect(modalHtml).toContain('当前空间');
    expect(modalHtml).toContain('全部空间');
    expect(modalHtml).toContain('近 7 天');
    expect(modalHtml).toContain('近 30 天');
    expect(modalHtml).toContain('近 90 天');
    expect(modalHtml).toContain('仅看已定稿');
  });

  it('displays overdue review badge on locked docs and supports reviewAt updates on unlocked docs in DocumentMetaBar', () => {
    const lockedOverdueHtml = renderToStaticMarkup(
      <DocumentMetaBar
        docEmoji="emblem:shield"
        coverGradient={null}
        localTitle="发布审批制度"
        isEditorReadOnly={true}
        canEdit={false}
        charCount={900}
        isConnected={true}
        isSynced={true}
        lockState={{
          docId: 'doc-locked-1',
          isLocked: true,
          lockedBy: 'u-1',
          lockedByName: '管理员',
          lockedAt: '2026-10-01T00:00:00.000Z',
          lockReason: '年度正式定稿',
          reviewAt: '2020-01-15T00:00:00.000Z',
        }}
        canUnlock={true}
        reviewAt="2020-01-15T00:00:00.000Z"
        workspaceTags={[]}
        attachedTagIds={[]}
        workspaceName="制度空间"
        canViewHistory={true}
        onUpdateReviewAt={() => {}}
        onSelectEmoji={() => {}}
        onSelectCover={() => {}}
        onTitleChange={() => {}}
        onTitleFocus={() => {}}
        onTitleBlur={() => {}}
        onTitleEnter={() => {}}
        titleTextareaRef={{ current: null }}
        onAttachTag={() => {}}
        onDetachTag={() => {}}
        onUnlock={() => {}}
      />,
    );

    expect(lockedOverdueHtml).toContain('文档复审提醒');
    expect(lockedOverdueHtml).toContain('已到提醒日');
    expect(lockedOverdueHtml).toContain('dateTime="2020-01-15T00:00:00.000Z"');
    expect(lockedOverdueHtml).not.toContain('设置提醒');
    expect(lockedOverdueHtml).not.toContain('调整');

    const unlockedHtml = renderToStaticMarkup(
      <DocumentMetaBar
        docEmoji="emblem:folio"
        coverGradient={null}
        localTitle="接口设计草案"
        isEditorReadOnly={false}
        canEdit={true}
        charCount={420}
        isConnected={true}
        isSynced={true}
        lockState={{
          docId: 'doc-unlocked-1',
          isLocked: false,
          lockedBy: null,
          lockedByName: null,
          lockedAt: null,
          lockReason: null,
          reviewAt: null,
        }}
        canUnlock={false}
        reviewAt={null}
        workspaceTags={[]}
        attachedTagIds={[]}
        workspaceName="研发空间"
        canViewHistory={true}
        onUpdateReviewAt={() => {}}
        onSelectEmoji={() => {}}
        onSelectCover={() => {}}
        onTitleChange={() => {}}
        onTitleFocus={() => {}}
        onTitleBlur={() => {}}
        onTitleEnter={() => {}}
        titleTextareaRef={{ current: null }}
        onAttachTag={() => {}}
        onDetachTag={() => {}}
        onUnlock={() => {}}
      />,
    );

    expect(unlockedHtml).toContain('设置提醒');

    const fixedNow = new Date('2026-12-13T00:00:00.000Z').getTime();
    const iso30 = computeReviewAtAfterDays(30, fixedNow);
    expect(iso30).toBe('2027-01-12T00:00:00.000Z');
    expect(dateInputToReviewAtIso('2027-03-01')).toBe('2027-03-01T23:59:59.000Z');
    expect(dateInputToReviewAtIso('')).toBeNull();

    const docNode: ExtendedDocNode = {
      id: 'doc-unlocked-1',
      parentId: null,
      workspaceId: 'ws-1',
      title: '接口设计草案',
      treePath: '/doc-unlocked-1',
      rank: 'h00000',
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      reviewAt: null,
      createdAt: '2026-12-01T00:00:00.000Z',
      updatedAt: '2026-12-01T00:00:00.000Z',
    };
    vi.spyOn(kbStore, 'findDoc').mockReturnValue(docNode);
    const metaApiSpy = vi
      .spyOn(apiClient, 'updateDocumentMeta')
      .mockResolvedValue({ ...docNode, reviewAt: iso30 } as any);

    kbStore.updateDocMeta('doc-unlocked-1', { reviewAt: iso30 });
    expect(docNode.reviewAt).toBe(iso30);
    expect(metaApiSpy).toHaveBeenCalledWith('doc-unlocked-1', { reviewAt: iso30 });
  });

  it('defaults read-first mode to true and persists user preference safely', () => {
    expect(getReadFirstPreference()).toBe(true);

    const store = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (key: string) => store.get(key) ?? null,
        setItem: (key: string, val: string) => {
          store.set(key, val);
        },
      },
    });

    expect(getReadFirstPreference()).toBe(true);
    setReadFirstPreference(false);
    expect(store.get(READ_FIRST_STORAGE_KEY)).toBe('false');
    expect(getReadFirstPreference()).toBe(false);
    setReadFirstPreference(true);
    expect(store.get(READ_FIRST_STORAGE_KEY)).toBe('true');
    expect(getReadFirstPreference()).toBe(true);
  });
});
