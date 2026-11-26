import React from 'react';
import {
  Plus,
  Search,
  Settings,
  Trash2,
  Users,
  ChevronDown,
  Check,
  FolderPlus,
  PanelLeftClose,
  LayoutDashboard,
  Focus,
} from 'lucide-react';
import { WorkspaceSummary } from '@syncnote/shared';
import { DirectoryTree } from '../Tree/DirectoryTree';
import { ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';
import { CollabUser } from '../Editor/CollabEditor';
import { SettingsTab } from '../Settings/SettingsModal';
import { BrandMark } from '../BrandMark';
import { DocEmblemIcon } from '../Editor/emblems';

export interface LeftSidebarProps {
  isOpen: boolean;
  sidebarWidth: number;
  isResizing: boolean;
  activeWorkspace: WorkspaceSummary | null;
  allWorkspaces: WorkspaceSummary[];
  wsDropdownOpen: boolean;
  selectedDocId: string;
  isCreatingDoc: boolean;
  isFocusMode: boolean;
  favorites: ExtendedDocNode[];
  tags: TagItem[];
  selectedTagFilter: string;
  treeData: ExtendedDocNode[];
  filteredDocs: ExtendedDocNode[];
  trashCount: number;
  currentUser: CollabUser;
  onCloseSidebar: () => void;
  onToggleWsDropdown: () => void;
  onSelectWorkspace: (wsId: string) => void;
  onOpenNewWorkspace: () => void;
  onOpenSettings: (tab: SettingsTab) => void;
  onNavigateHome: () => void;
  onOpenSearch: () => void;
  onToggleFocusMode: () => void;
  onSelectTagFilter: (tagId: string) => void;
  onSelectDoc: (docId: string) => void;
  onAddDoc: (parentId: string | null) => void;
  onMoveDoc: (docId: string, targetParentId: string | null, prevDocId?: string | null, nextDocId?: string | null) => void;
  onRenameDoc: (docId: string, newTitle: string) => Promise<boolean>;
  onDeleteDoc: (docId: string) => void;
  onToggleFavorite: (docId: string) => void;
  onToggleLock: (docId: string) => void;
  onToggleRestricted: (docId: string) => void;
  onOpenTrash: () => void;
  onLogout: () => void;
  onSplitterMouseDown: (e: React.MouseEvent) => void;
  onResetSidebarWidth: () => void;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  isOpen,
  sidebarWidth,
  isResizing,
  activeWorkspace,
  allWorkspaces,
  wsDropdownOpen,
  selectedDocId,
  isCreatingDoc,
  isFocusMode,
  favorites,
  tags,
  selectedTagFilter,
  treeData,
  filteredDocs,
  trashCount,
  currentUser,
  onCloseSidebar,
  onToggleWsDropdown,
  onSelectWorkspace,
  onOpenNewWorkspace,
  onOpenSettings,
  onNavigateHome,
  onOpenSearch,
  onToggleFocusMode,
  onSelectTagFilter,
  onSelectDoc,
  onAddDoc,
  onMoveDoc,
  onRenameDoc,
  onDeleteDoc,
  onToggleFavorite,
  onToggleLock,
  onToggleRestricted,
  onOpenTrash,
  onLogout,
  onSplitterMouseDown,
  onResetSidebarWidth,
}) => {
  return (
    <>
      {isOpen && (
        <button
          className="sn-sidebar-backdrop"
          aria-label="关闭侧边栏"
          onClick={onCloseSidebar}
        />
      )}
      <aside
        aria-hidden={!isOpen}
        {...(!isOpen ? { inert: '' } : {})}
        style={{
          width: isOpen ? `${sidebarWidth}px` : 0,
        }}
        className={`sn-sidebar relative ${
          isResizing ? 'transition-none select-none' : 'transition-[width] duration-200 ease-in-out'
        } bg-[var(--nt-sidebar)] flex flex-col justify-between overflow-hidden flex-shrink-0 z-30 ${
          isOpen ? 'border-r border-[var(--nt-line)]' : 'border-r-0'
        }`}
      >
        <div
          style={{ width: `${sidebarWidth}px` }}
          className="sn-sidebar-inner h-full flex flex-col justify-between min-h-0 select-none"
        >
          <div className="flex flex-col min-h-0 flex-1">
            <button
              className="sn-sidebar-brand"
              onClick={onNavigateHome}
              aria-label="SyncNote 空间主页"
            >
              <BrandMark />
              <span>
                SyncNote<span className="sn-brand-caption">协作知识工坊</span>
              </span>
              <span className="sn-brand-dot" />
            </button>

            {/* Workspace Switcher Header */}
            <div className="sn-workspace-switcher relative border-b border-[var(--nt-line)]">
              <div className="flex items-center justify-between px-2.5 py-1.5">
                <button
                  type="button"
                  onClick={onToggleWsDropdown}
                  className="flex items-center gap-2 px-1 py-1 rounded-[6px] hover:bg-[var(--nt-hover)] transition-colors duration-150 flex-1 min-w-0 text-left"
                >
                  <div className="w-5 h-5 rounded-[5px] bg-[var(--nt-subtle-bg)] border border-[var(--nt-line)] flex items-center justify-center text-[var(--nt-ink)] text-[11px] font-semibold flex-shrink-0">
                    {activeWorkspace?.icon ? (
                      <DocEmblemIcon icon={activeWorkspace.icon} size={12} />
                    ) : (
                      (activeWorkspace?.name || 'S').slice(0, 1).toUpperCase()
                    )}
                  </div>
                  <div className="truncate min-w-0">
                    <div className="text-xs font-medium text-[var(--nt-ink)] truncate flex items-center gap-1">
                      <span>{activeWorkspace?.name || '工作空间'}</span>
                      <ChevronDown size={11} className="text-[var(--nt-subtle)]" />
                    </div>
                  </div>
                </button>

                <div className="flex items-center gap-0.5">
                  <button
                    type="button"
                    onClick={() => onAddDoc(null)}
                    disabled={isCreatingDoc}
                    className="nt-icon-btn p-1 disabled:opacity-40"
                    title="新建根页面"
                  >
                    <Plus size={15} />
                  </button>
                  <button
                    type="button"
                    onClick={onCloseSidebar}
                    className="nt-icon-btn p-1"
                    title="收起侧边栏 (Ctrl+\)"
                  >
                    <PanelLeftClose size={15} />
                  </button>
                </div>
              </div>

              {wsDropdownOpen && (
                <div className="nt-popover absolute left-2 right-2 top-full mt-1.5 py-1.5 z-40 text-xs text-[var(--nt-ink)] animate-in fade-in zoom-in-95 duration-100">
                  <div className="px-3 py-1 text-[11px] font-semibold text-[var(--nt-subtle)] uppercase tracking-wider">
                    切换工作空间
                  </div>
                  {allWorkspaces.map((ws) => (
                    <button
                      key={ws.id}
                      type="button"
                      onClick={() => onSelectWorkspace(ws.id)}
                      className="w-full px-3 py-2 text-left flex items-center justify-between hover:bg-[var(--nt-hover)] transition-colors duration-150"
                    >
                      <div className="flex items-center gap-2 truncate">
                        <span>{ws.icon || '📁'}</span>
                        <span className="truncate">{ws.name}</span>
                      </div>
                      {ws.id === activeWorkspace?.id && (
                        <Check size={14} className="text-[var(--nt-accent)] flex-shrink-0" />
                      )}
                    </button>
                  ))}

                  <div className="my-1.5 border-t border-[var(--nt-line)]" />

                  <button
                    type="button"
                    onClick={onOpenNewWorkspace}
                    className="w-full px-3 py-2 text-left text-[var(--nt-accent)] hover:bg-[var(--nt-hover)] flex items-center gap-2 font-medium transition-colors duration-150"
                  >
                    <FolderPlus size={14} />
                    <span>新建工作空间</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenSettings('members')}
                    className="w-full px-3 py-2 text-left text-[var(--nt-ink)] hover:bg-[var(--nt-hover)] flex items-center gap-2 transition-colors duration-150"
                  >
                    <Users size={14} className="text-[var(--nt-muted)]" />
                    <span>成员与权限设置</span>
                  </button>

                  <button
                    type="button"
                    onClick={() => onOpenSettings('general')}
                    className="w-full px-3 py-2 text-left text-[var(--nt-ink)] hover:bg-[var(--nt-hover)] flex items-center gap-2 transition-colors duration-150"
                  >
                    <Settings size={14} className="text-[var(--nt-muted)]" />
                    <span>工作空间属性设置</span>
                  </button>
                </div>
              )}
            </div>

            {/* Quick Home, Search & Focus Entries */}
            <div className="sn-sidebar-shortcuts px-3 pt-2 pb-1 space-y-1">
              <button
                type="button"
                onClick={onNavigateHome}
                className={`sn-home-link ${!selectedDocId ? 'is-active' : ''} w-full flex items-center gap-2 px-2.5 py-1.5 text-xs rounded-[6px] transition-colors duration-150 ${
                  !selectedDocId
                    ? 'bg-[var(--nt-active)] text-[var(--nt-ink)] font-medium'
                    : 'text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]'
                }`}
              >
                <LayoutDashboard
                  size={13.5}
                  className={!selectedDocId ? 'text-[var(--nt-accent)]' : 'text-[var(--nt-subtle)]'}
                />
                <span>工作台概览</span>
              </button>

              <button
                type="button"
                onClick={onOpenSearch}
                className="sn-sidebar-search w-full flex items-center justify-between px-2.5 py-1.5 text-xs text-[var(--nt-muted)] bg-[var(--nt-surface)] hover:bg-[var(--nt-hover)] border border-[var(--nt-line)] rounded-[6px] hover:text-[var(--nt-ink)] transition-colors duration-150"
              >
                <div className="flex items-center gap-2 truncate">
                  <Search size={13} className="text-[var(--nt-subtle)]" />
                  <span>全局检索</span>
                </div>
                <span className="kbd-key">Ctrl K</span>
              </button>

              {selectedDocId && (
                <button
                  type="button"
                  onClick={onToggleFocusMode}
                  className="w-full flex items-center justify-between px-2.5 py-1.5 text-xs text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] rounded-[6px] hover:text-[var(--nt-ink)] transition-colors duration-150"
                >
                  <div className="flex items-center gap-2 truncate">
                    <Focus size={13} className="text-[var(--nt-subtle)]" />
                    <span>{isFocusMode ? '退出专注写作' : '专注写作模式'}</span>
                  </div>
                  <span className="kbd-key">Ctrl .</span>
                </button>
              )}
            </div>

            {/* Favorites Partition */}
            {favorites.length > 0 && (
              <div className="px-2 pt-2.5 pb-1">
                <div className="text-[10.5px] font-medium text-[var(--nt-subtle)] uppercase tracking-widest px-2 py-1 flex items-center justify-between">
                  <span>星标文稿</span>
                  <span className="font-mono-tabular text-[10px]">{favorites.length}</span>
                </div>
                <div className="space-y-0.5">
                  {favorites.map((fav) => (
                    <button
                      key={fav.id}
                      type="button"
                      onClick={() => onSelectDoc(fav.id)}
                      className={`w-full text-left px-2 py-1 text-xs rounded-[6px] flex items-center gap-2 truncate transition-colors duration-150 ${
                        selectedDocId === fav.id
                          ? 'bg-[var(--nt-active)] text-[var(--nt-ink)] font-medium'
                          : 'text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]'
                      }`}
                    >
                      <DocEmblemIcon
                        icon={fav.icon}
                        size={13}
                        className={selectedDocId === fav.id ? 'text-[var(--nt-accent)] flex-shrink-0' : 'text-[var(--nt-subtle)] flex-shrink-0'}
                      />
                      <span className="truncate">{fav.title}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Tag Filter Strip (Muted Paper Swatches) */}
            {tags.length > 0 && (
              <div className="px-3 pt-1.5 pb-1.5 flex flex-wrap items-center gap-1">
                <button
                  type="button"
                  onClick={() => onSelectTagFilter('')}
                  className={`px-2 py-0.5 rounded-[5px] text-[10.5px] font-medium whitespace-nowrap transition-colors ${
                    !selectedTagFilter
                      ? 'bg-[var(--nt-ink)] text-[var(--nt-canvas)]'
                      : 'bg-[var(--nt-hover)] text-[var(--nt-muted)] hover:text-[var(--nt-ink)]'
                  }`}
                >
                  全部
                </button>
                {tags.map((t) => {
                  const active = selectedTagFilter === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => onSelectTagFilter(active ? '' : t.id)}
                      className={`px-2 py-0.5 rounded-[5px] text-[10.5px] font-medium whitespace-nowrap transition-colors border ${
                        active
                          ? 'bg-[var(--nt-accent-soft)] border-[var(--nt-accent-border)] text-[var(--nt-accent)]'
                          : 'bg-[var(--nt-surface)] border-[var(--nt-line)] text-[var(--nt-muted)] hover:text-[var(--nt-ink)]'
                      }`}
                    >
                      {t.name}
                    </button>
                  );
                })}
              </div>
            )}

            {/* Directory Tree Partition */}
            <div className="flex-1 overflow-y-auto px-2 min-h-0 pt-1">
              <DirectoryTree
                nodes={selectedTagFilter ? filteredDocs : treeData}
                selectedDocId={selectedDocId}
                currentUserId={currentUser.id}
                tags={tags}
                onSelectDoc={onSelectDoc}
                onAddDoc={onAddDoc}
                isCreatingDoc={isCreatingDoc}
                onMoveDoc={onMoveDoc}
                onRenameDoc={onRenameDoc}
                onDeleteDoc={onDeleteDoc}
                onToggleFavorite={onToggleFavorite}
                onToggleLock={onToggleLock}
                onToggleRestricted={onToggleRestricted}
              />
            </div>
          </div>

          {/* Footer Area: Trash & Profile */}
          <div className="p-2 border-t border-[var(--nt-line)] bg-[var(--nt-sidebar)] space-y-1">
            <button
              type="button"
              onClick={onOpenTrash}
              className="w-full px-2.5 py-1.5 text-xs text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)] rounded-md flex items-center justify-between transition-colors duration-150"
            >
              <div className="flex items-center gap-2">
                <Trash2 size={13} />
                <span>回收站</span>
              </div>
              {trashCount > 0 && (
                <span className="px-1.5 py-0.5 bg-[var(--nt-accent-soft)] text-[var(--nt-accent)] font-semibold rounded font-mono text-[11px]">
                  {trashCount}
                </span>
              )}
            </button>

            <div className="sn-sidebar-profile p-2 flex items-center justify-between text-xs text-[var(--nt-muted)] border-t border-[var(--nt-line)] pt-2">
              <button
                type="button"
                onClick={() => onOpenSettings('profile')}
                className="flex items-center gap-2 min-w-0 hover:bg-[var(--nt-hover)] rounded-md px-1.5 py-1 transition-colors duration-150 text-left cursor-pointer"
                title="个人中心与账号设置"
              >
                <img
                  src={currentUser.avatar}
                  alt={currentUser.name}
                  className="w-5 h-5 rounded-full object-cover flex-shrink-0 border border-[var(--nt-line)]"
                />
                <span className="truncate font-medium text-[var(--nt-ink)]">{currentUser.name}</span>
              </button>
              <button
                type="button"
                onClick={() => onOpenSettings('general')}
                className="nt-icon-btn p-1"
                title="系统与空间设置中心"
              >
                <Settings size={13} />
              </button>
              <button
                type="button"
                onClick={onLogout}
                className="text-xs text-[var(--nt-muted)] hover:text-[var(--nt-ink)]"
                title="退出当前账号"
              >
                退出
              </button>
            </div>
          </div>
        </div>

        {/* Elastic Resizable Splitter Handle */}
        {isOpen && (
          <div
            onMouseDown={onSplitterMouseDown}
            onDoubleClick={onResetSidebarWidth}
            title="拖动调整侧栏宽度 (220px~460px)，双击重置为 280px"
            className={`absolute right-0 top-0 bottom-0 w-2 cursor-col-resize z-40 group flex items-center justify-center transition-colors ${
              isResizing ? 'bg-[var(--nt-accent-soft)]' : 'hover:bg-[var(--nt-accent-soft)]'
            }`}
          >
            <div
              className={`w-[2px] h-full transition-colors ${
                isResizing ? 'bg-[var(--nt-accent)]' : 'group-hover:bg-[var(--nt-accent)]/60'
              }`}
            />
            {isResizing && (
              <div className="fixed left-1/2 top-4 -translate-x-1/2 bg-zinc-900 text-white text-[11px] font-mono px-2.5 py-1 rounded-md shadow-lg pointer-events-none z-50">
                侧栏宽度: {sidebarWidth}px
              </div>
            )}
          </div>
        )}
      </aside>
    </>
  );
};
