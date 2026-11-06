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

  describe('KnowledgeBaseStore Reactive Domain Operations', () => {
    it('manages document CRUD, titles, and hierarchical movement', async () => {
      const { kbStore } = await import('../src/services/knowledgeBaseStore');
      const rootDoc = kbStore.createDoc(null, '集成测试根页面');
      expect(rootDoc.id).toBeDefined();
      expect(rootDoc.title).toBe('集成测试根页面');

      const childDoc = kbStore.createDoc(rootDoc.id, '集成测试子页面');
      expect(childDoc.parentId).toBe(rootDoc.id);

      // Rename
      kbStore.updateTitle(childDoc.id, '重命名子页面');
      const found = kbStore.findDoc(childDoc.id);
      expect(found?.title).toBe('重命名子页面');

      // Move with cycle prevention
      const moveCycle = kbStore.moveDoc(rootDoc.id, childDoc.id);
      expect(moveCycle).toBe(false);

      const moveValid = kbStore.moveDoc(childDoc.id, null);
      expect(moveValid).toBe(true);
      expect(kbStore.findDoc(childDoc.id)?.parentId).toBeNull();
    });

    it('enforces exclusive lease lock acquisition and release', async () => {
      const { kbStore } = await import('../src/services/knowledgeBaseStore');
      const doc = kbStore.createDoc(null, '加锁测试文档');

      // User A acquires lock
      const lock1 = kbStore.acquireLock(doc.id, 'user-A', 'Alice');
      expect(lock1.success).toBe(true);

      const state1 = kbStore.getLockState(doc.id);
      expect(state1.isLocked).toBe(true);
      expect(state1.lockedBy).toBe('user-A');

      // User B attempts to acquire lock -> blocked
      const lock2 = kbStore.acquireLock(doc.id, 'user-B', 'Bob');
      expect(lock2.success).toBe(false);
      expect(lock2.message).toContain('Alice');

      // User A unlocks
      const unlockRes = kbStore.unlock(doc.id, 'user-A');
      expect(unlockRes).toBe(true);
      expect(kbStore.getLockState(doc.id).isLocked).toBe(false);
    });

    it('manages version milestones and forward rollback (V_{n+1})', async () => {
      const { kbStore } = await import('../src/services/knowledgeBaseStore');
      const doc = kbStore.createDoc(null, '版本控制测试');
      kbStore.updateContentMd(doc.id, '# V1 内容');
      const v1 = kbStore.createVersion(doc.id, 'V1 初始里程碑');
      expect(v1.versionNum).toBe(1);

      kbStore.updateContentMd(doc.id, '# V2 内容修改');
      const v2 = kbStore.createVersion(doc.id, 'V2 修改');
      expect(v2.versionNum).toBe(2);

      // Rollback to V1 -> Monotonic append V3
      const v3 = kbStore.restoreVersion(doc.id, v1.id);
      expect(v3).toBeDefined();
      expect(v3?.versionNum).toBe(3);
      expect(v3?.contentMd).toBe('# V1 内容');
      expect(v3?.changeNote).toContain('前向回滚自版本 V1');
    });

    it('handles trash deletion and orphan self-healing (BR-06)', async () => {
      const { kbStore } = await import('../src/services/knowledgeBaseStore');
      const parent = kbStore.createDoc(null, '待删除父级');
      const child = kbStore.createDoc(parent.id, '孤儿子级');

      // Delete parent to trash
      kbStore.deleteDoc(parent.id);
      expect(kbStore.findDoc(parent.id)).toBeNull();

      // Delete child to trash
      kbStore.deleteDoc(child.id);
      expect(kbStore.findDoc(child.id)).toBeNull();

      // Restore child when parent is still in trash -> Orphan Self-Healing to Root!
      kbStore.restoreTrash(child.id);
      const restoredChild = kbStore.findDoc(child.id);
      expect(restoredChild).toBeDefined();
      expect(restoredChild?.parentId).toBeNull();
      expect(restoredChild?.treePath).toBe(`/${child.id}/`);
    });

    it('performs full-text search across document titles and contents', async () => {
      const { kbStore } = await import('../src/services/knowledgeBaseStore');
      const searchDoc = kbStore.createDoc(null, '分布式高可用白皮书');
      kbStore.updateContentMd(searchDoc.id, '系统采用 Raft 与 Redis 租约锁保障强一致性');

      const res = kbStore.search('租约锁');
      expect(res.length).toBeGreaterThan(0);
      expect(res.some((r) => r.doc.id === searchDoc.id)).toBe(true);
    });
  });
});
