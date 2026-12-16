import { useState, useEffect, useRef } from 'react';
import { Focus } from 'lucide-react';
import { Toaster, toast } from 'sonner';
import { CollabEditor, CollabUser, markdownToHtml } from './components/Editor/CollabEditor';
import { SearchModal } from './components/Modals/SearchModal';
import { ShareModal } from './components/Modals/ShareModal';
import { TemplatePickerModal } from './components/Modals/TemplatePickerModal';
import { KnowledgeTopologyModal } from './components/Topology/KnowledgeTopologyModal';
import { RightDrawerHost } from './components/Drawers/RightDrawerHost';
import { TrashModal } from './components/Modals/TrashModal';
import { SettingsModal, SettingsTab } from './components/Settings/SettingsModal';
import { WorkspaceDashboard } from './components/Dashboard/WorkspaceDashboard';
import { LeftSidebar } from './components/Sidebar/LeftSidebar';
import { kbStore, ExtendedDocNode, CreateDocOptions } from './services/knowledgeBaseStore';
import { KbTemplate } from './config/kbTemplates';
import { getInspectorTab, useDrawerStore } from './stores/drawerStore';
import { apiClient, ApiRequestError } from './services/apiClient';
import { formatApiErrorMessage } from './lib/errorMessage';
import { isDemoEnabled } from './config/demo';
import { downloadDocument, ExportFormat } from './services/downloadDocument';
import {
  buildWorkspacePath,
  parseWorkspaceRoute,
  resolveWorkspaceRoute,
  writeWorkspacePath,
} from './services/workspaceNavigation';
import { AuthScreen } from './components/AuthScreen';
import {
  UserProfile,
  UserRole,
  astToMarkdown,
  canViewHistoryOrAudit,
  isAtLeastEdit,
} from '@syncnote/shared';
import { PublicSharePage } from './components/PublicSharePage';
import {
  TooltipProvider,
  Dialog,
  DialogContent,
  DialogTitle,
  Button,
  Input,
  Kbd,
} from './components/ui';

export default function App() {
  const shareMatch = window.location.pathname.match(/^\/share\/([^/]+)\/?$/);
  return (
    <TooltipProvider delayDuration={250}>
      <Toaster
        position="bottom-center"
        toastOptions={{
          style: {
            background: 'var(--nt-ink)',
            color: 'var(--nt-canvas)',
            border: '1px solid var(--nt-line-strong)',
            fontSize: '12px',
          },
        }}
      />
      {shareMatch ? (
        <PublicSharePage token={decodeURIComponent(shareMatch[1])} />
      ) : (
        <AuthenticatedApp />
      )}
    </TooltipProvider>
  );
}

function AuthenticatedApp() {
  const [authState, setAuthState] = useState<'checking' | 'login' | 'ready' | 'unavailable'>('checking');
  const [unavailableReason, setUnavailableReason] = useState('');
  const [retry, setRetry] = useState(0);

  const authenticate = (user: UserProfile) => {
    kbStore.prepareUser(user.id);
    setAuthState('ready');
  };

  useEffect(() => {
    let active = true;
    apiClient
      .ensureAuth()
      .then(({ user }) => {
        if (active) authenticate(user);
      })
      .catch((error) => {
        if (active) {
          if (error instanceof ApiRequestError && error.status === 401) {
            setAuthState('login');
          } else {
            setUnavailableReason(
              formatApiErrorMessage(
                error,
                isDemoEnabled
                  ? '无法连接后端服务，您可以重连或进入本地离线体验模式。'
                  : '无法连接后端服务，请检查服务地址后重试。',
              ),
            );
            setAuthState('unavailable');
          }
        }
      });
    return () => {
      active = false;
    };
  }, [retry]);

  if (authState === 'checking') {
    return (
      <main className="flex h-screen items-center justify-center bg-canvas text-xs text-ink-muted">
        正在载入 Noter 工作空间…
      </main>
    );
  }
  if (authState === 'unavailable') {
    return (
      <main className="flex h-screen items-center justify-center bg-canvas p-8 text-sm text-ink">
        <div className="max-w-md space-y-4 rounded-xl border border-line bg-surface p-6 shadow-ambient">
          <p className="text-xs leading-relaxed text-ink-muted">
            {unavailableReason ||
              (isDemoEnabled
                ? '无法连接后端服务，您可以重连或进入本地离线体验模式。'
                : '无法连接后端服务，请检查服务地址后重试。')}
          </p>
          <div className="flex items-center gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setAuthState('checking');
                setRetry((n) => n + 1);
              }}
            >
              重试连接
            </Button>
            {isDemoEnabled && (
              <Button
                variant="accent"
                onClick={() =>
                  authenticate({
                    id: 'user-demo',
                    username: '体验用户',
                    email: 'demo@noter.app',
                    avatarUrl: '/avatars/slate.svg',
                    createdAt: new Date().toISOString(),
                  })
                }
              >
                进入本地离线体验模式
              </Button>
            )}
          </div>
        </div>
      </main>
    );
  }
  if (authState === 'login') return <AuthScreen onAuthenticated={authenticate} />;

  return (
    <WorkspaceApp
      onLogout={async () => {
        try {
          await apiClient.logout();
          kbStore.suspendUser();
          setAuthState('login');
        } catch (error) {
          toast.error(`退出失败：${error instanceof Error ? error.message : '请稍后重试'}`);
        }
      }}
    />
  );
}

function WorkspaceApp({ onLogout }: { onLogout: () => void }) {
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

  const [searchOpen, setSearchOpen] = useState(false);
  const [topologyOpen, setTopologyOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [shareTargetDocId, setShareTargetDocId] = useState<string>('');
  const { activeDrawer, versionFocus, setActiveDrawer, toggleDrawer, closeDrawer } = useDrawerStore();
  const [attachmentListRevision, setAttachmentListRevision] = useState(0);
  const [selectedTagFilter, setSelectedTagFilter] = useState<string>('');
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [settingsTab, setSettingsTab] = useState<SettingsTab>('general');
  const [trashOpen, setTrashOpen] = useState(false);
  const [newWsPromptOpen, setNewWsPromptOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsSlug, setNewWsSlug] = useState('');
  const [templateModalState, setTemplateModalState] = useState<{
    open: boolean;
    parentId: string | null;
  }>({ open: false, parentId: null });

  const [storeError, setStoreError] = useState<string | null>(() => kbStore.getLastError());

  const refreshTree = () => {
    const ready = kbStore.hasLoadedActiveWorkspaceTree();
    setTreeData(ready ? [...kbStore.getTree()] : []);
    setFavorites(ready ? kbStore.getFavorites() : []);
    setTrashCount(ready ? kbStore.getTrash().length : 0);
    setStoreError(kbStore.getLastError());
  };

  const selectedNode = kbStore.findDoc(selectedDocId);
  const resolvedShareDocId = shareTargetDocId || selectedDocId;
  const resolvedShareNode = resolvedShareDocId ? kbStore.findDoc(resolvedShareDocId) : undefined;
  const selectedDocPerm = kbStore.getDocEffectivePermission(selectedDocId);
  const canViewDocHistory = canViewHistoryOrAudit(selectedDocPerm, false);
  const canEditDoc = isAtLeastEdit(selectedDocPerm);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (selectedDocId && selectedNode) {
      document.title = `${selectedNode.title || '无标题文稿'} · Noter`;
    } else {
      document.title = '工作台概览 · Noter';
    }
  }, [selectedDocId, selectedNode?.title]);

  const openWorkspaceAddress = async (editNewDoc = false, retry = false) => {
    const { pathname, search } = window.location;
    const route = parseWorkspaceRoute(search);
    const request = ++workspaceNavSeqRef.current;
    const isCurrent = () => request === workspaceNavSeqRef.current;
    const previousWorkspaceId = kbStore.getActiveWorkspace()?.id;

    lastRouteRef.current = pathname + search;
    setNavigationStatus('loading');
    setSelectedDocId('');
    setAutoEditDocId('');
    setWsDropdownOpen(false);
    closeDrawer();
    setShareOpen(false);
    setShareTargetDocId('');
    setSettingsOpen(false);
    setTrashOpen(false);
    setSearchOpen(false);
    setTopologyOpen(false);
    setTemplateModalState({ open: false, parentId: null });
    if (window.innerWidth < 768) setIsSidebarOpen(false);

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
    setAutoEditDocId(editNewDoc ? result.docId || '' : '');

    // Keep the existing demo/inspection URL parameters working after workspace resolution.
    const params = new URLSearchParams(search);
    const modal = params.get('modal');
    if (modal === 'settings') {
      setSettingsTab((params.get('tab') as SettingsTab | null) || 'general');
      setSettingsOpen(true);
    } else if (modal === 'trash') {
      setTrashOpen(true);
    } else if (result.docId) {
      if (modal === 'comments') setActiveDrawer('comments');
      else if (modal === 'version') setActiveDrawer('versions');
      else if (modal === 'audit') setActiveDrawer('audit');
      else if (modal === 'share') setShareOpen(true);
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
      if (pathname + search !== lastRouteRef.current) void openWorkspaceAddress();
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
      unsubscribe();
    };
  }, []);

  const navigateToWorkspace = (
    workspaceId: string | null,
    docId?: string | null,
    editNewDoc = false,
    mode: 'push' | 'replace' = 'push',
  ) => {
    const path = buildWorkspacePath(workspaceId, docId);
    writeWorkspacePath(path, mode);
    void openWorkspaceAddress(editNewDoc);
  };

  const navigateToDoc = (id: string) => {
    if (
      navigationStatus === 'ready' && id === selectedDocId &&
      !new URLSearchParams(window.location.search).has('modal')
    ) {
      if (window.innerWidth < 768) setIsSidebarOpen(false);
      return;
    }
    const workspaceId = kbStore.findDoc(id)?.workspaceId || kbStore.getActiveWorkspace()?.id || null;
    navigateToWorkspace(workspaceId, id);
  };

  const handleSelectWorkspace = (workspaceId: string) => navigateToWorkspace(workspaceId);
  const handleSelectCrossWorkspaceDoc = (workspaceId: string, docId: string) =>
    navigateToWorkspace(workspaceId, docId);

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
      setNewWsPromptOpen(false);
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
    if (creatingDocRef.current || activeWorkspace?.role === UserRole.VIEWER) return;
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
          navigateToWorkspace(doc.workspaceId, doc.id, true);
        }
      }
      setTemplateModalState({ open: false, parentId: null });
    } catch (error) {
      toast.error(`创建页面失败：${error instanceof Error ? error.message : '请稍后重试'}`);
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
        const docHtml = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>${baseName}</title></head><body><h1>${baseName}</h1>${bodyHtml}</body></html>`;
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

  const [isSidebarOpen, setIsSidebarOpen] = useState(
    () => typeof window === 'undefined' || window.innerWidth >= 768,
  );
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 767px)').matches
      : false,
  );

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const applyInitial = () => {
      setIsMobileViewport(mq.matches);
      if (mq.matches) {
        setIsSidebarOpen(false);
      }
    };
    const handleBreakpointChange = (event: MediaQueryListEvent) => {
      setIsMobileViewport(event.matches);
      if (event.matches) {
        setIsSidebarOpen(false);
      }
    };
    applyInitial();
    mq.addEventListener('change', handleBreakpointChange);
    return () => mq.removeEventListener('change', handleBreakpointChange);
  }, []);
  const [isFocusMode, setIsFocusMode] = useState(false);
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

  const handleSplitterMouseDown = (e: React.MouseEvent) => {
    e.preventDefault();
    setIsResizingSidebar(true);
    const startX = e.clientX;
    const startWidth = sidebarWidthRef.current;

    const handleMouseMove = (moveEvent: MouseEvent) => {
      const deltaX = moveEvent.clientX - startX;
      const newWidth = Math.min(420, Math.max(210, startWidth + deltaX));
      setSidebarWidth(newWidth);
    };

    const handleMouseUp = () => {
      setIsResizingSidebar(false);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      if (typeof window !== 'undefined') {
        localStorage.setItem('noter:sidebar-width', String(sidebarWidthRef.current));
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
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
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        setIsFocusMode(false);
        setIsSidebarOpen((prev) => !prev);
      }
      if ((e.ctrlKey || e.metaKey) && e.key === '.') {
        e.preventDefault();
        setIsFocusMode((prev) => !prev);
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const routeNotVisible = navigationStatus === 'unavailable' ||
    (navigationStatus === 'ready' && Boolean(selectedDocId) && !selectedNode);

  return (
    <div className="sn-shell flex h-screen w-screen overflow-hidden bg-canvas text-ink select-none">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded focus:bg-accent focus:px-3 focus:py-1.5 focus:text-xs focus:font-medium focus:text-white"
      >
        跳至正文内容
      </a>

      <LeftSidebar
        isOpen={isSidebarOpen && !isFocusMode}
        sidebarWidth={sidebarWidth}
        isResizing={isResizingSidebar}
        activeWorkspace={activeWorkspace}
        allWorkspaces={allWorkspaces}
        wsDropdownOpen={wsDropdownOpen}
        selectedDocId={selectedDocId}
        isCreatingDoc={isCreatingDoc}
        isFocusMode={isFocusMode}
        favorites={favorites}
        tags={kbStore.getTags()}
        selectedTagFilter={selectedTagFilter}
        treeData={treeData}
        filteredDocs={
          selectedTagFilter && kbStore.hasLoadedActiveWorkspaceTree()
            ? kbStore.getAllDocs().filter((d) => d.tags?.includes(selectedTagFilter))
            : treeData
        }
        trashCount={trashCount}
        currentUser={currentUser}
        onCloseSidebar={() => setIsSidebarOpen(false)}
        onToggleWsDropdown={() => setWsDropdownOpen((prev) => !prev)}
        onSelectWorkspace={handleSelectWorkspace}
        onOpenNewWorkspace={() => {
          setWsDropdownOpen(false);
          setNewWsPromptOpen(true);
        }}
        onOpenSettings={(tab) => {
          setWsDropdownOpen(false);
          setSettingsTab(tab);
          setSettingsOpen(true);
        }}
        onNavigateHome={() => {
          setIsFocusMode(false);
          navigateToDoc('');
        }}
        onOpenSearch={() => setSearchOpen(true)}
        onOpenTopology={() => setTopologyOpen(true)}
        onToggleFocusMode={() => setIsFocusMode((prev) => !prev)}
        onSelectTagFilter={setSelectedTagFilter}
        onSelectDoc={navigateToDoc}
        onAddDoc={(parentId, isRestricted) => handleAddDoc(parentId, isRestricted)}
        onDuplicateDoc={(docId) => void handleDuplicateDoc(docId)}
        onOpenTemplates={(parentId = null) => setTemplateModalState({ open: true, parentId })}
        onMoveDoc={handleMoveDoc}
        onRenameDoc={handleRenameDoc}
        onDeleteDoc={handleDeleteDoc}
        onToggleFavorite={handleToggleFavorite}
        onToggleLock={handleToggleLock}
        onToggleRestricted={handleToggleRestricted}
        onOpenShare={(docId) => {
          setShareTargetDocId(docId);
          setShareOpen(true);
        }}
        onOpenTrash={() => setTrashOpen(true)}
        onLogout={onLogout}
        onSplitterMouseDown={handleSplitterMouseDown}
        onChangeSidebarWidth={handleChangeSidebarWidth}
        onResetSidebarWidth={handleResetSidebarWidth}
      />

      {isFocusMode && (
        <button
          type="button"
          onClick={() => setIsFocusMode(false)}
          className="fixed bottom-5 right-5 z-50 flex items-center gap-2 rounded-full border border-line-strong bg-[var(--nt-popover)] px-3.5 py-1.5 text-xs font-medium text-ink-muted shadow-float backdrop-blur-md transition-colors hover:text-ink"
          title="退出专注写作模式 (Ctrl+.)"
        >
          <Focus size={13} className="text-accent" />
          <span>退出专注模式</span>
          <Kbd>Ctrl .</Kbd>
        </button>
      )}

      <main
        id="main-content"
        tabIndex={-1}
        {...(isMobileViewport && isSidebarOpen && !isFocusMode ? { inert: '' } : {})}
        className="relative flex h-full flex-1 flex-col overflow-hidden bg-canvas outline-none"
      >
        {storeError && navigationStatus === 'ready' && (
          <div
            role="alert"
            className="flex items-center justify-between border-b border-rose-500/20 bg-rose-500/10 px-4 py-1.5 text-xs text-rose-600 dark:text-rose-300"
          >
            <span>同步异常：{storeError}</span>
            <button
              type="button"
              onClick={() => kbStore.clearError()}
              className="rounded px-2 py-0.5 text-[11px] hover:bg-rose-500/15"
            >
              关闭
            </button>
          </div>
        )}
        {navigationStatus === 'loading' ? (
          <div role="status" className="m-auto p-6 text-sm text-ink-muted">
            正在打开工作空间…
          </div>
        ) : navigationStatus === 'retryable' || routeNotVisible ? (
          <div role="status" className="m-auto max-w-md space-y-4 p-6 text-sm text-ink">
            <p>
              {routeNotVisible
                ? '此页面或工作空间不可访问，可能已删除或不在你的授权范围内。'
                : '暂时无法载入此链接。地址已保留，可以重试。'}
            </p>
            <div className="flex flex-wrap gap-2">
              <Button variant="outline" onClick={() => void openWorkspaceAddress(false, true)}>
                重试链接
              </Button>
              <Button onClick={() => navigateToWorkspace(kbStore.getActiveWorkspace()?.id || null)}>
                返回工作台
              </Button>
            </div>
          </div>
        ) : selectedDocId && selectedNode ? (
          <CollabEditor
            key={selectedDocId}
            docId={selectedDocId}
            token={kbStore.getToken() || undefined}
            title={selectedNode.title || '无标题文稿'}
            currentUser={currentUser}
            currentUserRole={activeWorkspace?.role}
            initialEditMode={selectedDocId === autoEditDocId}
            isFavorite={selectedNode.isFavorite}
            workspaceName={activeWorkspace?.name || 'Noter 工作空间'}
            workspaceId={selectedNode.workspaceId}
            isSidebarOpen={isSidebarOpen}
            isFocusMode={isFocusMode}
            onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
            onToggleFocusMode={() => setIsFocusMode((prev) => !prev)}
            onToggleFavorite={() => handleToggleFavorite(selectedDocId)}
            onTitleChange={(newTitle) => handleRenameDoc(selectedDocId, newTitle)}
            onOpenShare={() => setShareOpen(true)}
            onOpenVersions={(versionId?: string | null, showDiff?: boolean) =>
              setActiveDrawer('versions', { versionId, showDiff })
            }
            onOpenComments={() => toggleDrawer('comments')}
            inspectorDrawer={getInspectorTab(activeDrawer)}
            onInspectorDrawerChange={setActiveDrawer}
            onOpenAudit={() => toggleDrawer('audit')}
            onOpenAttachments={() => toggleDrawer('attachments')}
            onAttachmentsUploaded={(hasStandaloneFiles) => {
              setAttachmentListRevision((revision) => revision + 1);
              if (hasStandaloneFiles) setActiveDrawer('attachments');
            }}
            onOpenSearch={() => setSearchOpen(true)}
            onExport={handleExport}
            onCreateSubpage={() => handleAddDoc(selectedDocId)}
            onDuplicateDoc={() => void handleDuplicateDoc(selectedDocId)}
            commentCount={kbStore.getComments(selectedDocId).filter((c) => !c.isResolved).length}
            onSelectDoc={navigateToDoc}
            onNavigateHome={() => navigateToDoc('')}
            onOpenTemplates={(parentId = null) => setTemplateModalState({ open: true, parentId })}
            onOpenTopology={() => setTopologyOpen(true)}
          />
        ) : (
          <WorkspaceDashboard
            onCreateRootDoc={() => handleAddDoc()}
            onSelectDoc={navigateToDoc}
            onOpenSettings={(tab) => {
              setSettingsTab(tab || 'general');
              setSettingsOpen(true);
            }}
            onOpenSearch={() => setSearchOpen(true)}
            onOpenTemplates={() => setTemplateModalState({ open: true, parentId: null })}
            onOpenTopology={() => setTopologyOpen(true)}
            onOpenTrash={() => setTrashOpen(true)}
            onCreateFromTemplate={(tpl) => void handleCreateFromTemplate(tpl, undefined, null)}
            onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
            isSidebarOpen={isSidebarOpen}
          />
        )}
      </main>

      <SearchModal
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectDoc={navigateToDoc}
        onSelectCrossWorkspaceDoc={(wsId, docId) => void handleSelectCrossWorkspaceDoc(wsId, docId)}
        onNavigateHome={() => navigateToDoc('')}
        onCreateDoc={() => void handleAddDoc(null)}
        onOpenTemplates={() => setTemplateModalState({ open: true, parentId: null })}
        onOpenTopology={() => setTopologyOpen(true)}
        onOpenSettings={() => {
          setSettingsTab('general');
          setSettingsOpen(true);
        }}
      />

      <TemplatePickerModal
        isOpen={templateModalState.open}
        parentTitle={
          templateModalState.parentId
            ? kbStore.findDoc(templateModalState.parentId)?.title || '当前章节'
            : null
        }
        isCreating={isCreatingDoc}
        workspaceId={activeWorkspace?.id}
        currentUserRole={activeWorkspace?.role}
        currentUserId={currentUser.id}
        onClose={() => setTemplateModalState({ open: false, parentId: null })}
        onSelectTemplate={(tpl, customTitle) =>
          void handleCreateFromTemplate(tpl, customTitle, templateModalState.parentId)
        }
      />

      <KnowledgeTopologyModal
        isOpen={topologyOpen}
        initialFocusDocId={selectedDocId || undefined}
        onClose={() => setTopologyOpen(false)}
        onSelectDoc={navigateToDoc}
        onOpenShare={(docId) => {
          setShareTargetDocId(docId);
          setShareOpen(true);
        }}
      />

      <ShareModal
        isOpen={shareOpen}
        docId={resolvedShareDocId}
        docTitle={resolvedShareNode?.title || '当前文档'}
        isLocked={Boolean(resolvedShareNode?.isLocked)}
        onRestrictionChanged={refreshTree}
        onClose={() => {
          setShareOpen(false);
          setShareTargetDocId('');
        }}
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
        isOpen={settingsOpen}
        initialTab={settingsTab}
        activeWorkspace={activeWorkspace}
        onSelectDoc={navigateToDoc}
        onClose={() => setSettingsOpen(false)}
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

      <TrashModal isOpen={trashOpen} onClose={() => setTrashOpen(false)} onRestored={refreshTree} />

      <Dialog open={newWsPromptOpen} onOpenChange={setNewWsPromptOpen}>
        <DialogContent className="max-w-sm p-6">
          <form onSubmit={handleCreateWorkspace} className="space-y-4">
            <DialogTitle className="text-sm font-semibold text-ink">新建团队工作空间</DialogTitle>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-muted">空间名称</label>
              <Input
                type="text"
                required
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="例如：研发工程院知识库"
              />
            </div>
            <div>
              <label className="mb-1 block text-xs font-medium text-ink-muted">
                空间网址标识（英文简称）
              </label>
              <Input
                type="text"
                required
                value={newWsSlug}
                onChange={(e) => setNewWsSlug(e.target.value)}
                placeholder="例如：engineering"
                className="font-mono-tabular"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <Button variant="ghost" onClick={() => setNewWsPromptOpen(false)}>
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
