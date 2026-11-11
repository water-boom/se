import {
  Injectable,
  NotFoundException,
  UnauthorizedException,
  HttpException,
  HttpStatus,
  ForbiddenException,
} from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import * as bcrypt from 'bcryptjs';
import * as crypto from 'crypto';
import { PrismaService } from '../../prisma/prisma.service';
import { RedisService } from '../../redis/redis.service';
import { DocumentPermissionGuard } from '../../guards/document-permission.guard';
import {
  CreateShareDto,
  DocPermission,
  PublicShareMetadata,
  ShareAuthResponse,
  ShareItemDto,
  SharePermission,
} from '@syncnote/shared';

@Injectable()
export class ShareService {
  private readonly jwtSecret: string;

  constructor(
    private readonly prisma: PrismaService,
    private readonly redis: RedisService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly permissionGuard: DocumentPermissionGuard,
  ) {
    this.jwtSecret =
      this.configService.get<string>('JWT_ACCESS_SECRET') ||
      'syncnote_access_super_secret_key_2026_at_least_32_bytes';
  }

  private async assertCanManageShares(docId: string, userId: string): Promise<void> {
    const permission = await this.permissionGuard.resolveEffectivePermission(
      docId,
      userId ? { userId } : undefined,
    );
    if (permission === DocPermission.NONE) {
      throw new NotFoundException('文档记录不存在或已被删除');
    }
    if (![DocPermission.EDIT, DocPermission.ADMIN, DocPermission.OWNER].includes(permission)) {
      throw new ForbiddenException('需要文档编辑权限才能管理分享链接');
    }
  }

  /**
   * API-50: 签发受控外链公开分享链接
   */
  async createShare(
    docId: string,
    userId: string,
    dto: CreateShareDto,
  ): Promise<ShareItemDto> {
    await this.assertCanManageShares(docId, userId);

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
        expiresAt,
        createdBy: userId,
      },
    });

    return {
      id: share.id,
      docId: share.docId,
      shareToken: share.shareToken,
      hasPassword: !!passwordHash,
      permission: (share.permission as SharePermission) || SharePermission.READ,
      allowExport: share.allowExport,
      expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
      createdAt: share.createdAt.toISOString(),
    };
  }

  /**
   * API-51: 查询当前文档已签发的所有外链列表
   */
  async getSharesByDoc(docId: string, userId: string): Promise<ShareItemDto[]> {
    await this.assertCanManageShares(docId, userId);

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
      expiresAt: s.expiresAt ? s.expiresAt.toISOString() : null,
      createdAt: s.createdAt.toISOString(),
    }));
  }

  /**
   * API-52: 手动注销吊销外链
   */
  async revokeShare(shareId: string, userId: string): Promise<{ success: boolean }> {
    const share = await this.prisma.documentShare.findUnique({
      where: { id: shareId },
    });
    if (!share) {
      throw new NotFoundException('外链分享记录不存在');
    }

    await this.assertCanManageShares(share.docId, userId);

    await this.prisma.documentShare.delete({
      where: { id: shareId },
    });

    return { success: true };
  }

  /**
   * API-53: 外部访客读取外链公开元数据（免登录）
   */
  async getPublicShareMetadata(shareToken: string): Promise<PublicShareMetadata> {
    const share = await this.prisma.documentShare.findUnique({
      where: { shareToken },
      include: {
        document: {
          select: { title: true, isDeleted: true },
        },
      },
    });

    if (!share || !share.document || share.document.isDeleted) {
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
      expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
    };
  }

  /**
   * API-54: 外部访客验证密码并获取受限访问凭证 (含连续5次输错IP锁定15分钟防爆破)
   */
  async verifySharePassword(
    shareToken: string,
    password?: string,
    ip = '127.0.0.1',
  ): Promise<ShareAuthResponse> {
    const rateLimitKey = `ratelimit:share:${shareToken}:${ip}`;

    // 1. 检查 IP 频控封禁
    const failedCountStr = await this.redis.get(rateLimitKey);
    const failedCount = failedCountStr ? parseInt(failedCountStr, 10) : 0;
    if (failedCount >= 5) {
      throw new HttpException(
        '连续输错密码超限，该 IP 已被锁定 15 分钟',
        HttpStatus.TOO_MANY_REQUESTS,
      );
    }

    // 2. 查询分享记录与时效
    const share = await this.prisma.documentShare.findUnique({
      where: { shareToken },
      include: { document: { select: { isDeleted: true } } },
    });

    if (!share || !share.document || share.document.isDeleted) {
      throw new NotFoundException('分享链接不存在或已被删除');
    }

    if (share.expiresAt && share.expiresAt.getTime() < Date.now()) {
      throw new NotFoundException('分享链接已过期失效');
    }

    // 3. 校验密码
    if (share.passwordHash) {
      const match = await bcrypt.compare(password || '', share.passwordHash);
      if (!match) {
        const newCount = failedCount + 1;
        await this.redis.set(rateLimitKey, String(newCount), 'EX', 900);
        throw new UnauthorizedException(
          `提取密码错误，剩余尝试次数：${Math.max(0, 5 - newCount)}`,
        );
      }
    }

    // 校验成功，清除频控计数
    await this.redis.del(rateLimitKey);

    // 4. 签发受限 ShareToken (JWT)
    const payload = {
      docId: share.docId,
      shareToken: share.shareToken,
      permission: share.permission,
      allowExport: share.allowExport,
      tokenType: 'share',
    };

    let expiresIn: any = '7d';
    if (share.expiresAt) {
      const remainingSec = Math.floor((share.expiresAt.getTime() - Date.now()) / 1000);
      expiresIn = Math.max(60, remainingSec);
    }

    const shareAccessToken = this.jwtService.sign(payload, {
      secret: this.jwtSecret,
      expiresIn,
    });

    return {
      shareAccessToken,
      expiresAt: share.expiresAt ? share.expiresAt.toISOString() : null,
      permission: (share.permission as SharePermission) || SharePermission.READ,
      allowExport: share.allowExport,
    };
  }
}
