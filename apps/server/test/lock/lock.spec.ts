import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { LockService } from '../../src/modules/lock/lock.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { UserRole } from '@syncnote/shared';

describe('Freeze Lock Governance Service (lock.spec.ts)', () => {
  let lockService: LockService;
  let mockPrisma: any;
  let mockRedis: any;

  const publishedEvents: Array<{ channel: string; message: any }> = [];

  beforeEach(async () => {
    publishedEvents.length = 0;

    mockRedis = {
      publish: jest.fn(async (channel: string, message: string) => {
        publishedEvents.push({ channel, message: JSON.parse(message) });
        return 1;
      }),
    };

    const docDb = new Map<string, any>();
    docDb.set('doc-1', {
      id: 'doc-1',
      workspaceId: 'ws-1',
      title: '测试定稿文档',
      isLocked: false,
      lockedBy: null,
      lockedAt: null,
      lockReason: null,
      isDeleted: false,
      treePath: '/doc-1/',
    });

    const userDb = new Map<string, any>();
    userDb.set('user-alice', { id: 'user-alice', username: 'Alice' });
    userDb.set('user-bob', { id: 'user-bob', username: 'Bob' });
    userDb.set('user-admin', { id: 'user-admin', username: 'Admin' });
    userDb.set('user-owner', { id: 'user-owner', username: 'Owner' });

    const memberDb = new Map<string, any>();
    memberDb.set('ws-1_user-alice', { workspaceId: 'ws-1', userId: 'user-alice', role: UserRole.EDITOR });
    memberDb.set('ws-1_user-bob', { workspaceId: 'ws-1', userId: 'user-bob', role: UserRole.EDITOR });
    memberDb.set('ws-1_user-admin', { workspaceId: 'ws-1', userId: 'user-admin', role: UserRole.ADMIN });
    memberDb.set('ws-1_user-owner', { workspaceId: 'ws-1', userId: 'user-owner', role: UserRole.OWNER });
    memberDb.set('ws-1_user-viewer', { workspaceId: 'ws-1', userId: 'user-viewer', role: UserRole.VIEWER });

    mockPrisma = {
      document: {
        findUnique: jest.fn(async ({ where }: any) => {
          return docDb.get(where.id) || null;
        }),
        findMany: jest.fn(async ({ where }: any) =>
          [...docDb.values()].filter(
            (doc) => where.id.in.includes(doc.id) && doc.isRestricted,
          ),
        ),
        update: jest.fn(async ({ where, data }: any) => {
          const current = docDb.get(where.id);
          if (!current) throw new NotFoundException();
          const updated = { ...current, ...data };
          docDb.set(where.id, updated);
          return updated;
        }),
      },
      user: {
        findUnique: jest.fn(async ({ where }: any) => {
          return userDb.get(where.id) || null;
        }),
      },
      workspaceMember: {
        findUnique: jest.fn(async ({ where }: any) => {
          const key = `${where.workspaceId_userId.workspaceId}_${where.workspaceId_userId.userId}`;
          return memberDb.get(key) || null;
        }),
      },
      documentAcl: { findUnique: jest.fn(async () => null) },
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LockService,
        DocumentPermissionGuard,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
      ],
    }).compile();

    lockService = module.get<LockService>(LockService);
  });

  it('persists freeze lock with reason, broadcasts DOC_LOCKED, and rejects duplicate locking with 409', async () => {
    const lockRes = await lockService.acquireLock('doc-1', 'user-alice', '季度归档定稿');
    expect(lockRes.isLocked).toBe(true);
    expect(lockRes.lockedBy).toBe('user-alice');
    expect(lockRes.lockedByName).toBe('Alice');
    expect(lockRes.lockReason).toBe('季度归档定稿');

    await expect(lockService.acquireLock('doc-1', 'user-bob')).rejects.toThrow(ConflictException);

    expect(publishedEvents).toHaveLength(1);
    expect(publishedEvents[0].channel).toBe('channel:doc:lock');
    expect(publishedEvents[0].message.type).toBe('DOC_LOCKED');
    expect(publishedEvents[0].message.lockReason).toBe('季度归档定稿');
  });

  it('allows locker本人, ADMIN, or OWNER to unlock, while blocking other editors', async () => {
    await lockService.acquireLock('doc-1', 'user-alice', '定稿冻结');

    await expect(lockService.unlock('doc-1', 'user-bob')).rejects.toThrow(ForbiddenException);

    // Original locker can unlock
    await expect(lockService.unlock('doc-1', 'user-alice')).resolves.toBe(true);
    const unlockedDoc = await mockPrisma.document.findUnique({ where: { id: 'doc-1' } });
    expect(unlockedDoc.isLocked).toBe(false);
    expect(unlockedDoc.lockedBy).toBeNull();
    expect(unlockedDoc.lockReason).toBeNull();

    // Admin can also unlock another user's freeze lock directly
    await lockService.acquireLock('doc-1', 'user-alice', '再次冻结');
    await expect(lockService.unlock('doc-1', 'user-admin')).resolves.toBe(true);
  });

  it('allows admin or owner to force-unlock, rejecting normal editors', async () => {
    await lockService.acquireLock('doc-1', 'user-alice');
    await expect(lockService.forceUnlock('doc-1', 'user-bob')).rejects.toThrow(ForbiddenException);
    await expect(lockService.forceUnlock('doc-1', 'user-owner')).resolves.toBe(true);

    const unlockEvent = publishedEvents.find((e) => e.channel === 'channel:doc:unlock');
    expect(unlockEvent).toBeDefined();
    expect(unlockEvent!.message.type).toBe('DOC_UNLOCKED');
  });

  it('rejects lock requests from non-members (404) and VIEWER members (403)', async () => {
    await expect(lockService.acquireLock('doc-1', 'outsider')).rejects.toThrow(NotFoundException);
    await expect(lockService.acquireLock('doc-1', 'user-viewer')).rejects.toThrow(ForbiddenException);
    await expect(lockService.forceUnlock('doc-1', 'outsider')).rejects.toThrow(NotFoundException);
  });

  it('prevents workspace ADMIN downgraded to READ ACL from unlocking a restricted doc', async () => {
    mockPrisma.document.findUnique.mockImplementationOnce(async () => ({
      id: 'doc-secret',
      workspaceId: 'ws-1',
      title: '受限文档',
      isLocked: true,
      lockedBy: 'user-owner',
      isDeleted: false,
      isRestricted: true,
      treePath: '/doc-secret/',
      createdBy: 'user-owner',
    })).mockImplementationOnce(async () => ({
      id: 'doc-secret',
      workspaceId: 'ws-1',
      title: '受限文档',
      isLocked: true,
      lockedBy: 'user-owner',
      isDeleted: false,
      isRestricted: true,
      treePath: '/doc-secret/',
      createdBy: 'user-owner',
    }));
    mockPrisma.documentAcl.findUnique.mockResolvedValueOnce({
      docId: 'doc-secret',
      userId: 'user-admin',
      permission: 'READ',
    });

    await expect(lockService.unlock('doc-secret', 'user-admin')).rejects.toThrow(ForbiddenException);
    expect(publishedEvents).toHaveLength(0);
  });

  it('rejects VIEWER unlock on unlocked docs and keeps EDITOR unlock idempotent without events', async () => {
    await expect(lockService.unlock('doc-1', 'user-viewer')).rejects.toThrow(ForbiddenException);
    expect(publishedEvents).toHaveLength(0);

    await expect(lockService.unlock('doc-1', 'user-alice')).resolves.toBe(true);
    expect(publishedEvents).toHaveLength(0);
  });
});
