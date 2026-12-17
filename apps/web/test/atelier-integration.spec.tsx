import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { DocPermission, UserRole } from '@syncnote/shared';
import { apiClient, ApiRequestError } from '../src/services/apiClient';
import { KnowledgeBaseStore } from '../src/services/knowledgeBaseStore';
import { buildWorkspacePath, parseWorkspaceRoute } from '../src/services/workspaceNavigation';
import { DocumentQASection } from '../src/components/Editor/DocumentQASection';
import { WorkspaceFilesView } from '../src/components/Files/WorkspaceFilesView';
import { trashActions } from '../src/components/Modals/TrashModal';
import { TooltipProvider } from '../src/components/ui';

afterEach(() => {
  vi.restoreAllMocks();
});

describe('Atelier + PR #7 integration invariants', () => {
  it('renders DocumentQASection with lock notice and discussion threads', () => {
    const html = renderToStaticMarkup(
      <DocumentQASection
        docId="doc-1"
        comments={[
          {
            id: 'c1',
            docId: 'doc-1',
            parentId: null,
            anchorMarkId: 'm1',
            content: '> 引用内容\n\n这里需要补充数据口径',
            isResolved: false,
            authorId: 'u1',
            authorName: '张三',
            authorAvatar: null,
            createdAt: '2026-12-17T05:00:00.000Z',
            updatedAt: '2026-12-17T05:00:00.000Z',
            replies: [],
          },
        ]}
        effectivePermission={DocPermission.READ}
        currentUserId="u2"
        isLocked
        canComment
        onCreateComment={async () => {}}
        onAddReply={async () => {}}
        onToggleResolve={async () => {}}
        onDeleteComment={async () => {}}
        onJumpToAnchor={() => true}
      />,
    );
    expect(html).toContain('文档问答与讨论');
    expect(html).toContain('文稿已定稿锁定');
    expect(html).toContain('这里需要补充数据口径');
    expect(html).toContain('定位到正文');
  });

  it('renders WorkspaceFilesView and handles ?view=files route navigation', () => {
    const html = renderToStaticMarkup(
      <TooltipProvider>
        <WorkspaceFilesView
          workspace={{
            id: 'ws-1',
            name: '研发空间',
            slug: 'eng',
            icon: null,
            role: UserRole.EDITOR,
            ownerId: 'u1',
            createdAt: '2026-12-17T00:00:00.000Z',
          }}
          isSidebarOpen
          onToggleSidebar={() => {}}
          onNavigateHome={() => {}}
          onSelectDoc={() => {}}
        />
      </TooltipProvider>,
    );
    expect(html).toContain('共享资料库');
    expect(html).toContain('研发空间');

    expect(parseWorkspaceRoute('?workspaceId=ws-1&view=files')).toEqual({
      workspaceId: 'ws-1',
      docId: null,
      openFirstDoc: false,
    });
    expect(buildWorkspacePath('ws-1', 'doc-1', 'view=files')).toBe('/?workspaceId=ws-1&docId=doc-1');
    expect(buildWorkspacePath('ws-1', null, 'view=files')).toBe('/?workspaceId=ws-1&view=files');
  });

  it('never overwrites ACL whitelist when getDocumentAcls fails with a server ApiRequestError', async () => {
    const store = new KnowledgeBaseStore();
    (store as any).activeWorkspaceId = 'ws-1';
    (store as any).tree = [
      {
        id: 'doc-restricted',
        workspaceId: 'ws-1',
        parentId: null,
        treePath: '/doc-restricted/',
        title: '受限文档',
        rank: 'a',
        isRestricted: true,
        isLocked: false,
        lockedBy: null,
        createdAt: '2026-12-17T00:00:00.000Z',
        updatedAt: '2026-12-17T00:00:00.000Z',
        children: [],
      },
    ];
    vi.spyOn(apiClient, 'getDocumentAcls').mockRejectedValue(
      new ApiRequestError('服务器异常', 500),
    );
    const setSpy = vi.spyOn(apiClient, 'setDocumentAcls');

    await expect(store.toggleRestricted('doc-restricted')).rejects.toThrow('服务器异常');
    expect(setSpy).not.toHaveBeenCalled();
    expect(store.findDoc('doc-restricted')?.isRestricted).toBe(true);
  });

  it('uses TrashItem effectivePermission when gating trash restore and purge', async () => {
    const store = new KnowledgeBaseStore();
    (store as any).activeWorkspaceId = 'ws-1';
    (store as any).workspaces = [
      {
        id: 'ws-1',
        name: 'WS',
        slug: 'ws',
        icon: null,
        role: UserRole.VIEWER,
        ownerId: 'owner-1',
        createdAt: '2026-12-17T00:00:00.000Z',
      },
    ];
    vi.spyOn(apiClient, 'getTrashList').mockResolvedValue([
      {
        id: 'trashed-edit',
        workspaceId: 'ws-1',
        parentId: null,
        treePath: '/trashed-edit/',
        rank: 'a',
        title: '已删除文档',
        isDeleted: true,
        effectivePermission: DocPermission.EDIT,
        createdAt: '2026-12-17T00:00:00.000Z',
        updatedAt: '2026-12-17T00:00:00.000Z',
      },
    ]);

    const items = await store.loadTrash('ws-1');
    expect(items[0].effectivePermission).toBe(DocPermission.EDIT);
    expect(store.getDocEffectivePermission('trashed-edit')).toBe(DocPermission.EDIT);
    expect(trashActions(UserRole.VIEWER, items[0].effectivePermission!)).toEqual({
      empty: false,
      restore: true,
      purge: false,
    });
  });
});
