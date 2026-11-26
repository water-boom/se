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
  Lock,
  Unlock,
  Shield,
  BookOpen,
} from 'lucide-react';
import { ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';

export interface DirectoryTreeProps {
  nodes: ExtendedDocNode[];
  selectedDocId: string | null;
  currentUserId?: string;
  tags?: TagItem[];
  onSelectDoc: (docId: string) => void;
  onAddDoc?: (parentId: string | null, isRestricted?: boolean) => void;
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
  tags = [],
  onSelectDoc,
  onAddDoc,
  isCreatingDoc = false,
  onMoveDoc,
  onRenameDoc,
  onDeleteDoc,
  onToggleFavorite,
  onToggleLock,
  onToggleRestricted,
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

  // Dropdown menu state
  const [menuDocId, setMenuDocId] = useState<string | null>(null);
  const [menuPos, setMenuPos] = useState<{ x: number; y: number } | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (renamingId && renameInputRef.current) {
      renameInputRef.current.focus();
      renameInputRef.current.select();
    }
  }, [renamingId]);

  // Click outside to close context menu
  useEffect(() => {
    const handleOutsideClick = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setMenuDocId(null);
        setMenuPos(null);
      }
    };
    window.addEventListener('click', handleOutsideClick);
    return () => window.removeEventListener('click', handleOutsideClick);
  }, []);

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
    setMenuDocId(null);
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

  const handleOpenMenu = (node: ExtendedDocNode, e: React.MouseEvent) => {
    e.stopPropagation();
    const rect = e.currentTarget.getBoundingClientRect();
    setMenuPos({ x: rect.right + 4, y: rect.top });
    setMenuDocId(node.id);
  };

  const renderNode = (node: ExtendedDocNode, level = 0) => {
    const isExpanded = expandedIds.has(node.id);
    const isSelected = selectedDocId === node.id;
    const hasChildren = Boolean(node.children && node.children.length > 0);
    const isOver = dragOverId === node.id;
    const isRenaming = renamingId === node.id;

    // Tags lookup
    const nodeTags = (node.tags || [])
      .map((tagId) => tags.find((t) => t.id === tagId))
      .filter(Boolean) as TagItem[];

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
          <div className="absolute top-0 left-0 right-0 h-[2px] bg-[#287d67] shadow-[0_0_8px_rgba(40,125,103,0.7)] rounded-full z-10 flex items-center justify-between pointer-events-none">
            <span className="w-1.5 h-1.5 rounded-full bg-[#287d67] -ml-0.5 shadow-[0_0_4px_#287d67]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#287d67] -mr-0.5 shadow-[0_0_4px_#287d67]" />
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
          style={{ paddingLeft: `${level * 16 + 8}px` }}
          className={`group flex items-center pr-2 py-1 my-0.5 cursor-pointer rounded-md text-xs transition-colors duration-150 outline-none focus-visible:ring-1 focus-visible:ring-[#287d67] ${
            isSelected
              ? 'bg-[#e6f0e8] text-[#195a47] font-semibold'
              : 'text-[#78867d] hover:bg-[#e6f0e8] hover:text-[#203d32]'
          } ${isOver && dropPosition === 'inside' ? 'outline outline-2 outline-[#287d67] bg-[#e6f0e8] ring-1 ring-[#287d67]/30 shadow-[0_0_8px_rgba(40,125,103,0.2)]' : ''}`}
        >
          {/* Collapse/Expand Toggle */}
          <button
            type="button"
            onClick={(e) => toggleExpand(node.id, e)}
            className={`w-4 h-4 mr-0.5 flex items-center justify-center text-[#9aa59d] hover:text-[#263c35] rounded ${
              hasChildren ? 'visible' : 'invisible'
            }`}
          >
            {isExpanded ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
          </button>

          {/* Node Icon */}
          <span className="mr-1.5 flex items-center justify-center flex-shrink-0 w-4 h-4 text-[#9aa59d] group-hover:text-[#263c35]">
            {node.icon ? (
              <span className="leading-none text-sm select-none">{node.icon}</span>
            ) : hasChildren ? (
              isExpanded ? (
                <FolderOpen size={14} className="text-[#748079]" />
              ) : (
                <Folder size={14} className="text-[#9aa59d]" />
              )
            ) : (
              <FileText size={14} className={isSelected ? 'text-[#263c35]' : 'text-[#9aa59d]'} />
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
              className="flex-1 px-1.5 py-0.5 text-xs bg-white border border-[#287d67] rounded outline-none text-[#263c35] shadow-2xs min-w-0"
            />
          ) : (
            <span className="truncate flex-1 text-xs min-w-0">{node.title || '无标题文档'}</span>
          )}

          {/* Indicators: Restricted, Favorite & Lock */}
          <div className="flex items-center gap-1 ml-1 flex-shrink-0">
            {node.isRestricted && (
              <span title="私人草稿（仅自己可见）" className="flex items-center">
                <Shield size={11} className="text-blue-500" />
              </span>
            )}
            {node.isFavorite && (
              <Star size={11} className="text-amber-500 fill-amber-500" />
            )}
            {node.isLocked && (
              <span
                title={
                  isNodeLockedByMe
                    ? '你正在专心编辑此文档'
                    : '其他成员正在编辑此文档（保护中）'
                }
                className="flex items-center"
              >
                <Lock
                  size={11}
                  className={isNodeLockedByMe ? 'text-amber-600' : 'text-rose-500'}
                />
              </span>
            )}
            {nodeTags.slice(0, 1).map((tag) => (
              <span
                key={tag.id}
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: tag.color }}
                title={`标签: ${tag.name}`}
              />
            ))}
          </div>

          {/* Hover Quick Actions */}
          <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 ml-1 transition-opacity flex-shrink-0">
            <button
              type="button"
              title="新建子页面"
              disabled={isCreatingDoc}
              onClick={(e) => {
                e.stopPropagation();
                onAddDoc?.(node.id);
                setExpandedIds((prev) => new Set(prev).add(node.id));
              }}
              className="p-0.5 hover:bg-[rgba(55,53,47,0.08)] rounded text-[#9aa59d] hover:text-[#263c35]"
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              title="操作菜单"
              onClick={(e) => handleOpenMenu(node, e)}
              className="p-0.5 hover:bg-[rgba(55,53,47,0.08)] rounded text-[#9aa59d] hover:text-[#263c35]"
            >
              <MoreHorizontal size={13} />
            </button>
          </div>
        </div>

        {/* Drop indicator bottom */}
        {isOver && dropPosition === 'bottom' && (
          <div className="absolute bottom-0 left-0 right-0 h-[2px] bg-[#287d67] shadow-[0_0_8px_rgba(40,125,103,0.7)] rounded-full z-10 flex items-center justify-between pointer-events-none">
            <span className="w-1.5 h-1.5 rounded-full bg-[#287d67] -ml-0.5 shadow-[0_0_4px_#287d67]" />
            <span className="w-1.5 h-1.5 rounded-full bg-[#287d67] -mr-0.5 shadow-[0_0_4px_#287d67]" />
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
            <div className="overflow-hidden flex flex-col relative">
              {/* Vertical connector guide line for nested children */}
              <div
                className="absolute top-0 bottom-1 border-l border-[#e2e8e1] pointer-events-none"
                style={{ left: `${level * 16 + 15}px` }}
              />
              {(node.children as ExtendedDocNode[]).map((child) => renderNode(child, level + 1))}
            </div>
          </div>
        )}
      </div>
    );
  };

  const activeMenuDoc = menuDocId ? findNodeInList(nodes, menuDocId) : null;

  return (
    <div role="tree" aria-label="知识库目录树" className="flex flex-col space-y-3 py-1">
      {/* 1. Team Knowledge Bases Section */}
      <div role="group" aria-label="团队文档" className="flex flex-col">
        <div className="flex items-center justify-between px-1.5 py-1 text-[10px] font-semibold text-[#9aa59d] uppercase tracking-wider group">
          <button
            type="button"
            onClick={() => setIsTeamSectionOpen((prev) => !prev)}
            className="flex items-center gap-1 hover:text-[#263c35] transition-colors"
          >
            {isTeamSectionOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            <BookOpen size={11} />
            <span>团队文档 ({teamNodes.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onAddDoc?.(null, false)}
            className="hover:text-[#263c35] text-[#9aa59d] p-0.5 rounded hover:bg-[rgba(55,53,47,0.08)] opacity-70 group-hover:opacity-100 transition-opacity"
            title="新建团队文档"
          >
            <Plus size={13} />
          </button>
        </div>

        {isTeamSectionOpen && (
          <div className="flex flex-col space-y-0.5 mt-0.5">
            {teamNodes.length === 0 ? (
              <div className="text-[11px] text-[#9aa59d] px-3 py-2 text-center bg-gray-50/50 rounded-md border border-dashed border-gray-200 mx-1">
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
        <div className="flex items-center justify-between px-1.5 py-1 text-[10px] font-semibold text-[#9aa59d] uppercase tracking-wider group">
          <button
            type="button"
            onClick={() => setIsPrivateSectionOpen((prev) => !prev)}
            className="flex items-center gap-1 hover:text-[#263c35] transition-colors"
          >
            {isPrivateSectionOpen ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            <Shield size={11} className="text-blue-500" />
            <span>我的私人草稿 ({privateNodes.length})</span>
          </button>
          <button
            type="button"
            onClick={() => onAddDoc?.(null, true)}
            className="hover:text-[#263c35] text-[#9aa59d] p-0.5 rounded hover:bg-[rgba(55,53,47,0.08)] opacity-70 group-hover:opacity-100 transition-opacity"
            title="新建私人草稿 (仅自己可见)"
          >
            <Plus size={13} />
          </button>
        </div>

        {isPrivateSectionOpen && (
          <div className="flex flex-col space-y-0.5 mt-0.5">
            {privateNodes.length === 0 ? (
              <div className="text-[11px] text-[#9aa59d] px-3 py-1.5 text-center text-gray-400">
                暂无私人草稿
              </div>
            ) : (
              privateNodes.map((node) => renderNode(node, 0))
            )}
          </div>
        )}
      </div>

      {/* Node Context Menu */}
      {menuPos && activeMenuDoc && (
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: `${Math.min(window.innerHeight - 200, menuPos.y)}px`,
            left: `${Math.min(window.innerWidth - 180, menuPos.x)}px`,
          }}
          className="z-50 w-48 bg-white/95 backdrop-blur-md border border-[#e2e8e1] rounded-xl shadow-[0_12px_36px_-6px_rgba(28,63,45,0.18)] py-1.5 text-xs text-[#203d32] animate-in fade-in zoom-in-95 duration-100"
        >
          <div className="px-3 py-1.5 border-b border-[#e2e8e1] font-semibold text-[#78867d] truncate">
            {activeMenuDoc.title || '无标题文档'}
          </div>

          <button
            type="button"
            onClick={() => {
              onToggleFavorite?.(activeMenuDoc.id);
              setMenuDocId(null);
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[#e6f0e8] hover:text-[#195a47] transition-colors duration-150"
          >
            <Star
              size={14}
              className={activeMenuDoc.isFavorite ? 'text-amber-500 fill-amber-500' : 'text-[#78867d]'}
            />
            <span>{activeMenuDoc.isFavorite ? '取消收藏' : '加入收藏夹'}</span>
          </button>

          <button
            type="button"
            onClick={(e) => handleStartRename(activeMenuDoc, e)}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[#e6f0e8] hover:text-[#195a47] transition-colors duration-150"
          >
            <Edit2 size={14} className="text-[#78867d]" />
            <span>重命名 (Enter)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText?.(window.location.href);
              setMenuDocId(null);
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[#e6f0e8] hover:text-[#195a47] transition-colors duration-150"
          >
            <Copy size={14} className="text-[#78867d]" />
            <span>复制页面链接</span>
          </button>

          {/* Privacy & Restriction Toggle */}
          <button
            type="button"
            onClick={() => {
              onToggleRestricted?.(activeMenuDoc.id);
              setMenuDocId(null);
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[#e6f0e8] hover:text-[#195a47] transition-colors duration-150"
          >
            <Shield
              size={14}
              className={activeMenuDoc.isRestricted ? 'text-blue-500' : 'text-[#78867d]'}
            />
            <span>{activeMenuDoc.isRestricted ? '转为团队文档' : '设为私人草稿 (仅自己可见)'}</span>
          </button>

          {/* Exclusive Lease Lock Toggle */}
          {activeMenuDoc.isLocked ? (
            activeMenuDoc.lockedBy === currentUserId || activeMenuDoc.lockedBy === 'user-current' ? (
              <button
                type="button"
                onClick={() => {
                  onToggleLock?.(activeMenuDoc.id);
                  setMenuDocId(null);
                }}
                className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[#e6f0e8] text-amber-800 transition-colors duration-150"
              >
                <Unlock size={14} className="text-amber-600" />
                <span>退出专心编辑模式</span>
              </button>
            ) : (
              <div className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-rose-500 opacity-80 cursor-not-allowed">
                <Lock size={14} className="text-rose-500" />
                <span>他人正在编辑中 (保护中)</span>
              </div>
            )
          ) : (
            <button
              type="button"
              onClick={() => {
                onToggleLock?.(activeMenuDoc.id);
                setMenuDocId(null);
              }}
              className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-[#e6f0e8] text-[#203d32] transition-colors duration-150"
            >
              <Lock size={14} className="text-[#78867d]" />
              <span>开启专心编辑模式</span>
            </button>
          )}

          <div className="my-1 border-t border-[#e2e8e1]" />

          <button
            type="button"
            disabled={
              activeMenuDoc.isLocked &&
              activeMenuDoc.lockedBy !== currentUserId &&
              activeMenuDoc.lockedBy !== 'user-current'
            }
            onClick={() => {
              if (
                activeMenuDoc.isLocked &&
                activeMenuDoc.lockedBy !== currentUserId &&
                activeMenuDoc.lockedBy !== 'user-current'
              ) {
                alert('该文档正有成员在专心编辑中，暂不可移入回收站');
                return;
              }
              onDeleteDoc?.(activeMenuDoc.id);
              setMenuDocId(null);
            }}
            className={`w-full px-3 py-1.5 text-left flex items-center gap-2 transition-colors duration-150 ${
              activeMenuDoc.isLocked &&
              activeMenuDoc.lockedBy !== currentUserId &&
              activeMenuDoc.lockedBy !== 'user-current'
                ? 'opacity-40 cursor-not-allowed text-[#9aa59d]'
                : 'text-rose-600 hover:bg-rose-50'
            }`}
          >
            <Trash2 size={14} />
            <span>移入回收站</span>
          </button>
        </div>
      )}
    </div>
  );
};
