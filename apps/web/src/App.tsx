import { useState, useEffect } from 'react';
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

export default function App() {
  const [currentUser, setCurrentUser] = useState<CollabUser>(() => {
    const user = apiClient.getCurrentUser();
    return {
      id: user?.id || 'user-current',
      name: user?.username || 'Alex (我)',
      color: '#2563eb',
      avatar: user?.avatarUrl || 'https://api.dicebear.com/7.x/avataaars/svg?seed=alex',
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
  const [favorites, setFavorites] = useState<ExtendedDocNode[]>(() => kbStore.getFavorites());
  const [trashCount, setTrashCount] = useState<number>(() => kbStore.getTrash().length);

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
          avatar: user.avatarUrl || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.username}`,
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

  const handleSelectWorkspace = (wsId: string) => {
    kbStore.setActiveWorkspace(wsId);
    setActiveWorkspace(kbStore.getActiveWorkspace());
    const newTree = kbStore.getTree();
    setTreeData(newTree);
    if (newTree[0]) {
      setSelectedDocId(newTree[0].id);
    }
    setWsDropdownOpen(false);
    refreshTree();
  };

  const handleCreateWorkspace = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newWsName.trim() || !newWsSlug.trim()) return;
    const ws = kbStore.createWorkspace(newWsName, newWsSlug);
    setAllWorkspaces([...kbStore.getWorkspaces()]);
    setActiveWorkspace(ws);
    setNewWsName('');
    setNewWsSlug('');
    setNewWsPromptOpen(false);
    refreshTree();
  };

  const handleAddDoc = (parentId: string | null = null, isRestricted: boolean = false) => {
    const doc = kbStore.createDoc(
      parentId,
      parentId ? '新建子页面' : isRestricted ? '新建私有草稿' : '新建知识库',
      isRestricted
    );
    refreshTree();
    setSelectedDocId(doc.id);
  };

  const handleToggleRestricted = (docId: string) => {
    kbStore.toggleRestricted(docId);
    refreshTree();
  };

  const handleRenameDoc = (docId: string, newTitle: string) => {
    kbStore.updateTitle(docId, newTitle);
    refreshTree();
  };

  const handleMoveDoc = (docId: string, targetParentId: string | null) => {
    kbStore.moveDoc(docId, targetParentId);
    refreshTree();
  };

  const handleDeleteDoc = (docId: string) => {
    kbStore.deleteDoc(docId);
    refreshTree();
    const remaining = kbStore.getTree();
    if (remaining.length > 0) {
      setSelectedDocId(remaining[0].id);
    }
  };

  const handleToggleFavorite = (docId: string) => {
    kbStore.toggleFavorite(docId);
    refreshTree();
  };

  const handleToggleLock = (docId: string) => {
    const lockState = kbStore.getLockState(docId);
    const myUserId = currentUser.id || 'user-current';
    const isLockedByMe =
      lockState.isLocked &&
      (lockState.lockedBy === myUserId ||
        lockState.lockedBy === 'user-current' ||
        (apiClient.getCurrentUser()?.id && lockState.lockedBy === apiClient.getCurrentUser()?.id));
    if (isLockedByMe) {
      kbStore.unlock(docId, myUserId);
    } else if (!lockState.isLocked) {
      kbStore.acquireLock(docId, myUserId, currentUser.name);
    }
    refreshTree();
  };

  const handleExport = async (format: 'markdown' | 'html' | 'pdf' | 'docx') => {
    if (!selectedNode) return;
    const filename = `${selectedNode.title || 'SyncNote文档'}.${format === 'markdown' ? 'md' : format}`;
    try {
      const blob = await apiClient.exportDoc(selectedNode.id, format);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    } catch {
      let content = selectedNode.contentMd || `# ${selectedNode.title}\n\n`;
      if (format === 'html') {
        content = `<!doctype html><html><head><meta charset="utf-8"><title>${selectedNode.title}</title><style>body{font-family:sans-serif;max-width:800px;margin:40px auto;padding:0 20px;line-height:1.6;color:#1f2937}h1{border-bottom:1px solid #e5e7eb;padding-bottom:10px}</style></head><body><h1>${selectedNode.title}</h1><div>${content.replace(/\n/g, '<br/>')}</div></body></html>`;
      }
      const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = filename;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
    }
  };

  const [isSidebarOpen, setIsSidebarOpen] = useState(true);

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
    <div className="flex h-screen w-screen overflow-hidden bg-white text-[#37352f] select-none">
      {/* Left Sidebar (Notion Paper #f7f6f3) */}
      <aside
        className={`relative transition-[width] duration-200 ease-in-out bg-[#f7f6f3] flex flex-col justify-between overflow-hidden flex-shrink-0 z-30 ${
          isSidebarOpen ? 'w-60 border-r border-[#e9e7e4]' : 'w-0 border-r-0'
        }`}
      >
        <div className="w-60 h-full flex flex-col justify-between min-h-0 select-none">
          <div className="flex flex-col min-h-0 flex-1">
            {/* Workspace Switcher Header */}
            <div className="relative border-b border-[#e9e7e4]">
              <div className="flex items-center justify-between px-3 py-2.5">
                <button
                  type="button"
                  onClick={() => setWsDropdownOpen((prev) => !prev)}
                  className="flex items-center gap-2 px-1.5 py-1 -ml-1 rounded hover:bg-[#efedea] transition-colors duration-150 flex-1 min-w-0 text-left"
                >
                  <div className="w-5 h-5 rounded bg-[#37352f] flex items-center justify-center text-white text-[11px] font-bold flex-shrink-0">
                    {activeWorkspace?.icon || 'SN'}
                  </div>
                  <div className="truncate min-w-0">
                    <div className="text-xs font-semibold text-[#37352f] truncate flex items-center gap-1">
                      <span>{activeWorkspace?.name || 'SyncNote 团队空间'}</span>
                      <ChevronDown size={11} className="text-[#9b9a97]" />
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => handleAddDoc(null)}
                    className="p-1 hover:bg-[#efedea] rounded text-[#787774] hover:text-[#37352f] transition-colors duration-150"
                    title="新建根页面"
                  >
                    <Plus size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={() => setIsSidebarOpen(false)}
                    className="p-1 hover:bg-[#efedea] rounded text-[#787774] hover:text-[#37352f] transition-colors duration-150"
                    title="收起侧边栏 (Ctrl+\)"
                  >
                    <PanelLeftClose size={15} />
                  </button>
                </div>
              </div>

            {/* Workspace Dropdown Menu */}
            {wsDropdownOpen && (
              <div className="absolute left-2 right-2 top-full mt-1 bg-white border border-[#e9e7e4] rounded shadow-[0_8px_24px_rgba(15,15,15,0.12)] py-1 z-40 text-xs text-[#37352f]">
                <div className="px-3 py-1 text-[10px] font-semibold text-[#787774] uppercase tracking-wider">
                  切换工作空间
                </div>
                {allWorkspaces.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => handleSelectWorkspace(ws.id)}
                    className="w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-[#efedea] transition-colors duration-150"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span>{ws.icon || '📁'}</span>
                      <span className="truncate">{ws.name}</span>
                    </div>
                    {ws.id === activeWorkspace?.id && <Check size={14} className="text-[#2383e2] flex-shrink-0" />}
                  </button>
                ))}

                <div className="my-1 border-t border-[#e9e7e4]" />

                <button
                  type="button"
                  onClick={() => {
                    setWsDropdownOpen(false);
                    setNewWsPromptOpen(true);
                  }}
                  className="w-full px-3 py-1.5 text-left text-[#2383e2] hover:bg-[#efedea] flex items-center gap-2 font-medium transition-colors duration-150"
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
                  className="w-full px-3 py-1.5 text-left text-[#37352f] hover:bg-[#efedea] flex items-center gap-2 transition-colors duration-150"
                >
                  <Users size={14} className="text-[#787774]" />
                  <span>管理空间成员 (RBAC)</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setWsDropdownOpen(false);
                    setSettingsTab('general');
                    setSettingsOpen(true);
                  }}
                  className="w-full px-3 py-1.5 text-left text-[#37352f] hover:bg-[#efedea] flex items-center gap-2 transition-colors duration-150"
                >
                  <Settings size={14} className="text-[#787774]" />
                  <span>工作空间属性设置</span>
                </button>
              </div>
            )}
          </div>

          {/* Quick Home & Search Entries */}
          <div className="px-3 pt-2 pb-1 space-y-1">
            <button
              type="button"
              onClick={() => setSelectedDocId('')}
              className={`w-full flex items-center gap-2 px-2.5 py-1.5 text-xs rounded transition-colors duration-150 ${
                !selectedDocId
                  ? 'bg-[#efedea] text-[#37352f] font-semibold'
                  : 'text-[#37352f] hover:bg-[#efedea]'
              }`}
            >
              <LayoutDashboard size={14} className={!selectedDocId ? 'text-[#2383e2]' : 'text-[#787774]'} />
              <span>空间主页</span>
            </button>

            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs text-[#787774] bg-transparent hover:bg-[#efedea] border border-[#e9e7e4] rounded hover:text-[#37352f] transition-colors duration-150"
            >
              <div className="flex items-center gap-2 truncate">
                <Search size={13} className="text-[#9b9a97]" />
                <span>搜索知识库</span>
              </div>
              <kbd className="px-1.5 py-0.2 text-[10px] bg-white text-[#787774] rounded border border-[#e9e7e4] font-mono shadow-none">
                Ctrl K
              </kbd>
            </button>
          </div>

          {/* Favorites Partition */}
          {favorites.length > 0 && (
            <div className="px-2 pt-2 pb-1">
              <div className="text-[10px] font-semibold text-[#787774] uppercase tracking-wider px-2 py-1 flex items-center gap-1">
                <Star size={10} className="text-amber-500 fill-amber-500" />
                <span>收藏夹 ({favorites.length})</span>
              </div>
              <div className="space-y-0.5">
                {favorites.map((fav) => (
                  <button
                    key={fav.id}
                    type="button"
                    onClick={() => setSelectedDocId(fav.id)}
                    className={`w-full text-left px-2 py-1 text-xs rounded flex items-center gap-1.5 truncate transition-colors duration-150 ${
                      selectedDocId === fav.id
                        ? 'bg-[#efedea] text-[#37352f] font-medium'
                        : 'text-[#787774] hover:bg-[#efedea] hover:text-[#37352f]'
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
              onSelectDoc={setSelectedDocId}
              onAddDoc={handleAddDoc}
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
        <div className="p-2 border-t border-[#e9e7e4] bg-[#f7f6f3] space-y-1">
          {/* Trash Can Entry with Orphan Rescue */}
          <button
            type="button"
            onClick={() => setTrashOpen(true)}
            className="w-full px-2.5 py-1.5 text-xs text-[#787774] hover:bg-[#efedea] hover:text-[#37352f] rounded flex items-center justify-between transition-colors duration-150"
          >
            <div className="flex items-center gap-2">
              <Trash2 size={13} className="text-[#9b9a97]" />
              <span>回收站</span>
            </div>
            {trashCount > 0 && (
              <span className="px-1.5 py-0.2 bg-[#efedea] text-[#787774] font-medium rounded font-mono text-[10px]">
                {trashCount}
              </span>
            )}
          </button>

          {/* User Profile Footer */}
          <div className="p-2 flex items-center justify-between text-xs text-[#787774] border-t border-[#e9e7e4] pt-2">
            <button
              type="button"
              onClick={() => {
                setSettingsTab('profile');
                setSettingsOpen(true);
              }}
              className="flex items-center gap-2 min-w-0 hover:bg-[#efedea] rounded px-1.5 py-1 transition-colors duration-150 text-left cursor-pointer"
              title="个人中心与账号设置"
            >
              <img
                src={currentUser.avatar}
                alt={currentUser.name}
                className="w-5 h-5 rounded-full object-cover flex-shrink-0 border border-[#e9e7e4]"
              />
              <span className="truncate font-medium text-[#37352f]">{currentUser.name}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                setSettingsTab('general');
                setSettingsOpen(true);
              }}
              className="p-1 hover:bg-[#efedea] rounded text-[#787774] hover:text-[#37352f] transition-colors duration-150"
              title="系统与空间设置中心"
            >
              <Settings size={13} />
            </button>
          </div>
        </div>
        </div>
      </aside>

      {/* Floating Reopen Sidebar Button (Visible whenever sidebar is closed, ensuring sidebar NEVER disappears) */}
      {!isSidebarOpen && (
        <button
          type="button"
          onClick={() => setIsSidebarOpen(true)}
          className="fixed top-2 left-3 z-40 px-2 py-1.5 rounded-md bg-white/95 hover:bg-[#efefed] text-[#787774] hover:text-[#37352f] transition-all shadow-xs border border-[rgba(55,53,47,0.14)] flex items-center gap-1.5 text-xs font-medium group select-none backdrop-blur-xs"
          title="展开侧边栏 (Ctrl+\)"
        >
          <PanelLeftOpen size={15} className="text-[#787774] group-hover:text-[#37352f]" />
          <span className="hidden sm:inline text-[11px] text-[#787774] group-hover:text-[#37352f]">展开侧边栏</span>
        </button>
      )}

      {/* Main Document Content Area (Notion White Canvas) */}
      <main className="flex-1 flex flex-col h-full overflow-hidden bg-white relative">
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
            onSelectDoc={(id) => setSelectedDocId(id)}
            onNavigateHome={() => setSelectedDocId('')}
          />
        ) : (
          <WorkspaceDashboard
            onSelectDoc={(id) => setSelectedDocId(id)}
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
        onSelectDoc={setSelectedDocId}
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
            avatar: user.avatarUrl || `https://api.dicebear.com/7.x/avataaars/svg?seed=${user.username}`,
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
            className="w-full max-w-sm bg-white rounded border border-[#e9e7e4] shadow-[0_8px_24px_rgba(15,15,15,0.12)] p-6 space-y-4"
          >
            <h3 className="text-sm font-semibold text-[#37352f]">新建团队工作空间</h3>
            <div>
              <label className="block text-xs font-medium text-[#787774] mb-1">空间名称</label>
              <input
                type="text"
                required
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="例如：市场运营知识库"
                className="w-full px-3 py-1.5 text-xs bg-white border border-[#e9e7e4] rounded outline-none focus:border-[#2383e2] text-[#37352f]"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-[#787774] mb-1">唯一 Slug 标识</label>
              <input
                type="text"
                required
                value={newWsSlug}
                onChange={(e) => setNewWsSlug(e.target.value)}
                placeholder="例如：marketing"
                className="w-full px-3 py-1.5 text-xs bg-white border border-[#e9e7e4] rounded outline-none focus:border-[#2383e2] font-mono text-[#37352f]"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewWsPromptOpen(false)}
                className="px-3 py-1.5 text-xs text-[#787774] hover:bg-[#efedea] hover:text-[#37352f] rounded transition-colors duration-150"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-[#2383e2] text-white rounded text-xs font-medium hover:bg-[#1a73e8] transition-colors duration-150"
              >
                确认创建
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
