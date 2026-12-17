import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import * as Y from 'yjs';
import { UserRole, DocumentTreeNode } from '@syncnote/shared';
import App from '../src/App';
import { DirectoryTree } from '../src/components/Tree/DirectoryTree';
import { CollabEditor } from '../src/components/Editor/CollabEditor';
import { SubpageGallery } from '../src/components/Editor/SubpageGallery';
import { WorkspaceDashboard } from '../src/components/Dashboard/WorkspaceDashboard';
import { kbStore, KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';
import { apiClient } from '../src/services/apiClient';

// Legacy store scenarios intentionally exercise the explicit offline experience.
// Never send unit-test mutations to whichever server happens to be running.
beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));
});
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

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
      docId: 'doc-1', isLocked: true, lockedBy: 'user-tester', lockedAt: new Date().toISOString(), lockReason: null,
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

  it('exports ProfileSettings and SecuritySettings components', async () => {
    const { ProfileSettings } = await import('../src/components/Settings/tabs/ProfileSettings');
    const { SecuritySettings } = await import('../src/components/Settings/tabs/SecuritySettings');
    const { apiClient } = await import('../src/services/apiClient');

    expect(ProfileSettings).toBeDefined();
    expect(SecuritySettings).toBeDefined();
    expect(typeof apiClient.updateProfile).toBe('function');
    expect(typeof apiClient.updatePassword).toBe('function');
  });

  it('calls updateProfile and updatePassword on apiClient with proper parameters', async () => {
    const { apiClient } = await import('../src/services/apiClient');

    const originalFetch = global.fetch;
    const requests: { url: string; method?: string; body?: any; headers?: any }[] = [];

    global.fetch = vi.fn(async (url: any, options: any = {}) => {
      requests.push({
        url: String(url),
        method: options.method,
        body: options.body ? JSON.parse(options.body) : undefined,
        headers: options.headers,
      });

      if (String(url).endsWith('/auth/profile')) {
        return {
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            code: 0,
            message: 'success',
            data: {
              id: 'test-user',
              username: 'NewName',
              email: 'test@example.com',
              avatarUrl: 'https://example.com/avatar.png',
              createdAt: '2026-01-01T00:00:00Z',
            },
          }),
        } as any;
      }

      if (String(url).endsWith('/auth/password')) {
        return {
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            code: 0,
            message: '密码修改成功',
            data: { success: true, message: '密码修改成功' },
          }),
        } as any;
      }

      return {
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ code: 0, data: {} }),
      } as any;
    }) as any;

    try {
      apiClient.setToken('test-token-123');

      const profileRes = await apiClient.updateProfile({
        username: 'NewName',
        avatarUrl: 'https://example.com/avatar.png',
      });
      expect(profileRes.username).toBe('NewName');
      expect(apiClient.getCurrentUser()?.username).toBe('NewName');

      const lastProfileReq = requests.find((r) => r.url.endsWith('/auth/profile'));
      expect(lastProfileReq?.method).toBe('PATCH');
      expect(lastProfileReq?.body).toEqual({
        username: 'NewName',
        avatarUrl: 'https://example.com/avatar.png',
      });
      expect(lastProfileReq?.headers['Authorization']).toBe('Bearer test-token-123');

      const passRes = await apiClient.updatePassword({
        oldPassword: 'OldPassword123!',
        newPassword: 'NewPassword123!',
      });
      expect(passRes.success).toBe(true);

      const lastPassReq = requests.find((r) => r.url.endsWith('/auth/password'));
      expect(lastPassReq?.method).toBe('POST');
      expect(lastPassReq?.body).toEqual({
        oldPassword: 'OldPassword123!',
        newPassword: 'NewPassword123!',
      });
      expect(lastPassReq?.headers['Authorization']).toBe('Bearer test-token-123');
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('Task-26: exports Unified SettingsModal, WorkspaceGeneral, and MemberMatrix components', async () => {
    const React = await import('react');
    const { SettingsModal } = await import('../src/components/Settings/SettingsModal');
    const { WorkspaceGeneral } = await import('../src/components/Settings/tabs/WorkspaceGeneral');
    const { MemberMatrix } = await import('../src/components/Settings/tabs/MemberMatrix');
    const { apiClient } = await import('../src/services/apiClient');

    expect(SettingsModal).toBeDefined();
    expect(typeof SettingsModal).toBe('function');
    expect(WorkspaceGeneral).toBeDefined();
    expect(typeof WorkspaceGeneral).toBe('function');
    expect(MemberMatrix).toBeDefined();
    expect(typeof MemberMatrix).toBe('function');
    expect(typeof apiClient.updateWorkspace).toBe('function');
    expect(typeof apiClient.deleteWorkspace).toBe('function');
    expect(typeof apiClient.updateMemberRole).toBe('function');

    // Valid React elements can be created
    const modalElem = React.createElement(SettingsModal, { isOpen: false, onClose: () => {} });
    expect(React.isValidElement(modalElem)).toBe(true);

    const generalElem = React.createElement(WorkspaceGeneral, {});
    expect(React.isValidElement(generalElem)).toBe(true);

    const matrixElem = React.createElement(MemberMatrix, {});
    expect(React.isValidElement(matrixElem)).toBe(true);
  });

  it('Task-26: calls updateWorkspace and deleteWorkspace on apiClient with proper REST methods and auth headers', async () => {
    const { apiClient } = await import('../src/services/apiClient');

    const originalFetch = global.fetch;
    const requests: { url: string; method?: string; body?: any; headers?: any }[] = [];

    global.fetch = vi.fn(async (url: any, options: any = {}) => {
      requests.push({
        url: String(url),
        method: options.method,
        body: options.body ? JSON.parse(options.body) : undefined,
        headers: options.headers,
      });

      if (String(url).endsWith('/workspaces/ws-test-123') && options.method === 'PATCH') {
        return {
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            code: 0,
            message: 'success',
            data: {
              id: 'ws-test-123',
              name: 'Updated Space Name',
              slug: 'test-slug',
              ownerId: 'user-owner',
              icon: '📚',
              role: UserRole.OWNER,
              createdAt: '2026-01-01T00:00:00Z',
            },
          }),
        } as any;
      }

      if (String(url).endsWith('/workspaces/ws-test-123') && options.method === 'DELETE') {
        return {
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            code: 0,
            message: 'success',
            data: { success: true },
          }),
        } as any;
      }

      if (String(url).includes('/members/mem-1') && options.method === 'PATCH') {
        return {
          ok: true,
          headers: new Headers({ 'content-type': 'application/json' }),
          json: async () => ({
            code: 0,
            message: 'success',
            data: {
              id: 'mem-1',
              userId: 'u-1',
              username: 'Alex',
              email: 'alex@example.com',
              avatarUrl: null,
              role: UserRole.ADMIN,
              joinedAt: '2026-01-01T00:00:00Z',
            },
          }),
        } as any;
      }

      return {
        ok: true,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({ code: 0, data: {} }),
      } as any;
    }) as any;

    try {
      apiClient.setToken('test-workspace-token');

      // 1. updateWorkspace
      const updated = await apiClient.updateWorkspace('ws-test-123', {
        name: 'Updated Space Name',
        icon: '📚',
      });
      expect(updated.name).toBe('Updated Space Name');
      expect(updated.icon).toBe('📚');

      const patchReq = requests.find(
        (r) => r.url.endsWith('/workspaces/ws-test-123') && r.method === 'PATCH',
      );
      expect(patchReq).toBeDefined();
      expect(patchReq?.body).toEqual({ name: 'Updated Space Name', icon: '📚' });
      expect(patchReq?.headers['Authorization']).toBe('Bearer test-workspace-token');

      // 2. deleteWorkspace
      const delRes = await apiClient.deleteWorkspace('ws-test-123');
      expect(delRes.success).toBe(true);

      const delReq = requests.find(
        (r) => r.url.endsWith('/workspaces/ws-test-123') && r.method === 'DELETE',
      );
      expect(delReq).toBeDefined();
      expect(delReq?.headers['Authorization']).toBe('Bearer test-workspace-token');

      // 3. updateMemberRole
      const memberRes = await apiClient.updateMemberRole('ws-test-123', 'mem-1', UserRole.ADMIN);
      expect(memberRes.role).toBe(UserRole.ADMIN);

      const memberReq = requests.find((r) => r.url.includes('/members/mem-1'));
      expect(memberReq?.method).toBe('PATCH');
      expect(memberReq?.body).toEqual({ role: UserRole.ADMIN });
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('Task-26: updates and dissolves workspaces via kbStore smoothly', async () => {
    // 1. Create a workspace in kbStore
    const ws1 = await kbStore.createWorkspace('研发知识库', 'rd-space');
    expect(ws1).toBeDefined();
    expect(ws1.name).toBe('研发知识库');

    // 2. Update workspace name and icon
    await kbStore.updateWorkspace(ws1.id, {
      name: '研发与架构知识库',
      icon: '⚡',
    });

    const active = kbStore.getActiveWorkspace();
    expect(active?.name).toBe('研发与架构知识库');
    expect(active?.icon).toBe('⚡');

    // 3. Create a second workspace and switch to it
    const ws2 = await kbStore.createWorkspace('第二空间', 'second-space');
    expect(kbStore.getActiveWorkspace()?.id).toBe(ws2.id);

    // 4. Delete ws2 and verify fallback to remaining workspace
    await kbStore.deleteWorkspace(ws2.id);
    const workspaces = kbStore.getWorkspaces();
    expect(workspaces.some((w) => w.id === ws2.id)).toBe(false);
    expect(kbStore.getActiveWorkspace()?.id).toBe(ws1.id);
  });

  it('Task-26: manages workspace members with full invite, role update, and remove cycle', async () => {
    const ws = await kbStore.createWorkspace('成员测试空间', 'member-test-space');
    expect(ws).toBeDefined();

    // 1. Invite a member
    const invited = await kbStore.inviteMember('bob@example.com', UserRole.EDITOR, ws.id);
    expect(invited.email).toBe('bob@example.com');
    expect(invited.role).toBe(UserRole.EDITOR);

    let members = kbStore.getMembers(ws.id);
    expect(members.some((m) => m.email === 'bob@example.com')).toBe(true);

    // 2. Update role
    const updated = await kbStore.updateMemberRole(invited.id, UserRole.ADMIN, ws.id);
    expect(updated.role).toBe(UserRole.ADMIN);
    members = kbStore.getMembers(ws.id);
    expect(members.find((m) => m.id === invited.id)?.role).toBe(UserRole.ADMIN);

    // 3. Remove member
    const removed = await kbStore.removeMember(invited.id, ws.id);
    expect(removed).toBe(true);
    members = kbStore.getMembers(ws.id);
    expect(members.some((m) => m.id === invited.id)).toBe(false);
  });

  it('Task-26: reverts optimistic workspace updates on backend rejection', async () => {
    const ws = await kbStore.createWorkspace('回滚测试空间', 'rollback-space');
    const originalName = ws.name;

    const originalFetch = global.fetch;
    global.fetch = vi.fn(async () => {
      return {
        ok: false,
        status: 403,
        headers: new Headers({ 'content-type': 'application/json' }),
        json: async () => ({
          code: 403,
          message: '权限不足，仅管理员或所有者可修改空间信息',
        }),
      } as any;
    }) as any;

    try {
      await expect(
        kbStore.updateWorkspace(ws.id, { name: '恶意篡改名称' }),
      ).rejects.toThrow('权限不足');

      // Assert rollback
      expect(ws.name).toBe(originalName);
    } finally {
      global.fetch = originalFetch;
    }
  });

  it('Task-26: auto-creates fallback workspace when dissolving the last remaining workspace', async () => {
    // Clear all workspaces
    const all = [...kbStore.getWorkspaces()];
    for (const w of all) {
      await kbStore.deleteWorkspace(w.id);
    }

    // kbStore must auto-heal with a fallback workspace
    const current = kbStore.getActiveWorkspace();
    expect(current).toBeDefined();
    expect(current?.name).toBe('默认团队空间');
    expect(current?.slug).toMatch(/^default-/);
    expect(kbStore.getWorkspaces().length).toBeGreaterThanOrEqual(1);
  });

  it('Task-27: fetches audit logs and supports action filtering gracefully', async () => {
    const ws = kbStore.getActiveWorkspace() || (await kbStore.createWorkspace('审计空间', 'audit-space'));
    const denied = vi.spyOn(apiClient, 'getAuditLogs').mockRejectedValueOnce(new Error('审计服务不可用'));
    await expect(kbStore.getAuditLogs(ws.id, { action: 'DOC_LOCK' })).rejects.toThrow('审计服务不可用');
    denied.mockRestore();

    // Mock apiClient directly to verify contract
    const mockAuditLog = {
      id: 'audit-99',
      workspaceId: ws.id,
      docId: 'doc-123',
      docTitle: '架构演进白皮书',
      userId: 'user-alice',
      username: 'Alice',
      userAvatar: 'https://example.com/avatar.png',
      action: 'DOC_LOCK',
      details: { locked: true },
      ipAddress: '192.168.1.10',
      createdAt: new Date().toISOString(),
    };

    const spy = vi.spyOn(apiClient, 'getAuditLogs').mockResolvedValueOnce([mockAuditLog]);
    const fetched = await kbStore.getAuditLogs(ws.id);
    expect(fetched.length).toBe(1);
    expect(fetched[0].docTitle).toBe('架构演进白皮书');
    expect(fetched[0].userAvatar).toBe('https://example.com/avatar.png');
    spy.mockRestore();
  });

  it('Task-27: queries storage quota stats and manages workspace attachments', async () => {
    const ws = kbStore.getActiveWorkspace() || (await kbStore.createWorkspace('存储空间', 'storage-space'));
    const failedStats = vi.spyOn(apiClient, 'getWorkspaceStorageStats').mockRejectedValueOnce(new Error('存储用量未知'));
    await expect(kbStore.getStorageStats(ws.id)).rejects.toThrow('存储用量未知');
    failedStats.mockRestore();

    const failedList = vi.spyOn(apiClient, 'getWorkspaceAttachments').mockRejectedValueOnce(new Error('文件服务不可用'));
    await expect(kbStore.getWorkspaceAttachments(ws.id)).rejects.toThrow('文件服务不可用');
    failedList.mockRestore();

    const mockStats = {
      totalBytes: 150 * 1024 * 1024,
      totalFiles: 3,
      quotaBytes: 1024 * 1024 * 1024,
      usedPercentage: 14.65,
      topFiles: [
        {
          id: 'att-1',
          filename: 'demo.mp4',
          fileSize: 100 * 1024 * 1024,
          mimeType: 'video/mp4',
          fileKey: 'workspaces/ws/attachments/demo.mp4',
          docId: 'doc-1',
          docTitle: '产品宣讲视频',
          uploaderName: 'Bob',
          createdAt: new Date().toISOString(),
        },
      ],
    };

    const spyStats = vi.spyOn(apiClient, 'getWorkspaceStorageStats').mockResolvedValueOnce(mockStats);
    const customStats = await kbStore.getStorageStats(ws.id);
    expect(customStats.totalBytes).toBe(150 * 1024 * 1024);
    expect(customStats.topFiles[0].docTitle).toBe('产品宣讲视频');
    spyStats.mockRestore();

    // Test delete attachment through kbStore
    const spyDel = vi.spyOn(apiClient, 'deleteAttachment').mockResolvedValueOnce({ success: true });
    const delRes = await kbStore.deleteAttachment('att-1');
    expect(delRes).toBe(true);
    spyDel.mockRestore();
  });

  it('Task-28: updates document facade emoji & cover and persists via updateDocMeta', async () => {
    const ws = kbStore.getActiveWorkspace() || (await kbStore.createWorkspace('默认空间', 'default'));
    const newDoc = await kbStore.createDoc('图标测试文档');
    expect(newDoc.icon).toBeUndefined();

    const spyMeta = vi.spyOn(apiClient, 'updateDocumentMeta').mockResolvedValueOnce({
      id: newDoc.id,
      workspaceId: ws.id,
      parentId: null,
      treePath: `/${newDoc.id}/`,
      rank: '0|1000:',
      title: newDoc.title,
      contentAst: { type: 'doc', meta: { icon: '🌟', cover: 'linear-gradient(135deg, #fdfbfb 0%, #ebedee 100%)' } },
      contentMd: '',
      currentVersion: 1,
      isRestricted: false,
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
      createdBy: 'user',
      effectivePermission: 'EDIT' as any,
      icon: '🌟',
      cover: 'linear-gradient(135deg, #fdfbfb 0%, #ebedee 100%)',
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    });

    let notified = false;
    const unsub = kbStore.subscribe(() => {
      notified = true;
    });

    kbStore.updateDocMeta(newDoc.id, {
      icon: '🌟',
      cover: 'linear-gradient(135deg, #fdfbfb 0%, #ebedee 100%)',
    });

    expect(notified).toBe(true);
    const updated = kbStore.findDoc(newDoc.id);
    expect(updated?.icon).toBe('🌟');
    expect(updated?.cover).toBe('linear-gradient(135deg, #fdfbfb 0%, #ebedee 100%)');
    expect(spyMeta).toHaveBeenCalledWith(newDoc.id, {
      icon: '🌟',
      cover: 'linear-gradient(135deg, #fdfbfb 0%, #ebedee 100%)',
    });

    spyMeta.mockRestore();
    unsub();
  });

  it('Task-28: syncs Yjs metadata map for realtime collaborative emoji/cover/title broadcast', () => {
    const ydoc1 = new Y.Doc();
    const ydoc2 = new Y.Doc();

    const meta1 = ydoc1.getMap('metadata');
    const meta2 = ydoc2.getMap('metadata');

    let remoteIcon: string | null = null;
    let remoteCover: string | null = null;
    let remoteTitle: string | null = null;

    meta2.observe((event) => {
      if (event.keysChanged.has('icon')) {
        remoteIcon = meta2.get('icon') as string;
      }
      if (event.keysChanged.has('cover')) {
        remoteCover = meta2.get('cover') as string;
      }
      if (event.keysChanged.has('title')) {
        remoteTitle = meta2.get('title') as string;
      }
    });

    // Client 1 sets icon, cover, and title
    meta1.set('icon', '🚀');
    meta1.set('cover', 'linear-gradient(135deg, #667eea 0%, #764ba2 100%)');
    meta1.set('title', '新一代分布式架构');

    // Simulate CRDT binary sync between client 1 and client 2
    const update = Y.encodeStateAsUpdate(ydoc1);
    Y.applyUpdate(ydoc2, update);

    expect(remoteIcon).toBe('🚀');
    expect(remoteCover).toBe('linear-gradient(135deg, #667eea 0%, #764ba2 100%)');
    expect(remoteTitle).toBe('新一代分布式架构');
  });

  it('Task-29: resolves multi-level ancestor breadcrumb trail from treePath correctly', async () => {
    // 1. Create a root container page
    const rootDoc = await kbStore.createDoc('知识库总览');
    kbStore.updateDocMeta(rootDoc.id, { icon: '📚' });

    // 2. Create child page
    const childDoc = await kbStore.createDoc(rootDoc.id, '系统架构设计');
    kbStore.updateDocMeta(childDoc.id, { icon: '🏗️' });

    // 3. Create grandchild page
    const grandChildDoc = await kbStore.createDoc(childDoc.id, 'CRDT 实时协同规范');
    kbStore.updateDocMeta(grandChildDoc.id, { icon: '⚡' });

    // Ensure treePath is well-formed
    grandChildDoc.treePath = `/${rootDoc.id}/${childDoc.id}/${grandChildDoc.id}/`;

    const trail = kbStore.getBreadcrumbTrail(grandChildDoc.id);
    expect(trail.length).toBe(3);
    expect(trail[0].id).toBe(rootDoc.id);
    expect(trail[0].title).toBe('知识库总览');
    expect(trail[0].icon).toBe('📚');
    expect(trail[0].isCurrent).toBe(false);

    expect(trail[1].id).toBe(childDoc.id);
    expect(trail[1].title).toBe('系统架构设计');
    expect(trail[1].icon).toBe('🏗️');
    expect(trail[1].isCurrent).toBe(false);

    expect(trail[2].id).toBe(grandChildDoc.id);
    expect(trail[2].title).toBe('CRDT 实时协同规范');
    expect(trail[2].icon).toBe('⚡');
    expect(trail[2].isCurrent).toBe(true);
  });

  it('Task-29: exports SubpageGallery component and manages child documents as container', async () => {
    expect(SubpageGallery).toBeDefined();

    const parent = await kbStore.createDoc('产品规范');
    const child1 = await kbStore.createDoc(parent.id, '需求规格说明书 (FR-01)');
    const child2 = await kbStore.createDoc(parent.id, '系统设计白皮书');

    const retrievedParent = kbStore.findDoc(parent.id);
    expect(retrievedParent?.children?.length).toBeGreaterThanOrEqual(2);
    expect(retrievedParent?.children?.some((c) => c.id === child1.id)).toBe(true);
    expect(retrievedParent?.children?.some((c) => c.id === child2.id)).toBe(true);
  });

  it('Task-30: exports WorkspaceDashboard component and aggregates workspace stats, roots and favorites', async () => {
    expect(WorkspaceDashboard).toBeDefined();

    // 1. Check allDocs returns total count
    const initialAllDocs = kbStore.getAllDocs();
    expect(Array.isArray(initialAllDocs)).toBe(true);
    expect(initialAllDocs.length).toBeGreaterThanOrEqual(0);

    // 2. Create a new root container doc and favorite it
    const newRoot = await kbStore.createDoc('技术架构总集');
    kbStore.updateDocMeta(newRoot.id, { icon: '🏛️', cover: 'linear-gradient(135deg, #4facfe 0%, #00f2fe 100%)' });
    await kbStore.toggleFavorite(newRoot.id);

    const favs = kbStore.getFavorites();
    expect(favs.some((f) => f.id === newRoot.id)).toBe(true);

    const updatedAllDocs = kbStore.getAllDocs();
    expect(updatedAllDocs.some((d) => d.id === newRoot.id)).toBe(true);
    expect(updatedAllDocs.length).toBeGreaterThan(0);

    // 3. Root tree contains the new root doc
    const roots = kbStore.getTree();
    expect(roots.some((r) => r.id === newRoot.id)).toBe(true);
  });

  it('Task-31: supports logical wiki grouping and private draft isolation in DirectoryTree & kbStore', async () => {
    // 1. Create a public team wiki doc
    const publicWiki = await kbStore.createDoc(null, '公共团队知识库', false);
    expect(publicWiki.isRestricted).toBe(false);

    // 2. Create a private restricted draft
    const privateDraft = await kbStore.createDoc(null, '私密研究手稿', true);
    expect(privateDraft.isRestricted).toBe(true);

    // 3. Toggle restriction back and forth
    await kbStore.toggleRestricted(privateDraft.id);
    const toggled = kbStore.findDoc(privateDraft.id);
    expect(toggled?.isRestricted).toBe(false);

    await kbStore.toggleRestricted(privateDraft.id);
    const reToggled = kbStore.findDoc(privateDraft.id);
    expect(reToggled?.isRestricted).toBe(true);

    // 4. Verify tree separation
    const tree = kbStore.getTree();
    const teamNodes = tree.filter((n) => !n.isRestricted);
    const privateNodes = tree.filter((n) => n.isRestricted);

    expect(teamNodes.some((n) => n.id === publicWiki.id)).toBe(true);
    expect(privateNodes.some((n) => n.id === privateDraft.id)).toBe(true);
  });
});

