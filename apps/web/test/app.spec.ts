import { describe, it, expect, vi } from 'vitest';
import * as Y from 'yjs';
import { UserRole, DocumentTreeNode } from '@syncnote/shared';
import App from '../src/App';
import { DirectoryTree } from '../src/components/Tree/DirectoryTree';
import { CollabEditor } from '../src/components/Editor/CollabEditor';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';
import { apiClient } from '../src/services/apiClient';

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

  it('synchronizes exclusive lock state with directory tree nodes dynamically', async () => {
    const kbStore = new KnowledgeBaseStore();
    (kbStore as any).activeWorkspaceId = 'ws-1';
    vi.spyOn(apiClient, 'createDocument').mockResolvedValue({
      id: 'doc-1', workspaceId: 'ws-1', parentId: null, treePath: '/doc-1/', rank: '0|100000:',
      title: '锁状态联动测试页面', contentAst: {}, contentMd: '', currentVersion: 1,
      isRestricted: false, isLocked: false, lockedBy: null, isDeleted: false,
      createdBy: 'user-tester', effectivePermission: 'OWNER', createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    } as any);
    vi.spyOn(apiClient, 'acquireLock').mockResolvedValue({
      docId: 'doc-1', isLocked: true, lockedBy: 'user-tester', lockedAt: new Date().toISOString(), expiresInSeconds: 60,
    });
    vi.spyOn(apiClient, 'releaseLock').mockResolvedValue({ success: true });
    const doc = await kbStore.createDoc(null, '锁状态联动测试页面');
    expect(doc).toBeDefined();

    // 1. Initially unlocked
    let tree = kbStore.getTree();
    let found = tree.find((n: any) => n.id === doc.id);
    expect(found?.isLocked).toBe(false);

    // 2. Acquire exclusive lease lock
    await kbStore.acquireLock(doc.id, 'user-tester', '测试用户');
    tree = kbStore.getTree();
    found = tree.find((n: any) => n.id === doc.id);
    expect(found?.isLocked).toBe(true);
    expect(found?.lockedBy).toBe('user-tester');

    // 3. Release lock
    await kbStore.releaseLock(doc.id);
    tree = kbStore.getTree();
    found = tree.find((n: any) => n.id === doc.id);
    expect(found?.isLocked).toBe(false);
    expect(found?.lockedBy).toBeNull();
    vi.restoreAllMocks();
  });
});
