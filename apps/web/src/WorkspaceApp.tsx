import { useCallback, useState, useEffect, useRef } from 'react';
import { AlertCircle, Focus, X } from 'lucide-react';
import { toast } from 'sonner';
import { CollabEditor, type CollabUser, markdownToHtml } from './components/Editor/CollabEditor';
import { SearchModal } from './components/Modals/SearchModal';
import type { SearchResultIntent } from './components/Modals/searchSession';
import { locateDocumentSearchMatch } from './components/Layout/documentSearchMatch';
import './components/Layout/documentSearchMatch.css';
import 'katex/dist/katex.min.css';
import { ShareModal } from './components/Modals/ShareModal';
import { TemplatePickerModal } from './components/Modals/TemplatePickerModal';
import { KnowledgeTopologyModal } from './components/Topology/KnowledgeTopologyModal';
import { RightDrawerHost } from './components/Drawers/RightDrawerHost';
import { TrashModal } from './components/Modals/TrashModal';
import { SettingsModal, parseSettingsTab, type SettingsTab } from './components/Settings/SettingsModal';
import { AppStatus } from './components/Layout/AppStatus';
import { canRestoreFocus, useNarrowLayout } from './components/Layout/workspaceChrome';
import { WorkspaceDashboard } from './components/Dashboard/WorkspaceDashboard';
import { WorkspaceFilesView } from './components/Files/WorkspaceFilesView';
import { LeftSidebar } from './components/Sidebar/LeftSidebar';
import { projectDirectoryTagMatches } from './components/Tree/DirectoryTree';
import { kbStore, type ExtendedDocNode, type CreateDocOptions } from './services/knowledgeBaseStore';
import type { KbTemplate } from './config/kbTemplates';
import { getInspectorTab, useDrawerStore, type RightDrawerTab, type VersionDrawerFocus } from './stores/drawerStore';
import { apiClient } from './services/apiClient';
import { formatApiErrorMessage } from './lib/errorMessage';
import { downloadDocument, type ExportFormat } from './services/downloadDocument';
import {
  buildWorkspacePath,
  parseWorkspaceRoute,
  resolveWorkspaceRoute,
  writeWorkspacePath,
} from './services/workspaceNavigation';
import {
  UserRole,
  astToMarkdown,
  canViewHistoryOrAudit,
  isAtLeastEdit,
} from '@syncnote/shared';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
  Button,
  Input,
  Kbd,
} from './components/ui';

type WorkspaceOverlay =
  | { kind: 'search' | 'topology' | 'trash' | 'new-workspace' }
  | { kind: 'settings'; tab: SettingsTab }
  | { kind: 'share'; docId?: string }
  | { kind: 'templates'; parentId: string | null };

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

  const [treeData, setTreeData] = useState<ExtendedDocNode[]>([]);
  const [selectedDocId, setSelectedDocId] = useState('');
  const [isFilesView, setIsFilesView] = useState(false);
  const [navigationStatus, setNavigationStatus] =
    useState<'loading' | 'ready' | 'unavailable' | 'retryable'>('loading');

  const [activeWorkspace, setActiveWorkspace] = useState(() =>
    kbStore.hasLoadedWorkspaceList() ? kbStore.getActiveWorkspace() : null,
  );
  const [allWorkspaces, setAllWorkspaces] = useState(() =>
    kbStore.hasLoadedWorkspaceList() ? kbStore.getWorkspaces() : [],
  );
  const [wsDropdownOpen, setWsDropdownOpen] = useState(false);
  const [isCreatingDoc, setIsCreatingDoc] = useState(false);
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const creatingDocRef = useRef(false);
  const workspaceNavSeqRef = useRef(0);
  const lastRouteRef = useRef('');
  const [favorites, setFavorites] = useState<ExtendedDocNode[]>([]);
  const [trashCount, setTrashCount] = useState(0);
  const [autoEditDocId, setAutoEditDocId] = useState<string>('');
  const [searchMatch, setSearchMatch] = useState<SearchResultIntent | null>(null);
  const [searchMatchStatus, setSearchMatchStatus] = useState<'locating' | 'located' | 'not-found'>('locating');

  const [overlay, setOverlay] = useState<WorkspaceOverlay | null>(null);
  const overlayTrigger = useRef<HTMLElement | null>(null);
  const focusAfterNavigation = useRef(false);
  const mainRef = useRef<HTMLElement | null>(null);
  const mobileSidebarOpenerRef = useRef<HTMLElement | null>(null);
  const { activeDrawer, versionFocus, setActiveDrawer, closeDrawer } = useDrawerStore();
  const [attachmentListRevision, setAttachmentListRevision] = useState(0);
  const [selectedTagFilter, setSelectedTagFilter] = useState<string>('');
  const [newWsName, setNewWsName] = useState('');
  const [newWsSlug, setNewWsSlug] = useState('');
  const [sidebarPinned, setSidebarPinned] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const isMobileViewport = useNarrowLayout();
  const isSidebarOpen = !isFocusMode && (isMobileViewport ? mobileSidebarOpen : sidebarPinned);

  const [browserOnline, setBrowserOnline] = useState(() =>
    typeof navigator === 'undefined' || navigator.onLine !== false,
  );
  const canSwitchWorkspaces = browserOnline || kbStore.getIsDemoMode();
  const creationUnavailable = !canSwitchWorkspaces
    ? '网络已断开，恢复后可新建文档。'
    : navigationStatus !== 'ready'
      ? '工作空间载入后可新建文档。'
      : undefined;
  const canCreateDocuments = Boolean(activeWorkspace && activeWorkspace.role !== UserRole.VIEWER && !creationUnavailable);
  useEffect(() => {
    const syncOnline = () => setBrowserOnline(navigator.onLine !== false);
    window.addEventListener('online', syncOnline);
    window.addEventListener('offline', syncOnline);
    return () => {
      window.removeEventListener('online', syncOnline);
      window.removeEventListener('offline', syncOnline);
    };
  }, []);

  // Never carry modal navigation from a previous viewport. Keep the desktop
  // preference separate so a trip through a narrow viewport doesn't reset it.
  useEffect(() => { setMobileSidebarOpen(false); }, [isMobileViewport]);
  const closeSidebar = useCallback(() => {
    if (isMobileViewport) setMobileSidebarOpen(false);
    else setSidebarPinned(false);
  }, [isMobileViewport]);

  const openOverlay = (next: WorkspaceOverlay) => {
    if (next.kind === 'templates' && !canCreateDocuments) return;
    if (!overlay && document.activeElement instanceof HTMLElement) {
      overlayTrigger.current = document.activeElement;
    }
    setMobileSidebarOpen(false);
    setWsDropdownOpen(false);
    closeDrawer();
    setOverlay(next);
  };
  const closeOverlay = (kind: WorkspaceOverlay['kind']) => {
    setOverlay((current) => (current?.kind === kind ? null : current));
  };

  const toggleSidebar = () => {
    setIsFocusMode(false);
    if (isMobileViewport) {
      if (!isSidebarOpen) mobileSidebarOpenerRef.current = document.activeElement instanceof HTMLElement
        ? document.activeElement : null;
      closeDrawer();
      setMobileSidebarOpen(!isSidebarOpen);
    } else {
      setSidebarPinned(!isSidebarOpen);
    }
  };
  const toggleFocus = () => {
    setMobileSidebarOpen(false);
    if (!isFocusMode) closeDrawer();
    setIsFocusMode(!isFocusMode);
  };
  const openDrawer = (tab: RightDrawerTab, focus?: VersionDrawerFocus) => {
    if (tab) {
      setIsFocusMode(false);
      setMobileSidebarOpen(false);
    }
    setActiveDrawer(tab, focus);
  };
  const toggleDocumentDrawer = (tab: Exclude<RightDrawerTab, null>) => {
    openDrawer(activeDrawer === tab && !isFocusMode ? null : tab);
  };

  useEffect(() => {
    if (overlay || !overlayTrigger.current || focusAfterNavigation.current) return;
    const frame = window.requestAnimationFrame(() => {
      const before = overlayTrigger.current;
      overlayTrigger.current = null;
      if (document.querySelector('[role="dialog"][data-state="open"]')) return;
      if (canRestoreFocus(document.activeElement as HTMLElement | null)) return;
      const sidebarButton = mainRef.current?.querySelector<HTMLElement>('[aria-controls="noter-left-sidebar"]');
      (canRestoreFocus(before) ? before : sidebarButton || mainRef.current)?.focus({preventScroll: true});
    });
    return () => window.cancelAnimationFrame(frame);
  }, [overlay]);

  useEffect(() => {
    if (navigationStatus === 'loading' || overlay || activeDrawer || !focusAfterNavigation.current) return;
    focusAfterNavigation.current = false;
    overlayTrigger.current = null;
    mainRef.current?.focus({ preventScroll: true });
  }, [navigationStatus, overlay, activeDrawer]);

  useEffect(() => {
    if (!searchMatch || searchMatch.docId !== selectedDocId || navigationStatus !== 'ready' || !mainRef.current) return;
    setSearchMatchStatus('locating');
    return locateDocumentSearchMatch(mainRef.current, searchMatch, (located) => {
      setSearchMatchStatus(located ? 'located' : 'not-found');
    });
  }, [searchMatch, selectedDocId, navigationStatus]);

  const handleDocumentAccessLost = useCallback(() => {
    closeDrawer();
    setOverlay(null);
    overlayTrigger.current = null;
    setSearchMatch(null);
    setIsFocusMode(false);
  }, [closeDrawer]);

  const [storeError, setStoreError] = useState<string | null>(() => kbStore.getLastError());

  const refreshTree = () => {
    const ready = kbStore.hasLoadedActiveWorkspaceTree();
    setTreeData(ready ? [...kbStore.getTree()] : []);
    setFavorites(ready ? kbStore.getFavorites() : []);
    setTrashCount(ready ? kbStore.getTrash().length : 0);
    setStoreError(kbStore.getLastError());
  };

  const selectedNode = kbStore.findDoc(selectedDocId);
  const resolvedShareDocId = (overlay?.kind === 'share' && overlay.docId) || selectedDocId;
  const templateParentId = overlay?.kind === 'templates' ? overlay.parentId : null;
  const resolvedShareNode = resolvedShareDocId ? kbStore.findDoc(resolvedShareDocId) : undefined;
  const selectedDocPerm = kbStore.getDocEffectivePermission(selectedDocId);
  const canViewDocHistory = canViewHistoryOrAudit(selectedDocPerm, false);
  const canEditDoc = isAtLeastEdit(selectedDocPerm);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (selectedDocId && selectedNode) {
      document.title = `${selectedNode.title || '无标题文稿'} · Noter`;
    } else if (isFilesView) {
      document.title = '共享资料库 · Noter';
    } else {
      document.title = '工作台概览 · Noter';
    }
  }, [selectedDocId, selectedNode?.title, isFilesView]);

  const openWorkspaceAddress = async (
    editNewDoc = false,
    retry = false,
    focusBody = false,
    intent?: SearchResultIntent,
  ) => {
    const { pathname, search } = window.location;
    const route = parseWorkspaceRoute(search);
    const request = ++workspaceNavSeqRef.current;
    const isCurrent = () => request === workspaceNavSeqRef.current;
    const previousWorkspaceId = kbStore.getActiveWorkspace()?.id;

    lastRouteRef.current = pathname + search;
    setNavigationStatus('loading');
    setSelectedDocId('');
    setAutoEditDocId('');
    setSearchMatch(null);
    focusAfterNavigation.current = focusBody && !editNewDoc;
    overlayTrigger.current = null;
    setWsDropdownOpen(false);
    closeDrawer();
    setOverlay(null);
    setMobileSidebarOpen(false);
    if (!route?.docId) setIsFocusMode(false);

    if (retry || !kbStore.hasLoadedWorkspaceList()) {
      // Deep links select the correct authorized tree after membership loads, not the cached tree.
      await kbStore.init({ loadActiveWorkspace: false });
    }
    if (!isCurrent()) return;
    const result = await resolveWorkspaceRoute(
      route,
      {
        getAuthorizedWorkspaceIds: () =>
          kbStore.hasLoadedWorkspaceList() ? kbStore.getWorkspaces().map(({ id }) => id) : null,
        getActiveWorkspaceId: () => kbStore.getActiveWorkspace()?.id || null,
        isDemoMode: () => kbStore.getIsDemoMode(),
        lookupDocument: (id) => apiClient.getDocument(id),
        loadWorkspace: (id, seedIfEmpty) =>
          kbStore.setActiveWorkspace(id, {
            seedIfEmpty,
            forceReload: retry || Boolean(route?.docId && !kbStore.findDoc(route.docId)),
          }),
        getVisibleDocumentWorkspaceId: (id) => kbStore.findDoc(id)?.workspaceId || null,
        getFirstVisibleDocumentId: () => kbStore.getTree()[0]?.id ?? null,
      },
      isCurrent,
    );
    if (!isCurrent() || result.status === 'superseded') return;
    setNavigationStatus(result.status);
    if (result.status !== 'ready') return;

    if (previousWorkspaceId !== result.workspaceId) setSelectedTagFilter('');
    const canonicalPath = buildWorkspacePath(result.workspaceId, result.docId, search);
    writeWorkspacePath(canonicalPath + window.location.hash, 'replace');
    lastRouteRef.current = canonicalPath;
    setSelectedDocId(result.docId || '');
    setIsFilesView(!result.docId && new URLSearchParams(search).get('view') === 'files');
    setAutoEditDocId(editNewDoc ? result.docId || '' : '');
    if (intent && intent.docId === result.docId && (!intent.workspaceId || intent.workspaceId === result.workspaceId)) {
      setSearchMatchStatus('locating');
      setSearchMatch(intent);
    }

    // Keep the existing demo/inspection URL parameters working after workspace resolution.
    const params = new URLSearchParams(search);
    const modal = params.get('modal');
    if (modal === 'settings') {
      openOverlay({ kind: 'settings', tab: parseSettingsTab(params.get('tab')) });
    } else if (modal === 'trash') {
      openOverlay({ kind: 'trash' });
    } else if (result.docId) {
      if (modal === 'comments') openDrawer('comments');
      else if (modal === 'version') openDrawer('versions');
      else if (modal === 'audit') openDrawer('audit');
      else if (modal === 'share') openOverlay({ kind: 'share' });
    }
  };

  useEffect(() => {
    const unsubscribe = kbStore.subscribe(() => {
      refreshTree();
      if (kbStore.hasLoadedWorkspaceList()) {
        setActiveWorkspace(kbStore.getActiveWorkspace());
        setAllWorkspaces([...kbStore.getWorkspaces()]);
      }
    });
    const handlePopState = () => {
      const { pathname, search } = window.location;
      if (pathname + search !== lastRouteRef.current) void openWorkspaceAddress(false, false, true);
    };
    window.addEventListener('popstate', handlePopState);
    refreshTree();
    void openWorkspaceAddress();

    const user = apiClient.getCurrentUser();
    if (user) {
      setCurrentUser({
        id: user.id,
        name: user.username,
        color: '#B8422C',
        avatar: user.avatarUrl || '/avatars/slate.svg',
      });
    }

    return () => {
      workspaceNavSeqRef.current += 1;
      window.removeEventListener('popstate', handlePopState);
      closeDrawer();
      unsubscribe();
    };
  }, []);

  const navigateToWorkspace = (
    workspaceId: string | null,
    docId?: string | null,
    editNewDoc = false,
    mode: 'push' | 'replace' = 'push',
    options?: { searchResult?: SearchResultIntent; discussion?: boolean; view?: 'files' },
  ) => {
    const query = options?.discussion
      ? 'modal=comments'
      : options?.view === 'files'
        ? 'view=files'
        : '';
    const path = buildWorkspacePath(workspaceId, docId, query);
    writeWorkspacePath(path, mode);
    void openWorkspaceAddress(editNewDoc, false, true, options?.searchResult);
  };

  const navigateToDoc = (id: string) => {
    if (
      navigationStatus === 'ready' && id === selectedDocId &&
      !( !id && isFilesView ) &&
      !new URLSearchParams(window.location.search).has('modal')
    ) {
      setMobileSidebarOpen(false);
      return;
    }
    const workspaceId = kbStore.findDoc(id)?.workspaceId || kbStore.getActiveWorkspace()?.id || null;
    navigateToWorkspace(workspaceId, id);
  };

  const navigateToFiles = () => {
    const workspaceId = kbStore.getActiveWorkspace()?.id || null;
    setIsFocusMode(false);
    navigateToWorkspace(workspaceId, null, false, 'push', { view: 'files' });
  };

  const handleSelectWorkspace = (workspaceId: string) => navigateToWorkspace(workspaceId);
  const handleSelectCrossWorkspaceDoc = (workspaceId: string, docId: string) =>
    navigateToWorkspace(workspaceId, docId);
  const handleOpenSearchResult = (intent: SearchResultIntent) => {
    const wsId = intent.workspaceId || kbStore.findDoc(intent.docId)?.workspaceId || kbStore.getActiveWorkspace()?.id || null;
    if (navigationStatus === 'ready' && selectedDocId === intent.docId && selectedNode?.workspaceId === wsId) {
      // A repeat hit should scroll again, without reloading collaboration or changing document state.
      setSearchMatchStatus('locating');
      setSearchMatch({ ...intent });
      return;
    }
    navigateToWorkspace(wsId, intent.docId, false, 'push', { searchResult: intent });
  };
  const handleOpenDocDiscussion = (docId: string) => {
    const workspaceId = kbStore.findDoc(docId)?.workspaceId || kbStore.getActiveWorkspace()?.id || null;
    navigateToWorkspace(workspaceId, docId, false, 'push', { discussion: true });
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim() || !newWsSlug.trim() || isCreatingWorkspace) return;
    setIsCreatingWorkspace(true);
    try {
      const ws = await kbStore.createWorkspace(newWsName.trim(), newWsSlug.trim());
      setAllWorkspaces([...kbStore.getWorkspaces()]);
      setActiveWorkspace(ws);
      setSelectedTagFilter('');
      navigateToWorkspace(ws.id);
      setNewWsName('');
      setNewWsSlug('');
      closeOverlay('new-workspace');
      refreshTree();
      toast.success(`已创建工作空间《${ws.name}》`);
    } catch (error) {
      toast.error(`创建工作空间失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    } finally {
      setIsCreatingWorkspace(false);
    }
  };

  const handleAddDoc = async (
    parentId: string | null = null,
    isRestricted: boolean = false,
    titleOverride?: string,
    options?: CreateDocOptions,
  ) => {
    const workspace = kbStore.getActiveWorkspace();
    if (creatingDocRef.current || !workspace || workspace.role === UserRole.VIEWER || navigationStatus !== 'ready') return;
    if (!kbStore.getIsDemoMode() && typeof navigator !== 'undefined' && navigator.onLine === false) {
      toast.error('网络已断开，恢复后可新建文档。');
      return;
    }
    creatingDocRef.current = true;
    setIsCreatingDoc(true);
    const navigationBeforeCreate = workspaceNavSeqRef.current;
    try {
      const doc = await kbStore.createDoc(
        parentId,
        titleOverride || (parentId ? '新建子章节' : isRestricted ? '未命名受限页面' : '未命名知识页'),
        isRestricted,
        options,
      );
      if (kbStore.getActiveWorkspace()?.id === doc.workspaceId) {
        refreshTree();
        if (navigationBeforeCreate === workspaceNavSeqRef.current && kbStore.findDoc(doc.id)) {
          // A new untagged page must not be hidden by the old directory filter.
          setSelectedTagFilter('');
          navigateToWorkspace(doc.workspaceId, doc.id, true);
        }
      }
      closeOverlay('templates');
    } catch (error) {
      toast.error(`新建文档失败：${formatApiErrorMessage(error, '请稍后重试')}`);
    } finally {
      creatingDocRef.current = false;
      setIsCreatingDoc(false);
    }
  };

  const handleCreateFromTemplate = async (
    template: KbTemplate,
    customTitle?: string,
    parentId: string | null = null,
  ) => {
    await handleAddDoc(parentId, false, customTitle || template.defaultTitle, {
      initialAst: template.initialAst,
      icon: template.icon,
      contentMd: template.contentMd,
    });
  };

  const handleDuplicateDoc = async (docId: string) => {
    if (creatingDocRef.current || activeWorkspace?.role === UserRole.VIEWER) return;
    const source = kbStore.findDoc(docId);
    if (!source) return;
    creatingDocRef.current = true;
    setIsCreatingDoc(true);
    const navigationBeforeCreate = workspaceNavSeqRef.current;
    try {
      let initialAst = kbStore.getDocContentAst(docId);
      let contentMd = source.contentMd;
      if (!initialAst && kbStore.isOnline()) {
        try {
          const detail = await apiClient.getDocument(docId);
          initialAst = detail.contentAst;
          contentMd = detail.contentMd || contentMd;
        } catch {
          // fallback to local metadata if detail fetch fails
        }
      }
      const duplicated = await kbStore.createDoc(
        source.parentId ?? null,
        `${source.title || '未命名知识页'} (副本)`,
        Boolean(source.isRestricted),
        {
          ...(initialAst ? { initialAst } : {}),
          ...(source.icon !== undefined ? { icon: source.icon } : {}),
          ...(contentMd ? { contentMd } : {}),
        },
      );
      if (kbStore.getActiveWorkspace()?.id === duplicated.workspaceId) {
        refreshTree();
        if (navigationBeforeCreate === workspaceNavSeqRef.current && kbStore.findDoc(duplicated.id)) {
          navigateToWorkspace(duplicated.workspaceId, duplicated.id, true);
        }
      }
      toast.success('已复制为新页面');
    } catch (error) {
      toast.error(`复制页面失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    } finally {
      creatingDocRef.current = false;
      setIsCreatingDoc(false);
    }
  };

  const handleToggleRestricted = async (docId: string) => {
    try {
      await kbStore.toggleRestricted(docId);
      refreshTree();
    } catch (error) {
      toast.error(`权限设置失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleRenameDoc = async (docId: string, newTitle: string): Promise<boolean> => {
    try {
      await kbStore.updateTitle(docId, newTitle);
      refreshTree();
      return true;
    } catch (error) {
      toast.error(`保存标题失败：${error instanceof Error ? error.message : '请稍后重试'}`);
      return false;
    }
  };

  const handleMoveDoc = async (
    docId: string,
    targetParentId: string | null,
    prevDocId?: string | null,
    nextDocId?: string | null,
  ) => {
    try {
      await kbStore.moveDoc(docId, targetParentId, prevDocId, nextDocId);
      refreshTree();
      toast.success('目录排序已更新');
    } catch (error) {
      toast.error(`移动页面失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    const navigationBeforeDelete = workspaceNavSeqRef.current;
    try {
      await kbStore.deleteDoc(docId);
      refreshTree();
      if (
        navigationBeforeDelete === workspaceNavSeqRef.current &&
        selectedDocId &&
        !kbStore.findDoc(selectedDocId)
      ) {
        navigateToWorkspace(kbStore.getActiveWorkspace()?.id || null, null, false, 'replace');
      }
      toast.success('已移入回收站');
    } catch (error) {
      toast.error(`删除页面失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleToggleFavorite = async (docId: string) => {
    try {
      await kbStore.toggleFavorite(docId);
      refreshTree();
    } catch (error) {
      toast.error(`收藏操作失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleToggleLock = async (docId: string) => {
    const lockState = kbStore.getLockState(docId);
    const myUserId = currentUser.id || 'user-demo';
    const isLockedByMe =
      lockState.isLocked &&
      (lockState.lockedBy === myUserId ||
        lockState.lockedBy === 'user-current' ||
        (apiClient.getCurrentUser()?.id && lockState.lockedBy === apiClient.getCurrentUser()?.id));
    const canAdminUnlock =
      activeWorkspace?.role === UserRole.OWNER || activeWorkspace?.role === UserRole.ADMIN;
    try {
      if (lockState.isLocked) {
        if (!isLockedByMe && !canAdminUnlock) {
          throw new Error('仅加锁本人或空间管理员/所有者可解除定稿锁');
        }
        await kbStore.unlock(docId, myUserId);
        toast.success('已解除定稿锁定');
      } else {
        await kbStore.acquireLock(docId, myUserId, currentUser.name);
        toast.success('已开启定稿锁定');
      }
      refreshTree();
    } catch (error) {
      toast.error(`锁操作失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (!selectedNode) return;
    if (!kbStore.isOnline()) {
      const contentAst = kbStore.getDocContentAst(selectedNode.id);
      const md =
        selectedNode.contentMd ||
        (contentAst ? astToMarkdown(contentAst) : '');
      const baseName = selectedNode.title || 'Noter文稿';
      if (format === 'markdown') {
        const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${baseName}.md`;
        try {
          document.body.appendChild(link);
          link.click();
        } finally {
          link.remove();
          URL.revokeObjectURL(url);
        }
        toast.success(`已导出《${baseName}》`);
        return;
      }
      if (format === 'html') {
        const bodyHtml = markdownToHtml(md);
        const safeTitle = baseName
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#39;');
        const docHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${safeTitle}</title></head><body><h1>${safeTitle}</h1>${bodyHtml}</body></html>`;
        const blob = new Blob([docHtml], { type: 'text/html;charset=utf-8' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `${baseName}.html`;
        try {
          document.body.appendChild(link);
          link.click();
        } finally {
          link.remove();
          URL.revokeObjectURL(url);
        }
        toast.success(`已导出《${baseName}》`);
        return;
      }
      if (format === 'pdf') {
        window.print();
        return;
      }
      toast.info('Word (.docx) 导出需连接后端服务，离线模式可使用 Markdown / HTML / 打印视图');
      return;
    }

    try {
      await downloadDocument(selectedNode.id, selectedNode.title, format);
      toast.success(`已导出《${selectedNode.title}》`);
    } catch (error) {
      toast.error(`导出失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    if (typeof window === 'undefined') return 260;
    const saved =
      localStorage.getItem('noter:sidebar-width') || localStorage.getItem('syncnote:sidebar-width');
    if (saved) {
      const parsed = parseInt(saved, 10);
      if (!isNaN(parsed) && parsed >= 210 && parsed <= 420) return parsed;
    }
    return 260;
  });
  const [isResizingSidebar, setIsResizingSidebar] = useState(false);
  const sidebarWidthRef = useRef(sidebarWidth);
  sidebarWidthRef.current = sidebarWidth;
  const endSidebarResize = useRef<(() => void) | null>(null);
  useEffect(() => () => endSidebarResize.current?.(), []);

  const handleSplitterMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    endSidebarResize.current?.();
    setIsResizingSidebar(true);
    const startX = e.clientX;
    const startWidth = sidebarWidthRef.current;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const newWidth = Math.min(420, Math.max(210, startWidth + deltaX));
      setSidebarWidth(newWidth);
    };

    const detach = () => {
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      window.removeEventListener('blur', handleMouseUp);
      endSidebarResize.current = null;
    };
    const handleMouseUp = () => {
      detach();
      setIsResizingSidebar(false);
      if (typeof window !== 'undefined') {
        localStorage.setItem('noter:sidebar-width', String(sidebarWidthRef.current));
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
    window.addEventListener('blur', handleMouseUp);
    endSidebarResize.current = detach;
  };

  const handleChangeSidebarWidth = (width: number) => {
    const clamped = Math.min(420, Math.max(210, width));
    setSidebarWidth(clamped);
    sidebarWidthRef.current = clamped;
    if (typeof window !== 'undefined') {
      localStorage.setItem('noter:sidebar-width', String(clamped));
    }
  };

  const handleResetSidebarWidth = () => {
    handleChangeSidebarWidth(260);
    toast.info('侧栏宽度已复位至 260px');
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.defaultPrevented || e.altKey || e.shiftKey || e.repeat) return;
      if (e.key.toLowerCase() === 'k') {
        if (overlay && overlay.kind !== 'search') return;
        e.preventDefault();
        if (overlay?.kind === 'search') closeOverlay('search');
        else openOverlay({ kind: 'search' });
      } else if (!overlay && e.key === '\\') {
        e.preventDefault();
        toggleSidebar();
      } else if (!overlay && e.key === '.' && selectedNode) {
        e.preventDefault();
        toggleFocus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  });

  const routeNotVisible = navigationStatus === 'unavailable' ||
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
        tags={kbStore.getTags()}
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
        onOpenSearch={() => openOverlay({kind: 'search'})}
        onOpenTopology={() => openOverlay({kind: 'topology'})}
        onToggleFocusMode={toggleFocus}
        onSelectTagFilter={setSelectedTagFilter}
        onSelectDoc={navigateToDoc}
        onAddDoc={(parentId, isRestricted) => handleAddDoc(parentId, isRestricted)}
        onDuplicateDoc={(docId) => void handleDuplicateDoc(docId)}
        onOpenTemplates={(parentId = null) => openOverlay({kind: 'templates', parentId})}
        onMoveDoc={handleMoveDoc}
        onRenameDoc={handleRenameDoc}
        onDeleteDoc={handleDeleteDoc}
        onToggleFavorite={handleToggleFavorite}
        onToggleLock={handleToggleLock}
        onToggleRestricted={handleToggleRestricted}
        onOpenShare={(docId) => openOverlay({kind: 'share', docId})}
        onOpenTrash={() => openOverlay({kind: 'trash'})}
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
          <div role="status" className="flex shrink-0 items-center gap-2 border-b border-status-danger/25 bg-status-danger/10 px-3 py-1.5 text-xs text-status-danger">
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
              {searchMatchStatus === 'located' ? '已定位正文命中' : searchMatchStatus === 'not-found' ? '页面已打开，未定位到正文命中' : '正在定位正文命中…'}
            </span>
            <div className="flex shrink-0 items-center">
              <Button variant="ghost" size="sm" onClick={() => openOverlay({ kind: 'search' })}>返回检索</Button>
              <Button variant="ghost" size="icon-sm" aria-label="清除正文定位" onClick={() => setSearchMatch(null)}>
                <X size={13} aria-hidden="true" />
              </Button>
            </div>
          </div>
        )}
        {navigationStatus === 'loading' ? (
          <AppStatus context="知识库" loading title="正在打开工作空间"
            description="正在载入有权访问的目录和页面。"
            onToggleSidebar={toggleSidebar} isSidebarOpen={isSidebarOpen} />
        ) : navigationStatus === 'retryable' || routeNotVisible ? (
          <AppStatus
            context="知识库"
            title={routeNotVisible ? '无法打开此页面' : '暂时无法载入此链接'}
            description={routeNotVisible
              ? '页面或工作空间不可访问，可能已删除或不在你的授权范围内。'
              : '链接已保留。请检查连接或稍后重试。'}
            onToggleSidebar={toggleSidebar}
            isSidebarOpen={isSidebarOpen}
            actions={(
              <>
                <Button variant="outline" onClick={() => void openWorkspaceAddress(false, true, true)}>重试链接</Button>
                <Button onClick={() => navigateToWorkspace(kbStore.getActiveWorkspace()?.id || null)}>返回工作台</Button>
              </>
            )}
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
            onOpenShare={() => openOverlay({kind: 'share'})}
            onOpenVersions={(versionId?: string | null, showDiff?: boolean) =>
              openDrawer('versions', { versionId, showDiff })
            }
            onOpenComments={() => toggleDocumentDrawer('comments')}
            inspectorDrawer={getInspectorTab(activeDrawer)}
            onInspectorDrawerChange={openDrawer}
            onOpenAudit={() => toggleDocumentDrawer('audit')}
            onOpenAttachments={() => toggleDocumentDrawer('attachments')}
            onAttachmentsUploaded={(hasStandaloneFiles) => {
              setAttachmentListRevision((revision) => revision + 1);
              if (hasStandaloneFiles) openDrawer('attachments');
            }}
            onOpenSearch={() => openOverlay({kind: 'search'})}
            onExport={handleExport}
            canCreateDocuments={canCreateDocuments}
            onCreateSubpage={canCreateDocuments ? () => handleAddDoc(selectedDocId) : undefined}
            onDuplicateDoc={() => void handleDuplicateDoc(selectedDocId)}
            commentCount={kbStore.getComments(selectedDocId).filter((c) => !c.isResolved).length}
            onSelectDoc={navigateToDoc}
            onNavigateHome={() => navigateToDoc('')}
            onOpenTemplates={(parentId = null) => openOverlay({kind: 'templates', parentId})}
            onOpenTopology={() => openOverlay({kind: 'topology'})}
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
            onOpenSettings={(tab) => openOverlay({kind: 'settings', tab: tab || 'general'})}
            onOpenSearch={() => openOverlay({kind: 'search'})}
            onOpenTemplates={() => openOverlay({kind: 'templates', parentId: null})}
            onOpenTopology={() => openOverlay({kind: 'topology'})}
            onOpenTrash={() => openOverlay({kind: 'trash'})}
            onCreateFromTemplate={(tpl) => void handleCreateFromTemplate(tpl, undefined, null)}
            onToggleSidebar={toggleSidebar}
            isSidebarOpen={isSidebarOpen}
          />
        )}
      </main>

      <SearchModal
        isOpen={overlay?.kind === 'search'}
        onClose={() => closeOverlay('search')}
        onSelectDoc={navigateToDoc}
        onSelectCrossWorkspaceDoc={(wsId, docId) => void handleSelectCrossWorkspaceDoc(wsId, docId)}
        onOpenSearchResult={handleOpenSearchResult}
        onNavigateHome={() => navigateToDoc('')}
        onCreateDoc={canCreateDocuments ? () => void handleAddDoc(null) : undefined}
        onOpenTemplates={canCreateDocuments ? () => openOverlay({kind: 'templates', parentId: null}) : undefined}
        onOpenTopology={() => openOverlay({kind: 'topology'})}
        onOpenSettings={() => openOverlay({kind: 'settings', tab:'general'})}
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
        onOpenShare={(docId) => openOverlay({kind: 'share', docId})}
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
          const revision = workspaceNavSeqRef.current;
          void kbStore.init({ loadActiveWorkspace: false }).then(() => {
            if (workspaceNavSeqRef.current !== revision) return;
            if (workspaceId && !kbStore.getWorkspaces().some(({id}) => id === workspaceId)) {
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

      <Dialog open={overlay?.kind === 'new-workspace'} onOpenChange={(open) => !open && !isCreatingWorkspace && closeOverlay('new-workspace')}>
        <DialogContent className="max-w-sm p-6">
          <form onSubmit={handleCreateWorkspace} className="space-y-4">
            <DialogTitle className="text-base font-semibold text-ink">新建团队工作空间</DialogTitle>
            <DialogDescription className="text-sm text-ink-muted">新空间有独立文档目录和成员权限。</DialogDescription>
            <div>
              <label htmlFor="new-space-name" className="mb-1 block text-xs font-medium text-ink-muted">空间名称</label>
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
              <Button variant="ghost" disabled={isCreatingWorkspace} onClick={() => closeOverlay('new-workspace')}>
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
