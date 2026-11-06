import { useState, useEffect } from 'react';
import {
  BookOpen,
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
} from 'lucide-react';
import { DirectoryTree } from './components/Tree/DirectoryTree';
import { CollabEditor, CollabUser } from './components/Editor/CollabEditor';
import { SearchModal } from './components/Modals/SearchModal';
import { ShareModal } from './components/Modals/ShareModal';
import { VersionDrawer } from './components/Modals/VersionDrawer';
import { CommentsDrawer } from './components/Modals/CommentsDrawer';
import { MembersModal } from './components/Modals/MembersModal';
import { TrashModal } from './components/Modals/TrashModal';
import {
  kbStore,
  ExtendedDocNode,
} from './services/knowledgeBaseStore';

const currentUser: CollabUser = {
  name: 'Alex (我)',
  color: '#2563eb',
  avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=alex',
};

export default function App() {
  const [treeData, setTreeData] = useState<ExtendedDocNode[]>(() => kbStore.getTree());
  const [selectedDocId, setSelectedDocId] = useState<string>(() => {
    const list = kbStore.getTree();
    return list[0]?.id || 'doc-welcome';
  });

  const [activeWorkspace, setActiveWorkspace] = useState(() => kbStore.getActiveWorkspace());
  const [allWorkspaces, setAllWorkspaces] = useState(() => kbStore.getWorkspaces());
  const [wsDropdownOpen, setWsDropdownOpen] = useState(false);
  const [favorites, setFavorites] = useState<ExtendedDocNode[]>(() => kbStore.getFavorites());
  const [trashCount, setTrashCount] = useState<number>(() => kbStore.getTrash().length);

  // Modals visibility state
  const [searchOpen, setSearchOpen] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [commentsOpen, setCommentsOpen] = useState(false);
  const [membersOpen, setMembersOpen] = useState(false);
  const [trashOpen, setTrashOpen] = useState(false);
  const [newWsPromptOpen, setNewWsPromptOpen] = useState(false);
  const [newWsName, setNewWsName] = useState('');
  const [newWsSlug, setNewWsSlug] = useState('');

  const refreshTree = () => {
    setTreeData([...kbStore.getTree()]);
    setFavorites(kbStore.getFavorites());
    setTrashCount(kbStore.getTrash().length);
  };

  const selectedNode = kbStore.findDoc(selectedDocId);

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

  const handleAddDoc = (parentId: string | null = null) => {
    const doc = kbStore.createDoc(parentId, parentId ? '新建子页面' : '新建根页面');
    refreshTree();
    setSelectedDocId(doc.id);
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

  const handleExport = (format: 'markdown' | 'html' | 'pdf' | 'docx') => {
    if (!selectedNode) return;
    const filename = `${selectedNode.title || 'SyncNote文档'}.${format === 'markdown' ? 'md' : format}`;
    let content = selectedNode.contentMd || `# ${selectedNode.title}\n\n`;

    if (format === 'html') {
      content = `<!doctype html><html><head><meta charset="utf-8"><title>${selectedNode.title}</title><style>body{font-family:sans-serif;max-width:800px;margin:40px auto;padding:0 20px;line-height:1.6;color:#1f2937}h1{border-bottom:1px solid #e5e7eb;padding-bottom:10px}</style></head><body><h1>${selectedNode.title}</h1><div>${content.replace(/\n/g, '<br/>')}</div></body></html>`;
    }

    // Pure offline client download
    const blob = new Blob([content], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-white text-gray-900 select-none">
      {/* Left Sidebar */}
      <aside className="w-64 border-r border-gray-200 bg-gray-50/70 flex flex-col justify-between">
        <div className="flex flex-col min-h-0 flex-1">
          {/* Workspace Switcher Header */}
          <div className="relative border-b border-gray-200">
            <div className="flex items-center justify-between px-3 py-2.5">
              <button
                type="button"
                onClick={() => setWsDropdownOpen((prev) => !prev)}
                className="flex items-center gap-2 px-1.5 py-1 -ml-1 rounded-md hover:bg-gray-200/70 transition-colors flex-1 min-w-0 text-left"
              >
                <div className="w-6 h-6 rounded bg-blue-600 flex items-center justify-center text-white text-xs font-bold flex-shrink-0 shadow-xs">
                  {activeWorkspace.icon || 'SN'}
                </div>
                <div className="truncate min-w-0">
                  <div className="text-xs font-semibold text-gray-800 truncate flex items-center gap-1">
                    <span>{activeWorkspace.name}</span>
                    <ChevronDown size={12} className="text-gray-400" />
                  </div>
                </div>
              </button>

              <button
                type="button"
                onClick={() => handleAddDoc(null)}
                className="p-1 hover:bg-gray-200 rounded text-gray-500 hover:text-gray-900 transition-colors"
                title="新建根页面"
              >
                <Plus size={16} />
              </button>
            </div>

            {/* Workspace Dropdown Menu */}
            {wsDropdownOpen && (
              <div className="absolute left-2 right-2 top-full mt-1 bg-white border border-gray-200 rounded-lg shadow-xl py-1 z-40 text-xs text-gray-700 animate-in fade-in zoom-in-95 duration-100">
                <div className="px-3 py-1 text-[10px] font-semibold text-gray-400 uppercase tracking-wider">
                  切换工作空间
                </div>
                {allWorkspaces.map((ws) => (
                  <button
                    key={ws.id}
                    type="button"
                    onClick={() => handleSelectWorkspace(ws.id)}
                    className="w-full px-3 py-1.5 text-left flex items-center justify-between hover:bg-gray-50 transition-colors"
                  >
                    <div className="flex items-center gap-2 truncate">
                      <span>{ws.icon || '📁'}</span>
                      <span className="truncate">{ws.name}</span>
                    </div>
                    {ws.id === activeWorkspace.id && <Check size={14} className="text-blue-600 flex-shrink-0" />}
                  </button>
                ))}

                <div className="my-1 border-t border-gray-100" />

                <button
                  type="button"
                  onClick={() => {
                    setWsDropdownOpen(false);
                    setNewWsPromptOpen(true);
                  }}
                  className="w-full px-3 py-1.5 text-left text-blue-600 hover:bg-blue-50 flex items-center gap-2 font-medium"
                >
                  <FolderPlus size={14} />
                  <span>新建工作空间</span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setWsDropdownOpen(false);
                    setMembersOpen(true);
                  }}
                  className="w-full px-3 py-1.5 text-left text-gray-700 hover:bg-gray-100 flex items-center gap-2"
                >
                  <Users size={14} className="text-gray-400" />
                  <span>管理空间成员 (RBAC)</span>
                </button>
              </div>
            )}
          </div>

          {/* Quick Search Entry */}
          <div className="p-2">
            <button
              type="button"
              onClick={() => setSearchOpen(true)}
              className="w-full flex items-center justify-between px-3 py-1.5 text-xs text-gray-400 bg-white border border-gray-200 rounded-md shadow-xs hover:border-blue-400 hover:text-gray-600 transition-colors"
            >
              <div className="flex items-center gap-2 truncate">
                <Search size={14} />
                <span>搜索文档与知识库</span>
              </div>
              <kbd className="px-1.5 py-0.2 text-[10px] bg-gray-100 text-gray-500 rounded border border-gray-200 font-mono">
                Ctrl K
              </kbd>
            </button>
          </div>

          {/* Favorites Partition */}
          {favorites.length > 0 && (
            <div className="px-2 pt-1 pb-2">
              <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-2 py-1 flex items-center gap-1">
                <Star size={11} className="text-amber-500 fill-amber-500" />
                <span>个人收藏夹 ({favorites.length})</span>
              </div>
              <div className="space-y-0.5">
                {favorites.map((fav) => (
                  <button
                    key={fav.id}
                    type="button"
                    onClick={() => setSelectedDocId(fav.id)}
                    className={`w-full text-left px-2 py-1 text-xs rounded-md flex items-center gap-1.5 truncate transition-colors ${
                      selectedDocId === fav.id
                        ? 'bg-blue-50 text-blue-700 font-medium'
                        : 'text-gray-700 hover:bg-gray-100'
                    }`}
                  >
                    <FileText size={14} className="text-amber-500 flex-shrink-0" />
                    <span className="truncate">{fav.title}</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Directory Tree Partition */}
          <div className="flex-1 overflow-y-auto px-2 min-h-0">
            <div className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-2 py-1 flex items-center justify-between">
              <div className="flex items-center gap-1">
                <BookOpen size={11} />
                <span>知识库目录树</span>
              </div>
              <button
                type="button"
                onClick={() => handleAddDoc(null)}
                className="hover:text-gray-700 text-gray-400"
                title="新建根页面"
              >
                <Plus size={13} />
              </button>
            </div>
            <DirectoryTree
              nodes={treeData}
              selectedDocId={selectedDocId}
              tags={kbStore.getTags()}
              onSelectDoc={setSelectedDocId}
              onAddDoc={handleAddDoc}
              onMoveDoc={handleMoveDoc}
              onRenameDoc={handleRenameDoc}
              onDeleteDoc={handleDeleteDoc}
              onToggleFavorite={handleToggleFavorite}
            />
          </div>
        </div>

        {/* Footer Area: Trash & Profile */}
        <div className="p-2 border-t border-gray-200 bg-gray-50/50 space-y-1">
          {/* Trash Can Entry with Orphan Rescue */}
          <button
            type="button"
            onClick={() => setTrashOpen(true)}
            className="w-full px-2.5 py-1.5 text-xs text-gray-600 hover:bg-gray-200/70 rounded-md flex items-center justify-between transition-colors"
          >
            <div className="flex items-center gap-2">
              <Trash2 size={14} className="text-gray-400" />
              <span>回收站 (支持孤儿自愈)</span>
            </div>
            {trashCount > 0 && (
              <span className="px-1.5 py-0.2 bg-red-100 text-red-600 font-bold rounded-full text-[10px]">
                {trashCount}
              </span>
            )}
          </button>

          {/* User Profile Footer */}
          <div className="p-2 flex items-center justify-between text-xs text-gray-600 border-t border-gray-100 pt-2">
            <div className="flex items-center gap-2 min-w-0">
              <img
                src={currentUser.avatar}
                alt={currentUser.name}
                className="w-6 h-6 rounded-full object-cover flex-shrink-0"
              />
              <span className="truncate font-medium text-gray-800">{currentUser.name}</span>
            </div>
            <button
              type="button"
              onClick={() => setMembersOpen(true)}
              className="p-1 hover:bg-gray-200 rounded text-gray-400 hover:text-gray-700"
              title="工作空间成员管理"
            >
              <Settings size={14} />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Document Content Area */}
      <main className="flex-1 flex flex-col h-full overflow-hidden bg-white">
        <CollabEditor
          key={selectedDocId}
          docId={selectedDocId}
          title={selectedNode?.title || 'SyncNote'}
          currentUser={currentUser}
          onTitleChange={(newTitle) => handleRenameDoc(selectedDocId, newTitle)}
          onOpenShare={() => setShareOpen(true)}
          onOpenVersions={() => setVersionsOpen(true)}
          onOpenComments={() => setCommentsOpen(true)}
          onExport={handleExport}
          commentCount={kbStore.getComments(selectedDocId).filter((c) => !c.isResolved).length}
        />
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

      <MembersModal
        isOpen={membersOpen}
        onClose={() => setMembersOpen(false)}
      />

      <TrashModal
        isOpen={trashOpen}
        onClose={() => setTrashOpen(false)}
        onRestored={refreshTree}
      />

      {/* Create Workspace Modal */}
      {newWsPromptOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 backdrop-blur-sm animate-in fade-in duration-150">
          <form
            onSubmit={handleCreateWorkspace}
            className="w-full max-w-sm bg-white rounded-xl shadow-2xl border border-gray-200 p-6 space-y-4"
          >
            <h3 className="text-base font-semibold text-gray-900">新建团队工作空间</h3>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">空间名称</label>
              <input
                type="text"
                required
                value={newWsName}
                onChange={(e) => setNewWsName(e.target.value)}
                placeholder="例如：市场运营知识库"
                className="w-full px-3 py-1.5 text-xs bg-white border border-gray-300 rounded-md outline-none focus:border-blue-500"
              />
            </div>
            <div>
              <label className="block text-xs font-medium text-gray-700 mb-1">唯一 Slug 标识</label>
              <input
                type="text"
                required
                value={newWsSlug}
                onChange={(e) => setNewWsSlug(e.target.value)}
                placeholder="例如：marketing"
                className="w-full px-3 py-1.5 text-xs bg-white border border-gray-300 rounded-md outline-none focus:border-blue-500 font-mono"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setNewWsPromptOpen(false)}
                className="px-3 py-1.5 text-xs text-gray-600 hover:bg-gray-100 rounded-md"
              >
                取消
              </button>
              <button
                type="submit"
                className="px-4 py-1.5 bg-blue-600 text-white rounded-md text-xs font-medium hover:bg-blue-700 shadow-xs"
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
