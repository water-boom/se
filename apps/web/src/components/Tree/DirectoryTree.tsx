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
} from 'lucide-react';
import { ExtendedDocNode, TagItem } from '../../services/knowledgeBaseStore';

export interface DirectoryTreeProps {
  nodes: ExtendedDocNode[];
  selectedDocId: string | null;
  tags?: TagItem[];
  onSelectDoc: (docId: string) => void;
  onAddDoc?: (parentId: string | null) => void;
  onMoveDoc?: (docId: string, targetParentId: string | null) => void;
  onRenameDoc?: (docId: string, newTitle: string) => void;
  onDeleteDoc?: (docId: string) => void;
  onToggleFavorite?: (docId: string) => void;
}

export const DirectoryTree: React.FC<DirectoryTreeProps> = ({
  nodes,
  selectedDocId,
  tags = [],
  onSelectDoc,
  onAddDoc,
  onMoveDoc,
  onRenameDoc,
  onDeleteDoc,
  onToggleFavorite,
}) => {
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
    if (node.id === targetId) return true;
    return (node.children as ExtendedDocNode[])?.some((child) => isDescendant(child, targetId)) ?? false;
  };

  const findNodeInList = (list: ExtendedDocNode[], id: string): ExtendedDocNode | null => {
    for (const item of list) {
      if (item.id === id) return item;
      if (item.children) {
        const found = findNodeInList(item.children as ExtendedDocNode[], id);
        if (found) return found;
      }
    }
    return null;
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
    if (draggedId && draggedId !== targetId) {
      const draggedNode = findNodeInList(nodes, draggedId);
      if (!draggedNode || !isDescendant(draggedNode, targetId)) {
        const targetParentId = dropPosition === 'inside' ? targetId : null;
        onMoveDoc?.(draggedId, targetParentId);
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

    return (
      <div key={node.id} className="relative select-none text-sm font-normal">
        {/* Drop indicator top */}
        {isOver && dropPosition === 'top' && (
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-blue-500 z-10" />
        )}

        <div
          draggable={!isRenaming}
          onDragStart={(e) => handleDragStart(node.id, e)}
          onDragOver={(e) => handleDragOver(node.id, e)}
          onDragLeave={handleDragLeave}
          onDrop={(e) => handleDrop(node.id, e)}
          onClick={() => {
            if (!isRenaming) onSelectDoc(node.id);
          }}
          onDoubleClick={(e) => handleStartRename(node, e)}
          style={{ paddingLeft: `${level * 16 + 8}px` }}
          className={`group flex items-center pr-2 py-1.5 cursor-pointer rounded-md transition-colors ${
            isSelected
              ? 'bg-blue-50 text-blue-700 font-medium'
              : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
          } ${isOver && dropPosition === 'inside' ? 'outline outline-2 outline-blue-400 bg-blue-50/50' : ''}`}
        >
          {/* Collapse/Expand Toggle */}
          <button
            type="button"
            onClick={(e) => toggleExpand(node.id, e)}
            className={`w-4 h-4 mr-1 flex items-center justify-center text-gray-400 hover:text-gray-600 rounded ${
              hasChildren ? 'visible' : 'invisible'
            }`}
          >
            {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
          </button>

          {/* Node Icon */}
          <span className="mr-2 text-gray-500">
            {hasChildren ? (
              isExpanded ? (
                <FolderOpen size={16} className="text-amber-500" />
              ) : (
                <Folder size={16} className="text-amber-500" />
              )
            ) : (
              <FileText size={16} className="text-blue-500" />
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
                if (e.key === 'Enter') handleFinishRename(node.id);
                if (e.key === 'Escape') setRenamingId(null);
              }}
              onBlur={() => handleFinishRename(node.id)}
              className="flex-1 px-1.5 py-0.5 text-xs bg-white border border-blue-500 rounded outline-none text-gray-900 shadow-sm"
            />
          ) : (
            <span className="truncate flex-1 text-xs">{node.title || '无标题文档'}</span>
          )}

          {/* Indicators: Favorite & Lock */}
          <div className="flex items-center gap-1 ml-1">
            {node.isFavorite && (
              <Star size={11} className="text-amber-400 fill-amber-400" />
            )}
            {node.isLocked && (
              <Lock size={11} className="text-red-500" />
            )}
            {nodeTags.map((tag) => (
              <span
                key={tag.id}
                className="w-1.5 h-1.5 rounded-full"
                style={{ backgroundColor: tag.color }}
                title={`标签: ${tag.name}`}
              />
            ))}
          </div>

          {/* Hover Quick Actions */}
          <div className="opacity-0 group-hover:opacity-100 flex items-center gap-0.5 ml-1 transition-opacity">
            <button
              type="button"
              title="新建子页面"
              onClick={(e) => {
                e.stopPropagation();
                onAddDoc?.(node.id);
                setExpandedIds((prev) => new Set(prev).add(node.id));
              }}
              className="p-1 hover:bg-gray-200 rounded text-gray-500 hover:text-gray-700"
            >
              <Plus size={13} />
            </button>
            <button
              type="button"
              title="操作菜单"
              onClick={(e) => handleOpenMenu(node, e)}
              className="p-1 hover:bg-gray-200 rounded text-gray-500 hover:text-gray-700"
            >
              <MoreHorizontal size={13} />
            </button>
          </div>
        </div>

        {/* Drop indicator bottom */}
        {isOver && dropPosition === 'bottom' && (
          <div className="absolute bottom-0 left-0 right-0 h-0.5 bg-blue-500 z-10" />
        )}

        {/* Children Render */}
        {hasChildren && isExpanded && (
          <div className="flex flex-col">
            {(node.children as ExtendedDocNode[]).map((child) => renderNode(child, level + 1))}
          </div>
        )}
      </div>
    );
  };

  const activeMenuDoc = menuDocId ? findNodeInList(nodes, menuDocId) : null;

  return (
    <div className="flex flex-col space-y-0.5 py-1">
      {nodes.length === 0 ? (
        <div className="text-xs text-gray-400 px-4 py-3 text-center">暂无页面，点击上方新建</div>
      ) : (
        nodes.map((node) => renderNode(node))
      )}

      {/* Node Context Menu */}
      {menuPos && activeMenuDoc && (
        <div
          ref={menuRef}
          style={{
            position: 'fixed',
            top: `${Math.min(window.innerHeight - 200, menuPos.y)}px`,
            left: `${Math.min(window.innerWidth - 180, menuPos.x)}px`,
          }}
          className="z-50 w-44 bg-white border border-gray-200 rounded-lg shadow-xl py-1 text-xs text-gray-700 animate-in fade-in zoom-in-95 duration-100"
        >
          <div className="px-3 py-1.5 border-b border-gray-100 font-semibold text-gray-500 truncate">
            {activeMenuDoc.title}
          </div>

          <button
            type="button"
            onClick={() => {
              onToggleFavorite?.(activeMenuDoc.id);
              setMenuDocId(null);
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-gray-100"
          >
            <Star
              size={14}
              className={activeMenuDoc.isFavorite ? 'text-amber-500 fill-amber-500' : 'text-gray-400'}
            />
            <span>{activeMenuDoc.isFavorite ? '取消收藏' : '加入收藏夹'}</span>
          </button>

          <button
            type="button"
            onClick={(e) => handleStartRename(activeMenuDoc, e)}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-gray-100"
          >
            <Edit2 size={14} className="text-gray-400" />
            <span>重命名 (Enter)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              navigator.clipboard?.writeText?.(window.location.href);
              setMenuDocId(null);
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 hover:bg-gray-100"
          >
            <Copy size={14} className="text-gray-400" />
            <span>复制页面链接</span>
          </button>

          <div className="my-1 border-t border-gray-100" />

          <button
            type="button"
            onClick={() => {
              onDeleteDoc?.(activeMenuDoc.id);
              setMenuDocId(null);
            }}
            className="w-full px-3 py-1.5 text-left flex items-center gap-2 text-red-600 hover:bg-red-50"
          >
            <Trash2 size={14} />
            <span>移入回收站</span>
          </button>
        </div>
      )}
    </div>
  );
};
