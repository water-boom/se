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
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

function countObjectBytes(attachments: Array<{ fileKey: string; fileSize: bigint }>): bigint {
  const sizes = new Map<string, bigint>();
  for (const { fileKey, fileSize } of attachments) {
    if (fileSize > (sizes.get(fileKey) ?? 0n)) sizes.set(fileKey, fileSize);
  }
  let used = 0n;
  for (const size of sizes.values()) used += size;
  return used;
}

@Injectable()
export class AttachmentService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AttachmentService.name);
  private cleanupTimer?: ReturnType<typeof setInterval>;
  private cleanupCursor?: string;
  private cleanupRunning = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly minioService: MinioService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  onModuleInit() {
    this.cleanupTimer = setInterval(() => void this.retryObjectCleanup(), CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.cleanupTimer);
  }

  private async canReadAttachment(
    att: { docId?: string | null },
    userId: string,
    tx?: Prisma.TransactionClient,
  ): Promise<boolean> {
    return !att.docId ||
      await this.permissionGuard.resolveEffectivePermission(att.docId, { userId }, undefined, tx) !== DocPermission.NONE;
  }

  private async lockWorkspace(tx: Prisma.TransactionClient, workspaceId: string) {
    const [workspace] = await tx.$queryRaw<Array<{ quotaBytes: bigint }>>`
      SELECT "storage_quota_bytes" AS "quotaBytes"
      FROM "workspace" WHERE "id" = ${workspaceId} FOR UPDATE
    `;
    return workspace;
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

      this.permissionGuard.assertUnlocked(doc);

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

    const fileSize = BigInt(dto.fileSize);
    const response = await this.prisma.$transaction(async (tx): Promise<PresignUploadResponse> => {
      // 同一空间的上传预留、复用和对象清理都使用这把行锁。
      const workspace = await this.lockWorkspace(tx, workspaceId);
      if (!workspace) throw new NotFoundException('工作空间不存在');
      if (dto.docId) {
        const target = await tx.document.findUnique({ where: { id: dto.docId } });
        if (!target || target.isDeleted) throw new NotFoundException('文档记录不存在或已被删除');
        this.permissionGuard.assertUnlocked(target);
      }

      const matches = await tx.attachment.findMany({
        where: { workspaceId, fileSha256: dto.fileSha256, fileSize, removedAt: null },
        orderBy: { createdAt: 'desc' },
      });
      const metadata = {
        workspaceId,
        docId: dto.docId || null,
        filename: dto.filename,
        fileSize,
        mimeType: dto.mimeType,
        fileSha256: dto.fileSha256,
        createdBy: userId,
      };

      for (const match of matches) {
        if (!await this.canReadAttachment(match, userId, tx)) continue;
        if (!await this.isAttachmentConfirmed(match.id, match.fileKey)) continue;
        const attachment = await tx.attachment.create({
          data: { ...metadata, fileKey: match.fileKey },
        });
        await this.redis.set(`attachment:status:${attachment.id}`, 'CONFIRMED');
        return { isHitDeduplication: true, attachmentId: attachment.id, fileKey: match.fileKey };
      }

      const attachments = await tx.attachment.findMany({
        where: { workspaceId },
        select: { fileKey: true, fileSize: true },
      });
      if (countObjectBytes(attachments) + fileSize > workspace.quotaBytes) {
        throw new BadRequestException('工作空间存储配额已满，无法继续上传附件');
      }

      const ext = path.extname(dto.filename);
      const base = path.basename(dto.filename, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileKey = `workspaces/${workspaceId}/attachments/${Date.now()}-${randomUUID().slice(0, 8)}-${base}${ext}`;
      const uploadUrl = await this.minioService.getPresignedPutUrl(fileKey, PRESIGNED_URL_EXPIRES_S);
      const attachment = await tx.attachment.create({ data: { ...metadata, fileKey } });
      await this.redis.set(
        `attachment:status:${attachment.id}`,
        'PENDING',
        'EX',
        PRESIGNED_URL_EXPIRES_S,
      );
      return {
        isHitDeduplication: false,
        attachmentId: attachment.id,
        uploadUrl,
        fileKey,
      };
    }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

    if (response.isHitDeduplication) {
      await this.recordAuditLog(workspaceId, dto.docId, userId, AuditAction.ATTACHMENT_UPLOAD, {
        attachmentId: response.attachmentId,
        filename: dto.filename,
        fileSize: dto.fileSize,
        fileSha256: dto.fileSha256,
        isHitDeduplication: true,
      });
    }
    return response;
  }

  /** 确认附件已直传完成并持久化状态。 */
  async confirmUpload(
    userId: string,
    dto: ConfirmUploadDto,
  ): Promise<AttachmentDto> {
    if (!dto.attachmentId) {
      throw new BadRequestException('缺少 attachmentId');
    }

    const att = await this.prisma.attachment.findUnique({
      where: { id: dto.attachmentId },
    });

    if (!att || att.removedAt) {
      throw new NotFoundException('附件记录不存在');
    }

    if (att.createdBy !== userId) {
      throw new ForbiddenException('无权确认非本人上传的附件');
    }

    const currentStatus = await this.redis.get(`attachment:status:${att.id}`);
    if (currentStatus !== 'CONFIRMED') {
      const stat = await this.minioService.statObject(att.fileKey);
      if (!stat) throw new BadRequestException('附件尚未上传完成，请先完成直传');
      if (stat.size !== Number(att.fileSize) || stat.size > MAX_ATTACHMENT_SIZE_BYTES) {
        throw new BadRequestException('实际文件大小与申报大小不一致或超过 100MB');
      }
      await this.redis.set(`attachment:status:${att.id}`, 'CONFIRMED');

      await this.recordAuditLog(
        att.workspaceId,
        att.docId,
        userId,
        AuditAction.ATTACHMENT_UPLOAD,
        {
          attachmentId: att.id,
          filename: att.filename,
          fileSize: Number(att.fileSize),
          fileSha256: att.fileSha256,
          isHitDeduplication: false,
        },
      );
    }

    return this.toDto(att);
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
      where: { docId, removedAt: null },
      orderBy: { createdAt: 'desc' },
      include: {
        document: { select: { title: true } },
        creator: { select: { username: true } },
      },
    });

    const confirmedList: AttachmentDto[] = [];
    for (const att of attachments) {
      const isConfirmed = await this.isAttachmentConfirmed(
        att.id,
        att.fileKey,
      );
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
      where: { workspaceId, removedAt: null },
      include: {
        document: { select: { title: true } },
        creator: { select: { username: true } },
      },
      orderBy: { fileSize: 'desc' },
    });

    const confirmed: any[] = [];
    for (const att of attachments) {
      if (!await this.canReadAttachment(att, userId)) continue;
      const isConfirmed = await this.isAttachmentConfirmed(
        att.id,
        att.fileKey,
      );
      if (isConfirmed) {
        confirmed.push(att);
      }
    }

    const totalBytes = Number(countObjectBytes(confirmed));
    const totalFiles = confirmed.length;
    const workspace = await this.prisma.workspace?.findUnique?.({
      where: { id: workspaceId },
      select: { storageQuotaBytes: true },
    });
    const quotaBytes = Number(workspace?.storageQuotaBytes ?? DEFAULT_WORKSPACE_QUOTA_BYTES);
    const usedPercentage =
      quotaBytes > 0
        ? Math.min(100, Math.round((totalBytes / quotaBytes) * 10000) / 100)
        : 0;

    const topFiles = confirmed.slice(0, 10).map((att) => this.toDto(att));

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

    const where: Prisma.AttachmentWhereInput = { workspaceId, removedAt: null };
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
      const isConfirmed = await this.isAttachmentConfirmed(
        att.id,
        att.fileKey,
      );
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

    if (!att || att.removedAt) {
      throw new NotFoundException('附件记录不存在');
    }

    const isConfirmed = await this.isAttachmentConfirmed(att.id, att.fileKey);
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
    } else {
      const wsMember = await this.prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: att.workspaceId,
            userId,
          },
        },
      });
      if (!wsMember) {
        throw new ForbiddenException('无权访问该附件');
      }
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

    if (!att || att.removedAt) {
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

    if (att.docId) {
      const targetDoc = await this.prisma.document.findUnique({ where: { id: att.docId } });
      if (targetDoc && !targetDoc.isDeleted) {
        this.permissionGuard.assertUnlocked(targetDoc);
      }
    }

    const { count } = await this.prisma.attachment.updateMany({
      where: { id: attId, removedAt: null },
      data: { removedAt: new Date() },
    });
    if (!count) throw new NotFoundException('附件记录不存在');
    await this.redis.del(`attachment:status:${attId}`).catch(() => {});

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

    await this.cleanupUnusedObjects(att.workspaceId, [att]);

    return { success: true };
  }

  /** 与文档粉碎使用同一事务，保留供对象清理使用的附件 ID。 */
  async markDocumentAttachmentsRemoved(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    docIds: string[],
  ) {
    if (docIds.length === 0) return [];
    await this.lockWorkspace(tx, workspaceId);
    const where = { workspaceId, docId: { in: docIds } };
    const attachments = await tx.attachment.findMany({
      where,
      select: { id: true, fileKey: true },
    });
    if (attachments.length > 0) {
      await tx.attachment.updateMany({
        where: { ...where, removedAt: null },
        data: { removedAt: new Date() },
      });
    }
    return attachments;
  }

  /** 仅清理没有附件记录或正文引用的对象，失败时保留移除记录供重试。 */
  public async cleanupUnusedObjects(
    workspaceId: string,
    candidates: Array<{ fileKey: string }>,
  ): Promise<void> {
    for (const fileKey of new Set(candidates.map((candidate) => candidate.fileKey))) {
      try {
        await this.prisma.$transaction(async (tx) => {
          if (!await this.lockWorkspace(tx, workspaceId)) return;
          const removed = await tx.attachment.findMany({
            where: { workspaceId, fileKey, removedAt: { not: null } },
            select: { id: true, fileSha256: true },
          });
          if (removed.length === 0) return;
          const liveReferences = await tx.attachment.count({
            where: {
              workspaceId,
              removedAt: null,
              OR: [
                { fileKey },
                { fileSha256: { in: removed.map((attachment) => attachment.fileSha256) } },
              ],
            },
          });
          if (liveReferences > 0) return;
          const ids = removed.map((attachment) => attachment.id);
          if (await this.hasContentReference(tx, workspaceId, fileKey, ids)) return;
          if (!await this.minioService.deleteObject(fileKey)) return;
          await tx.attachment.deleteMany({ where: { id: { in: ids }, removedAt: { not: null } } });
        }, { isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });
      } catch (err) {
        this.logger.warn(`延后清理附件对象 ${fileKey}: ${err instanceof Error ? err.message : String(err)}`);
      }
    }
  }

  private async hasContentReference(
    tx: Prisma.TransactionClient,
    workspaceId: string,
    fileKey: string,
    attachmentIds: string[],
  ): Promise<boolean> {
    const encodedKey = fileKey.split('/').map(encodeURIComponent).join('/');
    const keyTokens = [...new Set([fileKey, encodedKey])].map((key) =>
      Prisma.sql`(${key}::text, ${JSON.stringify(key).slice(1, -1)}::text)`,
    );
    const idTokens = attachmentIds.map((id) => Prisma.sql`(${id}::text, ${JSON.stringify(id)}::text)`);
    // 回收站中的文档仍可恢复，因此也保留它们引用的对象。
    const [result] = await tx.$queryRaw<Array<{ referenced: boolean }>>`
      WITH content AS (
        SELECT d."content_md", d."content_ast"
        FROM "document" d WHERE d."workspace_id" = ${workspaceId}
        UNION ALL
        SELECT v."content_md", v."content_ast"
        FROM "document_version" v
        JOIN "document" d ON d."id" = v."doc_id"
        WHERE d."workspace_id" = ${workspaceId}
      )
      SELECT EXISTS (
        SELECT 1 FROM content
        CROSS JOIN (VALUES ${Prisma.join([...keyTokens, ...idTokens])}) tokens(md, ast)
        WHERE strpos(content."content_md", tokens.md) > 0
           OR strpos(content."content_ast"::text, tokens.ast) > 0
      ) AS "referenced"
    `;
    return result.referenced;
  }

  private async retryObjectCleanup(): Promise<void> {
    if (this.cleanupRunning) return;
    this.cleanupRunning = true;
    try {
      const batch = await this.prisma.attachment.findMany({
        where: {
          removedAt: { not: null },
          ...(this.cleanupCursor ? { id: { gt: this.cleanupCursor } } : {}),
        },
        orderBy: { id: 'asc' },
        take: 50,
        select: { id: true, workspaceId: true, fileKey: true },
      });
      const byWorkspace = new Map<string, Array<{ fileKey: string }>>();
      for (const item of batch) {
        const items = byWorkspace.get(item.workspaceId) ?? [];
        items.push(item);
        byWorkspace.set(item.workspaceId, items);
      }
      for (const [workspaceId, items] of byWorkspace) {
        await this.cleanupUnusedObjects(workspaceId, items);
      }
      this.cleanupCursor = batch.length === 50 ? batch[batch.length - 1].id : undefined;
    } catch (err) {
      this.logger.warn(`附件清理巡检失败: ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      this.cleanupRunning = false;
    }
  }

  /**
   * 校验附件是否已经完成上传确认
   */
  private async isAttachmentConfirmed(
    attachmentId: string,
    fileKey?: string,
  ): Promise<boolean> {
    const status = await this.redis.get(`attachment:status:${attachmentId}`);
    if (status === 'CONFIRMED') {
      return true;
    }
    if (status === 'PENDING') {
      return false;
    }

    // 缓存缺失时校验存储桶实际对象，补齐确认状态
    if (fileKey) {
      const stat = await this.minioService.statObject(fileKey);
      if (stat) {
        await this.redis.set(`attachment:status:${attachmentId}`, 'CONFIRMED');
        return true;
      }
    }

    return false;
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
