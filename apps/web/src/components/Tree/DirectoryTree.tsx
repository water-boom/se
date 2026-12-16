import React, { useState, useRef, useEffect } from 'react';
import {
  ChevronRight,
  ChevronDown,
  FileText,
  Folder,
  FolderOpen,
  Plus,
  MoreHorizontal,
  Star,
  Edit2,
  Trash2,
  Copy,
  CopyPlus,
  Lock,
  Unlock,
  Shield,
  Share2,
} from 'lucide-react';
import { ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';
import { DocEmblemIcon } from '../Editor/emblems';
import { toast } from 'sonner';
import { copyTextToClipboard } from '../../lib/clipboard';
import { buildWorkspacePath } from '../../services/workspaceNavigation';
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from '../ui';

export interface DirectoryTreeProps {
  nodes: ExtendedDocNode[];
  selectedDocId: string | null;
  currentUserId?: string;
  tags?: TagItem[];
  canEditWorkspace?: boolean;
  onSelectDoc: (docId: string) => void;
  onAddDoc?: (parentId: string | null, isRestricted?: boolean) => void;
  onDuplicateDoc?: (docId: string) => void;
  isCreatingDoc?: boolean;
  onMoveDoc?: (
    docId: string,
    targetParentId: string | null,
    prevDocId?: string | null,
    nextDocId?: string | null,
  ) => void;
  onRenameDoc?: (docId: string, newTitle: string) => void;
  onDeleteDoc?: (docId: string) => void;
  onToggleFavorite?: (docId: string) => void;
  onToggleLock?: (docId: string) => void;
  onToggleRestricted?: (docId: string) => void;
  onOpenShare?: (docId: string) => void;
}

export function findNodeInTree(list: ExtendedDocNode[], id: string): ExtendedDocNode | null {
  for (const item of list) {
    if (item.id === id) return item;
    if (item.children) {
      const found = findNodeInTree(item.children as ExtendedDocNode[], id);
      if (found) return found;
    }
  }
  return null;
}

export function isDescendantNode(node: ExtendedDocNode, targetId: string): boolean {
  if (node.id === targetId) return true;
  return (node.children as ExtendedDocNode[])?.some((child) => isDescendantNode(child, targetId)) ?? false;
}

export function calculateDropDestination(
  nodes: ExtendedDocNode[],
  draggedId: string,
  targetId: string,
  dropPosition: 'inside' | 'top' | 'bottom',
): {
  targetParentId: string | null;
  prevDocId: string | null;
  nextDocId: string | null;
} | null {
  if (!draggedId || !targetId || draggedId === targetId) return null;
  const draggedNode = findNodeInTree(nodes, draggedId);
  const targetNode = findNodeInTree(nodes, targetId);
  if (!draggedNode || !targetNode) return null;
  if (isDescendantNode(draggedNode, targetId)) return null;

  if (dropPosition === 'inside') {
    const targetParentId = targetId;
    const children = ((targetNode.children as ExtendedDocNode[]) || []).filter((n) => n.id !== draggedId);
    const prevDocId = children.length > 0 ? children[children.length - 1].id : null;
    const nextDocId = null;
    return { targetParentId, prevDocId, nextDocId };
  }

  // 'top' or 'bottom'
  const targetParentId = targetNode.parentId ?? null;
  let siblings: ExtendedDocNode[];
  if (targetParentId) {
    const parentNode = findNodeInTree(nodes, targetParentId);
    siblings = ((parentNode?.children as ExtendedDocNode[]) || []).filter((n) => n.id !== draggedId);
  } else {
    const isTargetRestricted = Boolean(targetNode.isRestricted);
    const partition = nodes.filter((n) => Boolean(n.isRestricted) === isTargetRestricted);
    const rootSiblings = partition.some((n) => n.id === targetId) ? partition : nodes;
    siblings = rootSiblings.filter((n) => n.id !== draggedId);
  }

  const targetIdx = siblings.findIndex((n) => n.id === targetId);
  if (targetIdx === -1) {
    return { targetParentId, prevDocId: null, nextDocId: null };
  }

  let prevDocId: string | null = null;
  let nextDocId: string | null = null;

  if (dropPosition === 'top') {
    prevDocId = targetIdx > 0 ? siblings[targetIdx - 1].id : null;
    nextDocId = siblings[targetIdx].id;
  } else {
    // 'bottom'
    prevDocId = siblings[targetIdx].id;
    nextDocId = targetIdx < siblings.length - 1 ? siblings[targetIdx + 1].id : null;
  }

  return { targetParentId, prevDocId, nextDocId };
}

export const DirectoryTree: React.FC<DirectoryTreeProps> = ({
  nodes,
  selectedDocId,
  currentUserId,
  tags: _tags = [],
  canEditWorkspace = true,
  onSelectDoc,
  onAddDoc,
  onDuplicateDoc,
  isCreatingDoc = false,
  onMoveDoc,
  onRenameDoc,
  onDeleteDoc,
  onToggleFavorite,
  onToggleLock,
  onToggleRestricted,
  onOpenShare,
}) => {
  const [isTeamSectionOpen, setIsTeamSectionOpen] = useState(true);
  const [isPrivateSectionOpen, setIsPrivateSectionOpen] = useState(true);
  const [expandedIds, setExpandedIds] = useState<Set<string>>(() => {
    // Default expand root nodes
    return new Set(nodes.map((n) => n.id));
  });
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [dropPosition, setDropPosition] = useState<'inside' | 'top' | 'bottom' | null>(null);

  // Rename state
  const [renamingId, setRenamingId] = useState<string | null>(null);
  const [renamingTitle, setRenamingTitle] = useState<string>('');
  const renameInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (renamingId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [renamingId]);

  const toggleExpand = (id: string, e: React.MouseEvent) => {
    e.stopPropagation();
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) {
        next.delete(id);
      } else {
        next.add(id);
      }
      return next;
    });
  };

  const handleStartRename = (node: ExtendedDocNode, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setRenamingId(node.id);
    setRenamingTitle(node.title || '');
  };

  const handleFinishRename = (docId: string) => {
    if (renamingTitle.trim()) {
      onRenameDoc?.(docId, renamingTitle.trim());
    }
    setRenamingId(null);
  };

  const isDescendant = (node: ExtendedDocNode, targetId: string): boolean => {
    return isDescendantNode(node, targetId);
  };

  const findNodeInList = (list: ExtendedDocNode[], id: string): ExtendedDocNode | null => {
    return findNodeInTree(list, id);
  };

  const teamNodes = nodes.filter((n) => !n.isRestricted);
  const privateNodes = nodes.filter((n) => n.isRestricted);

  const getVisibleNodes = (): ExtendedDocNode[] => {
    const list: ExtendedDocNode[] = [];
    const walk = (nodesToWalk: ExtendedDocNode[]) => {
      for (const n of nodesToWalk) {
        list.push(n);
        if (expandedIds.has(n.id) && n.children && (n.children as ExtendedDocNode[]).length > 0) {
          walk(n.children as ExtendedDocNode[]);
        }
      }
    };
    if (isTeamSectionOpen) walk(teamNodes);
    if (isPrivateSectionOpen) walk(privateNodes);
    return list;
  };

  const handleNodeKeyDown = (node: ExtendedDocNode, e: React.KeyboardEvent) => {
    if (renamingId) return;
    const hasChildren = Boolean(node.children && (node.children as ExtendedDocNode[]).length > 0);
    const isExpanded = expandedIds.has(node.id);

    if (e.key === 'ArrowRight') {
      e.preventDefault();
      if (hasChildren && !isExpanded) {
        setExpandedIds((prev) => new Set(prev).add(node.id));
      } else if (hasChildren && isExpanded) {
        const firstChild = (node.children as ExtendedDocNode[])[0];
        if (firstChild) {
          const el = document.querySelector<HTMLElement>(`[data-doc-id="${firstChild.id}"]`);
          el?.focus();
        }
      }
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      if (hasChildren && isExpanded) {
        setExpandedIds((prev) => {
          const next = new Set(prev);
          next.delete(node.id);
          return next;
        });
      } else if (node.parentId) {
        const parentEl = document.querySelector<HTMLElement>(`[data-doc-id="${node.parentId}"]`);
        parentEl?.focus();
      }
    } else if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const visible = getVisibleNodes();
      const idx = visible.findIndex((n) => n.id === node.id);
      if (idx !== -1) {
        const targetIdx = e.key === 'ArrowDown' ? Math.min(visible.length - 1, idx + 1) : Math.max(0, idx - 1);
        const targetNode = visible[targetIdx];
        if (targetNode) {
          const el = document.querySelector<HTMLElement>(`[data-doc-id="${targetNode.id}"]`);
          el?.focus();
        }
      }
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onSelectDoc(node.id);
    } else if (e.key === 'F2') {
      e.preventDefault();
      handleStartRename(node);
    }
  };

  const handleDragStart = (id: string, e: React.DragEvent) => {
    e.stopPropagation();
    setDraggedId(id);
    e.dataTransfer.setData('text/plain', id);
  };

  const handleDragOver = (id: string, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (draggedId === id) return;

    if (draggedId) {
      const draggedNode = findNodeInList(nodes, draggedId);
      if (draggedNode && isDescendant(draggedNode, id)) {
        return; // Prevent dragging into own subtree
      }
    }

    const rect = e.currentTarget.getBoundingClientRect();
    const offsetY = e.clientY - rect.top;
    const height = rect.height;

    let position: 'inside' | 'top' | 'bottom' = 'inside';
    if (offsetY < height * 0.25) {
      position = 'top';
    } else if (offsetY > height * 0.75) {
      position = 'bottom';
    } else {
      position = 'inside';
    }

    setDragOverId(id);
    setDropPosition(position);
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.stopPropagation();
    setDragOverId(null);
    setDropPosition(null);
  };

  const handleDrop = (targetId: string, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (draggedId && dropPosition) {
      const dest = calculateDropDestination(nodes, draggedId, targetId, dropPosition);
      if (dest) {
        onMoveDoc?.(draggedId, dest.targetParentId, dest.prevDocId, dest.nextDocId);
      }
    }
    setDraggedId(null);
    setDragOverId(null);
    setDropPosition(null);
  };

  const renderNode = (node: ExtendedDocNode, level = 0) => {
    const isExpanded = expandedIds.has(node.id);
    const isSelected = selectedDocId === node.id;
    const hasChildren = Boolean(node.children && node.children.length > 0);
    const isOver = dragOverId === node.id;
    const isRenaming = renamingId === node.id;

    const isNodeLockedByMe = Boolean(
      node.isLocked &&
        (node.lockedBy === currentUserId ||
          node.lockedBy === 'user-current' ||
          (currentUserId && node.lockedBy === currentUserId))
    );
    const isNodeLockedByOther = Boolean(node.isLocked && !isNodeLockedByMe);

    return (
      <div key={node.id} className="relative select-none text-sm font-normal">
        {/* Drop indicator top */}
        {isOver && dropPosition === 'top' && (
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-[var(--nt-accent)] shadow-[0_0_8px_var(--nt-accent-border)] rounded-full z-10 flex items-center justify-between pointer-events-none">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--nt-accent)] -ml-0.5" />
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--nt-accent)] -mr-0.5" />
          </div>
        )}

        <div
          role="treeitem"
          aria-level={level + 1}
          aria-expanded={hasChildren ? isExpanded : undefined}
          aria-selected={isSelected}
          tabIndex={isSelected ? 0 : -1}
          data-doc-id={node.id}
          onKeyDown={(e) => handleNodeKeyDown(node, e)}
          draggable={!isRenaming && !isNodeLockedByOther}
          onDragStart={(e) => handleDragStart(node.id, e)}
          onDragOver={(e) => handleDragOver(node.id, e)}
          onDragLeave={handleDragLeave}
          onDrop={(e) => handleDrop(node.id, e)}
          onClick={() => {
            if (!isRenaming) onSelectDoc(node.id);
          }}
          onDoubleClick={(e) => handleStartRename(node, e)}
          style={{ paddingLeft: `${level * 12 + 6}px` }}
          className={`nt-tree-row group relative flex w-full min-w-0 items-center pr-2 py-1.5 my-0.5 cursor-pointer rounded-[6px] text-[12.5px] transition-colors duration-150 outline-none ${
            isSelected
              ? 'is-selected'
              : 'text-[var(--nt-muted)] hover:bg-[var(--nt-hover)] hover:text-[var(--nt-ink)]'
          } ${isOver && dropPosition === 'inside' ? 'outline outline-2 outline-[var(--nt-accent)] bg-[var(--nt-accent-soft)]' : ''}`}
        >
          {/* Collapse/Expand Toggle */}
          <button
            type="button"
            aria-label={isExpanded ? '收起子页面' : '展开子页面'}
            onClick={(e) => toggleExpand(node.id, e)}
            className={`w-4 h-4 mr-0.5 flex shrink-0 items-center justify-center text-[var(--nt-subtle)] hover:text-[var(--nt-ink)] rounded ${
              hasChildren ? 'visible' : 'invisible'
            }`}
          >
            {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>

          {/* Monochrome Node Icon / Geometric Emblem */}
          <span className="mr-1.5 flex items-center justify-center flex-shrink-0 w-4 h-4 text-[var(--nt-subtle)] group-hover:text-[var(--nt-ink)]">
            {node.icon && node.icon !== '📄' ? (
              <DocEmblemIcon
                icon={node.icon}
                size={13.5}
                className={isSelected ? 'text-[var(--nt-accent)]' : 'text-[var(--nt-muted)]'}
              />
            ) : hasChildren ? (
              isExpanded ? (
                <FolderOpen size={13.5} strokeWidth={1.5} className="text-[var(--nt-muted)]" />
              ) : (
                <Folder size={13.5} strokeWidth={1.5} className="text-[var(--nt-subtle)]" />
              )
            ) : (
              <FileText size={13.5} strokeWidth={1.5} className={isSelected ? 'text-[var(--nt-accent)]' : 'text-[var(--nt-subtle)]'} />
            )}
          </span>

          {/* Title or Inline Rename Input */}
          {isRenaming ? (
            <input
              ref={renameInputRef}
              type="text"
              value={renamingTitle}
              onChange={(e) => setRenamingTitle(e.target.value)}
              onKeyDown={(e) => {
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key === 'Enter') handleFinishRename(node.id);
                if (e.key === 'Escape') setRenamingId(null);
              }}
              onBlur={() => handleFinishRename(node.id)}
              className="nt-input flex-1 px-1.5 py-0.5 text-xs min-w-0"
            />
          ) : (
            <span
              className="truncate flex-1 text-[12.5px] min-w-0"
              title={node.title || '无标题文稿'}
            >
              {node.title || '无标题文稿'}
            </span>
          )}

          {/* Subtle Monochrome Indicators: Restricted, Favorite & Lock */}
          <div className="flex items-center gap-1 ml-1 flex-shrink-0">
            {node.isRestricted && (
              <span title="私人草稿（仅自己可见）" className="flex items-center">
                <Shield size={10.5} className="text-[var(--nt-subtle)]" />
              </span>
            )}
            {node.isFavorite && (
              <Star size={10.5} className="text-[var(--nt-accent)] fill-[var(--nt-accent)] opacity-80" />
            )}
            {node.isLocked && (
              <span
                title={
                  isNodeLockedByMe
                    ? '已定稿锁定（我）'
                    : '已定稿锁定'
                }
                className="flex items-center"
              >
                <Lock size={10.5} className="text-[var(--nt-accent)]" />
              </span>
            )}
          </div>

          {/* Hover Quick Actions */}
          <div
            className="hidden group-hover:flex group-focus-within:flex items-center gap-0.5 ml-1 flex-shrink-0"
            onClick={(e) => e.stopPropagation()}
          >
            <button
              type="button"
              aria-label="新建子页面"
              title="新建子页面"
              disabled={isCreatingDoc}
              onClick={(e) => {
                e.stopPropagation();
                onAddDoc?.(node.id);
                setExpandedIds((prev) => new Set(prev).add(node.id));
              }}
              className="p-0.5 hover:bg-hover rounded text-ink-subtle hover:text-ink"
            >
              <Plus size={13} />
            </button>

            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="页面操作菜单"
                  title="操作菜单"
                  onClick={(e) => e.stopPropagation()}
                  className="p-0.5 hover:bg-hover rounded text-ink-subtle hover:text-ink"
                >
                  <MoreHorizontal size={13} />
                </button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="start" side="right" className="w-52">
                <DropdownMenuLabel className="truncate font-medium normal-case tracking-normal text-ink-muted">
                  {node.title || '无标题文稿'}
                </DropdownMenuLabel>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={() => onToggleFavorite?.(node.id)}>
                  <Star
                    size={13}
                    className={node.isFavorite ? 'text-accent fill-accent' : 'text-ink-subtle'}
                  />
                  <span>{node.isFavorite ? '取消星标收藏' : '加入星标收藏'}</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => handleStartRename(node)}>
                  <Edit2 size={13} className="text-ink-subtle" />
                  <span>重命名 (F2)</span>
                </DropdownMenuItem>
                <DropdownMenuItem
                  onSelect={async () => {
                    const url = `${window.location.origin}${buildWorkspacePath(node.workspaceId, node.id)}`;
                    const copied = await copyTextToClipboard(url);
                    if (copied) {
                      toast.success('已复制页面链接');
                    } else {
                      toast.error('复制失败：请检查浏览器剪贴板权限或复制地址栏链接');
                    }
                  }}
                >
                  <Copy size={13} className="text-ink-subtle" />
                  <span>复制页面链接</span>
                </DropdownMenuItem>
                {canEditWorkspace && onDuplicateDoc && (
                  <DropdownMenuItem onSelect={() => onDuplicateDoc(node.id)}>
                    <CopyPlus size={13} className="text-ink-subtle" />
                    <span>复制为新页面</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuItem onSelect={() => onOpenShare?.(node.id)}>
                  <Share2 size={13} className="text-ink-subtle" />
                  <span>外链分享与权限</span>
                </DropdownMenuItem>
                <DropdownMenuItem onSelect={() => onToggleRestricted?.(node.id)}>
                  <Shield
                    size={13}
                    className={node.isRestricted ? 'text-accent' : 'text-ink-subtle'}
                  />
                  <span>
                    {node.isRestricted ? '取消受限页面（按空间成员）' : '设为受限页面（仅白名单）'}
                  </span>
                </DropdownMenuItem>
                {node.isLocked ? (
                  isNodeLockedByMe ? (
                    <DropdownMenuItem
                      onSelect={() => onToggleLock?.(node.id)}
                      className="text-accent"
                    >
                      <Unlock size={13} className="text-accent" />
                      <span>解除定稿锁定</span>
                    </DropdownMenuItem>
                  ) : (
                    <DropdownMenuItem disabled>
                      <Lock size={13} className="text-rose-500" />
                      <span>已定稿锁定（只读保护中）</span>
                    </DropdownMenuItem>
                  )
                ) : (
                  <DropdownMenuItem onSelect={() => onToggleLock?.(node.id)}>
                    <Lock size={13} className="text-ink-subtle" />
                    <span>定稿治理锁定</span>
                  </DropdownMenuItem>
                )}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  disabled={isNodeLockedByOther}
                  onSelect={() => {
                    if (isNodeLockedByOther) {
                      toast.error('该文档已定稿锁定，暂不可移入回收站');
                      return;
                    }
                    onDeleteDoc?.(node.id);
                  }}
                  className="text-rose-600 dark:text-rose-400"
                >
                  <Trash2 size={13} />
                  <span>移入回收站</span>
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        {/* Drop indicator bottom */}
        {isOver && dropPosition === 'bottom' && (
          <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-[var(--nt-accent)] shadow-[0_0_8px_var(--nt-accent-border)] rounded-full z-10 flex items-center justify-between pointer-events-none">
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--nt-accent)] -ml-0.5" />
            <span className="w-1.5 h-1.5 rounded-full bg-[var(--nt-accent)] -mr-0.5" />
          </div>
        )}

        {/* Children Render with Smooth CSS Grid Transition and Vertical Connector Guide Lines */}
        {hasChildren && (
          <div
            role="group"
            className={`grid transition-all duration-200 ease-in-out ${
              isExpanded ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0 pointer-events-none'
            }`}
          >
            <div className="overflow-hidden min-w-0 w-full flex flex-col relative">
              {/* Vertical connector guide line for nested children */}
              <div
                className="absolute top-0 bottom-1 border-l border-[var(--nt-line)] pointer-events-none"
                style={{ left: `${level * 12 + 13}px` }}
              />
              {(node.children as ExtendedDocNode[]).map((child) => renderNode(child, level + 1))}
            </div>
          </div>
        )}
      </div>
    );
  };

  return (
    <div role="tree" aria-label="知识库目录树" className="flex w-full min-w-0 flex-col space-y-3 py-1">
      {/* 1. Team Knowledge Bases Section */}
      <div role="group" aria-label="团队文档" className="flex flex-col">
        <div className="flex items-center justify-between px-1.5 py-1 text-[10.5px] font-medium text-[var(--nt-subtle)] uppercase tracking-widest group">
          <button
            type="button"
            onClick={() => setIsTeamSectionOpen((prev) => !prev)}
            className="flex items-center gap-1 hover:text-[var(--nt-ink)] transition-colors"
          >
            {isTeamSectionOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            <span>知识库目录</span>
            <span className="font-mono-tabular text-[10px] opacity-80">({teamNodes.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onAddDoc?.(null, false)}
            className="hover:text-[var(--nt-ink)] text-[var(--nt-subtle)] p-0.5 rounded hover:bg-[var(--nt-hover)] opacity-70 group-hover:opacity-100 transition-opacity"
            title="新建团队文档"
          >
            <Plus size={13} />
          </button>
        </div>

        {isTeamSectionOpen && (
          <div className="flex flex-col space-y-0.5 mt-0.5">
            {teamNodes.length === 0 ? (
              <div className="text-[11px] text-[var(--nt-subtle)] px-3 py-2 text-center bg-[var(--nt-surface)] rounded-md border border-dashed border-[var(--nt-line)] mx-1">
                暂无团队文档
              </div>
            ) : (
              teamNodes.map((node) => renderNode(node, 0))
            )}
          </div>
        )}
      </div>

      {/* 2. Private & Drafts Section */}
      <div role="group" aria-label="我的私人草稿" className="flex flex-col">
        <div className="flex items-center justify-between px-1.5 py-1 text-[10.5px] font-medium text-[var(--nt-subtle)] uppercase tracking-widest group">
          <button
            type="button"
            onClick={() => setIsPrivateSectionOpen((prev) => !prev)}
            className="flex items-center gap-1 hover:text-[var(--nt-ink)] transition-colors"
          >
            {isPrivateSectionOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            <span>私人草稿</span>
            <span className="font-mono-tabular text-[10px] opacity-80">({privateNodes.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onAddDoc?.(null, true)}
            className="hover:text-[var(--nt-ink)] text-[var(--nt-subtle)] p-0.5 rounded hover:bg-[var(--nt-hover)] opacity-70 group-hover:opacity-100 transition-opacity"
            title="新建私人草稿 (仅自己可见)"
          >
            <Plus size={13} />
          </button>
        </div>

        {isPrivateSectionOpen && (
          <div className="flex flex-col space-y-0.5 mt-0.5">
            {privateNodes.length === 0 ? (
              <div className="text-[11px] text-[var(--nt-subtle)] px-3 py-1.5 text-center">
                暂无私人草稿
              </div>
            ) : (
              privateNodes.map((node) => renderNode(node, 0))
            )}
          </div>
        )}
      </div>

    </div>
  );
};
