import 'reflect-metadata';
import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { AuditAction, UserRole } from '@syncnote/shared';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { PrismaService } from '../../src/prisma/prisma.service';
import { AuditService } from '../../src/modules/audit/audit.service';
import { TemplateController } from '../../src/modules/template/template.controller';
import { TemplateService } from '../../src/modules/template/template.service';

describe('Wave 2B S-KB-3: Workspace Custom Templates', () => {
  let controller: TemplateController;
  let service: TemplateService;

  const workspaces = new Map<string, any>();
  const members = new Map<string, any>();
  const users = new Map<string, any>();
  const documents = new Map<string, any>();
  const acls = new Map<string, any>();
  const templates = new Map<string, any>();
  const auditLogs: any[] = [];
  let seq = 1;
  const mapTemplateRelations = (template: any) => ({
    ...template,
    creator: users.get(template.createdBy) || null,
    sourceDocument: documents.get(template.sourceDocumentId) || null,
  });

  const mockPrisma: any = {
    workspace: {
      findUnique: jest.fn(async ({ where }: any) => workspaces.get(where.id) || null),
    },
    workspaceMember: {
      findUnique: jest.fn(async ({ where }: any) => {
        const key = `${where.workspaceId_userId.workspaceId}_${where.workspaceId_userId.userId}`;
        return members.get(key) || null;
      }),
    },
    document: {
      findUnique: jest.fn(async ({ where }: any) => documents.get(where.id) || null),
      findMany: jest.fn(async ({ where }: any) => {
        let list = Array.from(documents.values());
        if (where?.id?.in) {
          const set = new Set(where.id.in);
          list = list.filter((d) => set.has(d.id));
        }
        if (where?.isRestricted !== undefined) {
          list = list.filter((d) => Boolean(d.isRestricted) === where.isRestricted);
        }
        return list;
      }),
    },
    documentAcl: {
      findMany: jest.fn(async ({ where }: any) => {
        let list = Array.from(acls.values());
        if (where?.docId?.in) {
          const set = new Set(where.docId.in);
          list = list.filter((a) => set.has(a.docId));
        }
        if (where?.userId) {
          list = list.filter((a) => a.userId === where.userId);
        }
        return list;
      }),
    },
    workspaceTemplate: {
      findMany: jest.fn(async ({ where, orderBy }: any) => {
        const list = Array.from(templates.values())
          .filter((t) => t.workspaceId === where.workspaceId)
          .map(mapTemplateRelations);
        if (orderBy?.updatedAt === 'desc') {
          list.sort(
            (a, b) =>
              new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
          );
        }
        return list;
      }),
      findUnique: jest.fn(async ({ where }: any) => templates.get(where.id) || null),
      create: jest.fn(async ({ data }: any) => {
        const now = new Date(Date.now() + seq * 1000);
        const created = {
          id: `tpl-${seq++}`,
          ...data,
          createdAt: now,
          updatedAt: now,
        };
        templates.set(created.id, created);
        return mapTemplateRelations(created);
      }),
      update: jest.fn(async ({ where, data }: any) => {
        const existing = templates.get(where.id);
        const updated = {
          ...existing,
          ...data,
          updatedAt: new Date(Date.now() + seq++ * 1000),
        };
        templates.set(where.id, updated);
        return mapTemplateRelations(updated);
      }),
      delete: jest.fn(async ({ where }: any) => {
        const existing = templates.get(where.id);
        templates.delete(where.id);
        return existing;
      }),
    },
    auditLog: {
      create: jest.fn(async ({ data }: any) => {
        auditLogs.push(data);
        return data;
      }),
    },
  };

  beforeEach(async () => {
    workspaces.clear();
    members.clear();
    users.clear();
    documents.clear();
    acls.clear();
    templates.clear();
    auditLogs.length = 0;
    seq = 1;

    workspaces.set('ws-1', { id: 'ws-1', name: 'Workspace 1' });
    workspaces.set('ws-2', { id: 'ws-2', name: 'Workspace 2' });

    users.set('user-owner', { id: 'user-owner', username: 'Owner' });
    users.set('user-admin', { id: 'user-admin', username: 'Admin' });
    users.set('user-editor-1', { id: 'user-editor-1', username: 'EditorOne' });
    users.set('user-editor-2', { id: 'user-editor-2', username: 'EditorTwo' });
    users.set('user-viewer', { id: 'user-viewer', username: 'Viewer' });

    members.set('ws-1_user-owner', {
      workspaceId: 'ws-1',
      userId: 'user-owner',
      role: UserRole.OWNER,
    });
    members.set('ws-1_user-admin', {
      workspaceId: 'ws-1',
      userId: 'user-admin',
      role: UserRole.ADMIN,
    });
    members.set('ws-1_user-editor-1', {
      workspaceId: 'ws-1',
      userId: 'user-editor-1',
      role: UserRole.EDITOR,
    });
    members.set('ws-1_user-editor-2', {
      workspaceId: 'ws-1',
      userId: 'user-editor-2',
      role: UserRole.EDITOR,
    });
    members.set('ws-1_user-viewer', {
      workspaceId: 'ws-1',
      userId: 'user-viewer',
      role: UserRole.VIEWER,
    });

    documents.set('doc-readable', {
      id: 'doc-readable',
      workspaceId: 'ws-1',
      treePath: '/doc-readable/',
      title: '周报模板源文档',
      icon: '📝',
      contentAst: {
        type: 'doc',
        content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Week' }] }],
      },
      isDeleted: false,
      isRestricted: false,
      createdBy: 'user-owner',
    });

    documents.set('doc-restricted', {
      id: 'doc-restricted',
      workspaceId: 'ws-1',
      treePath: '/doc-restricted/',
      title: '机密文档',
      icon: '🔒',
      contentAst: { type: 'doc', content: [{ type: 'text', text: 'Secret' }] },
      isDeleted: false,
      isRestricted: true,
      createdBy: 'user-owner',
    });

    documents.set('doc-other-ws', {
      id: 'doc-other-ws',
      workspaceId: 'ws-2',
      treePath: '/doc-other-ws/',
      title: 'Other WS Doc',
      icon: '📄',
      contentAst: { type: 'doc', content: [] },
      isDeleted: false,
      isRestricted: false,
      createdBy: 'user-editor-1',
    });

    const module: TestingModule = await Test.createTestingModule({
      controllers: [TemplateController],
      providers: [
        TemplateService,
        DocumentPermissionGuard,
        AuditService,
        { provide: PrismaService, useValue: mockPrisma },
      ],
    }).compile();

    controller = module.get(TemplateController);
    service = module.get(TemplateService);
  });

  it('rejects share tokens on all template endpoints with 403 ForbiddenException', async () => {
    const shareUser = { id: 'guest_tk', tokenType: 'share', isShareGuest: true };
    await expect(controller.listTemplates(shareUser, 'ws-1')).rejects.toThrow(
      ForbiddenException,
    );
    await expect(
      controller.createTemplate(shareUser, 'ws-1', { title: 'Test' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.updateTemplate(shareUser, 'ws-1', 'tpl-1', { title: 'New' }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.deleteTemplate(shareUser, 'ws-1', 'tpl-1'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('allows VIEWER to list templates ordered by updatedAt DESC, but blocks VIEWER from creating', async () => {
    const t1 = await controller.createTemplate(
      { id: 'user-editor-1' },
      'ws-1',
      { title: '第一模板' },
    );
    const t2 = await controller.createTemplate(
      { id: 'user-editor-2' },
      'ws-1',
      { title: '第二模板', category: '研发' },
    );

    const list = await controller.listTemplates({ id: 'user-viewer' }, 'ws-1');
    expect(list.map((t) => t.id)).toEqual([t2.id, t1.id]);
    expect(list[0].creatorName).toBe('EditorTwo');
    expect(list[1].creatorName).toBe('EditorOne');

    await expect(
      controller.createTemplate({ id: 'user-viewer' }, 'ws-1', { title: 'Nope' }),
    ).rejects.toThrow(ForbiddenException);
  });

  it('creates template from readable sourceDocId and rejects unauthorized restricted or cross-workspace docs with 404', async () => {
    const created = await controller.createTemplate(
      { id: 'user-editor-1' },
      'ws-1',
      {
        title: '团队周报模板',
        description: '每周五提交',
        sourceDocId: 'doc-readable',
      },
    );

    expect(created.icon).toBe('📝');
    expect(created.contentAst).toEqual(documents.get('doc-readable').contentAst);
    expect(created.sourceDocument).toEqual({ id: 'doc-readable', title: '周报模板源文档' });
    expect(
      auditLogs.some(
        (l) =>
          l.action === AuditAction.TEMPLATE_CREATE &&
          l.details?.templateId === created.id &&
          l.details?.sourceDocId === 'doc-readable',
      ),
    ).toBe(true);

    // Restricted doc without ACL -> 404 (BR-02: zero existence leakage)
    await expect(
      controller.createTemplate({ id: 'user-editor-1' }, 'ws-1', {
        title: '窃取模板',
        sourceDocId: 'doc-restricted',
      }),
    ).rejects.toThrow(NotFoundException);

    // Cross-workspace doc -> 404
    await expect(
      controller.createTemplate({ id: 'user-editor-1' }, 'ws-1', {
        title: '跨空间源文档',
        sourceDocId: 'doc-other-ws',
      }),
    ).rejects.toThrow(NotFoundException);
  });

  it('omits restricted and deleted source metadata and reevaluates permission on every list', async () => {
    const owner = { id: 'user-owner' };
    const viewer = { id: 'user-viewer' };
    const source = documents.get('doc-restricted');
    const template = await controller.createTemplate(owner, 'ws-1', {
      title: '可复用演练模板',
      sourceDocId: source.id,
    });

    expect(template.sourceDocument).toEqual({ id: source.id, title: source.title });
    const [hidden] = await controller.listTemplates(viewer, 'ws-1');
    expect(hidden.id).toBe(template.id);
    expect(hidden).not.toHaveProperty('sourceDocument');
    expect(hidden).not.toHaveProperty('sourceDocumentId');
    expect(JSON.stringify(hidden)).not.toContain(source.title);

    acls.set('viewer-source', { docId: source.id, userId: viewer.id, permission: 'READ' });
    source.title = '现行演练规范';
    const [visible] = await controller.listTemplates(viewer, 'ws-1');
    expect(visible.sourceDocument).toEqual({ id: source.id, title: source.title });

    acls.delete('viewer-source');
    expect((await controller.listTemplates(viewer, 'ws-1'))[0]).not.toHaveProperty('sourceDocument');

    source.isDeleted = true;
    const [afterTrash] = await controller.listTemplates(owner, 'ws-1');
    expect(afterTrash).not.toHaveProperty('sourceDocument');
    expect((await controller.updateTemplate(owner, 'ws-1', template.id, {
      title: '已定制的演练模板',
    }))).not.toHaveProperty('sourceDocument');
  });

  it('keeps origin as a document reference rather than claiming a live or unchanged copy', async () => {
    const owner = { id: 'user-owner' };
    const template = await controller.createTemplate(owner, 'ws-1', {
      title: '初版模板',
      sourceDocId: 'doc-readable',
    });
    const customAst = { type: 'doc', content: [] };
    const updated = await controller.updateTemplate(owner, 'ws-1', template.id, {
      contentAst: customAst,
    });
    expect(updated.contentAst).toEqual(customAst);
    expect(updated.sourceDocument).toEqual(template.sourceDocument);
    expect(updated.sourceDocument).not.toHaveProperty('versionId');
  });

  it('enforces EDITOR own-only vs ADMIN/OWNER any-template permissions on update and delete with audit logs', async () => {
    const ownTpl = await controller.createTemplate(
      { id: 'user-editor-1' },
      'ws-1',
      { title: 'Editor1 模板' },
    );

    // Editor-2 cannot update or delete Editor-1's template
    await expect(
      controller.updateTemplate({ id: 'user-editor-2' }, 'ws-1', ownTpl.id, {
        title: '篡改',
      }),
    ).rejects.toThrow(ForbiddenException);
    await expect(
      controller.deleteTemplate({ id: 'user-editor-2' }, 'ws-1', ownTpl.id),
    ).rejects.toThrow(ForbiddenException);

    // Editor-1 can update own template
    const updated = await controller.updateTemplate(
      { id: 'user-editor-1' },
      'ws-1',
      ownTpl.id,
      { title: 'Editor1 模板 v2', category: '项目管理' },
    );
    expect(updated.title).toBe('Editor1 模板 v2');
    expect(updated.category).toBe('项目管理');
    expect(auditLogs.some((l) => l.action === AuditAction.TEMPLATE_UPDATE)).toBe(
      true,
    );

    // ADMIN can delete Editor-1's template
    const delRes = await controller.deleteTemplate(
      { id: 'user-admin' },
      'ws-1',
      ownTpl.id,
    );
    expect(delRes).toEqual({ success: true });
    expect(auditLogs.some((l) => l.action === AuditAction.TEMPLATE_DELETE)).toBe(
      true,
    );

    // Blank title validation
    await expect(
      service.createTemplate('ws-1', 'user-editor-1', { title: '   ' }),
    ).rejects.toThrow(BadRequestException);
  });
});
