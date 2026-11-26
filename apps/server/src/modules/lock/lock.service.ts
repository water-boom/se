import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import {
  DocPermission,
  LockDocumentResponse,
  UserRole,
} from '@syncnote/shared';

@Injectable()
export class LockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  private async authorize(docId: string, userId: string, edit = true): Promise<DocPermission> {
    const permission = await this.permissionGuard.resolveEffectivePermission(
      docId,
      userId ? { userId } : undefined,
    );
    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (
      edit &&
      ![DocPermission.EDIT, DocPermission.ADMIN, DocPermission.OWNER].includes(permission)
    ) {
      throw new ForbiddenException('需要文档编辑权限才能管理定稿锁定');
    }
    return permission;
  }

  /** 开启文档持久化定稿治理锁（锁定后全员只读）。 */
  async acquireLock(
    docId: string,
    userId: string,
    reason?: string,
  ): Promise<LockDocumentResponse> {
    await this.authorize(docId, userId, true);

    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    if (doc.isLocked) {
      throw new ConflictException('当前文档已处于定稿锁定状态');
    }

    const lockedAt = new Date();
    const lockReason = reason?.trim() || null;

    const updated = await this.prisma.document.update({
      where: { id: docId },
      data: {
        isLocked: true,
        lockedBy: userId,
        lockedAt,
        lockReason,
      },
    });

    const user = await this.prisma.user.findUnique({
      where: { id: userId },
      select: { username: true },
    });
    const username = user?.username || '用户';

    await this.redis.publish(
      'channel:doc:lock',
      JSON.stringify({
        type: 'DOC_LOCKED',
        docId,
        lockedBy: userId,
        username,
        lockedAt: lockedAt.toISOString(),
        lockReason,
      }),
    );

    return {
      docId,
      isLocked: updated.isLocked,
      lockedBy: userId,
      lockedByName: username,
      lockedAt: lockedAt.toISOString(),
      lockReason,
    };
  }

  /** 解除文档定稿治理锁（加锁本人、空间 ADMIN 或 OWNER 可解）。 */
  async unlock(docId: string, userId: string): Promise<boolean> {
    const permission = await this.authorize(docId, userId, false);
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
    const isWorkspaceAdmin =
      member?.role === UserRole.OWNER || member?.role === UserRole.ADMIN;
    const isLocker = Boolean(doc.lockedBy && doc.lockedBy === userId);
    const hasEditPerm = [
      DocPermission.EDIT,
      DocPermission.ADMIN,
      DocPermission.OWNER,
    ].includes(permission);

    if (doc.isLocked && !isWorkspaceAdmin && !(isLocker && hasEditPerm)) {
      throw new ForbiddenException('仅加锁本人或空间管理员/所有者可解除定稿锁');
    }

    await this.prisma.document.update({
      where: { id: docId },
      data: {
        isLocked: false,
        lockedBy: null,
        lockedAt: null,
        lockReason: null,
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

  /** 空间管理员或所有者强制解除定稿锁。 */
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

    await this.prisma.document.update({
      where: { id: docId },
      data: {
        isLocked: false,
        lockedBy: null,
        lockedAt: null,
        lockReason: null,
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
