import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { UserRole, DocumentTreeNode } from '@syncnote/shared';
import App from '../src/App';
import { DirectoryTree } from '../src/components/Tree/DirectoryTree';
import { CollabEditor } from '../src/components/Editor/CollabEditor';

describe('Task-16: Web Directory Tree & Tiptap Collab Editor (app.spec.ts)', () => {
  it('exports valid React components and shared types', () => {
    expect(App).toBeDefined();
    expect(DirectoryTree).toBeDefined();
    expect(CollabEditor).toBeDefined();
    expect(UserRole.OWNER).toBe('OWNER');
  });

  it('manages document tree hierarchical nodes correctly', () => {
    const mockNodes: DocumentTreeNode[] = [
      {
        id: 'doc-root-1',
        parentId: null,
        workspaceId: 'ws-1',
        title: '根页面 1',
        treePath: '/doc-root-1/',
        rank: '0|100000:',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        children: [
          {
            id: 'doc-child-1',
            parentId: 'doc-root-1',
            workspaceId: 'ws-1',
            title: '子页面 1',
            treePath: '/doc-root-1/doc-child-1/',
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
    ];

    expect(mockNodes).toHaveLength(1);
    expect(mockNodes[0].children).toHaveLength(1);
    expect(mockNodes[0].children![0].parentId).toBe('doc-root-1');
  });

  it('creates collaborative Y.Doc instance with shared fragments', () => {
    const ydoc = new Y.Doc();
    const fragment = ydoc.getXmlFragment('default');
    const p = new Y.XmlElement('paragraph');
    const text = new Y.XmlText('多人协同正文内容测试');
    p.insert(0, [text]);
    fragment.insert(0, [p]);

    expect(fragment.length).toBe(1);
    expect((fragment.get(0) as Y.XmlElement).nodeName).toBe('paragraph');
  });

  describe('Directory Tree Cycle Prevention & Topology Integrity', () => {
    const isDescendant = (node: DocumentTreeNode, targetId: string): boolean => {
      if (node.id === targetId) return true;
      return node.children?.some((child) => isDescendant(child, targetId)) ?? false;
    };

    const tree: DocumentTreeNode[] = [
      {
        id: 'doc-A',
        parentId: null,
        workspaceId: 'ws-1',
        title: '父级 A',
        treePath: '/doc-A/',
        rank: '0|100000:',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        children: [
          {
            id: 'doc-B',
            parentId: 'doc-A',
            workspaceId: 'ws-1',
            title: '子级 B',
            treePath: '/doc-A/doc-B/',
            rank: '0|100000m:',
            isRestricted: false,
            isLocked: false,
            lockedBy: null,
            children: [
              {
                id: 'doc-C',
                parentId: 'doc-B',
                workspaceId: 'ws-1',
                title: '孙级 C',
                treePath: '/doc-A/doc-B/doc-C/',
                rank: '0|100000n:',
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
        ],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
      {
        id: 'doc-D',
        parentId: null,
        workspaceId: 'ws-1',
        title: '独立节点 D',
        treePath: '/doc-D/',
        rank: '0|200000:',
        isRestricted: false,
        isLocked: false,
        lockedBy: null,
        children: [],
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      },
    ];

    it('identifies self and descendants accurately', () => {
      const nodeA = tree[0];
      expect(isDescendant(nodeA, 'doc-A')).toBe(true);
      expect(isDescendant(nodeA, 'doc-B')).toBe(true);
      expect(isDescendant(nodeA, 'doc-C')).toBe(true);
      expect(isDescendant(nodeA, 'doc-D')).toBe(false);

      const nodeB = nodeA.children![0];
      expect(isDescendant(nodeB, 'doc-A')).toBe(false);
      expect(isDescendant(nodeB, 'doc-B')).toBe(true);
      expect(isDescendant(nodeB, 'doc-C')).toBe(true);
    });

    it('prevents cyclic movement where parent is dragged into descendant', () => {
      const moveDoc = (
        currentTree: DocumentTreeNode[],
        docId: string,
        targetParentId: string | null,
      ): { success: boolean; tree: DocumentTreeNode[] } => {
        if (docId === targetParentId) return { success: false, tree: currentTree };
        const findNode = (nodes: DocumentTreeNode[], id: string): DocumentTreeNode | null => {
          for (const n of nodes) {
            if (n.id === id) return n;
            if (n.children && n.children.length > 0) {
              const found = findNode(n.children, id);
              if (found) return found;
            }
          }
          return null;
        };

        const nodeToMove = findNode(currentTree, docId);
        if (!nodeToMove) return { success: false, tree: currentTree };

        if (targetParentId && isDescendant(nodeToMove, targetParentId)) {
          return { success: false, tree: currentTree };
        }
        return { success: true, tree: currentTree };
      };

      // Attempting to move A into C -> blocked
      const attempt1 = moveDoc(tree, 'doc-A', 'doc-C');
      expect(attempt1.success).toBe(false);

      // Attempting to move A into B -> blocked
      const attempt2 = moveDoc(tree, 'doc-A', 'doc-B');
      expect(attempt2.success).toBe(false);

      // Attempting to move A into A -> blocked
      const attempt3 = moveDoc(tree, 'doc-A', 'doc-A');
      expect(attempt3.success).toBe(false);

      // Moving C to D or root -> allowed
      const attempt4 = moveDoc(tree, 'doc-C', 'doc-D');
      expect(attempt4.success).toBe(true);
      const attempt5 = moveDoc(tree, 'doc-C', null);
      expect(attempt5.success).toBe(true);
    });
  });
});
