import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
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

const MAX_FILE_SIZE = 100 * 1024 * 1024; // 100MB limit

@Injectable()
export class AttachmentService {
  private readonly logger = new Logger(AttachmentService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly minioService: MinioService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {}

  private async canReadAttachment(att: { docId?: string | null }, userId: string): Promise<boolean> {
    return !att.docId || await this.permissionGuard.resolveEffectivePermission(att.docId, { userId }) !== DocPermission.NONE;
  }

  /**
   * 1. 申请预签名直传接口 (API-56)
   * 支持 SHA-256 秒传检测 (Deduplication) 与 100MB 尺寸硬限
   */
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

    if (dto.fileSize > MAX_FILE_SIZE) {
      throw new BadRequestException('文件大小超过 100MB 限制');
    }

    if (
      typeof dto.fileSha256 !== 'string' ||
      dto.fileSha256.trim().length === 0 ||
      dto.fileSha256.length > 64
    ) {
      throw new BadRequestException('fileSha256 必须为有效字符串且不超过 64 字符');
    }

    // 确定工作空间与文档权限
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
      const isConfirmed = await this.isAttachmentConfirmed(
        existing.id,
        existing.fileKey,
      );
      if (isConfirmed) {
        confirmedAttachment = existing;
        break;
      }
    }

    if (confirmedAttachment) {
      // 命中秒传：直接复用 fileKey 创建新的附件引用记录并标记确认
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

    // 未命中秒传：生成唯一 fileKey 与 10 分钟临时 PUT 预签名直传 URL
    const ext = path.extname(dto.filename);
    const base = path.basename(dto.filename, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
    const fileKey = `workspaces/${workspaceId}/attachments/${Date.now()}-${randomUUID().slice(0, 8)}-${base}${ext}`;

    const uploadUrl = await this.minioService.getPresignedPutUrl(fileKey, 600);

    const newAttachment = await this.prisma.attachment.create({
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

    // 预签名上传中，设置 Redis 10 分钟临时状态 PENDING
    await this.redis.set(
      `attachment:status:${newAttachment.id}`,
      'PENDING',
      'EX',
      600,
    );

    return {
      isHitDeduplication: false,
      attachmentId: newAttachment.id,
      uploadUrl,
      fileKey,
    };
  }

  /**
   * 2. 上传确认接口 (API-57)
   * 校验归属人并持久化确认状态（幂等）
   */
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

    if (!att) {
      throw new NotFoundException('附件记录不存在');
    }

    if (att.createdBy !== userId) {
      throw new ForbiddenException('无权确认非本人上传的附件');
    }

    const currentStatus = await this.redis.get(`attachment:status:${att.id}`);
    if (currentStatus !== 'CONFIRMED') {
      const stat = await this.minioService.statObject(att.fileKey);
      if (!stat) throw new BadRequestException('附件尚未上传完成，请先完成直传');
      if (stat.size !== Number(att.fileSize) || stat.size > MAX_FILE_SIZE) {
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

  /**
   * 3. 文档附件列表查询接口 (API-55)
   */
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

  /**
   * 3.1 工作空间累计附件存储占用与大文件统计
   */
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

    const objects = new Map(confirmed.map((att) => [att.fileKey, Number(att.fileSize)]));
    const totalBytes = [...objects.values()].reduce((acc, size) => acc + size, 0);
    const totalFiles = confirmed.length;
    // 默认配额 1GB (1073741824 bytes)
    const quotaBytes = 1024 * 1024 * 1024;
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

  /**
   * 3.2 获取工作空间所有附件列表（支持名称模糊搜索与分页）
   */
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

  /**
   * 4. 获取附件临时安全下载地址 (API-58)
   */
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
      600,
    );

    return {
      downloadUrl,
      filename: att.filename,
    };
  }

  /**
   * 5. 删除关联附件接口 (API-59)
   */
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

    // 删除数据库元数据记录并清除 Redis 状态
    await this.prisma.attachment.delete({
      where: { id: attId },
    });
    await this.redis.del(`attachment:status:${attId}`);

    // 记录删除附件审计日志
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

    // 秒传去重引用安全检查：如果工作空间中没有任何其他附件引用相同 fileKey，才物理删除 S3 对象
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

    // 缓存冷启动或 Redis 重启兜底：若 S3 对象真实存在，补齐状态并判定已确认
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
