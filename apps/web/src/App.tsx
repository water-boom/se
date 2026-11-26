import { useState, useEffect, useRef } from 'react';
import { PanelLeftOpen, Focus } from 'lucide-react';
import { CollabEditor, CollabUser } from './components/Editor/CollabEditor';
import { SearchModal } from './components/Modals/SearchModal';
import { ShareModal } from './components/Modals/ShareModal';
import { RightDrawerHost } from './components/Drawers/RightDrawerHost';
import { TrashModal } from './components/Modals/TrashModal';
import { SettingsModal, SettingsTab } from './components/Settings/SettingsModal';
import { WorkspaceDashboard } from './components/Dashboard/WorkspaceDashboard';
import { LeftSidebar } from './components/Sidebar/LeftSidebar';
import {
  kbStore,
  ExtendedDocNode,
} from './services/knowledgeBaseStore';
import { useDrawerStore } from './stores/drawerStore';
import { apiClient, ApiRequestError } from './services/apiClient';
import { downloadDocument, ExportFormat } from './services/downloadDocument';
import { AuthScreen } from './components/AuthScreen';
import { UserProfile, UserRole } from '@syncnote/shared';
import { PublicSharePage } from './components/PublicSharePage';

export default function App() {
  const shareMatch = window.location.pathname.match(/^\/share\/([^/]+)\/?$/);
  if (shareMatch) return <PublicSharePage token={decodeURIComponent(shareMatch[1])} />;
  return <AuthenticatedApp />;
}

function AuthenticatedApp() {
  const [authState, setAuthState] = useState<'checking' | 'login' | 'ready' | 'unavailable'>('checking');
  const [retry, setRetry] = useState(0);

  const authenticate = (user: UserProfile) => {
    kbStore.prepareUser(user.id);
    setAuthState('ready');
  };

  useEffect(() => {
    let active = true;
    apiClient.ensureAuth().then(({ user }) => {
      if (active) authenticate(user);
    }).catch((error) => {
      if (active) setAuthState(error instanceof ApiRequestError && error.status === 401 ? 'login' : 'unavailable');
    });
    return () => { active = false; };
  }, [retry]);

  if (authState === 'checking') return <main className="p-8 text-sm text-gray-500">正在检查登录状态…</main>;
  if (authState === 'unavailable') return (
    <main className="p-8 text-sm">
      无法连接后端服务（PostgreSQL/Redis 未就绪）。{' '}
      <button className="text-[var(--nt-accent)] mr-3 underline" onClick={() => { setAuthState('checking'); setRetry((n) => n + 1); }}>重试连接</button>
      <button
        className="text-white bg-[var(--nt-accent-btn)] hover:bg-[var(--nt-accent-btn-hover)] px-3 py-1.5 rounded-md text-xs font-medium transition-colors"
        onClick={() => authenticate({
          id: 'user-demo',
          username: '体验用户',
          email: 'demo@syncnote.app',
          avatarUrl: '/avatars/blue.svg',
          createdAt: new Date().toISOString(),
        })}
      >
        以本地离线体验模式进入工作台
      </button>
    </main>
  );
  if (authState === 'login') return <AuthScreen onAuthenticated={authenticate} />;
  return <WorkspaceApp onLogout={async () => {
    try {
      await apiClient.logout();
      kbStore.suspendUser();
      setAuthState('login');
    } catch (error) {
      alert(`退出失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  }} />;
}

function WorkspaceApp({ onLogout }: { onLogout: () => void }) {
  const [currentUser, setCurrentUser] = useState<CollabUser>(() => {
    const user = apiClient.getCurrentUser();
    return {
      id: user?.id || 'user-current',
      name: user?.username || 'Alex (我)',
      color: '#B8422C',
      avatar: user?.avatarUrl || '/avatars/slate.svg',
    };
  });
  const searchParams = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
  const initialModal = searchParams?.get('modal');
  const initialTab = searchParams?.get('tab') as SettingsTab | null;
  const initialDocParam = searchParams?.get('docId');
  const initialViewParam = searchParams?.get('view');

  const [treeData, setTreeData] = useState<ExtendedDocNode[]>(() => kbStore.getTree());
  const [selectedDocId, setSelectedDocId] = useState<string>(() => {
    if (initialViewParam === 'dashboard') return '';
    if (initialDocParam) return initialDocParam;
    const list = kbStore.getTree();
    return list[0]?.id || '';
  });

  const [activeWorkspace, setActiveWorkspace] = useState(() => kbStore.getActiveWorkspace());
  const [allWorkspaces, setAllWorkspaces] = useState(() => kbStore.getWorkspaces());
  const [wsDropdownOpen, setWsDropdownOpen] = useState(false);
  const [isCreatingDoc, setIsCreatingDoc] = useState(false);
  const [isCreatingWorkspace, setIsCreatingWorkspace] = useState(false);
  const creatingDocRef = useRef(false);
  const [favorites, setFavorites] = useState<ExtendedDocNode[]>(() => kbStore.getFavorites());
  const [trashCount, setTrashCount] = useState<number>(() => kbStore.getTrash().length);

  // Modern Web Guidance: SPA View Transitions for Document Navigation
  const navigateToDoc = (id: string) => {
    if (typeof window !== 'undefined' && window.innerWidth < 1024) setIsSidebarOpen(false);
    if (typeof document !== 'undefined' && 'startViewTransition' in document) {
      (document as any).startViewTransition(() => {
        setSelectedDocId(id);
      });
    } else {
      setSelectedDocId(id);
    }
  };

  // Modals & mutually exclusive Right Drawer state
  const [searchOpen, setSearchOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(() => initialModal === 'share');
  const { activeDrawer, setActiveDrawer, toggleDrawer, closeDrawer } = useDrawerStore();
  const [selectedTagFilter, setSelectedTagFilter] = useState<string>('');
  const [settingsOpen, setSettingsOpen] = useState(() => initialModal === 'settings');
  const [settingsTab, setSettingsTab] = useState<SettingsTab>(() => initialTab || 'general');
  const [trashOpen, setTrashOpen] = useState(() => initialModal === 'trash');
  const [newWsPromptOpen, setNewWsPromptOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsSlug, setNewWsSlug] = useState('');

  const refreshTree = () => {
    setTreeData([...kbStore.getTree()]);
    setFavorites(kbStore.getFavorites());
    setTrashCount(kbStore.getTrash().length);
  };

  const selectedNode = kbStore.findDoc(selectedDocId);

  // Modern Web Guidance: Keep page title unique and front-loaded
  useEffect(() => {
    if (typeof document === 'undefined') return;
    if (selectedDocId && selectedNode) {
      document.title = `${selectedNode.title || '无标题文稿'} · SyncNote`;
    } else {
      document.title = '工作台概览 · SyncNote';
    }
  }, [selectedDocId, selectedNode?.title]);

  // Initialize store from real backend
  useEffect(() => {
    kbStore.init().then(() => {
      refreshTree();
      const currentWs = kbStore.getActiveWorkspace();
      if (currentWs) setActiveWorkspace(currentWs);
      setAllWorkspaces([...kbStore.getWorkspaces()]);
      const currentTree = kbStore.getTree();

      // Deep linking via query parameters (e.g. ?view=dashboard, ?docId=..., ?modal=settings&tab=audit)
      const params = new URLSearchParams(window.location.search);
      const viewParam = params.get('view');
      const docParam = params.get('docId');
      const modalParam = params.get('modal');
      const tabParam = params.get('tab') as SettingsTab | null;

      if (viewParam === 'dashboard') {
        setSelectedDocId('');
      } else if (docParam) {
        setSelectedDocId(docParam);
      } else if (currentTree.length > 0 && (!selectedDocId || !kbStore.findDoc(selectedDocId))) {
        setSelectedDocId(currentTree[0].id);
      }

      if (modalParam === 'settings') {
        setSettingsOpen(true);
        if (tabParam) setSettingsTab(tabParam);
      } else if (modalParam === 'comments') {
        setActiveDrawer('comments');
      } else if (modalParam === 'version') {
        setActiveDrawer('versions');
      } else if (modalParam === 'audit') {
        setActiveDrawer('audit');
      } else if (modalParam === 'share') {
        setShareOpen(true);
      } else if (modalParam === 'trash') {
        setTrashOpen(true);
      }

      const user = apiClient.getCurrentUser();
      if (user) {
        setCurrentUser({
          id: user.id,
          name: user.username,
          color: '#B8422C',
          avatar: user.avatarUrl || '/avatars/slate.svg',
        });
      }
    });

    const unsubscribe = kbStore.subscribe(() => {
      refreshTree();
      const currentWs = kbStore.getActiveWorkspace();
      if (currentWs) setActiveWorkspace(currentWs);
      setAllWorkspaces([...kbStore.getWorkspaces()]);
    });

    return () => unsubscribe();
  }, []);

  // Global Ctrl+K / Cmd+K search shortcut
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setSearchOpen((prev) => !prev);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const handleSelectWorkspace = async (wsId: string) => {
    await kbStore.setActiveWorkspace(wsId);
    setActiveWorkspace(kbStore.getActiveWorkspace());
    const newTree = kbStore.getTree();
    setTreeData(newTree);
    if (newTree[0]) {
      setSelectedDocId(newTree[0].id);
    }
    setWsDropdownOpen(false);
    refreshTree();
  };

  const handleCreateWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim() || !newWsSlug.trim() || isCreatingWorkspace) return;
    setIsCreatingWorkspace(true);
    try {
      const ws = await kbStore.createWorkspace(newWsName.trim(), newWsSlug.trim());
      setAllWorkspaces([...kbStore.getWorkspaces()]);
      setActiveWorkspace(ws);
      setSelectedDocId(kbStore.getTree()[0]?.id || '');
      setNewWsName('');
      setNewWsSlug('');
      setNewWsPromptOpen(false);
      refreshTree();
    } catch (error) {
      alert(`创建工作空间失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    } finally { setIsCreatingWorkspace(false); }
  };

  const handleAddDoc = async (parentId: string | null = null, isRestricted: boolean = false) => {
    if (creatingDocRef.current) return;
    creatingDocRef.current = true;
    setIsCreatingDoc(true);
    try {
      const doc = await kbStore.createDoc(
        parentId,
        parentId ? '新建子页面' : isRestricted ? '新建私有草稿' : '新建知识库',
        isRestricted,
      );
      if (kbStore.getActiveWorkspace()?.id === doc.workspaceId) {
        refreshTree();
        if (kbStore.findDoc(doc.id)) {
          setSelectedDocId(doc.id);
        } else {
          alert('页面已创建，但目录尚未更新，请刷新页面查看。');
        }
      }
    } catch (error) {
      alert(`创建页面失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    } finally {
      creatingDocRef.current = false;
      setIsCreatingDoc(false);
    }
  };

  const handleToggleRestricted = async (docId: string) => {
    try { await kbStore.toggleRestricted(docId); refreshTree(); }
    catch (error) { alert(`权限设置失败：${error instanceof Error ? error.message : '请稍后重试'}`); }
  };

  const handleRenameDoc = async (docId: string, newTitle: string): Promise<boolean> => {
    try {
      await kbStore.updateTitle(docId, newTitle);
      refreshTree();
      return true;
    } catch (error) {
      alert(`保存标题失败：${error instanceof Error ? error.message : '请稍后重试'}`);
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
    } catch (error) {
      alert(`移动页面失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleDeleteDoc = async (docId: string) => {
    try {
      await kbStore.deleteDoc(docId);
      refreshTree();
      if (!kbStore.findDoc(selectedDocId)) setSelectedDocId(kbStore.getTree()[0]?.id || '');
    } catch (error) {
      alert(`删除页面失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleToggleFavorite = async (docId: string) => {
    try {
      await kbStore.toggleFavorite(docId);
      refreshTree();
    } catch (error) {
      alert(`收藏操作失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleToggleLock = async (docId: string) => {
    const lockState = kbStore.getLockState(docId);
    const myUserId = currentUser.id || 'user-current';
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
      } else {
        await kbStore.acquireLock(docId, myUserId, currentUser.name);
      }
      refreshTree();
    } catch (error) {
      alert(`锁操作失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (!selectedNode) return;
    try {
      await downloadDocument(selectedNode.id, selectedNode.title, format);
    } catch (error) {
      alert(`导出失败：${error instanceof Error ? error.message : '请稍后重试'}`);
    }
  };

  const [isSidebarOpen, setIsSidebarOpen] = useState(() => typeof window === 'undefined' || window.innerWidth >= 1024);
  const [isFocusMode, setIsFocusMode] = useState(false);
  const [sidebarWidth, setSidebarWidth] = useState<number>(() => {
    if (typeof window === 'undefined') return 280;
    const saved = localStorage.getItem('syncnote:sidebar-width');
    if (saved) {
      const parsed = parseInt(saved, 10);
      if (!isNaN(parsed) && parsed >= 220 && parsed <= 460) return parsed;
    }
    return 280;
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
      const newWidth = Math.min(460, Math.max(220, startWidth + deltaX));
      setSidebarWidth(newWidth);
    };

    const handleMouseUp = () => {
      setIsResizingSidebar(false);
      window.removeEventListener('mousemove', handleMouseMove);
      window.removeEventListener('mouseup', handleMouseUp);
      if (typeof window !== 'undefined') {
        localStorage.setItem('syncnote:sidebar-width', String(sidebarWidthRef.current));
      }
    };

    window.addEventListener('mousemove', handleMouseMove);
    window.addEventListener('mouseup', handleMouseUp);
  };

  const handleResetSidebarWidth = () => {
    setSidebarWidth(280);
    if (typeof window !== 'undefined') {
      localStorage.setItem('syncnote:sidebar-width', '280');
    }
  };

  // Keyboard shortcuts (Cmd/Ctrl + \ to toggle sidebar, Cmd/Ctrl + . to toggle Focus Mode, Cmd/Ctrl + K for search)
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
        setSearchOpen(true);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  return (
    <div className="sn-shell flex h-screen w-screen overflow-hidden bg-[var(--nt-canvas)] text-[var(--nt-ink)] select-none">
      {/* Modern Web Guidance: Skip Link for Keyboard & Screen Reader Accessibility */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-1.5 focus:bg-[var(--nt-accent)] focus:text-white focus:rounded focus:shadow-md focus:text-xs focus:font-medium focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[var(--nt-accent)]"
      >
        跳至正文内容 (Skip to main content)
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
          selectedTagFilter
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
          setSelectedDocId('');
          if (window.innerWidth < 1024) setIsSidebarOpen(false);
        }}
        onOpenSearch={() => setSearchOpen(true)}
        onToggleFocusMode={() => setIsFocusMode((prev) => !prev)}
        onSelectTagFilter={setSelectedTagFilter}
        onSelectDoc={navigateToDoc}
        onAddDoc={(parentId) => handleAddDoc(parentId)}
        onMoveDoc={handleMoveDoc}
        onRenameDoc={handleRenameDoc}
        onDeleteDoc={handleDeleteDoc}
        onToggleFavorite={handleToggleFavorite}
        onToggleLock={handleToggleLock}
        onToggleRestricted={handleToggleRestricted}
        onOpenTrash={() => setTrashOpen(true)}
        onLogout={onLogout}
        onSplitterMouseDown={handleSplitterMouseDown}
        onResetSidebarWidth={handleResetSidebarWidth}
      />

      {!isSidebarOpen && !isFocusMode && !selectedDocId && (
        <button
          type="button"
          onClick={() => setIsSidebarOpen(true)}
          className="sn-sidebar-reopen fixed top-2.5 left-3 z-40 px-2 py-1.5 rounded-md bg-[var(--nt-canvas)]/95 hover:bg-[var(--nt-hover)] text-[var(--nt-muted)] hover:text-[var(--nt-ink)] transition-all shadow-xs border border-[var(--nt-line)] flex items-center gap-1.5 text-xs font-medium group select-none backdrop-blur-xs"
          title="展开侧边栏 (Ctrl+\)"
        >
          <PanelLeftOpen size={15} />
          <span className="hidden sm:inline text-[11px]">展开侧边栏</span>
        </button>
      )}

      {isFocusMode && (
        <button
          type="button"
          onClick={() => setIsFocusMode(false)}
          className="fixed bottom-4 right-5 z-50 px-3 py-1.5 rounded-full bg-[var(--nt-canvas)]/92 hover:bg-[var(--nt-hover)] text-[var(--nt-muted)] hover:text-[var(--nt-ink)] border border-[var(--nt-line)] shadow-md backdrop-blur-md flex items-center gap-1.5 text-xs font-medium transition-colors"
          title="退出专注写作模式 (Ctrl+.)"
        >
          <Focus size={13} className="text-[var(--nt-accent)]" />
          <span>退出专注模式</span>
          <span className="kbd-key">Ctrl .</span>
        </button>
      )}

      {/* Main Document Content Area */}
      <main id="main-content" tabIndex={-1} className="flex-1 flex flex-col h-full overflow-hidden bg-[var(--nt-canvas)] relative outline-none">
        {selectedDocId && selectedNode ? (
          <CollabEditor
            key={selectedDocId}
            docId={selectedDocId}
            token={kbStore.getToken() || undefined}
            title={selectedNode.title || '无标题文稿'}
            currentUser={currentUser}
            currentUserRole={activeWorkspace?.role}
            isFavorite={selectedNode.isFavorite}
            workspaceName={activeWorkspace?.name || 'SyncNote 工作空间'}
            isSidebarOpen={isSidebarOpen}
            isFocusMode={isFocusMode}
            onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
            onToggleFocusMode={() => setIsFocusMode((prev) => !prev)}
            onToggleFavorite={() => handleToggleFavorite(selectedDocId)}
            onTitleChange={(newTitle) => handleRenameDoc(selectedDocId, newTitle)}
            onOpenShare={() => setShareOpen(true)}
            onOpenVersions={() => toggleDrawer('versions')}
            onOpenComments={() => toggleDrawer('comments')}
            onOpenAudit={() => toggleDrawer('audit')}
            onOpenAttachments={() => toggleDrawer('attachments')}
            onOpenSearch={() => setSearchOpen(true)}
            onExport={handleExport}
            commentCount={kbStore.getComments(selectedDocId).filter((c) => !c.isResolved).length}
            onSelectDoc={navigateToDoc}
            onNavigateHome={() => navigateToDoc('')}
          />
        ) : (
          <WorkspaceDashboard
            onSelectDoc={navigateToDoc}
            onOpenSettings={(tab) => {
              setSettingsTab(tab || 'general');
              setSettingsOpen(true);
            }}
            onOpenSearch={() => setSearchOpen(true)}
            onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
            isSidebarOpen={isSidebarOpen}
          />
        )}
      </main>

      {/* All Modal Dialogs */}
      <SearchModal
        isOpen={searchOpen}
        onClose={() => setSearchOpen(false)}
        onSelectDoc={navigateToDoc}
      />

      <ShareModal
        isOpen={shareOpen}
        docId={selectedDocId}
        docTitle={selectedNode?.title || '当前文档'}
        onClose={() => setShareOpen(false)}
      />

      <RightDrawerHost
        activeDrawer={activeDrawer}
        docId={selectedDocId}
        docTitle={selectedNode?.title || '当前文档'}
        canViewHistory={activeWorkspace?.role !== UserRole.VIEWER}
        canEdit={activeWorkspace?.role !== UserRole.VIEWER}
        isLocked={Boolean(selectedNode?.isLocked)}
        onClose={closeDrawer}
        onVersionRestored={refreshTree}
      />

      <SettingsModal
        isOpen={settingsOpen}
        initialTab={settingsTab}
        activeWorkspace={activeWorkspace}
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
          if (newTree.length > 0) {
            setSelectedDocId(newTree[0].id);
          } else {
            setSelectedDocId('');
          }
          refreshTree();
        }}
      />

      <TrashModal
        isOpen={trashOpen}
        onClose={() => setTrashOpen(false)}
        onRestored={refreshTree}
      />

      {/* Create Workspace Modal */}
      {newWsPromptOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs animate-in fade-in duration-150">
          <form
            onSubmit={handleCreateWorkspace}
            className="nt-popover w-full max-w-sm p-6 space-y-4"
          >
            <h3 className="text-sm font-semibold text-[var(--nt-ink)]">新建团队工作空间</h3>
            <div>
              <label className="block text-xs font-medium text-[var(--nt-muted)] mb-1">空间名称</label>
              <input
                type="text"
                required
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="例如：市场运营知识库"
                className="nt-input w-full px-3 py-1.5 text-xs"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[var(--nt-muted)] mb-1">空间网址标识 (英文简称，用于链接)</label>
              <input
                type="text"
                required
                value={newWsSlug}
                onChange={(e) => setNewWsSlug(e.target.value)}
                placeholder="例如：marketing 或 team"
                className="nt-input w-full px-3 py-1.5 text-xs font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewWsPromptOpen(false)}
                className="px-3 py-1.5 text-xs text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)] rounded-md transition-colors duration-150"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={isCreatingWorkspace}
                className="px-4 py-1.5 bg-[var(--nt-accent-btn)] hover:bg-[var(--nt-accent-btn-hover)] text-white rounded-md text-xs font-medium disabled:opacity-40 transition-colors duration-150"
              >
                {isCreatingWorkspace ? '创建中…' : '确认创建'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
