import { AuditService } from '../audit/audit.service';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  HttpException,
  HttpStatus,
  Injectable,
  Logger,
  NotFoundException,
  OnModuleDestroy,
  OnModuleInit,
  Optional,
  PayloadTooLargeException,
  UnauthorizedException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { Prisma } from '@prisma/client';
import { createHash, createHmac, randomUUID, timingSafeEqual } from 'crypto';
import * as path from 'path';
import { PassThrough, Readable } from 'stream';
import {
  AttachmentCategory,
  AttachmentDownloadResponse,
  AttachmentDto,
  AttachmentStatus,
  AuditAction,
  ConfirmUploadDto,
  DocPermission,
  PolicyDocumentNode,
  PolicyShareContext,
  PresignUploadDto,
  PresignUploadResponse,
  UserRole,
  WorkspaceAttachmentQueryDto,
  WorkspaceStorageStatsDto,
  isAtLeastEdit,
  parseTreePathIds,
  resolveDocumentAccess,
} from '@syncnote/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { MinioService } from './minio.service';
import {
  loadAuthSecurityConfig,
  resolveLiveShareContext,
  runInTransaction,
} from '../../common';

const MAX_ATTACHMENT_SIZE_BYTES = 100 * 1024 * 1024;
const PRESIGNED_URL_EXPIRES_S = 600;
const CONTENT_TICKET_TTL_S = 300;
const PENDING_TTL_MS = 15 * 60 * 1000;
const DEFAULT_WORKSPACE_QUOTA_BYTES = 1024 * 1024 * 1024;
const CLEANUP_INTERVAL_MS = 5 * 60 * 1000;

const SAFE_RASTER_EXT_MIME: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.gif': 'image/gif',
  '.webp': 'image/webp',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
};

const SAFE_RASTER_MIME_SET = new Set(Object.values(SAFE_RASTER_EXT_MIME));

interface ContentTicketPayload {
  op: 'upload' | 'download';
  attId: string;
  userId?: string;
  docId?: string | null;
  shareToken?: string;
  exp: number;
}

export interface StreamedAttachmentResult {
  stream: Readable;
  filename: string;
  fileSize: number;
  contentLength: number;
  contentType: string;
  disposition: 'inline' | 'attachment';
  statusCode: number;
  contentRange?: string;
  acceptRanges: 'bytes';
  etag?: string;
}

function countObjectBytes(attachments: Array<{ fileKey: string; fileSize: bigint }>): bigint {
  const sizes = new Map<string, bigint>();
  for (const { fileKey, fileSize } of attachments) {
    if (fileSize > (sizes.get(fileKey) ?? 0n)) sizes.set(fileKey, fileSize);
  }
  let used = 0n;
  for (const size of sizes.values()) used += size;
  return used;
}

const SPREADSHEET_MIME_OR: Prisma.AttachmentWhereInput[] = [
  { mimeType: { contains: 'excel', mode: 'insensitive' } },
  { mimeType: { contains: 'spreadsheet', mode: 'insensitive' } },
  { mimeType: { contains: 'csv', mode: 'insensitive' } },
];

const ARCHIVE_MIME_OR: Prisma.AttachmentWhereInput[] = [
  { mimeType: { contains: 'zip', mode: 'insensitive' } },
  { mimeType: { contains: 'rar', mode: 'insensitive' } },
  { mimeType: { contains: 'tar', mode: 'insensitive' } },
  { mimeType: { contains: 'gzip', mode: 'insensitive' } },
  { mimeType: { contains: '7z', mode: 'insensitive' } },
  { mimeType: { contains: 'compressed', mode: 'insensitive' } },
];

const DOCUMENT_MIME_OR: Prisma.AttachmentWhereInput[] = [
  { mimeType: { contains: 'pdf', mode: 'insensitive' } },
  { mimeType: { contains: 'word', mode: 'insensitive' } },
  { mimeType: { contains: 'document', mode: 'insensitive' } },
  { mimeType: { contains: 'presentation', mode: 'insensitive' } },
  { mimeType: { contains: 'powerpoint', mode: 'insensitive' } },
  { mimeType: { startsWith: 'text/', mode: 'insensitive' } },
  { mimeType: { contains: 'markdown', mode: 'insensitive' } },
];

export function classifyAttachmentMime(
  mimeType: string | null | undefined,
): Exclude<AttachmentCategory, 'all'> {
  const mime = (mimeType || '').toLowerCase();
  if (mime.startsWith('image/')) return 'image';
  if (
    mime.includes('excel') ||
    mime.includes('spreadsheet') ||
    mime.includes('csv')
  ) {
    return 'spreadsheet';
  }
  if (
    mime.includes('zip') ||
    mime.includes('rar') ||
    mime.includes('tar') ||
    mime.includes('gzip') ||
    mime.includes('7z') ||
    mime.includes('compressed')
  ) {
    return 'archive';
  }
  if (
    mime.includes('pdf') ||
    mime.includes('word') ||
    mime.includes('document') ||
    mime.includes('presentation') ||
    mime.includes('powerpoint') ||
    mime.startsWith('text/') ||
    mime.includes('markdown')
  ) {
    return 'document';
  }
  return 'other';
}

export function buildMimeCategoryWhere(
  category: AttachmentCategory | undefined,
): Prisma.AttachmentWhereInput | undefined {
  if (!category || category === 'all') return undefined;
  if (category === 'image') {
    return { mimeType: { startsWith: 'image/', mode: 'insensitive' } };
  }
  if (category === 'spreadsheet') {
    return { OR: SPREADSHEET_MIME_OR };
  }
  if (category === 'archive') {
    return { OR: ARCHIVE_MIME_OR };
  }
  if (category === 'document') {
    return {
      AND: [
        { OR: DOCUMENT_MIME_OR },
        {
          NOT: {
            OR: [
              { mimeType: { startsWith: 'image/', mode: 'insensitive' } },
              ...SPREADSHEET_MIME_OR,
              ...ARCHIVE_MIME_OR,
            ],
          },
        },
      ],
    };
  }
  if (category === 'other') {
    return {
      NOT: {
        OR: [
          { mimeType: { startsWith: 'image/', mode: 'insensitive' } },
          ...SPREADSHEET_MIME_OR,
          ...ARCHIVE_MIME_OR,
          ...DOCUMENT_MIME_OR,
        ],
      },
    };
  }
  return undefined;
}

@Injectable()
export class AttachmentService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(AttachmentService.name);
  private cleanupTimer?: ReturnType<typeof setInterval>;
  private cleanupCursor?: string;
  private cleanupRunning = false;
  private readonly contentTicketSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly minioService: MinioService,
    private readonly permissionGuard: DocumentPermissionGuard,
    @Optional() private readonly configService?: ConfigService,
    @Optional() private readonly auditService: AuditService = new AuditService(prisma),
  ) {
    const authConfig = loadAuthSecurityConfig(this.configService);
    this.contentTicketSecret = `${authConfig.shareSecret}:attachment-content-v1`;
  }

  private isProxyDeliveryMode(): boolean {
    const raw = (
      this.configService?.get<string>('STORAGE_DELIVERY_MODE') ??
      process.env.STORAGE_DELIVERY_MODE ??
      'proxy'
    )
      .trim()
      .toLowerCase();
    return raw !== 'presigned';
  }

  private signContentTicket(payload: ContentTicketPayload): string {
    const body = Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
    const sig = createHmac('sha256', this.contentTicketSecret)
      .update(body)
      .digest('base64url');
    return `${body}.${sig}`;
  }

  private verifyContentTicket(
    token: string | undefined,
    expectedOp: 'upload' | 'download',
    expectedAttId: string,
  ): ContentTicketPayload {
    if (!token || typeof token !== 'string') {
      throw new UnauthorizedException('缺少附件访问凭证');
    }
    const dotIndex = token.indexOf('.');
    if (dotIndex <= 0 || dotIndex === token.length - 1) {
      throw new UnauthorizedException('附件访问凭证无效');
    }
    const body = token.slice(0, dotIndex);
    const sig = token.slice(dotIndex + 1);
    const expectedSig = createHmac('sha256', this.contentTicketSecret)
      .update(body)
      .digest('base64url');
    const actualBuf = Buffer.from(sig, 'utf8');
    const expectedBuf = Buffer.from(expectedSig, 'utf8');
    if (actualBuf.length !== expectedBuf.length || !timingSafeEqual(actualBuf, expectedBuf)) {
      throw new UnauthorizedException('附件访问凭证签名无效');
    }
    let payload: ContentTicketPayload;
    try {
      payload = JSON.parse(Buffer.from(body, 'base64url').toString('utf8'));
    } catch {
      throw new UnauthorizedException('附件访问凭证解析失败');
    }
    if (
      !payload ||
      payload.op !== expectedOp ||
      payload.attId !== expectedAttId ||
      typeof payload.exp !== 'number' ||
      payload.exp < Date.now()
    ) {
      throw new UnauthorizedException('附件访问凭证已过期或作用域不匹配');
    }
    return payload;
  }

  private buildProxyContentUrl(attId: string, ticket: string): string {
    return `/api/v1/attachments/${encodeURIComponent(attId)}/content?ticket=${encodeURIComponent(ticket)}`;
  }

  private isSafeInlineRasterImage(att: { filename?: string | null; mimeType?: string | null }): boolean {
    const ext = path.extname(att.filename || '').toLowerCase();
    const mime = (att.mimeType || '').split(';')[0].trim().toLowerCase();
    if (mime === 'image/svg+xml' || ext === '.svg') return false;
    if (SAFE_RASTER_MIME_SET.has(mime)) return true;
    return Boolean(ext && SAFE_RASTER_EXT_MIME[ext]);
  }

  private resolveSafeRasterMime(att: { filename?: string | null; mimeType?: string | null }): string {
    const mime = (att.mimeType || '').split(';')[0].trim().toLowerCase();
    if (SAFE_RASTER_MIME_SET.has(mime)) return mime;
    const ext = path.extname(att.filename || '').toLowerCase();
    return SAFE_RASTER_EXT_MIME[ext] || 'application/octet-stream';
  }

  onModuleInit() {
    this.cleanupTimer = setInterval(() => void this.retryObjectCleanup(), CLEANUP_INTERVAL_MS);
    this.cleanupTimer.unref();
  }

  onModuleDestroy() {
    clearInterval(this.cleanupTimer);
  }

  private isRecordConfirmed(att: { status?: string | null; removedAt?: Date | null }): boolean {
    if (!att || att.removedAt) return false;
    // 数据库字段默认为 CONFIRMED，兼容未显式赋值的既有测试数据
    const status = att.status ?? AttachmentStatus.CONFIRMED;
    return status === AttachmentStatus.CONFIRMED;
  }

  private async resolveShareDocAccess(
    doc: any,
    sharePayload: any,
    db: any = this.prisma,
  ): Promise<{ permission: DocPermission; shareContext?: PolicyShareContext }> {
    if (!doc || !sharePayload) return { permission: DocPermission.NONE };

    let liveShare: Awaited<ReturnType<typeof resolveLiveShareContext>>;
    try {
      liveShare = await resolveLiveShareContext(db, sharePayload);
    } catch (err) {
      if (err instanceof NotFoundException) {
        return { permission: DocPermission.NONE };
      }
      throw err;
    }
    if (!liveShare) {
      return { permission: DocPermission.NONE };
    }

    const ancestorIds = parseTreePathIds(doc.treePath, doc.id).filter(
      (id) => id !== doc.id,
    );
    const rawAncestors =
      ancestorIds.length > 0 && typeof db.document?.findMany === 'function'
        ? await db.document.findMany({
            where: { id: { in: ancestorIds } },
            select: {
              id: true,
              workspaceId: true,
              parentId: true,
              treePath: true,
              isDeleted: true,
              isRestricted: true,
              createdBy: true,
            },
          })
        : [];
    const ancestors: PolicyDocumentNode[] = (rawAncestors || []).map((a: any) => ({
      id: a.id,
      workspaceId: a.workspaceId ?? doc.workspaceId,
      parentId: a.parentId,
      treePath: a.treePath,
      isDeleted: Boolean(a.isDeleted),
      isRestricted: Boolean(a.isRestricted),
      createdBy: a.createdBy,
    }));

    return {
      permission: resolveDocumentAccess({
        doc,
        ancestors,
        share: liveShare.shareContext,
      }).permission,
      shareContext: liveShare.shareContext,
    };
  }

  private async resolveShareDocPermission(
    doc: any,
    sharePayload: any,
    db: any = this.prisma,
  ): Promise<DocPermission> {
    const resolved = await this.resolveShareDocAccess(doc, sharePayload, db);
    return resolved.permission;
  }

  private async canReadAttachment(
    att: { docId?: string | null },
    userId: string,
    tx?: Prisma.TransactionClient,
    sharePayload?: any,
  ): Promise<boolean> {
    if (!att.docId) {
      return !sharePayload;
    }
    if (sharePayload) {
      const db = (tx as any) || this.prisma;
      const doc = await db.document?.findUnique?.({
        where: { id: att.docId },
      });
      if (!doc || doc.isDeleted) return false;
      const perm = await this.resolveShareDocPermission(doc, sharePayload, db);
      return perm !== DocPermission.NONE;
    }
    const perm = await this.permissionGuard.resolveEffectivePermission(
      att.docId,
      { userId },
      undefined,
      tx as any,
    );
    return perm !== DocPermission.NONE;
  }

  private async lockWorkspace(tx: any, workspaceId: string) {
    if (typeof tx?.$queryRaw !== 'function') {
      return tx.workspace?.findUnique?.({
        where: { id: workspaceId },
        select: { storageQuotaBytes: true },
      }) ?? { quotaBytes: BigInt(DEFAULT_WORKSPACE_QUOTA_BYTES) };
    }
    const [workspace] = await tx.$queryRaw<Array<{ quotaBytes: bigint }>>`
      SELECT "storage_quota_bytes" AS "quotaBytes"
      FROM "workspace" WHERE "id" = ${workspaceId} FOR UPDATE
    `;
    return workspace;
  }

  /**
   * 申请附件直传预签名 URL。已存在同工作空间且已确认的相同 SHA-256 实体时执行秒传复用；
   * 预签名 URL 在释放数据库行锁后生成，避免外部对象存储网络延迟阻塞事务锁。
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

      if (!isAtLeastEdit(permission)) {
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
    const txOutcome = await runInTransaction(this.prisma, async (tx) => {
      const workspace = await this.lockWorkspace(tx, workspaceId);
      if (!workspace) throw new NotFoundException('工作空间不存在');
      const quotaBytes = workspace.quotaBytes ?? workspace.storageQuotaBytes ?? BigInt(DEFAULT_WORKSPACE_QUOTA_BYTES);

      if (dto.docId) {
        const target = await tx.document.findUnique({ where: { id: dto.docId } });
        if (!target || target.isDeleted) {
          throw new NotFoundException('文档记录不存在或已被删除');
        }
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
        if (!this.isRecordConfirmed(match)) continue;
        if (!await this.canReadAttachment(match, userId, tx)) continue;
        const attachment = await tx.attachment.create({
          data: {
            ...metadata,
            fileKey: match.fileKey,
            status: AttachmentStatus.CONFIRMED,
          },
        });
        return {
          isHitDeduplication: true,
          attachmentId: attachment.id,
          fileKey: match.fileKey,
        };
      }

      const attachments = await tx.attachment.findMany({
        where: { workspaceId, removedAt: null },
        select: { fileKey: true, fileSize: true },
      });
      if (countObjectBytes(attachments) + fileSize > quotaBytes) {
        throw new BadRequestException('工作空间存储配额已满，无法继续上传附件');
      }

      const ext = path.extname(dto.filename);
      const base = path.basename(dto.filename, ext).replace(/[^a-zA-Z0-9_-]/g, '_');
      const fileKey = `workspaces/${workspaceId}/attachments/${Date.now()}-${randomUUID().slice(0, 8)}-${base}${ext}`;
      const attachment = await tx.attachment.create({
        data: {
          ...metadata,
          fileKey,
          status: AttachmentStatus.PENDING,
        },
      });
      return {
        isHitDeduplication: false,
        attachmentId: attachment.id,
        fileKey,
      };
    });

    if (txOutcome.isHitDeduplication) {
      await this.recordAuditLog(workspaceId, dto.docId, userId, AuditAction.ATTACHMENT_UPLOAD, {
        attachmentId: txOutcome.attachmentId,
        filename: dto.filename,
        fileSize: dto.fileSize,
        fileSha256: dto.fileSha256,
        isHitDeduplication: true,
      });
      return txOutcome;
    }

    try {
      const uploadUrl = this.isProxyDeliveryMode()
        ? this.buildProxyContentUrl(
            txOutcome.attachmentId,
            this.signContentTicket({
              op: 'upload',
              attId: txOutcome.attachmentId,
              userId,
              exp: Date.now() + CONTENT_TICKET_TTL_S * 1000,
            }),
          )
        : await this.minioService.getPresignedPutUrl(
            txOutcome.fileKey,
            PRESIGNED_URL_EXPIRES_S,
          );
      return {
        isHitDeduplication: false,
        attachmentId: txOutcome.attachmentId,
        uploadUrl,
        fileKey: txOutcome.fileKey,
      };
    } catch (err) {
      await this.prisma.attachment
        .updateMany({
          where: { id: txOutcome.attachmentId, removedAt: null },
          data: {
            removedAt: new Date(),
            status: AttachmentStatus.REMOVED,
          },
        })
        .catch(() => {});
      throw err;
    }
  }

  private async markConfirmedAndAudit(att: any, userId: string): Promise<AttachmentDto> {
    const { count } = await this.prisma.attachment.updateMany({
      where: {
        id: att.id,
        removedAt: null,
        status: AttachmentStatus.PENDING,
      },
      data: {
        status: AttachmentStatus.CONFIRMED,
      },
    });

    if (count > 0) {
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

    return this.toDto({ ...att, status: AttachmentStatus.CONFIRMED });
  }

  /**
   * 同源代理流式上传：在单遍读取请求体时同步计算真实字节大小与 SHA-256，校验通过后直接写入 MinIO 并转正。
   */
  async uploadContentByTicket(
    attId: string,
    ticket: string | undefined,
    sourceStream: Readable,
    contentLengthHeader?: string,
  ): Promise<AttachmentDto> {
    const payload = this.verifyContentTicket(ticket, 'upload', attId);
    const att = await this.prisma.attachment.findUnique({
      where: { id: attId },
    });

    if (!att || att.removedAt || att.status === AttachmentStatus.REMOVED) {
      throw new NotFoundException('附件记录不存在');
    }
    if (att.createdBy !== payload.userId) {
      throw new ForbiddenException('无权上传非本人申报的附件');
    }

    // 预签名后到实际 PUT 之间可能发生成员移除、撤权或定稿锁定；上传前按当前状态复核。
    if (att.docId) {
      const doc = await this.prisma.document.findUnique({
        where: { id: att.docId },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }
      const permission = await this.permissionGuard.resolveEffectivePermission(doc, {
        userId: payload.userId!,
      });
      if (!isAtLeastEdit(permission)) {
        throw new ForbiddenException('没有该文档的上传权限');
      }
      this.permissionGuard.assertUnlocked(doc);
    } else {
      const member = await this.prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: att.workspaceId,
            userId: payload.userId!,
          },
        },
      });
      if (!member || member.role === UserRole.VIEWER) {
        throw new ForbiddenException('无权向该工作空间上传附件');
      }
    }

    if (this.isRecordConfirmed(att)) {
      throw new ConflictException('该附件已完成上传，不可重复覆盖');
    }

    const expectedSize = Number(att.fileSize);
    if (contentLengthHeader !== undefined && contentLengthHeader !== '') {
      const declaredLength = Number(contentLengthHeader);
      if (!Number.isInteger(declaredLength) || declaredLength < 0) {
        throw new BadRequestException('Content-Length 请求头无效');
      }
      if (declaredLength > MAX_ATTACHMENT_SIZE_BYTES) {
        throw new PayloadTooLargeException('文件大小超过 100MB 限制');
      }
      if (declaredLength !== expectedSize) {
        throw new BadRequestException('实际文件大小与申报大小不一致');
      }
    }

    if (typeof (this.minioService as any).putObjectStream !== 'function') {
      throw new BadRequestException('当前存储服务未实现流式写入能力');
    }

    const passThrough = new PassThrough();
    const hash = createHash('sha256');
    let actualBytes = 0;
    let streamError: Error | null = null;
    let sourceEnded = false;

    const uploadPromise = (this.minioService as any).putObjectStream(
      att.fileKey,
      passThrough,
      expectedSize,
      att.mimeType,
    );

    const pipePromise = new Promise<void>((resolve, reject) => {
      const fail = (err: Error) => {
        if (streamError) return;
        streamError = err;
        sourceStream.destroy();
        passThrough.destroy(err);
        reject(err);
      };

      sourceStream.on('data', (chunk: Buffer | string) => {
        const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        actualBytes += buf.length;
        if (actualBytes > MAX_ATTACHMENT_SIZE_BYTES) {
          fail(new PayloadTooLargeException('文件大小超过 100MB 限制'));
          return;
        }
        if (actualBytes > expectedSize) {
          fail(new BadRequestException('实际文件大小超过申报大小'));
          return;
        }
        hash.update(buf);
        if (!passThrough.write(buf)) {
          sourceStream.pause();
          passThrough.once('drain', () => sourceStream.resume());
        }
      });

      sourceStream.on('end', () => {
        sourceEnded = true;
        if (streamError) return;
        if (actualBytes !== expectedSize) {
          fail(new BadRequestException('实际文件大小与申报大小不一致'));
          return;
        }
        passThrough.end();
        resolve();
      });

      sourceStream.on('close', () => {
        if (!sourceEnded) {
          fail(new BadRequestException('上传连接已中断'));
        }
      });
      sourceStream.on('error', (err) => fail(err));
      sourceStream.on('aborted', () => fail(new BadRequestException('上传连接已中断')));
    });

    try {
      await Promise.all([pipePromise, uploadPromise]);
      const actualSha = hash.digest('hex').toLowerCase();
      const expectedSha = (att.fileSha256 || '').trim().toLowerCase();
      if (expectedSha && actualSha !== expectedSha) {
        throw new BadRequestException('附件实际 SHA-256 校验与申报值不匹配，拒绝保存');
      }
      return await this.markConfirmedAndAudit(att, payload.userId!);
    } catch (err) {
      // 任一侧失败时，另一侧可能仍在等待流数据；显式销毁两端并等待其收尾，
      // 避免请求断开后留下悬挂的 PassThrough / MinIO 上传，造成句柄或背压泄漏。
      if (!sourceStream.destroyed) sourceStream.destroy();
      if (!passThrough.destroyed) passThrough.destroy();
      await Promise.allSettled([pipePromise, uploadPromise]);
      await this.minioService.deleteObject(att.fileKey).catch(() => {});
      throw err;
    }
  }

  /**
   * 确认附件直传完成：流式校验实际对象字节大小与 SHA-256 摘要一致后，将持久化状态原子切换为 CONFIRMED。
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

    if (!att || att.removedAt || att.status === AttachmentStatus.REMOVED) {
      throw new NotFoundException('附件记录不存在');
    }

    if (att.createdBy !== userId) {
      throw new ForbiddenException('无权确认非本人上传的附件');
    }

    if (this.isRecordConfirmed(att)) {
      return this.toDto(att);
    }

    // 预签名后到确认完成之间可能发生成员移除、撤权或定稿锁定；确认前按当前状态复核。
    if (att.docId) {
      const doc = await this.prisma.document.findUnique({
        where: { id: att.docId },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }
      const permission = await this.permissionGuard.resolveEffectivePermission(doc, {
        userId,
      });
      if (!isAtLeastEdit(permission)) {
        throw new ForbiddenException('没有该文档的附件确认权限');
      }
      this.permissionGuard.assertUnlocked(doc);
    } else {
      const member = await this.prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: att.workspaceId,
            userId,
          },
        },
      });
      if (!member || member.role === UserRole.VIEWER) {
        throw new ForbiddenException('无权确认该工作空间的附件');
      }
    }

    const cleanupRejectedObject = async () => {
      if (typeof this.minioService?.deleteObject !== 'function') return;
      const otherActiveCount =
        typeof this.prisma.attachment?.count === 'function'
          ? await this.prisma.attachment.count({
              where: {
                id: { not: att.id },
                fileKey: att.fileKey,
                removedAt: null,
                status: AttachmentStatus.CONFIRMED,
              },
            })
          : 0;
      if (otherActiveCount === 0) {
        await this.minioService.deleteObject(att.fileKey).catch(() => {});
      }
    };

    if (typeof (this.minioService as any).inspectObject === 'function') {
      const verified = await (this.minioService as any).inspectObject(att.fileKey);
      if (!verified) {
        throw new BadRequestException('附件尚未上传完成，请先完成上传');
      }
      if (verified.size !== Number(att.fileSize) || verified.size > MAX_ATTACHMENT_SIZE_BYTES) {
        await cleanupRejectedObject();
        throw new BadRequestException('实际文件大小与申报大小不一致或超过 100MB');
      }
      const expectedSha = (att.fileSha256 || '').trim().toLowerCase();
      const actualSha = (verified.sha256 || '').trim().toLowerCase();
      if (expectedSha && actualSha !== expectedSha) {
        await cleanupRejectedObject();
        throw new BadRequestException('附件实际 SHA-256 校验与申报值不匹配，拒绝确认');
      }
    } else {
      const stat = await this.minioService.statObject(att.fileKey);
      if (!stat) {
        throw new BadRequestException('附件尚未上传完成，请先完成上传');
      }
      if (stat.size !== Number(att.fileSize) || stat.size > MAX_ATTACHMENT_SIZE_BYTES) {
        await cleanupRejectedObject();
        throw new BadRequestException('实际文件大小与申报大小不一致或超过 100MB');
      }
    }

    return this.markConfirmedAndAudit(att, userId);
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

    const permission = sharePayload
      ? await this.resolveShareDocPermission(doc, sharePayload)
      : await this.permissionGuard.resolveEffectivePermission(doc, { userId });

    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const attachments = await this.prisma.attachment.findMany({
      where: { docId, removedAt: null, status: AttachmentStatus.CONFIRMED },
      orderBy: { createdAt: 'desc' },
      include: {
        document: { select: { title: true } },
        creator: { select: { username: true } },
      },
    });

    return attachments
      .filter((att: any) => this.isRecordConfirmed(att))
      .map((att: any) => this.toDto(att));
  }

  /** 统计工作空间累计附件存储占用与大文件指标（仅限空间管理员或所有者）。 */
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

    if (
      !wsMember ||
      (wsMember.role !== UserRole.OWNER && wsMember.role !== UserRole.ADMIN)
    ) {
      throw new ForbiddenException('仅工作空间管理员或所有者可查看存储统计');
    }

    const attachments = await this.prisma.attachment.findMany({
      where: { workspaceId, removedAt: null, status: { not: AttachmentStatus.REMOVED } },
      include: {
        document: { select: { title: true } },
        creator: { select: { username: true } },
      },
      orderBy: { fileSize: 'desc' },
    });

    const confirmed: any[] = [];
    for (const att of attachments) {
      if (!this.isRecordConfirmed(att)) continue;
      if (!await this.canReadAttachment(att, userId)) continue;
      confirmed.push(att);
    }

    const totalBytes = Number(countObjectBytes(attachments));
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

  /** 查询工作空间所有附件列表，支持文件名、分类、作用域、上传者过滤与分页。 */
  async getWorkspaceAttachments(
    userId: string,
    workspaceId: string,
    query?: WorkspaceAttachmentQueryDto,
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

    const where: Prisma.AttachmentWhereInput = {
      workspaceId,
      removedAt: null,
      status: AttachmentStatus.CONFIRMED,
    };
    const andConditions: Prisma.AttachmentWhereInput[] = [];

    if (query?.search && query.search.trim()) {
      where.filename = {
        contains: query.search.trim(),
        mode: 'insensitive',
      };
    }

    if (query?.scope === 'shared') {
      where.docId = null;
    } else if (query?.scope === 'document') {
      where.docId = { not: null };
      where.document = { isDeleted: false };
    } else {
      andConditions.push({
        OR: [{ docId: null }, { document: { isDeleted: false } }],
      });
    }

    if (query?.uploaderId && query.uploaderId.trim()) {
      where.createdBy = query.uploaderId.trim();
    }

    const categoryWhere = buildMimeCategoryWhere(query?.category);
    if (categoryWhere) {
      andConditions.push(categoryWhere);
    }

    if (andConditions.length > 0) {
      where.AND = andConditions;
    }

    const limit =
      query?.limit !== undefined && Number(query.limit) > 0
        ? Math.min(Number(query.limit), 200)
        : 50;
    const offset =
      query?.offset !== undefined && Number(query.offset) >= 0
        ? Number(query.offset)
        : 0;
    const batchSize = Math.max(limit * 2, 50);
    const maxBatches = 20;

    const confirmedList: AttachmentDto[] = [];
    let authorizedSeen = 0;
    let rawOffset = 0;

    for (let batchIdx = 0; batchIdx < maxBatches; batchIdx++) {
      const batch = await this.prisma.attachment.findMany({
        where,
        take: batchSize,
        skip: rawOffset,
        orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
        include: {
          document: { select: { title: true } },
          creator: { select: { username: true } },
        },
      });

      if (batch.length === 0) break;

      for (const att of batch) {
        if (!this.isRecordConfirmed(att)) continue;
        if (query?.scope === 'shared' && att.docId !== null) continue;
        if (query?.scope === 'document' && !att.docId) continue;
        if (query?.uploaderId?.trim() && att.createdBy !== query.uploaderId.trim()) {
          continue;
        }
        if (
          query?.category &&
          query.category !== 'all' &&
          classifyAttachmentMime(att.mimeType) !== query.category
        ) {
          continue;
        }
        if (!await this.canReadAttachment(att, userId)) continue;

        if (authorizedSeen < offset) {
          authorizedSeen++;
          continue;
        }
        confirmedList.push(this.toDto(att));
        if (confirmedList.length >= limit) break;
      }

      if (confirmedList.length >= limit || batch.length < batchSize) {
        break;
      }
      rawOffset += batch.length;
    }

    return confirmedList;
  }

  private isPreviewableImage(att: { mimeType?: string | null; filename?: string | null }): boolean {
    return this.isSafeInlineRasterImage(att);
  }

  /**
   * 解析单段 Range。多段、越界、非法格式统一返回 invalid，由调用方转 416。
   * 返回 null 表示客户端未请求分段。
   */
  private parseRangeHeader(
    rangeHeader: string | undefined,
    size: number,
  ): { offset: number; length: number; start: number; end: number } | 'invalid' | null {
    if (!rangeHeader) return null;
    const header = rangeHeader.trim();
    if (!header.toLowerCase().startsWith('bytes=')) return 'invalid';
    const spec = header.slice(6).trim();
    if (!spec || spec.includes(',')) return 'invalid';
    const match = /^(\d*)-(\d*)$/.exec(spec);
    if (!match) return 'invalid';
    const [, rawStart, rawEnd] = match;
    if (!rawStart && !rawEnd) return 'invalid';
    if (!Number.isSafeInteger(size) || size <= 0) return 'invalid';

    if (!rawStart) {
      const suffixLength = Number(rawEnd);
      if (!Number.isSafeInteger(suffixLength) || suffixLength <= 0) return 'invalid';
      const start = Math.max(size - suffixLength, 0);
      return { offset: start, length: size - start, start, end: size - 1 };
    }

    const start = Number(rawStart);
    if (!Number.isSafeInteger(start) || start < 0 || start >= size) return 'invalid';
    const end = rawEnd ? Number(rawEnd) : size - 1;
    if (!Number.isSafeInteger(end) || end < start) return 'invalid';
    const boundedEnd = Math.min(end, size - 1);
    return {
      offset: start,
      length: boundedEnd - start + 1,
      start,
      end: boundedEnd,
    };
  }

  private buildSharePayloadForTicket(share: {
    shareToken: string;
    docId: string;
    workspaceId?: string;
    includeChildren?: boolean;
    permission: string;
    allowExport: boolean;
    disableCopy: boolean;
    expiresAt: Date | null;
    document?: { workspaceId?: string } | null;
  }) {
    return {
      docId: share.docId,
      rootDocId: share.docId,
      includeChildren: Boolean(share.includeChildren),
      workspaceId: share.workspaceId ?? share.document?.workspaceId,
      shareToken: share.shareToken,
      permission: share.permission,
      allowExport: share.allowExport,
      disableCopy: share.disableCopy,
      expiresAt: share.expiresAt,
      tokenType: 'share',
    };
  }

  /** 生成附件的安全下载 URL（proxy 模式下签发同源短期票据地址，presigned 模式下签发 S3 预签名地址）。 */
  async getDownloadUrl(
    userId: string,
    attId: string,
    sharePayload?: any,
  ): Promise<AttachmentDownloadResponse> {
    const att = await this.prisma.attachment.findUnique({
      where: { id: attId },
    });

    if (!att || !this.isRecordConfirmed(att)) {
      throw new NotFoundException('附件记录不存在');
    }

    if (att.docId) {
      const doc = await this.prisma.document.findUnique({
        where: { id: att.docId },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('附件不存在或无权访问');
      }

      const shareAccess = sharePayload
        ? await this.resolveShareDocAccess(doc, sharePayload)
        : undefined;
      const permission = shareAccess
        ? shareAccess.permission
        : await this.permissionGuard.resolveEffectivePermission(doc, { userId });

      if (permission === DocPermission.NONE) {
        throw new NotFoundException('附件不存在或无权访问');
      }

      // 外链禁止导出时，仅放行正文内嵌安全栅格图片预览；其它附件不得签发下载地址。
      if (
        (shareAccess?.shareContext?.allowExport === false ||
          sharePayload?.allowExport === false) &&
        !this.isPreviewableImage(att)
      ) {
        throw new ForbiddenException('该分享链接不允许导出附件');
      }
    } else {
      if (sharePayload) {
        throw new ForbiddenException('外链访客无权访问工作空间共享文件');
      }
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

    const downloadUrl = this.isProxyDeliveryMode()
      ? this.buildProxyContentUrl(
          att.id,
          this.signContentTicket({
            op: 'download',
            attId: att.id,
            userId,
            docId: att.docId ?? null,
            shareToken: sharePayload?.shareToken,
            exp: Date.now() + CONTENT_TICKET_TTL_S * 1000,
          }),
        )
      : await this.minioService.getPresignedGetUrl(
          att.fileKey,
          PRESIGNED_URL_EXPIRES_S,
        );

    return {
      downloadUrl,
      filename: att.filename,
    };
  }

  /** 同源代理流式读取：校验证件、当前权限与文档存活态，支持单段 Range。 */
  async streamContentByTicket(
    attId: string,
    ticket: string | undefined,
    rangeHeader?: string,
  ): Promise<StreamedAttachmentResult> {
    const payload = this.verifyContentTicket(ticket, 'download', attId);
    const att = await this.prisma.attachment.findUnique({
      where: { id: attId },
    });

    if (!att || !this.isRecordConfirmed(att)) {
      throw new NotFoundException('附件记录不存在');
    }
    if ((att.docId ?? null) !== (payload.docId ?? null)) {
      throw new UnauthorizedException('附件文档作用域已变更，请重新获取地址');
    }
    if (!payload.userId && !payload.shareToken) {
      throw new UnauthorizedException('附件访问凭证缺少身份信息');
    }

    if (att.docId) {
      const doc = await this.prisma.document.findUnique({
        where: { id: att.docId },
      });
      if (!doc || doc.isDeleted) {
        throw new NotFoundException('附件不存在或无权访问');
      }

      let sharePayload: any;
      if (payload.shareToken) {
        const share = await this.prisma.documentShare.findUnique({
          where: { shareToken: payload.shareToken },
          include: { document: { select: { workspaceId: true } } },
        });
        if (!share || (!(share as any).includeChildren && share.docId !== att.docId)) {
          throw new NotFoundException('分享链接已失效，请重新获取附件地址');
        }
        sharePayload = this.buildSharePayloadForTicket(share as any);
      }

      // 票据只证明“曾经有权限”，真正读流前再按当前成员/ACL/分享/受限链复核一次。
      const permission = sharePayload
        ? await this.resolveShareDocPermission(doc, sharePayload)
        : await this.permissionGuard.resolveEffectivePermission(doc, {
            userId: payload.userId ?? '',
          });
      if (permission === DocPermission.NONE) {
        throw new NotFoundException('附件不存在或无权访问');
      }
    } else {
      if (payload.shareToken) {
        throw new ForbiddenException('外链访客无权访问工作空间共享文件');
      }
      const member = await this.prisma.workspaceMember.findUnique({
        where: {
          workspaceId_userId: {
            workspaceId: att.workspaceId,
            userId: payload.userId ?? '',
          },
        },
      });
      if (!member) {
        throw new ForbiddenException('无权访问该附件');
      }
    }

    if (typeof (this.minioService as any).getObjectStream !== 'function') {
      throw new BadRequestException('当前存储服务未实现流式读取能力');
    }

    const fileSize = Number(att.fileSize);
    const range = this.parseRangeHeader(rangeHeader, fileSize);
    if (range === 'invalid') {
      throw new HttpException(
        '请求的 Range 无效或超出文件范围',
        HttpStatus.REQUESTED_RANGE_NOT_SATISFIABLE,
      );
    }

    const stream = range
      ? await (this.minioService as any).getObjectStream(
          att.fileKey,
          range.offset,
          range.length,
        )
      : await (this.minioService as any).getObjectStream(att.fileKey);
    const allowInline = this.isSafeInlineRasterImage(att);

    return {
      stream,
      filename: att.filename,
      fileSize,
      contentLength: range ? range.length : fileSize,
      contentType: allowInline ? this.resolveSafeRasterMime(att) : 'application/octet-stream',
      disposition: allowInline ? 'inline' : 'attachment',
      statusCode: range ? HttpStatus.PARTIAL_CONTENT : HttpStatus.OK,
      contentRange: range
        ? `bytes ${range.start}-${range.end}/${fileSize}`
        : undefined,
      acceptRanges: 'bytes',
      etag: att.fileSha256 ? `"${att.fileSha256}"` : undefined,
    };
  }

  /** 删除附件记录（严格基于当前成员资格与文档 ACL/定稿锁判定），无引用后物理删除对象。 */
  async deleteAttachment(
    userId: string,
    attId: string,
  ): Promise<{ success: boolean }> {
    const att = await this.prisma.attachment.findUnique({
      where: { id: attId },
    });

    if (!att || att.removedAt || att.status === AttachmentStatus.REMOVED) {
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
    if (!wsMember) {
      throw new ForbiddenException('无权删除此附件');
    }

    if (att.docId) {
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

      if (permission === DocPermission.NONE) {
        throw new NotFoundException('文档记录不存在或已被删除');
      }
      if (!isAtLeastEdit(permission)) {
        throw new ForbiddenException('没有该文档的编辑权限');
      }
      this.permissionGuard.assertUnlocked(doc);
    } else {
      const isWsAdmin =
        wsMember.role === UserRole.OWNER || wsMember.role === UserRole.ADMIN;
      const isActiveCreator =
        wsMember.role !== UserRole.VIEWER && att.createdBy === userId;
      if (!isWsAdmin && !isActiveCreator) {
        throw new ForbiddenException('无权删除此附件');
      }
    }

    const { count } = await this.prisma.attachment.updateMany({
      where: { id: attId, removedAt: null },
      data: {
        removedAt: new Date(),
        status: AttachmentStatus.REMOVED,
      },
    });
    if (!count) throw new NotFoundException('附件记录不存在');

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
        data: {
          removedAt: new Date(),
          status: AttachmentStatus.REMOVED,
        },
      });
    }
    return attachments;
  }

  /**
   * 仅清理无活跃记录与历史正文引用的对象；引用检查与 MinIO 删除均在锁外执行，仅最终删行进入短事务。
   */
  public async cleanupUnusedObjects(
    workspaceId: string,
    candidates: Array<{ fileKey: string }>,
  ): Promise<void> {
    for (const fileKey of new Set(candidates.map((candidate) => candidate.fileKey))) {
      try {
        const removed = await this.prisma.attachment.findMany({
          where: { workspaceId, fileKey, removedAt: { not: null } },
          select: { id: true, fileSha256: true },
        });
        if (removed.length === 0) continue;

        const liveReferences = await this.prisma.attachment.count({
          where: {
            workspaceId,
            removedAt: null,
            OR: [
              { fileKey },
              { fileSha256: { in: removed.map((attachment: any) => attachment.fileSha256) } },
            ],
          },
        });
        if (liveReferences > 0) continue;

        const candidateIds = removed.map((attachment: any) => attachment.id);
        if (await this.hasContentReference(this.prisma, workspaceId, fileKey, candidateIds)) {
          continue;
        }

        if (!await this.minioService.deleteObject(fileKey)) {
          continue;
        }

        await runInTransaction(this.prisma, async (tx) => {
          if (!await this.lockWorkspace(tx, workspaceId)) return;
          const remainingLive = await tx.attachment.count({
            where: {
              workspaceId,
              removedAt: null,
              OR: [
                { fileKey },
                { fileSha256: { in: removed.map((attachment: any) => attachment.fileSha256) } },
              ],
            },
          });
          if (remainingLive > 0) return;
          await tx.attachment.deleteMany({
            where: { id: { in: candidateIds }, removedAt: { not: null } },
          });
        });
      } catch (err) {
        this.logger.warn(
          `延后清理附件对象 ${fileKey}: ${err instanceof Error ? err.message : String(err)}`,
        );
      }
    }
  }

  private async hasContentReference(
    db: any,
    workspaceId: string,
    fileKey: string,
    attachmentIds: string[],
  ): Promise<boolean> {
    if (typeof db?.$queryRaw !== 'function') {
      return false;
    }
    const encodedKey = fileKey.split('/').map(encodeURIComponent).join('/');
    const keyTokens = [...new Set([fileKey, encodedKey])].map((key) =>
      Prisma.sql`(${key}::text, ${JSON.stringify(key).slice(1, -1)}::text)`,
    );
    const idTokens = attachmentIds.map(
      (id) => Prisma.sql`(${id}::text, ${JSON.stringify(id)}::text)`,
    );
    // 回收站中的文档仍可恢复，因此也保留它们引用的对象。
    const [result] = await db.$queryRaw<Array<{ referenced: boolean }>>`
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
    return Boolean(result?.referenced);
  }

  private async retryObjectCleanup(): Promise<void> {
    if (this.cleanupRunning) return;
    this.cleanupRunning = true;
    try {
      const staleCutoff = new Date(Date.now() - PENDING_TTL_MS);
      await this.prisma.attachment
        .updateMany({
          where: {
            status: AttachmentStatus.PENDING,
            removedAt: null,
            createdAt: { lt: staleCutoff },
          },
          data: {
            removedAt: new Date(),
            status: AttachmentStatus.REMOVED,
          },
        })
        .catch(() => {});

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
    await this.auditService.recordLog({ workspaceId, docId, userId, action, details });
  }
}
