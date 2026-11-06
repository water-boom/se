import React, { useState } from 'react';
import { ChevronRight, ChevronDown, FileText, Folder, FolderOpen, Plus, MoreHorizontal } from 'lucide-react';
import { DocumentTreeNode } from '@syncnote/shared';

export interface DirectoryTreeProps {
  nodes: DocumentTreeNode[];
  selectedDocId: string | null;
  onSelectDoc: (docId: string) => void;
  onAddDoc?: (parentId: string | null) => void;
  onMoveDoc?: (docId: string, targetParentId: string | null) => void;
}

export const DirectoryTree: React.FC<DirectoryTreeProps> = ({
  nodes,
  selectedDocId,
  onSelectDoc,
  onAddDoc,
  onMoveDoc,
}) => {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(new Set());
  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [dropPosition, setDropPosition] = useState<'inside' | 'top' | 'bottom' | null>(null);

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

  const handleDragStart = (id: string, e: React.DragEvent) => {
    e.stopPropagation();
    setDraggedId(id);
    e.dataTransfer.setData('text/plain', id);
  };

  const isDescendant = (node: DocumentTreeNode, targetId: string): boolean => {
    if (node.id === targetId) return true;
    return node.children?.some((child) => isDescendant(child, targetId)) ?? false;
  };

  const findNodeInList = (list: DocumentTreeNode[], id: string): DocumentTreeNode | null => {
    for (const item of list) {
      if (item.id === id) return item;
      if (item.children) {
        const found = findNodeInList(item.children, id);
        if (found) return found;
      }
    }
    return null;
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

  const renderNode = (node: DocumentTreeNode, level = 0) => {
    const isExpanded = expandedIds.has(node.id);
    const isSelected = selectedDocId === node.id;
    const hasChildren = Boolean(node.children && node.children.length > 0);
    const isOver = dragOverId === node.id;

    return (
      <div key={node.id} className="relative select-none text-sm font-normal">
        {/* Drop indicator top */}
        {isOver && dropPosition === 'top' && (
          <div className="absolute top-0 left-0 right-0 h-0.5 bg-blue-500 z-10" />
        )}

        <div
          draggable
          onDragStart={(e) => handleDragStart(node.id, e)}
          onDragOver={(e) => handleDragOver(node.id, e)}
          onDragLeave={handleDragLeave}
          onDrop={(e) => handleDrop(node.id, e)}
          onClick={() => onSelectDoc(node.id)}
          style={{ paddingLeft: `${level * 16 + 8}px` }}
          className={`group flex items-center pr-2 py-1.5 cursor-pointer rounded-md transition-colors ${
            isSelected
              ? 'bg-blue-50 text-blue-700 font-medium'
              : 'text-gray-700 hover:bg-gray-100 hover:text-gray-900'
          } ${isOver && dropPosition === 'inside' ? 'outline-2 outline-blue-400 bg-blue-50/50' : ''}`}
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

          {/* Title */}
          <span className="truncate flex-1">{node.title || '无标题文档'}</span>

          {/* Quick Actions (Hover) */}
          <div className="opacity-0 group-hover:opacity-100 flex items-center gap-1 transition-opacity">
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
              <Plus size={14} />
            </button>
            <button
              type="button"
              title="更多"
              onClick={(e) => e.stopPropagation()}
              className="p-1 hover:bg-gray-200 rounded text-gray-500 hover:text-gray-700"
            >
              <MoreHorizontal size={14} />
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
            {node.children!.map((child) => renderNode(child, level + 1))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col space-y-0.5 py-1">
      {nodes.length === 0 ? (
        <div className="text-xs text-gray-400 px-4 py-2 text-center">暂无页面，点击右上角新建</div>
      ) : (
        nodes.map((node) => renderNode(node))
      )}
    </div>
  );
};
