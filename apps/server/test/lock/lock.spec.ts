import { Test, TestingModule } from '@nestjs/testing';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { LockService } from '../../src/modules/lock/lock.service';
import { PrismaService } from '../../src/prisma/prisma.service';
import { RedisService } from '../../src/redis/redis.service';
import { DocumentPermissionGuard } from '../../src/guards/document-permission.guard';
import { DocPermission, UserRole } from '@syncnote/shared';

describe('Task-17: Redis Distributed Lease Lock (lock.spec.ts)', () => {
  let lockService: LockService;
  let mockPrisma: any;
  let mockRedis: any;
  let mockGuard: any;

  // In-memory Redis simulation
  const redisStore = new Map<string, { value: string; expireAt: number }>();
  const publishedEvents: Array<{ channel: string; message: any }> = [];

  beforeEach(async () => {
    redisStore.clear();
    publishedEvents.length = 0;

    mockRedis = {
      set: jest.fn(async (key: string, val: string, mode?: string, duration?: number, flag?: string) => {
        const now = Date.now();
        const existing = redisStore.get(key);
        const isExpired = existing && existing.expireAt <= now;

        if (flag === 'NX' && existing && !isExpired) {
          return null;
        }

        const ttlSec = mode === 'EX' ? (duration || 60) : 60;
        redisStore.set(key, { value: val, expireAt: now + ttlSec * 1000 });
        return 'OK';
      }),
      get: jest.fn(async (key: string) => {
        const entry = redisStore.get(key);
        if (!entry) return null;
        if (entry.expireAt <= Date.now()) {
          redisStore.delete(key);
          return null;
        }
        return entry.value;
      }),
      del: jest.fn(async (key: string) => {
        const existed = redisStore.delete(key);
        return existed ? 1 : 0;
      }),
      expire: jest.fn(async (key: string, seconds: number) => {
        const entry = redisStore.get(key);
        if (!entry || entry.expireAt <= Date.now()) {
          redisStore.delete(key);
          return 0;
        }
        entry.expireAt = Date.now() + seconds * 1000;
        return 1;
      }),
      eval: jest.fn(async (script: string, numKeys: number, ...args: any[]) => {
        const key = args[0] as string;
        const arg1 = args[1] as string;
        const arg2 = args[2];
        const entry = redisStore.get(key);
        const currentHolder = entry && entry.expireAt > Date.now() ? entry.value : null;

        if (script.includes('del')) {
          if (currentHolder === arg1) {
            redisStore.delete(key);
            return 1;
          }
          return 0;
        }

        if (script.includes('expire')) {
          if (!currentHolder) return -1;
          if (currentHolder !== arg1) return -2;
          entry!.expireAt = Date.now() + Number(arg2) * 1000;
          return 1;
        }

        return null;
      }),
      publish: jest.fn(async (channel: string, message: string) => {
        publishedEvents.push({ channel, message: JSON.parse(message) });
        return 1;
      }),
    };

    mockGuard = {
      resolveEffectivePermission: jest.fn(async (doc: any, user: any) => {
        const userId = user?.userId;
        if (userId === 'user-viewer') return DocPermission.READ;
        if (userId === 'user-stranger') return DocPermission.NONE;
        return DocPermission.EDIT;
      }),
    };

    const docDb = new Map<string, any>();
    docDb.set('doc-1', {
      id: 'doc-1',
      workspaceId: 'ws-1',
      title: '测试锁定文档',
      isLocked: false,
      lockedBy: null,
      isDeleted: false,
    });

    const userDb = new Map<string, any>();
    userDb.set('user-alice', { id: 'user-alice', username: 'Alice' });
    userDb.set('user-bob', { id: 'user-bob', username: 'Bob' });
    userDb.set('user-admin', { id: 'user-admin', username: 'Admin' });

    const memberDb = new Map<string, any>();
    memberDb.set('ws-1_user-alice', { workspaceId: 'ws-1', userId: 'user-alice', role: UserRole.EDITOR });
    memberDb.set('ws-1_user-bob', { workspaceId: 'ws-1', userId: 'user-bob', role: UserRole.EDITOR });
    memberDb.set('ws-1_user-admin', { workspaceId: 'ws-1', userId: 'user-admin', role: UserRole.ADMIN });

    mockPrisma = {
      document: {
        findUnique: jest.fn(async ({ where }: any) => {
          return docDb.get(where.id) || null;
        }),
        update: jest.fn(async ({ where, data }: any) => {
          const current = docDb.get(where.id);
          if (!current) throw new NotFoundException();
          const updated = { ...current, ...data };
          docDb.set(where.id, updated);
          return updated;
        }),
        updateMany: jest.fn(async ({ where, data }: any) => {
          const current = docDb.get(where.id);
          if (!current) return { count: 0 };
          if (where.lockedBy && current.lockedBy !== where.lockedBy) {
            return { count: 0 };
          }
          const updated = { ...current, ...data };
          docDb.set(where.id, updated);
          return { count: 1 };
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
    };

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        LockService,
        { provide: PrismaService, useValue: mockPrisma },
        { provide: RedisService, useValue: mockRedis },
        { provide: DocumentPermissionGuard, useValue: mockGuard },
      ],
    }).compile();

    lockService = module.get<LockService>(LockService);
  });

  describe('Concurrent Lock Acquisition', () => {
    it('allows only 1 user to acquire the lock concurrently, rejecting others with 409', async () => {
      const docId = 'doc-1';

      // Alice and Bob simultaneously try to acquire the lock
      const results = await Promise.allSettled([
        lockService.acquireLock(docId, 'user-alice'),
        lockService.acquireLock(docId, 'user-bob'),
      ]);

      const fulfilled = results.filter((r) => r.status === 'fulfilled');
      const rejected = results.filter((r) => r.status === 'rejected');

      expect(fulfilled).toHaveLength(1);
      expect(rejected).toHaveLength(1);

      const winnerResponse = (fulfilled[0] as PromiseFulfilledResult<any>).value;
      expect(winnerResponse.isLocked).toBe(true);
      expect(winnerResponse.expiresInSeconds).toBe(60);

      const loserError = (rejected[0] as PromiseRejectedResult).reason;
      expect(loserError).toBeInstanceOf(ConflictException);
      expect(loserError.message).toContain('已被他人锁定');

      // Verify Redis signal DOC_LOCKED was broadcast
      expect(publishedEvents).toHaveLength(1);
      expect(publishedEvents[0].channel).toBe('channel:doc:lock');
      expect(publishedEvents[0].message.type).toBe('DOC_LOCKED');
      expect(publishedEvents[0].message.docId).toBe(docId);
    });
  });

  describe('20s Heartbeat Renewal', () => {
    it('renews lease TTL to 60s for the lock holder', async () => {
      const docId = 'doc-1';
      await lockService.acquireLock(docId, 'user-alice');

      const heartbeatRes = await lockService.heartbeat(docId, 'user-alice');
      expect(heartbeatRes.success).toBe(true);
      expect(heartbeatRes.expiresInSeconds).toBe(60);
    });

    it('rejects heartbeat from non-holder with 403 Forbidden', async () => {
      const docId = 'doc-1';
      await lockService.acquireLock(docId, 'user-alice');

      await expect(lockService.heartbeat(docId, 'user-bob')).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('Unlock and Force-Unlock', () => {
    it('allows holder to unlock, resetting state and broadcasting DOC_UNLOCKED', async () => {
      const docId = 'doc-1';
      await lockService.acquireLock(docId, 'user-alice');

      const result = await lockService.unlock(docId, 'user-alice');
      expect(result).toBe(true);

      const doc = await mockPrisma.document.findUnique({ where: { id: docId } });
      expect(doc.isLocked).toBe(false);
      expect(doc.lockedBy).toBeNull();

      const unlockEvent = publishedEvents.find((e) => e.channel === 'channel:doc:unlock');
      expect(unlockEvent).toBeDefined();
      expect(unlockEvent!.message.type).toBe('DOC_UNLOCKED');
    });

    it('rejects unlock by non-holder with 403 Forbidden', async () => {
      const docId = 'doc-1';
      await lockService.acquireLock(docId, 'user-alice');

      await expect(lockService.unlock(docId, 'user-intruder')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('allows admin to force-unlock a document locked by another user', async () => {
      const docId = 'doc-1';
      await lockService.acquireLock(docId, 'user-alice');

      const result = await lockService.forceUnlock(docId, 'user-admin');
      expect(result).toBe(true);

      const doc = await mockPrisma.document.findUnique({ where: { id: docId } });
      expect(doc.isLocked).toBe(false);
    });

    it('rejects force-unlock by non-admin member with 403 Forbidden', async () => {
      const docId = 'doc-1';
      await lockService.acquireLock(docId, 'user-alice');

      await expect(lockService.forceUnlock(docId, 'user-bob')).rejects.toThrow(
        ForbiddenException,
      );
    });
  });

  describe('Timeout Self-Healing', () => {
    it('automatically heals document state when Redis key naturally expires after 60s', async () => {
      const docId = 'doc-1';
      await lockService.acquireLock(docId, 'user-alice');

      // Simulate Redis key expiring naturally after 60s timeout
      redisStore.delete(`lock:doc:${docId}`);

      // Call autoHealExpiredLock
      const healed = await lockService.autoHealExpiredLock(docId);
      expect(healed).toBe(true);

      const doc = await mockPrisma.document.findUnique({ where: { id: docId } });
      expect(doc.isLocked).toBe(false);
      expect(doc.lockedBy).toBeNull();

      const unlockEvent = publishedEvents.find((e) => e.channel === 'channel:doc:unlock');
      expect(unlockEvent).toBeDefined();
      expect(unlockEvent!.message.type).toBe('DOC_UNLOCKED');
    });

    it('rejects lock acquisition from read-only viewer with 403 Forbidden', async () => {
      const docId = 'doc-1';
      await expect(lockService.acquireLock(docId, 'user-viewer')).rejects.toThrow(
        ForbiddenException,
      );
    });

    it('rejects lock acquisition from stranger outside workspace with 404 Not Found', async () => {
      const docId = 'doc-1';
      await expect(lockService.acquireLock(docId, 'user-stranger')).rejects.toThrow(
        NotFoundException,
      );
    });
  });
});
