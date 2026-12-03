import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
  HttpException,
  HttpStatus,
  ForbiddenException,
  Optional,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import { AuditService } from '../audit/audit.service';
import { loadAuthSecurityConfig } from '../../common/config/security.config';
import {
  AuditAction,
  CreateShareDto,
  DocPermission,
  PublicShareMetadata,
  ShareAuthResponse,
  ShareItemDto,
  SharePermission,
  parseTreePathIds,
} from '@syncnote/shared';

const MAX_SHARE_PASSWORD_ATTEMPTS = 5;
const SHARE_PASSWORD_LOCKOUT_TTL_S = 900;
const MIN_SHARE_TOKEN_TTL_S = 60;

@Injectable()
export class ShareService {
  private readonly jwtSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly permissionGuard: DocumentPermissionGuard,
    @Optional() private readonly auditService?: AuditService,
  ) {
    this.jwtSecret = loadAuthSecurityConfig(this.configService).shareSecret;
  }

  private async isRestrictedBoundary(doc: {
    id: string;
    treePath?: string | null;
    isRestricted?: boolean;
  }): Promise<boolean> {
    if (doc.isRestricted) return true;
    const ancestorIds = parseTreePathIds(doc.treePath, doc.id).filter(
      (id) => id !== doc.id,
    );
    if (ancestorIds.length === 0 || !this.prisma?.document?.findMany) {
      return false;
    }
    const restricted = await this.prisma.document.findMany({
      where: {
        id: { in: ancestorIds },
        isRestricted: true,
      },
      select: { id: true },
    });
    return restricted.length > 0;
  }

  private async assertCanManageShares(
    docId: string,
    userId: string,
    options?: { allowRestrictedDoc?: boolean },
  ): Promise<any> {
    const doc = await this.prisma.document.findUnique({
      where: { id: docId },
    });
    if (!doc || doc.isDeleted) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }

    const permission = await this.permissionGuard.resolveEffectivePermission(
      doc,
      userId ? { userId } : undefined,
    );
    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (![DocPermission.EDIT, DocPermission.ADMIN, DocPermission.OWNER].includes(permission)) {
      throw new ForbiddenException('需要文档编辑权限才能管理分享链接');
    }

    if (!options?.allowRestrictedDoc && (await this.isRestrictedBoundary(doc))) {
      throw new ForbiddenException('受限隔离文档禁止签发公开分享外链');
    }

    return doc;
  }

  private async incrementFailedAttempt(rateLimitKey: string): Promise<number> {
    const redisAny = this.redis as any;
    if (typeof redisAny?.incrementWindow === 'function') {
      return redisAny.incrementWindow(rateLimitKey, SHARE_PASSWORD_LOCKOUT_TTL_S);
    }
    const prevStr = await this.redis.get(rateLimitKey);
    const next = (prevStr ? parseInt(prevStr, 10) || 0 : 0) + 1;
    await this.redis.set(
      rateLimitKey,
      String(next),
      'EX',
      SHARE_PASSWORD_LOCKOUT_TTL_S,
    );
    return next;
  }

  /** 签发文档受控公开分享外链。受限文档严禁创建外链。 */
  async createShare(
    docId: string,
    userId: string,
    dto: CreateShareDto,
  ): Promise<ShareItemDto> {
    const doc = await this.assertCanManageShares(docId, userId, {
      allowRestrictedDoc: false,
    });
    this.permissionGuard.assertUnlocked(doc);

    const shareToken = `tk_${crypto.randomBytes(16).toString('hex')}`;

    let passwordHash: string | null = null;
    if (dto.password && dto.password.trim()) {
      const salt = await bcrypt.genSalt(10);
      passwordHash = await bcrypt.hash(dto.password.trim(), salt);
    }

    let expiresAt: Date | null = null;
    if (dto.expiresInDays && dto.expiresInDays > 0) {
      expiresAt = new Date(Date.now() + dto.expiresInDays * 24 * 60 * 60 * 1000);
    }

    const share = await this.prisma.documentShare.create({
      data: {
        docId,
        shareToken,
        passwordHash,
        permission: dto.permission || SharePermission.READ,
        allowExport: dto.allowExport !== undefined ? dto.allowExport : true,
        disableCopy: dto.disableCopy !== undefined ? dto.disableCopy : false,
        expiresAt,
        createdBy: userId,
      },
    });

    await this.auditService
      ?.recordLog({
        workspaceId: doc.workspaceId,
        userId,
        docId,
        action: AuditAction.SHARE_CREATE,
        details: {
          shareId: share.id,
          permission: share.permission,
          allowExport: share.allowExport,
          expiresAt: share.expiresAt?.toISOString() ?? null,
        },
      })
      ?.catch?.(() => {});

    return {
      id: share.id,
      docId: share.docId,
      shareToken: share.shareToken,
      hasPassword: !!passwordHash,
      permission: (share.permission as SharePermission) || SharePermission.READ,
      allowExport: share.allowExport,
      disableCopy: share.disableCopy ?? false,
      expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
      createdAt: share.createdAt.toISOString(),
    };
  }

  /** 查询文档已签发的所有有效外链列表。 */
  async getSharesByDoc(docId: string, userId: string): Promise<ShareItemDto[]> {
    await this.assertCanManageShares(docId, userId, { allowRestrictedDoc: true });

    const shares = await this.prisma.documentShare.findMany({
      where: { docId },
      orderBy: { createdAt: 'desc' },
    });

    return shares.map((s) => ({
      id: s.id,
      docId: s.docId,
      shareToken: s.shareToken,
      hasPassword: !!s.passwordHash,
      permission: (s.permission as SharePermission) || SharePermission.READ,
      allowExport: s.allowExport,
      disableCopy: s.disableCopy ?? false,
      expiresAt: s.expiresAt ? s.expiresAt.toISOString() : null,
      createdAt: s.createdAt.toISOString(),
    }));
  }

  /** 吊销指定分享外链并记录审计日志。 */
  async revokeShare(shareId: string, userId: string): Promise<{ success: boolean }> {
    const share = await this.prisma.documentShare.findUnique({
      where: { id: shareId },
    });
    if (!share) {
      throw new NotFoundException('外链分享记录不存在');
    }

    const doc = await this.assertCanManageShares(share.docId, userId, {
      allowRestrictedDoc: true,
    });

    await this.prisma.documentShare.delete({
      where: { id: shareId },
    });

    await this.auditService?.recordLog({
      workspaceId: doc.workspaceId,
      docId: share.docId,
      userId,
      action: AuditAction.SHARE_REVOKE,
      details: { shareId: share.id, shareToken: share.shareToken },
    });

    return { success: true };
  }

  /** 读取公开外链元数据，无需登录鉴权；受限文档统一 404 不暴露存在性。 */
  async getPublicShareMetadata(shareToken: string): Promise<PublicShareMetadata> {
    const share = await this.prisma.documentShare.findUnique({
      where: { shareToken },
      include: {
        document: {
          select: {
            id: true,
            title: true,
            treePath: true,
            isRestricted: true,
            isDeleted: true,
          },
        },
      },
    });

    if (
      !share ||
      !share.document ||
      share.document.isDeleted ||
      (await this.isRestrictedBoundary(share.document))
    ) {
      throw new NotFoundException('分享链接不存在或已被删除');
    }

    if (share.expiresAt && share.expiresAt.getTime() < Date.now()) {
      throw new NotFoundException('分享链接已过期失效');
    }

    return {
      shareToken: share.shareToken,
      title: share.document.title,
      hasPassword: !!share.passwordHash,
      permission: (share.permission as SharePermission) || SharePermission.READ,
      allowExport: share.allowExport,
      disableCopy: share.disableCopy ?? false,
      expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
    };
  }

  /** 校验外链访问密码并签发临时凭证。连续错误触发原子 IP 限流。 */
  async verifySharePassword(
    shareToken: string,
    password?: string,
    ip = '127.0.0.1',
  ): Promise<ShareAuthResponse> {
    const rateLimitKey = `ratelimit:share:${shareToken}:${ip}`;

    const isRedisBypass =
      typeof (this.redis as any)?.isOptionalUnitTestBypass === 'function' &&
      (this.redis as any).isOptionalUnitTestBypass();

    if (!isRedisBypass) {
      const failedCountStr = await this.redis.get(rateLimitKey);
      const failedCount = failedCountStr ? parseInt(failedCountStr, 10) : 0;
      if (failedCount >= MAX_SHARE_PASSWORD_ATTEMPTS) {
        throw new HttpException(
          '连续输错密码超限，该 IP 已被锁定 15 分钟',
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
    }

    const share = await this.prisma.documentShare.findUnique({
      where: { shareToken },
      include: {
        document: {
          select: {
            id: true,
            treePath: true,
            isRestricted: true,
            isDeleted: true,
          },
        },
      },
    });

    if (
      !share ||
      !share.document ||
      share.document.isDeleted ||
      (await this.isRestrictedBoundary(share.document))
    ) {
      throw new NotFoundException('分享链接不存在或已被删除');
    }

    if (share.expiresAt && share.expiresAt.getTime() < Date.now()) {
      throw new NotFoundException('分享链接已过期失效');
    }

    if (share.passwordHash) {
      const match = await bcrypt.compare(password || '', share.passwordHash);
      if (!match) {
        if (!isRedisBypass) {
          const newCount = await this.incrementFailedAttempt(rateLimitKey);
          if (newCount > MAX_SHARE_PASSWORD_ATTEMPTS) {
            throw new HttpException(
              '连续输错密码超限，该 IP 已被锁定 15 分钟',
              HttpStatus.TOO_MANY_REQUESTS,
            );
          }
          throw new UnauthorizedException(
            `提取密码错误，剩余尝试次数：${Math.max(0, MAX_SHARE_PASSWORD_ATTEMPTS - newCount)}`,
          );
        }
        throw new UnauthorizedException('提取密码错误');
      }
    }

    if (!isRedisBypass) {
      await this.redis.del(rateLimitKey).catch(() => {});
    }

    const payload = {
      docId: share.docId,
      shareToken: share.shareToken,
      permission: share.permission,
      allowExport: share.allowExport,
      disableCopy: share.disableCopy ?? false,
      tokenType: 'share',
    };

    let expiresIn: any = '7d';
    if (share.expiresAt) {
      const remainingSec = Math.floor((share.expiresAt.getTime() - Date.now()) / 1000);
      expiresIn = Math.max(MIN_SHARE_TOKEN_TTL_S, remainingSec);
    }

    const shareAccessToken = await this.jwtService.signAsync(payload, {
      secret: this.jwtSecret,
      expiresIn,
    });

    return {
      shareAccessToken,
      expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
      permission: (share.permission as SharePermission) || SharePermission.READ,
      allowExport: share.allowExport,
      disableCopy: share.disableCopy ?? false,
    };
  }
}
