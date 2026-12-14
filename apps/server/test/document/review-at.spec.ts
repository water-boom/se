import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { Test, TestingModule } from '@nestjs/testing';
import { AuditAction, DocPermission, UserRole } from '@syncnote/shared';
import { plainToInstance } from 'class-transformer';
import { validate } from 'class-validator';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { AuditService } from '../../src/modules/audit/audit.service';
import { DocumentController } from '../../src/modules/document/document.controller';
import { DocumentService } from '../../src/modules/document/document.service';
import { UpdateDocumentMetaRequestDto } from '../../src/modules/document/dto/update-document-meta.dto';
import { LockDocumentRequestDto } from '../../src/modules/lock/dto/lock-document.dto';
import { LockController } from '../../src/modules/lock/lock.controller';
import { LockService } from '../../src/modules/lock/lock.service';
import { SearchService } from '../../src/modules/search/search.service';
import { LexoRankService } from '../../src/modules/tree/lexorank.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';

describe('Wave 2A (S-KB-4): Document Freshness reviewAt & Lock Sync', () => {
  let docController: DocumentController;
  let lockController: LockController;
  let docDb: Map<string, any>;
  let auditLogs: any[];
  let searchSyncMock: jest.Mock;

  beforeEach(async () => {
    const now = new Date('2026-12-01T00:00:00.000Z');
    docDb = new Map<string, any>([
      [
        'doc-1',
        {
          id: 'doc-1',
          workspaceId: 'ws-1',
          parentId: null,
          treePath: '/doc-1/',
          rank: '0|100000',
          title: 'SOP Handover',
          icon: '📘',
          cover: null,
          reviewAt: null,
          contentAst: { type: 'doc', content: [] },
          contentMd: 'Body',
          currentVersion: 1,
          isRestricted: false,
          isLocked: false,
          lockedBy: null,
          lockedAt: null,
          lockReason: null,
          isDeleted: false,
          createdBy: 'user-alice',
          createdAt: now,
          updatedAt: now,
        },
      ],
    ]);
    auditLogs = [];
    searchSyncMock = jest.fn(async () => {});

    const mockPrisma: any = {
      workspace: {
        findUnique: jest.fn(async ({ where }: any) =>
          where.id === 'ws-1' ? { id: 'ws-1', name: 'Main' } : null,
        ),
      },
      workspaceMember: {
        findUnique: jest.fn(async ({ where }: any) => ({
          workspaceId: where.workspaceId_userId.workspaceId,
          userId: where.workspaceId_userId.userId,
          role: UserRole.OWNER,
        })),
      },
      user: {
        findUnique: jest.fn(async ({ where }: any) => ({
          id: where.id,
          username: 'Alice',
        })),
      },
      document: {
        findUnique: jest.fn(async ({ where }: any) => docDb.get(where.id) || null),
        findMany: jest.fn(async ({ where }: any) => {
          if (where.id?.in) {
            return [...docDb.values()].filter(
              (d) => where.id.in.includes(d.id) && (!where.isRestricted || d.isRestricted),
            );
          }
          return [...docDb.values()].filter(
            (d) => d.workspaceId === where.workspaceId && !d.isDeleted,
          );
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const cur = docDb.get(where.id);
          const next = { ...cur, ...data, updatedAt: new Date() };
          docDb.set(where.id, next);
          return next;
        }),
      },
      documentAcl: {
        findMany: jest.fn(async () => []),
      },
      $transaction: jest.fn(async (cb: any) => cb(mockPrisma)),
    };

    const mockRedis: any = {
      publish: jest.fn(async () => 1),
    };

    const module: TestingModule = await Test.createTestingModule({
      controllers: [DocumentController, LockController],
      providers: [
        DocumentService,
        LockService,
        DocumentPermissionGuard,
        LexoRankService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
        {
          provide: AuditService,
          useValue: {
            recordLog: jest.fn(async (entry: any) => {
              auditLogs.push(entry);
            }),
          },
        },
        {
          provide: SearchService,
          useValue: {
            syncDocument: searchSyncMock,
          },
        },
      ],
    }).compile();

    docController = module.get<DocumentController>(DocumentController);
    lockController = module.get<LockController>(LockController);
  });

  it('validates DTO reviewAt ISO 8601 format (allows valid ISO or null, rejects invalid)', async () => {
    expect(
      await validate(
        plainToInstance(UpdateDocumentMetaRequestDto, {
          reviewAt: '2027-01-15T00:00:00.000Z',
        }),
      ),
    ).toHaveLength(0);
    expect(
      await validate(
        plainToInstance(UpdateDocumentMetaRequestDto, { reviewAt: null }),
      ),
    ).toHaveLength(0);

    const invalidMetaErrors = await validate(
      plainToInstance(UpdateDocumentMetaRequestDto, { reviewAt: 'not-a-date' }),
    );
    expect(invalidMetaErrors.map((e) => e.property)).toContain('reviewAt');

    const invalidLockErrors = await validate(
      plainToInstance(LockDocumentRequestDto, {
        reason: 'Archive',
        reviewAt: '2026-02-30',
      }),
    );
    expect(invalidLockErrors.map((e) => e.property)).toContain('reviewAt');
  });

  it('updates and clears reviewAt via /meta when unlocked, serializes in tree & detail, and records audit', async () => {
    const targetIso = '2027-03-01T09:30:00.000Z';
    const updated = await docController.updateMeta(
      'doc-1',
      'user-alice',
      {},
      { reviewAt: targetIso },
    );

    expect(updated.reviewAt).toBe(targetIso);
    expect(docDb.get('doc-1').reviewAt).toBeInstanceOf(Date);
    expect(auditLogs.at(-1)).toMatchObject({
      action: AuditAction.DOC_META_UPDATE,
      details: expect.objectContaining({ reviewAt: targetIso }),
    });
    expect(searchSyncMock).toHaveBeenCalledWith('doc-1');

    const tree = await docController.getTree('ws-1', 'user-alice');
    expect(tree[0].reviewAt).toBe(targetIso);

    const detail = await docController.findOne('doc-1', 'user-alice', {});
    expect(detail.reviewAt).toBe(targetIso);

    const cleared = await docController.updateMeta(
      'doc-1',
      'user-alice',
      {},
      { reviewAt: null },
    );
    expect(cleared.reviewAt).toBeNull();
    expect(auditLogs.at(-1).details.reviewAt).toBeNull();
  });

  it('rejects invalid reviewAt with 400 and blocks /meta reviewAt changes when locked (BR-01)', async () => {
    await expect(
      docController.updateMeta(
        'doc-1',
        'user-alice',
        {},
        { reviewAt: 'invalid-date' },
      ),
    ).rejects.toThrow(BadRequestException);

    await lockController.acquireLock('doc-1', 'user-alice', {
      reason: 'Q4 Freeze',
      reviewAt: '2027-06-01T00:00:00.000Z',
    });

    await expect(
      docController.updateMeta(
        'doc-1',
        'user-alice',
        {},
        { reviewAt: '2027-07-01T00:00:00.000Z' },
      ),
    ).rejects.toThrow(ForbiddenException);
  });

  it('persists reviewAt via POST /lock, rejects invalid reviewAt on /lock, and triggers SearchService sync on lock/unlock/forceUnlock', async () => {
    await expect(
      lockController.acquireLock('doc-1', 'user-alice', {
        reason: 'Bad date',
        reviewAt: '2026-02-30',
      }),
    ).rejects.toThrow(BadRequestException);

    const reviewIso = '2027-05-01T08:00:00.000Z';
    const lockRes = await lockController.acquireLock('doc-1', 'user-alice', {
      reason: 'Annual Review Freeze',
      reviewAt: reviewIso,
    });
    expect(lockRes.isLocked).toBe(true);
    expect(lockRes.reviewAt).toBe(reviewIso);
    expect(docDb.get('doc-1').reviewAt.toISOString()).toBe(reviewIso);
    expect(searchSyncMock).toHaveBeenCalledTimes(1);

    await lockController.unlock('doc-1', 'user-alice');
    expect(searchSyncMock).toHaveBeenCalledTimes(2);

    await lockController.acquireLock('doc-1', 'user-alice', {
      reason: 'Re-lock',
      reviewAt: null,
    });
    expect(docDb.get('doc-1').reviewAt).toBeNull();
    expect(searchSyncMock).toHaveBeenCalledTimes(3);

    await lockController.forceUnlock('doc-1', 'user-alice');
    expect(searchSyncMock).toHaveBeenCalledTimes(4);
  });
});
