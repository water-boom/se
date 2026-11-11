import React, { useState, useEffect } from 'react';
import {
  BookOpen,
  Users,
  Star,
  HardDrive,
  Plus,
  Settings,
  Search,
  Clock,
  ChevronRight,
  FolderTree,
  PanelLeftOpen,
} from 'lucide-react';
import { kbStore, ExtendedDocNode } from '../../services/knowledgeBaseStore';
import { apiClient } from '../../services/apiClient';
import { SettingsTab } from '../Settings/SettingsModal';

export interface WorkspaceDashboardProps {
  onSelectDoc: (docId: string) => void;
  onOpenSettings?: (tab?: SettingsTab) => void;
  onOpenSearch?: () => void;
  onToggleSidebar?: () => void;
  isSidebarOpen?: boolean;
}

export const WorkspaceDashboard: React.FC<WorkspaceDashboardProps> = ({
  onSelectDoc,
  onOpenSettings,
  onOpenSearch,
  onToggleSidebar,
  isSidebarOpen = true,
}) => {
  const activeWorkspace = kbStore.getActiveWorkspace();
  const currentUser = apiClient.getCurrentUser();

  const [allDocs, setAllDocs] = useState<ExtendedDocNode[]>([]);
  const [rootDocs, setRootDocs] = useState<ExtendedDocNode[]>([]);
  const [favorites, setFavorites] = useState<ExtendedDocNode[]>([]);
  const [membersCount, setMembersCount] = useState<number>(1);
  const [storageUsed, setStorageUsed] = useState<string>('0 MB');
  const [storagePercentage, setStoragePercentage] = useState<number>(0);
  const [isCreatingRoot, setIsCreatingRoot] = useState(false);

  // Time-aware greeting
  const getGreeting = () => {
    const hour = new Date().getHours();
    if (hour >= 5 && hour < 12) return '早上好';
    if (hour >= 12 && hour < 18) return '下午好';
    return '晚上好';
  };

  const syncDashboardData = () => {
    const tree = kbStore.getTree();
    setRootDocs([...tree]);
    const flattened = kbStore.getAllDocs();
    setAllDocs([...flattened]);
    setFavorites([...kbStore.getFavorites()]);

    if (activeWorkspace) {
      const members = kbStore.getMembers(activeWorkspace.id);
      setMembersCount(members.length > 0 ? members.length : 1);
    }
  };

  useEffect(() => {
    syncDashboardData();
    const unsub = kbStore.subscribe(syncDashboardData);

    // Fetch storage stats asynchronously
    if (activeWorkspace?.id) {
      kbStore.getStorageStats(activeWorkspace.id).then((stats) => {
        const mb = (stats.totalBytes / (1024 * 1024)).toFixed(1);
        setStorageUsed(`${mb} MB`);
        setStoragePercentage(stats.usedPercentage);
      }).catch(() => {});
    }

    return () => unsub();
  }, [activeWorkspace?.id]);

  const handleCreateRootDoc = async () => {
    if (isCreatingRoot) return;
    setIsCreatingRoot(true);
    try {
      const newDoc = await kbStore.createDoc('新建知识库');
      if (newDoc?.id) {
        onSelectDoc(newDoc.id);
      }
    } finally {
      setIsCreatingRoot(false);
    }
  };

  const handleToggleFavorite = (e: React.MouseEvent, docId: string) => {
    e.stopPropagation();
    kbStore.toggleFavorite(docId);
  };

  const formatRelativeTime = (timeStr?: string) => {
    if (!timeStr) return '刚刚';
    try {
      const diff = Date.now() - new Date(timeStr).getTime();
      const mins = Math.floor(diff / 60000);
      if (mins < 1) return '刚刚';
      if (mins < 60) return `${mins} 分钟前`;
      const hours = Math.floor(mins / 60);
      if (hours < 24) return `${hours} 小时前`;
      const days = Math.floor(hours / 24);
      if (days < 7) return `${days} 天前`;
      return new Date(timeStr).toLocaleDateString();
    } catch {
      return '刚刚';
    }
  };

  // Recent edited stream: top 6 docs sorted by updatedAt DESC
  const recentDocs = [...allDocs]
    .sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime())
    .slice(0, 6);

  // Favorite docs resolved
  const favoriteDocs = favorites
    .map((fav) => kbStore.findDoc(fav.id) || fav)
    .filter(Boolean);

  return (
    <div className="flex-1 overflow-y-auto bg-[#f7f6f3] select-text">
      <div className="max-w-4xl mx-auto px-6 sm:px-8 py-10 space-y-8">
        {/* 1. Top Notion Workspace Header */}
        <div className="bg-white border border-[#e9e7e4] rounded p-6 shadow-none">
          <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-5">
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                {!isSidebarOpen && onToggleSidebar && (
                  <button
                    type="button"
                    onClick={onToggleSidebar}
                    className="p-1 hover:bg-[#efedea] text-[#37352f] rounded border border-[#e9e7e4] transition-colors duration-150 flex items-center gap-1 text-xs"
                    title="展开目录树"
                  >
                    <PanelLeftOpen size={13} />
                    <span>展开侧栏</span>
                  </button>
                )}
                <span className="px-2 py-0.5 bg-[#f7f6f3] border border-[#e9e7e4] rounded text-[11px] font-medium text-[#787774]">
                  {getGreeting()}，{currentUser?.username || '团队成员'}
                </span>
              </div>

              <div className="flex items-center gap-3 pt-1">
                <div className="w-10 h-10 rounded bg-[#f7f6f3] border border-[#e9e7e4] flex items-center justify-center text-xl flex-shrink-0">
                  {activeWorkspace?.icon || '🏢'}
                </div>
                <div>
                  <h1 className="text-xl sm:text-2xl font-semibold tracking-tight text-[#37352f]">
                    {activeWorkspace?.name || 'SyncNote 团队工作空间'}
                  </h1>
                  <p className="text-xs text-[#787774] font-mono mt-0.5">
                    workspace / {activeWorkspace?.slug || 'workspace-default'}
                  </p>
                </div>
              </div>
            </div>

            {/* Quick Notion Action Buttons */}
            <div className="flex items-center gap-2 flex-wrap">
              <button
                type="button"
                onClick={handleCreateRootDoc}
                disabled={isCreatingRoot}
                className="px-3 py-1.5 bg-[#2383e2] hover:bg-[#1a73e8] text-white font-medium rounded text-xs transition-colors duration-150 flex items-center gap-1.5"
              >
                <Plus size={14} />
                <span>新建知识库</span>
              </button>

              {onOpenSearch && (
                <button
                  type="button"
                  onClick={onOpenSearch}
                  className="px-3 py-1.5 bg-transparent hover:bg-[#efedea] text-[#37352f] border border-[#e9e7e4] font-medium rounded text-xs transition-colors duration-150 flex items-center gap-1.5"
                >
                  <Search size={13} className="text-[#787774]" />
                  <span>搜索</span>
                </button>
              )}

              {onOpenSettings && (
                <button
                  type="button"
                  onClick={() => onOpenSettings('general')}
                  className="px-3 py-1.5 bg-transparent hover:bg-[#efedea] text-[#37352f] border border-[#e9e7e4] font-medium rounded text-xs transition-colors duration-150 flex items-center gap-1.5"
                >
                  <Settings size={13} className="text-[#787774]" />
                  <span>空间设置</span>
                </button>
              )}
            </div>
          </div>
        </div>

        {/* 2. Four Metrics Snapshot Cards */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 select-none">
          {/* Card 1: Total Docs */}
          <div className="bg-white p-4 rounded border border-[#e9e7e4] space-y-1.5 hover:bg-[#fafaf8] transition-colors duration-150">
            <div className="flex items-center justify-between text-[#787774]">
              <span className="text-xs font-medium">知识库文档</span>
              <BookOpen size={14} className="text-[#787774]" />
            </div>
            <div className="text-2xl font-semibold text-[#37352f]">{allDocs.length}</div>
            <div className="text-[11px] text-[#9b9a97]">CRDT 实时协同资产</div>
          </div>

          {/* Card 2: Workspace Members */}
          <div
            onClick={() => onOpenSettings?.('members')}
            className="bg-white p-4 rounded border border-[#e9e7e4] space-y-1.5 hover:bg-[#efedea] cursor-pointer transition-colors duration-150"
          >
            <div className="flex items-center justify-between text-[#787774]">
              <span className="text-xs font-medium">团队空间成员</span>
              <Users size={14} className="text-[#787774]" />
            </div>
            <div className="text-2xl font-semibold text-[#37352f]">{membersCount}</div>
            <div className="text-[11px] text-[#2383e2] flex items-center gap-0.5">
              <span>管理成员矩阵</span>
              <ChevronRight size={11} />
            </div>
          </div>

          {/* Card 3: Pinned Favorites */}
          <div className="bg-white p-4 rounded border border-[#e9e7e4] space-y-1.5 hover:bg-[#fafaf8] transition-colors duration-150">
            <div className="flex items-center justify-between text-[#787774]">
              <span className="text-xs font-medium">我的置顶收藏</span>
              <Star size={14} className="text-amber-500 fill-amber-500" />
            </div>
            <div className="text-2xl font-semibold text-[#37352f]">{favoriteDocs.length}</div>
            <div className="text-[11px] text-[#9b9a97]">常驻核心关注文档</div>
          </div>

          {/* Card 4: MinIO Storage Quota */}
          <div
            onClick={() => onOpenSettings?.('storage')}
            className="bg-white p-4 rounded border border-[#e9e7e4] space-y-1.5 hover:bg-[#efedea] cursor-pointer transition-colors duration-150"
          >
            <div className="flex items-center justify-between text-[#787774]">
              <span className="text-xs font-medium">云存储用量</span>
              <HardDrive size={14} className="text-[#787774]" />
            </div>
            <div className="text-2xl font-semibold text-[#37352f]">{storageUsed}</div>
            <div className="text-[11px] text-[#2383e2] flex items-center gap-0.5">
              <span>配额占用 {storagePercentage.toFixed(1)}%</span>
              <ChevronRight size={11} />
            </div>
          </div>
        </div>

        {/* 3. Pinned & Favorites Gallery */}
        {favoriteDocs.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Star size={14} className="text-amber-500 fill-amber-500" />
                <h3 className="text-xs font-semibold text-[#787774] uppercase tracking-wider">置顶与星标文档</h3>
                <span className="px-1.5 py-0.2 rounded text-[11px] font-mono bg-[#efedea] text-[#787774] font-medium">
                  {favoriteDocs.length}
                </span>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
              {favoriteDocs.map((doc) => (
                <div
                  key={doc.id}
                  onClick={() => onSelectDoc(doc.id)}
                  className="group relative bg-white border border-[#e9e7e4] hover:bg-[#efedea] rounded p-3.5 cursor-pointer transition-colors duration-150 flex flex-col justify-between overflow-hidden"
                >
                  {doc.cover && (
                    <div
                      style={{ background: doc.cover }}
                      className="absolute top-0 left-0 right-0 h-1"
                    />
                  )}

                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="w-7 h-7 rounded bg-[#f7f6f3] border border-[#e9e7e4] flex items-center justify-center text-base flex-shrink-0">
                        {doc.icon || '⭐'}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => handleToggleFavorite(e, doc.id)}
                        className="p-1 text-amber-500 hover:text-gray-400 rounded transition-colors duration-150"
                        title="取消收藏"
                      >
                        <Star size={13} className="fill-amber-500" />
                      </button>
                    </div>

                    <h4 className="font-medium text-xs text-[#37352f] truncate mb-1">
                      {doc.title || '无标题文档'}
                    </h4>

                    {doc.contentMd ? (
                      <p className="text-[11px] text-[#787774] line-clamp-2 leading-relaxed">
                        {doc.contentMd.slice(0, 60)}
                      </p>
                    ) : (
                      <p className="text-[11px] text-[#9b9a97] italic">空白文档</p>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-[#9b9a97] pt-2.5 border-t border-[#e9e7e4] mt-2">
                    <span className="font-mono">{formatRelativeTime(doc.updatedAt)}</span>
                    <ChevronRight size={12} className="text-[#9b9a97]" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* 4. Root Knowledge Bases Section */}
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2">
              <FolderTree size={14} className="text-[#787774]" />
              <h3 className="text-xs font-semibold text-[#787774] uppercase tracking-wider">核心知识库容器</h3>
              <span className="px-1.5 py-0.2 rounded text-[11px] font-mono bg-[#efedea] text-[#787774] font-medium">
                {rootDocs.length}
              </span>
            </div>

            <button
              type="button"
              onClick={handleCreateRootDoc}
              disabled={isCreatingRoot}
              className="text-xs text-[#2383e2] hover:text-[#1a73e8] hover:underline flex items-center gap-1 font-medium"
            >
              <Plus size={13} />
              <span>新建知识库</span>
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-3">
            {rootDocs.map((root) => {
              const childCount = root.children ? root.children.length : 0;
              return (
                <div
                  key={root.id}
                  onClick={() => onSelectDoc(root.id)}
                  className="group relative bg-white border border-[#e9e7e4] hover:bg-[#efedea] rounded p-3.5 cursor-pointer transition-colors duration-150 flex flex-col justify-between overflow-hidden"
                >
                  {root.cover && (
                    <div
                      style={{ background: root.cover }}
                      className="absolute top-0 left-0 right-0 h-1"
                    />
                  )}

                  <div>
                    <div className="flex items-start justify-between gap-2 mb-2">
                      <div className="w-8 h-8 rounded bg-[#f7f6f3] border border-[#e9e7e4] flex items-center justify-center text-lg flex-shrink-0">
                        {root.icon || '📚'}
                      </div>
                      {childCount > 0 && (
                        <span className="text-[10px] text-[#787774] bg-[#f7f6f3] border border-[#e9e7e4] px-1.5 py-0.5 rounded font-mono font-medium">
                          {childCount} 篇子文档
                        </span>
                      )}
                    </div>

                    <h4 className="font-medium text-xs text-[#37352f] truncate mb-1">
                      {root.title || '无标题知识库'}
                    </h4>

                    {root.contentMd ? (
                      <p className="text-[11px] text-[#787774] line-clamp-2 leading-relaxed">
                        {root.contentMd.slice(0, 60)}
                      </p>
                    ) : (
                      <p className="text-[11px] text-[#9b9a97] italic">知识空间容器根目录</p>
                    )}
                  </div>

                  <div className="flex items-center justify-between text-[10px] text-[#9b9a97] pt-2.5 border-t border-[#e9e7e4] mt-2">
                    <span className="font-mono">{formatRelativeTime(root.updatedAt)}</span>
                    <ChevronRight size={12} className="text-[#9b9a97]" />
                  </div>
                </div>
              );
            })}

            {/* Quick Create Card */}
            <button
              type="button"
              onClick={handleCreateRootDoc}
              disabled={isCreatingRoot}
              className="border border-dashed border-[#e9e7e4] hover:bg-[#efedea] rounded p-4 flex flex-col items-center justify-center text-center gap-1.5 text-[#787774] hover:text-[#37352f] transition-colors duration-150 min-h-[110px]"
            >
              <div className="w-7 h-7 rounded bg-[#f7f6f3] border border-[#e9e7e4] flex items-center justify-center text-[#787774]">
                <Plus size={14} />
              </div>
              <span className="text-xs font-medium">创建新知识库</span>
              <span className="text-[10px] text-[#9b9a97]">构建新的顶级知识体系</span>
            </button>
          </div>
        </div>

        {/* 5. Recently Updated Stream */}
        {recentDocs.length > 0 && (
          <div className="space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Clock size={14} className="text-[#787774]" />
                <h3 className="text-xs font-semibold text-[#787774] uppercase tracking-wider">最近编辑活跃流</h3>
                <span className="px-1.5 py-0.2 rounded text-[11px] font-mono bg-[#efedea] text-[#787774] font-medium">
                  {recentDocs.length} 篇
                </span>
              </div>
            </div>

            <div className="bg-white border border-[#e9e7e4] rounded overflow-hidden divide-y divide-[#e9e7e4]">
              {recentDocs.map((doc) => (
                <div
                  key={doc.id}
                  onClick={() => onSelectDoc(doc.id)}
                  className="px-4 py-2.5 hover:bg-[#efedea] cursor-pointer transition-colors duration-150 flex items-center justify-between gap-4 group"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <span className="text-sm flex-shrink-0">
                      {doc.icon || '📄'}
                    </span>
                    <div className="min-w-0">
                      <div className="font-medium text-xs text-[#37352f] truncate">
                        {doc.title || '无标题文档'}
                      </div>
                      <div className="text-[10px] text-[#9b9a97] font-mono truncate">
                        {doc.treePath || `/${doc.id}/`}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-3 flex-shrink-0 text-[11px] text-[#787774]">
                    <span className="font-mono">{formatRelativeTime(doc.updatedAt)}</span>
                    <ChevronRight size={12} className="text-[#9b9a97]" />
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
