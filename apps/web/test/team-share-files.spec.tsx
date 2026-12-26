import { describe, it, expect, vi, afterEach } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { SharePermission, UserRole, WorkspaceMemberDto, WorkspaceSummary } from '@syncnote/shared';
import { apiClient } from '../src/services/apiClient';
import { kbStore } from '../src/services/knowledgeBaseStore';
import { buildShareUrl, buildShareSnippet } from '../src/components/Modals/ShareModal';
import { WorkspaceGeneral } from '../src/components/Settings/tabs/WorkspaceGeneral';
import { MemberMatrix } from '../src/components/Settings/tabs/MemberMatrix';
import {
  StorageQuotaView,
  getAttachmentCategory,
} from '../src/components/Settings/tabs/StorageQuotaView';

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Team Management, External Share & File Library UX', () => {
  it('builds readable external share URLs and complete sharing snippets', () => {
    const url = buildShareUrl('tok-abc-123', 'https://kb.noter.local');
    expect(url).toBe('https://kb.noter.local/share/tok-abc-123');

    const snippet = buildShareSnippet(
      '架构设计规范',
      {
        shareToken: 'tok-abc-123',
        permission: SharePermission.COMMENT,
        allowExport: false,
        expiresAt: null,
        hasPassword: true,
      },
      'https://kb.noter.local',
    );
    expect(snippet).toContain('《架构设计规范》');
    expect(snippet).toContain('https://kb.noter.local/share/tok-abc-123');
    expect(snippet).toContain('阅读与评论');
    expect(snippet).toContain('禁止导出');
    expect(snippet).toContain('永久有效');
    expect(snippet).toContain('已设置访问密码');
  });

  it('locks WorkspaceGeneral controls for non-OWNER members and unlocks them for OWNER', () => {
    const wsAsAdmin: WorkspaceSummary = {
      id: 'ws-1',
      name: '研发工程院',
      slug: 'eng-kb',
      ownerId: 'owner-1',
      icon: 'emblem:folio',
      storageQuotaBytes: 1024 * 1024 * 1024,
      role: UserRole.ADMIN,
      createdAt: '2026-01-01T00:00:00.000Z',
    };

    vi.spyOn(apiClient, 'getCurrentUser').mockReturnValue({
      id: 'admin-2',
      email: 'admin@noter.local',
      username: '管理员甲',
      avatarUrl: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const adminHtml = renderToStaticMarkup(<WorkspaceGeneral workspace={wsAsAdmin} />);
    expect(adminHtml).toContain('您当前角色非空间所有者（OWNER）');
    expect(adminHtml).toContain('id="workspace-name-input"');
    expect(adminHtml).toContain('disabled=""');
    expect(adminHtml).not.toContain('删除工作空间');

    vi.spyOn(apiClient, 'getCurrentUser').mockReturnValue({
      id: 'owner-1',
      email: 'owner@noter.local',
      username: '负责人',
      avatarUrl: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const ownerHtml = renderToStaticMarkup(
      <WorkspaceGeneral workspace={{ ...wsAsAdmin, role: UserRole.OWNER }} />,
    );
    expect(ownerHtml).not.toContain('您当前角色非空间所有者（OWNER）');
    expect(ownerHtml).toContain('删除工作空间');
    expect(ownerHtml).toContain('保存空间设置');
  });

  it('renders MemberMatrix search filter, role counts, and 4-role capability matrix', () => {
    const ws: WorkspaceSummary = {
      id: 'ws-1',
      name: '平台研发组',
      slug: 'platform',
      ownerId: 'u-1',
      icon: 'emblem:folio',
      role: UserRole.ADMIN,
      createdAt: '2026-01-01T00:00:00.000Z',
    };
    const members: WorkspaceMemberDto[] = [
      {
        id: 'm-1',
        userId: 'u-1',
        username: '张总监',
        email: 'owner@noter.local',
        avatarUrl: null,
        role: UserRole.OWNER,
        joinedAt: '2026-01-01T00:00:00.000Z',
      },
      {
        id: 'm-2',
        userId: 'u-2',
        username: '李管理',
        email: 'admin@noter.local',
        avatarUrl: null,
        role: UserRole.ADMIN,
        joinedAt: '2026-01-02T00:00:00.000Z',
      },
      {
        id: 'm-3',
        userId: 'u-3',
        username: '王同学',
        email: 'editor@noter.local',
        avatarUrl: null,
        role: UserRole.EDITOR,
        joinedAt: '2026-01-03T00:00:00.000Z',
      },
    ];

    vi.spyOn(kbStore, 'getActiveWorkspace').mockReturnValue(ws);
    vi.spyOn(kbStore, 'getMembers').mockReturnValue(members);
    vi.spyOn(apiClient, 'getCurrentUser').mockReturnValue({
      id: 'u-2',
      email: 'admin@noter.local',
      username: '李管理',
      avatarUrl: null,
      createdAt: '2026-01-01T00:00:00.000Z',
    });

    const html = renderToStaticMarkup(<MemberMatrix workspaceId="ws-1" />);
    expect(html).toContain('id="member-filter-search"');
    expect(html).toContain('所有者 (Owner)');
    expect(html).toContain('管理员 (Admin)');
    expect(html).toContain('可编辑 (Editor)');
    expect(html).toContain('仅只读 (Viewer)');
    expect(html).toContain('全部 (3)');
    expect(html).toContain('张总监');
    expect(html).toContain('editor@noter.local');
  });

  it('classifies attachment MIME types accurately and decouples non-admin StorageQuotaView UI', () => {
    expect(getAttachmentCategory('image/png')).toBe('image');
    expect(getAttachmentCategory('application/pdf')).toBe('document');
    expect(
      getAttachmentCategory(
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      ),
    ).toBe('document');
    expect(getAttachmentCategory('application/vnd.ms-powerpoint')).toBe('document');
    expect(getAttachmentCategory('text/csv')).toBe('spreadsheet');
    expect(getAttachmentCategory('application/zip')).toBe('archive');
    expect(getAttachmentCategory('application/x-rar-compressed')).toBe('archive');
    expect(getAttachmentCategory('video/mp4')).toBe('other');
    expect(getAttachmentCategory('application/octet-stream')).toBe('other');

    vi.spyOn(kbStore, 'getActiveWorkspace').mockReturnValue({
      id: 'ws-1',
      name: '设计中心',
      slug: 'design',
      ownerId: 'u-1',
      icon: 'emblem:folio',
      role: UserRole.VIEWER,
      createdAt: '2026-01-01T00:00:00.000Z',
    });
    vi.spyOn(apiClient, 'getToken').mockReturnValue('');

    const offline = renderToStaticMarkup(<StorageQuotaView workspaceId="ws-1" canViewStats canEditFiles />);
    expect(offline).toContain('共享资料暂不可用');
    expect(offline).not.toContain('1 GB');
    expect(offline).not.toContain('上传空间共享资料');
    vi.spyOn(apiClient, 'getToken').mockReturnValue('team-test-session');
    const viewerHtml = renderToStaticMarkup(
      <StorageQuotaView workspaceId="ws-1" canViewStats={false} canEditFiles={false} />,
    );
    expect(viewerHtml).toContain('团队空间文件资料库');
    // The initial/unknown result must not pretend the server returned an empty list.
    expect(viewerHtml).toContain('空间文件清单</div>');
    expect(viewerHtml).not.toContain('空间文件清单 (0)');
    expect(viewerHtml).not.toContain('存储空间');
    expect(viewerHtml).not.toContain('上传空间共享资料');
    expect(viewerHtml).toContain('id="workspace-attachments-search"');
    expect(viewerHtml).toContain('全部归属');
    expect(viewerHtml).toContain('空间共享资料');
    expect(viewerHtml).toContain('文档附件');
    expect(viewerHtml).toContain('文档与PDF');
    expect(viewerHtml).toContain('表格');
    expect(viewerHtml).toContain('压缩包');

    const editorHtml = renderToStaticMarkup(
      <StorageQuotaView workspaceId="ws-1" canViewStats={false} canEditFiles={true} />,
    );
    expect(editorHtml).toContain('上传空间共享资料');

    const adminHtml = renderToStaticMarkup(
      <StorageQuotaView workspaceId="ws-1" canViewStats={true} canEditFiles={true} />,
    );
    expect(adminHtml).toContain('存储用量与附件资产');
    expect(adminHtml).not.toContain('1 GB');
    expect(adminHtml).toContain('上传空间共享资料');
  });

  it('serializes server-side scope/category/pagination params and uploads workspace shared files without docId', async () => {
    const fetchMock = vi.fn().mockImplementation(async () =>
      new Response(JSON.stringify({ data: [] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    vi.stubGlobal('fetch', fetchMock);

    await apiClient.getWorkspaceAttachments('ws-1', {
      search: '规范',
      category: 'spreadsheet',
      scope: 'shared',
      uploaderId: 'u-2',
      limit: 30,
      offset: 60,
    });
    const filteredUrl = String(fetchMock.mock.calls[0][0]);
    expect(filteredUrl).toContain('/workspaces/ws-1/attachments?');
    expect(filteredUrl).toContain('search=%E8%A7%84%E8%8C%83');
    expect(filteredUrl).toContain('category=spreadsheet');
    expect(filteredUrl).toContain('scope=shared');
    expect(filteredUrl).toContain('uploaderId=u-2');
    expect(filteredUrl).toContain('limit=30');
    expect(filteredUrl).toContain('offset=60');

    await apiClient.getWorkspaceAttachments('ws-1', {
      category: 'all',
      scope: 'all',
      limit: 30,
      offset: 0,
    });
    const allUrl = String(fetchMock.mock.calls[1][0]);
    expect(allUrl).not.toContain('category=');
    expect(allUrl).not.toContain('scope=');

    const presignSpy = vi.spyOn(apiClient, 'presignUpload').mockResolvedValue({
      isHitDeduplication: true,
      attachmentId: 'att-shared-1',
      fileKey: 'sha-key-1',
    });
    const blob = new Blob(['shared workspace spec'], { type: 'text/plain' });
    const uploaded = await apiClient.uploadAttachment(blob, 'ws-1', undefined, '团队手册.txt');
    expect(uploaded).toEqual({
      attachmentId: 'att-shared-1',
      filename: '团队手册.txt',
      isExisted: true,
    });
    expect(presignSpy).toHaveBeenCalledWith(
      expect.objectContaining({
        workspaceId: 'ws-1',
        docId: undefined,
        filename: '团队手册.txt',
      }),
    );
  });
});
