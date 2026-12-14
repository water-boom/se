import React, { useEffect, useMemo, useRef, useState } from 'react';
import { toast } from 'sonner';
import { kbStore } from '../../services/knowledgeBaseStore';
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
  LayoutTemplate,
  Network,
  Filter,
  LogOut,
  X,
} from 'lucide-react';
import { UserRole, WorkspaceSummary } from '@syncnote/shared';
import { DirectoryTree } from '../Tree/DirectoryTree';
import { ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';
import { CollabUser } from '../Editor/CollabEditor';
import { SettingsTab } from '../Settings/SettingsModal';
import { BrandMark } from '../BrandMark';
import { DocEmblemIcon } from '../Editor/emblems';
import {
  Button,
  Kbd,
  ScrollArea,
  Popover,
  PopoverTrigger,
  PopoverContent,
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
} from '../ui';
import { cn } from '../../lib/utils';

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
  onOpenTopology?: () => void;
  onToggleFocusMode: () => void;
  onSelectTagFilter: (tagId: string) => void;
  onSelectDoc: (docId: string) => void;
  onAddDoc: (parentId: string | null, isRestricted?: boolean) => void;
  onDuplicateDoc?: (docId: string) => void;
  onOpenTemplates?: (parentId?: string | null) => void;
  onMoveDoc: (
    docId: string,
    targetParentId: string | null,
    prevDocId?: string | null,
    nextDocId?: string | null,
  ) => void;
  onRenameDoc: (docId: string, newTitle: string) => Promise<boolean>;
  onDeleteDoc: (docId: string) => void;
  onToggleFavorite: (docId: string) => void;
  onToggleLock: (docId: string) => void;
  onToggleRestricted: (docId: string) => void;
  onOpenShare?: (docId: string) => void;
  onOpenTrash: () => void;
  onLogout: () => void;
  onSplitterMouseDown: (e: React.MouseEvent) => void;
  onChangeSidebarWidth?: (width: number) => void;
  onResetSidebarWidth: () => void;
}

export const LeftSidebar: React.FC<LeftSidebarProps> = ({
  isOpen,
  sidebarWidth,
  isResizing,
  activeWorkspace,
  allWorkspaces,
  selectedDocId,
  isCreatingDoc,
  favorites,
  tags,
  selectedTagFilter,
  treeData,
  filteredDocs,
  trashCount,
  currentUser,
  onCloseSidebar,
  onSelectWorkspace,
  onOpenNewWorkspace,
  onOpenSettings,
  onNavigateHome,
  onOpenSearch,
  onOpenTopology,
  onSelectTagFilter,
  onSelectDoc,
  onAddDoc,
  onDuplicateDoc,
  onOpenTemplates,
  onMoveDoc,
  onRenameDoc,
  onDeleteDoc,
  onToggleFavorite,
  onToggleLock,
  onToggleRestricted,
  onOpenShare,
  onOpenTrash,
  onLogout,
  onSplitterMouseDown,
  onChangeSidebarWidth,
  onResetSidebarWidth,
}) => {
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(max-width: 767px)').matches
      : false,
  );
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const wasMobileOpenRef = useRef(false);

  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return;
    const mq = window.matchMedia('(max-width: 767px)');
    const syncViewport = () => setIsMobileViewport(mq.matches);
    syncViewport();
    mq.addEventListener('change', syncViewport);
    return () => mq.removeEventListener('change', syncViewport);
  }, []);

  const isMobileDrawerOpen = isMobileViewport && isOpen;

  useEffect(() => {
    if (!isMobileDrawerOpen) {
      if (wasMobileOpenRef.current) {
        wasMobileOpenRef.current = false;
        const target =
          previousFocusRef.current?.isConnected
            ? previousFocusRef.current
            : document.querySelector<HTMLElement>('[aria-controls="noter-left-sidebar"]');
        target?.focus?.();
        previousFocusRef.current = null;
      }
      return;
    }

    wasMobileOpenRef.current = true;
    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    closeBtnRef.current?.focus({ preventScroll: true });

    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        onCloseSidebar();
      }
    };
    document.addEventListener('keydown', handleKeyDown);
    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isMobileDrawerOpen, onCloseSidebar]);

  // Deduplicate favorites defensively to prevent duplicate key warnings
  const draggingFavorite = useRef<string | null>(null);
  const movingFavorite = useRef(false);
  const moveFavorite = async (id: string, target: string, after: boolean) => {
    if (movingFavorite.current) return;
    movingFavorite.current = true;
    try {
      await kbStore.moveFavorite(id, target, after);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : '更新收藏排序失败');
    } finally {
      movingFavorite.current = false;
    }
  };
  const uniqueFavorites = useMemo(() => {
    const seen = new Set<string>();
    return favorites.filter((f) => {
      if (seen.has(f.id)) return false;
      seen.add(f.id);
      return true;
    });
  }, [favorites]);

  const activeTag = tags.find((t) => t.id === selectedTagFilter);
  const workspaceDisplayName = activeWorkspace?.name || '研发工坊';
  const switcherLabel = workspaceDisplayName.startsWith('Noter')
    ? workspaceDisplayName
    : `Noter · ${workspaceDisplayName}`;

  return (
    <>
      {isOpen && (
        <button
          type="button"
          tabIndex={-1}
          className={cn(
            'sn-sidebar-backdrop',
            isMobileDrawerOpen && 'fixed inset-0 z-40 block bg-black/40',
          )}
          aria-label="关闭侧边栏"
          onClick={onCloseSidebar}
        />
      )}
      <aside
        id="noter-left-sidebar"
        data-open={isOpen ? 'true' : 'false'}
        role={isMobileDrawerOpen ? 'dialog' : undefined}
        aria-modal={isMobileDrawerOpen ? 'true' : undefined}
        aria-label={isMobileDrawerOpen ? '主导航侧边栏' : undefined}
        aria-hidden={!isOpen}
        {...(!isOpen ? { inert: '' } : {})}
        style={{ '--sn-sidebar-width': `${sidebarWidth}px` } as React.CSSProperties}
        className={cn(
          'sn-sidebar-drawer relative flex h-full shrink-0 flex-col justify-between overflow-hidden bg-sidebar z-30',
          isMobileDrawerOpen && 'fixed inset-y-0 left-0 z-50 h-[100svh] shadow-float',
          isResizing ? 'transition-none select-none' : 'transition-[width] duration-200 ease-out',
          isOpen ? 'border-r border-line' : 'border-r-0',
        )}
      >
        <div className="sn-sidebar-drawer-inner flex h-full min-h-0 flex-col justify-between select-none">
          <div className="flex min-h-0 flex-1 flex-col">
            {/* Single Compact 48px Header: Brand + Workspace Switcher + Collapse */}
            <div className="flex h-12 shrink-0 items-center justify-between gap-1 border-b border-line px-2.5">
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <button
                    type="button"
                    aria-label="Noter 空间切换"
                    title={workspaceDisplayName}
                    className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-hover focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent/40"
                  >
                    <BrandMark />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1 text-[12.5px] font-semibold tracking-tight text-ink">
                        <span className="truncate" title={workspaceDisplayName}>
                          {switcherLabel}
                        </span>
                        <ChevronDown size={11} className="shrink-0 text-ink-subtle" />
                      </div>
                    </div>
                  </button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-60">
                  <DropdownMenuLabel>切换工作空间</DropdownMenuLabel>
                  {allWorkspaces.map((ws) => (
                    <DropdownMenuItem
                      key={ws.id}
                      onSelect={() => onSelectWorkspace(ws.id)}
                      className="justify-between"
                    >
                      <span className="flex items-center gap-2 truncate">
                        <DocEmblemIcon icon={ws.icon} size={13} className="text-ink-muted shrink-0" />
                        <span className="truncate">{ws.name}</span>
                      </span>
                      {ws.id === activeWorkspace?.id && (
                        <Check size={13} className="text-accent shrink-0" />
                      )}
                    </DropdownMenuItem>
                  ))}
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={onOpenNewWorkspace}
                    className="text-accent font-medium"
                  >
                    <FolderPlus size={13} />
                    <span>新建工作空间</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => onOpenSettings('members')}>
                    <Users size={13} className="text-ink-muted" />
                    <span>成员与权限矩阵</span>
                  </DropdownMenuItem>
                  <DropdownMenuItem onSelect={() => onOpenSettings('general')}>
                    <Settings size={13} className="text-ink-muted" />
                    <span>工作空间设置</span>
                  </DropdownMenuItem>
                </DropdownMenuContent>
              </DropdownMenu>

              <div className="flex items-center gap-0.5 shrink-0">
                {onOpenTemplates && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon"
                        onClick={() => onOpenTemplates(null)}
                        disabled={isCreatingDoc}
                        aria-label="从模板新建知识页面"
                      >
                        <LayoutTemplate size={14} />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>从团队模板新建</TooltipContent>
                  </Tooltip>
                )}

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => onAddDoc(null)}
                      disabled={isCreatingDoc}
                      aria-label="新建空白知识页"
                    >
                      <Plus size={14} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>新建空白知识页</TooltipContent>
                </Tooltip>

                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      ref={closeBtnRef}
                      variant="ghost"
                      size="icon"
                      onClick={onCloseSidebar}
                      aria-label="收起侧边栏"
                    >
                      <PanelLeftClose size={14} />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>收起侧边栏 (Ctrl+\)</TooltipContent>
                </Tooltip>
              </div>
            </div>

            {/* Quiet Quick Navigation Entries */}
            <div className="flex flex-col gap-0.5 px-2.5 pt-2.5 pb-1.5">
              <button
                type="button"
                onClick={onNavigateHome}
                className={cn(
                  'relative flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[12.5px] transition-colors',
                  !selectedDocId
                    ? 'bg-active font-medium text-ink before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[2px] before:rounded-full before:bg-accent'
                    : 'text-ink-muted hover:bg-hover hover:text-ink',
                )}
              >
                <LayoutDashboard
                  size={13.5}
                  className={!selectedDocId ? 'text-accent' : 'text-ink-subtle'}
                />
                <span>知识库门户</span>
              </button>

              <button
                type="button"
                onClick={onOpenSearch}
                className="flex w-full items-center justify-between rounded-md border border-line bg-surface px-2.5 py-1.5 text-[12px] text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
              >
                <span className="flex items-center gap-2 truncate">
                  <Search size={13} className="text-ink-subtle shrink-0" />
                  <span>全局检索</span>
                </span>
                <Kbd>Ctrl K</Kbd>
              </button>

              {onOpenTopology && (
                <button
                  type="button"
                  onClick={onOpenTopology}
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-[12.5px] text-ink-muted transition-colors hover:bg-hover hover:text-ink"
                >
                  <Network size={13.5} className="text-ink-subtle shrink-0" />
                  <span>知识拓扑图谱</span>
                </button>
              )}
            </div>

            {/* Scrollable Directory Partition using Radix ScrollArea */}
            <ScrollArea className="flex-1 min-h-0 px-2.5">
              <div className="py-1.5 pb-4">
                {/* Starred Section */}
                {uniqueFavorites.length > 0 && (
                  <div className="mb-3">
                    <div className="flex items-center justify-between px-2 py-1 text-[10.5px] font-medium uppercase tracking-widest text-ink-subtle">
                      <span>星标文稿</span>
                      <span className="font-mono-tabular text-[10px]">{uniqueFavorites.length}</span>
                    </div>
                    <div className="mt-0.5 flex flex-col gap-0.5">
                      {uniqueFavorites.map((fav, index) => {
                        const isFavActive = selectedDocId === fav.id;
                        return (
                          <button
                            key={fav.id}
                            type="button"
                            onClick={() => onSelectDoc(fav.id)}
                            draggable
                            onDragStart={(event) => {
                              draggingFavorite.current = fav.id;
                              event.dataTransfer.effectAllowed = 'move';
                              event.dataTransfer.setData('text/plain', fav.id);
                            }}
                            onDragEnd={() => { draggingFavorite.current = null; }}
                            onDragOver={(event) => {
                              if (draggingFavorite.current) event.preventDefault();
                            }}
                            onDrop={(event) => {
                              const source = draggingFavorite.current;
                              if (!source) return;
                              event.preventDefault();
                              const bounds = event.currentTarget.getBoundingClientRect();
                              void moveFavorite(source, fav.id, event.clientY > bounds.top + bounds.height / 2);
                              draggingFavorite.current = null;
                            }}
                            onKeyDown={(event) => {
                              if (!event.altKey || !['ArrowUp', 'ArrowDown'].includes(event.key)) return;
                              const after = event.key === 'ArrowDown';
                              const target = uniqueFavorites[index + (after ? 1 : -1)];
                              if (!target) return;
                              event.preventDefault();
                              void moveFavorite(fav.id, target.id, after);
                            }}
                            className={cn(
                              'relative flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-left text-[12.5px] transition-colors',
                              isFavActive
                                ? 'bg-active font-medium text-ink before:absolute before:left-0 before:top-1.5 before:bottom-1.5 before:w-[2px] before:rounded-full before:bg-accent'
                                : 'text-ink-muted hover:bg-hover hover:text-ink',
                            )}
                          >
                            <DocEmblemIcon
                              icon={fav.icon}
                              size={13}
                              className={isFavActive ? 'text-accent shrink-0' : 'text-ink-subtle shrink-0'}
                            />
                            <span
                              className="min-w-0 flex-1 truncate"
                              title={fav.title || '无标题知识页'}
                            >
                              {fav.title || '无标题知识页'}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Tag Filter Bar (Compact Popover Trigger instead of multi-row wrapping pills) */}
                {tags.length > 0 && (
                  <div className="mb-1.5 flex items-center justify-between px-1.5">
                    <Popover>
                      <PopoverTrigger asChild>
                        <button
                          type="button"
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                            activeTag
                              ? 'border-accent-border bg-accent-soft text-accent'
                              : 'border-transparent text-ink-subtle hover:bg-hover hover:text-ink',
                          )}
                        >
                          <Filter size={11} />
                          <span>{activeTag ? `标签：${activeTag.name}` : '按标签筛选'}</span>
                        </button>
                      </PopoverTrigger>
                      <PopoverContent align="start" className="w-52 p-1.5">
                        <div className="px-2 py-1 text-[10.5px] font-medium uppercase tracking-wider text-ink-subtle">
                          文档标签筛选
                        </div>
                        <button
                          type="button"
                          onClick={() => onSelectTagFilter('')}
                          className={cn(
                            'flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-xs transition-colors',
                            !selectedTagFilter
                              ? 'bg-active font-medium text-ink'
                              : 'text-ink-muted hover:bg-hover hover:text-ink',
                          )}
                        >
                          <span>全部文档</span>
                          {!selectedTagFilter && <Check size={12} className="text-accent" />}
                        </button>
                        {tags.map((t) => {
                          const active = selectedTagFilter === t.id;
                          return (
                            <button
                              key={t.id}
                              type="button"
                              onClick={() => onSelectTagFilter(active ? '' : t.id)}
                              className={cn(
                                'flex w-full items-center justify-between rounded-sm px-2 py-1.5 text-xs transition-colors',
                                active
                                  ? 'bg-accent-soft font-medium text-accent'
                                  : 'text-ink-muted hover:bg-hover hover:text-ink',
                              )}
                            >
                              <span className="flex items-center gap-2">
                                <span
                                  className="h-2 w-2 rounded-full shrink-0"
                                  style={{ backgroundColor: t.color }}
                                />
                                <span>{t.name}</span>
                              </span>
                              {active && <Check size={12} className="text-accent" />}
                            </button>
                          );
                        })}
                      </PopoverContent>
                    </Popover>

                    {activeTag && (
                      <button
                        type="button"
                        onClick={() => onSelectTagFilter('')}
                        title="清除筛选"
                        aria-label="清除标签筛选"
                        className="rounded p-0.5 text-ink-subtle hover:bg-hover hover:text-ink"
                      >
                        <X size={11} />
                      </button>
                    )}
                  </div>
                )}

                <DirectoryTree
                  nodes={selectedTagFilter ? filteredDocs : treeData}
                  selectedDocId={selectedDocId}
                  currentUserId={currentUser.id}
                  tags={tags}
                  canEditWorkspace={activeWorkspace?.role !== UserRole.VIEWER}
                  onSelectDoc={onSelectDoc}
                  onAddDoc={onAddDoc}
                  onDuplicateDoc={onDuplicateDoc}
                  isCreatingDoc={isCreatingDoc}
                  onMoveDoc={onMoveDoc}
                  onRenameDoc={onRenameDoc}
                  onDeleteDoc={onDeleteDoc}
                  onToggleFavorite={onToggleFavorite}
                  onToggleLock={onToggleLock}
                  onToggleRestricted={onToggleRestricted}
                  onOpenShare={onOpenShare}
                />
              </div>
            </ScrollArea>
          </div>

          {/* Quiet Footer: Trash + User Profile & Settings */}
          <div className="shrink-0 space-y-1 border-t border-line bg-sidebar px-2.5 py-2">
            <button
              type="button"
              onClick={onOpenTrash}
              className="flex w-full items-center justify-between rounded-md px-2 py-1.5 text-xs text-ink-muted transition-colors hover:bg-hover hover:text-ink"
            >
              <span className="flex items-center gap-2">
                <Trash2 size={13} className="text-ink-subtle" />
                <span>回收站</span>
              </span>
              {trashCount > 0 && (
                <span className="rounded bg-accent-soft px-1.5 py-0.5 font-mono-tabular text-[10.5px] font-semibold text-accent">
                  {trashCount}
                </span>
              )}
            </button>

            <div className="flex items-center justify-between gap-1 border-t border-line pt-2">
              <button
                type="button"
                onClick={() => onOpenSettings('profile')}
                className="flex min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-left transition-colors hover:bg-hover"
                title="个人基本资料"
              >
                <img
                  src={currentUser.avatar || '/avatars/slate.svg'}
                  alt={currentUser.name}
                  className="h-5 w-5 shrink-0 rounded-full border border-line object-cover"
                />
                <span className="truncate text-xs font-medium text-ink">{currentUser.name}</span>
              </button>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => onOpenSettings('general')}
                    aria-label="系统与空间设置"
                  >
                    <Settings size={13} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>系统与空间设置</TooltipContent>
              </Tooltip>

              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    onClick={onLogout}
                    aria-label="退出登录"
                  >
                    <LogOut size={13} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>退出登录</TooltipContent>
              </Tooltip>
            </div>
          </div>
        </div>

        {/* Hairline Resizable Splitter Handle */}
        {isOpen && (
          <div
            role="separator"
            tabIndex={0}
            aria-orientation="vertical"
            aria-label="调整侧边栏宽度（可用左右方向键或拖拽调节，Home 键复位）"
            aria-valuemin={210}
            aria-valuemax={420}
            aria-valuenow={sidebarWidth}
            onMouseDown={onSplitterMouseDown}
            onDoubleClick={onResetSidebarWidth}
            onKeyDown={(e) => {
              if (!onChangeSidebarWidth) return;
              if (e.key === 'ArrowLeft') {
                e.preventDefault();
                onChangeSidebarWidth(sidebarWidth - 12);
              } else if (e.key === 'ArrowRight') {
                e.preventDefault();
                onChangeSidebarWidth(sidebarWidth + 12);
              } else if (e.key === 'Home') {
                e.preventDefault();
                onResetSidebarWidth();
              }
            }}
            title="拖动调整侧栏宽度，双击或按 Home 复位至 260px"
            className={cn(
              'group absolute right-0 top-0 bottom-0 z-40 hidden md:flex w-2 cursor-col-resize items-center justify-center transition-colors focus-visible:outline-none focus-visible:bg-accent-soft',
              isResizing ? 'bg-accent-soft' : 'hover:bg-accent-soft',
            )}
          >
            <div
              className={cn(
                'h-full w-[1.5px] transition-colors',
                isResizing ? 'bg-accent' : 'group-hover:bg-accent/70 group-focus-visible:bg-accent',
              )}
            />
            {isResizing && (
              <div className="pointer-events-none fixed left-1/2 top-4 z-50 -translate-x-1/2 rounded-md border border-line-strong bg-[var(--nt-popover)] px-2.5 py-1 font-mono-tabular text-[11px] text-ink shadow-float">
                {sidebarWidth}px
              </div>
            )}
          </div>
        )}
      </aside>
    </>
  );
};
