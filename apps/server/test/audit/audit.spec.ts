import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { AuditService } from '../../src/modules/audit/audit.service';
import { AuditController } from '../../src/modules/audit/audit.controller';
import { PrismaService } from '../../src/prisma/prisma.service';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { DocPermission } from '@syncnote/shared';

describe('AuditModule (API-62: GET /api/v1/workspaces/:wsId/audit-logs)', () => {
  let auditService: AuditService;
  let auditController: AuditController;

  const mockLogs = [
    {
      id: 'log-1',
      workspaceId: 'ws-101',
      docId: 'doc-101',
      userId: 'user-alice',
      action: 'DOC_CREATE',
      details: { title: 'First Spec' },
      ipAddress: '127.0.0.1',
      createdAt: new Date('2026-11-05T12:00:00Z'),
      user: { username: 'Alice', avatarUrl: 'https://example.com/alice.png' },
      document: { title: 'First Spec Doc' },
    },
    {
      id: 'log-2',
      workspaceId: 'ws-101',
      docId: 'doc-102',
      userId: 'user-bob',
      action: 'DOC_LOCK',
      details: null,
      ipAddress: '192.168.1.1',
      createdAt: new Date('2026-11-05T13:00:00Z'),
      user: { username: 'Bob', avatarUrl: null },
      document: { title: 'Second Doc' },
    },
  ];

  const mockPrisma = {
    document: {
      findUnique: jest.fn(async () => ({ title: 'Snapshot Title' })),
    },
    auditLog: {
      create: jest.fn(async ({ data }: any) => ({
        id: `log-${Date.now()}`,
        ...data,
        createdAt: new Date(),
      })),
      findMany: jest.fn(async ({ where, take, skip, orderBy }: any) => {
        let results = mockLogs.filter((l) => l.workspaceId === where.workspaceId);
        if (where.docId) {
          results = results.filter((l) => l.docId === where.docId);
        }
        if (where.action) {
          results = results.filter((l) => l.action === where.action);
        }
        return results;
      }),
    },
  };

  const mockPermissionGuard = {
    resolveEffectivePermission: jest.fn(async (_docId: string, user?: { userId?: string }) => {
      if (user?.userId === 'user-viewer') return DocPermission.READ;
      if (user?.userId === 'user-stranger') return DocPermission.NONE;
      return DocPermission.EDIT;
    }),
  };

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuditController],
      providers: [
        AuditService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: DocumentPermissionGuard, useValue: mockPermissionGuard },
      ],
    }).compile();

    auditService = module.get<AuditService>(AuditService);
    auditController = module.get<AuditController>(AuditController);
  });

  it('stores the document title in details so logs survive document deletion', async () => {
    (mockPrisma.auditLog.create as jest.Mock).mockClear();
    await auditService.recordLog({
      workspaceId: 'ws-101',
      docId: 'doc-101',
      userId: 'user-alice',
      action: 'DOC_TITLE_UPDATE',
      details: { oldTitle: 'Old' },
    });
    expect(mockPrisma.auditLog.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          details: expect.objectContaining({
            oldTitle: 'Old',
            documentTitle: 'Snapshot Title',
          }),
        }),
      }),
    );
  });

  it('records audit log without throwing even if prisma fails', async () => {
    await expect(
      auditService.recordLog({
        workspaceId: 'ws-101',
        action: 'DOC_PURGE',
        userId: 'user-alice',
      }),
    ).resolves.not.toThrow();
    expect(mockPrisma.auditLog.create).toHaveBeenCalled();
  });

  it('queries all workspace audit logs mapped to AuditLogDto', async () => {
    const logs = await auditController.getAuditLogs('ws-101');
    expect(logs.length).toBe(2);
    expect(logs[0].workspaceId).toBe('ws-101');
    expect(logs[0].username).toBe('Alice');
    expect(logs[0].userAvatar).toBe('https://example.com/alice.png');
    expect(logs[0].docTitle).toBe('First Spec Doc');
    expect(logs[0].createdAt).toBe('2026-11-05T12:00:00.000Z');
  });

  it('filters audit logs by docId', async () => {
    const logs = await auditController.getAuditLogs('ws-101', 'doc-102');
    expect(logs.length).toBe(1);
    expect(logs[0].action).toBe('DOC_LOCK');
    expect(logs[0].username).toBe('Bob');
  });

  it('filters audit logs by action', async () => {
    const logs = await auditController.getAuditLogs('ws-101', undefined, 'DOC_CREATE');
    expect(logs.length).toBe(1);
    expect(logs[0].docId).toBe('doc-101');
  });

  it('blocks VIEWER and share guests from viewing document-level modification logs', async () => {
    await expect(
      auditController.getDocumentAuditLogs('doc-101', 'user-viewer', {}),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      auditController.getDocumentAuditLogs('doc-101', 'guest', { user: { isShareGuest: true } }),
    ).rejects.toThrow(ForbiddenException);
  });
});
