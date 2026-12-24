import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AlertCircle, Focus, X } from 'lucide-react';
import { UserRole } from '@syncnote/shared';
import type { CollabUser } from './components/Editor/CollabEditor';
import { AppStatus } from './components/Layout/AppStatus';
import { SectionErrorBoundary } from './components/Layout/ApplicationSurface';
import { canRestoreFocus } from './components/Layout/workspaceChrome';
import { ThemeLampSwitch } from './components/Layout/ThemeLampSwitch';
import { WorkspaceDashboard } from './components/Dashboard/WorkspaceDashboard';
import { LeftSidebar } from './components/Sidebar/LeftSidebar';
import { projectDirectoryTagMatches } from './components/Tree/DirectoryTree';
import { kbStore } from './services/knowledgeBaseStore';
import { rememberDocumentVisit } from './services/recentDocumentVisits';
import { projectSidebarDirectory, type VisibleDocumentDirectory } from './services/sidebarDirectoryProjection';
import { getInspectorTab, useDrawerStore, type RightDrawerTab, type VersionDrawerFocus } from './stores/drawerStore';
import { apiClient } from './services/apiClient';
import { canViewHistoryOrAudit, isAtLeastEdit } from '@syncnote/shared';
import type { WorkspaceDeepLinkIntent, WorkspaceOverlay } from './services/navigation/urlSync';
import { useWorkspaceUrlSync } from './hooks/useWorkspaceUrlSync';
import { useSidebarLayout } from './hooks/useSidebarLayout';
import { useDiscoveryDirectory } from './hooks/useDiscoveryDirectory';
import { useWorkspaceActions } from './hooks/useWorkspaceActions';
import { teamAvailability, teamRequirement, useBrowserOnline } from './hooks/useTeamAvailability';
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

const CollabEditor = lazy(() =>
  import('./components/Editor/CollabEditor').then((m) => ({ default: m.CollabEditor })),
);
const WorkspaceFilesView = lazy(() =>
  import('./components/Files/WorkspaceFilesView').then((m) => ({ default: m.WorkspaceFilesView })),
);
const SearchModal = lazy(() =>
  import('./components/Modals/SearchModal').then((m) => ({ default: m.SearchModal })),
);
const ShareModal = lazy(() =>
  import('./components/Modals/ShareModal').then((m) => ({ default: m.ShareModal })),
);
const TemplatePickerModal = lazy(() =>
  import('./components/Modals/TemplatePickerModal').then((m) => ({ default: m.TemplatePickerModal })),
);
const KnowledgeTopologyModal = lazy(() =>
  import('./components/Topology/KnowledgeTopologyModal').then((m) => ({ default: m.KnowledgeTopologyModal })),
);
const RightDrawerHost = lazy(() =>
  import('./components/Drawers/RightDrawerHost').then((m) => ({ default: m.RightDrawerHost })),
);
const TrashModal = lazy(() =>
  import('./components/Modals/TrashModal').then((m) => ({ default: m.TrashModal })),
);
const SettingsModal = lazy(() =>
  import('./components/Settings/SettingsModal').then((m) => ({ default: m.SettingsModal })),
);

function SectionLoading({ context }: { context: string }) {
  return (
    <div className="flex flex-1 flex-col items-center justify-center p-6">
      <AppStatus
        context={context}
        title={`正在打开${context}`}
        description="正在加载模块，请稍候。"
        loading
      />
    </div>
  );
}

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
  const lastInspectorFocus = useRef<HTMLElement | null>(null);
  const overlayKeepsInspector = useRef(false);
  const trackInspectorFocus = useCallback((target: HTMLElement) => {
    if (!target.closest('[data-inspector-share]')) lastInspectorFocus.current = target;
  }, []);
  const mainRef = useRef<HTMLElement | null>(null);
  const { activeDrawer, versionFocus, setActiveDrawer, closeDrawer } = useDrawerStore();
  const [attachmentListRevision, setAttachmentListRevision] = useState(0);
  const [newWsName, setNewWsName] = useState('');
  const [newWsSlug, setNewWsSlug] = useState('');

  const browserOnline = useBrowserOnline();
  const demoMode = kbStore.getIsDemoMode();

  const closeMobileSidebarRef = useRef<() => void>(() => {});
  const setIsFocusModeRef = useRef<(focus: boolean) => void>(() => {});

  const urlSync = useWorkspaceUrlSync({
    mainRef,
    hasOverlay: Boolean(overlay),
    hasActiveDrawer: Boolean(activeDrawer),
    onBeforeResolve: ({ hasDocId }) => {
      overlayTrigger.current = null;
      overlayKeepsInspector.current = false;
      lastInspectorFocus.current = null;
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
    selectedTagFilters,
    setSelectedTagFilter,
    setSelectedTagFilters,
    tagFilterMode,
    setTagFilterMode,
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

  const visitContext = useRef({
    workspaceId: activeWorkspace?.id,
    docId: selectedDocId,
    userId: currentUser.id,
    ready: navigationStatus === 'ready' && browserOnline && !demoMode,
  });
  visitContext.current = {
    workspaceId: activeWorkspace?.id,
    docId: selectedDocId,
    userId: currentUser.id,
    ready: navigationStatus === 'ready' && browserOnline && !demoMode,
  };
  const rememberOpened = useCallback(({ workspaceId, docId }: { workspaceId: string; docId: string }) => {
    const context = visitContext.current;
    const userId = apiClient.getCurrentUser()?.id;
    if (
      !context.ready || !userId || userId !== context.userId || !apiClient.getToken() ||
      context.workspaceId !== workspaceId || context.docId !== docId ||
      kbStore.getActiveWorkspace()?.id !== workspaceId ||
      !kbStore.hasLoadedActiveWorkspaceTree() || kbStore.findDoc(docId)?.workspaceId !== workspaceId
    ) return;
    rememberDocumentVisit({ userId, workspaceId }, docId);
  }, []);

  const teamState = teamAvailability({
    demo: demoMode,
    authenticated: Boolean(apiClient.getToken()),
    browserOnline,
    workspaceId: activeWorkspace?.id,
  });
  const isDiscoveryView = (!isFilesView && !selectedDocId) || overlay?.kind === 'search';
  const discoveryDirectory = useDiscoveryDirectory({
    workspaceId: activeWorkspace?.id,
    userId: currentUser.id,
    role: activeWorkspace?.role,
    availability: teamState,
    enabled: navigationStatus === 'ready' && isDiscoveryView,
  });
  const confirmedSidebarDocs = discoveryDirectory.status === 'ready' &&
    discoveryDirectory.workspaceId === activeWorkspace?.id
    ? discoveryDirectory.docs
    : undefined;
  const directoryNotice = !demoMode && isDiscoveryView && !confirmedSidebarDocs
    ? navigationStatus === 'unavailable'
      ? '当前链接不可访问，可切换空间或返回首页。'
      : navigationStatus === 'retryable'
        ? browserOnline
          ? '当前链接暂不可载入，请重试或返回首页。'
          : '网络已断开，恢复连接后重新核对目录。'
        : discoveryDirectory.status === 'offline'
          ? '网络已断开，恢复连接后重新核对目录。'
          : discoveryDirectory.status === 'unavailable'
            ? '暂无法确认可访问的目录。'
            : '正在核对可访问的目录…'
    : undefined;
  const cachedSidebarAtCheck = discoveryDirectory.status === 'ready' ? discoveryDirectory.cachedAtCheck : undefined;
  const sidebar = useMemo(() => projectSidebarDirectory({
    tree: treeData,
    confirmed: confirmedSidebarDocs,
    cachedAtCheck: cachedSidebarAtCheck,
    lastConfirmed: discoveryDirectory.lastConfirmed,
    locallyRemoved: discoveryDirectory.lastConfirmed ? new Set(kbStore.getTrash().map(({ id }) => id)) : undefined,
    excluded: discoveryDirectory.excludedDocIds,
    favorites,
    workspaceId: activeWorkspace?.id,
  }), [treeData, confirmedSidebarDocs, cachedSidebarAtCheck, discoveryDirectory.lastConfirmed, discoveryDirectory.excludedDocIds, favorites, trashCount, activeWorkspace?.id]);
  const verifiedTags = discoveryDirectory.status === 'ready' ? discoveryDirectory.tags : discoveryDirectory.lastConfirmed?.tags;
  const visibleDocumentDirectory = useMemo<VisibleDocumentDirectory>(() => ({
    roots: directoryNotice ? [] : sidebar.roots,
    docs: directoryNotice ? [] : sidebar.docs,
    tags: directoryNotice ? [] : verifiedTags?.length
      ? [...new Map([...tags, ...verifiedTags].map((tag) => [tag.id, tag])).values()]
      : tags,
  }), [directoryNotice, sidebar.roots, sidebar.docs, tags, verifiedTags]);
  const canSwitchWorkspaces = browserOnline || demoMode;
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
      // Only sharing this same document can sit above its existing inspector.
      overlayKeepsInspector.current =
        next.kind === 'share' && Boolean(getInspectorTab(activeDrawer)) &&
        (!next.docId || next.docId === selectedDocId);
      if (!overlayKeepsInspector.current) closeDrawer();
      setOverlay(next);
    },
    [activeDrawer, canCreateDocuments, closeDrawer, overlay, selectedDocId],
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
    if (overlay || (!overlayTrigger.current && !overlayKeepsInspector.current)) return;
    const before = overlayTrigger.current;
    const restoreInspector = overlayKeepsInspector.current && Boolean(getInspectorTab(activeDrawer));
    let frame = 0;
    let attempts = 0;
    const restore = () => {
      if (restoreInspector) {
        const pane = document.getElementById('noter-doc-context');
        const preferred = lastInspectorFocus.current;
        const destination = pane && preferred && pane.contains(preferred) && canRestoreFocus(preferred)
          ? preferred
          : pane?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? null;
        if (canRestoreFocus(destination)) {
          destination.focus({ preventScroll: true });
        } else if (attempts++ < 4) {
          // Modal cleanup can release aria-hidden one frame after removing the sheet.
          frame = window.requestAnimationFrame(restore);
          return;
        }
      } else if (!document.querySelector('[role="dialog"][data-state="open"]') &&
        !canRestoreFocus(document.activeElement as HTMLElement | null)) {
        const sidebarButton = mainRef.current?.querySelector<HTMLElement>('[aria-controls="noter-left-sidebar"]');
        (canRestoreFocus(before) ? before : sidebarButton || mainRef.current)?.focus({ preventScroll: true });
      }
      overlayTrigger.current = null;
      overlayKeepsInspector.current = false;
    };
    frame = window.requestAnimationFrame(restore);
    return () => window.cancelAnimationFrame(frame);
  }, [overlay, activeDrawer]);

  const handleDocumentAccessLost = useCallback(() => {
    closeDrawer();
    setOverlay(null);
    overlayTrigger.current = null;
    overlayKeepsInspector.current = false;
    lastInspectorFocus.current = null;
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

  const currentTags = selectedTagFilters.filter((id) => tags.some((tag) => tag.id === id));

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
        directoryNotice={directoryNotice}
        favorites={directoryNotice ? [] : sidebar.favorites}
        tags={tags}
        selectedTagFilter={currentTags}
        tagFilterMode={tagFilterMode}
        treeData={sidebar.roots}
        filteredDocs={
          currentTags.length > 0
            ? projectDirectoryTagMatches(sidebar.docs, currentTags, tagFilterMode)
            : sidebar.roots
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
        onChangeTagFilters={setSelectedTagFilters}
        onChangeTagFilterMode={setTagFilterMode}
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
        {demoMode && (
          <div className="noter-print-hide flex shrink-0 flex-wrap items-center justify-between gap-x-3 border-b border-line bg-sidebar px-3 py-1 text-xs text-ink-muted sm:px-4">
            <span role="status">本地体验 · 不连接团队空间</span>
            <Button variant="ghost" size="sm" onClick={onLogout}>返回登录</Button>
          </div>
        )}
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
                  返回知识库首页
                </Button>
                {!routeNotVisible && <Button variant="ghost" onClick={onLogout}>返回登录</Button>}
              </>
            }
          />
        ) : !activeWorkspace ? (
          <AppStatus
            context="知识库"
            title="还没有可访问的工作空间"
            description="可以创建一个空间，或请已有空间的管理员添加你的团队账号。"
            onToggleSidebar={toggleSidebar}
            isSidebarOpen={isSidebarOpen}
            actions={<Button onClick={() => openOverlay({ kind: 'new-workspace' })}>新建工作空间</Button>}
          />
        ) : selectedDocId && selectedNode ? (
          <SectionErrorBoundary
            context="文档编辑器"
            resetKey={selectedDocId}
            onFallbackAction={() => navigateToDoc('')}
            fallbackActionLabel="返回空间首页"
          >
            <Suspense fallback={<SectionLoading context="文档编辑器" />}>
              <CollabEditor
                key={JSON.stringify([currentUser.id, activeWorkspace.id, selectedDocId])}
                docId={selectedDocId}
                visibleDirectory={visibleDocumentDirectory}
                onDocumentOpened={rememberOpened}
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
                onInspectorFocus={trackInspectorFocus}
                shareAvailabilityNote={teamRequirement(teamState, '管理分享与权限') || undefined}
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
            </Suspense>
          </SectionErrorBoundary>
        ) : isFilesView ? (
          <SectionErrorBoundary
            context="文件资料库"
            resetKey={activeWorkspace?.id}
            onFallbackAction={() => navigateToDoc('')}
            fallbackActionLabel="返回空间首页"
          >
            <Suspense fallback={<SectionLoading context="文件资料库" />}>
              <WorkspaceFilesView
                workspace={activeWorkspace}
                isSidebarOpen={isSidebarOpen}
                onToggleSidebar={toggleSidebar}
                onNavigateHome={() => navigateToDoc('')}
                onSelectDoc={navigateToDoc}
                onReturnToLogin={onLogout}
                onOpenQuotaSettings={teamState === 'ready' && activeWorkspace?.role === UserRole.OWNER
                  ? () => openOverlay({ kind: 'settings', tab: 'general', focusQuota: true })
                  : undefined}
              />
            </Suspense>
          </SectionErrorBoundary>
        ) : (
          <WorkspaceDashboard
            directory={discoveryDirectory}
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

      <ThemeLampSwitch hidden={isMobileViewport || Boolean(activeDrawer)} />

      {overlay?.kind === 'search' && (
        <Suspense fallback={null}>
          <SearchModal
            directory={discoveryDirectory}
            isOpen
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
        </Suspense>
      )}

      {overlay?.kind === 'templates' && (
        <Suspense fallback={null}>
          <TemplatePickerModal
            isOpen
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
        </Suspense>
      )}

      {overlay?.kind === 'topology' && (
        <Suspense fallback={null}>
          <KnowledgeTopologyModal
            isOpen
            initialFocusDocId={selectedDocId || undefined}
            onClose={() => closeOverlay('topology')}
            onSelectDoc={navigateToDoc}
            onOpenShare={(docId) => openOverlay({ kind: 'share', docId })}
          />
        </Suspense>
      )}

      {overlay?.kind === 'share' && (
        <Suspense fallback={null}>
          <ShareModal
            isOpen
            docId={resolvedShareDocId}
            docTitle={resolvedShareNode?.title || '当前文档'}
            isLocked={Boolean(resolvedShareNode?.isLocked)}
            onRestrictionChanged={refreshTree}
            restoreFocusOutside
            onClose={() => closeOverlay('share')}
          />
        </Suspense>
      )}

      {selectedDocId && activeDrawer && !getInspectorTab(activeDrawer) && (
        <Suspense fallback={null}>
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
        </Suspense>
      )}

      {overlay?.kind === 'settings' && (
        <Suspense fallback={null}>
          <SettingsModal
            isOpen
            initialTab={overlay.tab}
            focusQuota={overlay.focusQuota}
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
        </Suspense>
      )}

      {overlay?.kind === 'trash' && (
        <Suspense fallback={null}>
          <TrashModal isOpen onClose={() => closeOverlay('trash')} onRestored={refreshTree} />
        </Suspense>
      )}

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
