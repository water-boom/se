import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  Optional,
} from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { AuditService } from '../audit/audit.service';
import { SearchService } from '../search/search.service';
import {
  AuditAction,
  DocPermission,
  LockDocumentResponse,
  UserRole,
  isAtLeastEdit,
  isDocAdmin,
} from '@syncnote/shared';
import {
  formatReviewAt,
  lockDocumentsForUpdate,
  parseReviewAtInput,
  runInTransaction,
} from '../../common';

@Injectable()
export class LockService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly permissionGuard: DocumentPermissionGuard,
    @Optional() private readonly auditService?: AuditService,
    @Optional() private readonly searchService?: SearchService,
  ) {}

  private async authorize(
    docId: string,
    userId: string,
    edit = true,
  ): Promise<DocPermission> {
    const permission = await this.permissionGuard.resolveEffectivePermission(
      docId,
      userId ? { userId } : undefined,
    );
    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (edit && !isAtLeastEdit(permission)) {
      throw new ForbiddenException('需要文档编辑权限才能管理定稿锁定');
    }
    return permission;
  }

  /** 开启文档持久化定稿治理锁（锁定后全员只读，事务悲观锁防并发抢锁）。 */
  async acquireLock(
    docId: string,
    userId: string,
    reason?: string,
    reviewAt?: string | null,
  ): Promise<LockDocumentResponse> {
    const parsedReviewAt = parseReviewAtInput(reviewAt);
    await this.authorize(docId, userId, true);

    const lockedAt = new Date();
    const lockReason = reason?.trim() || null;

    const updated = await runInTransaction(this.prisma, async (tx) => {
      await lockDocumentsForUpdate(tx, [docId]);

      const doc = await tx.document.findUnique({
        where: { id: docId },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }

      if (doc.isLocked) {
        throw new ConflictException('当前文档已处于定稿锁定状态');
      }

      return tx.document.update({
        where: { id: docId },
        data: {
          isLocked: true,
          lockedBy: userId,
          lockedAt,
          lockReason,
          ...(parsedReviewAt !== undefined && { reviewAt: parsedReviewAt }),
        },
      });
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

    await this.auditService
      ?.recordLog({
        workspaceId: updated.workspaceId,
        userId,
        docId,
        action: AuditAction.DOC_LOCK,
        details: {
          lockReason,
          ...(parsedReviewAt !== undefined && {
            reviewAt: parsedReviewAt ? parsedReviewAt.toISOString() : null,
          }),
        },
      })
      ?.catch?.(() => {});

    this.searchService?.syncDocument(docId).catch(() => {});

    return {
      docId,
      isLocked: updated.isLocked,
      lockedBy: userId,
      lockedByName: username,
      lockedAt: lockedAt.toISOString(),
      lockReason,
      reviewAt: formatReviewAt(updated.reviewAt),
    };
  }

  /** 解除文档定稿治理锁（加锁本人且具备编辑权，或文档 ADMIN/OWNER 可解）。 */
  async unlock(docId: string, userId: string): Promise<boolean> {
    const permission = await this.authorize(docId, userId, false);

    const unlockedDoc = await runInTransaction(this.prisma, async (tx) => {
      await lockDocumentsForUpdate(tx, [docId]);

      const doc = await tx.document.findUnique({
        where: { id: docId },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }

      const isLocker = Boolean(doc.lockedBy && doc.lockedBy === userId);
      let canUnlock =
        isDocAdmin(permission) || (isLocker && isAtLeastEdit(permission));

      if (doc.isLocked && !canUnlock) {
        const membership = await tx.workspaceMember?.findUnique?.({
          where: { workspaceId_userId: { workspaceId: doc.workspaceId, userId } },
          select: { role: true },
        });
        canUnlock = membership?.role === UserRole.ADMIN || membership?.role === UserRole.OWNER;
      }
      if (doc.isLocked && !canUnlock) {
        throw new ForbiddenException('仅加锁本人或空间管理员/所有者可解除定稿锁');
      }

      await tx.document.update({
        where: { id: docId },
        data: {
          isLocked: false,
          lockedBy: null,
          lockedAt: null,
          lockReason: null,
        },
      });
      return doc;
    });

    await this.redis.publish(
      'channel:doc:unlock',
      JSON.stringify({
        type: 'DOC_UNLOCKED',
        docId,
      }),
    );

    await this.auditService
      ?.recordLog({
        workspaceId: unlockedDoc.workspaceId,
        userId,
        docId,
        action: AuditAction.DOC_UNLOCK,
      })
      ?.catch?.(() => {});

    this.searchService?.syncDocument(docId).catch(() => {});

    return true;
  }

  /** 文档/空间管理员或所有者强制解除定稿锁（受三层 ACL 约束）。 */
  async forceUnlock(docId: string, userId: string): Promise<boolean> {
    const permission = await this.authorize(docId, userId, false);
    if (!isDocAdmin(permission)) {
      throw new ForbiddenException('仅空间管理员或所有者可强制解锁');
    }

    const unlockedDoc = await runInTransaction(this.prisma, async (tx) => {
      await lockDocumentsForUpdate(tx, [docId]);

      const doc = await tx.document.findUnique({
        where: { id: docId },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }

      await tx.document.update({
        where: { id: docId },
        data: {
          isLocked: false,
          lockedBy: null,
          lockedAt: null,
          lockReason: null,
        },
      });
      return doc;
    });

    await this.redis.publish(
      'channel:doc:unlock',
      JSON.stringify({
        type: 'DOC_UNLOCKED',
        docId,
      }),
    );

    await this.auditService
      ?.recordLog({
        workspaceId: unlockedDoc.workspaceId,
        userId,
        docId,
        action: AuditAction.DOC_FORCE_UNLOCK,
      })
      ?.catch?.(() => {});

    this.searchService?.syncDocument(docId).catch(() => {});

    return true;
  }
}
