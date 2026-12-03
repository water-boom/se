import { Test, TestingModule } from '@nestjs/testing';
import { AttachmentController } from '../../src/modules/attachment/attachment.controller';
import { AttachmentService } from '../../src/modules/attachment/attachment.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';
import { MinioService } from '../../src/modules/attachment/minio.service';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { UserRole, AuditAction } from '@syncnote/shared';
import { ForbiddenException } from '@nestjs/common';

describe('Task-27: Workspace Storage Quota & Attachments Management', () => {
  let controller: AttachmentController;
  let service: AttachmentService;

  const mockAttachments: any[] = [
    {
      id: 'att-1',
      workspaceId: 'ws-100',
      docId: 'doc-1',
      filename: 'report.pdf',
      fileKey: 'workspaces/ws-100/attachments/report.pdf',
      fileSize: BigInt(50 * 1024 * 1024), // 50MB
      mimeType: 'application/pdf',
      fileSha256: 'sha256-111',
      createdBy: 'user-admin',
      createdAt: new Date('2026-11-09T10:00:00Z'),
      document: { title: 'Q4 Annual Report' },
      creator: { username: 'AdminAlice' },
    },
    {
      id: 'att-2',
      workspaceId: 'ws-100',
      docId: null,
      filename: 'architecture-diagram.png',
      fileKey: 'workspaces/ws-100/attachments/architecture-diagram.png',
      fileSize: BigInt(10 * 1024 * 1024), // 10MB
      mimeType: 'image/png',
      fileSha256: 'sha256-222',
      createdBy: 'user-bob',
      createdAt: new Date('2026-11-09T11:00:00Z'),
      document: null,
      creator: { username: 'Bob' },
    },
  ];

  const auditLogs: any[] = [];
  const redisMap = new Map<string, string>();
  redisMap.set('attachment:status:att-1', 'CONFIRMED');
  redisMap.set('attachment:status:att-2', 'CONFIRMED');

  const mockPrisma = {
    $transaction: jest.fn(async (callback: (tx: any) => Promise<any>) => callback(mockPrisma)),
    $queryRaw: jest.fn(async (strings: TemplateStringsArray) => strings.join(' ').includes('FOR UPDATE')
      ? [{ quotaBytes: 1073741824n }]
      : [{ referenced: false }]),
    workspaceMember: {
      findUnique: jest.fn(async ({ where }: any) => {
        const { workspaceId, userId } = where.workspaceId_userId;
        if (workspaceId === 'ws-100' && userId === 'user-admin') {
          return { workspaceId, userId, role: UserRole.OWNER };
        }
        if (workspaceId === 'ws-100' && userId === 'user-bob') {
          return { workspaceId, userId, role: UserRole.EDITOR };
        }
        return null;
      }),
    },
    attachment: {
      findMany: jest.fn(async ({ where, take, skip, orderBy }: any) => {
        let list = mockAttachments.filter((a) => a.workspaceId === where.workspaceId);
        if (where.fileKey) list = list.filter((a) => a.fileKey === where.fileKey);
        if (where.removedAt === null) list = list.filter((a) => !a.removedAt);
        if (where.removedAt?.not === null) list = list.filter((a) => a.removedAt);
        if (where.filename?.contains) {
          const term = where.filename.contains.toLowerCase();
          list = list.filter((a) => a.filename.toLowerCase().includes(term));
        }
        return list;
      }),
      findUnique: jest.fn(async ({ where }: any) => {
        return mockAttachments.find((a) => a.id === where.id) || null;
      }),
      updateMany: jest.fn(async ({ where, data }: any) => {
        const attachment = mockAttachments.find((a) => a.id === where.id && !a.removedAt);
        if (!attachment) return { count: 0 };
        Object.assign(attachment, data);
        return { count: 1 };
      }),
      deleteMany: jest.fn(async () => ({ count: 0 })),
      count: jest.fn(async ({ where }: any) => {
        return mockAttachments.filter((a) => a.fileKey === where.fileKey).length;
      }),
    },
    auditLog: {
      create: jest.fn(async ({ data }: any) => {
        const log = { id: `log-${Date.now()}`, ...data, createdAt: new Date() };
        auditLogs.push(log);
        return log;
      }),
    },
    document: {
      findUnique: jest.fn(async ({ where }: any) => {
        if (where.id === 'doc-1') {
          return { id: 'doc-1', workspaceId: 'ws-100', isDeleted: false };
        }
        return null;
      }),
    },
  };

  const mockRedis = {
    get: jest.fn(async (key: string) => redisMap.get(key) || null),
    set: jest.fn(async (key: string, val: string) => {
      redisMap.set(key, val);
      return 'OK';
    }),
    del: jest.fn(async (key: string) => {
      redisMap.delete(key);
      return 1;
    }),
  };

  const mockMinio = {
    statObject: jest.fn(async () => ({ size: 1000 })),
    deleteObject: jest.fn(async () => true),
    getPresignedGetUrl: jest.fn(async (key: string) => `https://s3.example.com/${key}?sig=123`),
  };

  const mockGuard = {
    resolveEffectivePermission: jest.fn(async () => 'EDIT'),
  };

  beforeAll(async () => {
    const module: TestingModule = await Test.createTestingModule({
      controllers: [AttachmentController],
      providers: [
        AttachmentService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
        { provide: MinioService, useValue: mockMinio },
        { provide: DocumentPermissionGuard, useValue: mockGuard },
      ],
    }).compile();

    controller = module.get<AttachmentController>(AttachmentController);
    service = module.get<AttachmentService>(AttachmentService);
  });

  it('calculates workspace storage statistics correctly', async () => {
    const stats = await controller.getStorageStats({ id: 'user-admin' }, 'ws-100');

    expect(stats.totalFiles).toBe(2);
    // 50MB + 10MB = 60MB = 62914560 bytes
    expect(stats.totalBytes).toBe(60 * 1024 * 1024);
    expect(stats.quotaBytes).toBe(1024 * 1024 * 1024); // 1 GB
    expect(stats.usedPercentage).toBeGreaterThan(5); // ~5.86%
    expect(stats.topFiles.length).toBe(2);
    expect(stats.topFiles[0].filename).toBe('report.pdf');
    expect(stats.topFiles[0].docTitle).toBe('Q4 Annual Report');
    expect(stats.topFiles[0].uploaderName).toBe('AdminAlice');
  });

  it('does not leak restricted document filenames or titles through workspace attachment lists', async () => {
    mockGuard.resolveEffectivePermission.mockResolvedValueOnce('NONE');
    const files = await service.getWorkspaceAttachments('user-bob', 'ws-100');
    expect(files.some((file) => file.docId === 'doc-1')).toBe(false);
  });

  it('lists workspace attachments with search filter and metadata', async () => {
    const listAll = await controller.getWorkspaceAttachments({ id: 'user-bob' }, 'ws-100');
    expect(listAll.length).toBe(2);

    const listFiltered = await controller.getWorkspaceAttachments({ id: 'user-bob' }, 'ws-100', 'diagram');
    expect(listFiltered.length).toBe(1);
    expect(listFiltered[0].filename).toBe('architecture-diagram.png');
    expect(listFiltered[0].uploaderName).toBe('Bob');
  });

  it('rejects access from non-workspace members and non-admin editors for stats', async () => {
    await expect(
      controller.getStorageStats({ id: 'stranger' }, 'ws-100'),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      controller.getStorageStats({ id: 'user-bob' }, 'ws-100'),
    ).rejects.toThrow(ForbiddenException);

    await expect(
      controller.getWorkspaceAttachments({ id: 'stranger' }, 'ws-100'),
    ).rejects.toThrow(ForbiddenException);
  });

  it('deletes attachment and records ATTACHMENT_DELETE audit log', async () => {
    const initialLogCount = auditLogs.length;
    const res = await controller.deleteAttachment({ id: 'user-admin' }, 'att-2');
    expect(res.success).toBe(true);

    // Audit log should be recorded
    expect(auditLogs.length).toBe(initialLogCount + 1);
    const deleteLog = auditLogs.find((l) => l.action === AuditAction.ATTACHMENT_DELETE);
    expect(deleteLog).toBeDefined();
    expect(deleteLog.details.attachmentId).toBe('att-2');
    expect(deleteLog.details.filename).toBe('architecture-diagram.png');
  });
});
