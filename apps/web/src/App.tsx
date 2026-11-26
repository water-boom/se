import { useState, useEffect, useRef } from 'react';
import {
  Plus,
  Search,
  Settings,
  Star,
  Trash2,
  Users,
  ChevronDown,
  Check,
  FolderPlus,
  FileText,
  PanelLeftOpen,
  PanelLeftClose,
  LayoutDashboard,
} from 'lucide-react';
import { DirectoryTree } from './components/Tree/DirectoryTree';
import { CollabEditor, CollabUser } from './components/Editor/CollabEditor';
import { SearchModal } from './components/Modals/SearchModal';
import { ShareModal } from './components/Modals/ShareModal';
import { VersionDrawer } from './components/Modals/VersionDrawer';
import { CommentsDrawer } from './components/Modals/CommentsDrawer';
import { TrashModal } from './components/Modals/TrashModal';
import { SettingsModal, SettingsTab } from './components/Settings/SettingsModal';
import { WorkspaceDashboard } from './components/Dashboard/WorkspaceDashboard';
import {
  kbStore,
  ExtendedDocNode,
} from './services/knowledgeBaseStore';
import { apiClient } from './services/apiClient';
import { downloadDocument, ExportFormat } from './services/downloadDocument';
import { AuthScreen } from './components/AuthScreen';
import { ApiRequestError } from './services/apiClient';
import { UserProfile } from '@syncnote/shared';
import { PublicSharePage } from './components/PublicSharePage';
import { BrandMark } from './components/BrandMark';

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
      <button className="text-blue-600 mr-3 underline" onClick={() => { setAuthState('checking'); setRetry((n) => n + 1); }}>重试连接</button>
      <button
        className="text-white bg-[#287d67] px-3 py-1.5 rounded text-xs font-medium hover:bg-blue-600 transition-colors"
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
      color: '#2563eb',
      avatar: user?.avatarUrl || '/avatars/blue.svg',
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

  // Modals visibility state
  const [searchOpen, setSearchOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(() => initialModal === 'share');
  const [versionsOpen, setVersionsOpen] = useState(() => initialModal === 'version');
  const [commentsOpen, setCommentsOpen] = useState(() => initialModal === 'comments');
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
      document.title = `${selectedNode.title || '无标题文档'} · SyncNote`;
    } else {
      document.title = '工作空间概览 · SyncNote';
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
        setCommentsOpen(true);
      } else if (modalParam === 'version') {
        setVersionsOpen(true);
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
          color: '#2563eb',
          avatar: user.avatarUrl || '/avatars/blue.svg',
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
    try {
      if (isLockedByMe) {
        await kbStore.unlock(docId, myUserId);
      } else if (!lockState.isLocked) {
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

  // Keyboard shortcuts (Cmd/Ctrl + \ to toggle sidebar, Cmd/Ctrl + K for search)
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key === '\\') {
        e.preventDefault();
        setIsSidebarOpen((prev) => !prev);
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
    <div className="sn-shell flex h-screen w-screen overflow-hidden bg-white text-[#263c35] select-none">
      {/* Modern Web Guidance: Skip Link for Keyboard & Screen Reader Accessibility */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:px-3 focus:py-1.5 focus:bg-[#287d67] focus:text-white focus:rounded focus:shadow-md focus:text-xs focus:font-medium focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-[#287d67]"
      >
        跳至正文内容 (Skip to main content)
      </a>

      {/* Left Sidebar (Notion Paper #f2f5f0) */}
      {isSidebarOpen && <button className="sn-sidebar-backdrop" aria-label="关闭侧边栏" onClick={() => setIsSidebarOpen(false)} />}
      <aside
        aria-hidden={!isSidebarOpen}
        {...(!isSidebarOpen ? { inert: '' } : {})}
        style={{
          width: isSidebarOpen ? `${sidebarWidth}px` : 0,
        }}
        className={`sn-sidebar relative ${
          isResizingSidebar ? 'transition-none select-none' : 'transition-[width] duration-200 ease-in-out'
        } bg-[#f2f5f0] flex flex-col justify-between overflow-hidden flex-shrink-0 z-30 ${
          isSidebarOpen ? 'border-r border-[#dfe7e0]' : 'border-r-0'
        }`}
      >
        <div
          style={{ width: `${sidebarWidth}px` }}
          className="sn-sidebar-inner h-full flex flex-col justify-between min-h-0 select-none"
        >
          <div className="flex flex-col min-h-0 flex-1">
            <button className="sn-sidebar-brand" onClick={() => { setSelectedDocId(''); if (window.innerWidth < 1024) setIsSidebarOpen(false); }} aria-label="SyncNote 空间主页">
              <BrandMark /><span>SyncNote<span className="sn-brand-caption">团队知识工作空间</span></span><span className="sn-brand-dot" />
            </button>
            {/* Workspace Switcher Header */}
            <div className="sn-workspace-switcher relative border-b border-[#dfe7e0]">
              <div className="flex items-center justify-between px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => setWsDropdownOpen((prev) => !prev)}
                  className="flex items-center gap-2 px-1.5 py-1 -ml-1 rounded hover:bg-[#e5eee7] transition-colors duration-150 flex-1 min-w-0 text-left"
                >
                  <div className="w-5 h-5 rounded bg-[#263c35] flex items-center justify-center text-white text-[11px] font-bold flex-shrink-0">
                    {activeWorkspace?.icon || 'SN'}
                  </div>
                  <div className="truncate min-w-0">
                    <div className="text-xs font-semibold text-[#263c35] truncate flex items-center gap-1">
                      <span>{activeWorkspace?.name || 'SyncNote 团队空间'}</span>
                      <ChevronDown size={11} className="text-[#9aa59d]" />
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => handleAddDoc(null)}
                    disabled={isCreatingDoc}
                    className="p-1 hover:bg-[#e5eee7] rounded text-[#748079] hover:text-[#263c35] disabled:opacity-40 transition-colors duration-150"
                    title="新建根页面"
                  >
                    <Plus size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsSidebarOpen(false)}
                    className="p-1 hover:bg-[#e5eee7] rounded text-[#748079] hover:text-[#263c35] transition-colors duration-150"
                    title="收起侧边栏 (Ctrl+\)"
                  >
                    <PanelLeftClose size={15} />
                  </button>
                </div>
              </div>

            {/* Workspace Dropdown Menu */}
            {wsDropdownOpen && (
              <div className="absolute left-2 right-2 top-full mt-1.5 bg-white/95 backdrop-blur-md border border-[#e2e8e1] rounded-xl shadow-[0_12px_36px_-6px_rgba(28,63,45,0.18)] py-1.5 z-40 text-xs text-[#203d32] animate-in fade-in zoom-in-95 duration-100">
                <div className="px-3 py-1 text-[11px] font-semibold text-[#78867d] uppercase tracking-wider">
                  切换工作空间
                </div>
                {allWorkspaces.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => handleSelectWorkspace(ws.id)}
                    className="w-full px-3 py-2 text-left flex items-center justify-between hover:bg-[#e6f0e8] hover:text-[#195a47] transition-colors duration-150"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span>{ws.icon || '📁'}</span>
                      <span className="truncate">{ws.name}</span>
                    </div>
                    {ws.id === activeWorkspace?.id && <Check size={14} className="text-[#287d67] flex-shrink-0" />}
                  </button>
                ))}

                <div className="my-1.5 border-t border-[#e2e8e1]" />

                <button
                  type="button"
                  onClick={() => {
                    setWsDropdownOpen(false);
                    setNewWsPromptOpen(true);
                  }}
                  className="w-full px-3 py-2 text-left text-[#195a47] hover:bg-[#e6f0e8] flex items-center gap-2 font-medium transition-colors duration-150"
                >
                  <FolderPlus size={14} />
                  <span>新建工作空间</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setWsDropdownOpen(false);
                    setSettingsTab('members');
                    setSettingsOpen(true);
                  }}
                  className="w-full px-3 py-2 text-left text-[#203d32] hover:bg-[#e6f0e8] hover:text-[#195a47] flex items-center gap-2 transition-colors duration-150"
                >
                  <Users size={14} className="text-[#78867d]" />
                  <span>成员与权限设置</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setWsDropdownOpen(false);
                    setSettingsTab('general');
                    setSettingsOpen(true);
                  }}
                  className="w-full px-3 py-2 text-left text-[#203d32] hover:bg-[#e6f0e8] hover:text-[#195a47] flex items-center gap-2 transition-colors duration-150"
                >
                  <Settings size={14} className="text-[#78867d]" />
                  <span>工作空间属性设置</span>
                </button>
              </div>
            )}
          </div>

          {/* Quick Home & Search Entries */}
          <div className="sn-sidebar-shortcuts px-3 pt-2 pb-1 space-y-1">
            <button
              type="button"
              onClick={() => { setSelectedDocId(''); if (window.innerWidth < 1024) setIsSidebarOpen(false); }}
              className={`sn-home-link ${!selectedDocId ? 'is-active' : ''} w-full flex items-center gap-2 px-2.5 py-1.5 text-xs rounded transition-colors duration-150 ${
                !selectedDocId
                  ? 'bg-[#e5eee7] text-[#263c35] font-semibold'
                  : 'text-[#263c35] hover:bg-[#e5eee7]'
              }`}
            >
              <LayoutDashboard size={14} className={!selectedDocId ? 'text-[#287d67]' : 'text-[#748079]'} />
              <span>空间主页</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="sn-sidebar-search w-full flex items-center justify-between px-2.5 py-1.5 text-xs text-[#748079] bg-transparent hover:bg-[#e5eee7] border border-[#dfe7e0] rounded hover:text-[#263c35] transition-colors duration-150"
            >
              <div className="flex items-center gap-2 truncate">
                <Search size={13} className="text-[#9aa59d]" />
                <span>搜索知识库</span>
              </div>
              <kbd className="px-1.5 py-0.2 text-[10px] bg-white text-[#748079] rounded border border-[#dfe7e0] font-mono shadow-none">
                Ctrl K
              </kbd>
            </button>
          </div>

          {/* Favorites Partition */}
          {favorites.length > 0 && (
            <div className="px-2 pt-2 pb-1">
              <div className="text-[10px] font-semibold text-[#748079] uppercase tracking-wider px-2 py-1 flex items-center gap-1">
                <Star size={10} className="text-amber-500 fill-amber-500" />
                <span>收藏夹 ({favorites.length})</span>
              </div>
              <div className="space-y-0.5">
                {favorites.map((fav) => (
                  <button
                    key={fav.id}
                    type="button"
                    onClick={() => navigateToDoc(fav.id)}
                    className={`w-full text-left px-2 py-1 text-xs rounded flex items-center gap-1.5 truncate transition-colors duration-150 ${
                      selectedDocId === fav.id
                        ? 'bg-[#e5eee7] text-[#263c35] font-medium'
                        : 'text-[#748079] hover:bg-[#e5eee7] hover:text-[#263c35]'
                    }`}
                  >
                    {fav.icon ? (
                      <span className="text-xs leading-none select-none flex-shrink-0">{fav.icon}</span>
                    ) : (
                      <FileText size={13} className="text-amber-500 flex-shrink-0" />
                    )}
                    <span className="truncate">{fav.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Directory Tree Partition */}
          <div className="flex-1 overflow-y-auto px-2 min-h-0 pt-1">
            <DirectoryTree
              nodes={treeData}
              selectedDocId={selectedDocId}
              currentUserId={currentUser.id}
              tags={kbStore.getTags()}
              onSelectDoc={navigateToDoc}
              onAddDoc={handleAddDoc}
              isCreatingDoc={isCreatingDoc}
              onMoveDoc={handleMoveDoc}
              onRenameDoc={handleRenameDoc}
              onDeleteDoc={handleDeleteDoc}
              onToggleFavorite={handleToggleFavorite}
              onToggleLock={handleToggleLock}
              onToggleRestricted={handleToggleRestricted}
            />
          </div>
        </div>

        {/* Footer Area: Trash & Profile */}
        <div className="p-2 border-t border-[#e2e8e1] bg-[#f7f9f5] space-y-1">
          {/* Trash Can Entry with Orphan Rescue */}
          <button
            type="button"
            onClick={() => setTrashOpen(true)}
            className="w-full px-2.5 py-1.5 text-xs text-[#78867d] hover:bg-[#e6f0e8] hover:text-[#203d32] rounded-md flex items-center justify-between transition-colors duration-150"
          >
            <div className="flex items-center gap-2">
              <Trash2 size={13} className="text-[#78867d]" />
              <span>回收站</span>
            </div>
            {trashCount > 0 && (
              <span className="px-1.5 py-0.5 bg-[#e6f0e8] text-[#195a47] font-semibold rounded font-mono text-[11px]">
                {trashCount}
              </span>
            )}
          </button>

          {/* User Profile Footer */}
          <div className="sn-sidebar-profile p-2 flex items-center justify-between text-xs text-[#78867d] border-t border-[#e2e8e1] pt-2">
            <button
              type="button"
              onClick={() => {
                setSettingsTab('profile');
                setSettingsOpen(true);
              }}
              className="flex items-center gap-2 min-w-0 hover:bg-[#e6f0e8] rounded-md px-1.5 py-1 transition-colors duration-150 text-left cursor-pointer"
              title="个人中心与账号设置"
            >
              <img
                src={currentUser.avatar}
                alt={currentUser.name}
                className="w-5 h-5 rounded-full object-cover flex-shrink-0 border border-[#e2e8e1]"
              />
              <span className="truncate font-medium text-[#203d32]">{currentUser.name}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSettingsTab('general');
                setSettingsOpen(true);
              }}
              className="p-1 hover:bg-[#e6f0e8] rounded-md text-[#78867d] hover:text-[#203d32] transition-colors duration-150"
              title="系统与空间设置中心"
            >
              <Settings size={13} />
            </button>
            <button type="button" onClick={onLogout} className="text-xs text-[#78867d] hover:text-[#203d32]" title="退出当前账号">退出</button>
          </div>
        </div>
        </div>

        {/* Elastic Resizable Splitter Handle */}
        {isSidebarOpen && (
          <div
            onMouseDown={handleSplitterMouseDown}
            onDoubleClick={handleResetSidebarWidth}
            title="拖动调整侧栏宽度 (220px~460px)，双击重置为 280px"
            className={`absolute right-0 top-0 bottom-0 w-2 cursor-col-resize z-40 group flex items-center justify-center transition-colors ${
              isResizingSidebar ? 'bg-[#287d67]/20' : 'hover:bg-[#287d67]/15'
            }`}
          >
            <div
              className={`w-[2px] h-full transition-colors ${
                isResizingSidebar ? 'bg-[#287d67]' : 'group-hover:bg-[#287d67]/60'
              }`}
            />
            {isResizingSidebar && (
              <div className="fixed left-1/2 top-4 -translate-x-1/2 bg-[#203d32] text-white text-[11px] font-mono px-2.5 py-1 rounded-md shadow-lg pointer-events-none z-50">
                侧栏宽度: {sidebarWidth}px
              </div>
            )}
          </div>
        )}
      </aside>

      {/* Floating Reopen Sidebar Button (Visible whenever sidebar is closed, ensuring sidebar NEVER disappears) */}
      {!isSidebarOpen && (
        <button
          type="button"
          onClick={() => setIsSidebarOpen(true)}
          className="sn-sidebar-reopen fixed top-2 left-3 z-40 px-2 py-1.5 rounded-md bg-white/95 hover:bg-[#efefed] text-[#748079] hover:text-[#263c35] transition-all shadow-xs border border-[rgba(55,53,47,0.14)] flex items-center gap-1.5 text-xs font-medium group select-none backdrop-blur-xs"
          title="展开侧边栏 (Ctrl+\)"
        >
          <PanelLeftOpen size={15} className="text-[#748079] group-hover:text-[#263c35]" />
          <span className="hidden sm:inline text-[11px] text-[#748079] group-hover:text-[#263c35]">展开侧边栏</span>
        </button>
      )}

      {/* Main Document Content Area (Notion White Canvas) */}
      <main id="main-content" tabIndex={-1} className="flex-1 flex flex-col h-full overflow-hidden bg-white relative outline-none">
        {selectedDocId && selectedNode ? (
          <CollabEditor
            key={selectedDocId}
            docId={selectedDocId}
            token={kbStore.getToken() || undefined}
            title={selectedNode.title || 'SyncNote'}
            currentUser={currentUser}
            isFavorite={selectedNode.isFavorite}
            workspaceName={activeWorkspace?.name || 'SyncNote 团队空间'}
            isSidebarOpen={isSidebarOpen}
            onToggleSidebar={() => setIsSidebarOpen((prev) => !prev)}
            onToggleFavorite={() => handleToggleFavorite(selectedDocId)}
            onTitleChange={(newTitle) => handleRenameDoc(selectedDocId, newTitle)}
            onOpenShare={() => setShareOpen(true)}
            onOpenVersions={() => setVersionsOpen(true)}
            onOpenComments={() => setCommentsOpen(true)}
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

      <VersionDrawer
        isOpen={versionsOpen}
        docId={selectedDocId}
        docTitle={selectedNode?.title || '当前文档'}
        onClose={() => setVersionsOpen(false)}
        onVersionRestored={refreshTree}
      />

      <CommentsDrawer
        isOpen={commentsOpen}
        docId={selectedDocId}
        docTitle={selectedNode?.title || '当前文档'}
        onClose={() => setCommentsOpen(false)}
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
            color: '#2563eb',
            avatar: user.avatarUrl || '/avatars/blue.svg',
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
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-xs animate-in fade-in duration-150">
          <form
            onSubmit={handleCreateWorkspace}
            className="w-full max-w-sm bg-white rounded border border-[#dfe7e0] shadow-[0_8px_24px_rgba(15,15,15,0.12)] p-6 space-y-4"
          >
            <h3 className="text-sm font-semibold text-[#263c35]">新建团队工作空间</h3>
            <div>
              <label className="block text-xs font-medium text-[#748079] mb-1">空间名称</label>
              <input
                type="text"
                required
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="例如：市场运营知识库"
                className="w-full px-3 py-1.5 text-xs bg-white border border-[#dfe7e0] rounded outline-none focus:border-[#287d67] text-[#263c35]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#748079] mb-1">空间网址标识 (英文简称，用于链接)</label>
              <input
                type="text"
                required
                value={newWsSlug}
                onChange={(e) => setNewWsSlug(e.target.value)}
                placeholder="例如：marketing 或 team"
                className="w-full px-3 py-1.5 text-xs bg-white border border-[#dfe7e0] rounded outline-none focus:border-[#287d67] font-mono text-[#263c35]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewWsPromptOpen(false)}
                className="px-3 py-1.5 text-xs text-[#748079] hover:bg-[#e5eee7] hover:text-[#263c35] rounded transition-colors duration-150"
              >
                取消
              </button>
              <button
                type="submit"
                disabled={isCreatingWorkspace}
                className="px-4 py-1.5 bg-[#287d67] text-white rounded text-xs font-medium hover:bg-[#1e6754] disabled:opacity-40 transition-colors duration-150"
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
