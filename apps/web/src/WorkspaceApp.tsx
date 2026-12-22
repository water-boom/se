import { useCallback, useEffect, useRef, useState } from 'react';
import { AlertCircle, Focus, X } from 'lucide-react';
import { UserRole } from '@syncnote/shared';
import { CollabEditor, type CollabUser } from './components/Editor/CollabEditor';
import { SearchModal } from './components/Modals/SearchModal';
import { ShareModal } from './components/Modals/ShareModal';
import { TemplatePickerModal } from './components/Modals/TemplatePickerModal';
import { KnowledgeTopologyModal } from './components/Topology/KnowledgeTopologyModal';
import { RightDrawerHost } from './components/Drawers/RightDrawerHost';
import { TrashModal } from './components/Modals/TrashModal';
import { SettingsModal } from './components/Settings/SettingsModal';
import { AppStatus } from './components/Layout/AppStatus';
import { canRestoreFocus } from './components/Layout/workspaceChrome';
import { ThemeLampSwitch } from './components/Layout/ThemeLampSwitch';
import { WorkspaceDashboard } from './components/Dashboard/WorkspaceDashboard';
import { WorkspaceFilesView } from './components/Files/WorkspaceFilesView';
import { LeftSidebar } from './components/Sidebar/LeftSidebar';
import { projectDirectoryTagMatches } from './components/Tree/DirectoryTree';
import { kbStore } from './services/knowledgeBaseStore';
import { getInspectorTab, useDrawerStore, type RightDrawerTab, type VersionDrawerFocus } from './stores/drawerStore';
import { apiClient } from './services/apiClient';
import { canViewHistoryOrAudit, isAtLeastEdit } from '@syncnote/shared';
import type { WorkspaceDeepLinkIntent, WorkspaceOverlay } from './services/navigation/urlSync';
import { useWorkspaceUrlSync } from './hooks/useWorkspaceUrlSync';
import { useSidebarLayout } from './hooks/useSidebarLayout';
import { useWorkspaceActions } from './hooks/useWorkspaceActions';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Button,
  Input,
  Kbd,
} from './components/ui';
import './components/Layout/documentSearchMatch.css';
import 'katex/dist/katex.min.css';

export default function WorkspaceApp({ onLogout }: { onLogout: () => void }) {
  const [currentUser, setCurrentUser] = useState<CollabUser>(() => {
    const user = apiClient.getCurrentUser();
    return {
      id: user?.id || 'user-demo',
      name: user?.username || '体验用户',
      color: '#B8422C',
      avatar: user?.avatarUrl || '/avatars/slate.svg',
    };
  });

  const [wsDropdownOpen, setWsDropdownOpen] = useState(false);
  const [overlay, setOverlay] = useState<WorkspaceOverlay | null>(null);
  const overlayTrigger = useRef<HTMLElement | null>(null);
  const mainRef = useRef<HTMLElement | null>(null);
  const { activeDrawer, versionFocus, setActiveDrawer, closeDrawer } = useDrawerStore();
  const [attachmentListRevision, setAttachmentListRevision] = useState(0);
  const [newWsName, setNewWsName] = useState('');
  const [newWsSlug, setNewWsSlug] = useState('');

  const [browserOnline, setBrowserOnline] = useState(() =>
    typeof navigator === 'undefined' || navigator.onLine !== false,
  );
  useEffect(() => {
    const syncOnline = () => setBrowserOnline(navigator.onLine !== false);
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

  const closeMobileSidebarRef = useRef<() => void>(() => {});
  const setIsFocusModeRef = useRef<(focus: boolean) => void>(() => {});

  const urlSync = useWorkspaceUrlSync({
    mainRef,
    hasOverlay: Boolean(overlay),
    hasActiveDrawer: Boolean(activeDrawer),
    onBeforeResolve: ({ hasDocId }) => {
      overlayTrigger.current = null;
      setWsDropdownOpen(false);
      closeDrawer();
      setOverlay(null);
      closeMobileSidebarRef.current();
      if (!hasDocId) setIsFocusModeRef.current(false);
    },
    onConsumeModalIntent: (intent: WorkspaceDeepLinkIntent) => {
      if (intent.target === 'overlay') {
        if (intent.overlay.kind === 'templates') {
          const ws = kbStore.getActiveWorkspace();
          const online = kbStore.getIsDemoMode() || browserOnline;
          if (!ws || ws.role === UserRole.VIEWER || !online) return false;
        }
        if (!overlay && document.activeElement instanceof HTMLElement) {
          overlayTrigger.current = document.activeElement;
        }
        closeMobileSidebarRef.current();
        setWsDropdownOpen(false);
        closeDrawer();
        setOverlay(intent.overlay);
        return true;
      }
      setIsFocusModeRef.current(false);
      closeMobileSidebarRef.current();
      setActiveDrawer(intent.drawer);
      return true;
    },
    onAlreadyOnDoc: () => closeMobileSidebarRef.current(),
    onNavigateFilesBeforePush: () => setIsFocusModeRef.current(false),
    onClearOverlayTrigger: () => {
      overlayTrigger.current = null;
    },
    onCleanupDrawer: closeDrawer,
    onUserLoaded: setCurrentUser,
  });

  const {
    treeData,
    setTreeData,
    favorites,
    tags,
    trashCount,
    storeError,
    activeWorkspace,
    setActiveWorkspace,
    allWorkspaces,
    setAllWorkspaces,
    selectedDocId,
    selectedNode,
    isFilesView,
    navigationStatus,
    selectedTagFilter,
    setSelectedTagFilter,
    autoEditDocId,
    searchMatch,
    setSearchMatch,
    searchMatchStatus,
    refreshTree,
    openWorkspaceAddress,
    navigateToWorkspace,
    navigateToDoc,
    navigateToFiles,
    handleSelectWorkspace,
    handleSelectCrossWorkspaceDoc,
    handleOpenSearchResult,
    handleOpenDocDiscussion,
    getNavSeq,
  } = urlSync;

  const canSwitchWorkspaces = browserOnline || kbStore.getIsDemoMode();
  const creationUnavailable = !canSwitchWorkspaces
    ? '网络已断开，恢复后可新建文档。'
    : navigationStatus !== 'ready'
      ? '工作空间载入后可新建文档。'
      : undefined;
  const canCreateDocuments = Boolean(
    activeWorkspace && activeWorkspace.role !== UserRole.VIEWER && !creationUnavailable,
  );

  const closeOverlay = useCallback((kind: WorkspaceOverlay['kind']) => {
    setOverlay((current) => (current?.kind === kind ? null : current));
  }, []);

  const openOverlay = useCallback(
    (next: WorkspaceOverlay) => {
      if (next.kind === 'templates' && !canCreateDocuments) return;
      if (!overlay && document.activeElement instanceof HTMLElement) {
        overlayTrigger.current = document.activeElement;
      }
      closeMobileSidebarRef.current();
      setWsDropdownOpen(false);
      closeDrawer();
      setOverlay(next);
    },
    [canCreateDocuments, closeDrawer, overlay],
  );

  const layout = useSidebarLayout({
    hasOverlay: Boolean(overlay),
    isSearchOverlayOpen: overlay?.kind === 'search',
    canToggleFocus: Boolean(selectedNode),
    onOpenSearch: () => openOverlay({ kind: 'search' }),
    onCloseSearch: () => closeOverlay('search'),
    onBeforeOpenMobileSidebar: closeDrawer,
    onBeforeEnterFocusMode: closeDrawer,
  });

  closeMobileSidebarRef.current = layout.closeMobileSidebar;
  setIsFocusModeRef.current = layout.setIsFocusMode;

  const {
    isSidebarOpen,
    isMobileViewport,
    isFocusMode,
    setIsFocusMode,
    mobileSidebarOpenerRef,
    sidebarWidth,
    isResizingSidebar,
    closeSidebar,
    closeMobileSidebar,
    toggleSidebar,
    toggleFocus,
    handleSplitterMouseDown,
    handleChangeSidebarWidth,
    handleResetSidebarWidth,
  } = layout;

  const openDrawer = useCallback(
    (tab: RightDrawerTab, focus?: VersionDrawerFocus) => {
      if (tab) {
        setIsFocusMode(false);
        closeMobileSidebar();
      }
      setActiveDrawer(tab, focus);
    },
    [closeMobileSidebar, setActiveDrawer, setIsFocusMode],
  );

  const toggleDocumentDrawer = useCallback(
    (tab: Exclude<RightDrawerTab, null>) => {
      openDrawer(activeDrawer === tab && !isFocusMode ? null : tab);
    },
    [activeDrawer, isFocusMode, openDrawer],
  );

  useEffect(() => {
    if (overlay || !overlayTrigger.current) return;
    const frame = window.requestAnimationFrame(() => {
      const before = overlayTrigger.current;
      overlayTrigger.current = null;
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      if (canRestoreFocus(document.activeElement as HTMLElement | null)) return;
      const sidebarButton = mainRef.current?.querySelector<HTMLElement>('[aria-controls="noter-left-sidebar"]');
      (canRestoreFocus(before) ? before : sidebarButton || mainRef.current)?.focus({ preventScroll: true });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [overlay]);

  const handleDocumentAccessLost = useCallback(() => {
    closeDrawer();
    setOverlay(null);
    overlayTrigger.current = null;
    setSearchMatch(null);
    setIsFocusMode(false);
  }, [closeDrawer, setIsFocusMode, setSearchMatch]);

  const clearTagFilter = useCallback(() => setSelectedTagFilter(''), [setSelectedTagFilter]);

  const actions = useWorkspaceActions({
    activeWorkspace,
    currentUser,
    selectedDocId,
    selectedNode,
    navigationStatus,
    getNavSeq,
    refreshTree,
    setActiveWorkspace,
    setAllWorkspaces,
    clearTagFilter,
    navigateToWorkspace,
    onCloseTemplatesOverlay: () => closeOverlay('templates'),
    onCloseNewWorkspaceOverlay: () => closeOverlay('new-workspace'),
  });

  const {
    isCreatingDoc,
    isCreatingWorkspace,
    handleCreateWorkspace,
    handleAddDoc,
    handleCreateFromTemplate,
    handleDuplicateDoc,
    handleToggleRestricted,
    handleRenameDoc,
    handleMoveDoc,
    handleDeleteDoc,
    handleToggleFavorite,
    handleToggleLock,
    handleExport,
  } = actions;

  const handleSubmitCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    const created = await handleCreateWorkspace(newWsName, newWsSlug);
    if (created) {
      setNewWsName('');
      setNewWsSlug('');
    }
  };

  const resolvedShareDocId = (overlay?.kind === 'share' && overlay.docId) || selectedDocId;
  const templateParentId = overlay?.kind === 'templates' ? overlay.parentId : null;
  const resolvedShareNode = resolvedShareDocId ? kbStore.findDoc(resolvedShareDocId) : undefined;
  const selectedDocPerm = kbStore.getDocEffectivePermission(selectedDocId);
  const canViewDocHistory = canViewHistoryOrAudit(selectedDocPerm, false);
  const canEditDoc = isAtLeastEdit(selectedDocPerm);

  const routeNotVisible =
    navigationStatus === 'unavailable' ||
    (navigationStatus === 'ready' && Boolean(selectedDocId) && !selectedNode);

  return (
    <div className="sn-shell flex h-dvh w-full overflow-hidden bg-canvas text-ink">
      <a
        href="#main-content"
        tabIndex={isMobileViewport && isSidebarOpen ? -1 : undefined}
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-accent-btn focus:px-3 focus:py-1.5 focus:text-xs focus:font-medium focus:text-white"
      >
        跳至正文内容
      </a>

      <LeftSidebar
        isOpen={isSidebarOpen}
        mobileOpenerRef={mobileSidebarOpenerRef}
        sidebarWidth={sidebarWidth}
        isResizing={isResizingSidebar}
        activeWorkspace={activeWorkspace}
        allWorkspaces={allWorkspaces}
        wsDropdownOpen={wsDropdownOpen}
        selectedDocId={selectedDocId}
        activeView={selectedDocId ? 'editor' : isFilesView ? 'files' : 'dashboard'}
        isCreatingDoc={isCreatingDoc}
        creationUnavailable={creationUnavailable}
        canSwitchWorkspaces={canSwitchWorkspaces}
        isFocusMode={isFocusMode}
        favorites={favorites}
        tags={tags}
        selectedTagFilter={selectedTagFilter}
        treeData={treeData}
        filteredDocs={
          selectedTagFilter && kbStore.hasLoadedActiveWorkspaceTree()
            ? projectDirectoryTagMatches(kbStore.getAllDocs(), selectedTagFilter)
            : treeData
        }
        trashCount={trashCount}
        currentUser={currentUser}
        onCloseSidebar={closeSidebar}
        onToggleWsDropdown={() => setWsDropdownOpen((prev) => !prev)}
        onSelectWorkspace={handleSelectWorkspace}
        onOpenNewWorkspace={() => openOverlay({ kind: 'new-workspace' })}
        onOpenSettings={(tab) => openOverlay({ kind: 'settings', tab })}
        onNavigateHome={() => {
          setIsFocusMode(false);
          navigateToDoc('');
        }}
        onOpenFiles={navigateToFiles}
        onOpenSearch={() => openOverlay({ kind: 'search' })}
        onOpenTopology={() => openOverlay({ kind: 'topology' })}
        onToggleFocusMode={toggleFocus}
        onSelectTagFilter={setSelectedTagFilter}
        onSelectDoc={navigateToDoc}
        onAddDoc={(parentId, isRestricted) => handleAddDoc(parentId, isRestricted)}
        onDuplicateDoc={(docId) => void handleDuplicateDoc(docId)}
        onOpenTemplates={(parentId = null) => openOverlay({ kind: 'templates', parentId })}
        onMoveDoc={handleMoveDoc}
        onRenameDoc={handleRenameDoc}
        onDeleteDoc={handleDeleteDoc}
        onToggleFavorite={handleToggleFavorite}
        onToggleLock={handleToggleLock}
        onToggleRestricted={handleToggleRestricted}
        onOpenShare={(docId) => openOverlay({ kind: 'share', docId })}
        onOpenTrash={() => openOverlay({ kind: 'trash' })}
        onLogout={onLogout}
        onSplitterMouseDown={handleSplitterMouseDown}
        onChangeSidebarWidth={handleChangeSidebarWidth}
        onResetSidebarWidth={handleResetSidebarWidth}
      />

      {isFocusMode && (
        <button
          type="button"
          onClick={() => setIsFocusMode(false)}
          className="nt-focus fixed bottom-4 right-4 z-40 flex min-h-9 items-center gap-2 rounded-lg border border-line-strong bg-surface px-3 text-xs font-medium text-ink-muted shadow-float transition-colors hover:text-ink"
          title="退出专注写作模式 (Ctrl+.)"
        >
          <Focus size={13} className="text-accent" />
          <span>退出专注模式</span>
          <Kbd>Ctrl .</Kbd>
        </button>
      )}

      <main
        id="main-content"
        ref={mainRef}
        tabIndex={-1}
        {...(isMobileViewport && isSidebarOpen ? { inert: '' } : {})}
        className="relative flex h-full min-w-0 flex-1 flex-col overflow-hidden bg-canvas outline-none"
      >
        {storeError && navigationStatus === 'ready' && (
          <div
            role="status"
            className="flex shrink-0 items-center gap-2 border-b border-status-danger/25 bg-status-danger/10 px-3 py-1.5 text-xs text-status-danger"
          >
            <AlertCircle size={15} className="shrink-0" aria-hidden="true" />
            <span className="min-w-0 flex-1 break-words">同步异常：{storeError}</span>
            <Button variant="ghost" size="icon" aria-label="关闭同步提示" onClick={() => kbStore.clearError()}>
              <X size={14} aria-hidden="true" />
            </Button>
          </div>
        )}
        {searchMatch && searchMatch.docId === selectedDocId && navigationStatus === 'ready' && (
          <div className="flex shrink-0 items-center justify-between gap-2 border-b border-line bg-sidebar px-3 py-1 text-xs text-ink-muted print:hidden sm:px-4">
            <span role="status" className="min-w-0">
              {searchMatchStatus === 'located'
                ? '已定位正文命中'
                : searchMatchStatus === 'not-found'
                  ? '页面已打开，未定位到正文命中'
                  : '正在定位正文命中…'}
            </span>
            <div className="flex shrink-0 items-center">
              <Button variant="ghost" size="sm" onClick={() => openOverlay({ kind: 'search' })}>
                返回检索
              </Button>
              <Button variant="ghost" size="icon-sm" aria-label="清除正文定位" onClick={() => setSearchMatch(null)}>
                <X size={13} aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}
        {navigationStatus === 'loading' ? (
          <AppStatus
            context="知识库"
            loading
            title="正在打开工作空间"
            description="正在载入有权访问的目录和页面。"
            onToggleSidebar={toggleSidebar}
            isSidebarOpen={isSidebarOpen}
          />
        ) : navigationStatus === 'retryable' || routeNotVisible ? (
          <AppStatus
            context="知识库"
            title={routeNotVisible ? '无法打开此页面' : '暂时无法载入此链接'}
            description={
              routeNotVisible
                ? '页面或工作空间不可访问，可能已删除或不在你的授权范围内。'
                : '链接已保留。请检查连接或稍后重试。'
            }
            onToggleSidebar={toggleSidebar}
            isSidebarOpen={isSidebarOpen}
            actions={
              <>
                <Button variant="outline" onClick={() => void openWorkspaceAddress(false, true, true)}>
                  重试链接
                </Button>
                <Button onClick={() => navigateToWorkspace(kbStore.getActiveWorkspace()?.id || null)}>
                  返回工作台
                </Button>
              </>
            }
          />
        ) : selectedDocId && selectedNode ? (
          <CollabEditor
            key={selectedDocId}
            docId={selectedDocId}
            token={kbStore.getToken() || undefined}
            onDocumentAccessLost={handleDocumentAccessLost}
            title={selectedNode.title || '无标题文稿'}
            currentUser={currentUser}
            currentUserRole={activeWorkspace?.role}
            initialEditMode={selectedDocId === autoEditDocId}
            isFavorite={selectedNode.isFavorite}
            workspaceName={activeWorkspace?.name || 'Noter 工作空间'}
            workspaceId={selectedNode.workspaceId}
            isSidebarOpen={isSidebarOpen}
            isFocusMode={isFocusMode}
            onToggleSidebar={toggleSidebar}
            onToggleFocusMode={toggleFocus}
            onToggleFavorite={() => handleToggleFavorite(selectedDocId)}
            onTitleChange={(newTitle) => handleRenameDoc(selectedDocId, newTitle)}
            onOpenShare={() => openOverlay({ kind: 'share' })}
            onOpenVersions={(versionId?: string | null, showDiff?: boolean, create?: boolean) =>
              openDrawer('versions', { versionId, showDiff, create })
            }
            onOpenComments={() => toggleDocumentDrawer('comments')}
            inspectorDrawer={getInspectorTab(activeDrawer)}
            onInspectorDrawerChange={openDrawer}
            onOpenAttachments={() => toggleDocumentDrawer('attachments')}
            onAttachmentsUploaded={(hasStandaloneFiles) => {
              setAttachmentListRevision((revision) => revision + 1);
              if (hasStandaloneFiles) openDrawer('attachments');
            }}
            onOpenSearch={() => openOverlay({ kind: 'search' })}
            onExport={handleExport}
            canCreateDocuments={canCreateDocuments}
            onCreateSubpage={canCreateDocuments ? () => handleAddDoc(selectedDocId) : undefined}
            onDuplicateDoc={() => void handleDuplicateDoc(selectedDocId)}
            commentCount={kbStore.getComments(selectedDocId).filter((c) => !c.parentId && Boolean(c.anchorMarkId) && !c.isResolved).length}
            onSelectDoc={navigateToDoc}
            onNavigateHome={() => navigateToDoc('')}
            onOpenTemplates={(parentId = null) => openOverlay({ kind: 'templates', parentId })}
            onOpenTopology={() => openOverlay({ kind: 'topology' })}
          />
        ) : isFilesView ? (
          <WorkspaceFilesView
            workspace={activeWorkspace}
            isSidebarOpen={isSidebarOpen}
            onToggleSidebar={toggleSidebar}
            onNavigateHome={() => navigateToDoc('')}
            onSelectDoc={navigateToDoc}
            onOpenStorageSettings={() => openOverlay({ kind: 'settings', tab: 'storage' })}
          />
        ) : (
          <WorkspaceDashboard
            creationUnavailable={creationUnavailable}
            onCreateRootDoc={() => handleAddDoc()}
            onSelectDoc={navigateToDoc}
            onOpenDocDiscussion={handleOpenDocDiscussion}
            onOpenSettings={(tab) => openOverlay({ kind: 'settings', tab: tab || 'general' })}
            onOpenSearch={() => openOverlay({ kind: 'search' })}
            onOpenTemplates={() => openOverlay({ kind: 'templates', parentId: null })}
            onOpenTopology={() => openOverlay({ kind: 'topology' })}
            onOpenTrash={() => openOverlay({ kind: 'trash' })}
            onCreateFromTemplate={(tpl) => void handleCreateFromTemplate(tpl, undefined, null)}
            onToggleSidebar={toggleSidebar}
            isSidebarOpen={isSidebarOpen}
          />
        )}
      </main>

      <ThemeLampSwitch hidden={Boolean(activeDrawer)} />

      <SearchModal
        isOpen={overlay?.kind === 'search'}
        onClose={() => closeOverlay('search')}
        onSelectDoc={navigateToDoc}
        onSelectCrossWorkspaceDoc={(wsId, docId) => void handleSelectCrossWorkspaceDoc(wsId, docId)}
        onOpenSearchResult={handleOpenSearchResult}
        onNavigateHome={() => navigateToDoc('')}
        onCreateDoc={canCreateDocuments ? () => void handleAddDoc(null) : undefined}
        onOpenTemplates={canCreateDocuments ? () => openOverlay({ kind: 'templates', parentId: null }) : undefined}
        onOpenTopology={() => openOverlay({ kind: 'topology' })}
        onOpenSettings={() => openOverlay({ kind: 'settings', tab: 'general' })}
      />

      <TemplatePickerModal
        isOpen={overlay?.kind === 'templates'}
        parentTitle={templateParentId ? kbStore.findDoc(templateParentId)?.title || '当前章节' : null}
        isCreating={isCreatingDoc}
        workspaceId={activeWorkspace?.id}
        currentUserRole={activeWorkspace?.role}
        currentUserId={currentUser.id}
        onClose={() => closeOverlay('templates')}
        onSelectTemplate={(tpl, customTitle) =>
          void handleCreateFromTemplate(tpl, customTitle, templateParentId)
        }
      />

      <KnowledgeTopologyModal
        isOpen={overlay?.kind === 'topology'}
        initialFocusDocId={selectedDocId || undefined}
        onClose={() => closeOverlay('topology')}
        onSelectDoc={navigateToDoc}
        onOpenShare={(docId) => openOverlay({ kind: 'share', docId })}
      />

      <ShareModal
        isOpen={overlay?.kind === 'share'}
        docId={resolvedShareDocId}
        docTitle={resolvedShareNode?.title || '当前文档'}
        isLocked={Boolean(resolvedShareNode?.isLocked)}
        onRestrictionChanged={refreshTree}
        onClose={() => closeOverlay('share')}
      />

      <RightDrawerHost
        activeDrawer={activeDrawer}
        versionFocus={versionFocus}
        docId={selectedDocId}
        docTitle={selectedNode?.title || '当前文档'}
        canViewHistory={canViewDocHistory}
        canEdit={canEditDoc}
        isLocked={Boolean(selectedNode?.isLocked)}
        attachmentListRevision={attachmentListRevision}
        onClose={closeDrawer}
        onVersionRestored={refreshTree}
      />

      <SettingsModal
        isOpen={overlay?.kind === 'settings'}
        initialTab={overlay?.kind === 'settings' ? overlay.tab : 'general'}
        activeWorkspace={activeWorkspace}
        onSelectDoc={navigateToDoc}
        onClose={() => closeOverlay('settings')}
        onProfileUpdated={(user) => {
          setCurrentUser({
            id: user.id,
            name: user.username,
            color: '#B8422C',
            avatar: user.avatarUrl || '/avatars/slate.svg',
          });
        }}
        onWorkspaceUpdated={(ws) => {
          setActiveWorkspace(ws);
          setAllWorkspaces([...kbStore.getWorkspaces()]);
          refreshTree();
        }}
        onMembershipChanged={() => {
          const workspaceId = activeWorkspace?.id;
          const revision = getNavSeq();
          void kbStore.init({ loadActiveWorkspace: false }).then(() => {
            if (getNavSeq() !== revision) return;
            if (workspaceId && !kbStore.getWorkspaces().some(({ id }) => id === workspaceId)) {
              navigateToWorkspace(kbStore.getActiveWorkspace()?.id || null, null, false, 'replace');
            } else if (workspaceId) {
              void kbStore.refreshWorkspaceData(workspaceId, false);
            }
          });
        }}
        onWorkspaceDeleted={() => {
          const nextWs = kbStore.getActiveWorkspace();
          setActiveWorkspace(nextWs);
          setAllWorkspaces([...kbStore.getWorkspaces()]);
          const newTree = kbStore.getTree();
          setTreeData(newTree);
          setSelectedTagFilter('');
          navigateToWorkspace(nextWs?.id || null, null, false, 'replace');
          refreshTree();
        }}
      />

      <TrashModal isOpen={overlay?.kind === 'trash'} onClose={() => closeOverlay('trash')} onRestored={refreshTree} />

      <Dialog
        open={overlay?.kind === 'new-workspace'}
        onOpenChange={(open) => !open && !isCreatingWorkspace && closeOverlay('new-workspace')}
      >
        <DialogContent className="max-w-sm p-6">
          <form onSubmit={handleSubmitCreateWorkspace} className="space-y-4">
            <DialogTitle className="text-base font-semibold text-ink">新建团队工作空间</DialogTitle>
            <DialogDescription className="text-sm text-ink-muted">
              新空间有独立文档目录和成员权限。
            </DialogDescription>
            <div>
              <label htmlFor="new-space-name" className="mb-1 block text-xs font-medium text-ink-muted">
                空间名称
              </label>
              <Input
                type="text"
                required
                id="new-space-name"
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="例如：研发工程院知识库"
              />
            </div>
            <div>
              <label htmlFor="new-space-slug" className="mb-1 block text-xs font-medium text-ink-muted">
                空间网址标识（英文简称）
              </label>
              <Input
                type="text"
                required
                id="new-space-slug"
                value={newWsSlug}
                onChange={(e) => setNewWsSlug(e.target.value)}
                placeholder="例如：engineering"
                className="font-mono-tabular"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button
                variant="ghost"
                disabled={isCreatingWorkspace}
                onClick={() => closeOverlay('new-workspace')}
              >
                取消
              </Button>
              <Button type="submit" variant="accent" disabled={isCreatingWorkspace}>
                {isCreatingWorkspace ? '创建中…' : '确认创建'}
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
    </div>
  );
}
