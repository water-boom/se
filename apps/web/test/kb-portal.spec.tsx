import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UserRole } from '@syncnote/shared';
import { KB_TEMPLATES } from '../src/config/kbTemplates';
import { apiClient } from '../src/services/apiClient';
import {
  kbStore,
  KnowledgeBaseStore,
  ExtendedDocNode,
} from '../src/services/knowledgeBaseStore';
import {
  countDescendantsInTree,
  getAdjacentDocsInTree,
} from '../src/services/store/treeHelpers';
import { WorkspaceDashboard } from '../src/components/Dashboard/WorkspaceDashboard';
import { EditorHeader } from '../src/components/Editor/EditorHeader';
import { DocumentMetaBar } from '../src/components/Editor/DocumentMetaBar';
import { SubpageGallery } from '../src/components/Editor/SubpageGallery';
import { TooltipProvider } from '../src/components/ui';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

const SAMPLE_TREE: ExtendedDocNode[] = [
  {
    id: 'doc-root-a',
    parentId: null,
    workspaceId: 'ws-1',
    title: '研发架构手册',
    treePath: '/doc-root-a/',
    rank: '0|100000',
    isRestricted: false,
    isLocked: true,
    lockedBy: 'u-1',
    lockReason: 'v2.0 正式规范',
    children: [
      {
        id: 'doc-child-a1',
        parentId: 'doc-root-a',
        workspaceId: 'ws-1',
        title: 'API 接口约定',
        treePath: '/doc-root-a/doc-child-a1/',
        rank: '0|100000',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        children: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'doc-child-a2',
        parentId: 'doc-root-a',
        workspaceId: 'ws-1',
        title: '权限隔离说明',
        treePath: '/doc-root-a/doc-child-a2/',
        rank: '0|100001',
        isRestricted: true,
        isLocked: false,
        lockedBy: null,
        children: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'doc-root-b',
    parentId: null,
    workspaceId: 'ws-1',
    title: '值班与运维指南',
    treePath: '/doc-root-b/',
    rank: '0|100001',
    isRestricted: false,
    isLocked: false,
    lockedBy: null,
    children: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

describe('Knowledge Base Portal Reorganization (W-KB-1 ~ W-KB-4)', () => {
  it('computes descendant counts and prev/next adjacent chapters across the tree', () => {
    expect(countDescendantsInTree(SAMPLE_TREE[0])).toBe(2);
    expect(countDescendantsInTree(SAMPLE_TREE[1])).toBe(0);

    const middle = getAdjacentDocsInTree(SAMPLE_TREE, 'doc-child-a1');
    expect(middle.prev?.id).toBe('doc-root-a');
    expect(middle.next?.id).toBe('doc-child-a2');

    const lastChild = getAdjacentDocsInTree(SAMPLE_TREE, 'doc-child-a2');
    expect(lastChild.prev?.id).toBe('doc-child-a1');
    expect(lastChild.next?.id).toBe('doc-root-b');

    const firstRoot = getAdjacentDocsInTree(SAMPLE_TREE, 'doc-root-a');
    expect(firstRoot.prev).toBeNull();
    expect(firstRoot.next?.id).toBe('doc-child-a1');
  });

  it('defines structured KB templates and forwards initialAst & icon via createDoc', async () => {
    const sop = KB_TEMPLATES.find((t) => t.id === 'sop');
    expect(sop).toBeDefined();
    expect(sop?.initialAst?.type).toBe('doc');
    expect(Array.isArray(sop?.initialAst?.content)).toBe(true);
    expect(sop?.contentMd.length).toBeGreaterThan(20);

    const store = new KnowledgeBaseStore();
    (store as any).activeWorkspaceId = 'ws-1';
    const createSpy = vi.spyOn(apiClient, 'createDocument').mockResolvedValue({
      id: 'doc-tpl-1',
      workspaceId: 'ws-1',
      parentId: null,
      treePath: '/doc-tpl-1/',
      rank: '0|100000',
      title: sop!.defaultTitle,
      contentAst: sop!.initialAst!,
      contentMd: '',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'u-1',
      effectivePermission: 'OWNER',
      icon: sop!.icon,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as any);

    const created = await store.createDoc(null, sop!.defaultTitle, false, {
      initialAst: sop!.initialAst,
      icon: sop!.icon,
      contentMd: sop!.contentMd,
    });

    expect(createSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'ws-1',
        title: sop!.defaultTitle,
        icon: sop!.icon,
        initialAst: sop!.initialAst,
      }),
    );
    expect(created.contentMd).toBe(sop!.contentMd);
    expect(created.icon).toBe(sop!.icon);
  });

  it('renders the team index with real template, search, and directory actions', () => {
    vi.spyOn(kbStore, 'getTree').mockReturnValue(SAMPLE_TREE);
    vi.spyOn(kbStore, 'getAllDocs').mockReturnValue([
      SAMPLE_TREE[0],
      ...(SAMPLE_TREE[0].children || []),
      SAMPLE_TREE[1],
    ]);
    vi.spyOn(kbStore, 'getActiveWorkspace').mockReturnValue({
      id: 'ws-1',
      name: '工程院知识库',
      slug: 'eng',
      icon: null,
      role: UserRole.OWNER,
      ownerId: 'u-1',
      createdAt: new Date().toISOString(),
    });

    const html = renderToStaticMarkup(
      <TooltipProvider>
        <WorkspaceDashboard
          onSelectDoc={() => {}}
          onOpenSettings={() => {}}
          onOpenSearch={() => {}}
          onOpenTemplates={() => {}}
          onOpenTrash={() => {}}
          onOpenDocDiscussion={() => {}}
        />
      </TooltipProvider>,
    );

    expect(html).toContain('知识库首页');
    expect(html).toContain('收起知识目录');
    expect(html).not.toContain('nt-portal-index-details" hidden=""');
    expect(html).toContain('aria-label="新建页面"');
    expect(html).toContain('全局检索知识库');
    expect(html).toContain('aria-label="知识目录"');
    expect(html).toContain('已核验知识');
    expect(html).not.toContain('权威定稿知识');
    expect(html).toContain('研发架构手册');
    expect(html).toContain('API 接口约定');
    expect(html).toContain('aria-label="讨论：API 接口约定"');
    expect(html).toContain('讨论动态');
    expect(html).not.toContain('已读取');
    expect(html).toContain('知识库健康度');
    expect(html).toContain('空间附件与存储配额');
  });

  it('renders EditorHeader reader/editor switch and DocumentMetaBar KB metadata cleanly', () => {
    const headerHtml = renderToStaticMarkup(
      <TooltipProvider>
        <EditorHeader
          docEmoji="emblem:layers"
          localTitle="系统架构说明"
          workspaceName="工程院知识库"
          breadcrumbs={[]}
          onNavigateHome={() => {}}
          isSidebarOpen={true}
          isFocusMode={false}
          isFullWidth={false}
          showFormattingBar={true}
          isOutlineOpen={true}
          resolvedTheme="light"
          isConnected={true}
          isSynced={true}
          isSaving={false}
          saveFailed={false}
          hasProviderOrToken={true}
          activeUsers={[]}
          isLocked={false}
          lockState={{
            docId: 'doc-1',
            isLocked: false,
            lockedBy: null,
            lockedByName: null,
            lockedAt: null,
            lockReason: null,
          }}
          canUnlock={false}
          canViewHistory={true}
          isEditorReadOnly={true}
          canSwitchReadMode={true}
          isViewOnlyMode={true}
          onToggleViewOnlyMode={() => {}}
          isFavorite={false}
          lockPopoverOpen={false}
          onToggleLockPopover={() => {}}
          onLockConfirm={() => {}}
          onCloseLockPopover={() => {}}
          onUnlock={() => {}}
          onToggleFormattingBar={() => {}}
          onToggleFullWidth={() => {}}
          onToggleTheme={() => {}}
          onToggleOutline={() => {}}
          onOpenAttachments={() => {}}
          onTriggerImportMarkdown={() => {}}
        />
      </TooltipProvider>,
    );

    expect(headerHtml).toContain('aria-label="文档读写模式"');
    expect(headerHtml).toContain('>编辑</span>');
    expect(headerHtml).toContain('data-noter-primary-action="edit"');
    expect(headerHtml).not.toContain('data-noter-primary-action="finish"');
    expect(headerHtml).toContain('附件');
    expect(headerHtml).toContain('aria-label="文档面包屑导航"');
    expect(headerHtml).toContain('>工程院知识库</button>');

    const metaHtml = renderToStaticMarkup(
      <DocumentMetaBar
        docEmoji="emblem:shield"
        coverGradient={null}
        localTitle="安全规范"
        isEditorReadOnly={true}
        charCount={1280}
        isConnected={true}
        isSynced={true}
        lockState={{
          docId: 'doc-1',
          isLocked: true,
          lockedBy: 'u-1',
          lockedByName: '管理员',
          lockedAt: null,
          lockReason: '正式定稿',
        }}
        canUnlock={true}
        workspaceTags={[]}
        attachedTagIds={[]}
        workspaceName="工程院知识库"
        canViewHistory={true}
        onOpenAttachments={() => {}}
        onOpenVersions={() => {}}
        onOpenAudit={() => {}}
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

    expect(metaHtml).toContain('定稿锁定章节');
    expect(metaHtml).not.toContain('权威定稿章节');
    expect(metaHtml).toContain('1,280');
    expect(metaHtml).not.toContain('工程院知识库');
    expect(metaHtml).not.toContain('团队知识库');
    expect(metaHtml).not.toContain('文档附件资产');
    expect(metaHtml).not.toContain('修改记录轨迹');
    expect(metaHtml).not.toContain('协同手稿');
  });

  it('renders SubpageGallery directory cards with status badges when parent has child chapters', () => {
    vi.spyOn(kbStore, 'findDoc').mockImplementation((id) => {
      if (id === 'doc-root-a') return SAMPLE_TREE[0];
      return null;
    });

    const html = renderToStaticMarkup(
      <SubpageGallery docId="doc-root-a" readOnly={true} />,
    );

    expect(html).toContain('下级章节目录');
    expect(html).toContain('API 接口约定');
    expect(html).toContain('权限隔离说明');
    expect(html).toContain('受限');
  });
});
