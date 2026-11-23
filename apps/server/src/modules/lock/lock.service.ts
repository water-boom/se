import {
  Injectable,
  NotFoundException,
  ConflictException,
  ForbiddenException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import {
  DocPermission,
  LockDocumentResponse,
  LockHeartbeatResponse,
  UserRole,
} from '@syncnote/shared';

const DOCUMENT_LEASE_TTL_S = 60;

@Injectable()
export class LockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  private async authorize(docId: string, userId: string, edit = true): Promise<void> {
    const permission = await this.permissionGuard.resolveEffectivePermission(docId, userId ? { userId } : undefined);
    if (permission === DocPermission.NONE) throw new NotFoundException('文档记录不存在或已被删除');
    if (edit && ![DocPermission.EDIT, DocPermission.ADMIN, DocPermission.OWNER].includes(permission)) {
      throw new ForbiddenException('需要文档编辑权限才能管理文档锁');
    }
  }

  /** 申请文档独占租约排他锁。 */
  async acquireLock(docId: string, userId: string): Promise<LockDocumentResponse> {
    await this.authorize(docId, userId);
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const lockKey = `lock:doc:${docId}`;
    const acquired = await this.redis.set(lockKey, userId, 'EX', DOCUMENT_LEASE_TTL_S, 'NX');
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
      // 数据库写入失败时回滚 Redis 锁，防止死锁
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

  /** 续期文档租约锁 TTL。 */
  async heartbeat(docId: string, userId: string): Promise<LockHeartbeatResponse> {
    await this.authorize(docId, userId);
    const lockKey = `lock:doc:${docId}`;
    const currentHolder = await this.redis.get(lockKey);

    if (!currentHolder) {
      throw new ConflictException('文档锁已过期或不存在');
    }

    if (currentHolder !== userId) {
      throw new ForbiddenException('非当前持锁人，无法续期');
    }

    await this.redis.expire(lockKey, DOCUMENT_LEASE_TTL_S);

    return {
      success: true,
      expiresInSeconds: DOCUMENT_LEASE_TTL_S,
    };
  }

  /** 释放文档租约排他锁。 */
  async unlock(docId: string, userId: string): Promise<boolean> {
    await this.authorize(docId, userId);
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const lockKey = `lock:doc:${docId}`;
    const currentHolder = await this.redis.get(lockKey);

    if (currentHolder) {
      if (currentHolder !== userId) {
        throw new ForbiddenException('非当前持锁人无权解锁');
      }
    } else if (doc.isLocked && doc.lockedBy && doc.lockedBy !== userId) {
      throw new ForbiddenException('非当前持锁人无权解锁');
    }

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

  /** 管理员强制解除文档排他锁。 */
  async forceUnlock(docId: string, userId: string): Promise<boolean> {
    await this.authorize(docId, userId, false);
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

  /** 检查锁过期状态并自愈重置数据库锁定标记。 */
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
