import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import {
  DocPermission,
  LockDocumentResponse,
  LockHeartbeatResponse,
  UserRole,
} from '@syncnote/shared';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';

@Injectable()
export class LockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  /**
   * 申请文档独占排他锁 (SET NX EX 60)
   */
  async acquireLock(docId: string, userId: string): Promise<LockDocumentResponse> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    // 校验调用者对文档的有效权限
    const perm = await this.permissionGuard.resolveEffectivePermission(doc, { userId });
    if (perm === DocPermission.NONE) {
      // 安全模糊化处理：非空间成员或未授权受限页面统一返回 404
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (perm === DocPermission.READ) {
      throw new ForbiddenException('只读权限无法申请文档排他锁');
    }

    const lockKey = `lock:doc:${docId}`;
    const acquired = await this.redis.set(lockKey, userId, 'EX', 60, 'NX');
    if (!acquired) {
      throw new ConflictException('当前文档已被他人锁定');
    }

    try {
      await this.prisma.document.update({
        where: { id: docId },
        data: {
          isLocked: true,
          lockedBy: userId,
        },
      });
    } catch (err) {
      // 回滚 Redis 租约锁，防止死锁
      await this.redis.del(lockKey);
      throw err;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true },
    });

    await this.redis.publish(
      'channel:doc:lock',
      JSON.stringify({
        type: 'DOC_LOCKED',
        docId,
        lockedBy: userId,
        username: user?.username || '用户',
      }),
    );

    return {
      docId,
      isLocked: true,
      lockedBy: userId,
      lockedAt: new Date().toISOString(),
      expiresInSeconds: 60,
    };
  }

  /**
   * 持锁人 20s 心跳续期 (重置为 60s)
   */
  async heartbeat(docId: string, userId: string): Promise<LockHeartbeatResponse> {
    const lockKey = `lock:doc:${docId}`;

    const luaRenewScript = `
      if redis.call("get", KEYS[1]) == ARGV[1] then
        redis.call("expire", KEYS[1], tonumber(ARGV[2]))
        return 1
      else
        local holder = redis.call("get", KEYS[1])
        if not holder then
          return -1
        else
          return -2
        end
      end
    `;

    let res: any;
    if (typeof (this.redis as any).eval === 'function') {
      try {
        res = await this.redis.eval(luaRenewScript, 1, lockKey, userId, 60);
      } catch {
        res = null;
      }
    }

    if (res === null || res === undefined) {
      // Fallback for mock environments without Redis eval support
      const currentHolder = await this.redis.get(lockKey);
      if (!currentHolder) {
        throw new ConflictException('文档锁已过期或不存在');
      }
      if (currentHolder !== userId) {
        throw new ForbiddenException('非当前持锁人，无法续期');
      }
      await this.redis.expire(lockKey, 60);
      res = 1;
    }

    if (res === -1) {
      throw new ConflictException('文档锁已过期或不存在');
    }
    if (res === -2) {
      throw new ForbiddenException('非当前持锁人，无法续期');
    }

    return {
      success: true,
      expiresInSeconds: 60,
    };
  }

  /**
   * 持锁人主动释放文档锁
   */
  async unlock(docId: string, userId: string): Promise<boolean> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const lockKey = `lock:doc:${docId}`;
    const luaReleaseScript = `
      if redis.call("get", KEYS[1]) == ARGV[1] then
        return redis.call("del", KEYS[1])
      else
        return 0
      end
    `;

    let released: any = null;
    if (typeof (this.redis as any).eval === 'function') {
      try {
        released = await this.redis.eval(luaReleaseScript, 1, lockKey, userId);
      } catch {
        released = null;
      }
    }

    if (released === null || released === undefined) {
      // Fallback for mock environments without Redis eval support
      const currentHolder = await this.redis.get(lockKey);
      if (currentHolder) {
        if (currentHolder !== userId) {
          throw new ForbiddenException('非当前持锁人无权解锁');
        }
        await this.redis.del(lockKey);
        released = 1;
      } else {
        if (doc.isLocked && doc.lockedBy && doc.lockedBy !== userId) {
          throw new ForbiddenException('非当前持锁人无权解锁');
        }
        released = 0;
      }
    } else if (released === 0) {
      const currentHolder = await this.redis.get(lockKey);
      if (currentHolder && currentHolder !== userId) {
        throw new ForbiddenException('非当前持锁人无权解锁');
      }
    }

    // 仅在当前数据库记录的持锁人仍是当前用户时更新，防止覆写后继获得者的记录
    await this.prisma.document.updateMany({
      where: {
        id: docId,
        lockedBy: userId,
      },
      data: {
        isLocked: false,
        lockedBy: null,
      },
    });

    await this.redis.publish(
      'channel:doc:unlock',
      JSON.stringify({
        type: 'DOC_UNLOCKED',
        docId,
      }),
    );

    return true;
  }

  /**
   * 管理员强制解锁
   */
  async forceUnlock(docId: string, userId: string): Promise<boolean> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const member = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: doc.workspaceId,
          userId,
        },
      },
    });

    if (!member || (member.role !== UserRole.OWNER && member.role !== UserRole.ADMIN)) {
      throw new ForbiddenException('仅空间管理员或所有者可强制解锁');
    }

    const lockKey = `lock:doc:${docId}`;
    await this.redis.del(lockKey);

    await this.prisma.document.update({
      where: { id: docId },
      data: {
        isLocked: false,
        lockedBy: null,
      },
    });

    await this.redis.publish(
      'channel:doc:unlock',
      JSON.stringify({
        type: 'DOC_UNLOCKED',
        docId,
      }),
    );

    return true;
  }

  /**
   * 超时自愈检测：当 Redis TTL 到期自然销毁时，重置数据库 is_locked 状态并广播
   */
  async autoHealExpiredLock(docId: string): Promise<boolean> {
    const lockKey = `lock:doc:${docId}`;
    const currentHolder = await this.redis.get(lockKey);

    if (!currentHolder) {
      const doc = await this.prisma.document.findUnique({
        where: { id: docId },
      });

      if (doc && doc.isLocked) {
        await this.prisma.document.update({
          where: { id: docId },
          data: {
            isLocked: false,
            lockedBy: null,
          },
        });

        await this.redis.publish(
          'channel:doc:unlock',
          JSON.stringify({
            type: 'DOC_UNLOCKED',
            docId,
          }),
        );
        return true;
      }
    }
    return false;
  }
}
