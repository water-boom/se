import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import { UserRole, WorkspaceTemplateDto } from '@syncnote/shared';
import { apiClient } from '../src/services/apiClient';
import { kbStore } from '../src/services/knowledgeBaseStore';
import {
  TemplatePickerModal,
  WorkspaceTemplateOriginLink,
  canDeleteWorkspaceTemplate,
  workspaceTemplateToKbTemplate,
} from '../src/components/Modals/TemplatePickerModal';

vi.mock('../src/components/ui', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../src/components/ui')>();
  return {
    ...actual,
    Dialog: ({ open, children }: { open: boolean; children: React.ReactNode }) =>
      open ? <div data-testid="mock-dialog">{children}</div> : null,
    DialogContent: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <div className={className}>{children}</div>
    ),
    DialogTitle: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <h2 className={className}>{children}</h2>
    ),
    DialogDescription: ({ children, className }: { children: React.ReactNode; className?: string }) => (
      <p className={className}>{children}</p>
    ),
  };
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('Workspace Custom Templates API & Picker', () => {
  it('links only server-visible source metadata to the canonical document address', () => {
    const template = {
      workspaceId: 'ws-1',
      sourceDocument: { id: 'doc-1', title: '演练规范' },
    };
    const markup = renderToStaticMarkup(
      <WorkspaceTemplateOriginLink template={template} workspaceId="ws-1" />,
    );
    expect(markup).toContain('href="/?workspaceId=ws-1&amp;docId=doc-1"');
    expect(markup).toContain('来源知识页：演练规范');
    expect(renderToStaticMarkup(
      <WorkspaceTemplateOriginLink template={template} workspaceId="ws-2" />,
    )).toBe('');
    expect(renderToStaticMarkup(
      <WorkspaceTemplateOriginLink template={{ workspaceId: 'ws-1' }} workspaceId="ws-1" />,
    )).toBe('');
  });

  it('calls workspace template CRUD endpoints cleanly', async () => {
    const sample: WorkspaceTemplateDto = {
      id: 'tpl-1',
      workspaceId: 'ws-1',
      title: '故障复盘模板',
      description: '标准 P0/P1 故障复盘结构',
      category: '运维复盘',
      icon: 'emblem:shield',
      contentAst: { type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: '根因分析' }] }] },
      createdBy: 'u-1',
      creatorName: '张架构',
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    };

    const jsonResponse = (data: unknown, status = 200) =>
      new Response(JSON.stringify({ code: 0, message: 'ok', data }), {
        status,
        headers: { 'Content-Type': 'application/json' },
      });

    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(jsonResponse([sample]))
      .mockResolvedValueOnce(jsonResponse(sample, 201))
      .mockResolvedValueOnce(jsonResponse({ ...sample, title: '故障复盘模板 V2' }))
      .mockResolvedValueOnce(jsonResponse({ success: true }));

    vi.stubGlobal('fetch', fetchMock);

    const listed = await apiClient.listWorkspaceTemplates('ws-1');
    expect(listed).toHaveLength(1);
    expect(String(fetchMock.mock.calls[0][0])).toContain('/workspaces/ws-1/templates');

    const created = await apiClient.createWorkspaceTemplate('ws-1', {
      title: '故障复盘模板',
      category: '运维复盘',
      sourceDocId: 'doc-1',
    });
    expect(created.id).toBe('tpl-1');
    expect(fetchMock.mock.calls[1][1].method).toBe('POST');

    const updated = await apiClient.updateWorkspaceTemplate('ws-1', 'tpl-1', {
      title: '故障复盘模板 V2',
    });
    expect(updated.title).toBe('故障复盘模板 V2');
    expect(fetchMock.mock.calls[2][1].method).toBe('PATCH');
    expect(String(fetchMock.mock.calls[2][0])).toContain('/workspaces/ws-1/templates/tpl-1');

    const deleted = await apiClient.deleteWorkspaceTemplate('ws-1', 'tpl-1');
    expect(deleted.success).toBe(true);
    expect(fetchMock.mock.calls[3][1].method).toBe('DELETE');
  });

  it('enforces creator/admin deletion permission and converts custom templates into KbTemplate cleanly', () => {
    const tpl: WorkspaceTemplateDto = {
      id: 'tpl-2',
      workspaceId: 'ws-1',
      title: '周报汇总',
      description: '研发团队周报规范',
      category: '团队协作',
      icon: 'emblem:folio',
      contentAst: { type: 'doc', content: [{ type: 'heading', attrs: { level: 1 }, content: [{ type: 'text', text: '本周进展' }] }] },
      createdBy: 'u-editor',
      creatorName: '王编辑',
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    };

    expect(canDeleteWorkspaceTemplate(tpl, UserRole.OWNER, 'u-other')).toBe(true);
    expect(canDeleteWorkspaceTemplate(tpl, UserRole.ADMIN, 'u-other')).toBe(true);
    expect(canDeleteWorkspaceTemplate(tpl, UserRole.EDITOR, 'u-editor')).toBe(true);
    expect(canDeleteWorkspaceTemplate(tpl, UserRole.EDITOR, 'u-other')).toBe(false);
    expect(canDeleteWorkspaceTemplate(tpl, UserRole.VIEWER, 'u-other')).toBe(false);
    expect(canDeleteWorkspaceTemplate(tpl, UserRole.VIEWER, 'u-editor')).toBe(false);

    const converted = workspaceTemplateToKbTemplate(tpl);
    expect(converted.name).toBe('周报汇总');
    expect(converted.defaultTitle).toBe('周报汇总');
    expect(converted.icon).toBe('emblem:folio');
    expect(converted.initialAst).toEqual(tpl.contentAst);
    expect(converted.sections).toContain('创建者：王编辑');
  });

  it('renders custom workspace templates section alongside built-in templates in TemplatePickerModal', () => {
    vi.spyOn(kbStore, 'getActiveWorkspace').mockReturnValue({
      id: 'ws-1',
      name: '平台研发空间',
      slug: 'platform',
      ownerId: 'u-1',
      icon: null,
      role: UserRole.EDITOR,
      createdAt: '2026-12-01T00:00:00.000Z',
    });
    vi.spyOn(apiClient, 'getToken').mockReturnValue('');

    const html = renderToStaticMarkup(
      <TemplatePickerModal
        isOpen={true}
        workspaceId="ws-1"
        currentUserRole={UserRole.EDITOR}
        currentUserId="u-2"
        onClose={() => {}}
        onSelectTemplate={() => {}}
      />,
    );

    expect(html).toContain('按模板创建页面');
    expect(html).toContain('正文结构预览');
    expect(html).toContain('适用范围与维护人');
    expect(html).toContain('团队规范与 SOP');
    expect(html).toContain('团队自定义模板');
    expect(html).toContain('暂无团队自定义模板');
  });

  it('does NOT render delete button for a VIEWER who created a custom template', () => {
    const ownTpl: WorkspaceTemplateDto = {
      id: 'tpl-own-1',
      workspaceId: 'ws-1',
      title: '我创建的模板',
      description: '曾作为编辑者创建，后被降级为只读成员',
      category: '团队协作',
      icon: 'emblem:folio',
      contentAst: { type: 'doc', content: [] },
      createdBy: 'u-demoted',
      creatorName: '降级成员',
      createdAt: '2026-12-10T00:00:00.000Z',
      updatedAt: '2026-12-10T00:00:00.000Z',
    };

    vi.spyOn(kbStore, 'getActiveWorkspace').mockReturnValue({
      id: 'ws-1',
      name: '平台研发空间',
      slug: 'platform',
      ownerId: 'u-1',
      icon: null,
      role: UserRole.VIEWER,
      createdAt: '2026-12-01T00:00:00.000Z',
    });
    vi.spyOn(apiClient, 'getToken').mockReturnValue('');

    const viewerHtml = renderToStaticMarkup(
      <TemplatePickerModal
        isOpen={true}
        workspaceId="ws-1"
        currentUserRole={UserRole.VIEWER}
        currentUserId="u-demoted"
        initialCustomTemplates={[ownTpl]}
        onClose={() => {}}
        onSelectTemplate={() => {}}
      />,
    );
    expect(viewerHtml).toContain('我创建的模板');
    expect(viewerHtml).not.toContain('删除团队模板 我创建的模板');

    const editorHtml = renderToStaticMarkup(
      <TemplatePickerModal
        isOpen={true}
        workspaceId="ws-1"
        currentUserRole={UserRole.EDITOR}
        currentUserId="u-demoted"
        initialCustomTemplates={[ownTpl]}
        onClose={() => {}}
        onSelectTemplate={() => {}}
      />,
    );
    expect(editorHtml).toContain('删除团队模板 我创建的模板');
  });
});
