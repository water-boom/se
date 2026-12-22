import { describe, it, expect, vi, afterEach } from 'vitest';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

vi.mock('../src/components/ui/dialog', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/components/ui/dialog')>();
  return {
    ...actual,
    Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
      open ? <div>{children}</div> : null,
    DialogContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    SheetContent: ({ children }: { children: React.ReactNode }) => <div>{children}</div>,
    DialogTitle: ({ children }: { children: React.ReactNode }) => <h2>{children}</h2>,
    DialogDescription: ({ children }: { children: React.ReactNode }) => <p>{children}</p>,
    DialogClose: ({ children }: { children: React.ReactNode }) => <button type="button">{children}</button>,
  };
});
import { Editor } from '@tiptap/core';
import Collaboration from '@tiptap/extension-collaboration';
import * as Y from 'yjs';
import { UserRole } from '@syncnote/shared';
import { apiClient } from '../src/services/apiClient';
import { kbStore, KnowledgeBaseStore, ExtendedDocNode } from '../src/services/knowledgeBaseStore';
import { buildContentExtensions } from '../src/components/Editor/extensions';
import { extractOutlineHeadings } from '../src/components/Outline/DocumentOutline';
import {
  getShowToolbarPreference,
  setShowToolbarPreference,
  SHOW_TOOLBAR_STORAGE_KEY,
} from '../src/components/Editor/CollabEditor';
import { EditorHeader } from '../src/components/Editor/EditorHeader';
import { DocumentMetaBar } from '../src/components/Editor/DocumentMetaBar';
import { RelatedTagDocs } from '../src/components/Editor/RelatedTagDocs';
import { DocAttachmentsDrawer } from '../src/components/Drawers/DocAttachmentsDrawer';
import { DirectoryTree } from '../src/components/Tree/DirectoryTree';
import { LeftSidebar } from '../src/components/Sidebar/LeftSidebar';
import { TooltipProvider } from '../src/components/ui';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Wave UX-A: Functional Completeness, Demo Seed & Responsive UX', () => {
  it('seeds rich contentAst/contentMd for all 3 demo docs, locks doc-arch with reviewAt, and hydrates read-only Collaboration editor with headings', async () => {
    const store = new KnowledgeBaseStore();
    store.prepareUser('user-demo');
    await store.init();

    expect(store.isOnline()).toBe(false);
    expect(store.getToken()).toBe('');

    const allDocs = store.getAllDocs();
    expect(allDocs.map((d) => d.id)).toEqual(['doc-welcome', 'doc-guide', 'doc-arch']);

    for (const doc of allDocs) {
      const ast = store.getDocContentAst(doc.id);
      expect(ast?.type).toBe('doc');
      expect(Array.isArray(ast?.content)).toBe(true);
      expect(ast!.content.length).toBeGreaterThan(3);
      expect((doc.contentMd || '').trim().length).toBeGreaterThan(50);
    }

    const archDoc = store.findDoc('doc-arch');
    expect(archDoc?.isLocked).toBe(true);
    expect(archDoc?.lockReason).toBe('2026 Q1 架构评审定稿基准');
    expect(archDoc?.reviewAt).toBeTruthy();
    expect(store.getLockState('doc-arch').isLocked).toBe(true);

    // Verify TipTap read-only Collaboration editor hydrates from demo contentAst and yields headings
    const ydoc = new Y.Doc();
    const editor = new Editor({
      extensions: [
        ...buildContentExtensions({ collaboration: true }),
        Collaboration.configure({ document: ydoc }),
      ],
      content: { type: 'doc', content: [{ type: 'paragraph' }] },
      editable: false,
    });
    const welcomeAst = store.getDocContentAst('doc-welcome')!;
    let updateFired = false;
    editor.on('update', () => {
      updateFired = true;
    });
    editor.commands.setContent(welcomeAst, { emitUpdate: true });

    expect(updateFired).toBe(true);
    expect(editor.state.doc.textContent.trim().length).toBeGreaterThan(100);
    const headings = extractOutlineHeadings(editor.state.doc);
    expect(headings.length).toBeGreaterThanOrEqual(4);
    expect(headings.some((h) => h.level === 2)).toBe(true);
    expect(headings.some((h) => h.level === 3)).toBe(true);
    editor.destroy();
  });

  it('defaults showFormattingToolbar preference to true and persists changes to noter_show_toolbar', () => {
    const storageMap = new Map<string, string>();
    vi.stubGlobal('window', {
      localStorage: {
        getItem: (k: string) => storageMap.get(k) ?? null,
        setItem: (k: string, v: string) => storageMap.set(k, v),
      },
    });

    expect(getShowToolbarPreference()).toBe(true);
    setShowToolbarPreference(false);
    expect(storageMap.get(SHOW_TOOLBAR_STORAGE_KEY)).toBe('false');
    expect(getShowToolbarPreference()).toBe(false);
    setShowToolbarPreference(true);
    expect(getShowToolbarPreference()).toBe(true);
  });

  it('renders friendly offline empty state in DocAttachmentsDrawer without calling API', () => {
    vi.spyOn(apiClient, 'getToken').mockReturnValue('');
    const apiSpy = vi.spyOn(apiClient, 'getDocumentAttachments');

    const html = renderToStaticMarkup(
      <DocAttachmentsDrawer
        isOpen={true}
        docId="doc-welcome"
        docTitle="2026 架构蓝图"
        canEdit={true}
        isLocked={false}
        listRevision={0}
        onClose={() => {}}
      />,
    );

    expect(apiSpy).not.toHaveBeenCalled();
    expect(html).toContain('请先登录团队账号，再查看和管理文档附件。');
    expect(html).not.toContain('文档附件 (0)');
  });

  it('excludes direct child subpages from RelatedTagDocs so they are never duplicated below SubpageGallery', () => {
    const docs: ExtendedDocNode[] = [
      {
        id: 'doc-parent',
        parentId: null,
        workspaceId: 'ws-1',
        title: '架构总览',
        treePath: '/doc-parent/',
        rank: '0|100000',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        tags: ['t-arch'],
        createdAt: '2026-10-01T00:00:00.000Z',
        updatedAt: '2026-10-01T00:00:00.000Z',
      },
      {
        id: 'doc-child',
        parentId: 'doc-parent',
        workspaceId: 'ws-1',
        title: '直接子页面不应重复',
        treePath: '/doc-parent/doc-child/',
        rank: '0|100001',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        tags: ['t-arch'],
        createdAt: '2026-10-02T00:00:00.000Z',
        updatedAt: '2026-10-02T00:00:00.000Z',
      },
      {
        id: 'doc-sibling',
        parentId: null,
        workspaceId: 'ws-1',
        title: '跨目录同专题文档',
        treePath: '/doc-sibling/',
        rank: '0|100002',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        tags: ['t-arch'],
        createdAt: '2026-10-03T00:00:00.000Z',
        updatedAt: '2026-10-03T00:00:00.000Z',
      },
    ];
    vi.spyOn(kbStore, 'getAllDocs').mockReturnValue(docs);
    vi.spyOn(kbStore, 'getTags').mockReturnValue([{ id: 't-arch', name: '核心架构', color: '#B8422C' }]);

    const html = renderToStaticMarkup(<RelatedTagDocs docId="doc-parent" onSelectDoc={() => {}} />);
    expect(html).toContain('跨目录同专题文档');
    expect(html).not.toContain('直接子页面不应重复');
  });

  it('renders EditorHeader mobile readability, compact toggle, and DocumentMetaBar without duplicate action buttons', () => {
    const headerHtml = renderToStaticMarkup(
      <TooltipProvider>
        <EditorHeader
          docId="doc-welcome"
          docEmoji="emblem:compass"
          localTitle="2026 架构蓝图与协作工坊概览"
          workspaceName="Noter 知识工坊"
          breadcrumbs={[
            { id: 'doc-welcome', title: '2026 架构蓝图与协作工坊概览', isCurrent: true },
          ]}
          isSidebarOpen={false}
          isFocusMode={false}
          isFullWidth={false}
          showFormattingBar={true}
          isOutlineOpen={true}
          resolvedTheme="light"
          isConnected={false}
          isSynced={true}
          isSaving={false}
          saveFailed={false}
          hasProviderOrToken={false}
          activeUsers={[]}
          isLocked={false}
          lockState={{
            docId: 'doc-welcome',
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
          canDuplicate={true}
          onDuplicateDoc={() => {}}
          onToggleFormattingBar={() => {}}
          onToggleFullWidth={() => {}}
          onToggleTheme={() => {}}
          onToggleOutline={() => {}}
          onTriggerImportMarkdown={() => {}}
        />
      </TooltipProvider>,
    );

    expect(headerHtml).toContain('noter-docbar-path');
    expect(headerHtml).toContain('aria-label="更多文稿操作"');
    expect(headerHtml).toContain('aria-label="进入编辑模式"');

    const metaHtml = renderToStaticMarkup(
      <DocumentMetaBar
        docEmoji="emblem:compass"
        coverGradient={null}
        localTitle="2026 架构蓝图"
        isEditorReadOnly={true}
        charCount={420}
        isConnected={false}
        isSynced={true}
        lockState={{
          docId: 'doc-welcome',
          isLocked: false,
          lockedBy: null,
          lockedByName: null,
          lockedAt: null,
          lockReason: null,
        }}
        canUnlock={false}
        workspaceTags={[]}
        attachedTagIds={[]}
        workspaceName="Noter 知识工坊"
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

    expect(metaHtml).not.toContain('文档附件资产');
    expect(metaHtml).not.toContain('修改记录轨迹');
    expect(metaHtml).toContain('420 字');
  });

  it('renders DirectoryTree title tooltips, generous title space, and LeftSidebar mobile fixed drawer backdrop', () => {
    vi.stubGlobal('window', {
      matchMedia: () => ({
        matches: true,
        addEventListener: () => {},
        removeEventListener: () => {},
      }),
    });

    const sampleNodes: ExtendedDocNode[] = [
      {
        id: 'doc-1',
        parentId: null,
        workspaceId: 'ws-1',
        title: '系统架构与 CRDT 收敛规范长标题测试',
        treePath: '/doc-1/',
        rank: '0|100000',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        children: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    const treeHtml = renderToStaticMarkup(
      <DirectoryTree
        nodes={sampleNodes}
        selectedDocId="doc-1"
        onSelectDoc={() => {}}
        onDuplicateDoc={() => {}}
      />,
    );

    expect(treeHtml).toContain('title="系统架构与 CRDT 收敛规范长标题测试"');
    expect(treeHtml).toContain('hidden group-hover:flex');

    const sidebarHtml = renderToStaticMarkup(
      <TooltipProvider>
        <LeftSidebar
          isOpen={true}
          sidebarWidth={260}
          isResizing={false}
          activeWorkspace={{
            id: 'ws-1',
            name: 'Noter 知识工坊',
            slug: 'noter',
            icon: null,
            role: UserRole.OWNER,
            ownerId: 'u-1',
            createdAt: new Date().toISOString(),
          }}
          allWorkspaces={[]}
          wsDropdownOpen={false}
          selectedDocId="doc-1"
          isCreatingDoc={false}
          isFocusMode={false}
          favorites={[]}
          tags={[]}
          selectedTagFilter=""
          treeData={sampleNodes}
          filteredDocs={sampleNodes}
          trashCount={0}
          currentUser={{ id: 'u-1', name: '体验用户', color: '#B8422C' }}
          onCloseSidebar={() => {}}
          onToggleWsDropdown={() => {}}
          onSelectWorkspace={() => {}}
          onOpenNewWorkspace={() => {}}
          onOpenSettings={() => {}}
          onNavigateHome={() => {}}
          onOpenSearch={() => {}}
          onToggleFocusMode={() => {}}
          onSelectTagFilter={() => {}}
          onSelectDoc={() => {}}
          onAddDoc={() => {}}
          onMoveDoc={() => {}}
          onRenameDoc={async () => true}
          onDeleteDoc={() => {}}
          onToggleFavorite={() => {}}
          onToggleLock={() => {}}
          onToggleRestricted={() => {}}
          onOpenTrash={() => {}}
          onLogout={() => {}}
          onSplitterMouseDown={() => {}}
          onResetSidebarWidth={() => {}}
        />
      </TooltipProvider>,
    );

    expect(sidebarHtml).toContain('bg-[var(--nt-scrim)]');
    expect(sidebarHtml).toContain('fixed inset-y-0 left-0');
    expect(sidebarHtml).toContain('title="Noter 知识工坊"');
    expect(sidebarHtml).not.toContain('Noter · Noter');
  });
});
