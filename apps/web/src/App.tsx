import { useState } from 'react';
import { DirectoryTree } from './components/Tree/DirectoryTree';
import { CollabEditor, CollabUser } from './components/Editor/CollabEditor';
import { DocumentTreeNode } from '@syncnote/shared';
import { BookOpen, Plus, Search, Settings } from 'lucide-react';

const mockInitialTree: DocumentTreeNode[] = [
  {
    id: 'doc-welcome',
    parentId: null,
    workspaceId: 'ws-default',
    title: '欢迎使用 SyncNote',
    treePath: '/doc-welcome/',
    rank: '0|100000:',
    isRestricted: false,
    isLocked: false,
    lockedBy: null,
    children: [
      {
        id: 'doc-quickstart',
        parentId: 'doc-welcome',
        workspaceId: 'ws-default',
        title: '快速上手指南',
        treePath: '/doc-welcome/doc-quickstart/',
        rank: '0|100000m:',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        children: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
  {
    id: 'doc-roadmap',
    parentId: null,
    workspaceId: 'ws-default',
    title: '产品技术路线图',
    treePath: '/doc-roadmap/',
    rank: '0|200000:',
    isRestricted: false,
    isLocked: false,
    lockedBy: null,
    children: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  },
];

const mockUser: CollabUser = {
  name: '当前用户',
  color: '#2563eb',
  avatar: 'https://api.dicebear.com/7.x/avataaars/svg?seed=syncnote',
};

export default function App() {
  const [treeData, setTreeData] = useState<DocumentTreeNode[]>(mockInitialTree);
  const [selectedDocId, setSelectedDocId] = useState<string>('doc-welcome');

  const selectedNode = findNode(treeData, selectedDocId);

  const handleAddDoc = (parentId: string | null) => {
    const newId = `doc-${Date.now()}`;
    const newDoc: DocumentTreeNode = {
      id: newId,
      parentId,
      workspaceId: 'ws-default',
      title: '新建无标题页面',
      treePath: parentId ? `/${parentId}/${newId}/` : `/${newId}/`,
      rank: `0|${Date.now()}:`,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      children: [],
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };

    if (!parentId) {
      setTreeData((prev) => [...prev, newDoc]);
    } else {
      setTreeData((prev) => addNodeToParent(prev, parentId, newDoc));
    }
    setSelectedDocId(newId);
  };

  const handleMoveDoc = (docId: string, targetParentId: string | null) => {
    setTreeData((prev) => {
      if (docId === targetParentId) return prev;
      const nodeToMove = findNode(prev, docId);
      if (!nodeToMove) return prev;

      if (targetParentId) {
        const isDescendant = (node: DocumentTreeNode, target: string): boolean => {
          if (node.id === target) return true;
          return node.children?.some((c) => isDescendant(c, target)) ?? false;
        };
        if (isDescendant(nodeToMove, targetParentId)) {
          return prev; // Prevent cycle: moving doc into its own descendant
        }
      }

      const cleanTree = removeNode(prev, docId);
      const updatedNode = { ...nodeToMove, parentId: targetParentId };
      if (!targetParentId) {
        return [...cleanTree, updatedNode];
      }
      return addNodeToParent(cleanTree, targetParentId, updatedNode);
    });
  };

  return (
    <div className="flex h-screen w-screen overflow-hidden bg-white text-gray-900">
      {/* Left Sidebar */}
      <aside className="w-64 border-r border-gray-200 bg-gray-50/60 flex flex-col justify-between select-none">
        {/* Workspace Brand Header */}
        <div>
          <div className="flex items-center justify-between px-4 py-3 border-b border-gray-200">
            <div className="flex items-center gap-2 font-semibold text-gray-800">
              <div className="w-6 h-6 rounded bg-blue-600 flex items-center justify-center text-white text-xs font-bold">
                SN
              </div>
              <span className="truncate">团队知识库</span>
            </div>
            <button
              type="button"
              onClick={() => handleAddDoc(null)}
              className="p-1 hover:bg-gray-200 rounded text-gray-600 hover:text-gray-900"
              title="新建根页面"
            >
              <Plus size={16} />
            </button>
          </div>

          {/* Quick Search */}
          <div className="p-2">
            <div className="flex items-center gap-2 px-3 py-1.5 text-xs text-gray-400 bg-white border border-gray-200 rounded-md shadow-sm">
              <Search size={14} />
              <span>快速搜索 (Ctrl+K)</span>
            </div>
          </div>

          {/* Directory Tree */}
          <div className="px-2 overflow-y-auto max-h-[calc(100vh-140px)]">
            <div className="text-[11px] font-semibold text-gray-400 uppercase tracking-wider px-2 py-1 flex items-center gap-1">
              <BookOpen size={12} />
              文档目录树
            </div>
            <DirectoryTree
              nodes={treeData}
              selectedDocId={selectedDocId}
              onSelectDoc={setSelectedDocId}
              onAddDoc={handleAddDoc}
              onMoveDoc={handleMoveDoc}
            />
          </div>
        </div>

        {/* Footer */}
        <div className="p-3 border-t border-gray-200 flex items-center justify-between text-xs text-gray-500">
          <div className="flex items-center gap-2">
            <div className="w-6 h-6 rounded-full bg-blue-500 text-white flex items-center justify-center font-bold">
              U
            </div>
            <span>{mockUser.name}</span>
          </div>
          <button type="button" className="p-1 hover:bg-gray-200 rounded">
            <Settings size={14} />
          </button>
        </div>
      </aside>

      {/* Main Document Content Area */}
      <main className="flex-1 flex flex-col h-full overflow-hidden bg-white">
        <CollabEditor
          key={selectedDocId}
          docId={selectedDocId}
          title={selectedNode?.title || 'SyncNote'}
          currentUser={mockUser}
        />
      </main>
    </div>
  );
}

function findNode(nodes: DocumentTreeNode[], id: string): DocumentTreeNode | null {
  for (const n of nodes) {
    if (n.id === id) return n;
    if (n.children && n.children.length > 0) {
      const found = findNode(n.children, id);
      if (found) return found;
    }
  }
  return null;
}

function removeNode(nodes: DocumentTreeNode[], id: string): DocumentTreeNode[] {
  return nodes
    .filter((n) => n.id !== id)
    .map((n) => ({
      ...n,
      children: n.children ? removeNode(n.children, id) : [],
    }));
}

function addNodeToParent(
  nodes: DocumentTreeNode[],
  parentId: string,
  nodeToAdd: DocumentTreeNode,
): DocumentTreeNode[] {
  return nodes.map((n) => {
    if (n.id === parentId) {
      return {
        ...n,
        children: [...(n.children || []), nodeToAdd],
      };
    }
    if (n.children && n.children.length > 0) {
      return {
        ...n,
        children: addNodeToParent(n.children, parentId, nodeToAdd),
      };
    }
    return n;
  });
}
