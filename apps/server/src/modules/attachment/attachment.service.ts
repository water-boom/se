import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
} from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import * as path from 'path';
import {
  AttachmentDownloadResponse,
  AttachmentDto,
  AuditAction,
  ConfirmUploadDto,
  DocPermission,
  PresignUploadDto,
  PresignUploadResponse,
  UserRole,
  WorkspaceStorageStatsDto,
} from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { MinioService } from './minio.service';

const MAX_ATTACHMENT_SIZE_BYTES = 100 * 1024 * 1024;
const PRESIGNED_URL_EXPIRES_S = 600;
const DEFAULT_WORKSPACE_QUOTA_BYTES = 1024 * 1024 * 1024;
const ORPHAN_OBJECT_MIN_AGE_MS = (PRESIGNED_URL_EXPIRES_S + 60) * 1000;
const ORPHAN_CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

type ObjectCleanupResult = {
  deleted: string[];
  retainedShared: string[];
  retryPending: string[];
};

@Injectable()
export class AttachmentService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AttachmentService.name);
  private orphanCleanupTimer?: NodeJS.Timeout;
  private orphanCleanupRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly minioService: MinioService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  onModuleInit(): void {
    this.orphanCleanupTimer = setInterval(
      () => void this.runAttachmentMaintenance(),
      ORPHAN_CLEANUP_INTERVAL_MS,
    );
    this.orphanCleanupTimer.unref?.();
  }

  onModuleDestroy(): void {
    if (this.orphanCleanupTimer) clearInterval(this.orphanCleanupTimer);
  }

  /** 在粉碎文档的数据库事务中移除附件关联，返回待检查的对象键。 */
  async deleteAttachmentsForDocuments(
    tx: Prisma.TransactionClient,
    docIds: string[],
  ): Promise<string[]> {
    if (docIds.length === 0) return [];

    const attachments = await tx.attachment.findMany({
      where: { docId: { in: docIds } },
      select: { id: true, fileKey: true },
    });
    if (attachments.length === 0) return [];

    await tx.attachment.deleteMany({
      where: { id: { in: attachments.map((attachment) => attachment.id) } },
    });

    return [...new Set(attachments.map((attachment) => attachment.fileKey))];
  }

  /** 保留仍被其他附件记录引用的共享对象，删除无引用对象。 */
  async cleanupPurgedFileKeys(fileKeys: string[]): Promise<ObjectCleanupResult> {
    const result: ObjectCleanupResult = {
      deleted: [],
      retainedShared: [],
      retryPending: [],
    };
    for (const fileKey of new Set(fileKeys)) {
      const remainingReferences = await this.prisma.attachment.count({
        where: { fileKey },
      });
      if (remainingReferences > 0) {
        result.retainedShared.push(fileKey);
      } else if (await this.minioService.deleteObject(fileKey)) {
        result.deleted.push(fileKey);
      } else {
        result.retryPending.push(fileKey);
      }
    }
    return result;
  }

  private async runAttachmentMaintenance(): Promise<void> {
    await this.cleanupExpiredPendingUploads();
    await this.cleanupOrphanedStorageObjects();
  }

  /** 释放已过上传窗口且没有完整对象的预留；完整上传则补记为已确认。 */
  async cleanupExpiredPendingUploads(now = Date.now(), workspaceId?: string): Promise<void> {
    const expiredBefore = new Date(now - ORPHAN_OBJECT_MIN_AGE_MS);

    try {
      const candidates = await this.prisma.attachment.findMany({
        where: {
          createdAt: { lt: expiredBefore },
          ...(workspaceId ? { workspaceId } : {}),
        },
        select: {
          id: true,
          workspaceId: true,
          docId: true,
          filename: true,
          fileKey: true,
          fileSize: true,
          createdBy: true,
          createdAt: true,
        },
      });

      for (const candidate of candidates) {
        try {
          const [candidateStatus, candidateIntegrity] = await Promise.all([
            this.redis.get(`attachment:status:${candidate.id}`),
            this.redis.get(`attachment:integrity:${candidate.id}`),
          ]);
          if (
            candidateStatus === 'CONFIRMED' &&
            candidateIntegrity === 'VERIFIED' &&
            this.isVerifiedFileKey(candidate.fileKey)
          ) {
            continue;
          }

          const expiredAttachment = await this.prisma.$transaction(async (tx) => {
            await tx.$queryRaw`SELECT "id" FROM "attachment" WHERE "id" = ${candidate.id} FOR UPDATE`;
            const current = await tx.attachment.findUnique({
              where: { id: candidate.id },
            });
            if (!current || current.createdAt >= expiredBefore) return null;

            const object = await this.minioService.inspectObject(current.fileKey);
            if (
              object &&
              object.size === Number(current.fileSize) &&
              object.size <= MAX_ATTACHMENT_SIZE_BYTES &&
              object.sha256 === String(current.fileSha256).toLowerCase()
            ) {
              let verifiedAttachment = current;
              let sourceFileKey: string | null = null;
              if (!this.isVerifiedFileKey(current.fileKey)) {
                sourceFileKey = current.fileKey;
                const verifiedFileKey = this.toVerifiedFileKey(current.fileKey);
                const copiedObject = await this.ensureVerifiedCopy(sourceFileKey, verifiedFileKey);
                if (!this.objectMatchesAttachment(copiedObject, current.fileSize, current.fileSha256)) {
                  await tx.attachment.delete({ where: { id: current.id } });
                  return {
                    outcome: 'EXPIRED' as const,
                    attachment: current,
                    cleanupFileKeys: [current.fileKey, verifiedFileKey],
                    cleanupReason: 'SHA256_MISMATCH',
                  };
                }
                verifiedAttachment = await tx.attachment.update({
                  where: { id: current.id },
                  data: { fileKey: verifiedFileKey },
                });
              }
              return {
                outcome: 'CONFIRMED' as const,
                attachment: verifiedAttachment,
                sourceFileKey,
              };
            }

            await tx.attachment.delete({ where: { id: current.id } });
            return {
              outcome: 'EXPIRED' as const,
              attachment: current,
              cleanupFileKeys: [current.fileKey],
              cleanupReason: !object
                ? 'UPLOAD_EXPIRED_OR_INCOMPLETE'
                : object.size !== Number(current.fileSize) || object.size > MAX_ATTACHMENT_SIZE_BYTES
                  ? 'ACTUAL_SIZE_MISMATCH'
                  : 'SHA256_MISMATCH',
            };
          });

          if (!expiredAttachment) continue;

          if (expiredAttachment.outcome === 'CONFIRMED') {
            try {
              await this.redis.set(
                `attachment:status:${expiredAttachment.attachment.id}`,
                'CONFIRMED',
              );
              await this.redis.set(
                `attachment:integrity:${expiredAttachment.attachment.id}`,
                'VERIFIED',
              );
            } catch (err) {
              this.logger.warn(`Recovered attachment cache unavailable: ${(err as any)?.message}`);
            }
            if (expiredAttachment.sourceFileKey) {
              await this.cleanupPurgedFileKeys([expiredAttachment.sourceFileKey]);
            }
            continue;
          }

          const { attachment, cleanupReason } = expiredAttachment;
          try {
            await this.redis.del(`attachment:status:${attachment.id}`);
            await this.redis.del(`attachment:integrity:${attachment.id}`);
          } catch (err) {
            this.logger.warn(`Expired attachment cache cleanup deferred: ${(err as any)?.message}`);
          }
          const cleanup = await this.cleanupPurgedFileKeys(expiredAttachment.cleanupFileKeys);
          await this.recordAuditLog(
            attachment.workspaceId,
            null,
            attachment.createdBy,
            AuditAction.ATTACHMENT_DELETE,
            {
              attachmentId: attachment.id,
              filename: attachment.filename,
              fileKey: attachment.fileKey,
              cleanupReason,
              cleanupResult: cleanup.retryPending.length > 0
                ? 'RETRY_PENDING'
                : cleanup.retainedShared.length > 0
                  ? 'SHARED_OBJECT_RETAINED'
                  : 'OBJECT_DELETED',
            },
          );
        } catch (err) {
          this.logger.warn(
            `Expired upload cleanup deferred for ${candidate.id}: ${(err as any)?.message}`,
          );
        }
      }
    } catch (err) {
      this.logger.warn(`Expired upload scan will be retried: ${(err as any)?.message}`);
    }
  }

  /** 周期性清理无数据库引用的对象，失败时下个周期会再次尝试。 */
  async cleanupOrphanedStorageObjects(now = Date.now()): Promise<void> {
    if (this.orphanCleanupRunning) return;
    this.orphanCleanupRunning = true;

    try {
      const objects = await this.minioService.listObjects('workspaces/');
      const oldObjects = objects.filter(
        (object) =>
          object.lastModified &&
          now - object.lastModified.getTime() >= ORPHAN_OBJECT_MIN_AGE_MS,
      );

      for (let offset = 0; offset < oldObjects.length; offset += 500) {
        const batch = oldObjects.slice(offset, offset + 500);
        const references = await this.prisma.attachment.findMany({
          where: { fileKey: { in: batch.map((object) => object.fileKey) } },
          select: { fileKey: true },
        });
        const referencedKeys = new Set(references.map((attachment) => attachment.fileKey));

        for (const object of batch) {
          if (!referencedKeys.has(object.fileKey)) {
            await this.minioService.deleteObject(object.fileKey);
          }
        }
      }
    } catch (err) {
      this.logger.warn(`Orphan attachment cleanup will be retried: ${(err as any)?.message}`);
    } finally {
      this.orphanCleanupRunning = false;
    }
  }

  private async canReadAttachment(
    att: { docId?: string | null; workspaceId?: string; createdBy?: string },
    userId: string,
  ): Promise<boolean> {
    if (att.docId) {
      return await this.permissionGuard.resolveEffectivePermission(att.docId, { userId }) !== DocPermission.NONE;
    }

    // 无文档关联的历史记录可能是旧版粉碎后被 SetNull 遗留的附件，按空间级机密处理。
    if (!att.workspaceId) return false;
    const membership = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: att.workspaceId,
          userId,
        },
      },
    });
    return membership?.role === UserRole.OWNER || membership?.role === UserRole.ADMIN;
  }

  private summarizeUniqueFileUsage(
    attachments: Array<{ fileKey: string; fileSize: bigint | number | string }>,
  ): { bytes: bigint; files: number } {
    const sizesByKey = new Map<string, bigint>();
    for (const attachment of attachments) {
      const size = BigInt(attachment.fileSize);
      const previous = sizesByKey.get(attachment.fileKey);
      if (previous === undefined || size > previous) {
        sizesByKey.set(attachment.fileKey, size);
      }
    }

    return {
      bytes: [...sizesByKey.values()].reduce((total, size) => total + size, 0n),
      files: sizesByKey.size,
    };
  }

  private isVerifiedFileKey(fileKey: string): boolean {
    return fileKey.includes('/attachments/verified/');
  }

  private toVerifiedFileKey(fileKey: string): string {
    if (fileKey.includes('/attachments/staging/')) {
      return fileKey.replace('/attachments/staging/', '/attachments/verified/');
    }
    return fileKey.replace('/attachments/', '/attachments/verified/');
  }

  private async ensureVerifiedCopy(
    sourceFileKey: string,
    verifiedFileKey: string,
  ): Promise<{ size: number; sha256: string } | null> {
    const existingCopy = await this.minioService.inspectObject(verifiedFileKey);
    if (existingCopy) return existingCopy;

    await this.minioService.copyObject(sourceFileKey, verifiedFileKey);
    return this.minioService.inspectObject(verifiedFileKey);
  }

  private objectMatchesAttachment(
    object: { size: number; sha256: string } | null,
    fileSize: bigint | number | string,
    fileSha256: string,
  ): boolean {
    return Boolean(
      object &&
      object.size === Number(fileSize) &&
      object.size <= MAX_ATTACHMENT_SIZE_BYTES &&
      object.sha256 === String(fileSha256).toLowerCase(),
    );
  }

  /** 申请附件直传预签名 URL。已存在相同哈希文件时秒传复用。 */
  async presignUpload(
    userId: string,
    dto: PresignUploadDto,
  ): Promise<PresignUploadResponse> {
    if (!dto.filename || !dto.mimeType || !dto.fileSha256) {
      throw new BadRequestException('缺少必填附件元数据参数');
    }

    if (
      dto.fileSize === undefined ||
      dto.fileSize === null ||
      typeof dto.fileSize !== 'number' ||
      !Number.isFinite(dto.fileSize) ||
      dto.fileSize <= 0 ||
      !Number.isInteger(dto.fileSize)
    ) {
      throw new BadRequestException('文件大小必须为有效正整数');
    }

    if (dto.fileSize > MAX_ATTACHMENT_SIZE_BYTES) {
      throw new BadRequestException('文件大小超过 100MB 限制');
    }

    if (
      typeof dto.fileSha256 !== 'string' ||
      dto.fileSha256.trim().length === 0 ||
      dto.fileSha256.length > 64
    ) {
      throw new BadRequestException('fileSha256 必须为有效字符串且不超过 64 字符');
    }

    let workspaceId = dto.workspaceId;

    if (dto.docId) {
      const doc = await this.prisma.document.findUnique({
        where: { id: dto.docId },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }

      const permission = await this.permissionGuard.resolveEffectivePermission(
        doc,
        { userId },
      );

      if (permission === DocPermission.NONE) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }

      if (
        permission !== DocPermission.EDIT &&
        permission !== DocPermission.ADMIN &&
        permission !== DocPermission.OWNER
      ) {
        throw new ForbiddenException('没有该文档的编辑权限');
      }

      workspaceId = doc.workspaceId;
    } else if (workspaceId) {
      const wsMember = await this.prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId,
            userId,
          },
        },
      });
      if (!wsMember) {
        throw new ForbiddenException('无权访问该工作空间');
      }
      if (wsMember.role === UserRole.VIEWER) {
        throw new ForbiddenException('只读访客无权上传附件');
      }
    } else {
      const wsMember = await this.prisma.workspaceMember.findFirst({
        where: { userId },
      });
      if (!wsMember) {
        throw new BadRequestException('缺少工作空间上下文');
      }
      if (wsMember.role === UserRole.VIEWER) {
        throw new ForbiddenException('只读访客无权上传附件');
      }
      workspaceId = wsMember.workspaceId;
    }

    // Reap expired reservations before deciding whether this workspace has capacity.
    await this.cleanupExpiredPendingUploads(Date.now(), workspaceId);

    // SHA-256 秒传去重检测 (Deduplication)
    // 检索同工作空间内已存在且已确认 (CONFIRMED) 的附件
    const existingList = await this.prisma.attachment.findMany({
      where: {
        workspaceId,
        fileSha256: dto.fileSha256,
      },
      orderBy: { createdAt: 'desc' },
    });

    let confirmedAttachment: any = null;
    for (const existing of existingList) {
      if (!await this.canReadAttachment(existing, userId)) continue;
      const isConfirmed = await this.isAttachmentConfirmed(existing);
      if (isConfirmed) {
        confirmedAttachment = existing;
        break;
      }
    }

    if (confirmedAttachment) {
      // 命中已有文件哈希，复用存储键
      const newAttachment = await this.prisma.attachment.create({
        data: {
          workspaceId,
          docId: dto.docId || null,
          filename: dto.filename,
          fileKey: confirmedAttachment.fileKey,
          fileSize: BigInt(dto.fileSize),
          mimeType: dto.mimeType,
          fileSha256: dto.fileSha256,
          createdBy: userId,
        },
      });

      await this.redis.set(`attachment:status:${newAttachment.id}`, 'CONFIRMED');
      await this.redis.set(`attachment:integrity:${newAttachment.id}`, 'VERIFIED');

      await this.recordAuditLog(
        workspaceId,
        dto.docId,
        userId,
        AuditAction.ATTACHMENT_UPLOAD,
        {
          attachmentId: newAttachment.id,
          filename: dto.filename,
          fileSize: dto.fileSize,
          fileSha256: dto.fileSha256,
          isHitDeduplication: true,
        },
      );

      return {
        isHitDeduplication: true,
        attachmentId: newAttachment.id,
        fileKey: confirmedAttachment.fileKey,
      };
    }

    // 未命中秒传，生成预签名直传 URL
    const ext = path.extname(dto.filename);
    const base = path.basename(dto.filename, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileKey = `workspaces/${workspaceId}/attachments/staging/${Date.now()}-${randomUUID().slice(0, 8)}-${base}${ext}`;

    const uploadUrl = await this.minioService.getPresignedPutUrl(fileKey, PRESIGNED_URL_EXPIRES_S);

    const newAttachment = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${`attachment-quota:${workspaceId}`}, 0))`;
      const currentAttachments = await tx.attachment.findMany({
        where: { workspaceId },
        select: { fileKey: true, fileSize: true },
      });
      const usage = this.summarizeUniqueFileUsage(currentAttachments);
      if (usage.bytes + BigInt(dto.fileSize) > BigInt(DEFAULT_WORKSPACE_QUOTA_BYTES)) {
        throw new BadRequestException('工作空间存储配额不足，无法申请新的上传对象');
      }

      return tx.attachment.create({
        data: {
          workspaceId,
          docId: dto.docId || null,
          filename: dto.filename,
          fileKey,
          fileSize: BigInt(dto.fileSize),
          mimeType: dto.mimeType,
          fileSha256: dto.fileSha256,
          createdBy: userId,
        },
      });
    });

    // 设置临时上传状态，超时自动过期
    await this.redis.set(
      `attachment:status:${newAttachment.id}`,
      'PENDING',
      'EX',
      PRESIGNED_URL_EXPIRES_S,
    );

    return {
      isHitDeduplication: false,
      attachmentId: newAttachment.id,
      uploadUrl,
      fileKey,
    };
  }

  /** 确认附件已直传完成并持久化状态。 */
  async confirmUpload(
    userId: string,
    dto: ConfirmUploadDto,
  ): Promise<AttachmentDto> {
    if (!dto.attachmentId) {
      throw new BadRequestException('缺少 attachmentId');
    }

    const confirmation = await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT "id" FROM "attachment" WHERE "id" = ${dto.attachmentId} FOR UPDATE`;
      let current = await tx.attachment.findUnique({
        where: { id: dto.attachmentId },
      });
      if (!current) {
        throw new NotFoundException('附件记录不存在');
      }
      if (current.createdBy !== userId) {
        throw new ForbiddenException('无权确认非本人上传的附件');
      }

      const currentStatus = await this.redis.get(`attachment:status:${current.id}`);
      if (currentStatus === 'INVALID') {
        await tx.attachment.delete({ where: { id: current.id } });
        return {
          attachment: current,
          outcome: 'INVALID' as const,
          sourceFileKey: null,
          cleanupFileKeys: [current.fileKey],
        };
      }

      const object = await this.minioService.inspectObject(current.fileKey);
      if (!object) throw new BadRequestException('附件尚未上传完成，请先完成直传');

      const sizeMismatch =
        object.size !== Number(current.fileSize) ||
        object.size > MAX_ATTACHMENT_SIZE_BYTES;
      const hashMismatch = object.sha256 !== String(current.fileSha256).toLowerCase();
      if (sizeMismatch || hashMismatch) {
        await tx.attachment.delete({ where: { id: current.id } });
        return {
          attachment: current,
          outcome: sizeMismatch ? 'SIZE_MISMATCH' as const : 'HASH_MISMATCH' as const,
          actualSha256: object.sha256,
          sourceFileKey: null,
          cleanupFileKeys: [current.fileKey],
        };
      }

      let sourceFileKey: string | null = null;
      if (!this.isVerifiedFileKey(current.fileKey)) {
        sourceFileKey = current.fileKey;
        const verifiedFileKey = this.toVerifiedFileKey(current.fileKey);
        const copiedObject = await this.ensureVerifiedCopy(sourceFileKey, verifiedFileKey);
        if (!this.objectMatchesAttachment(copiedObject, current.fileSize, current.fileSha256)) {
          await tx.attachment.delete({ where: { id: current.id } });
          return {
            attachment: current,
            outcome: copiedObject && copiedObject.size !== Number(current.fileSize)
              ? 'SIZE_MISMATCH' as const
              : 'HASH_MISMATCH' as const,
            actualSha256: copiedObject?.sha256,
            sourceFileKey: null,
            cleanupFileKeys: [current.fileKey, verifiedFileKey],
          };
        }
        current = await tx.attachment.update({
          where: { id: current.id },
          data: { fileKey: verifiedFileKey },
        });
      }

      return {
        attachment: current,
        outcome: 'CONFIRMED' as const,
        sourceFileKey,
        needsAudit: currentStatus !== 'CONFIRMED',
      };
    });

    if (confirmation.outcome !== 'CONFIRMED') {
      try {
        await this.redis.del(`attachment:status:${dto.attachmentId}`);
        await this.redis.del(`attachment:integrity:${dto.attachmentId}`);
      } catch (err) {
        this.logger.warn(`Rejected attachment cache cleanup deferred: ${(err as any)?.message}`);
      }
      const cleanup = await this.cleanupPurgedFileKeys(confirmation.cleanupFileKeys);
      await this.recordAuditLog(
        confirmation.attachment.workspaceId,
        confirmation.attachment.docId,
        userId,
        AuditAction.ATTACHMENT_DELETE,
        {
          attachmentId: confirmation.attachment.id,
          filename: confirmation.attachment.filename,
          fileKey: confirmation.attachment.fileKey,
          cleanupReason: 'CONTENT_INTEGRITY_FAILURE',
          cleanupResult: cleanup.retryPending.length > 0
            ? 'RETRY_PENDING'
            : cleanup.retainedShared.length > 0
              ? 'SHARED_OBJECT_RETAINED'
              : 'OBJECT_DELETED',
          expectedSha256: confirmation.attachment.fileSha256,
          actualSha256: confirmation.actualSha256,
        },
      );
      throw new BadRequestException(
        confirmation.outcome === 'SIZE_MISMATCH'
          ? '实际文件大小与申报大小不一致或超过 100MB'
          : '实际文件 SHA-256 与申报值不一致，附件已拒绝',
      );
    }

    try {
      await this.redis.set(`attachment:status:${confirmation.attachment.id}`, 'CONFIRMED');
      await this.redis.set(`attachment:integrity:${confirmation.attachment.id}`, 'VERIFIED');
    } catch (err) {
      this.logger.warn(`Verified attachment cache will be rebuilt on access: ${(err as any)?.message}`);
    }

    if (confirmation.sourceFileKey) {
      await this.cleanupPurgedFileKeys([confirmation.sourceFileKey]);
    }

    if (confirmation.needsAudit) {
      await this.recordAuditLog(
        confirmation.attachment.workspaceId,
        confirmation.attachment.docId,
        userId,
        AuditAction.ATTACHMENT_UPLOAD,
        {
          attachmentId: confirmation.attachment.id,
          filename: confirmation.attachment.filename,
          fileSize: Number(confirmation.attachment.fileSize),
          fileSha256: confirmation.attachment.fileSha256,
          isHitDeduplication: false,
        },
      );
    }

    return this.toDto(confirmation.attachment);
  }

  /** 查询指定文档关联的附件列表。 */
  async getAttachmentsByDoc(
    userId: string,
    docId: string,
    sharePayload?: any,
  ): Promise<AttachmentDto[]> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });

    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const permission = await this.permissionGuard.resolveEffectivePermission(
      doc,
      { userId },
      sharePayload,
    );

    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const attachments = await this.prisma.attachment.findMany({
      where: { docId },
      orderBy: { createdAt: 'desc' },
      include: {
        document: { select: { title: true } },
        creator: { select: { username: true } },
      },
    });

    const confirmedList: AttachmentDto[] = [];
    for (const att of attachments) {
      const isConfirmed = await this.isAttachmentConfirmed(att);
      if (isConfirmed) {
        confirmedList.push(this.toDto(att));
      }
    }

    return confirmedList;
  }

  /** 统计工作空间累计附件存储占用与大文件指标。 */
  async getWorkspaceStorageStats(
    userId: string,
    workspaceId: string,
  ): Promise<WorkspaceStorageStatsDto> {
    const wsMember = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
    });

    if (!wsMember) {
      throw new ForbiddenException('无权访问该工作空间');
    }

    const attachments = await this.prisma.attachment.findMany({
      where: { workspaceId },
      include: {
        document: { select: { title: true } },
        creator: { select: { username: true } },
      },
      orderBy: { fileSize: 'desc' },
    });

    const usage = this.summarizeUniqueFileUsage(attachments);
    const confirmed: any[] = [];
    for (const att of attachments) {
      if (!await this.canReadAttachment(att, userId)) continue;
      const isConfirmed = await this.isAttachmentConfirmed(att);
      if (isConfirmed) {
        confirmed.push(att);
      }
    }

    const visibleObjects = new Map<string, any>();
    for (const attachment of confirmed) {
      if (!visibleObjects.has(attachment.fileKey)) {
        visibleObjects.set(attachment.fileKey, attachment);
      }
    }
    const totalBytes = Number(usage.bytes);
    const totalFiles = usage.files;
    const quotaBytes = DEFAULT_WORKSPACE_QUOTA_BYTES;
    const usedPercentage =
      quotaBytes > 0
        ? Math.min(100, Math.round((totalBytes / quotaBytes) * 10000) / 100)
        : 0;

    const topFiles = [...visibleObjects.values()].slice(0, 10).map((att) => this.toDto(att));

    return {
      totalBytes,
      totalFiles,
      quotaBytes,
      usedPercentage,
      topFiles,
    };
  }

  /** 查询工作空间所有附件列表，支持文件名过滤与分页。 */
  async getWorkspaceAttachments(
    userId: string,
    workspaceId: string,
    query?: {
      search?: string;
      limit?: number;
      offset?: number;
    },
  ): Promise<AttachmentDto[]> {
    const wsMember = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId,
          userId,
        },
      },
    });

    if (!wsMember) {
      throw new ForbiddenException('无权访问该工作空间');
    }

    const where: any = { workspaceId };
    if (query?.search && query.search.trim()) {
      where.filename = {
        contains: query.search.trim(),
        mode: 'insensitive',
      };
    }

    const attachments = await this.prisma.attachment.findMany({
      where,
      take: query?.limit ? Number(query.limit) : 50,
      skip: query?.offset ? Number(query.offset) : 0,
      orderBy: { createdAt: 'desc' },
      include: {
        document: { select: { title: true } },
        creator: { select: { username: true } },
      },
    });

    const confirmedList: AttachmentDto[] = [];
    for (const att of attachments) {
      if (!await this.canReadAttachment(att, userId)) continue;
      const isConfirmed = await this.isAttachmentConfirmed(att);
      if (isConfirmed) {
        confirmedList.push(this.toDto(att));
      }
    }

    return confirmedList;
  }

  /** 生成附件的安全下载预签名 URL。 */
  async getDownloadUrl(
    userId: string,
    attId: string,
    sharePayload?: any,
  ): Promise<AttachmentDownloadResponse> {
    const att = await this.prisma.attachment.findUnique({
      where: { id: attId },
    });

    if (!att) {
      throw new NotFoundException('附件记录不存在');
    }

    const isConfirmed = await this.isAttachmentConfirmed(att);
    if (!isConfirmed) {
      throw new NotFoundException('附件未上传完成或不存在');
    }

    if (att.docId) {
      const doc = await this.prisma.document.findUnique({
        where: { id: att.docId },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('附件不存在或无权访问');
      }

      const permission = await this.permissionGuard.resolveEffectivePermission(
        doc,
        { userId },
        sharePayload,
      );

      if (permission === DocPermission.NONE) {
        throw new NotFoundException('附件不存在或无权访问');
      }
    } else if (!await this.canReadAttachment(att, userId)) {
      throw new ForbiddenException('无文档关联的附件仅限空间管理员或所有者访问');
    }

    const downloadUrl = await this.minioService.getPresignedGetUrl(
      att.fileKey,
      PRESIGNED_URL_EXPIRES_S,
    );

    return {
      downloadUrl,
      filename: att.filename,
    };
  }

  /** 删除附件记录。无其他引用时级联物理删除对象存储文件。 */
  async deleteAttachment(
    userId: string,
    attId: string,
  ): Promise<{ success: boolean }> {
    const att = await this.prisma.attachment.findUnique({
      where: { id: attId },
    });

    if (!att) {
      throw new NotFoundException('附件记录不存在');
    }

    const wsMember = await this.prisma.workspaceMember.findUnique({
      where: {
        workspaceId_userId: {
          workspaceId: att.workspaceId,
          userId,
        },
      },
    });
    const isWsAdmin =
      wsMember &&
      (wsMember.role === UserRole.OWNER || wsMember.role === UserRole.ADMIN);

    if (att.docId && !isWsAdmin && att.createdBy !== userId) {
      const doc = await this.prisma.document.findUnique({
        where: { id: att.docId },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }

      const permission = await this.permissionGuard.resolveEffectivePermission(
        doc,
        { userId },
      );

      if (
        permission !== DocPermission.EDIT &&
        permission !== DocPermission.ADMIN &&
        permission !== DocPermission.OWNER
      ) {
        throw new ForbiddenException('没有该文档的编辑权限');
      }
    } else if (!isWsAdmin && att.createdBy !== userId) {
      throw new ForbiddenException('无权删除此附件');
    }

        await this.prisma.attachment.delete({
      where: { id: attId },
    });
    await this.redis.del(`attachment:status:${attId}`);
    await this.redis.del(`attachment:integrity:${attId}`);

        await this.recordAuditLog(
      att.workspaceId,
      att.docId,
      userId,
      AuditAction.ATTACHMENT_DELETE,
      {
        attachmentId: att.id,
        filename: att.filename,
        fileSize: Number(att.fileSize),
        fileKey: att.fileKey,
      },
    );

    // 无其他附件引用同一文件时物理删除对象存储
    const remainingRefCount = await this.prisma.attachment.count({
      where: { fileKey: att.fileKey },
    });

    if (remainingRefCount === 0) {
      await this.minioService.deleteObject(att.fileKey);
    }

    return { success: true };
  }

  /**
   * 校验附件是否已经完成上传确认
   */
  private async isAttachmentConfirmed(att: {
    id: string;
    fileKey: string;
    fileSize: bigint | number | string;
    fileSha256: string;
  }): Promise<boolean> {
    let status: string | null = null;
    let integrity: string | null = null;
    try {
      status = await this.redis.get(`attachment:status:${att.id}`);
      integrity = await this.redis.get(`attachment:integrity:${att.id}`);
    } catch (err) {
      this.logger.warn(`Attachment verification cache unavailable: ${(err as any)?.message}`);
    }

    if (status === 'INVALID' || status === 'PENDING') return false;
    if (integrity === 'VERIFIED' && this.isVerifiedFileKey(att.fileKey)) return true;

    try {
      const object = await this.minioService.inspectObject(att.fileKey);
      if (!object) return false;

      const sizeMatches =
        object.size === Number(att.fileSize) &&
        object.size <= MAX_ATTACHMENT_SIZE_BYTES;
      const hashMatches = object.sha256 === String(att.fileSha256).toLowerCase();
      if (!sizeMatches || !hashMatches) {
        await this.invalidateAttachment(att, object.sha256);
        return false;
      }

      if (!this.isVerifiedFileKey(att.fileKey)) {
        const sourceFileKey = att.fileKey;
        const verifiedFileKey = this.toVerifiedFileKey(sourceFileKey);
        const copiedObject = await this.ensureVerifiedCopy(sourceFileKey, verifiedFileKey);
        if (!this.objectMatchesAttachment(copiedObject, att.fileSize, att.fileSha256)) {
          await this.invalidateAttachment(att, copiedObject?.sha256 ?? 'missing');
          return false;
        }

        const promoted = await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw`SELECT "id" FROM "attachment" WHERE "id" = ${att.id} FOR UPDATE`;
          const current = await tx.attachment.findUnique({ where: { id: att.id } });
          if (!current) return false;
          if (current.fileKey === sourceFileKey) {
            await tx.attachment.update({
              where: { id: att.id },
              data: { fileKey: verifiedFileKey },
            });
            return true;
          }
          return current.fileKey === verifiedFileKey;
        });
        if (!promoted) return false;
        att.fileKey = verifiedFileKey;
        await this.cleanupPurgedFileKeys([sourceFileKey]);
      }

      try {
        await this.redis.set(`attachment:status:${att.id}`, 'CONFIRMED');
        await this.redis.set(`attachment:integrity:${att.id}`, 'VERIFIED');
      } catch (err) {
        this.logger.warn(`Attachment verification cache will be rebuilt: ${(err as any)?.message}`);
      }
      return true;
    } catch (err) {
      this.logger.warn(`Attachment integrity check deferred for ${att.id}: ${(err as any)?.message}`);
      return false;
    }
  }

  private async invalidateAttachment(
    att: { id: string; workspaceId?: string; docId?: string | null; fileKey: string },
    actualSha256: string,
  ): Promise<void> {
    try {
      await this.redis.set(`attachment:status:${att.id}`, 'INVALID');
    } catch (err) {
      this.logger.warn(`Could not cache invalid attachment state for ${att.id}: ${(err as any)?.message}`);
    }

    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`SELECT "id" FROM "attachment" WHERE "id" = ${att.id} FOR UPDATE`;
        const current = await tx.attachment.findUnique({ where: { id: att.id } });
        if (current) await tx.attachment.delete({ where: { id: att.id } });
      });
      try {
        await this.redis.del(`attachment:status:${att.id}`);
        await this.redis.del(`attachment:integrity:${att.id}`);
      } catch (err) {
        this.logger.warn(`Could not clear invalid attachment cache for ${att.id}: ${(err as any)?.message}`);
      }
      const cleanup = await this.cleanupPurgedFileKeys([att.fileKey]);
      this.logger.warn(
        `Removed attachment ${att.id} after integrity mismatch; cleanup=${
          cleanup.retryPending.includes(att.fileKey)
            ? 'RETRY_PENDING'
            : cleanup.retainedShared.includes(att.fileKey)
              ? 'SHARED_OBJECT_RETAINED'
              : 'OBJECT_DELETED'
        }, actualSha256=${actualSha256}`,
      );
    } catch (err) {
      this.logger.warn(`Failed to remove invalid attachment ${att.id}: ${(err as any)?.message}`);
    }
  }

  private toDto(att: any): AttachmentDto {
    return {
      id: att.id,
      filename: att.filename,
      fileSize: Number(att.fileSize),
      mimeType: att.mimeType,
      fileKey: att.fileKey,
      docId: att.docId,
      docTitle: att.document?.title ?? null,
      createdBy: att.createdBy,
      uploaderName: att.creator?.username ?? null,
      createdAt:
        att.createdAt instanceof Date
          ? att.createdAt.toISOString()
          : String(att.createdAt),
    };
  }

  private async recordAuditLog(
    workspaceId: string,
    docId: string | null | undefined,
    userId: string,
    action: AuditAction,
    details: Record<string, any>,
  ): Promise<void> {
    try {
      await this.prisma.auditLog.create({
        data: {
          workspaceId,
          docId: docId || null,
          userId,
          action,
          details,
        },
      });
    } catch (err) {
      this.logger.warn(`Failed to record audit log: ${(err as any)?.message}`);
    }
  }
}
